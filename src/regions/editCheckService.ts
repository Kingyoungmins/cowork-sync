// The edit check entry point (04-regions §3.20, §3.1 "editCheck"; REG-36, REG-31's exception, REG-35, INV-REG-EDITCHECK;
// R4-08, R4-40, R4-41, R4-42, R4-73): editCheck(s, inp) runs the four checks of glossary §27.1 over the checked paths —
// the CS's LIVE paths with R[p] ≠ A[p] (the LIVE filter is the caller's; REG-32) — on M' = TIP with M[p] on them, and
// returns a verdict only. Checks 1 and 4 are pathChecks (the caller of this function supplies M from the materialized
// candidate, R4-40; this module asserts R4-41's TIP[p] = A[p] ⇒ M[p] = R[p] contradiction as EDIT_CHECK_INPUT_MISMATCH,
// a log-only code, and degrades to incomplete); checks 2 and 3 are one interfaceCheck(A, R, M', cs) (the split caller
// search runs because M' has an overlay). One deadline of BUDGETS.editCheckMs × 1 from the job start (never T0's 4×):
// an overrun abandons the job — failed: [], incomplete: true, overrun: true — while a NO_TABLE{budget} table or a missing
// blob keeps the entries found so far (P2). Never a pass on incomplete, never REGION_BUDGET (every table, hunks and
// interfaceCheck call runs on s.quiet(), REG-31's exception, F4-43); every hunks() runs in the worker pool (04-regions.md:99,
// F4-60); writes no object, index entry or ref
// (REG-02, REG-35); M's bytes arrive as BlobRefs the caller owns (SnapshotStore handles, F10/REG-35).
import { conflictMarkerRows, hasBom } from '../data/rows.js';
import type { Oid } from '../git/oid.js';
import { interfaceCheck } from './interfaceService.js';
import { decodeStrict, lineArray } from './lines.js';
import { imageOf, normalizeRanges } from './mapper.js';
import { interfaceEntries, pathChecks, sortEntries, type EditCheckEntry, type EditCheckInput, type EditCheckResult, type MergedPath } from './editCheck.js';
import type { RegionService } from './service.js';
import { isDisk, type BlobRef, type FileMode, type Ranges, type TableOrNone, type TreeView } from './types.js';

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const symbolTable = (t: TableOrNone | null): boolean => t !== null && !('kind' in t) && t.grammar !== null;
const isNoTable = (t: TableOrNone | null): t is Extract<TableOrNone, { kind: 'NO_TABLE' }> => t !== null && 'kind' in t;
const budget = (t: TableOrNone | null): boolean => isNoTable(t) && t.reason === 'budget';
const oidOf = (r: BlobRef): Oid => (isDisk(r) ? r.oid : r);
const noLine = (e: EditCheckEntry): EditCheckEntry =>
  e.line === undefined ? e : (e.check === undefined ? { path: e.path, reason: e.reason } : { check: e.check, path: e.path, reason: e.reason });

type Side = { readonly blob: BlobRef; readonly mode: FileMode } | 'ABSENT';

/** Tree-entry equality for the checked-path filter and the R4-41 assertion: both absent, or the same content oid and mode
 *  (the stored-form oid of two sides, never a decision about the working tree). */
const sameSide = (a: Side, b: Side): boolean => {
  if (a === 'ABSENT' || b === 'ABSENT') return a === 'ABSENT' && b === 'ABSENT';
  return oidOf(a.blob) === oidOf(b.blob) && a.mode === b.mode;
};

/** ENG-41 (e): the 1-based row of M[p]'s first conflict-marker line — the caller's M bytes, rows through the line-table
 *  helper (REG-01); the per-row form matches data/rows.ts's markerForm exactly (row 1's BOM, one trailing LF, one CR). */
function firstMarkerRow(bytes: Buffer): number {
  const forms = conflictMarkerRows(bytes);
  if (forms.size === 0) return 1;
  let first = true;
  let i = 1;
  for (const row of lineArray(bytes)) {
    let r = first && hasBom(row) ? row.subarray(3) : row;
    if (r.length > 0 && r[r.length - 1] === 0x0a) r = r.subarray(0, r.length - 1);
    if (r.length > 0 && r[r.length - 1] === 0x0d) r = r.subarray(0, r.length - 1);
    first = false;
    if (forms.has(r.toString('latin1'))) return i;
    i += 1;
  }
  return 1;
}

interface PathData {
  readonly p: string;
  readonly a: Side; readonly r: Side;
  readonly tip: TableOrNone | null; readonly rTable: TableOrNone | null; readonly mTable: TableOrNone | null;
  readonly tipRef: BlobRef | null; readonly mRef: BlobRef | null;
  readonly tipBytes: Buffer | null; readonly mBytes: Buffer | null;
}

/** M's entry as M' sees it: the merged blob (a TIP entry's mode when there is one), 'ABSENT' for a deletion. */
async function mPrimeEntry(tip: TreeView, m: Extract<MergedPath, { kind: 'blob' } | { kind: 'deleted' }>, p: string): Promise<Side> {
  if (m.kind === 'deleted') return 'ABSENT';
  const stored = await tip.entry(p);
  return { blob: m.ref, mode: stored === 'ABSENT' ? '100644' : stored.mode };
}

/**
 * The pure orchestration: per checked path the tables of TIP[p], R[p] and M[p] (NO_TABLE{budget} → incomplete, keeping
 * the entries so far), check 1 and check 4 through pathChecks (the conflict-marker line from M[p]'s bytes), then ONE
 * interfaceCheck for checks 2–3. `computeLine: false` skips every line computation (contract addition 1).
 */
export async function editCheck(service: RegionService, inp: EditCheckInput): Promise<EditCheckResult> {
  const s = service.quiet();   // F4-43: no onBudget call (REGION_BUDGET) from any parse or map of this check
  const deadline = s.deps.budgets.deadline('edit_check', 1);
  const elapsed = (): number => Math.max(0, deadline.budgetMs - deadline.remainingMs());
  const entries: EditCheckEntry[] = [];
  const done = (incomplete: boolean): EditCheckResult =>
    ({ pass: !incomplete && entries.length === 0, failed: sortEntries(entries), incomplete, elapsedMs: elapsed() });
  // F4-47 (X-30): `overrun` marks the one stop the perf count is for, the edit check's own 1× deadline
  const abandoned = (): EditCheckResult => { entries.length = 0; return { ...done(true), overrun: true }; };
  // round 1 (ROBUST I-1): any incomplete stop reached after the 1× deadline expired is that overrun (the caller grep, a sites
  // or map job inside the interface check, the step-3 hunks) — entries dropped, overrun set; an earlier stop keeps its entries
  const incomplete = (): EditCheckResult => (deadline.expired() ? abandoned() : done(true));
  if (deadline.expired()) return abandoned();

  // Step 1: the checked paths (R[p] ≠ A[p]), classified by the candidate and merge outcomes (R4-40, R4-73).
  const ready = new Map<string, Extract<MergedPath, { kind: 'blob' } | { kind: 'deleted' }>>();
  const aSides = new Map<string, Side>();
  const checked: string[] = [];
  for (const p of [...new Set(inp.cs.paths)].sort(byCodeUnit)) {
    const [a, r] = await Promise.all([inp.A.entry(p), inp.R.entry(p)]);
    if (sameSide(a, r)) continue;                     // not published by this CS → not checked (§3.20 Inputs)
    checked.push(p);
    if (inp.cs.candidate.get(p) === 'unavailable') { entries.push({ path: p, reason: 'no_snapshot' }); continue; }
    const m = inp.cs.merged.get(p);
    if (m === undefined || m.kind === 'not_supplied') { entries.push({ path: p, reason: 'no_merge' }); continue; }
    if (m.kind === 'conflicted') { entries.push({ path: p, reason: 'merge_conflict' }); continue; }
    // R4-41: TIP[p] = A[p] ⇒ M[p] is R[p] itself, asserted (the one EDIT_CHECK_INPUT_MISMATCH log line).
    const tipE = await inp.TIP.entry(p);
    if (sameSide(a, tipE)) {
      const rAbsent = r === 'ABSENT';
      const mBlob = m.kind === 'blob' ? oidOf(m.ref) : null;
      if (mBlob !== (rAbsent ? null : oidOf(r.blob)) || (m.kind === 'deleted') !== rAbsent) {
        s.deps.log.write('warn', 'EDIT_CHECK_INPUT_MISMATCH', { path: p });
        entries.length = 0;   // abandoned, but not the 1× deadline stop: no overrun (round 1, SPEC M-1)
        return done(true);
      }
    }
    ready.set(p, m);
    aSides.set(p, a);
  }
  if (deadline.expired()) return abandoned();

  // Step 2: per ready path, the three tables (NO_TABLE{budget} → incomplete with the entries so far) and the bytes
  // the size/decode/marker parts need (a missing blob → incomplete; REG-35's P2).
  const data: PathData[] = [];
  for (const [p, m] of ready) {
    const [r, tipE, mE] = await Promise.all([inp.R.entry(p), inp.TIP.entry(p), mPrimeEntry(inp.TIP, m, p)]);
    const [tip, rTable, mTable] = await Promise.all([
      tipE === 'ABSENT' ? null : s.table(tipE.blob, p, { epochBase: inp.epochBase, mode: tipE.mode }),
      r === 'ABSENT' ? null : s.table(r.blob, p, { epochBase: inp.epochBase, mode: r.mode }),
      mE === 'ABSENT' ? null : s.table(mE.blob, p, { epochBase: inp.epochBase, mode: mE.mode }),
    ]);
    if (budget(tip) || budget(rTable) || budget(mTable)) return incomplete();
    const [tipBytes, mBytes] = await Promise.all([
      tipE === 'ABSENT' ? null : s.bytes(tipE.blob, p),
      mE === 'ABSENT' ? null : s.bytes(mE.blob, p),
    ]);
    if (tipBytes === 'MISSING' || mBytes === 'MISSING') return incomplete();
    data.push({ p, a: aSides.get(p) as Side, r, tip, rTable, mTable, tipRef: tipE === 'ABSENT' ? null : tipE.blob, mRef: mE === 'ABSENT' ? null : mE.blob, tipBytes, mBytes });
  }
  if (deadline.expired()) return abandoned();

  // Step 3: checks 1 and 4 per path; the line data only for a failing result (D1: line never changes the verdict).
  const computeLine = inp.computeLine ?? true;
  const lines = new Map<string, number>();            // the check-1 line this run computed per path (marker rows too)
  for (const d of data) {
    // F4-41: an absent TIP[p] decodes nothing (form (c) needs TIP[p] present and UTF-8; pathChecks adds the grammar rule)
    const decodes = { tip: d.tipBytes !== null && decodeStrict(d.tipBytes) !== null, m: decodeStrict(d.mBytes ?? Buffer.alloc(0)) !== null };
    let tipImage: Ranges | 'WHOLE_FILE' = 'WHOLE_FILE';
    if (computeLine && d.tipRef !== null && d.mRef !== null && d.tip !== null && !('kind' in d.tip) && d.tip.errorSpans.length > 0) {
      // F4-60: hunks(TIP[p], M[p]) in the worker pool under the map deadline; an overrun or a missing blob is WHOLE_FILE
      const h = await s.hunks(d.tipRef, d.mRef, { path: d.p });
      if (h !== 'WHOLE_FILE') {
        const img = imageOf(h, d.tip.errorSpans);
        tipImage = img === 'TOMBSTONE' ? [] : img;    // every TIP span deleted in M: no span can be excluded
      }
    }
    for (const e of pathChecks(d.p, { tip: d.tip, r: d.rTable, m: d.mTable },
      { tip: d.tipBytes?.length ?? 0, m: d.mBytes?.length ?? null }, decodes, tipImage, inp.mode, inp.skipChecks)) {
      if (!computeLine) { entries.push(noLine(e)); continue; }
      if (e.reason === 'conflict_markers') {
        if (d.mBytes !== null) lines.set(d.p, firstMarkerRow(d.mBytes));
      } else if (e.line !== undefined) {
        lines.set(d.p, e.line);
      }
      entries.push(e);
    }
  }

  // Step 4: checks 2 and 3 from ONE interfaceCheck over M' (the split caller search: M' has an overlay).
  const rows = new Map<string, Ranges>();
  for (const d of data) {
    const h = await s.hunks(d.a === 'ABSENT' ? 'ABSENT' : d.a.blob, d.r === 'ABSENT' ? 'ABSENT' : d.r.blob, { path: d.p });
    if (h === 'WHOLE_FILE') {
      // REG-07/REG-35 (round 1, ROBUST I-2): rows unknown = the CS wrote every row of R[p] — more calls checked, never fewer
      // (dropping the path would read as "wrote nothing": a missed orphan call, REG-31's "no conflict")
      if (d.r === 'ABSENT') continue;
      const rl = await s.lines(d.r.blob, d.p);
      if (rl === 'MISSING') return incomplete();
      rows.set(d.p, [[1, Math.max(1, rl.length)]]);
      continue;
    }
    rows.set(d.p, normalizeRanges(h.filter((x) => x.bLo <= x.bHi).map((x) => [x.bLo, x.bHi] as const)));
  }
  const overlay = new Map<string, BlobRef | 'ABSENT'>([...inp.TIP.overlay]);
  for (const [p, m] of ready) overlay.set(p, m.kind === 'blob' ? m.ref : 'ABSENT');
  const res = await interfaceCheck(s, { base: inp.A, ours: inp.R, out: s.view(inp.TIP.tree, overlay), csPaths: checked, csRows: rows, epochBase: inp.epochBase }, deadline);
  entries.push(...interfaceEntries(res, inp.skipChecks));
  if (res.incomplete || deadline.expired()) return incomplete();

  // D1: the lines ride the failing entries only (check 1's marker row included); no other entry carries one.
  const failed = sortEntries(entries).map((e) => {
    if (e.check !== 1) return e;
    const line = lines.get(e.path);
    return line === undefined ? e : { check: e.check, path: e.path, reason: e.reason, line };
  });
  return { pass: failed.length === 0, failed, incomplete: false, elapsedMs: elapsed() };
}
