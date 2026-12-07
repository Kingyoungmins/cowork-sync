// The fold's overlap batch (Plan 4 Task 8; R4-26, REG-23, REG-31; 04-regions §3.9, §6 "Blob object missing when
// folding"): every overlap pair one board commit's claim ops ask, answered by ONE `fold_overlap` worker job at
// priority 'bg' with no deadline (fold mode has no time cap, REG-23) after ONE read of the blobs the pairs name (the
// region cache first, then a single `cat-file --batch` for the rest). A blob the object store lacks is reported as
// `{ missing }` — the fold does not guess (04 §6): the caller (the claim inputs resolver) raises
// FoldObjectMissingError and the fold does not advance. A job that does not answer, or answers the wrong number of
// booleans, throws: a fail-open answer would let an overlapping claim fold HELD. Reads no regionSpec, label, clock or
// parse table (INV-REG-FOLD): this module imports nothing under src/regions/worker/ — plan :2243's import-scan cell
// that pins it is on the pre-release list (C4-40); no test pins it yet. Not wired: claimInputsResolver
// (src/claims/foldInputs.ts) runs its own job, because ClaimFoldInputs also carries the line arrays this batch reads
// and does not return (C4-40 drops the wiring).
import type { OverlapClaim } from './foldOverlap.js';
import { lineArray } from './lines.js';
import type { RegionService } from './service.js';
import type { Oid } from './types.js';

/** The distinct blobs the pairs map from or into, each side object once (sides are shared across pairs). */
function blobsOf(pairs: ReadonlyArray<{ readonly c1: OverlapClaim; readonly c2: OverlapClaim }>): Oid[] {
  const sides = new Set<OverlapClaim>();
  for (const { c1, c2 } of pairs) {
    sides.add(c1);
    sides.add(c2);
  }
  const out = new Set<Oid>();
  for (const x of sides) {
    if (x.anchorBlob !== null) out.add(x.anchorBlob);
    for (const t of x.tombstones) out.add(t.anchorBlob);
  }
  return [...out];
}

/**
 * One 'fold_overlap' worker job for a board commit's pairs (bg priority, no deadline): one answer per pair, in order;
 * a missing blob → { missing } (the first one, in pair order); no pairs → [] without a job or a read.
 */
export async function foldOverlapBatch(s: RegionService, pairs: ReadonlyArray<{ c1: OverlapClaim; c2: OverlapClaim }>): Promise<boolean[] | { missing: Oid }> {
  if (pairs.length === 0) return [];
  const lines = new Map<Oid, readonly Buffer[]>();
  const want: Oid[] = [];
  for (const b of blobsOf(pairs)) {
    const cached = s.deps.cache.lines(b);
    if (cached !== undefined) lines.set(b, cached);
    else want.push(b);
  }
  if (want.length > 0) {
    let blobs: Buffer[];
    try {
      blobs = await s.deps.repo.readBlobs(want);
    } catch (e) {
      // Classified by git's exit status (cat-file -t), never by the text of the failure.
      for (const b of want) if (!(await s.deps.repo.hasObject(b, 'blob'))) return { missing: b };
      throw e;
    }
    want.forEach((b, i) => lines.set(b, lineArray(blobs[i]!)));
  }
  const r = await s.deps.workers.run({ kind: 'fold_overlap', pairs: pairs.map(({ c1, c2 }) => ({ c1, c2 })), lines }, 'bg', null);
  if (r.kind !== 'ok') throw new Error(`foldOverlapBatch: the fold_overlap job did not answer (${r.kind})`);
  const vals = r.value as boolean[];
  if (!Array.isArray(vals) || vals.length !== pairs.length || vals.some((v) => typeof v !== 'boolean')) {
    throw new Error(`foldOverlapBatch: ${Array.isArray(vals) ? vals.length : 'no'} answers for ${pairs.length} pairs`);
  }
  return vals;
}
