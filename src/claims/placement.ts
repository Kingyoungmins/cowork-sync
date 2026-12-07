// Placement (04 §3.8; REG-24, ENG-29; R4-48) — Task 5 declared PlacementInput (type only); Task 15 adds
// placementCheck: sub-check (a) the identity of every hunk's label across the merge (the symbol-table half), (b)
// the fence over the foreign claims (the block- and whole-file-claimed half, and every claimed grammar path's lines
// in OUT). Pure over the caller's accessors (L-REGION-WRITE: this module writes nothing) — the engine's caller
// (src/engine/mergeChecks.ts) hands the claim host's cache-backed readers, so the OUT tables are the entries T0's
// tripwires parsed ("the check reuses T0's parse of OUT", 04 §3.8). A failed path goes to the ONE conflict function
// as an rc-1 unit — the caller routes it (DAT-41); this module only reports.
// F4 (merge group): each diff runs once per path — in the region worker pool when the io offers one (F4-60), else
// here under REG-07's D cap — and sub-check (a) images every hunk through the one ours→out hunk list (F4-85, never a
// full diff per hunk); the fence preloads each claim's source blobs (F4-82) and maps under deadline('map') (F4-61).
import { foldHunks, imageOf } from '../regions/mapper.js';
import { languageOf } from '../regions/runtime.js';
import { labelKey } from '../regions/types.js';
import { touch } from '../regions/touch.js';
import { mapClaimInto, type ClaimCtx } from './view.js';
import { isForeign } from './gate.js';
import type { Deadline } from '../regions/budgets.js';
import type { PeerId } from '../board/ids.js';
import type { BlobRef, Hunk, Ranges, TableOrNone, TreeView, Unit } from '../regions/types.js';
import type { GateResult, PlacementFailure, SeatKey, ClaimView, ViewClaim } from './types.js';

/** The trees of one merge and the fence data of a publish (null in apply). `publishingSeats` maps each checked
 *  path to the seats of the composition's groups that carry it — REG-19's exception is per path ("every
 *  publishing seat of the path's groups"), not per delta. `self` (the publishing daemon) is the REG-19 human
 *  exception's peer through Task 12's isForeign; absent (unit tests) the fence degrades to pure seat
 *  equality — "every publishing seat of the path's groups is its holder seat" (the plan's fence sentence). */
export interface PlacementInput { readonly base: TreeView; readonly ours: TreeView; readonly theirs: TreeView; readonly out: TreeView; readonly paths: readonly string[]; readonly fence: { readonly gate: GateResult; readonly view: ClaimView; readonly publishingSeats: ReadonlyMap<string, readonly SeatKey[]>; readonly self?: PeerId } | null; }

/** The line and table accessors the check reads through (the engine's claimHost cache — the same cache T0's
 *  tripwires filled; unit tests hand-build one over committed blobs). */
export interface PlacementIo {
  readonly regionSpec: string;
  /** Task 15: the engine's mutant flags (M21's per-peer foreignness) — absent, the fence compares seats (Plan 2's shape). */
  readonly flags?: { readonly perPcForeignness: boolean };
  lines(ref: BlobRef): readonly Buffer[] | null;
  load(ref: BlobRef, path: string): Promise<void>;
  table(ref: BlobRef, path: string): Promise<TableOrNone>;
  /** F4-60: hunks(from, to) in the region worker pool (RegionService.hunks under the D cap); absent, the diff runs on
   *  this thread under REG-07's D cap (D > 5,000 → WHOLE_FILE). */
  hunks?(from: BlobRef | 'ABSENT', to: BlobRef | 'ABSENT', path: string, deadline?: Deadline | null): Promise<readonly Hunk[] | 'WHOLE_FILE'>;
  /** F4-61: REG-07's local-mode deadline, deadline('map') (200 ms → WHOLE_FILE); absent, the mapping never expires. */
  mapDeadline?(): Deadline;
}

/** A never-expiring deadline: only for an io that offers no deadline('map') (a hand-built test io). The placement check
 *  itself has no time budget (like B1, R4-71); its local-mode mapping does — REG-07's 200 ms cap (F4-61). */
const NEVER: Deadline = {
  kind: 'gate', budgetMs: Number.POSITIVE_INFINITY,
  expired: (): boolean => false, remainingMs: (): number => Number.MAX_SAFE_INTEGER,
};

/** hunks(from, to): through the io's worker seam (F4-60) or here under REG-07's D cap; null = the diff could not be
 *  made (D > 5,000, an unreadable side, a failed or expired job) — the caller degrades WHOLE_FILE. `deadline` is the
 *  local-mode mapping's (sub-check (a)'s ours→out image); null runs the diff with no time budget. */
async function diffOf(io: PlacementIo, path: string, from: BlobRef | 'ABSENT', to: BlobRef | 'ABSENT', fromLines: readonly Buffer[], toLines: readonly Buffer[], deadline: Deadline | null): Promise<readonly Hunk[] | null> {
  if (io.hunks !== undefined) {
    try {
      const hs = await io.hunks(from, to, path, deadline);
      return hs === 'WHOLE_FILE' ? null : hs;
    } catch {
      return null;
    }
  }
  if (deadline !== null && deadline.expired()) return null;
  const hs = foldHunks(fromLines, toLines);
  return deadline !== null && deadline.expired() ? null : hs;
}

const isTable = (t: TableOrNone): t is Exclude<TableOrNone, { kind: 'NO_TABLE' }> => !('kind' in t);

/** The first real leaf unit whose ranges meet one of the rows (a unit "contains" the rows when they intersect it). */
function leafOf(units: readonly Unit[], rows: Ranges): Unit | null {
  for (const u of units) if (u.leaf && !u.residue && rows.some(([lo, hi]) => u.ranges.some(([l2, h2]) => lo <= h2 && l2 <= hi))) return u;
  return null;
}

const sameSide = (a: Awaited<ReturnType<TreeView['entry']>>, b: Awaited<ReturnType<TreeView['entry']>>): boolean =>
  a === 'ABSENT' ? b === 'ABSENT' : b !== 'ABSENT' && a.blob === b.blob;

/** The blob refs a claim's mapping reads from (its source), for the preload step. */
function sourceRefs(c: ViewClaim): BlobRef[] {
  const src = c.source;
  return src.kind === 'tentative'
    ? [src.srcBlob]
    : src.anchorBlob === null ? src.tombstones.map((t) => t.anchorBlob) : [src.anchorBlob, ...src.tombstones.map((t) => t.anchorBlob)];
}

function ctxOf(io: PlacementIo, regionSpec: string): ClaimCtx {
  return {
    tip: '0'.repeat(40) as never, state: null, order: new Map(),
    store: { drafts: (): never[] => [] } as unknown as ClaimCtx['store'],
    self: '' as never, regionSpec, lines: (ref: BlobRef) => io.lines(ref),
  };
}

/**
 * Sub-check (a) — identity (ENG-29): for every hunk of hunks(base[p], ours[p]) with post-image lines, the label of
 * the leaf unit containing them in ours[p] must equal the label of the leaf unit containing their REG-07 image in
 * out[p]; a TOMBSTONE or WHOLE_FILE image fails the path (R1-131). Runs only on grammar paths whose ours/out
 * tables parsed (the block- and whole-file-claimed half is (b)'s); one failure per path.
 */
async function identity(inp: PlacementInput, io: PlacementIo, p: string): Promise<PlacementFailure | null> {
  if (languageOf(p) === null) return null;
  const [bE, oE, tE, rE] = [await inp.base.entry(p), await inp.ours.entry(p), await inp.theirs.entry(p), await inp.out.entry(p)];
  if (oE === 'ABSENT' || bE === 'ABSENT' || sameSide(oE, bE) || sameSide(tE, bE)) return null;
  await io.load(bE.blob, p);
  await io.load(oE.blob, p);
  const bLines = io.lines(bE.blob);
  const oLines = io.lines(oE.blob);
  if (bLines === null || oLines === null) return null;
  const oursTable = await io.table(oE.blob, p);
  if (!isTable(oursTable) || oursTable.grammar === null) return null;
  const hs = await diffOf(io, p, bE.blob, oE.blob, bLines, oLines, null);
  // base→ours over the D cap: ours' hunks cannot be placed — the WHOLE_FILE image's failure (R1-131; R-F4-8 blocks more).
  if (hs === null) return { path: p, sub: 'a', reason: 'whole_file', claimId: null };
  if (hs.length === 0) return null;
  if (rE === 'ABSENT') return { path: p, sub: 'a', reason: 'tombstone', claimId: null };   // out deleted p: every post image is TOMBSTONE
  await io.load(rE.blob, p);
  const rLines = io.lines(rE.blob);
  if (rLines === null) return null;
  const outTable = await io.table(rE.blob, p);
  if (!isTable(outTable) || outTable.grammar === null) return null;
  // REG-07 local mode from ours into out: one diff for the path (F4-85), under deadline('map') (F4-61).
  let ho: readonly Hunk[] | null | undefined;
  for (const h of hs) {
    if (h.bLo > h.bHi) continue;   // a pure deletion has no post-image lines to place
    const post: Ranges = [[h.bLo, h.bHi]];
    const oursLeaf = leafOf(oursTable.units, post);
    if (oursLeaf === null) continue;   // the post rows sit in no unit (residue, imports): nothing to compare
    if (ho === undefined) ho = await diffOf(io, p, oE.blob, rE.blob, oLines, rLines, io.mapDeadline?.() ?? NEVER);
    if (ho === null) return { path: p, sub: 'a', reason: 'whole_file', claimId: null };
    const image = imageOf(ho, post);
    if (image === 'TOMBSTONE') return { path: p, sub: 'a', reason: 'tombstone', claimId: null };
    const outLeaf = leafOf(outTable.units, image);
    if (outLeaf === null || labelKey(outLeaf.label) !== labelKey(oursLeaf.label)) {
      return { path: p, sub: 'a', reason: 'label_mismatch', claimId: null };
    }
  }
  return null;
}

/**
 * Sub-check (b) — the fence: for every path where out[p] ≠ theirs[p] and the view has a foreign claim c on p (a
 * claim foreign to the published delta unless every publishing seat of the path's groups is its holder seat, REG-19
 * through Task 12's isForeign), map c into theirs[p]; a hunk of hunks(theirs[p], out[p]) that touches c fails the
 * path unless the window's B1 result has an `admitted` entry for (claim, p) (REG-24 (b), R1-132).
 */
async function fence(inp: PlacementInput, io: PlacementIo, p: string): Promise<PlacementFailure | null> {
  const f = inp.fence;
  if (f === null) return null;
  const [tE, rE] = [await inp.theirs.entry(p), await inp.out.entry(p)];
  if (sameSide(tE, rE)) return null;
  const tLines = tE === 'ABSENT' ? [] : (await io.load(tE.blob, p), io.lines(tE.blob));
  const rLines = rE === 'ABSENT' ? [] : (await io.load(rE.blob, p), io.lines(rE.blob));
  if (tLines === null || rLines === null) return null;
  const host = { self: f.self ?? ('' as PeerId), flags: { perPcForeignness: io.flags?.perPcForeignness ?? false } };
  const seats = f.publishingSeats.get(p) ?? [];   // REG-19 is per path: the seats of the groups that carry p
  const foreign = f.view.claims.filter((c) => c.path === p && isForeign(c, seats, host));
  if (foreign.length === 0) return null;
  // theirs→out with no time budget (like B1); over the D cap or unreadable → one hunk over every row (fail closed).
  const hs = await diffOf(io, p, tE === 'ABSENT' ? 'ABSENT' : tE.blob, rE === 'ABSENT' ? 'ABSENT' : rE.blob, tLines, rLines, null)
    ?? [{ aLo: 1, aHi: Math.max(1, tLines.length), bLo: 1, bHi: rLines.length }];
  if (hs.length === 0) return null;
  // F4-82: every line array the claims' mappings read, loaded first (a cold cache would map each claim WHOLE_FILE).
  for (const c of foreign) for (const ref of sourceRefs(c)) await io.load(ref, p);
  for (const c of foreign) {
    const mapped = tE === 'ABSENT' ? ('WHOLE_FILE' as const) : mapClaimInto(ctxOf(io, io.regionSpec), c, tE.blob, io.mapDeadline?.() ?? NEVER);
    const inBase: Ranges | 'WHOLE_FILE' = mapped === 'TOMBSTONE' ? [] : mapped;
    const inPost = mapped === 'WHOLE_FILE' || mapped === 'TOMBSTONE' ? [] : imageOf(hs, mapped);
    const post: TableOrNone = rE === 'ABSENT'
      ? { kind: 'NO_TABLE', reason: 'special', lineCount: null }
      : await io.table(rE.blob, p);
    for (const h of hs) {
      const t = touch(h, { granularity: c.granularity, regionSpec: c.regionSpec }, { inBase, inPost, post, groupNameHit: false }, io.regionSpec);
      if (t.touch && !f.gate.admitted.some((a) => a.claimId === c.claimId && a.path === p)) {
        return { path: p, sub: 'b', reason: 'fence', claimId: c.claimId };
      }
    }
  }
  return null;
}

/**
 * The placement check (04 §3.8): sub-checks (a) and (b) over one merge's trees; one failure per path, in path
 * order. Runs on any four trees (R1-130, R4-07): the apply and publish callers hand real TreeViews; the base-move
 * form passes fence: null and gets (a) only.
 */
export async function placementCheck(inp: PlacementInput, io: PlacementIo): Promise<PlacementFailure[]> {
  const failures: PlacementFailure[] = [];
  for (const p of [...inp.paths].sort()) {
    const a = await identity(inp, io, p);
    if (a !== null) { failures.push(a); continue; }
    const b = await fence(inp, io, p);
    if (b !== null) failures.push(b);
  }
  return failures;
}
