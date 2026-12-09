// src/claude/daemon/gate.ts — the edit gate (06 §3.5–§3.6, CCI-12…CCI-19, glossary §11; Task 10 frame, rows 1–8 and 14;
// Task 11 rows 9–13b). Answered from memory: the only file read is the target's short read, the only wait is row 8's
// pathState, and no git process runs before the reply (the pre-image settles after it, through HookRequest.afterReply).
import { createHash } from 'node:crypto';
import { C } from '../wire/constants.js';
import { registerStep } from './pipeline.js';
import { shortRead, type HeldRead } from './hookRead.js';
import { ABSENT, type Oid } from '../../git/oid.js';
import { claimLabelText } from './claudeDaemon.js';
import { requestDisplayId } from './mcpTools.js';
import { turnKeyOf } from './shadow.js';
import { confirmedInTurn } from './turnConfirmed.js';
import { ownStalenessMs, refreshForSuspect, suspectNow } from './suspect.js';
import { guardName, isTerminal } from '../../holds/record.js';
import type { ShortRead } from './hookRead.js';
import type { CarrierItem } from './carriers.js';
import type { InflightLease } from './leases.js';
import type { BlobRefCopy, ClaimViewCopy, DiskSnapshotIdCopy, Params, PredictQueryCopy, PredictResultCopy, ViewClaimCopy } from './claudeDaemon.js';
import type { Seat } from './seats.js';
import type { DaemonCtx, HookRequest } from './ctx.js';
import type { EditInput, EditTool } from '../wire/frames.js';
import type { Json } from '../../board/canonicalJson.js';

export type GateOutcome =
  | { g: 'G1'; code: string; params: Params; form: 'T1' | 'T1R' | 'other'; record: string | null }   // record: the SHADOW (tmp) id of a row-13 deny
  | { g: 'G2' | 'G3'; note: CarrierItem | null; lease: InflightLease };   // ≤ 1 note, ≤ 800

export interface EditGateRequest { seat: Seat; agentId: string | null; sessionId: string; toolName: EditTool; toolUseId: string; path: string; input: EditInput; hookProto: number; pluginVersion: string; }

/** 06 §3.5.2 rows 1–14 and 13b, first match wins. */
export const GATE_ROWS: readonly ['VERSION_RESTART', 'CC_TOO_OLD', 'WAKE_TURN', 'STATE_FILE', 'NOT_SHARED', 'PORTABILITY', 'SYMLINK', 'PATH_BUSY',
  'LOCATE', 'MOVED', 'HELDREG', 'SUSPECT', 'FOREIGN_CLAIM', 'GRANT_PAUSE', 'PASS']
  = Object.freeze(['VERSION_RESTART', 'CC_TOO_OLD', 'WAKE_TURN', 'STATE_FILE', 'NOT_SHARED', 'PORTABILITY', 'SYMLINK', 'PATH_BUSY',
    'LOCATE', 'MOVED', 'HELDREG', 'SUSPECT', 'FOREIGN_CLAIM', 'GRANT_PAUSE', 'PASS'] as const);

const g1 = (code: string, params: Params): GateOutcome => ({ g: 'G1', code, params, form: 'other', record: null });

/** A Claude Code version below the floor; an unknown or unparseable version is no refusal (as hostFloorRefusal). */
function ccBelow(have: string, need: string): boolean {
  const v3 = (v: string): number[] | null => {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
    return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
  };
  const a = v3(have);
  const b = v3(need);
  if (a === null || b === null) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] as number) < (b[i] as number);
  return false;
}

const unify = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');

/** Row 4: a repo-relative POSIX path under `<gitdir>/**` (the gitdir itself included); case folded on win32 and darwin. A gitdir outside the
 *  root holds no repo-relative path. */
export function underGitdir(path: string, repo: { root: string; gitdir: string }, platform: NodeJS.Platform): boolean {
  const fold = (s: string): string => (platform === 'win32' || platform === 'darwin' ? s.toLowerCase() : s);
  const root = fold(unify(repo.root));
  const git = fold(unify(repo.gitdir));
  if (!git.startsWith(`${root}/`)) return false;
  const rel = git.slice(root.length + 1);
  const p = fold(path);
  return p === rel || p.startsWith(`${rel}/`);
}

/** Git's blob id of the bytes (sha1 of "blob <n>\0" + bytes), computed in process: PredictQuery.disk's content key with no git process on the
 *  reply path (A10-3 as ruled, V-8). */
function blobOidOf(bytes: Buffer): Oid {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') as Oid;
}

/** The NOT_SHARED note (row 5): reason = the scope class; `quarantine: commit with git` for QUARANTINED. */
function notShared(path: string, cls: string): CarrierItem {
  const reason = cls === 'QUARANTINED' ? 'quarantine: commit with git' : cls;
  return { code: 'NOT_SHARED', params: { path, reason }, eventId: null, family: 'gate', mandatory: false, slot: 'context', tier: 0 };
}

/** CCI-13 in order (06 §3.5.2): rows 1, 2, (in a wake turn the row-9 locate early) 3, 4, 5, 6, 7, 8, 9, regionRows (10–13b, Task 11), 14.
 *  Under FREEZE the gate keeps evaluating; no transition rides the result. */
export async function evaluateEdit(req: EditGateRequest, ctx: DaemonCtx, extendFrame: (ms: number) => boolean): Promise<GateOutcome> {
  const { seat, path } = req;
  const seatId = seat.seatId ?? '';
  const eng = ctx.engine;
  // Only SUSPECT extends, at most once per request (06 §3.6.3); the early send below and row 12's refresh share this one.
  let extended = false;
  const extend = (ms: number): boolean => {
    if (extended) return false;
    extended = true;
    return extendFrame(ms);
  };
  ctx.leases.renewReads(seatId);                                         // every gate.edit run renews the seat's READ leases
  // Row 1.
  if (ctx.versions.judge(req.pluginVersion, req.hookProto) === 'restart_required') return g1('VERSION_RESTART', { v: ctx.versions.own().pluginVersion });
  // Row 2.
  if (seat.ccVersion !== null && ccBelow(seat.ccVersion, C.CC_FLOOR)) return g1('CC_TOO_OLD', { have: seat.ccVersion, need: C.CC_FLOOR });

  // The target's one short read, taken lazily and held (no hash); a G1 after it returns the hold.
  let read: { held: HeldRead | null; kind: 'ok' | 'unstable' | 'missing' | 'unreadable' } | null = null;
  const readTarget = async (): Promise<{ held: HeldRead | null; kind: 'ok' | 'unstable' | 'missing' | 'unreadable' }> => {
    if (read !== null) return read;
    const r = await shortRead(ctx.ports.fs, `${unify(ctx.repo.root)}/${path}`);
    read = { held: r.kind === 'ok' || r.kind === 'unstable' ? ctx.reads.hold(path, r) : null, kind: r.kind };
    return read;
  };
  const deny = (o: GateOutcome): GateOutcome => {
    if (read?.held) ctx.reads.unhold(read.held);
    return o;
  };
  // The doctor's gate canary (V-7, X7-21): an armed canary path is row 13's deny before anything is read or predicted.
  const canary = canaryOn(ctx, path);
  if (canary !== null) return canary;
  const scratch: GateScratch = { query: null, read: null, view: null, fresh: null };
  gateScratch.set(req, scratch);
  // Row 9's locate and predict: once; the claim view read here is kept with the lease (X-20).
  let predicted = false;
  let prediction: PredictResultCopy | null = null;
  let view: ClaimViewCopy | null = null;
  const predictNow = async (): Promise<PredictResultCopy | null> => {
    if (predicted) return prediction;
    predicted = true;
    const r = await readTarget();
    const regions = ctx.bindings.regions;
    view = regions.claimView();
    if (r.kind === 'unreadable') return (prediction = null);           // locate failure: no prediction (row 9 → row 13)
    const disk: DiskSnapshotIdCopy | 'unstable' = r.held === null ? { kind: 'disk', path, oid: blobOidOf(Buffer.alloc(0)) }
      : r.held.unstable ? 'unstable' : { kind: 'disk', path, oid: blobOidOf(r.held.bytes) };
    const vb = ctx.views.get(seatId, path);
    const viewBlob: BlobRefCopy | null = vb === null || vb.oid === ABSENT ? null : { kind: 'disk', path, oid: vb.oid };
    const query: PredictQueryCopy = {
      seat: seatId, agent: req.agentId ?? '', tool: req.toolName, input: req.input as unknown as Json, path, disk, viewBlob,
      turn: { origin: seat.turn.origin === 'wake' ? 'wake' : 'prompt', firstConfirmedInTurn: confirmedInTurn(ctx, seat) },
    };
    scratch.query = query;
    scratch.read = r.held === null ? { kind: 'missing' } : { kind: r.held.unstable ? 'unstable' : 'ok', bytes: r.held.bytes, stat: r.held.stat };
    scratch.view = view;
    prediction = await regions.predict(query);
    return prediction;
  };

  // Fix round 1 (item 10): a throw past the read (predict, pathState, a lease) returns the held read before it propagates.
  try {
    // Row 3 (CCI-38 hook point): only in a wake-originated turn, with the prediction computed first.
    if (seat.turn.origin === 'wake') {
      const p = await predictNow();
      const a = ctx.bindings.wakeScope.gateEdit(seatId, path, p, ctx.prefs().wakeTurnEdits);
      if (a !== 'allow') return deny(g1('WAKE_TURN', { mode: a.deny, path }));
    }
    // Row 4.
    if (underGitdir(path, ctx.repo, process.platform)) return deny(g1('STATE_FILE', { path }));
    // Row 5: not LIVE → G2 with the NOT_SHARED note and an INFLIGHT lease, no claim, no predict (P4X-08). New-file fix: a new path (absent
    // from A) is classed by D6, its size rule over the Write's content (U10: > 1 MiB new file); D6's portability row is left to row 6,
    // which denies a new non-portable name (G1 PORTABILITY) where row 5 would only add a note.
    const fresh = !eng.A().has(path);
    const content = req.input.content;
    const scope = eng.scopeOf(path, fresh && req.toolName === 'Write' && typeof content === 'string' ? Buffer.byteLength(content, 'utf8') : undefined);
    if (scope.cls !== 'LIVE' && !(fresh && scope.cls === 'NOT_ADMITTED' && scope.reason === 'portability')) {
      const held = read === null ? null : (read as { held: HeldRead | null }).held;
      const lease = ctx.leases.acquireInflight({ toolUseId: req.toolUseId, seatId, agentId: req.agentId, sessionId: req.sessionId, path, foldHeight: eng.foldedHeight(),
        pre: null, approximate: held?.unstable ?? false, synthetic: false, preHeld: held, view: null, tentative: null });
      // Fix round 1: a pending new path (not yet admitted by a tick: maybe ignored, attributes unknown) gets no note, since it may still be
      // shared, and no claim; the Post and the next tick decide it.
      return { g: 'G2', note: scope.pending === true ? null : notShared(path, scope.cls), lease };
    }
    // Row 12's extend within 100 ms of the request (06 §2, CCI-17). Fix round 2 (item 1): only when this PC is suspect (suspectNow) and the
    // claim view shows an own claim of this seat on the path is the target read and predicted this early, and only to decide the extend
    // (an own touch: row 12 will refresh). That read and prediction are then dropped: rows 7–9 read and predict again after row 8's wait,
    // so a peer apply landing during the wait is in the lease's pre-image (the K1 base) and in row 9's prediction.
    // Ruling: the extend is not sent from suspectNow and the claim view alone, since an edit with no own touch must not extend (the plan's
    // "No own touch: no extend" cell). A touch suspect-marked per claim (PRO-37's SuspectPort, noSuspect before Plan 6) while this PC is
    // not suspect is known from the prediction only, so its extend is sent at row 12, after row 8.
    if (suspectNow(eng, ctx.ports.clock) && ownClaimOn(ctx.bindings.regions.claimView(), path, eng.peer(), seatId)) {
      const p = await predictNow();
      if (p !== null && p.status !== 'locate_failed' && p.ownTouches.length > 0) extend(C.SUSPECT_DEADLINE_MAX_MS);
      const early = (read as { held: HeldRead | null } | null)?.held ?? null;
      if (early !== null) ctx.reads.unhold(early);
      read = null;
      predicted = false;
      prediction = null;
      view = null;
      scratch.query = null;
      scratch.read = null;
      scratch.view = null;
    }
    // Row 6: a new path (absent from A) failing DAT portability.
    if (!eng.A().has(path)) {
      const port = eng.portability(path);
      if (!port.ok) return deny(g1('PORTABILITY', { path, reason: port.reason, suggestion: port.suggestion }));
    }
    // Row 7: a symlink checked out as a file (core.symlinks=false); the target is the file's bytes, trimmed. Fail-safe (fix round 1): a 120000
    // entry that lstat shows as a regular file is denied whatever core.symlinks read at bind; a real symlink on disk reads 'unreadable' and passes.
    if (eng.modeOf(path) === '120000') {
      const r = await readTarget();
      if (!eng.symlinksEnabled() || r.kind === 'ok' || r.kind === 'unstable') {
        return deny(g1('SYMLINK', { path, target: r.held === null ? '' : r.held.bytes.toString('utf8').trim() }));
      }
    }
    // Row 8: the one permitted wait (≤ WRITER_GATE_WAIT_MS, Writer.pathState).
    if ((await eng.pathState(path)) === 'busy') return deny(g1('PATH_BUSY', { path }));
    // Row 9, then rows 10–13b.
    const p = await predictNow();
    const region = await regionRows(req, p, ctx, extend);
    if (region !== null) return region.g === 'G1' ? deny(region) : region;
    // Row 14: G3 under publish pause OFFLINE or AUTH, else G2; the INFLIGHT lease with the held pre-image and the prediction as fence state
    // (the fresh one after a SUSPECT refresh).
    const pause = eng.publishPause();
    const held = (read as { held: HeldRead | null } | null)?.held ?? null;
    const lease = ctx.leases.acquireInflight({ toolUseId: req.toolUseId, seatId, agentId: req.agentId, sessionId: req.sessionId, path, foldHeight: eng.foldedHeight(),
      pre: null, approximate: held?.unstable ?? false, synthetic: false, preHeld: held, view: scratch.view ?? view, tentative: scratch.fresh ?? p });
    return { g: pause === 'OFFLINE' || pause === 'AUTH' ? 'G3' : 'G2', note: null, lease };
  } catch (e) {
    const held = (read as { held: HeldRead | null } | null)?.held ?? null;
    if (held !== null) ctx.reads.unhold(held);
    throw e;
  }
}

// ---- Task 11: rows 10–13b, the per-turn counters, the canary --------------------------------------------------------------

/** What row 9 left for regionRows: the one PredictQuery (re-asked only after a SUSPECT refresh), the target's short read (the K1
 *  base), the claim view read at this Pre, and the fresh prediction of a refresh (the lease's TENTATIVE fence state). */
interface GateScratch { query: PredictQueryCopy | null; read: ShortRead | null; view: ClaimViewCopy | null; fresh: PredictResultCopy | null; }
const gateScratch = new WeakMap<EditGateRequest, GateScratch>();

/** Per-daemon gate memory: the T1/T1R counter (cids denied per seat turn), the armed canaries. */
interface GateState {
  cids: Map<string, { turn: string; cids: Set<string> }>;
  canaries: Map<string, { armedMono: number; hit: boolean }>;
}
const gateStates = new WeakMap<DaemonCtx, GateState>();
function stateOf(ctx: DaemonCtx): GateState {
  let s = gateStates.get(ctx);
  if (s === undefined) {
    s = { cids: new Map(), canaries: new Map() };
    gateStates.set(ctx, s);
  }
  return s;
}

/** Additive (Task 11): PredictQuery.turn.firstConfirmedInTurn's notes (fix round 1: kept in turnConfirmed.ts, which the edit Post and
 *  the TXN close fill from their confirmations' drafts). */
export { noteConfirmedInTurn } from './turnConfirmed.js';

/** A claim of this seat (peer and seat) on the path in the claim view: row 12 may apply to an edit of it. */
function ownClaimOn(view: ClaimViewCopy | null, path: string, peer: string, seatId: string): boolean {
  return view?.claims.some((c) => c.path === path && c.holder.peer === peer && c.holder.seat === seatId) ?? false;
}

/** Claim order (REG-30): tier 0 folded (height, line), tier 1 TENTATIVE (local seq). */
const byOrder = (a: ViewClaimCopy, b: ViewClaimCopy): number => a.order.tier - b.order.tier || a.order.a - b.order.a || a.order.b - b.order.b;
/** A claim STALE in the claim view: the view holds none (glossary §3); a double's entry may carry `stale: true`. */
const isStale = (c: ViewClaimCopy): boolean => (c as { stale?: unknown }).stale === true;
/** The anchor verifiedLabel is asked at: a folded claim's anchor, else the view's tip. */
function anchorOf(c: ViewClaimCopy, view: ClaimViewCopy | null): Oid {
  const s = c.source as { kind?: unknown; anchor?: unknown } | null;
  return (s?.kind === 'folded' && typeof s.anchor === 'string' ? s.anchor : view?.tip ?? '') as Oid;
}

/** Row 11 (HLD-21, R5-31): a predicted range within ±1 line of a held range of an ON_DISK PATCH with non-empty guards. The ranges are
 *  EngineView.heldRanges; the record named is the first such record on the path (ULID order). */
function heldRegHit(ctx: DaemonCtx, path: string, lines: ReadonlyArray<readonly [number, number]>): Params | null {
  const held = ctx.engine.heldRanges(path);
  if (held.length === 0 || lines.length === 0) return null;
  const near = lines.some(([a, b]) => held.some(([lo, hi]) => a <= hi + 1 && b >= lo - 1));
  if (!near) return null;
  const rec = ctx.engine.registry().byPath(path)
    .filter((r) => !isTerminal(r) && r.kind === 'PATCH' && r.residence === 'ON_DISK' && r.guards.length > 0)
    .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))[0];
  if (rec === undefined) return null;
  const author = rec.peer_authors[0];
  return { path, rid: requestDisplayId(rec.id), origin: rec.origin, author: author === undefined ? '' : ctx.engine.displayName(author), reason: guardName(rec.guards[0]!) };
}

/** A10-4: rows 10 MOVED, 11 HELDREG, 12 SUSPECT, 13 FOREIGN CLAIM (K1), 13b GRANT PAUSE on row 9's prediction (or a fresh predict after
 *  a SUSPECT refresh); null = no region outcome. Touches on a claim STALE in (absent from) the seat's claim view and reason <imports> never
 *  deny. A locate failure (or no prediction) skips to row 13 with no prediction: no outcome. */
export async function regionRows(req: EditGateRequest, p: PredictResultCopy | null, ctx: DaemonCtx, extend: (ms: number) => boolean): Promise<GateOutcome | null> {
  if (p === null || p.status === 'locate_failed') return null;
  const scratch = gateScratch.get(req) ?? { query: null, read: null, view: null, fresh: null };
  const regions = ctx.bindings.regions;
  const seatId = req.seat.seatId ?? '';
  const peer = ctx.engine.peer();
  const path = req.path;
  let view = scratch.view ?? regions.claimView();
  // Row 10: only with a view blob in memory for this path.
  if (scratch.query?.viewBlob != null && p.moved !== null) return g1('MOVED', { path, label: claimLabelText(p.moved.fromLabel) });
  // Row 11.
  const heldReg = heldRegHit(ctx, path, p.diskLines);
  if (heldReg !== null) return g1('HELDREG', heldReg);
  // Row 12 (PRO-37 holder self-guard): an own touch marked SUSPECT, or this PC itself suspect.
  let pp = p;
  if (p.ownTouches.length > 0 && (p.ownTouches.some((t) => t.suspect) || suspectNow(ctx.engine, ctx.ports.clock))) {
    const clock = ctx.ports.clock;
    const r = await refreshForSuspect(ctx.engine, extend, clock);
    const lost = (claimId: string): GateOutcome => {
      const c = view?.claims.find((x) => x.claimId === claimId) ?? scratch.view?.claims.find((x) => x.claimId === claimId);
      const label = claimLabelText(regions.verifiedLabel(claimId, c === undefined ? (view?.tip ?? '') as Oid : anchorOf(c, view)));
      const stale = ownStalenessMs(ctx.engine, clock) ?? ctx.engine.offline().offlineForMs;
      return g1('SUSPECT_LOST', { label, dur_s: Math.floor(stale / 1_000) });
    };
    const first = (p.ownTouches.find((t) => t.suspect) ?? p.ownTouches[0]!).claimId;
    if (r === 'timeout') return lost(first);
    const fresh = regions.claimView();
    for (const t of p.ownTouches) {
      const c = fresh?.claims.find((x) => x.claimId === t.claimId);
      if (c === undefined || isStale(c) || c.holder.peer !== peer || c.holder.seat !== seatId) return lost(t.claimId);
    }
    view = fresh;
    scratch.view = fresh;                                                   // fix round 1: the lease's view is the fresh one, like its tentative
    if (scratch.query !== null) {
      pp = await regions.predict(scratch.query);
      scratch.fresh = pp;
    }
  }
  // Row 13: foreign touches over the claim view (REG-19 seat-level foreignness: the seat's own subagents are not foreign).
  const inView = new Map((view?.claims ?? []).map((c) => [c.claimId, c]));
  const seen = new Set<string>();
  const foreign: ViewClaimCopy[] = [];
  for (const t of pp.touches) {
    if (t.reason === '<imports>' || seen.has(t.claimId)) continue;
    const c = inView.get(t.claimId);
    if (c === undefined || isStale(c) || (c.holder.peer === peer && c.holder.seat === seatId)) continue;
    seen.add(t.claimId);
    foreign.push(c);
  }
  foreign.sort(byOrder);
  if (foreign.length > 0) {
    const k = foreign[0]!;
    const disk: ShortRead = scratch.read ?? { kind: 'missing' };
    const pre = await ctx.shadows.prerecord(req.seat, req.agentId, path, k.claimId, foreign.map((c) => c.claimId), req.input, disk);
    if (pre === null) return null;                                          // no buildable post-image: G2, the Post decides (06 §3.5.3)
    // TurnItems lists the record once per turn (INV-ONE-EVENT: repeats on the key update the same record).
    if (!ctx.items.forTurn(seatId).some((x) => x.kind === 'denied' && x.id === pre.id)) ctx.items.record(seatId, req.agentId, 'denied', pre.id);
    const turn = turnKeyOf(req.seat);
    const hook = await ctx.bindings.coordHooks.onK1Deny({
      seat: seatId, agent: req.agentId ?? '', toolUseId: req.toolUseId, turnId: turn, path, claimId: k.claimId, holdId: pre.id, newRecord: pre.newRecord,
      holders: foreign.map((c) => ({ peer: c.holder.peer, seat: c.holder.seat, claimId: c.claimId, sibling: c.holder.peer === peer, siblingClaimOpKey: null })),
      hunksInBase: pp.hunksInBase,
    });
    // Fix round 2 (item 3): the SHADOW may have ended (a fold, a drop) since the prerecord; the conversion then creates the record under a
    // new id, which the reply's {rid} and the TurnItems entry (renamed by currentId) name. The deny files keep the pre-recorded id.
    const current = ctx.shadows.currentId(pre.id);
    const st = stateOf(ctx).cids;
    let e = st.get(seatId);
    if (e === undefined || e.turn !== turn) { e = { turn, cids: new Set() }; st.set(seatId, e); }
    const form: 'T1' | 'T1R' = e.cids.has(k.claimId) ? 'T1R' : 'T1';
    e.cids.add(k.claimId);
    return {
      g: 'G1', code: 'CLAIM_HELD_DENY', form, record: pre.id,
      params: { cid: hook?.cid ?? k.claimId, rid: current !== pre.id ? requestDisplayId(current) : hook?.rid ?? requestDisplayId(pre.id), holder: ctx.engine.displayName(k.holder.peer),
        label: claimLabelText(regions.verifiedLabel(k.claimId, anchorOf(k, view))), repeat: pre.repeat, escalate: pre.repeat >= C.REPEAT_DENY_ESCALATE_AT ? 1 : 0 },   // Params carry no boolean: 1 = the escalation clause
    };
  }
  // Row 13b: an own touch whose claim has an active go-first grant to another seat (the prediction's granted, or coordHooks.grantPaused).
  for (const t of pp.ownTouches) {
    if (!t.granted && !ctx.bindings.coordHooks.grantPaused(seatId, t.claimId)) continue;
    const c = inView.get(t.claimId);
    const grant = c?.grant ?? null;
    return g1('GRANT_PAUSE', {
      label: claimLabelText(c === undefined ? null : regions.verifiedLabel(c.claimId, anchorOf(c, view))),
      requester: grant === null ? '?' : ctx.engine.displayName(grant.grantee.peer), rid: grant === null ? '?' : requestDisplayId(grant.req_id),
    });
  }
  return null;
}

/** The trace `hook` row of a gate answer (g1 with its code, g2, g3). */
export function traceGate(ctx: DaemonCtx, r: HookRequest, toolUseId: string, o: { g: 'G1' | 'G2' | 'G3'; code?: string; form?: 'T1' | 'T1R' | 'other' }): void {
  ctx.trace.emit({ kind: 'hook', peer: ctx.seats.peerId(), seat: r.seat.seatId, event: 'PreToolUse', promptId: r.frame.h.prompt_id, toolUseId,
    outcome: o.g === 'G1' ? 'g1' : o.g === 'G2' ? 'g2' : 'g3', code: o.g === 'G1' ? o.code ?? null : null, ...(o.g === 'G1' && o.form !== undefined ? { form: o.form } : {}) });
}

/** Runs fn after the reply is written (HookRequest.afterReply, the server's queue); a request without one (a unit harness) runs it on the
 *  next macrotask, never inside the reply path. */
export function afterReply(r: HookRequest, ctx: DaemonCtx, fn: () => Promise<void>): void {
  const run = (): Promise<void> => fn().catch((e: unknown) => {
    ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where: 'gate.afterReply', error: e instanceof Error ? e.name : 'unknown' });
  });
  if (r.afterReply !== undefined) r.afterReply.push(run);
  else setImmediate(() => { void run(); });
}

/** The gate.edit step (PreToolUse of an edit-class tool): G1 → the deny; G2/G3 → the note (≤ 1) and, after the reply, the pre-image's settle
 *  (one hash-object without -w) handed to the lease with setPre (A8-2). */
registerStep('gate.edit', async (r, d, ctx) => {
  const p = r.frame.payload;
  if (p.event !== 'PreToolUse' || p.gating !== 'edit') return;
  const h = r.frame.h;
  const out = await evaluateEdit({ seat: r.seat, agentId: h.agent_id, sessionId: h.session_id, toolName: p.tool_name, toolUseId: p.tool_use_id, path: p.path,
    input: p.tool_input, hookProto: h.hook_proto, pluginVersion: h.plugin_version }, ctx, (ms) => r.extend(ms));
  if (out.g === 'G1') {
    traceGate(ctx, r, p.tool_use_id, { g: 'G1', code: out.code, form: out.form });
    d.deny = { code: out.code, params: out.params, form: out.form };
    const record = out.record;
    if (record !== null) afterReply(r, ctx, async () => { await ctx.shadows.convert(record); });   // 06 §3.6.6 step 5, after the reply
    return;
  }
  traceGate(ctx, r, p.tool_use_id, { g: out.g });
  if (out.note !== null) d.items.push(out.note);
  const lease = out.lease;
  const held = lease.preHeld;
  if (held === null) return;
  afterReply(r, ctx, async () => {
    if (ctx.leases.inflight(lease.toolUseId)?.preHeld !== held) return;   // released before the reply went out: its hold is already returned
    ctx.leases.setPre(lease.toolUseId, await ctx.reads.settle(held));
  });
});

/** The doctor canary's life after arming (V-7). */
export const CANARY_TTL_MS = 30_000;
const CANARY_PATH = /^\.cowork-doctor-canary\/([^/]+)\.py$/;

/** Row 13's deny for an armed canary path (V-7): the synthetic whole-file foreign claim of holder doctor-<nonce> overlaps without a
 *  prediction; no K1 record, no SHADOW, no TurnItems entry; the nonce is marked hit. */
function canaryOn(ctx: DaemonCtx, path: string): GateOutcome | null {
  const m = CANARY_PATH.exec(path);
  if (m === null) return null;
  const nonce = m[1]!;
  const c = stateOf(ctx).canaries.get(nonce);
  if (c === undefined || ctx.ports.clock.monoMs() - c.armedMono > CANARY_TTL_MS) return null;
  c.hit = true;
  const seatKey = createHash('sha256').update(`cowork-doctor-${nonce}`, 'utf8').digest('hex');
  return { g: 'G1', code: 'CLAIM_HELD_DENY', form: 'T1', record: null,
    params: { cid: `doctor-${nonce}`, rid: requestDisplayId(seatKey), holder: `doctor-${nonce}`, label: '?', repeat: 1, escalate: 0 } };
}

/** Doctor's gate canary (Plan 7 X7-21; verify pass V-7): an in-memory synthetic foreign claim on `.cowork-doctor-canary/<nonce>.py`,
 *  expiring 30 s after arming; never folded, published, recorded or shown to Plan 4. */
export function canaryArm(ctx: DaemonCtx, nonce: string): void {
  stateOf(ctx).canaries.set(nonce, { armedMono: ctx.ports.clock.monoMs(), hit: false });
}
/** Unknown or expired nonce → {hit: false}; disarming twice → {hit: false}. */
export function canaryDisarm(ctx: DaemonCtx, nonce: string): { hit: boolean } {
  const m = stateOf(ctx).canaries;
  const c = m.get(nonce);
  m.delete(nonce);
  if (c === undefined || ctx.ports.clock.monoMs() - c.armedMono > CANARY_TTL_MS) return { hit: false };
  return { hit: c.hit };
}
