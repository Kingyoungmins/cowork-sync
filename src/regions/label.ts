// The leaf-unit label of one row (R4-19, REG-34 step 3, R2-B07) — the read the `label_at` job and a TableCache
// hit both make. Lives in src/regions (the worker module owns the table shapes); src/claims/labels.ts
// re-exports it as the contract's home (§Interfaces "Claims").
import type { Label, TableOrNone } from './types.js';

const contains = (rs: ReadonlyArray<readonly [number, number]>, line: number): boolean => {
  for (const [lo, hi] of rs) if (line >= lo && line <= hi) return true;
  return false;
};

/** The label of the leaf unit of `t` whose ranges contain `line` (1-based stored-form row, REG-01; a blank row inside
 *  a unit's extent, e.g. between a class's members, is the unit's — the residue leaf carries the class's label,
 *  R4-18), or null for NO_TABLE, a block table (grammar null), an <imports> row, a row outside every unit (top-level
 *  blank rows included), or a row covered by an ERROR/MISSING span (REG-34 step 4). Pure; used by the label_at
 *  handler and on a TableCache hit. */
export function leafLabelAt(t: TableOrNone, line: number): Label | null {
  if (!('units' in t)) return null;                       // NO_TABLE
  if (t.grammar === null) return null;                    // a class-6 block table
  if (t.imports !== null && contains([t.imports], line)) return null;   // the <imports> rows are never claimed
  if (contains(t.errorSpans, line)) return null;          // an ERROR/MISSING span on the row
  for (const u of t.units) {
    if (!u.leaf) continue;                                // a class/type's non-leaf extent is not the answer
    if (contains(u.ranges, line)) return u.label;
  }
  return null;
}
