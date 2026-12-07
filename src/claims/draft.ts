// Algorithm CLAIM (04 §3.5 steps 2–5; REG-15, REG-16, REG-18, REG-21; T-REG-07 CLAIM half, T-REG-18 local half,
// T-REG-19 "the requester emits no claim on the granted lines"; R1-090…R1-093, R4-18) — Task 11. Computed here,
// written to the claim store by seatEffectStep alone (the store comment's Note). Pure: no git command
// (L-REGION-WRITE); every hunk and image from src/regions/mapper (L-ONE-MAPPER).
import { hunks as mapperHunks, imageOf } from '../regions/mapper.js';
import type { Deadline } from '../regions/budgets.js';
import type { BlobRef, Granularity, Hunk, Label, Range, Ranges, RegionTable, TableOrNone, Unit } from '../regions/types.js';
import type { Draft, ConfirmResult, ViewClaim } from './types.js';
import { draftViewOf, isEarlier, mapClaimInto, withLines, type LineReader, type MapMemo } from './view.js';

/** The units a claim range may take, per REG-15. */
export interface ClaimUnit { readonly ranges: Ranges; readonly label: Label; readonly granularity: Granularity; }

/** The context draftClaims reads: the confirmed effect's path, this daemon's seat, the tables and lines, the
 *  view at the open, the local overlap check and the claim-id source. Built by seatEffectStep per effect. */
export interface DraftCtx {
  readonly path: string;
  readonly seatPeer: string;
  readonly seat: string;
  readonly agent: string;
  readonly csId: string;
  readonly srcBlob: Draft['srcBlob'];
  readonly postTable: TableOrNone;
  readonly lastGood: { readonly table: RegionTable; readonly lines: readonly Buffer[] } | null;
  /** The view at the open (draft reuse over own folded claims and the granted-claim check; null → reuse over the store only). */
  readonly view: import('./types.js').ClaimView | null;
  /** The store's confirmed drafts (local-order reuse, T-REG-18's local half). */
  drafts(): readonly Draft[];
  newClaimId(): string;
  /** The reader every claim and draft is mapped through, from its anchor/srcBlob into the post image (srcBlob's
   *  coordinates), before reuse, the grant drop and the local overlap check compare rows (F4-33); absent → only the
   *  post image itself is readable (every other source maps WHOLE_FILE). */
  readonly lines?: LineReader;
  /** The regionSpec this daemon maps under (a draft's; a foreign claim of another spec maps WHOLE_FILE); absent →
   *  each claim's own. */
  readonly regionSpec?: string;
  /** REG-07's local-mode deadline for that mapping; absent → never expires. */
  mapDeadline?(): Deadline;
  /** The pre-image (the confirmed effect's pre ref and rows): a pure deletion's deleted base rows are tested against
   *  a granted claim mapped into it; absent → a deletion is never dropped for a grant. */
  readonly pre?: { readonly ref: BlobRef | 'ABSENT'; readonly lines: readonly Buffer[] };
  /** One call's mapping memo (ROBUST I-3): draftClaims sets a fresh one, so each draft and claim is mapped once per
   *  target per call; absent → every mapping runs. */
  readonly memo?: MapMemo;
}

/** A never-expiring deadline (a DraftCtx without mapDeadline). */
const NEVER: Deadline = { kind: 'map', budgetMs: Number.POSITIVE_INFINITY, expired: (): boolean => false, remainingMs: (): number => Number.MAX_SAFE_INTEGER };

/** A claim order entry (R4-29): tier 0 folded (height, line), tier 1 TENTATIVE (confirmSeq, 0). */
type Order = { readonly tier: 0 | 1; readonly a: number; readonly b: number };

/** A new draft's claim order: after every confirmed draft (it takes the next confirmSeq). */
const NEWEST: Order = { tier: 1, a: Number.POSITIVE_INFINITY, b: 0 };

/** `c`'s image in the post image (ctx.srcBlob's coordinates) by REG-07 local mode from its anchor/srcBlob (F4-33):
 *  ranges, TOMBSTONE, or WHOLE_FILE when it cannot be placed (an unreadable source, D > 5,000, an expiry, a file
 *  claim, a foreign regionSpec, an absent post). */
function imageInPost(ctx: DraftCtx, post: readonly Buffer[], c: ViewClaim): Ranges | 'TOMBSTONE' | 'WHOLE_FILE' {
  if (ctx.srcBlob === null) return 'WHOLE_FILE';
  const lines = withLines(ctx.lines ?? ((): null => null), ctx.srcBlob, post);
  return mapClaimInto({ regionSpec: ctx.regionSpec ?? c.regionSpec, lines }, c, ctx.srcBlob, ctx.mapDeadline?.() ?? NEVER, ctx.memo);
}

/** An own claim's image meets the rows: a file claim covers every row (04:273, SPEC I-2 — a file claim is never "cannot
 *  place"); an image the mapping cannot place (WHOLE_FILE: an unreadable source, D > 5,000, an expiry) or a TOMBSTONE
 *  image never does. */
function ownMeets(ctx: DraftCtx, post: readonly Buffer[], c: ViewClaim, rows: Ranges): boolean {
  if (c.granularity === 'file') return true;
  const img = imageInPost(ctx, post, c);
  return img !== 'WHOLE_FILE' && img !== 'TOMBSTONE' && intersectR(img, rows);
}

/** A confirmed draft as the ViewClaim the mapping reads (its regionSpec: this daemon's). */
const draftClaim = (ctx: DraftCtx, d: Draft): ViewClaim => draftViewOf(ctx.regionSpec ?? '', d);

/** The touched rows of one hunk over the post image: a pure deletion drafts at its deletion point (the last
 *  post row before the deleted block — the hunk's bHi). */
export function touchedRows(h: Hunk): Ranges {
  return h.bLo <= h.bHi ? [[h.bLo, h.bHi]] : [[Math.max(1, h.bHi), Math.max(1, h.bHi)]];
}

/** R4-18: every touched row blank (a byte test on the row bytes without their LF; line 1's BOM is blank too). */
export function blankOnly(post: readonly Buffer[], rows: Ranges): boolean {
  return rows.every(([lo, hi]) => {
    for (let r = lo; r <= hi && r <= post.length; r++) {
      const line = post[r - 1];
      if (line === undefined) continue;
      let end = line.length;
      if (end > 0 && line[end - 1] === 0x0a) end--;
      if (end > 0 && line[end - 1] === 0x0d) end--;
      const bomSkip = r === 1 && end >= 3 && line[0] === 0xef && line[1] === 0xbb && line[2] === 0xbf ? 3 : 0;
      for (let i = bomSkip; i < end; i++) {
        const b = line[i]!;
        if (b !== 0x20 && b !== 0x09) return false;
      }
    }
  return true;
  });
}

/** The leaf unit at `rows` (wholly covered), a covering residue unit, or the gap block at the first row; null
 *  when no unit covers. REG-15: the named unit itself (a method edit drafts the method, never its class). */
export function claimUnitOf(t: RegionTable, rows: Ranges, deletionRow: number | null): ClaimUnit | null {
  const leaf = t.units.find((u) => u.leaf && !u.residue && covers(u, rows));
  if (leaf !== undefined) return { ranges: leaf.ranges, label: leaf.label, granularity: 'symbol' };
  const residue = t.units.find((u) => u.residue && covers(u, rows));
  if (residue !== undefined) return { ranges: residue.ranges, label: residue.label, granularity: 'symbol' };
  const gap = deletionRow === null
    ? t.units.find((u) => u.kind === 'block' && u.leaf && u.ranges.some(([lo, hi]) => rows[0]![0]! <= hi && rows[rows.length - 1]![1]! >= lo))
    : t.units.find((u) => u.kind === 'block' && u.leaf && u.ranges.some(([lo, hi]) => lo <= deletionRow && deletionRow <= hi));
  if (gap !== undefined) return { ranges: gap.ranges, label: gap.label, granularity: 'block' };
  return null;
}

/** The error spans of `t` covering any row of `r` (T-REG-07 CLAIM half: the erroring tree answers nothing). */
function errorCovers(t: RegionTable, r: Range): boolean {
  return (t.errorSpans ?? []).some(([lo, hi]) => lo <= r[1]! && r[0]! <= hi);
}

const EMPTY_LABEL: Label = { kind: '', qualname: '', simple: '', type: '', disc: '' };

/** The maximal row segments of a span hunk, per covering leaf unit (REG-15: a claim covers whole units, so a
 *  hunk spanning several units splits — never the class). A row of `<imports>` splits its own segment (the
 *  table's `imports` range, 04 §3.13: units and gap blocks never overlap it); a row in no unit rides the run. */
function segmentsOf(t: TableOrNone | null, rows: Range): Array<{ rows: Range; leaf: Unit | null; imports: boolean }> {
  if (t === null || !('units' in t)) return [{ rows, leaf: null, imports: false }];
  const imports = t.imports;
  const out: Array<{ rows: Range; leaf: Unit | null; imports: boolean }> = [];
  let start = rows[0]!;
  let cur: Unit | null | undefined;
  let curImports = false;
  const at = (r: number): { leaf: Unit | null; imports: boolean } => {
    if (imports !== null && imports[0]! <= r && r <= imports[1]!) return { leaf: null, imports: true };
    return { leaf: t.units.find((u) => u.leaf && !u.residue && u.ranges.some(([lo, hi]) => lo <= r && r <= hi)) ?? null, imports: false };
  };
  for (let r = rows[0]!; r <= rows[1]!; r++) {
    const a = at(r);
    if (cur !== undefined && (a.leaf !== cur || a.imports !== curImports)) {
      out.push({ rows: [start, r - 1], leaf: cur, imports: curImports });
      start = r;
    }
    cur = a.leaf;
    curImports = a.imports;
  }
  out.push({ rows: [start, rows[1]!], leaf: cur ?? null, imports: curImports });
  return out;
}

function covers(u: Unit, rows: Ranges): boolean {
  return rows.every(([lo, hi]) => u.ranges.some(([rlo, rhi]) => rlo <= lo && hi <= rhi));
}

/** The claim unit of one segment of a modification or insertion: the leaf unit itself, else a residue or gap
 *  block of the table, else the last-good table's unit mapped forward, else the in-between span as `block`;
 *  null when the span lies past the post's end. A pure deletion never reaches here (draftDeletion). */
function unitFor(ctx: DraftCtx, post: readonly Buffer[], table: TableOrNone | null, seg: { readonly rows: Range; readonly leaf: Unit | null }): ClaimUnit | null {
  if (seg.leaf !== null) {
    return { ranges: seg.leaf.ranges, label: seg.leaf.label, granularity: seg.leaf.kind === 'block' ? 'block' : 'symbol' };
  }
  let unit: ClaimUnit | null = null;
  if (table !== null && 'units' in table) unit = claimUnitOf(table, [seg.rows], null);
  if (unit === null) unit = lastGoodUnit(ctx, post, [seg.rows], null);
  if (unit !== null) return unit;
  if (ctx.lastGood === null) {
    return { ranges: [[1, Math.max(1, post.length)]], label: EMPTY_LABEL, granularity: 'file' };   // no last-good table at all (T-REG-07's CLAIM half)
  }
  const lo = seg.rows[0]!;
  const hi = Math.min(seg.rows[1]!, post.length);
  if (hi < lo) return null;
  return { ranges: [[lo, hi]], label: EMPTY_LABEL, granularity: 'block' };   // the in-between span
}

/** One pure deletion's drafts (R1-090): the unit at the deletion point over the post image (its surviving
 *  extent), else the deleted base rows' units over the last-good table mapped forward — a surviving unit
 *  drafts its post extent, a wholly deleted unit drafts its base label at the deletion point, a unit-less
 *  deletion the in-between span as `block`; no last-good table drafts the file form (T-REG-07's CLAIM half);
 *  blank, unit-less or `<imports>` rows draft nothing. */
function draftDeletion(e: Pick<Draft, 'agent' | 'csId'>, ctx: DraftCtx, post: readonly Buffer[], h: Hunk, sink: { drafts: Draft[]; localTouches: Array<ConfirmResult['touches'][number]> }): void {
  const lg = ctx.lastGood;
  const point = Math.max(1, h.bHi);
  // R1-090's whole-unit form first: the deleted rows exactly cover a base leaf unit → its base label at the
  // deletion point (its own image is TOMBSTONE; 2484's "the base unit's label with ranges at the deletion
  // point"). A boundary deletion shrinks no unit — never a base label it does not strictly cover (R4-90).
  const exact = lg === null ? null : lg.table.units.find((x) => x.leaf && !x.residue && covers(x, [[h.aLo, h.aHi]])) ?? null;
  if (exact !== null) {
    if (grantedCover(ctx, post, [[h.aLo, h.aHi]], 'pre') !== null) return;   // T-REG-19
    recordDraft(e, ctx, post, sink, { ranges: [[point, point]], label: exact.label, granularity: exact.kind === 'block' ? 'block' : 'symbol' });
    return;
  }
  // The interior form: the deletion point's post-image unit drafts its surviving extent — the post table
  // first (2484's "the post-image unit at the deletion point"), else the last-good unit at the point mapped
  // forward, else the in-between span as `block`.
  if (ctx.postTable !== null && 'units' in ctx.postTable) {
    for (const seg of segmentsOf(ctx.postTable, [point, point])) {
      if (seg.imports) continue;   // R2-B02
      if (blankOnly(post, [seg.rows])) continue;   // R4-18
      if (grantedCover(ctx, post, [seg.rows], 'post') !== null) continue;   // T-REG-19
      const unit = unitFor(ctx, post, ctx.postTable, seg);
      if (unit === null) continue;
      recordDraft(e, ctx, post, sink, unit);
      return;
    }
  }
  if (lg === null) {
    if (post.length === 0) return;   // the path's content is gone: the absent-path form is EMIT's (Task 14)
    if (grantedCover(ctx, post, [[h.aLo, h.aHi]], 'pre') !== null) return;   // T-REG-19
    recordDraft(e, ctx, post, sink, { ranges: [[1, Math.max(1, post.length)]], label: EMPTY_LABEL, granularity: 'file' });
    return;
  }
  const seg = segmentsOf(lg.table, [point, point])[0]!;
  if (seg.imports || blankOnly(lg.lines, [seg.rows])) return;   // R2-B02, R4-18
  if (grantedCover(ctx, post, [seg.rows], 'post') !== null) return;   // T-REG-19
  const unit: ClaimUnit | null = seg.leaf !== null
    ? { ranges: seg.leaf.ranges, label: seg.leaf.label, granularity: seg.leaf.kind === 'block' ? 'block' : 'symbol' }
    : claimUnitOf(lg.table, [seg.rows], null);
  if (unit === null) { recordDraft(e, ctx, post, sink, { ranges: [[point, point]], label: EMPTY_LABEL, granularity: 'block' }); return; }
  const img = imageOf(mapperHunks(lg.lines, post), unit.ranges);
  recordDraft(e, ctx, post, sink, img === 'TOMBSTONE' ? { ranges: [[point, point]], label: unit.label, granularity: unit.granularity } : { ...unit, ranges: img as Ranges });
}

/** The record tail of Algorithm CLAIM's step 4: the reuse (R1-092) or a new id (R4-24), then the local overlap
 *  check against the claim order that draft takes (T-REG-18's local half, 04 §3.5 step 5 — a draft overlapping a
 *  sibling seat's TENTATIVE claim EARLIER in claim order is not recorded; F4-32). */
function recordDraft(e: Pick<Draft, 'agent' | 'csId'>, ctx: DraftCtx, post: readonly Buffer[], sink: { drafts: Draft[]; localTouches: Array<ConfirmResult['touches'][number]> }, unit: ClaimUnit): void {
  const reuse = reuseOf(ctx, post, unit.ranges);
  const sibling = siblingTouch(ctx, post, unit.ranges, reuse?.order ?? NEWEST);
  if (sibling !== null) { sink.localTouches.push(sibling); return; }
  sink.drafts.push({
    claimId: reuse?.claimId ?? ctx.newClaimId(), seat: { peer: ctx.seatPeer as import('../board/ids.js').PeerId, seat: ctx.seat },
    agent: e.agent, csId: e.csId, path: ctx.path, srcBlob: ctx.srcBlob, srcRanges: unit.ranges,
    granularity: unit.granularity, label: unit.label, confirmSeq: 0,
  });
}

/** This seat's own claim whose image in the post image intersects the rows (step 4's reuse): an own draft (local
 *  order) or an own folded HELD claim of the view, each mapped from its srcBlob/anchor first (F4-33) — an own file
 *  claim intersects every row; an image the mapping cannot place is never reused (a new id instead); null → a new id
 *  (R4-24). Only this seat's claims (04:273 "this seat's existing claim"): another seat's draft never lends its id. */
function reuseOf(ctx: DraftCtx, post: readonly Buffer[], rows: Ranges): { readonly claimId: string; readonly order: Order } | null {
  for (const d of ctx.drafts()) {
    if (d.path !== ctx.path || d.seat.peer !== ctx.seatPeer || d.seat.seat !== ctx.seat) continue;
    if (ownMeets(ctx, post, draftClaim(ctx, d), rows)) return { claimId: d.claimId, order: { tier: 1, a: d.confirmSeq, b: 0 } };
  }
  for (const c of ctx.view?.claims ?? []) {
    if (c.path !== ctx.path) continue;
    if (!(c.holder.peer === ctx.seatPeer && c.holder.seat === ctx.seat)) continue;
    if (ownMeets(ctx, post, c, rows)) return { claimId: c.claimId, order: c.order };
  }
  return null;
}

/** The claim id of this seat's own intersecting claim for draft reuse (step 4), else null (a new id, R4-24); rows
 *  in the post image (`post`, the rows of ctx.srcBlob). */
export function reuseClaimId(ctx: DraftCtx, post: readonly Buffer[], rows: Ranges): string | null {
  return reuseOf(ctx, post, rows)?.claimId ?? null;
}

function intersectR(a: Ranges, b: Ranges): boolean {
  for (const [lo, hi] of a) for (const [lo2, hi2] of b) if (lo <= hi2 && lo2 <= hi) return true;
  return false;
}

/** The foreign claim wholly covering the rows whose active grant names this seat's CS (T-REG-19): its claim id,
 *  else null. A grant to another seat's CS never suppresses this seat's draft. `rows` are post-image rows
 *  ('post': the claim is mapped into the post image first, F4-33) or the deleted base rows of a pure deletion
 *  ('pre': the claim is mapped into ctx.pre, the pre-image, when the ctx carries it). A claim the mapping cannot
 *  place (or a 'pre' test without ctx.pre) covers nothing: the unit is drafted (more claims, never fewer); a file claim
 *  covers every row. */
export function grantedCover(ctx: DraftCtx, post: readonly Buffer[], rows: Ranges, at: 'post' | 'pre'): string | null {
  for (const c of ctx.view?.claims ?? []) {
    if (c.grant === null || c.path !== ctx.path) continue;
    if (c.grant.cs_id !== ctx.csId) continue;
    if (c.granularity === 'file') return c.claimId;   // a file claim covers every row (04:272, SPEC I-2)
    let img: Ranges | 'TOMBSTONE' | 'WHOLE_FILE';
    if (at === 'post') img = imageInPost(ctx, post, c);
    else if (ctx.pre === undefined || ctx.pre.ref === 'ABSENT') img = 'WHOLE_FILE';
    else {
      const lines = withLines(ctx.lines ?? ((): null => null), ctx.pre.ref, ctx.pre.lines);
      img = mapClaimInto({ regionSpec: ctx.regionSpec ?? c.regionSpec, lines }, c, ctx.pre.ref, ctx.mapDeadline?.() ?? NEVER, ctx.memo);
    }
    if (img === 'WHOLE_FILE' || img === 'TOMBSTONE') continue;
    const ranges = img;
    if (rows.every(([lo, hi]) => ranges.some(([rlo, rhi]) => rlo <= lo && hi <= rhi))) return c.claimId;
  }
  return null;
}

/** The claim unit from the last-good table when the disk table could not answer (T-REG-07 CLAIM half): the
 *  unit at the rows in the last-good table, mapped forward by imageOf(lastGood lines → post); null when the
 *  rows fall in no last-good unit. */
export function lastGoodUnit(ctx: DraftCtx, post: readonly Buffer[], rows: Ranges, deletionRow: number | null): ClaimUnit | null {
  const lg = ctx.lastGood;
  if (lg === null) return null;
  const unit = claimUnitOf(lg.table, rows, deletionRow);
  if (unit === null) return null;
  const img = imageOf(mapperHunks(lg.lines, post), unit.ranges);
  if (img === 'TOMBSTONE') return null;
  return { ...unit, ranges: img as Ranges };
}

/** Algorithm CLAIM steps 2–5 over one confirmed effect's hunks: the drafts (one per touched leaf unit; a unit
 *  inside an active granted foreign claim is not drafted; blank-row-only hunks draft nothing) and the local
 *  touches (T-REG-18's local half: a draft overlapping an earlier sibling's TENTATIVE claim is not recorded —
 *  the local overlap check reports it as a touch). */
export function draftClaims(e: Pick<Draft, 'agent' | 'csId'>, ctx0: DraftCtx, post: readonly Buffer[], hs: readonly Hunk[]): { drafts: readonly Draft[]; localTouches: ConfirmResult['touches'] } {
  const ctx: DraftCtx = ctx0.memo !== undefined ? ctx0 : { ...ctx0, memo: new Map() };   // one memo per call (ROBUST I-3)
  const drafts: Draft[] = [];
  const localTouches: Array<ConfirmResult['touches'][number]> = [];
  const sink = { drafts, localTouches };
  for (const h of hs) {
    const rows = touchedRows(h);
    if (rows.length === 0) continue;
    if (blankOnly(post, rows)) continue;   // R4-18
    if (h.bLo > h.bHi) { draftDeletion(e, ctx, post, h, sink); continue; }   // a pure deletion (R1-090)
    // T-REG-07's CLAIM half: the erroring post tree answers nothing — a touched row inside an error span
    // routes the whole table to the last-good one, so no draft range or label is read from it.
    const errored = ctx.postTable !== null && 'units' in ctx.postTable && rows.some((r) => errorCovers(ctx.postTable as RegionTable, r));
    const table: TableOrNone | null = errored ? null : ctx.postTable;
    for (const seg of segmentsOf(table, rows[0]!)) {
      if (seg.imports) continue;   // R2-B02: an <imports> edit drafts nothing (the table's imports range)
      if (blankOnly(post, [seg.rows])) continue;   // R4-18 per segment: a blank residue row between two edited methods drafts nothing
      if (grantedCover(ctx, post, [seg.rows], 'post') !== null) continue;   // T-REG-19
      const unit = unitFor(ctx, post, table, seg);
      if (unit === null) continue;
      recordDraft(e, ctx, post, sink, unit);
    }
  }
  return { drafts, localTouches };
}

/** The touch of an earlier sibling TENTATIVE claim (T-REG-18's local half, 04 §3.5 step 5), or null: another
 *  seat's draft earlier in claim order than `own` (the order the draft being recorded takes) whose image in the
 *  post image — mapped from its srcBlob, F4-33 — intersects the rows (this seat's own drafts are reuse, never a
 *  touch). A sibling draft the mapping cannot place counts as overlapping (P2: the draft is held back and B1
 *  decides, never a silent overlap). */
function siblingTouch(ctx: DraftCtx, post: readonly Buffer[], rows: Ranges, own: Order): ConfirmResult['touches'][number] | null {
  for (const d of ctx.drafts()) {
    if (d.path !== ctx.path) continue;
    if (d.seat.peer === ctx.seatPeer && d.seat.seat === ctx.seat) continue;
    if (!isEarlier({ tier: 1, a: d.confirmSeq, b: 0 }, own)) continue;   // a later sibling is B1's (REG-21), not this check's
    const img = imageInPost(ctx, post, draftClaim(ctx, d));
    if (img === 'TOMBSTONE') continue;
    if (img !== 'WHOLE_FILE' && !intersectR(img, rows)) continue;
    return { claimId: d.claimId, holder: { peer: d.seat.peer, seat: d.seat.seat }, reason: img === 'WHOLE_FILE' ? 'degraded-whole-file' : 'base-overlap' };
  }
  return null;
}
