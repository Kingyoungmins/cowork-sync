// The 'table' job: a RegionTable or NO_TABLE for one blob (04 §3.3; REG-05, REG-06; R1-081, R4-14). Class 6 is the block table
// of the raw 0x0A split (no parse); class 4 parses in this worker's ParserHost — incrementally from prevRef's live tree when
// that tree is still live (≤ BUDGETS.liveTreesPerWorker per worker), which gives the same tree as a cold parse — and builds
// the symbol table. A parse key names the language and the blobRef, so it is content-addressed; the bytes of the live trees
// are kept here per ParserHost (pruned to that host's live keys) to build the incremental edit (lineTable.inputEdit).
import type { RegionJob } from '../../pool.js';
import { isDisk, type BlobRef, type Language, type TableOrNone } from '../../types.js';
import type { JobCtx } from '../jobs.js';
import { lineArray } from '../../lines.js';
import { inputEdit } from '../lineTable.js';
import { blockTable, buildTable } from '../tables.js';

/** The parse key of a blob in a language: content-addressed (an oid, or a DiskSnapshotId's path and oid). The
 *  label_at job parses under the same key (F4-78), so the two jobs share one live tree per blob. */
export function parseKey(lang: Language, ref: BlobRef): string {
  return isDisk(ref) ? `${lang}:disk:${ref.oid}:${ref.path}` : `${lang}:${ref}`;
}

/** Per ParserHost: the bytes of its recently parsed keys (content-addressed), pruned to that host's live keys. One map per host,
 *  so several hosts in one realm (inline workers of several SIM peers) keep their own incremental-parse state. */
const recentByHost = new WeakMap<JobCtx['parser'], Map<string, Buffer>>();
/** Per ParserHost: the symbol table built from each live key's tree (F4-78), pruned with `recent`: a label_at job on
 *  a blob whose tree is live reads the table instead of parsing again. */
const tablesByHost = new WeakMap<JobCtx['parser'], Map<string, TableOrNone>>();

/** The table job's and the label_at job's shared per-host state (F4-78). */
export function parseStateOf(parser: JobCtx['parser']): { recent: Map<string, Buffer>; tables: Map<string, TableOrNone> } {
  let recent = recentByHost.get(parser);
  if (recent === undefined) {
    recent = new Map();
    recentByHost.set(parser, recent);
  }
  let tables = tablesByHost.get(parser);
  if (tables === undefined) {
    tables = new Map();
    tablesByHost.set(parser, tables);
  }
  return { recent, tables };
}

/** Remembers `key`'s bytes after a parse and prunes both maps to the host's live keys. */
export function rememberParse(parser: JobCtx['parser'], key: string, bytes: Buffer): void {
  const { recent, tables } = parseStateOf(parser);
  recent.set(key, bytes);
  tables.delete(key);   // a new tree under the key: its table is rebuilt from it
  const live = new Set(parser.liveKeys());
  for (const k of recent.keys()) if (!live.has(k)) recent.delete(k);
  for (const k of tables.keys()) if (!live.has(k)) tables.delete(k);
}

export async function handle(job: Extract<RegionJob, { kind: 'table' }>, ctx: JobCtx): Promise<TableOrNone | 'deadline'> {
  if (job.cls === 6) return blockTable(job.bytes, job.regionSpec);
  if (job.lang === null) throw new Error('job table: a class-4 table needs a language');
  const { recent, tables } = parseStateOf(ctx.parser);
  const key = parseKey(job.lang, job.ref);
  let old: { key: string; edit: unknown } | undefined;
  if (job.prevRef !== null) {
    const prevKey = parseKey(job.lang, job.prevRef);
    const prevBytes = recent.get(prevKey);
    if (prevKey !== key && prevBytes !== undefined && ctx.parser.liveKeys().includes(prevKey)) old = { key: prevKey, edit: inputEdit(prevBytes, job.bytes) };
  }
  const tree = ctx.parser.parse(job.lang, job.bytes, key, ctx.deadline, old);
  if (tree === 'deadline') return 'deadline';
  // This worker's grammar did not load (or the bytes are not UTF-8): no table here; the caller degrades like a budget overrun (P2).
  if (tree === 'unavailable') return { kind: 'NO_TABLE', reason: 'budget', lineCount: lineArray(job.bytes).length };
  rememberParse(ctx.parser, key, job.bytes);
  const t = await buildTable(job.lang, tree, job.bytes, job.regionSpec, ctx.deadline);
  if (t !== 'deadline' && ctx.parser.liveKeys().includes(key)) tables.set(key, t);
  return t;
}
