// EMIT (04 §3.5; R4-30…R4-32, R4-35) — Task 14 fills Task 5's stub. Runs at every build of a publish intent
// (the first build and every CAS-loss rebuild), after C (a code push: liveCode = C, liveTree = tree(C),
// changedPaths = diff(TIP, C)) or, for a board-only push, with liveCode = TIP, liveTree = tipMap,
// changedPaths = ∅; always before Bnew (01-engine §3.12 "Ops riding with code"). Order (Task 14 Notes):
// clearClaimFills(); build-time slots (non-initiating) for the targets (a draft not yet slotted, an own HELD
// claim on a changed path — re-anchor (a) — or past D_reanchor — (b)); remove every non-initiating unallocated
// slot computeClaims did not fill (contract addition 2); computeClaims (fold-mode mapping, never through
// A[p], never time-capped); claimPrecheck at the leased tip; per failure a drift re-anchor → dropClaim (the
// claim stays valid at its anchor, retried at the next push), any other → blockCs + CLAIM_OVERLAP + trace
// precheck_block (Algorithm P restarts at step 2 without that CS's group; its next B1 call returns the block
// from blockedBy and Plan 3's B1 slot makes the K3 PIN claim:<overlaps>); every passing op → fillClaim.
// Writes board ops only through the slots (X-26) and the CS blocks (R4-28); no object is written for a draft
// (REG-35).
import { computeClaims, claimPrecheck, precheckBlobs, tombstoneAnchors, type EmitInput, type EmitPlan } from '../claims/emit.js';
import { lineArray } from '../regions/lines.js';
import { claimHostOf } from './claimHost.js';
import { discardEndedSeatDrafts, emitBookOf } from './claimsStep.js';
import { raiseRegionCode } from './regionCodes.js';
import type { EngineCore, IterationCtx } from './core.js';
import type { Oid } from '../git/oid.js';
import type { TreeMap } from '../git/repo.js';
import type { ClaimOp } from '../board/ops.js';

export async function emitStep(core: EngineCore, it: IterationCtx, b: { liveCode: Oid; liveTree: TreeMap; changedPaths: ReadonlySet<string> }): Promise<{
  blocked: Array<{ csId: string; overlaps: string; claimId: string; path: string }>;
  filled: string[];
}> {
  const blocked: Array<{ csId: string; overlaps: string; claimId: string; path: string }> = [];
  const filled: string[] = [];
  const host = claimHostOf(core);
  const outbox = core.outbox;

  // 1. The fills of the last build do not carry over; the build-time slots are ensured below.
  outbox.clearClaimFills();

  // 2. computeClaims over the targets (every confirmed draft, plus own HELD claims on a changed path or past
  //    D_reanchor). A draft target without a slot gets a non-initiating build-time slot (R4-35); an own HELD
  //    record target always has its slot (seatEffectStep's initiating one, or an earlier build-time one).
  //    F4-70: a draft whose op folded claim_invalid is no target (never re-sent, R4-28; it stays TENTATIVE), and the
  //    drafts of a seat whose seat_end is queued or folded are discarded first (PRO-20, plan :2493).
  const book = emitBookOf(core);
  discardEndedSeatDrafts(core);
  const drafts = host.store.drafts().filter((d) => !book.rejected.has(d));
  const inp: EmitInput = { host, liveCode: b.liveCode, liveTree: b.liveTree, changedPaths: b.changedPaths, state: it.fold, drafts };
  let plan: EmitPlan;
  try {
    plan = await computeClaims(inp);
  } catch {
    // The targets keep their current state (REG-31's degrade); the push goes without fills, and no slot initiates
    // (F4-72: an initiating slot this build cannot fill would demand a board-only push every window).
    for (const id of outbox.claimSlots()) outbox.addClaimSlot(id, { initiates: false });
    return { blocked, filled };
  }
  for (const claimId of [...plan.fill.map((f) => f.claimId), ...plan.localOnly]) if (!outbox.claimSlots().includes(claimId)) outbox.addClaimSlot(claimId, { initiates: false });

  // 2b. A slot whose claim no longer exists — its draft was discarded (a seat_end's release of a never-emitted
  //     draft) and it never landed as a record — can never fill: computeClaims has no target for it and take()
  //     skips an unfilled slot, so an initiating one would demand an unfillable board-only push every window
  //     (an empty-commit storm: content-identical board commits, the tip changing every round). The check reads
  //     the store and the fold only — never the recompute — so REG-31's degrade (a target that cannot answer
  //     keeps its slot this build) stays intact.
  const draftIds = new Set(drafts.map((d) => d.claimId));
  for (const id of outbox.claimSlots()) {
    const rec = it.fold.claims[id];
    const ownRecord = rec !== undefined && rec.state === 'HELD' && rec.holder.peer === host.self;
    if (!draftIds.has(id) && !ownRecord) outbox.removeClaimSlot(id);
    else if (!draftIds.has(id)) outbox.addClaimSlot(id, { initiates: false });   // a draft-less slot never initiates (R4-35: only a new or changed draft starts a push — a kept record's fills ride whatever push happens)
  }

  // 3. emitStep removes every non-initiating unallocated slot computeClaims did not fill (contract addition 2):
  //    a build-time slot whose target no longer fills leaves.
  for (const id of outbox.claimSlots()) {
    const v = outbox.claimSlotView(id);
    if (v !== null && !v.initiates && !v.allocated && !v.filled && !plan.fill.some((f) => f.claimId === id)) outbox.removeClaimSlot(id);
  }

  // 4. The precheck (REG-22 at the leased tip): per failure a drift re-anchor is dropped (the slot keeps its
  //    allocated id, retried at the next push), any other op is not pushed and its CS is blocked.
  const fills = plan.fill.map((f) => f.content);
  const tombs = await tombstoneBlobs(core, tombstoneAnchors(it.fold, fills));
  const failures = claimPrecheck(fills, it.fold, host, tombs, await precheckLinesOf(core, precheckBlobs(it.fold, fills, tombs)));
  const dropped = new Set<string>();
  for (const f of failures) {
    if (plan.drift.includes(f.claimId)) {
      outbox.dropClaim(f.claimId);   // the claim stays valid at its current anchor (R4-32)
      // The dropped slot stops initiating, like a blocked one: a drift re-anchor never initiates a push (R4-35)
      // and an initiating slot here would demand an unfillable board-only push every window.
      outbox.addClaimSlot(f.claimId, { initiates: false });
      dropped.add(f.claimId);
      traceClaim(core, f.claimId, 'precheck_drop', fills);
      continue;
    }
    core.claims.blockCs(f.csId, f.overlaps);
    const content = fills.find((x) => x.claim_id === f.claimId);
    raiseRegionCode(core, 'CLAIM_OVERLAP', { cs_id: f.csId, claim_id: f.claimId, overlaps: f.overlaps, path: content?.path ?? '' });
    outbox.dropClaim(f.claimId);
    // The blocked slot stops initiating: its op cannot leave until the overlap resolves, and an initiating slot
    // would demand a board-only push every window that take() can never fill (an empty-commit storm). The slot
    // keeps its allocated id and the draft; a later window's fill rides whatever push happens (re-anchor (b)'s
    // rule, R4-35), and seatEffectStep sets the flag again when the seat confirms a new or changed draft for it.
    outbox.addClaimSlot(f.claimId, { initiates: false });
    blocked.push({ csId: f.csId, overlaps: f.overlaps, claimId: f.claimId, path: content?.path ?? '' });
    traceClaim(core, f.claimId, 'precheck_block', fills);
  }

  // 5. Every passing op fills its slot (take() places filled slots in seq order with the other ops, subject to
  //    allowedInAll and the withhold — a filled slot whose claim_id has no folded record is record-creating).
  for (const f of plan.fill) {
    if (dropped.has(f.claimId) || blocked.some((x) => x.claimId === f.claimId)) continue;
    outbox.fillClaim(f.claimId, f.content);
    filled.push(f.claimId);
    // F4-70: the Draft object this fill came from (its landing retires exactly this draft, claimRejectionStep).
    const d = drafts.find((x) => x.claimId === f.claimId);
    if (d !== undefined) book.filled.set(f.claimId, d);
    else book.filled.delete(f.claimId);
    traceClaim(core, f.claimId, it.fold.claims[f.claimId] === undefined ? 'emit' : 'reanchor', [f.content]);
  }
  for (const id of plan.localOnly) traceClaim(core, id, 'local_only', []);

  // 5b. F4-72 (R4-35): a slot this build did not fill — its target went local-only, its recompute could not answer,
  //     or the precheck dropped or blocked it — stops initiating. An initiating slot that cannot fill would demand
  //     a board-only push every window that take() never fills (an empty board commit each time). The slot keeps
  //     any allocated id; its later fill rides whatever push happens, and seatEffectStep makes it initiate again
  //     when the seat confirms a new or changed draft for it (R4-35's own trigger).
  for (const id of outbox.claimSlots()) if (!filled.includes(id)) outbox.addClaimSlot(id, { initiates: false });

  // 6. REG-22 (2) / EMIT step 5: a CS block whose overlap partner no longer blocks clears — the partner was
  //    released (or went STALE) in the fold, or this build re-anchored (published) it. That CS's group is no
  //    longer returned by blockedBy at its next B1.
  const passed = plan.fill.filter((f) => !dropped.has(f.claimId) && !blocked.some((x) => x.claimId === f.claimId)).map((f) => f.claimId);
  const published = new Set(passed);
  core.claims.unblockWhere((overlaps) =>
    overlaps.split(',').every((id) => {
      const c = it.fold.claims[id];
      return c === undefined || c.state !== 'HELD' || published.has(id);
    }));
  return { blocked, filled };
}

/** ROBUST I-1: the line arrays of the precheck's anchor blobs, read for the ones the cache lacks (as the merge
 *  checks' `load` does, mergeChecks.ts ioOf): read-only git through the region service, each read put into the
 *  cache so the next build hits it. A MISSING object stays out (its pair is undecided, the fold decides). */
async function precheckLinesOf(core: EngineCore, blobs: ReadonlyArray<{ readonly blob: Oid; readonly path: string }>): Promise<Map<Oid, readonly Buffer[]>> {
  const out = new Map<Oid, readonly Buffer[]>();
  const cache = core.regions.deps.cache;
  for (const { blob, path } of blobs) {
    const cached = cache.lines(blob);
    if (cached !== undefined) {
      out.set(blob, cached);
      continue;
    }
    const b = await core.regions.bytes(blob, path);
    if (b === 'MISSING') continue;
    const l = lineArray(b);
    cache.putLines(blob, l);
    out.set(blob, l);
  }
  return out;
}

/** The resolved `<anchor commit>:<path>` → blob (or null: the commit's tree has no such path) per core (ROBUST M-3):
 *  a commit's tree never changes, so each key is read once per daemon run; a commit that cannot be read is not
 *  remembered (it may be fetched later). */
const tombMemo = new WeakMap<EngineCore, Map<string, Oid | null>>();

/** The remembered blob of `<anchor>:<path>` (the claim view's ClaimCtx.tombstoneBlob, view.ts:67's fix): null when not
 *  resolved yet (or the tree has no such path). Synchronous: the view reads memory only. */
export function tombstoneBlobKnown(core: EngineCore, anchor: Oid, path: string): Oid | null {
  return tombMemo.get(core)?.get(`${anchor}:${path}`) ?? null;
}

/** The `<anchor>:<path>` keys of the tombstones of the HELD records on `path` (predictStep resolves them before it
 *  builds its claim view). */
export function tombstoneKeysOn(state: { claims: Readonly<Record<string, { state: string; path: string; tombstones: ReadonlyArray<{ anchor: string }> }>> }, path: string): Set<string> {
  const out = new Set<string>();
  for (const c of Object.values(state.claims)) {
    if (c.state !== 'HELD' || c.path !== path) continue;
    for (const t of c.tombstones) out.add(`${t.anchor}:${path}`);
  }
  return out;
}

/** C4-16 (F4-12): the blob of each `<anchor commit>:<path>` tombstone key — the commit's tree entry at the path,
 *  one tree read per distinct unremembered commit (read-only git, L-REGION-WRITE). A commit that cannot be read, or
 *  a tree without the path, leaves its keys unresolved: those tombstones are undecided at the precheck. */
export async function tombstoneBlobs(core: EngineCore, keys: ReadonlySet<string>): Promise<Map<string, Oid>> {
  let memo = tombMemo.get(core);
  if (memo === undefined) {
    memo = new Map();
    tombMemo.set(core, memo);
  }
  const out = new Map<string, Oid>();
  const byCommit = new Map<string, string[]>();
  for (const k of keys) {
    const known = memo.get(k);
    if (known !== undefined) {
      if (known !== null) out.set(k, known);
      continue;
    }
    const at = k.indexOf(':');
    const list = byCommit.get(k.slice(0, at)) ?? [];
    list.push(k.slice(at + 1));
    byCommit.set(k.slice(0, at), list);
  }
  for (const [commit, paths] of byCommit) {
    let tree: TreeMap;
    try {
      tree = await core.repo.readTreeMap((await core.repo.readCommit(commit as Oid)).tree);
    } catch {
      continue;
    }
    for (const p of paths) {
      const e = tree.get(p);
      memo.set(`${commit}:${p}`, e === undefined ? null : e.oid);
      if (e !== undefined) out.set(`${commit}:${p}`, e.oid);
    }
  }
  return out;
}

/** The one `claim` trace event per emitted target (Task 5's TraceEvent `claim`; ids and paths only). */
function traceClaim(core: EngineCore, claimId: string, action: 'emit' | 'reanchor' | 'local_only' | 'precheck_drop' | 'precheck_block', fills: readonly Omit<ClaimOp, 'id'>[]): void {
  const content = fills.find((x) => x.claim_id === claimId);
  core.deps.trace.emit({
    kind: 'claim', peer: core.peerId, action, claim: claimId, cs: content?.cs_id ?? '', path: content?.path ?? '',
    anchor: content?.anchor !== undefined && content.anchor !== null ? String(content.anchor) : null,
    ranges: content?.ranges ?? [],
  });
}
