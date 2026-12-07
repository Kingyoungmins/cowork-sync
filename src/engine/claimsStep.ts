// The claim steps (CONFIRM + CLAIM; drafts to the store; PREDICT; R4-28's rejections) — Task 11 fills the
// bodies, Task 12 predictRevertStep. No stub step is called from the Plan 2/3 pipeline until its owning task
// wires it; claimRejectionStep is the one exception (the call site sits in prepareIteration).
// Contract addition 2: the step bodies answer the non-LIVE / unstable-disk paths with the empty results
// (status 'undecided', no touches, no drafts) — predict/confirm proper never see them.
// L-REGION-WRITE: only read git commands (cat-file --batch, check-attr through the attribute snapshot, ls-tree)
// from the region service and the claims modules; no hash-object -w, no write tree, no commit from here.
// L-ONE-MAPPER: every hunk and image comes from src/regions/mapper (through confirm.ts / draft.ts / predict.ts).
// L-UTF8-WRITE: the locate normalization decodes and never re-encodes (normalizeForLocate counts 0x0A on the
// decoded string only).
import { createHash } from 'node:crypto';
import type { Oid } from '../git/oid.js';
import type { TreeMap } from '../git/repo.js';
import type { BlobRef, Ranges, TableOrNone } from '../regions/types.js';
import type { Deadline } from '../regions/budgets.js';
import type { EngineCore } from './core.js';
import type { RevertPrediction } from '../claims/revertPredict.js';
import type { ClaimView, ConfirmResult, Draft, PredictQuery, PredictResult, SeatEffect } from '../claims/types.js';
import { confirm, storeLines, type ConfirmCtx } from '../claims/confirm.js';
import { predict, type PredictCtx } from '../claims/predict.js';
import type { LineReader } from '../claims/view.js';
import { predictRevert } from '../claims/revertPredict.js';
import { draftFill } from '../claims/emit.js';
import { claimHostOf } from './claimHost.js';
import { tombstoneBlobs, tombstoneKeysOn } from './emitStep.js';
import type { ClaimHostView } from '../claims/host.js';
import type { FoldState } from '../board/fold.js';

/** CONFIRM (04 §3.11): stable or deferred; the drafts Algorithm CLAIM computed are written to the claim store
 *  here (A-10: the step, not confirm(), owns the store writes). */
export async function seatEffectStep(core: EngineCore, e: SeatEffect): Promise<ConfirmResult> {
  const view = core.view;
  if (view === null) return empty('deferred');
  if (e.post === 'unstable' || e.pre === 'unstable') return empty('deferred');   // contract addition 2 (a)
  const path = e.path;
  // Contract addition 2 (b): a non-LIVE path (SAVE_ONLY, QUARANTINED, LOCAL_ONLY, UNMANAGED) is undecided —
  // no table job, no draft (T-REG-13, REG-32, R1-013, R2-A01); the answer is the step's (2496), confirm never sees it.
  if ((await core.revertPaths([path]))(path).cls !== 'LIVE') return empty('deferred');
  // The pre-image: the fence/TXN blob through the service; a missing one defers (P2).
  const preLines = e.pre === 'ABSENT' ? [] : await core.regions.lines(e.pre, path);
  if (preLines === 'MISSING') return empty('deferred');
  // The post-image: a working snapshot's bytes through the snapshot store (never a git read), a stored blob's
  // bytes through the service — a settle's post is R's stored oid, read as the stored blob it is (INV-REG-READ:
  // never re-registered as a DiskSnapshotId). A MISSING stored post defers like a missing pre.
  let postBytes: Buffer;
  if (e.post === 'ABSENT') postBytes = Buffer.alloc(0);
  else if (isDiskRef(e.post)) postBytes = core.regions.deps.snapshots.bytes(e.post);
  else {
    const b = await core.regions.bytes(e.post, path);
    if (b === 'MISSING') return empty('deferred');
    postBytes = b;
  }
  const postLines = splitLines(postBytes);
  // The tables: the post's table (REG-05/REG-06, cached by blobRef) and the last-good one (REG-18).
  const epochBase = view.meta.EPOCH_BASE;
  // The post table is read under the post's own ref: a snapshot post under its DiskSnapshotId (the bytes live
  // only in the snapshot store), a stored-blob post by its oid (a normal stored read). A stored pre blob stays
  // its oid as prevRef (a DiskSnapshotId pre is not a table cache key the cache serves).
  const postTable = e.post === 'ABSENT'
    ? noTable()
    : await core.regions.table(e.post, path, { epochBase, prevRef: e.pre === 'ABSENT' ? undefined : (isDiskRef(e.pre) ? e.pre.oid : e.pre) });
  const lg = postTable === null || !('units' in postTable) || postTableHasError(postTable)
    ? core.regions.deps.cache.lastGood(path, fullRange(postLines))
    : null;
  const lastGood = lg === null ? null : { table: lg.table, lines: core.regions.deps.cache.lines(lg.ref) ?? [] };
  const ctx: ConfirmCtx = {
    store: core.claims, selfSeat: e.seat, seatPeer: core.peerId, path,
    regionSpec: core.deps.regionSpec, viewAtOpen: e.viewAtOpen ?? null,
    postTable, lastGood, preLines, postLines,
    secondRead: e.secondRead !== undefined,
    defer: (x) => core.claims.deferConfirm(x),
    newClaimId: () => core.claims.newClaimId(),
    // C4-20 item 2 (F4-33): every source the view's claims on the path map from, read before confirm (a cache miss
    // would map WHOLE_FILE and hold a far edit), and REG-07's local-mode deadline for each mapping (04:499).
    lines: await claimSourceReader(core, e.viewAtOpen ?? null, path, e.pre === 'ABSENT' ? [] : [e.pre]),
    mapDeadline: () => core.regions.deps.budgets.deadline('map'),
  };
  const result = confirm(e, ctx);
  for (const d of result.drafts) {
    core.claims.putDraft(d);
    core.deps.trace.emit({ kind: 'claim', peer: core.peerId, action: 'draft', claim: d.claimId, cs: d.csId, path: d.path, anchor: null, ranges: d.srcRanges });
  }
  if (result.status === 'confirmed') core.claims.clearDeferred(e.csId, path);
  // Task 14 (R4-35): an initiating claim slot per new or changed draft whose unit is present in TIP — the same
  // EMIT verdict draftFill answers at the leased tip (a local-only draft gets no slot; its unit enters the live
  // code later, at the code push that created it, through emitStep's build-time slot). The slot makes
  // pendingAllowed true, so the governor schedules a board-only push (PRO-31) and the claim is visible within
  // seconds instead of waiting for the CS's code. A slot that already exists (a build demoted it: it could not fill,
  // or the precheck blocked it, ROBUST M-2) initiates again for the new or changed draft — R4-35's own trigger,
  // bounded by the seat's confirms.
  if (result.drafts.length > 0) {
    const tip = core.leasedFold?.tip ?? null;
    const trees = core.revertTreesNow();
    if (tip !== null && trees !== null) {
      const host = claimHostOf(core);
      for (const d of result.drafts) {
        if (await draftFill(host, d, tip, trees.TIP) !== null) core.outbox.addClaimSlot(d.claimId, { initiates: true });
      }
    }
  }
  return result;
}

/** PREDICT (04 §3.11): the locate and the touch decision; records nothing (predicted TENTATIVE claims are
 *  Plan 5's, C-5). Steps 0/1's undecided paths answer here with the empty results (contract addition 2). */
export async function predictStep(core: EngineCore, q: PredictQuery): Promise<PredictResult> {
  const view = core.view;
  if (view === null) return emptyPredict();
  if (q.disk === 'unstable') return emptyPredict();   // step 0 (contract addition 2)
  const scopeInfo = (await core.revertPaths([q.path]))(q.path);
  if (scopeInfo.cls !== 'LIVE') return emptyPredict();   // step 0: a non-LIVE path (REG-32)
  const diskLines = splitLines(core.regions.deps.snapshots.bytes(q.disk));
  if (diskLines.length === 0) return emptyPredict();   // an unreadable snapshot: undecided
  const baseRef = q.viewBlob;
  const baseLines = baseRef === null
    ? diskLines
    : isDiskRef(baseRef)
      ? splitLines(core.regions.deps.snapshots.bytes(baseRef))
      : await core.regions.lines(baseRef, q.path) === 'MISSING' ? diskLines : core.regions.deps.cache.lines(baseRef) ?? diskLines;
  const epochBase = view.meta.EPOCH_BASE;
  // The tables are read under the query's DiskSnapshotId itself (the bytes live only in the snapshot store; a
  // bare oid would make the service try a stored-blob read and answer NO_TABLE{budget}).
  const diskTable = await core.regions.table(q.disk, q.path, { epochBase, prevRef: baseRef === null ? undefined : (isDiskRef(baseRef) ? baseRef.oid : baseRef) });
  const tableCached = diskTable !== null && !('kind' in diskTable) && core.regions.deps.cache.get(q.disk, q.path) !== undefined;
  const viewTable = baseRef === null
    ? null
    : isDiskRef(baseRef)
      ? await core.regions.table(baseRef, q.path, { epochBase })
      : await core.regions.table(baseRef, q.path, { epochBase });
  // view.ts:67's fix: resolve the tombstone blobs of the HELD records on q.path before the view is built from them.
  const leased = core.leasedFold?.state ?? view.fold;
  if (leased !== null) await tombstoneBlobs(core, tombstoneKeysOn(leased, q.path));
  const claimView = predictViewOf(core);
  const disk = q.disk;
  const ctx: PredictCtx = {
    tip: core.leasedFold?.tip ?? view.base,
    state: (core.leasedFold?.state ?? view.fold) as FoldState,
    order: core.folder.claimOrder(),
    store: core.claims, self: core.peerId, regionSpec: core.deps.regionSpec,
    // C4-20 item 4 (gate SPEC I-6 / ROBUST I-5): every source the view's claims on q.path map from is read first, so a
    // cache miss never maps a far claim WHOLE_FILE (a false touch at PreToolUse).
    lines: await claimSourceReader(core, claimView, q.path, baseRef === null ? [] : [baseRef]),
    diskTable: diskTable ?? noTable(), tableCached,
    diskLines, viewTable, view: claimView,
    onBudget: (p, b) => raiseBudget(core, p, b),
    seat: { peer: core.peerId, seat: q.seat },
    suspectOf: (claimId) => core.deps.regions.suspect?.isSuspect(claimId) ?? false,
    waitDeadline: () => core.deps.regions.budgets.deadline('predict_wait'),
    // C4-20 item 3 (F4-34; 04 §3.11 step 7): the predicted V1's post-image table — V1 registered as a snapshot under a
    // per-call owner, an incremental table job with the disk blob's tree as prevRef (the job is bounded by its own
    // parse deadline), released after; a table that arrives after `deadline` (the earlier of predict_wait and the gate
    // budget) is no table. Not raced on the core's clock: a virtual clock's sleep advances virtual time at once (it
    // would expire the deadline itself), and a wall-clock timer would make SIM depend on real time.
    reparse: async (v1: Buffer, deadline: Deadline): Promise<TableOrNone | null> => {
      const owner = `predict-v1:${q.path}:${++reparseSeq}`;
      const snap = core.regions.deps.snapshots.register(q.path, blobOidOf(v1), v1, owner);
      try {
        const t = await core.regions.table(snap, q.path, { epochBase, prevRef: disk.oid, priority: 'fg' });
        return deadline.expired() ? null : t;
      } finally {
        core.regions.deps.snapshots.release(owner);
      }
    },
  };
  // predict raises every gate expiry through ctx.onBudget itself (F4-36), so no gate sink wraps it (C4-20 item 3).
  return predict(q, ctx, core.deps.regions.budgets.deadline('gate'));
}

/** The per-call owner suffix of predict's V1 snapshots (two concurrent predicts on one path never share an owner). */
let reparseSeq = 0;

/** The git blob id of `bytes` (sha1 of "blob <n>\0" + bytes): V1's content address in the snapshot store. */
function blobOidOf(bytes: Buffer): Oid {
  const h = createHash('sha1');
  h.update(`blob ${bytes.length}\0`);
  h.update(bytes);
  return h.digest('hex') as Oid;
}

/**
 * C4-20 items 2 and 4 (F4-33): a line reader holding every source the view's claims on `path` map from — a folded
 * claim's anchor blob and tombstone blobs, a TENTATIVE draft's srcBlob — plus `extra` (the pre-image or base ref),
 * each read through the region service (cache, else one stored read, put into the cache) or the snapshot store. A
 * source that cannot be read stays unreadable (null): its claim maps WHOLE_FILE (P2, never "no conflict").
 */
async function claimSourceReader(core: EngineCore, view: ClaimView | null, path: string, extra: readonly BlobRef[]): Promise<LineReader> {
  const fallback = storeLines(core.claims);
  const held = new Map<Oid, readonly Buffer[]>();
  const refs: BlobRef[] = [...extra];
  for (const c of view?.claims ?? []) {
    if (c.path !== path) continue;
    if (c.source.kind === 'tentative') refs.push(c.source.srcBlob);
    else {
      if (c.source.anchorBlob !== null) refs.push(c.source.anchorBlob);
      for (const t of c.source.tombstones) refs.push(t.anchorBlob);
    }
  }
  for (const ref of refs) {
    if (isDiskRef(ref) || held.has(ref) || core.regions.deps.cache.lines(ref) !== undefined) continue;
    const l = await core.regions.lines(ref, path);
    if (l === 'MISSING') continue;
    held.set(ref, l);
    core.regions.deps.cache.putLines(ref, l);
  }
  return (ref: BlobRef) => (isDiskRef(ref) ? fallback(ref) : held.get(ref) ?? fallback(ref));
}

/** The claim view the predict touches read: the host's fold view (the lease's fold state, R4-36). */
function predictViewOf(core: EngineCore) {
  const host = core.deps.regions.host.get() as ClaimHostView | null;
  return host?.view() ?? null;
}

/** R4-71: REGION_BUDGET {path, budget} through the same slot the region service's onBudget uses (the code is
 *  deduplicated per path per 30 min by the engine's raiser; this direct write keeps the hold-code slot right
 *  for the steps' callers without importing src/engine/regionCodes' internals). */
function raiseBudget(core: EngineCore, path: string, budget: 'gate' | 'predict_wait' | 'map'): void {
  core.deps.log.write('warn', 'REGION_BUDGET', { path, budget });
  core.holdCode = { code: 'REGION_BUDGET', params: { path, budget } };
}

/**
 * Once per iteration after the fold (R4-28, contract addition 4): own claim-op rejections → store blocks and
 * CLAIM_REJECTED raises. A `claim_overlap` rejection blocks the CS of the store's draft with that claim_id
 * (plan 1425: store.blockCs(<the CS of the draft with that claim_id>, overlaps); its group's next B1 call
 * returns the block — the CLAIM_OVERLAP code is Plan 5's gate, Task 12's claimPrecheck reads blockedBy);
 * every other claim_invalid reason leaves the draft TENTATIVE, takes no Outbox slot (Task 14 adds those) and
 * raises `CLAIM_REJECTED {claim_id, reason: <the fold's claimReason>}` (02 §2.1: the reason is the claim
 * row's — 'validator', 'base_blob', …; the OwnRejection.reason class of a claim row is always 'type') once
 * per (claim_id, reason) — the store's markRejected gates the trace event so one 'claim'
 * {action:'rejected'} trace fires only the first time.
 */
export function claimRejectionStep(core: EngineCore): void {
  const book = emitBookOf(core);
  const overlapRejected = new Set<string>();
  for (const r of core.folder.takeClaimRejections()) {
    if (r.type !== 'claim' || r.claimReason === undefined) continue;
    const claimId = r.claimId ?? '';
    if (r.claimReason === 'claim_overlap') {
      overlapRejected.add(claimId);
      if (r.overlaps === undefined) continue;
      const d = core.claims.drafts().find((x) => x.claimId === claimId);
      if (d !== undefined) core.claims.blockCs(d.csId, r.overlaps);
      continue;
    }
    // Task 14 (contract addition 3): a claim_invalid rejection also removes the op's slot, so the rejected op is
    // never re-sent (PRO-24 bullet 3; the draft stays TENTATIVE — a seatEffectStep re-slot only on a new or
    // changed draft). A generic-check rejection never reaches here (claimReason undefined, skipped above) and its
    // slot is kept, renumbered like any op (PRO-24 bullet 1).
    core.outbox.removeClaimSlot(claimId);
    // F4-70 (plan :2757 T-PRO-05, R4-28 "never re-published automatically"): the draft whose op was rejected stays
    // TENTATIVE but EMIT no longer targets it, so no later build re-slots it; a changed re-confirm (a new Draft from
    // putDraft) is a new draft and goes out again.
    const rejectedDraft = book.filled.get(claimId) ?? core.claims.drafts().find((x) => x.claimId === claimId);
    if (rejectedDraft !== undefined) book.rejected.add(rejectedDraft);
    book.filled.delete(claimId);
    if (core.claims.markRejected(claimId, r.claimReason)) {
      core.deps.trace.emit({
        kind: 'claim', peer: core.peerId, action: 'rejected', claim: claimId, cs: '',
        path: '', anchor: null, ranges: [],
      });
      core.holdCode = { code: 'CLAIM_REJECTED', params: { claim_id: claimId, reason: r.claimReason } };
    }
  }
  settleLandedDrafts(core, book, overlapRejected);
  discardEndedSeatDrafts(core);
}

/**
 * EMIT's bookkeeping per EngineCore (F4-70; memory-only, like the store and the slots, R4-31): `filled` names the
 * Draft object each claim slot was last filled from (a draft re-confirmed after its fill is a different object, so
 * its landing does not retire the newer content); `rejected` holds the Draft objects whose op folded claim_invalid
 * (never re-sent; a changed re-confirm is a new object and leaves the set).
 */
export interface EmitBook { readonly filled: Map<string, Draft>; readonly rejected: WeakSet<Draft>; }
const books = new WeakMap<EngineCore, EmitBook>();
export function emitBookOf(core: EngineCore): EmitBook {
  let b = books.get(core);
  if (b === undefined) {
    b = { filled: new Map(), rejected: new WeakSet() };
    books.set(core, b);
  }
  return b;
}

/**
 * F4-70 (Task 14's store.emitted, 04 §3.5 "the folded record takes over"): after the fold, each claim slot whose op
 * landed retires its draft when the fold holds the own record from it — the record of that claim_id is this peer's,
 * of the draft's seat, and the op was neither rejected claim_invalid (the draft stays TENTATIVE, never re-sent) nor
 * by overlap (the draft stays and the precheck holds it until the overlap resolves, R4-28). A fold without inputs
 * creates no record (F4-16), so the draft stays. A draft re-confirmed since its fill keeps its newer content.
 */
function settleLandedDrafts(core: EngineCore, book: EmitBook, overlapRejected: ReadonlySet<string>): void {
  const state = core.leasedFold?.state;
  if (state === undefined) return;
  for (const { claimId } of core.outbox.takeLandedClaims()) {
    const pushed = book.filled.get(claimId);
    book.filled.delete(claimId);
    const d = core.claims.drafts().find((x) => x.claimId === claimId);
    if (d === undefined || pushed !== d || book.rejected.has(d) || overlapRejected.has(claimId)) continue;
    const rec = state.claims[claimId];
    if (rec === undefined || rec.holder.peer !== core.peerId || rec.holder.seat !== d.seat.seat) continue;
    core.claims.emitted(claimId);   // unpins the srcBlob (REG-35); the record is EMIT's target from now on
  }
}

/**
 * F4-70's seat-end half (PRO-20, R4-04, plan :2493 "end() … discards its drafts"): a seat has ended when the outbox's
 * newest seat op for it is a queued `seat_end` (the seat's end() queued it — the plan's timing: its drafts never ride
 * a later push), or, with no seat op of it queued, when the fold's seat record of the current epoch is `ended`. A
 * queued `seat_start` after it is a rejoin under the same seat id (ROBUST M-6): the seat is live again and keeps its
 * drafts. An ended seat's TENTATIVE drafts are discarded (unpinned) with their slots — they were never published and
 * the seat can no longer hold them. This is the engine half of every seat-end path (the daemon's seat registry queues
 * the seat_end op; the scripted seats of the tests discard by hand as well). Runs after every fold and before EMIT.
 */
export function discardEndedSeatDrafts(core: EngineCore): void {
  const drafts = core.claims.drafts();
  if (drafts.length === 0) return;
  const book = emitBookOf(core);
  const queued = new Map<string, 'seat_start' | 'seat_end'>();   // seat id → its newest queued seat op, outbox order
  for (const op of core.outbox.drafts()) {
    if (op.type !== 'seat_start' && op.type !== 'seat_end') continue;
    const seatId = (op as { seat_id?: unknown }).seat_id;
    if (typeof seatId === 'string') queued.set(seatId, op.type);
  }
  const state = core.leasedFold?.state;
  const epoch = core.revertEpoch();
  const ended = (seat: string): boolean => {
    const q = queued.get(seat);
    if (q !== undefined) return q === 'seat_end';
    return state !== undefined && epoch !== null && state.seats[`${core.peerId}/${epoch}/${seat}`]?.status === 'ended';
  };
  for (const d of [...drafts]) {
    if (d.seat.peer !== core.peerId || !ended(d.seat.seat)) continue;
    core.claims.discard(d.claimId);
    core.outbox.removeClaimSlot(d.claimId);
    book.filled.delete(d.claimId);
  }
}

/** CONFIRM step 1: a deferred confirm runs at the CS boundary with R[p] as post-image, before the capture is
 *  journaled (csStep.ts's call, contract addition 2). Each deferred effect is re-run through seatEffectStep
 *  with R's stored blob oid as the post — a stored read, never re-registered as a snapshot (INV-REG-READ), and
 *  the boundary read is the confirming second read (`secondRead: true`); a vanished path leaves the deferral
 *  (the capture journals the CS as before). */
export async function settleDeferredConfirms(core: EngineCore, csId: string, R: TreeMap): Promise<void> {
  const view = core.view;
  if (view === null) return;
  for (const e of [...core.claims.deferred(csId)]) {
    const entry = R.get(e.path);
    if (entry === undefined) continue;   // the path vanished: the deferral waits for the next boundary
    const second: SeatEffect = { ...e, post: entry.oid, secondRead: true };
    const r = await seatEffectStep(core, second);
    if (r.status === 'confirmed') core.claims.clearDeferred(csId, e.path);
  }
}

/** REV step 6's prediction (Task 12). */
/** F10 step 6's engine entry (R4-46, B-8): the body of Engine.predictRevert — the claim host of this core over
 *  the in-memory revert results at the leased tip. A `tip` other than the leased one (and no fold) rejects with
 *  GateTipError (contract additions 1 and 4); the prediction writes nothing and emits no trace event. */
export function predictRevertStep(core: EngineCore, results: ReadonlyMap<string, Buffer | 'ABSENT'>, tip: Oid): Promise<RevertPrediction> {
  return predictRevert(claimHostOf(core), results, tip);
}

// ---- small helpers over the core's region plumbing ----

/** The 0x0A split of a snapshot's bytes (REG-01). */
function splitLines(bytes: Buffer): readonly Buffer[] {
  if (bytes.length === 0) return [];
  const out: Buffer[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0x0a) {
      out.push(bytes.subarray(start, i + 1));
      start = i + 1;
    }
  }
  if (start < bytes.length) out.push(bytes.subarray(start));
  return out;
}

function empty(status: 'deferred'): ConfirmResult {
  return { status, hunksInBase: [], touches: [], localTouches: [], drafts: [], notOwnContained: [] };
}

function emptyPredict(): PredictResult {
  return { status: 'undecided', diskLines: [], hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false };
}

function noTable(): import('../regions/types.js').NoTable {
  return Object.freeze({ kind: 'NO_TABLE', reason: 'budget', lineCount: null }) as import('../regions/types.js').NoTable;
}

function fullRange(lines: readonly Buffer[]): Ranges {
  return lines.length === 0 ? [] : [[1, lines.length]];
}

function postTableHasError(t: { errorSpans?: unknown }): boolean {
  return Array.isArray(t.errorSpans) && t.errorSpans.length > 0;
}

function isDiskRef(r: BlobRef): r is import('../regions/types.js').DiskSnapshotId {
  return typeof r === 'object';
}
