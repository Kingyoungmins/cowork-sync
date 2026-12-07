// CONFIRM (04 §3.11 steps 1–5; REG-15, REG-28, REG-29, REG-33, REG-35; T-REG-27 (a)–(c), T-REG-25; R1-047,
// R2-A11…R2-A14) — Task 11. Steps:
//   1. an empty or > 50 %-shorter post-image without a confirming second read is deferred (store.deferConfirm);
//      an 'unstable' effect never reaches this function (the step body answers undecided).
//   2. hunks: FoldMapper/1 hunks(pre, post) from the service's cache-backed lines (EOL/BOM-only differences give
//      none by the mapper's line equality). 'ABSENT' pre = the empty file; 'ABSENT' post deletes every row.
//   3. touches: the foreign claims of viewAtOpen the hunks touch, each mapped from its anchor/srcBlob into the
//      pre-image by REG-07 local mode first (F4-33; an unmappable claim is a degraded-whole-file touch) (a claim
//      folded between Pre and Post is not a CONFIRM touch — the view recorded at the open decides, glossary §10 K2;
//      touches carry the holder).
//   4. drafts: Algorithm CLAIM (src/claims/draft.ts) over the post-image table; seatEffectStep writes them to
//      the store, confirm itself only computes them (A-10).
//   5. notOwnContained: only for a wake turn (REG-33) — O from e.viewAtOpen and only when turn.origin === 'wake'
//      (contract addition 5), the hunks `contained` does not cover (T-REG-25, R1-114).
// Reads only through the host view; writes nothing (REG-35); every hunk/image from src/regions/mapper
// (L-ONE-MAPPER); no git command at all (L-REGION-WRITE).
import type { Hunk, BlobRef, Ranges, RegionTable, TableOrNone } from '../regions/types.js';
import { isDisk } from '../regions/types.js';
import type { Deadline } from '../regions/budgets.js';
import { lineArray } from '../regions/lines.js';
import { hunks as mapperHunks, imageOf } from '../regions/mapper.js';
import { contained, type OwnClaimImage } from '../regions/contained.js';
import { touch, type TouchClaim } from '../regions/touch.js';
import type { ClaimView, ConfirmResult, Draft, SeatEffect, ViewClaim } from './types.js';
import type { ClaimStore } from './store.js';
import { draftClaims, type DraftCtx } from './draft.js';
import { mapClaimInto, withLines, type LineReader, type MapCtx } from './view.js';

/** The context confirm reads: the store (deferConfirm, new ids), the path, the seat, the tables and lines, the
 *  view at the Pre/TXN open and the deferred-confirm sink. Built by seatEffectStep over the engine core. */
export interface ConfirmCtx {
  readonly store: ClaimStore;
  readonly selfSeat: string;
  readonly seatPeer: string;
  /** The confirmed effect's path (one effect per ctx). */
  readonly path: string;
  readonly regionSpec: string;
  /** REG-21's view recorded at the Pre or TXN open; null → no CONFIRM touch and no O. */
  readonly viewAtOpen: ClaimView | null;
  /** The post-image table (may be NO_TABLE) and the last-good table (REG-18) of the path. */
  readonly postTable: TableOrNone;
  readonly lastGood: { readonly table: RegionTable; readonly lines: readonly Buffer[] } | null;
  readonly preLines: readonly Buffer[];
  readonly postLines: readonly Buffer[];
  /** The confirming second read CONFIRM step 1 needs for an empty or > 50 %-shorter post-image (T-REG-27 (b)). */
  readonly secondRead: boolean;
  /** deferConfirm's sink (the store's) — confirm never holds effects itself. */
  defer(e: SeatEffect): void;
  /** newClaimId from the store's Random (R4-24). */
  newClaimId(): string;
  /** The line reader the claim mapping reads each claim's anchor/srcBlob through (REG-07 local mode, F4-33); absent →
   *  the store's snapshots and cache (storeLines). A source it cannot read maps WHOLE_FILE (P2). */
  readonly lines?: LineReader;
  /** REG-07's local-mode deadline for each claim mapping of steps 3–5 (deadline('map'), 200 ms, 04:499; the engine
   *  binds `() => budgets.deadline('map')`); absent → never expires. PREDICT's 15 ms gate deadline never bounds
   *  CONFIRM's mapping (R4-71 gives it to predict only; SPEC I-4, ROBUST I-1). */
  mapDeadline?(): Deadline;
}

/** A never-expiring deadline (a ConfirmCtx without mapDeadline). */
const NEVER: Deadline = { kind: 'map', budgetMs: Number.POSITIVE_INFINITY, expired: (): boolean => false, remainingMs: (): number => Number.MAX_SAFE_INTEGER };

/** The claims of the view on one path, each mapped from its anchor/srcBlob into the pre-image (the hunks' base) by
 *  REG-07 local mode (04 §3.11 CONFIRM step 3, F4-33): a file claim, a foreign regionSpec, an unreadable source, a
 *  D > 5,000 or expired mapping is WHOLE_FILE (P2); an ABSENT pre-image (a new file) maps every claim WHOLE_FILE
 *  (touch step 1). The pre-image's own rows serve its ref; every other ref reads through `reader`. */
function claimImages(view: ClaimView | null, path: string, pre: BlobRef | 'ABSENT', preLines: readonly Buffer[], reader: LineReader, regionSpec: string, mapDeadline: () => Deadline): Array<{ c: ViewClaim; inPre: Ranges | 'TOMBSTONE' | 'WHOLE_FILE' }> {
  if (view === null) return [];
  const out: Array<{ c: ViewClaim; inPre: Ranges | 'TOMBSTONE' | 'WHOLE_FILE' }> = [];
  const mctx: MapCtx = { regionSpec, lines: pre === 'ABSENT' ? reader : withLines(reader, pre, preLines) };
  for (const c of view.claims) {
    if (c.path !== path) continue;
    out.push({ c, inPre: pre === 'ABSENT' ? 'WHOLE_FILE' : mapClaimInto(mctx, c, pre, mapDeadline()) });
  }
  return out;
}

/** The line reader a ctx without one falls back to: the claim store's snapshot store (a DiskSnapshotId) and table
 *  cache (a stored oid) — the same reads predictStep's reader makes; anything else is unreadable (null). */
export function storeLines(store: ClaimStore): LineReader {
  return (ref: BlobRef) => {
    if (isDisk(ref)) {
      try {
        return lineArray(store.snapshots.bytes(ref));
      } catch {
        return store.cache.lines(ref) ?? null;
      }
    }
    return store.cache.lines(ref) ?? null;
  };
}

/** The whole confirm (04 §3.11 steps 1–5) for one stable effect; the engine's seatEffectStep feeds the ctx. It takes
 *  no gate deadline: every claim mapping runs under ctx.mapDeadline (REG-07 local mode), never the gate budget
 *  (SPEC I-4, ROBUST I-1; the dead third argument is dropped, C4-20 item 2). */
export function confirm(e: SeatEffect, ctx: ConfirmCtx): ConfirmResult {
  // Step 1: the deferred rows (T-REG-27 (b): an empty or > 50 %-shorter post-image without a confirming read).
  const post = ctx.postLines;
  const pre = ctx.preLines;
  const size = (b: readonly Buffer[]): number => b.reduce((n, x) => n + x.length, 0);
  if (!ctx.secondRead && (post.length === 0 || size(pre) * 0.5 > size(post))) {
    ctx.defer(e);
    return { status: 'deferred', hunksInBase: [], touches: [], localTouches: [], drafts: [], notOwnContained: [] };
  }
  // Step 2: the hunks (EOL/BOM-only differences give none by the mapper's line equality).
  const hunksInBase = mapperHunks(pre, post);
  // Step 3: the touches against the view recorded at the open (K2), carrying the holder.
  const touches: Array<ConfirmResult['touches'][number]> = [];
  const reader = ctx.lines ?? storeLines(ctx.store);
  const mapDeadline = (): Deadline => ctx.mapDeadline?.() ?? NEVER;
  const images = hunksInBase.length > 0 ? claimImages(ctx.viewAtOpen, ctx.path, e.pre, pre, reader, ctx.regionSpec, mapDeadline) : [];
  for (const { c, inPre } of images) {
    if (c.holder.peer === ctx.seatPeer && c.holder.seat === ctx.selfSeat) continue;   // K2: foreign claims only (04 §3.11 step 3)
    if (inPre === 'WHOLE_FILE') { touches.push({ claimId: c.claimId, holder: c.holder, reason: 'degraded-whole-file' }); continue; }
    if (inPre === 'TOMBSTONE') continue;   // nothing of the claim is left in the pre-image
    const tc: TouchClaim = { granularity: c.granularity, regionSpec: c.regionSpec };
    const inPost = imageOf(hunksInBase, inPre);
    for (const h of hunksInBase) {
      const t = touch(h, tc, { inBase: inPre, inPost, post: ctx.postTable, groupNameHit: false }, ctx.regionSpec);
      if (t.touch) { touches.push({ claimId: c.claimId, holder: c.holder, reason: t.reason }); break; }
    }
  }
  // Step 4: the drafts (Algorithm CLAIM over the post-image table) with the local overlap check's touches
  // (T-REG-18's local half; a draft it drops is not recorded — the step never writes it).
  const claimed = draftClaimsOf(e, ctx, post, hunksInBase, reader, mapDeadline);
  // Step 5: notOwnContained (a wake turn only).
  const notOwnContained = notOwnContainedOf(e, ctx, hunksInBase, images);
  return { status: 'confirmed', hunksInBase, touches, localTouches: claimed.localTouches, drafts: claimed.drafts, notOwnContained };
}

/** Steps 4's Algorithm CLAIM over the ctx's tables and view (its claim mapping reads through the same reader). */
function draftClaimsOf(e: SeatEffect, ctx: ConfirmCtx, post: readonly Buffer[], hs: readonly Hunk[], reader: LineReader, mapDeadline: () => Deadline): { drafts: readonly Draft[]; localTouches: ConfirmResult['touches'] } {
  const dctx: DraftCtx = {
    path: ctx.path, seatPeer: ctx.seatPeer, seat: ctx.selfSeat, agent: e.agent, csId: e.csId, srcBlob: (e.post === 'ABSENT' ? null : e.post) as Draft['srcBlob'],
    postTable: ctx.postTable, lastGood: ctx.lastGood, view: ctx.viewAtOpen, drafts: () => ctx.store.drafts(), newClaimId: ctx.newClaimId,
    lines: reader, regionSpec: ctx.regionSpec, mapDeadline, pre: { ref: e.pre, lines: ctx.preLines },
  };
  return draftClaims({ agent: e.agent, csId: e.csId }, dctx, post, hs);
}

/** Step 5: the hunks of a wake turn the own-claim set O does not contain (contract addition 5: O from
 *  e.viewAtOpen and only when turn.origin === 'wake'; T-REG-25, R1-114), each own claim by its image in the
 *  pre-image (step 3's mapping; 04 §3.6 containment form, F4-33). */
function notOwnContainedOf(e: SeatEffect, ctx: ConfirmCtx, hs: readonly Hunk[], images: ReadonlyArray<{ c: ViewClaim; inPre: Ranges | 'TOMBSTONE' | 'WHOLE_FILE' }>): readonly Hunk[] {
  if (e.turn.origin !== 'wake') return [];   // a prompt turn computes none (REG-33, R2-A14)
  if (hs.length === 0) return [];
  const own: OwnClaimImage[] = [];
  for (const { c, inPre } of images) {
    if (c.holder.peer !== ctx.seatPeer || c.holder.seat !== ctx.selfSeat) continue;   // O = this seat's claims only (REG-33)
    if (e.turn.firstConfirmedInTurn.has(c.claimId)) continue;   // O minus first-confirmed claims (R1-111)
    if (inPre === 'TOMBSTONE') continue;   // nothing of it is left: it contains nothing
    own.push({ granularity: c.granularity, inBase: inPre, inPost: inPre === 'WHOLE_FILE' ? 'WHOLE_FILE' : imageOf(hs, inPre) });
  }
  return hs.filter((h) => !contained(h, own, ctx.postTable));
}

export type { Draft };
