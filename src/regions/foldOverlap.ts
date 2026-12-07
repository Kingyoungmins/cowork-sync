// 04-regions §3.9 foldOverlap (REG-23, INV-REG-FOLD, INV-REG-NOVALID-OVERLAP). Task 1 declares OverlapClaim (type
// only, for the RegionJob union); Task 8 adds the pure foldOverlap. Pure and synchronous: op fields, blobs (as
// line arrays, REG-01) and booleans in and out; one mapper only (L-ONE-MAPPER) — every mapping is FoldMapper/1 of
// mapper.ts in fold mode: the D-capped hunks (D > D_CAP → WHOLE_FILE) and their image, with no deadline (fold mode
// has no time cap, REG-23); it reads no regionSpec, no label, no clock and parses nothing (INV-REG-FOLD). Imports
// only mapper.ts and types.ts (normalizeRanges is mapper.ts's re-export of lines.ts) — pinned by a source-scan test.
import { foldHunks, imageOf, normalizeRanges } from './mapper.js';
import type { Granularity, Hunk, Oid, Ranges } from './types.js';

export interface OverlapClaim { readonly granularity: Granularity; readonly anchorBlob: Oid | null; readonly ranges: Ranges; readonly tombstones: ReadonlyArray<{ readonly anchorBlob: Oid; readonly ranges: Ranges }>; }

/** The line arrays of every blob the two claims' anchors (and tombstone anchors) name, split on 0x0A (REG-01); the caller reads them. */
export type FoldLines = ReadonlyMap<Oid, readonly Buffer[]>;

/** C1's blocking rows in one blob: `whole` when some source mapped WHOLE_FILE (D > D_CAP), else the normalized union. */
interface FoldImage { readonly whole: boolean; readonly ranges: Ranges; }

/**
 * One fold_overlap job's caches (F4-20, perf-sec#3; ROBUST review I-1): the fold-mode hunks per (from, to) blob pair,
 * C1's image per (C1 object, to-blob) — an active claim paired with many ops of the commit is mapped into a blob once —
 * and each C2's normalized ranges. Pure caches: deterministic and uncapped, REG-23. The resolver builds each side once
 * and shares it across its pairs (the worker message keeps the sharing), so object identity is the side's identity.
 * `stats` counts the diffs and images computed (a test seam; it never changes an answer).
 */
export interface FoldMemo {
  readonly hunks: Map<string, readonly Hunk[] | null>;
  readonly images: WeakMap<OverlapClaim, Map<Oid, FoldImage>>;
  readonly targets: WeakMap<OverlapClaim, Ranges>;
  readonly stats: { diffs: number; images: number };
}

/** A fresh memo for one fold_overlap job (or one direct call). */
export function newFoldMemo(): FoldMemo {
  return { hunks: new Map(), images: new WeakMap(), targets: new WeakMap(), stats: { diffs: 0, images: 0 } };
}

/**
 * 04 §3.9's steps for one pair, C1 the active claim and C2 the op (04-regions.md:359: "decides whether claim op C2
 * conflicts with an active claim C1 of a different holder seat"):
 * 1. either side `file` → overlap (whole-file claims of different granularities still overlap);
 * 2. C1's ranges (from C1's anchor blob) and each of C1's tombstones (from the tombstone's own anchor blob, the
 *    resolver's `tombstone.anchor:path` entry) are mapped into C2's anchor blob with FoldMapper/1 in fold mode;
 * 3. a WHOLE_FILE mapping overlaps; a 'TOMBSTONE' image was mapped away entirely and blocks nothing further;
 * 4. an image and C2's ranges intersect as closed intervals (adjacent claims never overlap, 04 §3.13).
 * C2's own tombstones are never tested as C2 ranges. An absent-path C2 (anchorBlob null) has no ranges: only step 1
 * can make the pair overlap. An absent-path C1 has no ranges of its own and blocks through its tombstones (04 §3.5).
 * A source blob equal to C2's anchor blob needs no mapping (step 4 directly). The answer is "some source image
 * intersects C2's ranges", computed as one normalized union per (C1, to-blob) and a linear intersection.
 */
export function foldOverlap(c1: OverlapClaim, c2: OverlapClaim, lines: FoldLines, memo: FoldMemo = newFoldMemo()): boolean {
  if (c1.granularity === 'file' || c2.granularity === 'file') return true;
  const to = c2.anchorBlob;
  if (to === null) return false;
  const img = imageInto(c1, to, lines, memo);
  if (img.whole) return true;
  let target = memo.targets.get(c2);
  if (target === undefined) {
    target = normalizeRanges(c2.ranges);
    memo.targets.set(c2, target);
  }
  return sortedIntersect(img.ranges, target);
}

/** Steps 2–3 for every source of C1 (its ranges and each tombstone) into `to`, once per (C1, to). */
function imageInto(c1: OverlapClaim, to: Oid, lines: FoldLines, memo: FoldMemo): FoldImage {
  let byTo = memo.images.get(c1);
  if (byTo === undefined) {
    byTo = new Map();
    memo.images.set(c1, byTo);
  }
  const hit = byTo.get(to);
  if (hit !== undefined) return hit;
  memo.stats.images += 1;
  const parts: Array<readonly [number, number]> = [];
  let whole = false;
  const add = (ranges: Ranges, from: Oid): void => {
    if (whole) return;
    if (from === to) {
      parts.push(...ranges);
      return;
    }
    const hs = memoHunks(from, to, lines, memo);
    if (hs === null) {
      whole = true;
      return;
    }
    const image = imageOf(hs, ranges);
    if (image !== 'TOMBSTONE') parts.push(...image);
  };
  if (c1.anchorBlob !== null) add(c1.ranges, c1.anchorBlob);
  for (const t of c1.tombstones) add(t.ranges, t.anchorBlob);
  const out: FoldImage = { whole, ranges: whole ? [] : normalizeRanges(parts) };
  byTo.set(to, out);
  return out;
}

/** Closed-interval intersection of two normalized (sorted, disjoint) range lists, in one merge walk. */
function sortedIntersect(a: Ranges, b: Ranges): boolean {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const [alo, ahi] = a[i]!;
    const [blo, bhi] = b[j]!;
    if (alo <= bhi && blo <= ahi) return true;
    if (ahi < bhi) i++;
    else j++;
  }
  return false;
}

/**
 * mapRangesLines's fold-mode diff (mapper.ts foldHunks: the D_CAP-capped Myers pass, null when D > D_CAP),
 * memoized per (from, to). A blob with no line array is a resolver defect: it throws (the job crashes, the resolver
 * fails closed, R4-26).
 */
function memoHunks(from: Oid, to: Oid, lines: FoldLines, memo: FoldMemo): readonly Hunk[] | null {
  const key = `${from}>${to}`;
  const hit = memo.hunks.get(key);
  if (hit !== undefined) return hit;
  const fromLines = lines.get(from);
  const toLines = lines.get(to);
  if (fromLines === undefined || toLines === undefined) throw new Error(`foldOverlap: no line array for a claimed anchor (${fromLines === undefined ? from : to})`);
  memo.stats.diffs += 1;
  const hs = foldHunks(fromLines, toLines);
  memo.hunks.set(key, hs);
  return hs;
}
