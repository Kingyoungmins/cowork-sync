// The symbol binding (Plan 4 Task 9; HLD-48 bullets 1–2, HLD-49 bullet 2, 05 §8 Q2; R4-50): the default symbol
// delta of 04 §3.1's note — the units a change adds and the units whose signature slice changed — and the two
// port methods:
//   referencesHeldOnly(repo, held, csR, A): the held record's delta over (H0, H1) — the units H1 adds plus the
//   units whose signature H1 changes — intersected with the CS's referenced names (csR's rows vs A), answering
//   "does the CS reference a name only the held record adds or reshapes" (HLD-49 bullet 2; 05 §8 Q2's I2 variant).
//   shadowDependency(repo, shadow, csA, csR): HLD-48's two bullets over the K1 SHADOW — bullet 1: the SHADOW's H1
//   references a name the CS adds or whose signature it changes; bullet 2: the SHADOW's denied unit (a leaf unit
//   of H1 the hunks(H0, H1) rows fall in) calls a name the CS's change breaks.
// Reads only: tables and hunks through RegionService (the hunks in its worker pool, F4-60; L-ONE-MAPPER); no object, tree,
// commit, ref or index write (L-REGION-WRITE); no engine import (R4-02).
import type { TreeMap, GitRepo } from '../git/repo.js';
import type { Oid, OidOrAbsent } from '../git/oid.js';
import { ABSENT, isOid } from '../git/oid.js';
import type { BlobMap, HoldRecord } from '../holds/record.js';
import type { SymbolPort } from '../holds/ports.js';
import type { ClaimHostView } from './host.js';
import { languageOf } from '../regions/runtime.js';
import type { RegionService } from '../regions/service.js';
import { labelKey, type RegionTable, type Unit } from '../regions/types.js';
import { rows } from '../data/rows.js';

type Table = RegionTable & { grammar: NonNullable<RegionTable['grammar']> };

/** The oid side entries of a BlobMap. */
function sideEntries(b: BlobMap): Array<{ path: string; oid: Oid }> {
  return Object.entries(b).flatMap(([p, v]) => (isOid(v) ? [{ path: p, oid: v as Oid }] : []));
}

/**
 * Fix rounds 1-2 (ROBUST finding 2, re-review N-2; R-F4-8 "block more, never less"): set when a table the answer needs is not known
 * — it could not be built in budget (RegionService.table's NO_TABLE{budget}: a parse overrun, a worker crash, a missing object;
 * never cached), or the path's language has a grammar this process cannot use (availability() not 'ok': a worker slot that failed
 * for good, a grammar that did not load), which classes it as NO_TABLE{grammarless_small} (cached) or a grammarless block table. The
 * caller then cannot tell "no reference" from "not known" and answers in the blocking direction.
 */
interface Unknown { unknown: boolean; }

/** The symbol table of a side entry; null when the path is absent or has no grammar table (an unknown table also sets `u.unknown`). */
async function tableOf(s: RegionService, epochBase: Oid, p: string, oid: OidOrAbsent, u?: Unknown): Promise<Table | null> {
  if (!isOid(oid)) return null;
  const lang = languageOf(p);
  if (u !== undefined && lang !== null && s.availability().get(lang) !== 'ok') u.unknown = true;
  const t = await s.table(oid, p, { epochBase });
  if (u !== undefined && t !== null && 'kind' in t && t.reason === 'budget') u.unknown = true;
  return t !== null && !('kind' in t) && t.grammar !== null ? (t as Table) : null;
}

interface Delta {
  readonly added: ReadonlySet<string>;            // simple names of leaf units the change adds
  readonly signatureChanged: ReadonlySet<string>; // simple names of leaf units whose signature slice changed
  readonly breaking: ReadonlySet<string>;         // simple names of leaf units the change removes or breaks
}

const EMPTY_DELTA: Delta = { added: new Set(), signatureChanged: new Set(), breaking: new Set() };

/** The leaf-units delta of one path between two blobs (H0 → H1, A → csR, csA → csR), pairwise by label key. */
async function pathDelta(s: RegionService, epochBase: Oid, p: string, from: OidOrAbsent, to: OidOrAbsent, u?: Unknown): Promise<Delta> {
  const t1 = await tableOf(s, epochBase, p, to, u);
  if (t1 === null) return EMPTY_DELTA;
  const added = new Set<string>();
  const signatureChanged = new Set<string>();
  const breaking = new Set<string>();
  const leaves = (t: Table): Unit[] => t.units.filter((u) => u.leaf && !u.residue);
  if (!isOid(from)) {
    for (const u of leaves(t1)) added.add(u.label.simple);
    return { added, signatureChanged, breaking };
  }
  const t0 = await tableOf(s, epochBase, p, from, u);
  if (t0 === null) {
    for (const u of leaves(t1)) added.add(u.label.simple);
    return { added, signatureChanged, breaking };
  }
  const group = (t: Table): Map<string, Unit[]> => {
    const m = new Map<string, Unit[]>();
    for (const u of leaves(t)) {
      const k = labelKey(u.label);
      const list = m.get(k);
      if (list === undefined) m.set(k, [u]);
      else list.push(u);
    }
    return m;
  };
  const g0 = group(t0);
  const g1 = group(t1);
  for (const [k, us1] of g1) {
    const us0 = g0.get(k);
    if (us0 === undefined) {
      added.add(us1[0]!.label.simple);
      continue;
    }
    for (let i = 0; i < us1.length; i++) {
      const u1 = us1[i]!;
      const u0 = us0[i];
      if (u0 === undefined) added.add(u1.label.simple);
      else if (JSON.stringify(u0.sigSlice) !== JSON.stringify(u1.sigSlice)) signatureChanged.add(u1.label.simple);
    }
  }
  for (const [k, us0] of g0) {
    const us1 = g1.get(k);
    if (us1 === undefined || us1.length < us0.length) breaking.add(us0[0]!.label.simple);
    else {
      for (let i = 0; i < us0.length; i++) {
        if (us1[i] !== undefined && JSON.stringify(us0[i]!.sigSlice) !== JSON.stringify(us1[i]!.sigSlice)) {
          // A signature change can be breaking (a removed positional parameter) or compatible; v1 treats a
          // changed slice as breaking for the SHADOW test (a name whose signature the CS changes).
          breaking.add(us1[i]!.label.simple);
        }
      }
    }
  }
  return { added, signatureChanged, breaking };
}

/** The union delta over every path of a BlobMap pair. */
async function deltaOf(s: RegionService, epochBase: Oid, from: BlobMap, to: BlobMap, u?: Unknown): Promise<Delta> {
  const paths = [...new Set([...Object.keys(from), ...Object.keys(to)])].sort();
  const added = new Set<string>();
  const signatureChanged = new Set<string>();
  const breaking = new Set<string>();
  for (const p of paths) {
    const d = await pathDelta(s, epochBase, p, from[p] ?? ABSENT, to[p] ?? ABSENT, u);
    for (const n of d.added) added.add(n);
    for (const n of d.signatureChanged) signatureChanged.add(n);
    for (const n of d.breaking) breaking.add(n);
  }
  return { added, signatureChanged, breaking };
}

/**
 * The added-row ranges of hunks(from[p], to[p]); all rows when the path is new. F4-60 (04-regions.md:99, R-F4-8): the full-D hunks
 * run in the worker pool (RegionService.hunks), never on the engine main thread; its WHOLE_FILE answer (a missing object or an
 * overrun of the map deadline) counts every row of `to` as added (P2: more dependency joins, never fewer).
 */
async function addedRows(s: RegionService, p: string, from: OidOrAbsent, to: Oid): Promise<Set<number>> {
  const touched = new Set<number>();
  if (isOid(from)) {
    const hs = await s.hunks(from, to);
    if (hs === 'WHOLE_FILE') {
      const lt = await s.lines(to, p);
      if (lt !== 'MISSING') for (let r = 1; r <= lt.length; r++) touched.add(r);
      return touched;
    }
    for (const h of hs) for (let r = h.bLo; r <= h.bHi; r++) touched.add(r);
  } else {
    const lt = await s.lines(to, p);
    if (lt !== 'MISSING') for (let r = 1; r <= lt.length; r++) touched.add(r);
  }
  return touched;
}

/** The simple names referenced by the rows a change adds: unit labels whose extent an added row falls in, and
 *  every identifier in the added rows' text (the v1 default: no type information — 04 §3.1's note "the
 *  identifiers and imports of the CS's added rows"; the caller intersects with the delta's names, so
 *  over-inclusion is harmless — P2: more dependency joins, never fewer). */
async function referencedNamesOf(s: RegionService, epochBase: Oid, from: BlobMap, to: BlobMap, u?: Unknown): Promise<Set<string>> {
  const out = new Set<string>();
  for (const { path: p, oid } of sideEntries(to)) {
    // F4-07: a path the change leaves as it was adds no row — no table parse, no diff (a whole-tree csR costs its changed paths only).
    if (!isOid(oid) || from[p] === oid) continue;
    const t = await tableOf(s, epochBase, p, oid, u);
    if (t === null) continue;
    const touched = await addedRows(s, p, from[p] ?? ABSENT, oid);
    if (touched.size === 0) continue;
    for (const u of t.units) {
      if (!u.leaf || u.residue) continue;
      if (u.ranges.some(([lo, hi]) => [...touched].some((r) => lo <= r && r <= hi))) out.add(u.label.simple);
    }
    const bytes = await s.bytes(oid, p);
    if (bytes === 'MISSING') continue;
    const all = rows(bytes);
    const addedBytes: Buffer[] = [];
    for (const r of touched) {
      const line = all[r - 1];
      if (line !== undefined) addedBytes.push(line);
    }
    const text = addedBytes.map((b) => b.toString('utf8')).join('\n');
    for (const u of t.units) {
      if (!u.leaf || u.residue) continue;
      if (text.includes(u.label.simple)) out.add(u.label.simple);
    }
    for (const m of text.matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/gu)) out.add(m[0]);
  }
  return out;
}

/** The source text of the record's H1's denied units: the leaf units whose ranges the hunks(H0, H1) rows fall in
 *  (HLD-48 bullet 2: the call site is inside the denied unit, so the test is over the unit's text, not its name). */
async function deniedUnitTexts(s: RegionService, epochBase: Oid, rec: HoldRecord): Promise<string[]> {
  const h1 = (rec.blobs as { h0: BlobMap; h1: BlobMap }).h1;
  const h0 = (rec.blobs as { h0: BlobMap; h1: BlobMap }).h0;
  const out: string[] = [];
  for (const { path: p, oid } of sideEntries(h1)) {
    if (!isOid(oid)) continue;
    const t = await tableOf(s, epochBase, p, oid);
    if (t === null) continue;
    const touched = await addedRows(s, p, h0[p] ?? ABSENT, oid);
    if (touched.size === 0) continue;
    const bytes = await s.bytes(oid, p);
    if (bytes === 'MISSING') continue;
    const all = rows(bytes);
    for (const u of t.units) {
      if (!u.leaf || u.residue) continue;
      if (u.ranges.some(([lo, hi]) => [...touched].some((r) => lo <= r && r <= hi))) {
        const text = u.ranges.flatMap(([lo, hi]) => all.slice(lo - 1, hi)).map((b) => b.toString('utf8')).join('\n');
        out.push(text);
      }
    }
  }
  return out;
}

/** A TreeMap as the BlobMap shape the delta reads (the tree's oid per path). */
function blobMapOf(t: TreeMap): BlobMap {
  const out: BlobMap = {};
  for (const [p, e] of t) out[p] = e.oid;
  return out;
}

/** The record's (H0, H1) when it is a PIN or PATCH with h0/h1 sides; a stages record reads no delta (null). */
function recordSides(rec: HoldRecord): { from: BlobMap; to: BlobMap } | null {
  if ('h0' in rec.blobs) {
    const b = rec.blobs as { h0: BlobMap; h1: BlobMap };
    return { from: b.h0, to: b.h1 };
  }
  return null;
}

export function regionSymbols(host: ClaimHostView): SymbolPort {
  const s = (): RegionService => host.regions;
  return Object.freeze({
    /** HLD-49 bullet 2: does the CS reference a name only the held record adds or reshapes (on (H0, H1), not on A)? */
    async referencesHeldOnly(_repo: GitRepo, held: HoldRecord, csR: TreeMap, a: TreeMap): Promise<boolean> {
      const sides = recordSides(held);
      if (sides === null) return false;
      // Fix rounds 1-2 (ROBUST finding 2, re-review N-2): a table not known on either side (budget, grammar unavailable) answers yes
      // (the CS joins the PIN: R-F4-8).
      const u: Unknown = { unknown: false };
      const names = await referencedNamesOf(s(), host.epochBase(), blobMapOf(a), blobMapOf(csR), u);
      if (u.unknown) return true;
      if (names.size === 0) return false;
      const delta = await deltaOf(s(), host.epochBase(), sides.from, sides.to, u);
      if (u.unknown) return true;
      for (const n of names) if (delta.added.has(n) || delta.signatureChanged.has(n)) return true;
      return false;
    },
    /** HLD-48 bullets 1–2 over the K1 SHADOW. */
    async shadowDependency(_repo: GitRepo, shadow: HoldRecord, csA: TreeMap, csR: TreeMap): Promise<boolean> {
      const sides = recordSides(shadow);
      if (sides === null) return false;
      const delta = await deltaOf(s(), host.epochBase(), blobMapOf(csA), blobMapOf(csR));
      // Bullet 1: the SHADOW's H1 references a name the CS adds or whose signature it changes.
      const referencedByShadow = await referencedNamesOf(s(), host.epochBase(), sides.from, sides.to);
      for (const n of referencedByShadow) if (delta.added.has(n) || delta.signatureChanged.has(n)) return true;
      // Bullet 2: a breaking change with a call site inside the denied unit — a leaf unit of H1 the hunks(H0, H1)
      // rows fall in, whose text calls a name the CS's change breaks (the call site is in the denied unit).
      const denied = await deniedUnitTexts(s(), host.epochBase(), shadow);
      if (denied.length === 0) return false;
      for (const text of denied) {
        for (const n of delta.breaking) {
          // A call site, not the unit's own def: at least one occurrence of the name that is not `def <name>`.
          // The name is escaped fully for the regex (a `$` or any other non-identifier character in a simple name).
          const esc = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
          const occurrences = [...text.matchAll(new RegExp(`\\b${esc(n)}\\b`, 'gu'))];
          if (occurrences.length > [...text.matchAll(new RegExp(`def\\s+${esc(n)}\\b`, 'gu'))].length) return true;
        }
      }
      return false;
    },
  });
}
