// The claim-fold pairing (04 §3.9 step 2; R4-26, R4-27, X-92 as decided by the owner on 2026-10-08) — Task 8.
// The one place that turns named needs and resolved tree entries into OverlapClaim pairs, the tombstone ancestry
// rule included (contract addition 8); the viewer reader (8a Task 20) shares it. Pure and synchronous, imports
// types only (pinned by test/unit/overlapPairs.test.ts): OverlapClaim from src/regions/foldOverlap.ts (declared
// there since Task 1/Task 8) and no fold code at all.
import type { OverlapClaim } from '../regions/foldOverlap.js';

/**
 * One side of a pair as claimFoldNeeds names it (ClaimPairSide of src/board/fold.ts, re-declared structurally):
 * `kind` 'record' for an active claim of the previous state, 'op' for a claim op of the commit; `anchorTree` the
 * tree of the side's own-path entry (an op's: the carrying commit's live code; a record's: its anchor, never read);
 * `anchorBlob` the side's base_blob (null for the absent-path form); each tombstone with its own anchor commit.
 */
export interface ClaimSide {
  readonly claimId: string;
  readonly kind: 'record' | 'op';
  readonly anchorTree: string;
  readonly path: string;
  readonly granularity: OverlapClaim['granularity'];
  readonly anchorBlob: string | null;
  readonly ranges: OverlapClaim['ranges'];
  readonly tombstones: ReadonlyArray<{ readonly anchor: string; readonly ranges: OverlapClaim['ranges'] }>;
}

/** The needs one commit's claim ops named (ClaimFoldNeeds of src/board/fold.ts, re-declared structurally). */
export interface ClaimNeed {
  treeEntries: ReadonlyArray<readonly [string, string]>;
  anchors: readonly string[];
  /** (C1, C2): C1 the active claim (a record, or an earlier claim op of the commit), C2 the op. */
  pairs: ReadonlyArray<readonly [ClaimSide, ClaimSide]>;
}

/**
 * The pure step from the named needs and the resolved tree entries (`<tree>:<path>` → blob; a tombstone anchor
 * that is no ancestor of the live code, or whose tree lacks the path, has no entry: 'ABSENT', contract addition 3)
 * to the overlap pairs. Returns the **needs.pairs indices** of the pairs that are asked — the resolver reads the
 * fold_overlap answers back into a full-length `answers` array at these indices (one answer per needs.pairs element,
 * false where a pair is not asked), so the fold's slot indices stay aligned with the answers. A pair is not asked
 * when one side can never be active at that op: an op side whose base_blob is not its own-path entry (or that is
 * not the absent-path form for an absent path) or that has an ABSENT tombstone folds invalid before the overlap
 * row (PRO-17), so its blobs are never read and never sent (a hostile base_blob or tombstone anchor costs nothing,
 * F4-10). A record's ABSENT tombstone blocks nothing. Every other pair is asked, each at its own index: two pairs
 * of the same claim ids (a record and its re-anchor in the commit) ask different questions (F4-17). Each asked
 * side carries its tombstones mapped to their blobs (04 §3.9 step 2: each tombstone is mapped from its own anchor).
 */
export function overlapPairsOf(
  needs: ClaimNeed,
  _prev: unknown,
  entries: ReadonlyMap<string, { readonly blob: string; readonly mode: string }>,
): Array<{ readonly c1: OverlapClaim; readonly c2: OverlapClaim; readonly index: number }> {
  void _prev;
  const out: Array<{ c1: OverlapClaim; c2: OverlapClaim; index: number }> = [];
  // Each side object is resolved once and the one result is shared by every pair that names it (ROBUST review I-1:
  // the worker message and the job's per-side image memo keep the sharing).
  const resolved = new Map<ClaimSide, OverlapClaim | null>();
  const once = (s: ClaimSide): OverlapClaim | null => {
    if (!resolved.has(s)) resolved.set(s, sideOf(s, entries));
    return resolved.get(s)!;
  };
  for (const [index, [s1, s2]] of needs.pairs.entries()) {
    const c1 = once(s1);
    const c2 = once(s2);
    if (c1 === null || c2 === null) continue;
    out.push({ c1, c2, index });
  }
  return out;
}

/** The OverlapClaim of one side with its tombstones resolved; null for an op side that folds invalid before the overlap row. */
function sideOf(s: ClaimSide, entries: ReadonlyMap<string, { readonly blob: string; readonly mode: string }>): OverlapClaim | null {
  const tombstones: Array<{ anchorBlob: OverlapClaim['tombstones'][number]['anchorBlob']; ranges: OverlapClaim['ranges'] }> = [];
  for (const t of s.tombstones) {
    const e = entries.get(`${t.anchor}:${s.path}`);
    if (e === undefined) {
      if (s.kind === 'op') return null;
      continue;
    }
    tombstones.push({ anchorBlob: e.blob as OverlapClaim['tombstones'][number]['anchorBlob'], ranges: t.ranges });
  }
  if (s.kind === 'op') {
    const e = entries.get(`${s.anchorTree}:${s.path}`);
    const ok = e === undefined
      ? s.anchorBlob === null && s.ranges.length === 0 && s.tombstones.length > 0
      : s.anchorBlob !== null && s.anchorBlob === e.blob;
    if (!ok) return null;
  }
  return { granularity: s.granularity, anchorBlob: s.anchorBlob as OverlapClaim['anchorBlob'], ranges: s.ranges, tombstones };
}
