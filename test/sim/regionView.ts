// Test-side readers of claim state (Plan 4 Task 17; the oracles' inputs, TST-07's independence): everything
// here reads git objects and files with its own git calls and test-side services — the board's claim fold
// (Plan 2's Folder over the repo's objects), the board commits' ops and the region tables (a one-off
// RegionService over the pinned test runtime). Nothing here is a RegionService the engine built, a claim
// store, or an engine step, so an oracle built on these readers judges the engine instead of repeating it.
import { TextDecoder } from 'node:util';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import { Folder, type ClaimRec } from '../../src/board/fold.js';
import { claimInputsResolver } from '../../src/claims/foldInputs.js';
import { PLAN2_REGION_SPEC } from '../../src/engine/deps.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { GitRunner } from '../../src/git/runner.js';
import { GitRepo } from '../../src/git/repo.js';
import { clockBudgets } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import { lineArray } from '../../src/regions/lines.js';
import { RegionService } from '../../src/regions/service.js';
import { SnapshotStore } from '../../src/regions/snapshots.js';
import { regionTripwire, type TripwireViolation } from '../../src/regions/tripwire.js';
import type { FileMode, Ranges, TableOrNone } from '../../src/regions/types.js';
import { inlineWorkers } from '../../src/regions/worker/inline.js';
import { nullLog } from '../../src/ports/log.js';
import { testRegionRuntime } from '../helpers/regionRuntime.js';
import { readBlob, treeEntries } from './holdsView.js';
import { langOf, unitExtent } from './seats.js';
import { VirtualClock } from './vclock.js';

/** A reader that is nobody's: the Folder's `self` only labels own rejections, which a test-side fold ignores. */
const READER = '0'.repeat(32);

/** A test-side GitRepo over a repo dir — a peer clone (work tree with `.git`) or the bare remote (the dir is the git dir). */
export function readerRepo(g: GitRunner, repoDir: string): GitRepo {
  const gitDir = existsSync(join(repoDir, '.git')) ? join(repoDir, '.git') : repoDir;
  return new GitRepo(g, { workTree: repoDir, gitDir, coworkDir: join(gitDir, 'cowork') }, () => ({
    attrTree: null, filterDrivers: [], identity: { name: 'SIM reader', email: 'reader@cowork.invalid' }, wallMs: () => 0,
  }));
}

/**
 * testClaimState(L) (X-112's reader): the board tip's folded claims, keyed claim_id, over a test-side Folder
 * from genesis (PLAN2_REGION_SPEC). HELD, STALE and RELEASED records all; the oracles filter. The Folder
 * carries the same ClaimInputsResolver the engine's folders carry (src/engine/core.ts): without it every
 * claim row folds as a Plan 2 no-op (fold.ts's `inputs === null` rule, R4-27) and the truth would always be
 * empty — the resolver's reads go through this module's own reader repo and a one-off RegionService, never
 * the engine's.
 */
export async function testClaimState(g: GitRunner, repoDir: string, L: Oid): Promise<ReadonlyMap<string, ClaimRec>> {
  const repo = readerRepo(g, repoDir);
  const service = await testRegions(g, repoDir, parseOid('0'.repeat(40)));   // the resolver's fold_overlap jobs read no attrs
  const folder = new Folder(repo, READER);
  folder.claimInputsResolver = claimInputsResolver(repo, service);
  const folded = await folder.foldTo(parseOid(L), null, PLAN2_REGION_SPEC);
  return new Map(Object.entries(folded.state.claims));
}

/** The active (HELD) claims of a folded state, in op order (INV-FENCE's set; STALE excluded). */
export function heldClaims(state: ReadonlyMap<string, ClaimRec>): ClaimRec[] {
  return [...state.values()].filter((c) => c.state === 'HELD');
}

/** The board tip's own live-code commit (the tree the board's livecode pointer names), null before genesis. */
export async function liveCodeOf(g: GitRunner, repoDir: string, L: Oid): Promise<Oid | null> {
  const commit = await readBoardCommit(readerRepo(g, repoDir), parseOid(L), { held: false, checkpoint: false });
  return commit.liveCode;
}

/** The board commit's ops as parsed (test-side readBoardCommit; every line, newest first). */
export async function boardOps(g: GitRunner, repoDir: string, L: Oid): Promise<readonly string[]> {
  return (await readBoardCommit(readerRepo(g, repoDir), parseOid(L), { held: false, checkpoint: false })).opsLines;
}

/** A one-off region service over the pinned test runtime (inline workers, a fresh table cache and store, the
 *  plain attribute facts): the test-side table reads of O-REG-TRIPWIRE (TST-07). Not the engine's service. */
export async function testRegions(g: GitRunner, repoDir: string, epochBase: Oid): Promise<RegionService> {
  return new RegionService({
    repo: readerRepo(g, repoDir), workers: await inlineWorkers(await testRegionRuntime()),
    budgets: clockBudgets(new VirtualClock()), cache: new TableCache(), snapshots: new SnapshotStore(),
    regionSpec: PLAN2_REGION_SPEC, log: nullLog, clock: new VirtualClock(),
    attrs: async () => ({
      epochBase, get: () => ({ filter: null, merge: null, text: null, binary: false, eol: null, generated: false, coworkOff: false, workingTreeEncoding: null }),
    }),
    privateIndex: '', onBudget: () => undefined,
  });
}

/** The stored entry of `path` at `treeish` (a tree, a commit or a tag), undefined when absent. */
export async function entryOf(g: GitRunner, repoDir: string, treeish: string, path: string): Promise<{ oid: Oid; mode: FileMode } | undefined> {
  const e = (await treeEntries(g, repoDir, treeish)).get(path);
  return e === undefined ? undefined : { oid: e.oid, mode: e.mode as FileMode };
}

/** The table (or NO_TABLE) of one path's stored blob (a test-side RegionService read). */
export async function tableOf(regions: RegionService, g: GitRunner, repoDir: string, treeish: string, path: string, epochBase: Oid): Promise<TableOrNone | null> {
  const e = await entryOf(g, repoDir, treeish, path);
  if (e === undefined) return null;
  return regions.table(e.oid, path, { epochBase, mode: e.mode });
}

/** Whether bytes decode as strict UTF-8 (the tripwire's (c) flags, test-side). */
export function decodesUtf8(bytes: Buffer): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** The claimed unit's extent in the current bytes as the model places it (a `file` claim covers the whole file; an anchor gone from the bytes maps nothing). */
export function modelExtent(bytes: Buffer, anchor: string, granularity: 'symbol' | 'block' | 'file', path: string): Ranges {
  if (granularity === 'file') return [[1, lineArray(bytes).length]];
  if (anchor === '') return [];
  const [lo, hi] = unitExtent(bytes, anchor, granularity, langOf(path));
  return lo === 0 ? [] : [[lo, hi]];
}

/**
 * testTableCounts — the region tripwire's verdict over one path's three stored blobs (O-REG-TRIPWIRE's counts,
 * TST-07): regionTripwire(theirs=TIP[p], ours=P[p], out=OUT[p]) with the blobs' decode flags. `ours === null`
 * is an absent local side. A path deleted in the output answers [] (a deletion is no write).
 */
export async function testTableCounts(
  g: GitRunner, repoDir: string, trees: { tip: Oid | string; ours: Oid | string | null; out: Oid | string },
  path: string, epochBase: Oid,
): Promise<readonly TripwireViolation[]> {
  const regions = await testRegions(g, repoDir, epochBase);
  const te = await entryOf(g, repoDir, trees.tip, path);
  const oe = trees.ours === null ? undefined : await entryOf(g, repoDir, trees.ours, path);
  const ue = await entryOf(g, repoDir, trees.out, path);
  if (ue === undefined) return [];
  const theirs = te === undefined ? null : await regions.table(te.oid, path, { epochBase, mode: te.mode });
  const ours = oe === undefined ? null : await regions.table(oe.oid, path, { epochBase, mode: oe.mode });
  const out = await regions.table(ue.oid, path, { epochBase, mode: ue.mode });
  const theirsBytes = te === undefined ? null : await readBlob(g, repoDir, te.oid);
  const outBytes = await readBlob(g, repoDir, ue.oid);
  return regionTripwire(theirs, ours, out, { theirs: theirsBytes === null ? false : decodesUtf8(theirsBytes), out: decodesUtf8(outBytes) });
}
