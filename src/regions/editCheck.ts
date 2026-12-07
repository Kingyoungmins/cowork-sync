// The edit check types and pure parts (04-regions §3.20; REG-36, INV-REG-EDITCHECK; glossary §27.1; R4-08, R4-41,
// R4-42) — Task 5 created it with the EditCheckReason and EditCheckEntry declarations (types only; src/holds/ports.ts
// imports them as types), Task 10 adds the rest. src/regions imports only ports, git, sec, data and its own (REG-02).
import type { Oid } from '../git/oid.js';
import type { InterfaceResult } from './interface.js';
import { languageOf } from './runtime.js';
import type { BlobRef, Ranges, RegionTable, TableOrNone, TreeView } from './types.js';

export type EditCheckReason =
  | 'new_error_node' | 'undecodable' | 'conflict_markers'       // check 1
  | 'incompatible_caller' | 'orphan_call'                      // check 2
  | 'unresolved_import' | 'removed_name_called'                // check 3
  | 'label_count' | 'shrink' | 'emptied' | 'deleted'           // check 4
  | 'no_snapshot' | 'merge_conflict' | 'no_merge';             // no check (F12)
/** `check` absent exactly for no_snapshot | merge_conflict | no_merge; `line` only for checks 1–3, a 1-based row of M' (F14); display data only (D1). */
export interface EditCheckEntry { readonly check?: 1 | 2 | 3 | 4; readonly path: string; readonly reason: EditCheckReason; readonly line?: number; }

/** R4-73: 'conflicted' (→ merge_conflict) = merge-file rc > 0, or a path both sides changed that merge-file cannot take (modify/delete, delete/modify, add/add with different
 *  content, binary, filtered, modes both changed differently); 'not_supplied' (→ no_merge) = a merge that could not be computed (an A or TIP blob unreadable, merge-file rc ≥ 128). */
export type MergedPath = { readonly kind: 'blob'; readonly ref: BlobRef } | { readonly kind: 'deleted' } | { readonly kind: 'conflicted' } | { readonly kind: 'not_supplied' };

export interface EditCheckCs {
  readonly csId: string; readonly paths: readonly string[];                          // the CS's LIVE paths
  readonly merged: ReadonlyMap<string, MergedPath>;                                    // M per checked path
  readonly candidate: ReadonlyMap<string, BlobRef | 'ABSENT' | 'unavailable'>;         // R per path; unavailable → no_snapshot
}

export interface EditCheckInput {
  readonly A: TreeView; readonly R: TreeView; readonly TIP: TreeView; readonly cs: EditCheckCs; readonly mode: 'checkpoint' | 'predict'; readonly epochBase: Oid;
  readonly skipChecks: ReadonlySet<1 | 2 | 3 | 4>;   // = M46_n (test builds)
  readonly computeLine?: boolean;                    // default true; false skips every line computation — only the test "line never changes the verdict" sets it (REG-36)
}

/** 04 §3.1: pass = every check passed and incomplete = false; failed sorted per R4-08; elapsedMs from the job start.
 *  overrun (F4-47, X-30): present, true, exactly when the job was abandoned at its own 1× edit_check deadline — the one
 *  incomplete the EDIT_CHECK_OVERRUN perf count is for (a parse overrun, a missing blob or the caller grep's own stop is not). */
export interface EditCheckResult { readonly pass: boolean; readonly failed: readonly EditCheckEntry[]; readonly incomplete: boolean; readonly elapsedMs: number; readonly overrun?: true; }

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** R4-08/R4-42: the failed entries' one order — the key `(check ?? 9, path, line ?? 0, reason)`, strings by code unit. */
export function sortEntries(es: readonly EditCheckEntry[]): EditCheckEntry[] {
  return [...es].sort((x, y) =>
    (x.check ?? 9) - (y.check ?? 9) || byCodeUnit(x.path, y.path) || (x.line ?? 0) - (y.line ?? 0)
    || (x.reason < y.reason ? -1 : x.reason > y.reason ? 1 : 0));
}

/** A symbol table (class 4): a grammar table, never NO_TABLE or a class-6 block table. */
const symbolTable = (t: TableOrNone | null): RegionTable | null => (t !== null && !('kind' in t) && t.grammar !== null ? t : null);
const isNoTable = (t: TableOrNone | null): t is Extract<TableOrNone, { kind: 'NO_TABLE' }> => t !== null && 'kind' in t;

/**
 * Checks 1 and 4 of one checked path (pure; the caller supplies the tables of TIP[p], R[p] and M[p], null = the path is
 * absent from that side; sizes in stored-form bytes, m null = M[p] absent; the strict-decode flags of TIP[p] and M[p]
 * (form (c) applies only to a grammar path, languageOf(p) !== null, whose TIP[p] is present and decodes — 04-regions.md:541;
 * REG-36: a path without a symbol table passes checks 1–3 trivially);
 * tipErrorImage = the REG-07 image of TIP[p]'s error spans in M[p]'s rows, 'WHOLE_FILE' when the mapping degenerated so
 * no span can be excluded): check 1's line = the first ERROR/MISSING span of M[p] not intersecting tipErrorImage, else
 * M[p]'s first span; a conflict-marker M[p] is reported by reason only — its first marker row is filled by the caller,
 * which holds M[p]'s bytes (REG-01: the line-table helper); undecodable → no line; check 4's label part on M[p]'s table
 * (a side without a symbol table counts 0, P2; at most one label_count entry per path), its size part (TIP[p] non-empty ⇒
 * M[p] present, non-empty and ≥ 50 % of
 * TIP's stored bytes) only in mode 'checkpoint'. `skip` drops a whole check.
 */
export function pathChecks(
  p: string,
  t: { tip: TableOrNone | null; r: TableOrNone | null; m: TableOrNone | null },
  sizes: { tip: number; m: number | null },
  decodes: { tip: boolean; m: boolean },
  tipErrorImage: Ranges | 'WHOLE_FILE',
  mode: 'checkpoint' | 'predict',
  skip: ReadonlySet<1 | 2 | 3 | 4>,
): EditCheckEntry[] {
  const out: EditCheckEntry[] = [];
  if (!skip.has(1)) {
    if (isNoTable(t.m) && t.m.reason === 'conflict_markers') {
      out.push({ check: 1, path: p, reason: 'conflict_markers' });   // line filled by the caller from M[p]'s bytes
    } else if (t.tip !== null && languageOf(p) !== null && decodes.tip && !decodes.m) {
      out.push({ check: 1, path: p, reason: 'undecodable' });        // form (c): TIP[p] decodes, M[p] does not (no line)
    } else {
      const mt = symbolTable(t.m);
      const tt = symbolTable(t.tip);
      if (mt !== null && mt.errorCount > (tt === null ? 0 : tt.errorCount)) {
        let line: number | undefined;
        for (const [lo, hi] of mt.errorSpans) {                      // the first span outside TIP's image, else the first span
          if (tipErrorImage === 'WHOLE_FILE' || !tipErrorImage.some(([ilo, ihi]) => lo <= ihi && ilo <= hi)) { line = lo; break; }
        }
        if (line === undefined) line = mt.errorSpans[0]?.[0];        // every span meets the image: M's first span is the line
        out.push({ check: 1, path: p, reason: 'new_error_node', ...(line === undefined ? {} : { line }) });
      }
    }
  }
  if (!skip.has(4)) {
    const mt = symbolTable(t.m);
    if (mt !== null) {
      const tt = symbolTable(t.tip);
      const rt = symbolTable(t.r);
      const over = Object.keys(mt.labelCounts).some((key) =>
        (mt.labelCounts[key] ?? 0) > Math.max(tt === null ? 0 : (tt.labelCounts[key] ?? 0), rt === null ? 0 : (rt.labelCounts[key] ?? 0)));
      if (over) out.push({ check: 4, path: p, reason: 'label_count' });   // F4-50: one entry per path, however many keys
    }
    if (mode === 'checkpoint' && sizes.tip > 0) {
      if (sizes.m === null) out.push({ check: 4, path: p, reason: 'deleted' });
      else if (sizes.m === 0) out.push({ check: 4, path: p, reason: 'emptied' });
      else if (sizes.m * 2 < sizes.tip) out.push({ check: 4, path: p, reason: 'shrink' });
    }
  }
  return out;
}

/** Checks 2 and 3 from one interfaceCheck(A, R, M', cs) result: non-removal incompatible callers and orphan calls → 2;
 *  unresolved imports (removal or not) and removal callers → 3 (R4-70, spec edit 13); notes never fail; `skip` drops a check. */
export function interfaceEntries(r: InterfaceResult, skip: ReadonlySet<1 | 2 | 3 | 4>): EditCheckEntry[] {
  const out: EditCheckEntry[] = [];
  for (const f of r.incompatibleCallers) {
    if (f.removal) { if (!skip.has(3)) out.push({ check: 3, path: f.path, reason: 'removed_name_called', ...(f.line === undefined ? {} : { line: f.line }) }); }
    else if (!skip.has(2)) out.push({ check: 2, path: f.path, reason: 'incompatible_caller', ...(f.line === undefined ? {} : { line: f.line }) });
  }
  if (!skip.has(2)) for (const f of r.orphanCalls) out.push({ check: 2, path: f.path, reason: 'orphan_call', ...(f.line === undefined ? {} : { line: f.line }) });
  if (!skip.has(3)) for (const f of r.unresolvedImports) out.push({ check: 3, path: f.path, reason: 'unresolved_import', ...(f.line === undefined ? {} : { line: f.line }) });
  return out;
}
