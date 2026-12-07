// The 'fold_overlap' job: foldOverlap answers for one board commit's claim pairs (04 §3.9; REG-23). Fold mode has
// no time cap and ignores the job's deadline; a handler throw resolves {kind: 'crashed'} (the pool respawns the
// worker). L-ONE-MAPPER: the mapping runs only in src/regions/mapper.ts.
import { foldOverlap, newFoldMemo } from '../../foldOverlap.js';
import type { RegionJob } from '../../pool.js';
import type { JobCtx } from '../jobs.js';

export async function handle(job: Extract<RegionJob, { kind: 'fold_overlap' }>, _ctx: JobCtx): Promise<boolean[] | 'deadline'> {
  // One memo per job (F4-20, ROBUST I-1): each blob pair is diffed once and each active claim mapped into a blob once.
  const memo = newFoldMemo();
  return job.pairs.map((p) => foldOverlap(p.c1, p.c2, job.lines, memo));
}
