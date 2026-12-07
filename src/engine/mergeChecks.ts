// The merge-side region hooks (D8 steps 0a and 4, D9; Task 15's real checks), the placement and the breach steps.
// Task 5 declared the stubs; this file fills them. Everything here reads (L-REGION-WRITE): the only writes are
// hashBytes without -w (the tripwire's output candidate; route (c) stores the accepted blob) and the breach walk's
// rev-list/read-commit/ls-tree reads. The walk lives here because src/claims never imports src/git (R4-02,
// L-REGION-DEPS), and its per-path mapping runs through Task 15's breach over the caller's cache-backed readers.
//
// regionConflictHooks binds conflict()'s four optional hooks over the engine core (Task 9 declared them; Task 15
// wires them, R4-47): hasGrammar = the path's language has a grammar in this peer's regionSpec (D9 (b)); need = D9
// step 3's blank-row need from the s2 table's unit at the first non-blank row (2 top-level Python def, 1 nested
// Python def or a C#/JS/TS def unit, else 0); tripwire = D9 step 5 leg (ii) and D8 step 0a's acceptance —
// regionTripwire(s3, s2, out) with the OUT candidate registered in the SnapshotStore for its one parse (a parse
// over the budget answers NO_TABLE{budget} → not qualified, never a T0 raise); tieBreak = claimTieBreak over the
// claim view at the lease value (claimViewStep; Task 13's cache-backed reader).
//
// placementStep wraps Task 15's placementCheck with the engine's RegionService (the cache T0's tripwires filled,
// 04 §3.8 "the check reuses T0's parse of OUT") and emits the one `placement` trace event per failed path (both
// callers route the failures through the one conflict function themselves, DAT-41). The TreeViews of the four
// sides come from viewOf over the caller's TreeMaps.
//
// breachStep walks (LA_C, TIP] first-parent live commits (Task 15's note; X-28): one BreachCommit per commit
// changing a path with a local HELD claim (claimView's folded claims of this peer), `breach` over them, each
// hit's holdId set from the map of the K4 records this apply gave guard `claim-breach` (applyStep's holdOutcome
// of the D8 step-4 TAKE_TIP; the stub's 3-arg form stays valid and answers holdId: null), then logBreach through
// the bound BreachPort once per apply (none when empty; no ApplyReport field carries breaches).
import { languageOf } from '../regions/runtime.js';
import { D_CAP } from '../regions/mapper.js';
import { regionTripwire } from '../regions/tripwire.js';
import { lineArray } from '../regions/lines.js';
import type { BlobRef, Unit } from '../regions/types.js';
import type { Deadline } from '../regions/budgets.js';
import { parseCsTrailers, parseWriter } from '../board/boardCommit.js';
import { ABSENT, type Oid, type OidOrAbsent } from '../git/oid.js';
import type { TreeEntry, TreeMap } from '../git/repo.js';
import type { BreachHit, PlacementFailure, ViewClaim } from '../claims/types.js';
import type { SeatKey } from '../claims/types.js';
import { seatOfCs } from '../holds/changesets.js';
import type { PeerId } from '../board/ids.js';
import { claimTieBreak, type TieBreakHost } from '../claims/tieBreak.js';
import { placementCheck, type PlacementInput, type PlacementIo } from '../claims/placement.js';
import { breach, logBreach, type BreachCommit, type BreachHost } from '../claims/breach.js';
import type { ConflictCtx, ConflictVerdict } from '../data/conflict.js';
import { guardName } from '../holds/record.js';
import { isRegularEntry } from './treeDiff.js';
import { sameEntry } from './core.js';
import { claimHostOf } from './claimHost.js';
import { claimViewStep } from './labelStep.js';
import type { EngineCore, IterationCtx } from './core.js';

/** The breach walk's commit cap (a safety net: the window's unprocessed chain is naturally small; a first join's). */
const BREACH_WALK_CAP = 2_000;

/** SeatKey of a CS in this peer's composition: the engine's peer (a seat CS id carries only `<seat_id>/<turn>`, no peer) and seatOfCs's seat. */
export function seatKeyOfCs(self: PeerId, csId: string): SeatKey {
  return { peer: self, seat: seatOfCs(csId) };
}

/**
 * The TreeView of one side over the checked paths only: a stored tree of null with an overlay entry per path
 * (an absent or non-regular side is 'ABSENT' — the placement check reads the overlay, never the tree).
 */
export function viewOf(core: EngineCore, paths: readonly string[], m: TreeMap): ReturnType<EngineCore['regions']['view']> {
  const overlay = new Map<string, BlobRef | 'ABSENT'>();
  for (const p of paths) {
    const e = m.get(p);
    overlay.set(p, e === undefined || !isRegularEntry(e) ? 'ABSENT' : e.oid);
  }
  return core.regions.view(null, overlay);
}

/** The line and table accessors every check reads through (the shared TableCache — REG-18; never a direct git read). */
function ioOf(core: EngineCore): PlacementIo {
  const regions = core.regions;
  const epochBase = claimHostOf(core).epochBase();
  return {
    regionSpec: core.deps.regionSpec,
    flags: { perPcForeignness: core.deps.testMutants.has('M21') },   // the fence's isForeign reads M21 (claimHostOf's flag)
    lines: (ref: BlobRef) => regions.deps.cache.lines(ref) ?? null,
    load: async (ref: BlobRef, path: string) => {
      if (regions.deps.cache.lines(ref) !== undefined) return;   // cached (REG-35's own put; T0's tables put lines too)
      const b = await regions.bytes(ref, path);
      if (b !== 'MISSING') regions.deps.cache.putLines(ref, lineArray(b));   // warm the cache (a miss reads it once)
    },
    table: (ref: BlobRef, path: string) => regions.table(ref, path, { epochBase }),
// F4-60: the full-D diff in the region worker pool under REG-07's D cap (D > 5,000 → WHOLE_FILE). No time budget    // by default (the merge-time checks have none, like B1 — R4-71); a local-mode mapping passes deadline('map').    // An unreadable side, a failed or an expired job → WHOLE_FILE.
    hunks: async (from: BlobRef | 'ABSENT', to: BlobRef | 'ABSENT', path: string, deadline: Deadline | null = null) => {
      try {
        return await regions.hunks(from, to, { path, deadline, cap: D_CAP });
      } catch {
        return 'WHOLE_FILE' as const;
      }
    },
    mapDeadline: () => regions.deps.budgets.deadline('map'),   // F4-61: REG-07's local-mode 200 ms cap (04-regions:499)
  };
}

/** The innermost unit whose ranges contain the row (the smallest span wins). */
function innermostAt(units: readonly Unit[], row: number): Unit | undefined {
  let best: Unit | undefined;
  let bestSpan = Number.POSITIVE_INFINITY;
  for (const u of units) {
    if (!u.ranges.some(([lo, hi]) => row >= lo && row <= hi)) continue;
    const span = u.ranges.reduce((n, [lo, hi]) => n + (hi - lo + 1), 0);
    if (span < bestSpan) { best = u; bestSpan = span; }
  }
  return best;
}

/**
 * The four ConflictCtx hooks with Plan 4's real answers (R4-47; Task 15): the grammar half of D9 (b), D9 step 3's
 * blank-row need from the s2 table, D9 step 5 leg (ii) / D8 step 0a's acceptance tripwire, and D8 step 4's
 * tie-break over the claim view at the lease value (read once per call — the apply's single view).
 */
export function regionConflictHooks(core: EngineCore, _it: IterationCtx): Required<Pick<ConflictCtx, 'hasGrammar' | 'need' | 'tripwire' | 'tieBreak'>> {
  const io = ioOf(core);
  const tieHost: TieBreakHost = {
    self: core.peerId,
    regionSpec: core.deps.regionSpec,
    view: claimViewStep(core),
    lines: io.lines,
    load: io.load,
    table: io.table,
    hunks: io.hunks,
    mapDeadline: io.mapDeadline,
  };
  return {
    // F4-87 (04 §6: a grammar that fails to load → "Language [is] treated as grammarless (path class 5/6)"): the
    // path's language has a grammar AND the pool has it loaded.
    hasGrammar: (path: string): boolean => {
      const lang = languageOf(path);
      return lang !== null && core.regions.availability().get(lang) === 'ok';
    },
    need: async (path: string, s2: OidOrAbsent, firstNonBlankRow: number): Promise<0 | 1 | 2> => {
      const lang = languageOf(path);
      if (lang === null || s2 === ABSENT) return 0;
      const t = await io.table(s2, path);
      if (!('units' in t) || t.grammar === null) return 0;
      const unit = innermostAt(t.units, firstNonBlankRow);
      if (unit === undefined || (unit.kind !== 'function' && unit.kind !== 'class')) return 0;
      if (lang === 'python') {
        const parent = unit.parentUnitId === null ? null : t.units.find((u) => u.unitId === unit.parentUnitId) ?? null;
        return parent === null || parent.kind === 'file' ? 2 : 1;   // a top-level def → 2, a nested def → 1
      }
      return 1;   // a C#/JS/TS definition unit
    },
    tripwire: async (path: string, s3: OidOrAbsent, s2: OidOrAbsent, out: Buffer): Promise<boolean> => {
      const oid = await core.repo.hashBytes(out, false);   // no object written (route (c) stores the accepted blob)
      const owner = `tripwire:${core.peerId}`;
      const disk = core.regions.deps.snapshots.register(path, oid, out, owner);
      try {
        const outTable = await io.table(disk, path);
        if ('kind' in outTable && outTable.reason === 'budget') return false;   // the parse missed its budget: not qualified
        const decodes = (b: Buffer | null): boolean =>
          b !== null && (() => { try { new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); return true; } catch { return false; } })();
        const [tt, lt] = await Promise.all([s3 === ABSENT ? null : io.table(s3, path), s2 === ABSENT ? null : io.table(s2, path)]);
        const [s3b, s2b] = await Promise.all([
          s3 === ABSENT ? null : core.regions.bytes(s3, path),
          s2 === ABSENT ? null : core.regions.bytes(s2, path),
        ]);
        const violations = regionTripwire(
          tt,
          lt,
          outTable,
          { theirs: typeof s3b === 'string' ? false : decodes(s3b), out: decodes(out) },
        );
        return violations.length === 0;
      } finally {
        core.regions.deps.snapshots.release(owner);
      }
    },
    tieBreak: (path: string, s1: OidOrAbsent, s2: OidOrAbsent, s3: OidOrAbsent): Promise<'k4' | 'breach'> =>
      claimTieBreak(tieHost, path, s1, s2, s3),
  };
}

/**
 * Placement (04 §3.8) over one merge's trees: Task 15's placementCheck through the engine's RegionService (the
 * cache T0's tripwires filled), the one `placement` trace event per failed path (R4-48; the callers route the
 * failures through the one conflict function themselves, DAT-41).
 */
export async function placementStep(core: EngineCore, it: IterationCtx, use: 'apply' | 'publish', inp: PlacementInput): Promise<PlacementFailure[]> {
  void it;
  const failures = await placementCheck(inp, ioOf(core));
  for (const f of failures) core.deps.trace.emit({ kind: 'placement', peer: core.peerId, use, path: f.path, sub: f.sub });
  return failures;
}

/**
 * The verdict of a path the placement check failed (04 §3.8: it takes "TIP's entry … on disk and in OUT"; DAT-41's
 * routing as an rc-1 unit; F4-86): D8 step 0's DEFER for a local_only path, else TAKE_TIP with D8 step 4's tie-break
 * (contract addition 3: once per TAKE_TIP verdict). Never conflict() again — on a path the rc-1 loop already
 * concatenated it would answer the same CONCAT, and on an rc-0 path it answered this TAKE_TIP anyway.
 */
export async function placementTakeTip(ctx: ConflictCtx, path: string, s1: OidOrAbsent, s2: OidOrAbsent, s3: OidOrAbsent): Promise<ConflictVerdict> {
  if (ctx.localOnly(path)) return { kind: 'DEFER', reason: 'local_only_conflict' };
  const breach = ctx.tieBreak !== undefined && (await ctx.tieBreak(path, s1, s2, s3)) === 'breach';
  return breach ? { kind: 'TAKE_TIP', entry: s3, stages: { s1, s2, s3 }, breach: true } : { kind: 'TAKE_TIP', entry: s3, stages: { s1, s2, s3 } };
}

/** Path → the non-terminal record carrying guard `claim-breach` there (X-28's holdId of a hit the publish walk reports). */
export function claimBreachRecords(core: EngineCore): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of core.holds.nonTerminal()) {
    if (!r.guards.some((g) => guardName(g) === 'claim-breach')) continue;
    for (const p of r.paths) if (!out.has(p)) out.set(p, r.id);
  }
  return out;
}

/**
 * The breach walk (04 §3.16; REG-25; X-28): the (LA_C, TIP] first-parent commits, one BreachCommit per commit
 * changing a path with a local HELD claim, `breach` over them, each hit's holdId from this apply's claim-breach
 * K4 records (the caller's map), logBreach through the bound port once per apply. Reads only (INV-REG-NOWRITE):
 * nothing is rewound, no event op is drafted, the registry head and the outbox stay.
 */
export async function breachStep(core: EngineCore, it: IterationCtx, laC: Oid, claimBreach: ReadonlyMap<string, string> = new Map()): Promise<BreachHit[]> {
  return breachWalk(core, it.tip, laC, claimBreach);
}

/**
 * breachStep's walk over (laC, tip] — also run by a publish's ok update right before LA_C moves to C (F4-83: a window
 * whose apply returned early — coalesced, disk_low, locked — would otherwise move LA_C past live commits no walk
 * read, and a breach a publish merged would never be reported).
 */
export async function breachWalk(core: EngineCore, tip: Oid, laC: Oid, claimBreach: ReadonlyMap<string, string> = new Map()): Promise<BreachHit[]> {
  const view = claimViewStep(core);
  const claims: readonly ViewClaim[] = (view?.claims ?? []).filter((c) => c.source.kind === 'folded' && c.holder.peer === core.peerId);
  if (claims.length === 0) return [];
  const paths = [...new Set(claims.map((c) => c.path))];
  if (tip === laC) return [];
  const oids = await core.repo.firstParents(tip, laC, BREACH_WALK_CAP);   // newest first
  const io = ioOf(core);
  const commits: BreachCommit[] = [];
  for (const oid of oids) {
    const c = await core.repo.readCommit(oid);
    const parentTree = c.parents.length > 0 ? c.parents[0]! : null;
    const pt = parentTree === null ? null : await core.repo.readTreeMap(parentTree);
    const ct = await core.repo.readTreeMap(c.tree);
    const touched = paths.filter((p) => !sameEntry(pt?.get(p), ct.get(p)));
    if (touched.length === 0) continue;
    const writer = parseWriter(c.trailers.find((t) => t.key === 'Cowork-Writer')?.value ?? '');
    const seats = c.trailers.filter((t) => t.key === 'Cowork-Seat').map((t) => t.value);
    const { cs, paths: csPaths } = parseCsTrailers(c.trailers);
    const pathMap = new Map<string, { parentBlob: Oid | null; blob: Oid | null; csIds: readonly string[] }>();
    for (const p of touched) {
      const pe = pt?.get(p);
      const ce = ct.get(p);
      const csIds = cs.filter((x) => {
        const list = csPaths.get(x.csId);
        return list === undefined ? true : list.includes(p);   // no decoded list: one whole-commit closure (HLD-37)
      }).map((x) => x.csId);
      pathMap.set(p, {
        parentBlob: pe !== undefined && isRegularEntry(pe) ? pe.oid : null,
        blob: ce === undefined || !isRegularEntry(ce) ? null : ce.oid,
        csIds,
      });
    }
    commits.push({
      commit: oid,
      baseMove: c.parents.length === 2 && c.trailers.some((t) => t.key === 'Cowork-Base'),
      writerPeer: writer?.peer ?? null,
      seats,
      csTrailers: cs.map((x) => ({ csId: x.csId, state: x.state })),
      paths: pathMap,
    });
  }
  if (commits.length === 0) return [];
  const host: BreachHost = { self: core.peerId, regionSpec: core.deps.regionSpec, lines: io.lines, load: io.load, table: io.table, hunks: io.hunks, mapDeadline: io.mapDeadline };
  const hits = await breach(host, commits, claims);
  const filled = hits.map((h) => ({ ...h, holdId: claimBreach.get(h.path) ?? null }));
  logBreach(filled, { log: core.deps.log, trace: core.deps.trace, peer: core.peerId }, claimHostOf(core).breach);
  return filled;
}
