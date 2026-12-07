// The T0RegionsPort binding (Plan 4 Task 9; HLD-50 items 1–2; REG-24, REG-26, REG-27, REG-31; R4-38, R4-72,
// R4-79): regionT0(host).check runs, with ctx {a, p, csIds}, the region tripwire (item 1) and interfaceCheck
// (item 2) over TIP[p] → OUT[p] on the checked paths (the call's paths with a symbol table in TIP[p] or OUT[p]),
// one interfaceCheck per call with deadline('t0', 4) over the full trees of A, P and OUT (a caller in any file of OUT
// is seen, F4-40) and csRows from hunks(A[p], P[p]); without ctx the port is
// {incomplete: true} and nothing runs (never a pass). The verdict carries the F14 §4 findings (regionT0's
// header in §Interfaces): paths = the sorted checked paths the findings are attributed to (a finding's own path
// when it is in paths, else the CS path of the breaking unit it follows from); item = 1 when any item-1 finding
// exists, else 2; findings sorted by (check, path, line ?? 0, reason); a finding's symbol is the {qualname,
// simple} of this daemon's own label for it; the line follows the edit check's rules on OUT (the first error
// span of OUT[p] not intersecting the REG-07 image of TIP[p]'s error spans, else its first span; the call or import
// row; none for undecodable and label_count). REGION_BUDGET {path, budget: 't0'} per checked path when T0's own 4×
// deadline expired and {budget: 'grep'} when interfaceCheck's caller grep stopped at its own 4× deadline (R4-72) are
// raised here through host.raise (raiseRegionCode dedupes per path per 30 min) — REG-31; any other incomplete
// (a parse overrun, a missing object, a NO_TABLE{budget} side of item 1) raises no t0 code; the edit check raises
// neither. Every hunks() runs in the worker pool through RegionService.hunks (04-regions.md:99, F4-60). T0 findings travel on the verdict only (R4-79): no record, no store, no trace. src/claims imports
// src/regions (the X-110 order); hunks come only from RegionService.hunks and images from src/regions/mapper
// (L-ONE-MAPPER), and no
// writing git call is made (L-REGION-WRITE).
import type { GitRepo } from '../git/repo.js';
import type { Oid } from '../git/oid.js';
import type { T0Ctx, T0Finding, T0RegionsPort, T0Verdict } from '../holds/ports.js';
import type { ClaimHostView, RegionHost } from './host.js';
import { normalizeRanges, imageOf } from '../regions/mapper.js';
import type { Hunk, Ranges, RegionTable, TableOrNone } from '../regions/types.js';
import { interfaceCheck, type InterfaceInput } from '../regions/interfaceService.js';
import { regionTripwire } from '../regions/tripwire.js';
import { languageOf } from '../regions/runtime.js';
import { labelKey } from '../regions/types.js';

/** F14 §4: item-1 error count or UTF-8 → 1, item-1 label count → 4, non-removal caller or orphan → 2, unresolved import or removal caller → 3. */
export function t0CheckNumber(kind: 'error_count' | 'undecodable' | 'label_count' | 'caller' | 'orphan' | 'import' | 'removal_caller'): 1 | 2 | 3 | 4 {
  switch (kind) {
    case 'error_count':
    case 'undecodable':
      return 1;
    case 'label_count':
      return 4;
    case 'caller':
    case 'orphan':
      return 2;
    case 'import':
    case 'removal_caller':
      return 3;
  }
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const tableOf = (t: TableOrNone | null): RegionTable | null => (t !== null && !('kind' in t) && t.grammar !== null ? t : null);

interface RawFinding {
  readonly check: 1 | 2 | 3 | 4;
  readonly path: string;       // the finding's own path
  readonly claimPath?: string; // the CS path of the breaking unit it follows from (attribution)
  readonly line?: number;
  readonly reason: T0Finding['reason'];
  readonly symbol?: { qualname: string; simple: string };
}

/**
 * The first row of OUT[p] where the item-1 finding starts: the first error span of OUT[p] not intersecting the
 * REG-07 image of TIP[p]'s error spans in OUT[p], else OUT[p]'s first span (04-regions.md:550, the edit check's own
 * rule; the T0Verdict header; undecodable has no table → no line). `tipHunks` = hunks(TIP[p], OUT[p]) from the
 * worker pool; 'WHOLE_FILE' (an overrun or a missing blob) excludes no span, so the line is OUT[p]'s first span.
 */
function errorLine(tipTable: RegionTable | null, outTable: RegionTable, tipHunks: readonly Hunk[] | 'WHOLE_FILE'): number | undefined {
  let image: Ranges = [];
  if (tipTable !== null && tipTable.errorSpans.length > 0) {
    if (tipHunks === 'WHOLE_FILE') return outTable.errorSpans[0]?.[0];
    const img = imageOf(tipHunks, tipTable.errorSpans);
    image = img === 'TOMBSTONE' ? [] : img;   // every TIP span deleted in OUT: no span can be excluded
  }
  for (const [lo, hi] of outTable.errorSpans) {
    if (!image.some(([ilo, ihi]) => lo <= ihi && ilo <= hi)) return lo;
  }
  return outTable.errorSpans[0]?.[0];
}

/** Strict UTF-8 decode (REG-24 form (c)'s flag): a BOM is allowed, any invalid sequence is not. */
function decodes(b: Buffer): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b);
    return true;
  } catch {
    return false;
  }
}

const noTableBudget = (t: TableOrNone | null): boolean => t !== null && 'kind' in t && t.reason === 'budget';

/** The label key of a form-(b) violation lives in the violation; a finding's symbol is the label itself (count 1 in a count-2 key). */
function labelSymbol(t: RegionTable | null, key: string): { qualname: string; simple: string } | undefined {
  if (t === null) return undefined;
  const unit = t.units.find((u) => !u.residue && labelKey(u.label) === key);
  return unit === undefined ? undefined : { qualname: unit.label.qualname, simple: unit.label.simple };
}

export function regionT0(host: RegionHost): T0RegionsPort {
  return Object.freeze({
    async check(repo: GitRepo, tip: Oid, out: Oid, paths: readonly string[], ctx?: T0Ctx): Promise<T0Verdict> {
      if (ctx === undefined) return { incomplete: true };
      const h = host.get();
      const pathsSorted = [...new Set(paths)].sort(byCodeUnit);
      const TIP = await repo.readTreeMap(tip);
      const OUT = await repo.readTreeMap(out);
      const checked = pathsSorted.filter((p) => languageOf(p) !== null && (TIP.get(p) !== undefined || OUT.get(p) !== undefined));
      if (checked.length === 0) return { pass: true };
      // F4-40 (plan Task 9 "orders.py not being a checked path", HLD-50 item 2, X7): base, ours and out are the FULL trees of
      // A, P and OUT, no overlay — the caller search greps OUT's stored tree, so a caller in any file of OUT is seen, not only
      // one on the call's paths; `checked` stays item 1's set and the csPaths/csRows of the interface check.
      const inp: InterfaceInput = {
        base: h.regions.view(ctx.a), ours: h.regions.view(ctx.p), out: h.regions.view(out),
        // csPaths are the CS's PATHS — the caller passes the group's paths as `paths` (publish.ts hands the same
        // list to both); ctx.csIds carries the group's CS ids for the record, never paths (X7's engine form).
        csPaths: pathsSorted, csRows: new Map(), epochBase: h.epochBase(),
      };
      // A and P: the item-2 compare is interfaceCheck(A, P, OUT, cs) (R4-38); P is item 1's `ours` side too.
      const A = await repo.readTreeMap(ctx.a);
      const P = await repo.readTreeMap(ctx.p);
      const deadline = h.regions.deps.budgets.deadline('t0', 4);
      const rows = new Map<string, Ranges>();
      for (const p of checked) {
        const r = await h.regions.hunks(A.get(p)?.oid ?? 'ABSENT', P.get(p)?.oid ?? 'ABSENT', { path: p });
        if (r === 'WHOLE_FILE') {
          // REG-07/REG-35 (round 1, ROBUST I-2): rows unknown = P wrote every row of P[p] — more calls checked, never fewer;
          // the overrun stays visible as REGION_BUDGET {p, map} (hunks' onBudget)
          const pe = P.get(p);
          if (pe === undefined) continue;
          const pl = await h.regions.lines(pe.oid, p);
          if (pl === 'MISSING') return { incomplete: true };
          rows.set(p, [[1, Math.max(1, pl.length)]]);
          continue;
        }
        rows.set(p, normalizeRanges(r.filter((x) => x.bLo <= x.bHi).map((x) => [x.bLo, x.bHi] as const)));
      }
      const result = await interfaceCheck(h.regions, { ...inp, csRows: rows }, deadline);
      if (result.incomplete) {
        // F4-51 (REG-31): REGION_BUDGET {budget: 't0'} only when T0's own 4× deadline expired, {budget: 'grep'} when the caller
        // grep stopped at its own 4× (R4-72); any other stop (a parse overrun — already the service's REGION_BUDGET {path,
        // budget: 'parse'} —, a missing object, a failed git read) is incomplete without a t0 raise.
        const budget = result.incompleteBudget === 'grep' ? 'grep' : deadline.expired() ? 't0' : null;
        if (budget !== null) for (const p of checked) h.raise('REGION_BUDGET', { path: p, budget });
        return { incomplete: true };
      }
      const raw: RawFinding[] = [];
      // Item 1 over every checked path: regionTripwire(TIP[p], P[p], OUT[p]) with the tables of TIP, P and OUT.
      for (const p of checked) {
        const tipRef = TIP.get(p);
        const pRef = P.get(p);
        const outRef = OUT.get(p);
        if (outRef === undefined) continue;   // OUT deletes p: no outgoing blob to check (the shrink guard is item 3's)
        const [tipTable, pTable, outTable] = await Promise.all([
          tipRef === undefined ? Promise.resolve(null) : h.regions.table(tipRef.oid, p, { epochBase: h.epochBase() }),
          pRef === undefined ? Promise.resolve(null) : h.regions.table(pRef.oid, p, { epochBase: h.epochBase() }),
          h.regions.table(outRef.oid, p, { epochBase: h.epochBase() }),
        ]);
        // P2 (tripwire.ts: "a NO_TABLE{budget} out is the caller's incomplete"): an overrun, crash or missing object on any
        // side cannot vouch for the relative forms, so T0 is incomplete, never a pass.
        if (noTableBudget(tipTable) || noTableBudget(pTable) || noTableBudget(outTable)) return { incomplete: true };
        const [tipBytes, outBytes] = await Promise.all([
          tipRef === undefined ? Promise.resolve(null) : h.regions.bytes(tipRef.oid, p),
          h.regions.bytes(outRef.oid, p),
        ]);
        if (tipBytes === 'MISSING' || outBytes === 'MISSING') return { incomplete: true };
        // F4-42 (REG-24 form (c)): the tripwire runs whatever OUT's table is — forms (a)/(b) apply only when OUT has a symbol
        // table, form (c) (TIP[p] decodes as UTF-8, OUT[p] does not) whenever TIP[p] exists.
        const ot = tableOf(outTable);
        let tipHunks: readonly Hunk[] | 'WHOLE_FILE' | null = null;
        for (const v of regionTripwire(tipTable, pTable, outTable, { theirs: tipBytes !== null && decodes(tipBytes), out: decodes(outBytes) })) {
          if (v.form === 'a' && ot !== null) {
            // F4-44, F4-60: the REG-07 image of TIP[p]'s error spans in OUT[p] from hunks(TIP[p], OUT[p]) in the worker pool
            const tt = tableOf(tipTable);
            // (round 1, ROBUST M-4: only when TIP has an error span — errorLine reads no image otherwise)
            if (tt !== null && tt.errorSpans.length > 0 && tipRef !== undefined) tipHunks ??= await h.regions.hunks(tipRef.oid, outRef.oid, { path: p });
            raw.push({ check: 1, path: p, line: errorLine(tt, ot, tipHunks ?? []), reason: 'new_error_node' });
          } else if (v.form === 'b' && ot !== null) {
            raw.push({ check: 4, path: p, reason: 'label_count', symbol: labelSymbol(ot, v.key) ?? { qualname: v.key, simple: v.key } });
          } else if (v.form === 'c') {
            raw.push({ check: 1, path: p, reason: 'undecodable' });
          }
        }
      }
      // Item 2 from interfaceCheck's breaking changes, callers, orphan calls and unresolved imports.
      const claimPathOf = new Map<string, string>();
      for (const b of result.breaking) if (!claimPathOf.has(b.name)) claimPathOf.set(b.name, b.path);
      for (const f of result.incompatibleCallers) {
        raw.push({
          check: t0CheckNumber(f.removal ? 'removal_caller' : 'caller'), path: f.path, claimPath: claimPathOf.get(f.name), line: f.line,
          reason: f.removal ? 'removed_name_called' : 'incompatible_caller', symbol: { qualname: f.name, simple: f.name },
        });
      }
      for (const f of result.orphanCalls) {
        raw.push({ check: t0CheckNumber('orphan'), path: f.path, line: f.line, reason: 'orphan_call', symbol: { qualname: f.name, simple: f.name } });
      }
      for (const f of result.unresolvedImports) {
        raw.push({
          // an import of a name this CS removed follows from that breaking unit (its CS path is the attribution)
          check: t0CheckNumber(f.removal ? 'removal_caller' : 'import'), path: f.path, claimPath: f.removal ? claimPathOf.get(f.name) : undefined, line: f.line,
          reason: f.removal ? 'removed_name_called' : 'unresolved_import', symbol: { qualname: f.name, simple: f.name },
        });
      }
      if (raw.length === 0) return { pass: true };
      raw.sort((x, y) =>
        x.check - y.check || byCodeUnit(x.path, y.path) || (x.line ?? 0) - (y.line ?? 0)
        || (x.reason < y.reason ? -1 : x.reason > y.reason ? 1 : 0));
      const findings: T0Finding[] = raw.map((f) => ({
        check: f.check,
        path: f.path,   // the finding's own path (orders.py stays orders.py; the attribution travels in paths)
        ...(f.line === undefined ? {} : { line: f.line }),
        reason: f.reason,
        ...(f.symbol === undefined ? {} : { symbol: f.symbol }),
      }));
      // paths: the sorted checked paths the findings are attributed to — a finding's own path when it is one,
      // else the CS path of the breaking unit it follows from (X7's `orders.py` finding attributes to `lib.py`).
      const attributed = new Set<string>();
      // (with F4-40's full-tree search a finding's own path is often outside the call's paths: orders.py:1's import of a name
      // the CS removed from pricing.py attributes to pricing.py, as orders.py:5's call does)
      for (const f of raw) attributed.add(pathsSorted.includes(f.path) || f.claimPath === undefined ? f.path : f.claimPath);
      return {
        pass: false,
        paths: [...attributed].sort(byCodeUnit),
        item: findings.some((f) => f.check === 1) ? 1 : 2,
        findings,
      };
    },
  });
}

