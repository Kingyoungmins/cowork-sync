// Algorithm EMIT (04-regions §3.5; REG-08…REG-11, REG-18, REG-22, REG-32; PRO-31; R4-07, R4-30, R4-32, R4-35)
// — Task 14. computeClaims recomputes one fill per target (a confirmed store draft or an own HELD claim
// record) against the board commit being built (C on a code push, TIP on a board-only push — the caller
// passes that commit's code oid and tree); claimPrecheck re-runs the fold's overlap rule (foldOverlap) over
// the fills before take(); saveReleaseDue is PRO-32 (a)–(b) as a predicate (R4-07). Writes nothing (REG-35):
// the caller reads the EmitPlan and fills, drops or removes the claim slots. One direct fold-mode mapping per
// target (L-ONE-MAPPER, never composed through an intermediate, no deadline); the fold at the leased tip is
// already in inp.state, so no git command runs here.
import { mapRangesLines, editDistance, D_REANCHOR } from '../regions/mapper.js';
import { foldOverlap, type FoldLines, type OverlapClaim } from '../regions/foldOverlap.js';
import { lineArray } from '../regions/lines.js';
import { isOid, type Oid } from '../git/oid.js';
import type { TreeMap } from '../git/repo.js';
import type { BlobRef, DiskSnapshotId, Ranges, RegionTable } from '../regions/types.js';
import type { ClaimHostView } from './host.js';
import type { Draft } from './types.js';
import type { ClaimRec, FoldState } from '../board/fold.js';
import type { ClaimOp, ClaimLabel } from '../board/ops.js';

/** The publish-time input: the leased tip's fold, the code commit being pushed and what it changes (R4-32). */
export interface EmitInput {
  readonly host: ClaimHostView;
  readonly liveCode: Oid;
  readonly liveTree: TreeMap;
  readonly changedPaths: ReadonlySet<string>;
  readonly state: FoldState;
  /** The confirmed drafts EMIT targets (default: every store draft). emitStep leaves out the drafts whose op
   *  folded claim_invalid (F4-70: never re-sent, R4-28). */
  readonly drafts?: readonly Draft[];
}

/** What one publish build fills: the ops to slot-fill, the targets that stay local-only (REG-09: a draft whose
 *  unit is absent from T, or whose rows the tip no longer has — its slot stays unfilled and pending), the drift
 *  re-anchors (REG-11 (b)). A target in neither list keeps its current state. */
export interface EmitPlan {
  readonly fill: ReadonlyArray<{ readonly claimId: string; readonly content: Omit<ClaimOp, 'id'> }>;
  readonly localOnly: readonly string[];
  readonly drift: readonly string[];
}

type Fill = Omit<ClaimOp, 'id'>;
export type { Fill };
type Tomb = { anchor: string; ranges: Array<[number, number]> };

const asRows = (rs: Ranges): Array<[number, number]> => rs.map(([lo, hi]) => [lo, hi] as [number, number]);
const label = (l: ClaimLabel): ClaimLabel => ({ kind: l.kind, qualname: l.qualname, simple: l.simple, type: l.type, disc: l.disc });
const wholeRows = (post: readonly Buffer[]): Array<[number, number]> => (post.length === 0 ? [] : [[1, post.length]]);

/** The line array of `ref` (REG-01): a stored blob oid through the service (a MISSING object answers null —
 *  the caller's degrade), a disk snapshot through its pinned bytes (REG-35: never through cat-file). */
async function linesOf(host: ClaimHostView, ref: BlobRef, path: string): Promise<readonly Buffer[] | null> {
  if (typeof ref === 'string') {
    const l = await host.regions.lines(ref, path);
    return l === 'MISSING' ? null : l;
  }
  return lineArray(host.store.snapshots.bytes(ref as DiskSnapshotId));
}

/** The union of the extents of `t`'s leaf units containing any image line (EMIT step 4); null when none does. */
function leafExtents(t: RegionTable, img: Ranges): Array<[number, number]> | null {
  const out: Array<[number, number]> = [];
  for (const u of t.units) {
    if (!u.leaf || u.residue) continue;
    if (!u.ranges.some(([lo, hi]) => img.some(([a, b]) => a <= hi && lo <= b))) continue;
    for (const [lo, hi] of u.ranges) out.push([lo, hi] as [number, number]);
  }
  return out.length > 0 ? out : null;
}

const spansHit = (spans: Ranges, img: Ranges): boolean => spans.some(([lo, hi]) => img.some(([a, b]) => a <= hi && lo <= b));

/** EMIT steps 3–4 for a draft's mapped image: the extents in T of the leaf units containing any image line; when
 *  T's error spans cover them, the path's last-good table (REG-18) answers instead, else the whole file
 *  (`granularity: 'file'`, `[[1, lineCount(T)]]`); a unit absent in T (no covering unit, no error span — a new
 *  unit) → null: the draft stays local-only (step 3). A NO_TABLE path (classes 1–3/5) is a file claim (REG-06). */
async function snapOf(host: ClaimHostView, p: string, oid: Oid, img: Ranges, post: readonly Buffer[], granularity: 'symbol' | 'block' | 'file'): Promise<{ ranges: Array<[number, number]>; granularity: 'symbol' | 'block' | 'file' } | null> {
  if (img.length === 0) return null;
  if (granularity === 'file') return { ranges: wholeRows(post), granularity: 'file' };
  const t = await host.regions.table(oid, p, { epochBase: host.epochBase() });
  if ('kind' in t) return { ranges: wholeRows(post), granularity: 'file' };   // a NO_TABLE path: the file form (REG-06)
  if (spansHit(t.errorSpans, img)) {   // REG-18: the error spans are checked before T's units are used
    const good = host.store.cache.lastGood(p, img);
    const g = good === null ? null : leafExtents(good.table, img);
    if (g !== null) return { ranges: g, granularity };
    return { ranges: wholeRows(post), granularity: 'file' };
  }
  const u = leafExtents(t, img);
  return u === null ? null : { ranges: u, granularity };   // no unit covers the image: local-only (EMIT step 3)
}

/** D(anchor blob, TIP[p]) past D_reanchor (glossary §20, REG-11 (b)): only an image-granular HELD record on a
 *  path this push does not change can drift; an uncached pair is not drift this build (the fold decides at
 *  landing — editDistance answers null once D exceeds its cap, so cap = D_reanchor). */
function driftOf(inp: EmitInput, c: ClaimRec): boolean {
  if (c.granularity === 'file' || inp.changedPaths.has(c.path)) return false;
  const tip = inp.liveTree.get(c.path);
  if (tip === undefined || c.base_blob === null || !isOid(c.base_blob)) return false;
  const a = inp.host.store.cache.lines(c.base_blob);
  const t = inp.host.store.cache.lines(tip.oid);
  if (a === undefined || t === undefined) return false;
  return editDistance(a, t, D_REANCHOR) === null;
}

/** The targets EMIT recomputes for one build (04 §3.5 step 2; R4-32): every confirmed draft on a path this push
 *  changes, and every HELD record of this daemon's live seats on a changed path (Re-anchor (a)) or past
 *  D_reanchor from TIP[p] (Re-anchor (b), image granularity only). emitStep reads it for the build-time slots. */
export function findTargets(inp: EmitInput): Array<{ claimId: string; draft: Draft | null; rec: ClaimRec | null; drift: boolean }> {
  const out: Array<{ claimId: string; draft: Draft | null; rec: ClaimRec | null; drift: boolean }> = [];
  for (const d of inp.drafts ?? inp.host.store.drafts()) {
    out.push({ claimId: d.claimId, draft: d, rec: null, drift: false });   // every (targetable) draft, at every build (R4-32)
  }
  const own = inp.host.localSeats();
  for (const [claimId, c] of Object.entries(inp.state.claims)) {
    if (c.holder.peer !== inp.host.self || !own.has(c.holder.seat) || c.state !== 'HELD') continue;
    const drift = driftOf(inp, c);
    if (!inp.changedPaths.has(c.path) && !drift) continue;
    out.push({ claimId, draft: null, rec: c, drift });
  }
  return out;
}

/** The EMIT recompute of one draft against `liveCode`/`liveTree` (04 §3.5 steps 2–4, the draft half): the fill to
 *  slot, or null when the draft stays local-only this build (REG-09: a non-LIVE path, an unreadable image,
 *  a path absent from the tip, a TOMBSTONE image, a unit absent in T). Also what seatEffectStep's
 *  initiating-slot decision reads (R4-35: the same EMIT verdict, computed once at the confirm). */
export async function draftFill(host: ClaimHostView, d: Draft, liveCode: Oid, liveTree: TreeMap): Promise<Fill | null> {
  const regionSpec = host.regionSpec;
  const p = d.path;
  if (host.scope(p) !== 'LIVE') return null;   // REG-32: a local-only draft
  const src = await linesOf(host, d.srcBlob, p);
  if (src === null) return null;
  const tip = liveTree.get(p);
  const holder = { peer: d.seat.peer, seat: d.seat.seat, agent: d.agent };
  if (tip === undefined) {
    // The path is absent from the live tip: a local-only draft (REG-09 — a draft is never an absent-path op;
    // a vanished path is the record branch's tombstone, R1-097).
    return null;
  }
  const post = await linesOf(host, tip.oid, p);
  if (post === null) return null;
  const base: Fill = { type: 'claim', claim_id: d.claimId, path: p, anchor: liveCode, base_blob: tip.oid, ranges: [], tombstones: [], granularity: d.granularity, label: label(d.label), regionSpec, cs_id: d.csId, holder };
  const img = mapRangesLines(src, post, d.srcRanges, 'fold');
  if (img === 'TOMBSTONE') return null;   // the draft's rows are gone from the tip (R4-32)
  if (img === 'WHOLE_FILE' || d.granularity === 'file') return { ...base, ranges: wholeRows(post), granularity: 'file' };
  const s = await snapOf(host, p, tip.oid, img, post, d.granularity);
  if (s === null) return null;
  return { ...base, ranges: s.ranges, granularity: s.granularity };
}

/** The recompute of one target (04 §3.5 steps 2–4). `fill: null` → no fill this build; `localOnly` → a draft
 *  that keeps holding locally only (REG-09, R4-32); a record whose recompute cannot answer keeps its anchor
 *  (a failed drift re-anchor is retried at the next push, R4-32). */
async function recompute(inp: EmitInput, tgt: { claimId: string; draft: Draft | null; rec: ClaimRec | null }): Promise<{ fill: Fill | null; localOnly: boolean }> {
  const { host, liveCode, liveTree } = inp;
  // ---- The draft branch (04 §3.5 step 2; REG-09; the absent-path form of a whole-file move, R1-097) ----
  if (tgt.draft !== null) {
    const fill = await draftFill(host, tgt.draft, liveCode, liveTree);
    return { fill, localOnly: fill === null };
  }
  // ---- The record branch (Re-anchor (a)/(b); REG-32; REG-10's tombstones; R1-096, R1-097) ----
  const c = tgt.rec!;
  const regionSpec = host.regionSpec;
  const p = c.path;
  if (host.scope(p) !== 'LIVE') return { fill: null, localOnly: false };   // REG-32: never re-anchored onto a non-LIVE path
  // `anchor` is the record's anchor blob (base_blob = anchor:path), the source of the mapping; a tombstone keeps the
  // record's last anchor itself — its live-code commit `c.anchor` (04 §3.5 "each tombstone keeping its own anchor",
  // glossary §7 tombstones[{anchor, ranges}]; the fold reads the path from that commit's tree, C4-16).
  const anchor = c.base_blob !== null && isOid(c.base_blob) ? c.base_blob : null;
  const lastAnchor = c.anchor;
  const tip = liveTree.get(p);
  if (tip === undefined) {
    // The path is absent from the live tip (a whole-file move away): the absent-path form — a tombstone at the
    // record's last anchor, base_blob null (isAbsentPathForm; R1-097, PRO-17).
    if (anchor === null) return { fill: null, localOnly: false };
    return {
      localOnly: false,
      fill: { type: 'claim', claim_id: tgt.claimId, path: p, anchor: liveCode, base_blob: null, ranges: [], tombstones: [...c.tombstones.map((t) => ({ anchor: t.anchor, ranges: [...t.ranges] })), { anchor: lastAnchor, ranges: [...c.ranges] }], granularity: c.granularity, label: label(c.label), regionSpec, cs_id: c.cs_id, holder: { peer: c.holder.peer, seat: c.holder.seat, agent: c.holder.agent }, ...(c.reserved_for_req !== undefined ? { reserved_for_req: c.reserved_for_req } : {}) },
    };
  }
  const post = await linesOf(host, tip.oid, p);
  if (post === null || anchor === null) return { fill: null, localOnly: false };   // keep the anchor (REG-31's degrade)
  const src = await linesOf(host, anchor, p);
  if (src === null) return { fill: null, localOnly: false };
  const tomb: Tomb[] = c.tombstones.map((t) => ({ anchor: t.anchor, ranges: [...t.ranges] }));
  const base: Fill = { type: 'claim', claim_id: tgt.claimId, path: p, anchor: liveCode, base_blob: tip.oid, ranges: [], tombstones: tomb, granularity: c.granularity, label: label(c.label), regionSpec, cs_id: c.cs_id, holder: { peer: c.holder.peer, seat: c.holder.seat, agent: c.holder.agent }, ...(c.reserved_for_req !== undefined ? { reserved_for_req: c.reserved_for_req } : {}) };
  if (c.granularity === 'file') {
    if (post.length === 0) return { fill: null, localOnly: false };   // an emptied file claims nothing: keep the anchor
    return { fill: { ...base, ranges: wholeRows(post) }, localOnly: false };
  }
  const img = mapRangesLines(src, post, c.ranges, 'fold');
  if (img === 'WHOLE_FILE') return { fill: null, localOnly: false };   // past D_CAP: the fold would refuse the placement anyway
  if (img === 'TOMBSTONE') {
    // REG-10: every line the claim covered is gone from the tip — a tombstone at the record's last anchor,
    // base_blob = the tip's (non-null: the path still exists) (R1-097).
    return { fill: { ...base, ranges: [], tombstones: [...tomb, { anchor: lastAnchor, ranges: [...c.ranges] }] }, localOnly: false };
  }
  if (img.length === 0) return { fill: null, localOnly: false };
  return { fill: { ...base, ranges: asRows(img) }, localOnly: false };   // the direct mapping image, unsnapped (R1-096)
}

/** 04 §3.5 Algorithm EMIT: the fill per target, the local-only set and the drift re-anchors. A recomputation
 *  that throws (a missing object, a failed read) skips the target — it keeps its current state and the next
 *  build recomputes (never "no conflict", REG-31). */
export async function computeClaims(inp: EmitInput): Promise<EmitPlan> {
  const fill: Array<{ claimId: string; content: Fill }> = [];
  const localOnly: string[] = [];
  const drift: string[] = [];
  for (const tgt of findTargets(inp)) {
    if (tgt.drift) drift.push(tgt.claimId);
    let r: { fill: Fill | null; localOnly: boolean };
    try {
      r = await recompute(inp, tgt);
    } catch {
      continue;   // the target keeps its current state (REG-31's degrade)
    }
    if (r.fill !== null) fill.push({ claimId: tgt.claimId, content: r.fill });
    else if (r.localOnly) localOnly.push(tgt.claimId);
  }
  return { fill, localOnly, drift };
}

// ============================================================================
// claimPrecheck — REG-22 at the leased tip (the fold's own rule, foldOverlap)
// ============================================================================

/** The line arrays foldOverlap may read: the anchor blobs of the folded records, of their tombstones (each mapped from
 *  its own blob, `tombs[<anchor>:<path>]` — 04 §3.9 step 2, SPEC I-1) and of the ops — `loaded` first (the caller's
 *  reads of precheckBlobs, ROBUST I-1), then the cache. A blob still missing leaves its pair undecided (the fold is the
 *  authority at landing, PRO-17). */
function precheckLines(host: ClaimHostView, state: FoldState, ops: readonly Fill[], loaded: FoldLines, tombs: ReadonlyMap<string, Oid>): FoldLines {
  const m = new Map<Oid, readonly Buffer[]>();
  const add = (ref: string | null | undefined): void => {
    if (ref === null || ref === undefined || !isOid(ref)) return;
    const l = loaded.get(ref) ?? host.store.cache.lines(ref);
    if (l !== undefined) m.set(ref, l);
  };
  for (const c of Object.values(state.claims)) {
    add(c.base_blob);
    for (const t of c.tombstones) add(tombs.get(`${t.anchor}:${c.path}`));
  }
  for (const f of ops) add(f.base_blob);
  return m;
}

/** The anchor blobs (with their paths) claimPrecheck maps between: each op's base blob and, for every HELD record on
 *  an op's path, its base blob and its tombstones' resolved blobs (`tombs`, SPEC I-1). The caller reads the ones its
 *  cache lacks before the precheck (ROBUST I-1: a pair left undecided would let an overlapping op through to fold
 *  claim_overlap — and be sent again at every build while the lines stay uncached), so undecided stays the rare
 *  MISSING-object case. */
export function precheckBlobs(state: FoldState, ops: readonly Fill[], tombs: ReadonlyMap<string, Oid> = new Map()): Array<{ readonly blob: Oid; readonly path: string }> {
  const out = new Map<string, { blob: Oid; path: string }>();
  const add = (ref: string | null | undefined, path: string): void => {
    if (ref !== null && ref !== undefined && isOid(ref) && !out.has(ref)) out.set(ref, { blob: ref, path });
  };
  const paths = new Set(ops.map((f) => f.path));
  for (const f of ops) add(f.base_blob, f.path);
  for (const c of Object.values(state.claims)) {
    if (c.state !== 'HELD' || !paths.has(c.path)) continue;
    add(c.base_blob, c.path);
    for (const t of c.tombstones) add(tombs.get(`${t.anchor}:${c.path}`), c.path);
  }
  return [...out.values()];
}

/** The `<anchor commit>:<path>` keys of the tombstones claimPrecheck reads (C4-16): those of the HELD records on
 *  the ops' paths. A tombstone's `anchor` is a live code commit (PRO-17), its blob is the commit's tree entry at
 *  the claim's path — the caller resolves each key (one tree read per distinct commit) for claimPrecheck. */
export function tombstoneAnchors(state: FoldState, ops: readonly Fill[]): Set<string> {
  const paths = new Set(ops.map((f) => f.path));
  const out = new Set<string>();
  for (const c of Object.values(state.claims)) {
    if (c.state !== 'HELD' || !paths.has(c.path)) continue;
    for (const t of c.tombstones) if (isOid(t.anchor)) out.add(`${t.anchor}:${c.path}`);
  }
  return out;
}

/** The OverlapClaim of a folded record (the fold's coordinates convention). Each tombstone's anchor blob is
 *  `tombs[<anchor>:<path>]` (C4-16, F4-12: never the commit oid itself); a tombstone the caller could not resolve
 *  is left out — it is undecided here and the fold decides at landing. */
const recSide = (c: ClaimRec, tombs: ReadonlyMap<string, Oid>): OverlapClaim => ({
  granularity: c.granularity,
  anchorBlob: c.base_blob !== null && isOid(c.base_blob) ? c.base_blob : null,
  ranges: c.ranges,
  tombstones: c.tombstones.flatMap((t) => {
    const blob = tombs.get(`${t.anchor}:${c.path}`);
    return blob === undefined ? [] : [{ anchorBlob: blob, ranges: t.ranges }];
  }),
});

/** Whether foldOverlap would have to map one of C1's sources into C2's blob and a line array it needs is not in
 *  `lines` (F4-73, SPEC I-1): with neither side a file claim and C2 not absent-path, each source of C1 — its ranges from
 *  its own anchor blob (none for an absent-path C1) and each tombstone from its tombstone blob — maps unless the
 *  source blob is C2's own (04 §3.9 step 2), and a mapping needs the source's and C2's lines. */
function undecidable(a: OverlapClaim, b: OverlapClaim, lines: FoldLines): boolean {
  if (a.granularity === 'file' || b.granularity === 'file') return false;
  const to = b.anchorBlob;
  if (to === null) return false;
  const sources = [...(a.anchorBlob === null ? [] : [a.anchorBlob]), ...a.tombstones.map((t) => t.anchorBlob)];
  return sources.some((src) => src !== to && (!lines.has(src) || !lines.has(to)));
}

/** REG-22 at the leased tip: each op against the HELD records of other seats on the same path, with the fold's
 *  own rule — foldOverlap over the records' and ops' anchor blobs (R1-052, R1-095). A record of the op's own
 *  seat (its re-anchor included) and a STALE record never overlap; an undecided pair (an anchor blob whose
 *  lines are neither in `loaded` nor cached) does not block here — the fold decides at landing. `tombs` resolves
 *  the records' tombstone anchors (tombstoneAnchors' keys → blob, C4-16); `loaded` carries the line arrays the
 *  caller read for precheckBlobs. The op is the second side, whose own tombstones foldOverlap never tests
 *  (04 §3.9 step 3), so they enter as none. */
export function claimPrecheck(ops: readonly Fill[], state: FoldState, host: ClaimHostView, tombs: ReadonlyMap<string, Oid> = new Map(), loaded: FoldLines = new Map()): Array<{ claimId: string; csId: string; overlaps: string }> {
  const out: Array<{ claimId: string; csId: string; overlaps: string }> = [];
  if (ops.length === 0) return out;
  const lines = precheckLines(host, state, ops, loaded, tombs);
  for (const f of ops) {
    const b: OverlapClaim = { granularity: f.granularity, anchorBlob: f.base_blob !== null && isOid(f.base_blob) ? f.base_blob : null, ranges: f.ranges, tombstones: [] };
    for (const [id, c] of Object.entries(state.claims)) {
      if (c.path !== f.path || c.state !== 'HELD' || c.cs_id === f.cs_id) continue;
      if (c.holder.peer === f.holder.peer && c.holder.seat === f.holder.seat) continue;   // the op's own seat
      // F4-73: a side whose anchor lines are not cached leaves the pair undecided here, as documented above
      // (foldOverlap would throw; the fold, which reads its own inputs, decides at landing).
      const a = recSide(c, tombs);
      if (undecidable(a, b, lines)) continue;
      if (foldOverlap(a, b, lines)) out.push({ claimId: f.claim_id, csId: f.cs_id, overlaps: id });
    }
  }
  return out;
}

// ============================================================================
// saveReleaseDue — PRO-32 (a)–(b) as a predicate (R4-07)
// ============================================================================

/** PRO-32 (a)–(b): the claim's CS landed at or before the save's height AND no open CS of the holder seat exists
 *  on the claim's path. The two closures read the caller's commit walk (the CS ids up to the save, the seat's
 *  open CSs per path); Plan 7's save effect (R-08) binds them. Pure; writes nothing. */
export function saveReleaseDue(c: ClaimRec, landedAtOrBefore: (csId: string) => boolean, seatHasOpenCsOn: (seat: string, path: string) => boolean): boolean {
  return landedAtOrBefore(c.cs_id) && !seatHasOpenCsOn(c.holder.seat, c.path);
}

