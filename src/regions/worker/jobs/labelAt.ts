// The 'label_at' job: the label of the unit at one row, for label verification (04 §3.17; REG-34). The worker reads the
// row from the symbol table of the blob: the table job's own table when that blob's tree is still live in this worker
// (same parse key, same bytes, same regionSpec — no second parse, F4-78), else one parse under the table job's parse key
// (so a label_at tree replaces, never evicts, the blob's table tree) and the table built from it. The row is read
// through leafLabelAt (labels.ts) — a null for a blank/outside row, an error span on the row, a block table (grammar
// null) or a NO_TABLE. The job reads rows through the line table (L-OFFSETS); no byte or character offset crosses its
// input or output (INV-REG-COORD): the answer is a Label or null.
import type { RegionJob } from '../../pool.js';
import type { Label } from '../../types.js';
import type { JobCtx } from '../jobs.js';
import { inputEdit } from '../lineTable.js';
import { buildTable } from '../tables.js';
import { leafLabelAt } from '../../label.js';
import { parseKey, parseStateOf, rememberParse } from './table.js';

export async function handle(job: Extract<RegionJob, { kind: 'label_at' }>, ctx: JobCtx): Promise<Label | null | 'deadline'> {
  const { recent, tables } = parseStateOf(ctx.parser);
  const key = parseKey(job.lang, job.ref);
  const old = recent.get(key);
  const known = tables.get(key);
  if (known !== undefined && old !== undefined && old.equals(job.bytes) && ctx.parser.liveKeys().includes(key)
    && (!('units' in known) || known.regionSpec === job.regionSpec)) {
    return 'units' in known ? leafLabelAt(known, job.line) : null;
  }
  const edit = old !== undefined && !old.equals(job.bytes) && ctx.parser.liveKeys().includes(key) ? { key, edit: inputEdit(old, job.bytes) } : undefined;
  const tree = ctx.parser.parse(job.lang, job.bytes, key, ctx.deadline, edit);
  if (tree === 'deadline') return 'deadline';
  // This worker's grammar did not load (or the bytes are not UTF-8): no label here; the caller degrades to null (P2).
  if (tree === 'unavailable') return null;
  rememberParse(ctx.parser, key, job.bytes);
  const t = await buildTable(job.lang, tree, job.bytes, job.regionSpec, ctx.deadline);
  if (t === 'deadline') return 'deadline';
  if (ctx.parser.liveKeys().includes(key)) tables.set(key, t);
  if (!('units' in t)) return null;                       // NO_TABLE (the bytes were parsed, so only an overrun lands here)
  return leafLabelAt(t, job.line);
}
