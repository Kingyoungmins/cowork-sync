// The claim view (04 §2, §3.1; glossary §3; REG-04, REG-12, REG-21; R4-29, R1-039, R1-098, R1-160, R4-62) —
// Task 11. Pure over the fold state, the claim store and the line arrays the mapping needs: HELD non-STALE
// folded claims (tier 0, order (height, line) from Folder.claimOrder) and this daemon's confirmed TENTATIVE
// drafts (tier 1, order (confirmSeq, 0)). Reads only; no git write (L-REGION-WRITE); every hunk and image from
// src/regions/mapper (L-ONE-MAPPER).
import type { Oid } from '../git/oid.js';
import { imageOf, mapRangesLines } from '../regions/mapper.js';
import type { Deadline } from '../regions/budgets.js';
import type { BlobRef, Label, Ranges } from '../regions/types.js';
import type { ClaimRec, FoldState } from '../board/fold.js';
import type { PeerId } from '../board/ids.js';
import type { ClaimView, Draft, SeatKey, ViewClaim } from './types.js';
import type { ClaimStore } from './store.js';

/** The line array of one blob the mapping maps from (the service's cache-backed read; null → the caller maps WHOLE_FILE). */
export type LineReader = (ref: BlobRef) => readonly Buffer[] | null;

/** A claim view consumer's context: the fold (state, order, tip), the store, the self peer of this daemon and
 *  the regionSpec the mapping maps under (REG-04), plus the one line-array reader the mapping reads through. */
export interface ClaimCtx {
  readonly tip: Oid;
  readonly state: FoldState | null;
  readonly order: ReadonlyMap<string, { height: number; line: number }>;
  readonly store: ClaimStore;
  readonly self: PeerId;
  readonly regionSpec: string;
  readonly lines: LineReader;
  /** A tombstone's anchor is a live-code commit; its rows are of that commit's blob at the claim's path (04 §3.5,
   *  C4-16). This resolves `<anchor>:<path>` to that blob, null when it is not known; absent → none is known. An
   *  unknown one keeps the commit oid as its anchorBlob: no line array is ever found for it, so a reader maps that
   *  tombstone WHOLE_FILE (P2) — never a missed block. */
  readonly tombstoneBlob?: (anchor: Oid, path: string) => Oid | null;
}

/** What mapClaimInto reads: the regionSpec it maps under and the line reader (a ClaimCtx is one). */
export type MapCtx = Pick<ClaimCtx, 'regionSpec' | 'lines'>;

/** The same blob content: one oid (a DiskSnapshotId's oid is its content's, computed without -w — REG-35). */
export function sameOid(a: BlobRef, b: BlobRef): boolean {
  return (typeof a === 'string' ? a : a.oid) === (typeof b === 'string' ? b : b.oid);
}

/** A reader that answers `lines` for `ref` itself (the caller already holds those rows) and `base` otherwise. */
export function withLines(base: LineReader, ref: BlobRef, lines: readonly Buffer[]): LineReader {
  return (r: BlobRef) => (sameOid(r, ref) ? lines : base(r));
}

/** The claim view over a fold state and a store: HELD non-STALE folded claims in claim order (tier 0), then the
 *  confirmed TENTATIVE drafts in local order (tier 1) — with each record's grant on it (R4-29, R1-039, A-07). */
export function claimView(ctx: ClaimCtx): ClaimView | null {
  if (ctx.state === null) return null;
  const claims: ViewClaim[] = [];
  const folded: Array<{ id: string; rec: ClaimRec; a: number; b: number }> = [];
  for (const [id, rec] of Object.entries(ctx.state.claims)) {
    if (rec.state !== 'HELD') continue;   // STALE and RELEASED records absent
    const o = ctx.order.get(id);
    folded.push({ id, rec, a: o?.height ?? ctx.state.height, b: o?.line ?? 0 });
  }
  folded.sort((x, y) => x.a - y.a || x.b - y.b || x.id.localeCompare(y.id));
  for (const f of folded) claims.push(foldedView(f.id, f.rec, { tier: 0, a: f.a, b: f.b }, ctx.tombstoneBlob));
  for (const d of ctx.store.drafts()) claims.push(draftViewOf(ctx.regionSpec, d));
  return { tip: ctx.tip, claims };
}

/** The folded record's ViewClaim. Each tombstone's anchorBlob is `tombstoneBlob(anchor, path)` when known (the
 *  ClaimCtx resolver), else its commit oid (see ClaimCtx.tombstoneBlob). */
function foldedView(id: string, rec: ClaimRec, order: { tier: 0 | 1; a: number; b: number }, tombstoneBlob?: (anchor: Oid, path: string) => Oid | null): ViewClaim {
  return {
    claimId: id, path: rec.path, holder: rec.holder, granularity: rec.granularity, label: rec.label,
    regionSpec: rec.regionSpec, csId: rec.cs_id,
    source: {
      kind: 'folded', anchor: rec.anchor as Oid, anchorBlob: rec.base_blob === null ? null : (rec.base_blob as Oid),
      ranges: rec.ranges,
      tombstones: rec.tombstones.map((t) => ({ anchor: t.anchor as Oid, anchorBlob: tombstoneBlob?.(t.anchor as Oid, rec.path) ?? (t.anchor as Oid), ranges: t.ranges })),
    },
    order, grant: rec.grant ?? null, reservedForReq: rec.reserved_for_req ?? null,
  };
}

/** A confirmed TENTATIVE draft's ViewClaim (its holder seat is this daemon's; a draft maps under this daemon's regionSpec). */
export function draftViewOf(regionSpec: string, d: Draft): ViewClaim {
  return {
    claimId: d.claimId, path: d.path, holder: { peer: d.seat.peer, epoch: '', seat: d.seat.seat, agent: d.agent },
    granularity: d.granularity, label: d.label, regionSpec, csId: d.csId,
    source: { kind: 'tentative', srcBlob: d.srcBlob, srcRanges: d.srcRanges },
    order: { tier: 1, a: d.confirmSeq, b: 0 }, grant: null, reservedForReq: null,
  };
}

/** F05's reader form: claimView minus the reader's own claims, STALE claims (already excluded) and claims the
 *  reader holds an active grant on (FEAT-F05-01, R1-160, R2-O05, 2X-20). */
export function claimViewOf(ctx: ClaimCtx, reader: SeatKey): readonly ViewClaim[] {
  const v = claimView(ctx);
  if (v === null) return [];
  return v.claims.filter((c) => {
    if (c.holder.peer === reader.peer && c.holder.seat === reader.seat) return false;
    if (c.grant !== null && c.grant.grantee.peer === reader.peer && c.grant.grantee.seat === reader.seat) return false;
    return true;
  });
}

/** One pass's memo of claim images (ROBUST I-3): one gate()/confirm/predict/draftClaims call maps each claim into each
 *  target once. Keyed by the claim's source (kind, blobs, ranges), granularity, regionSpec and the target blob; valid
 *  only while the claim store and the readers are unchanged (one pass). */
export type MapMemo = Map<string, Ranges | 'TOMBSTONE' | 'WHOLE_FILE'>;

const refKey = (r: BlobRef): string => (typeof r === 'string' ? r : `${r.path}\u{0}${r.oid}`);

function memoKey(c: ViewClaim, to: BlobRef): string {
  const src = c.source;
  const s = src.kind === 'tentative'
    ? ['t', refKey(src.srcBlob), JSON.stringify(src.srcRanges)]
    : ['f', src.anchorBlob === null ? '' : refKey(src.anchorBlob), JSON.stringify(src.ranges), JSON.stringify(src.tombstones.map((t) => [refKey(t.anchorBlob), t.ranges]))];
  return [c.claimId, c.granularity, c.regionSpec, ...s, refKey(to)].join('\u{1}');
}

/** The claim's ranges mapped from its anchor blob (folded) or srcBlob (a sibling draft) into `to` by REG-07's
 *  local mode; a tombstone anchor whose image is TOMBSTONE drops out of the source ranges; D > 5,000, a
 *  WHOLE_FILE image, a foreign regionSpec or a file claim → 'WHOLE_FILE' (R1-005, REG-04, REG-12). An expired
 *  deadline maps WHOLE_FILE at entry (as the mapper's diff does); a source that is the target blob itself (one oid)
 *  maps its ranges unchanged, with no diff (ROBUST I-3). With `memo`, each (claim, target) is mapped once per pass. */
export function mapClaimInto(ctx: MapCtx, c: ViewClaim, to: BlobRef, localDeadline: Deadline | null, memo?: MapMemo): Ranges | 'TOMBSTONE' | 'WHOLE_FILE' {
  if (c.granularity === 'file' || c.regionSpec !== ctx.regionSpec) return 'WHOLE_FILE';
  if (localDeadline === null || localDeadline.expired()) return 'WHOLE_FILE';
  if (memo === undefined) return mapUncached(ctx, c, to, localDeadline);
  const key = memoKey(c, to);
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const image = mapUncached(ctx, c, to, localDeadline);
  memo.set(key, image);
  return image;
}

function mapUncached(ctx: MapCtx, c: ViewClaim, to: BlobRef, localDeadline: Deadline): Ranges | 'TOMBSTONE' | 'WHOLE_FILE' {
  const toLines = ctx.lines(to);
  if (toLines === null) return 'WHOLE_FILE';
  // One source part's image in `to`: its ranges unchanged when the source is `to` itself (same oid), else REG-07.
  const part = (from: BlobRef, ranges: Ranges): Ranges | 'TOMBSTONE' | 'WHOLE_FILE' => {
    if (sameOid(from, to)) return imageOf([], ranges);   // what the diff of equal rows (no hunks) gives
    const fromLines = ctx.lines(from);
    if (fromLines === null) return 'WHOLE_FILE';
    return mapRangesLines(fromLines, toLines, ranges, 'local', localDeadline);
  };
  const src = c.source;
  if (src.kind === 'tentative') return part(src.srcBlob, src.srcRanges);
  // Folded: anchor blob + the surviving mapped ranges; a tombstone is kept only when its image is not TOMBSTONE.
  const parts: Array<[number, number]> = [];
  for (const t of src.tombstones) {
    const image = part(t.anchorBlob, t.ranges);
    if (image === 'WHOLE_FILE') return 'WHOLE_FILE';
    if (image !== 'TOMBSTONE') parts.push(...(image as Array<[number, number]>));
  }
  if (src.anchorBlob === null) return parts.length === 0 ? 'TOMBSTONE' : imageOf([], parts);
  const image = part(src.anchorBlob, src.ranges);
  if (image === 'WHOLE_FILE') return 'WHOLE_FILE';
  if (image === 'TOMBSTONE') return parts.length === 0 ? 'TOMBSTONE' : imageOf([], parts);
  return imageOf([], [...image, ...parts]);
}

/** The M22 mapping form (R4-62, test builds only): map the claim's unit by label — the leaf unit of `units` whose
 *  label key equals the claim's; no such unit → [] (a mutant gate would miss the rename). */
export function mapByLabel(claimLabel: Label, units: ReadonlyArray<{ label: Label; ranges: Ranges; leaf: boolean; residue: boolean }>): Ranges {
  const k = `${claimLabel.kind}\u{0}${claimLabel.qualname}\u{0}${claimLabel.disc}`;
  for (const u of units) if (u.leaf && !u.residue && `${u.label.kind}\u{0}${u.label.qualname}\u{0}${u.label.disc}` === k) return u.ranges;
  return [];
}

/** The coordinates `mapped` is in: the blob the caller mapped `c` into and the local-mode deadline the seat's own
 *  claims map under (REG-07). */
export interface SeatIsLaterInto { readonly to: BlobRef; readonly deadline: Deadline; readonly memo?: MapMemo; }

/** REG-21's "later in claim order": is `seat` later than the TENTATIVE sibling claim `c` (image `mapped`) on `path`?
 *  A TENTATIVE sibling claim is later only than seats without an intersecting claim EARLIER than `c` in claim order
 *  (contract addition 1; used by predict step 7, Task 12's gate and Algorithm CLAIM's local overlap check). With
 *  `into`, each of the seat's drafts and HELD claims is mapped from its own srcBlob/anchor into `into.to` — the
 *  coordinates of `mapped` — before the intersection (F4-32); an image the mapping cannot place (WHOLE_FILE,
 *  TOMBSTONE) never excuses the seat (P2: blocks more, never less). Without `into` the seat's ranges are read as
 *  already in `mapped`'s coordinates (a caller whose claims share one blob). */
export function seatIsLater(ctx: ClaimCtx, seat: SeatKey, c: ViewClaim, mapped: Ranges | 'TOMBSTONE' | 'WHOLE_FILE', path: string, into?: SeatIsLaterInto): boolean {
  if (c.order.tier === 0) {
    const mine = earliestOrder(ctx, seat, path);
    if (mine === null) return true;
    return isEarlier(c.order, mine);
  }
  if (seat.peer === c.holder.peer && seat.seat === c.holder.seat) return false;   // c's own seat is never later than c
  if (mapped === 'WHOLE_FILE') return true;   // an undecidable image: P2-safe
  const ranges = mapped === 'TOMBSTONE' ? [] : mapped;
  // A seat's claim intersects c's image: a file claim covers every row (04:273 — never "cannot place", SPEC I-2);
  // otherwise its image in `into.to` (or its raw ranges without `into`).
  const meets = (v: ViewClaim, raw: Ranges): boolean => {
    if (v.granularity === 'file') return ranges.length > 0;
    if (into === undefined) return intersect(raw, ranges);
    const image = mapClaimInto(ctx, v, into.to, into.deadline, into.memo);
    return image !== 'WHOLE_FILE' && image !== 'TOMBSTONE' && intersect(image, ranges);
  };
  for (const d of ctx.store.drafts(seat)) {
    if (d.path !== path || d.claimId === c.claimId) continue;
    if (!isEarlier({ tier: 1, a: d.confirmSeq, b: 0 }, c.order)) continue;   // only a draft earlier than c excuses the seat
    if (meets(draftViewOf(ctx.regionSpec, d), d.srcRanges)) return false;
  }
  for (const [id, rec] of Object.entries(ctx.state?.claims ?? {})) {
    if (rec.state !== 'HELD' || rec.holder.peer !== seat.peer || rec.holder.seat !== seat.seat || rec.path !== path) continue;
    const o = ctx.order.get(id);
    const mine = { tier: 0 as const, a: o?.height ?? ctx.state!.height, b: o?.line ?? 0 };
    if (!isEarlier(mine, c.order)) continue;
    if (meets(foldedView(id, rec, mine), rec.ranges)) return false;
  }
  return true;
}

/** The earliest claim-order entry of `seat`'s HELD claims on `path` (any ranges): null when the seat has none. */
function earliestOrder(ctx: ClaimCtx, seat: SeatKey, path: string): { tier: 0 | 1; a: number; b: number } | null {
  let best: { tier: 0 | 1; a: number; b: number } | null = null;
  for (const [id, rec] of Object.entries(ctx.state?.claims ?? {})) {
    if (rec.state !== 'HELD' || rec.holder.peer !== seat.peer || rec.holder.seat !== seat.seat || rec.path !== path) continue;
    const o = ctx.order.get(id);
    const e = { tier: 0 as const, a: o?.height ?? ctx.state!.height, b: o?.line ?? 0 };
    if (best === null || isEarlier(e, best)) best = e;
  }
  return best;
}

function intersect(a: Ranges, b: Ranges): boolean {
  for (const [lo, hi] of a) for (const [lo2, hi2] of b) if (lo <= hi2 && lo2 <= hi) return true;
  return false;
}

/** isEarlier: claim order's less-than (R4-29) — tier 0 before tier 1; tier 0 by (height, line); tier 1 by seq. */
export function isEarlier(x: { tier: 0 | 1; a: number; b: number }, y: { tier: 0 | 1; a: number; b: number }): boolean {
  if (x.tier !== y.tier) return x.tier < y.tier;
  return x.a !== y.a ? x.a < y.a : x.b < y.b;
}

export type { Draft };
