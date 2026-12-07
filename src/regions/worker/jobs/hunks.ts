// The 'hunks' job: FoldMapper/1 hunks of two line arrays (04 §3.4; REG-07). The rows arrive as Buffer views (main.ts revives posted
// Uint8Arrays); the result is the direct function's.
import { foldHunks, hunks } from '../../mapper.js';
import type { RegionJob } from '../../pool.js';
import type { Hunk } from '../../types.js';
import type { JobCtx } from '../jobs.js';

// With `cap` (REG-07 step 5, 04:578 "D > 5,000 → WHOLE_FILE in every mode"): null once D exceeds D_CAP, so the job is bounded
// by one capped forward pass plus its backtrack (the caller degrades WHOLE_FILE); without it, the full-D hunks.
export async function handle(job: Extract<RegionJob, { kind: 'hunks' }>, _ctx: JobCtx): Promise<Hunk[] | null | 'deadline'> {
  return job.cap === undefined ? hunks(job.from, job.to) : foldHunks(job.from, job.to);
}
