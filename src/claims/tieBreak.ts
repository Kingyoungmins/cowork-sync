// The D8 step-4 tie-break (03-data Algorithm D8 step 4, DAT-44; 04-regions §3.8's routing paragraph; R4-47) — Task 15.
// The caller (src/engine/mergeChecks.ts) binds conflict()'s optional `tieBreak` hook to this answer; conflict() calls
// it once per TAKE_TIP verdict (steps 2 and 5 included, never CONCAT or DEFER — contract addition 3) and sets
// TAKE_TIP.breach iff it answers 'breach'. Pure over the caller's claim view (Task 11's claimView at the lease
// value): it reads no registry, no disk, no git object it is not handed (L-REGION-WRITE: this module reads only).
//
// Reading of "LOCAL holder" and "TIP side" (Plan 4 Task 15 contract addition; this comment): the conflict rows are
// the base rows (s1) covered by both sides' hunks — D8 step 4: "Map the conflict rows of s1 (the base rows covered
// by both sides' hunks) through REG's touch test against the claim view at the lease value". LOCAL claims = the
// view's claims on path whose holder peer is this daemon's self (any seat); TIP-side claims = the view's claims on
// path that are NOT local. 'breach' iff the earliest LOCAL claim that touches those rows isEarlier than every
// TIP-side claim that touches them — the local side's composition is behind every TIP-side claim on the rows, so
// taking TIP breaks an earlier local claim's hold; 'k4' otherwise (the causer is the later claim's side, or the
// local side with no published claim on either side — the later code publisher).
//
// A claim "touches the rows" exactly per REG's touch: the claim mapped into s1 (REG-07 local mode, Task 11's
// mapClaimInto — a file claim or a regionSpec mismatch degrades to WHOLE_FILE, touch step 1's P2), the image of the
// rows' unit image in the claim's side, the side's post table (a missing entry answers NO_TABLE — touch's
// boundary-no-table, the conservative touch), no group-name half (both sides' rows sit in the base already or at the
// same base positions: no added units outside the mapped image decide here).
//
// The conflict rows (F4-81): a side's hunk that conflicts with no hunk of the other side is not a conflict row (a
// local edit elsewhere in the file, or a TIP edit inside another claim away from the conflict, decides nothing).
// Every claim on the path is mapped from its own source blobs, which are loaded first (F4-82: a cold cache would
// map every claim WHOLE_FILE). The diffs run once per side (F4-60) — in the region worker pool when the host offers
// one, else on this thread under REG-07's D cap (D > 5,000 → the whole-file form) — and the local-mode mapping
// reads the host's deadline('map') (F4-61: 200 ms → WHOLE_FILE, REG-07, 04-regions:499).
import { foldHunks, imageOf } from '../regions/mapper.js';
import { mapClaimInto, isEarlier, type ClaimCtx } from './view.js';
import { touch } from '../regions/touch.js';
import type { Deadline } from '../regions/budgets.js';
import type { OidOrAbsent } from '../git/oid.js';
import type { BlobRef, Hunk, Ranges, TableOrNone } from '../regions/types.js';
import type { ClaimView, ViewClaim } from './types.js';

/** A never-expiring deadline: only for a host that offers no deadline('map') (a hand-built test host). The tie-break
 *  itself has no time budget (like B1, R4-71); its local-mode mapping does — REG-07's 200 ms cap (F4-61). */
const NEVER: Deadline = {
  kind: 'gate', budgetMs: Number.POSITIVE_INFINITY,
  expired: (): boolean => false, remainingMs: (): number => Number.MAX_SAFE_INTEGER,
};

/** The caller's accessors (the engine's claimHost; unit tests hand-build one over committed blobs). `table` feeds
 *  touch's boundary half; a missing blob answers NO_TABLE (boundary-no-table, the conservative touch). `load` makes
 *  a blob's rows readable by `lines`. `hunks` is the worker-pool diff (F4-60; absent: the diff runs here under the D
 *  cap); `mapDeadline` is REG-07's local-mode deadline('map') (F4-61; absent: the mapping never expires). */
export interface TieBreakHost {
  readonly self: string;
  readonly regionSpec: string;
  readonly view: ClaimView | null;
  lines(ref: BlobRef): readonly Buffer[] | null;
  load(ref: BlobRef, path: string): Promise<void>;
  table(ref: BlobRef, path: string): Promise<TableOrNone>;
  hunks?(from: BlobRef, to: BlobRef, path: string): Promise<readonly Hunk[] | 'WHOLE_FILE'>;
  mapDeadline?(): Deadline;
}

/** mapClaimInto's ctx: it reads granularity/regionSpec, `lines` and the claim's own source only (the fold's state,
 *  order and store serve claimView/seatIsLater, neither of which the tie-break runs). */
function ctxOf(host: TieBreakHost): ClaimCtx {
  return {
    tip: '0'.repeat(40) as never,
    state: null,
    order: new Map(),
    store: { drafts: (): never[] => [] } as unknown as ClaimCtx['store'],
    self: host.self as never,
    regionSpec: host.regionSpec,
    lines: (ref: BlobRef) => host.lines(ref),
  };
}

/** The blob refs a claim's mapping reads from (its source), for the preload step (breach.ts's twin). */
function sourceRefs(c: ViewClaim): BlobRef[] {
  const src = c.source;
  return src.kind === 'tentative'
    ? [src.srcBlob]
    : src.anchorBlob === null ? src.tombstones.map((t) => t.anchorBlob) : [src.anchorBlob, ...src.tombstones.map((t) => t.anchorBlob)];
}

/** One hunk over every row: the whole-file form of a side whose diff could not be made (over the D cap, unreadable). */
const wholeOf = (baseRows: number, sideRows: number): readonly Hunk[] => [{ aLo: 1, aHi: Math.max(1, baseRows), bLo: 1, bHi: sideRows }];

/** Per host (one apply's or one publish build's hooks): hunks(from, to) once per blob pair (F4-60). */
const memos = new WeakMap<TieBreakHost, Map<string, readonly Hunk[]>>();

/** hunks(base, side) through the host's worker pool when it offers one, else here under the D cap (foldHunks: null
 *  over 5,000); over the cap, unreadable or a failed job → the whole-file form (every claim on the path touches it). */
async function sideHunks(host: TieBreakHost, path: string, base: BlobRef, side: BlobRef, baseLines: readonly Buffer[], sideLines: readonly Buffer[]): Promise<readonly Hunk[]> {
  let memo = memos.get(host);
  if (memo === undefined) {
    memo = new Map();
    memos.set(host, memo);
  }
  const key = `${base}>${side}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  let hs: readonly Hunk[] | 'WHOLE_FILE' | null;
  if (host.hunks !== undefined) {
    try {
      hs = await host.hunks(base, side, path);
    } catch {
      hs = 'WHOLE_FILE';
    }
  } else {
    hs = foldHunks(baseLines, sideLines);
  }
  const out = hs === null || hs === 'WHOLE_FILE' ? wholeOf(baseLines.length, sideLines.length) : hs;
  memo.set(key, out);
  return out;
}

/**
 * The conflict rows of one side as the hunks touch tests (D8 step 4: "the base rows covered by both sides'
 * hunks"): every hunk h of `hs` that conflicts with a hunk g of `other` — git's merge rule: the base spans
 * [aLo, aHi + 1) overlap or abut (a pure insertion after k is the empty span at k + 1) — narrowed to the base rows
 * both cover (h ∩ g), or, when they only abut or g is a pure insertion, to h's rows bordering g
 * (h ∩ [g.aLo − 1, g.aHi + 1]). A pure insertion h is kept whole: touch's insertion steps read its position and
 * its inserted rows. A hunk that conflicts with nothing on the other side contributes no row.
 */
export function conflictHunks(hs: readonly Hunk[], other: readonly Hunk[]): Hunk[] {
  const out: Hunk[] = [];
  for (const h of hs) {
    for (const g of other) {
      if (!(h.aLo <= g.aHi + 1 && g.aLo <= h.aHi + 1)) continue;
      if (h.aLo > h.aHi) {
        out.push(h);
        break;
      }
      let lo = Math.max(h.aLo, g.aLo);
      let hi = Math.min(h.aHi, g.aHi);
      if (lo > hi) {
        lo = Math.max(h.aLo, g.aLo - 1);
        hi = Math.min(h.aHi, g.aHi + 1);
      }
      if (lo <= hi) out.push({ aLo: lo, aHi: hi, bLo: h.bLo, bHi: h.bHi });
    }
  }
  return out;
}

/** Whether claim `c` (already mapped into the base) touches one side's conflict rows, per D8 step 4's touch test:
 *  its image in the side through the side's hunks, the side's post table, touch per conflict-row hunk. */
async function touchesRows(host: TieBreakHost, path: string, c: ViewClaim, mapped: Ranges | 'TOMBSTONE' | 'WHOLE_FILE', side: BlobRef, hs: readonly Hunk[], rows: readonly Hunk[]): Promise<boolean> {
  if (rows.length === 0) return false;
  const inBase: Ranges | 'WHOLE_FILE' = mapped === 'TOMBSTONE' ? [] : mapped;
  const inPost = mapped === 'WHOLE_FILE' || mapped === 'TOMBSTONE' ? [] : imageOf(hs, mapped);
  const post = await host.table(side, path);
  for (const h of rows) {
    const t = touch(h, { granularity: c.granularity, regionSpec: c.regionSpec }, { inBase, inPost, post, groupNameHit: false }, host.regionSpec);
    if (t.touch) return true;
  }
  return false;
}

/**
 * The D8 step-4 tie-break (DAT-44): 'breach' when taking TIP would displace an earlier LOCAL claim's hold on the
 * conflict rows, 'k4' otherwise. `s1` = A[p], `s2` = LOCAL, `s3` = TIP[p] — exactly the stages conflict() passes.
 */
export async function claimTieBreak(host: TieBreakHost, path: string, s1: OidOrAbsent, s2: OidOrAbsent, s3: OidOrAbsent): Promise<'k4' | 'breach'> {
  const view = host.view;
  if (view === null) return 'k4';
  const local = view.claims.filter((c) => c.path === path && c.holder.peer === host.self);
  if (local.length === 0) return 'k4';   // no published claim on either side: the causer is the local side (K4)
  const tipSide = view.claims.filter((c) => c.path === path && c.holder.peer !== host.self);
  if (s1 === 'ABSENT' || s2 === 'ABSENT') return 'k4';   // add/add, whole-file and rename units: step 5's plain K4
  const base = s1 as BlobRef;
  const loc = s2 as BlobRef;
  // Preload every line array the diffs and the mappings read (F4-82; breach() does the same).
  await host.load(base, path);
  await host.load(loc, path);
  if (s3 !== 'ABSENT') await host.load(s3 as BlobRef, path);
  for (const c of [...local, ...tipSide]) for (const ref of sourceRefs(c)) await host.load(ref, path);
  const baseLines = host.lines(base);
  const s2Lines = host.lines(loc);
  if (baseLines === null || s2Lines === null) return 'k4';
  const s3Lines = s3 === 'ABSENT' ? null : host.lines(s3 as BlobRef);
  const h2 = await sideHunks(host, path, base, loc, baseLines, s2Lines);
  // TIP deleted p (modify/delete) or its rows cannot be read: TIP's side covers every base row.
  const h3 = s3 === 'ABSENT' || s3Lines === null ? wholeOf(baseLines.length, 0) : await sideHunks(host, path, base, s3 as BlobRef, baseLines, s3Lines);
  const rows2 = conflictHunks(h2, h3);
  const rows3 = conflictHunks(h3, h2);
  const ctx = ctxOf(host);
  const deadline = (): Deadline => host.mapDeadline?.() ?? NEVER;
  // The earliest LOCAL claim that touches the conflict rows (its touch verdict over the local side's rows).
  let earliest: { tier: 0 | 1; a: number; b: number } | null = null;
  for (const c of local) {
    if (await touchesRows(host, path, c, mapClaimInto(ctx, c, base, deadline()), loc, h2, rows2)) {
      if (earliest === null || isEarlier(c.order, earliest)) earliest = c.order;
    }
  }
  if (earliest === null) return 'k4';   // no local claim covers the rows: the causer is the later publisher (K4)
  if (s3 !== 'ABSENT' && s3Lines !== null) {
    for (const c of tipSide) {
      if (!(await touchesRows(host, path, c, mapClaimInto(ctx, c, base, deadline()), s3 as BlobRef, h3, rows3))) continue;
      if (!isEarlier(earliest, c.order)) return 'k4';   // a TIP-side claim at or before the earliest local one: K4
    }
  }
  return 'breach';   // the earliest local claim is earlier than every TIP-side claim on the rows (or TIP has none)
}
