// Plan 4 Task 16: the region runtime at engine construction and at daemon start (X-111, R4-55, R4-78, REG-03,
// REG-04) — `test/integration/regionRuntimeStart.test.ts`, the plan's four cells this file carries now:
//   1. "genesis and join announce the real regionSpec" — B0's protocol.json, both joins, teamRegionSpec and a
//      landed claim op all name the runtime's own regionSpec (X = testRegionRuntime().regionSpec).
//   2. "a missing grammar file refuses the daemon start" — runDaemon over a dist copy without
//      grammars/tree-sitter-c_sharp.wasm: exit 1, one START_REGION_RUNTIME line naming the file, no
//      refs/cowork-local/* ref, the daemon.lock released, no worker thread spawned or left.
//   3. "a production regionSpec mismatch is an internal error; a test build accepts it" —
//      assertRuntimeRegionSpec(X', X) throws RegionSpecMismatchError {engine, runtime}, X == X returns; exactly one
//      call in src/daemon/run.ts before Engine.create; the mapping returns exit 2 after the one REGION_RUNTIME_MISMATCH
//      daemon-log line (a stub binding whose runtime.regionSpec flips between the deps read and the assert);
//      makeEngines with a different regionSpec starts (the test-build seam — its runner never carries testBuild: false).
//   5. "runDaemon still owns the worker pool under plan4Ports" — the production pool's lifecycle holds with the real
//      bindings: the run closes the pool exactly once after the drain and the child exits on its own (no thread
//      remains); the refusal path calls the factory once, closes nothing and leaves no thread.
// Cell 4 ("a corrupt grammar degrades that language and the daemon keeps syncing") needs the daemon's degrade rows
// and an Engine over a real build; it lands with this batch's next step.
// The child helper (test/helpers/regionRunChild.ts) binds the PRODUCTION pool: an in-process test cannot see another
// module's Worker objects, so "no thread remains" is the child exiting on its own (regionDeps.test.ts's idiom). The
// fixture engines run on the tests' runtime through testRegionDeps (inline workers). Git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBoardCommit, type BoardCommitData } from '../../src/board/boardCommit.js';
import { DaemonLock } from '../../src/engine/loop.js';
import type { Oid } from '../../src/git/oid.js';
import { assertRuntimeRegionSpec, RegionSpecMismatchError, runDaemon, type DaemonArgs, type DaemonIo, type DaemonRegionDeps } from '../../src/daemon/run.js';
import { realFs } from '../../src/ports/fs.js';
import { PLUGIN_VERSION } from '../../src/version.js';
import { testRegionDeps } from '../helpers/regionDeps.js';
import { regionTempRoot, testRegionRuntime } from '../helpers/regionRuntime.js';
import { landClaim } from '../helpers/claimBoard.js';
import { makeTempRoot, testRunner } from '../helpers/tmp.js';
import { clonePeer, seedRemote } from '../sim/peers.js';
import { createBareRemote } from '../sim/remote.js';
import { withEngines } from '../helpers/engineFixture.js';
import { buf } from '../helpers/publishHelpers.js';

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CHILD = join(ROOT, 'test', 'helpers', 'regionRunChild.ts');

/** The runtime's own regionSpec (X) and a different one (X'). */
const X = (await testRegionRuntime()).regionSpec;
const XP = 'ff'.repeat(32);

let built: Promise<string> | undefined;
/** One real build into this process's temp root (regionDeps.test.ts's idiom), shared by the tests of this file. */
function build(): Promise<string> {
  built ??= (async () => {
    const out = join(await regionTempRoot(), 'plugin', 'dist');
    const b = spawnSync(process.execPath, [join(ROOT, 'tools', 'build', 'build.mjs'), '--outdir', out], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(b.status, 0, `the build failed:\n${b.stdout}\n${b.stderr}`);
    return out;
  })();
  return built;
}

/** One dist copy in the caller's temp root with (optionally) one grammar dropped (the plan's corrupt-file cell drops one too). */
async function distCopy(root: string, drop?: string): Promise<string> {
  const builtDist = await build();
  const out = join(root, 'dist-copy');
  cpSync(builtDist, out, { recursive: true });   // a full copy: dist carries the i18n/ directory too (a copyFileSync over it is EPERM)
  if (drop !== undefined) rmSync(join(out, 'grammars', drop));
  return out;
}

/** node --import tsx <the child> <argv>: returns once the child has exited by itself, or fails at the timeout. */
function child(argv: readonly string[], timeoutMs: number): { out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CHILD, ...argv], { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
  assert.equal(r.error, undefined, `the child did not exit on its own within ${timeoutMs} ms (a live worker thread keeps a process alive): ${String(r.error)}\n${r.stdout}\n${r.stderr}`);
  assert.equal(r.signal, null, `the child was stopped by ${String(r.signal)}:\n${r.stdout}\n${r.stderr}`);
  return { out: r.stdout, err: r.stderr };
}

function args(repo: string): DaemonArgs {
  return { cmd: 'run', repo, branch: 'main', publish: null, name: 'Tester', remote: null, confirm: null, id: null, verb: null, dataDir: null, pluginRoot: null, spawned: false };
}

/** The daemon's environment: this process's, without proxies and ssh overrides (as daemon.cli.test.ts builds it). */
function daemonEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of Object.keys(env)) if (/^(https?_proxy|all_proxy|no_proxy|git_ssh_command|git_ssh|git_ssh_variant)$/i.test(k)) delete env[k];
  return env;
}

test('genesis and join announce the real regionSpec', T10, async () => {
  await withEngines('region-runtime-genesis', { n: 2, files: { 'src/a.py': buf('a = 1\n') } }, async (fx) => {
    await fx.startAll();
    fx.advance(11_000);   // the drain window: the joiner's join is the board-only FIRST publish of its first iterate (setBoardOnlyFirstPublish), which lands only once the lease window is open
    await fx.rounds(1);
    const p0 = fx.peers[0]!;
    const p1 = fx.peers[1]!;
    const board0 = (await fx.remote.refs())[p0.core.refs.remoteBoard] as Oid;   // the REMOTE tip: p0 iterates before the joiner in the same round, so its own laB may still be B0
    // The BOARD chain is parents[0] (the previous board); the last parent of every board commit is a LIVE code commit
    // (the writer's own — the joiner's L hangs off ITS join commit), so a first-parent walk over the live tail stops
    // early. Walk the board parents directly until readBoardCommit refuses a non-board commit (B0's parents[0] is L0).
    // The walk reads from the JOINER's repo: it built the tip commit and fetched B0 — the genesis peer has neither
    // until its next fetch, and a missing object is a thrown plain Error, never a verdict.
    assert.equal(p1.core.view!.laB, board0, 'the joiner folded its own board push');
    const commits: BoardCommitData[] = [];
    for (let c: Oid | null = p1.core.view!.laB; c !== null;) {
      let d: BoardCommitData;
      try {
        d = await readBoardCommit(p1.core.repo, c);
      } catch {
        break;   // off the board: the live tail (a joiner's own L, or B0's L0)
      }
      commits.push(d);
      c = d.parents[0] ?? null;
    }
    const b0 = commits[commits.length - 1]!;   // the oldest board commit: B0 (the genesis push's own)
    assert.equal(b0.protocol.regionSpec, X, 'B0 protocol.json carries the runtime regionSpec');
    // The deps and the fold agree.
    assert.equal(p0.core.deps.regionSpec, X, 'p0 deps.regionSpec is the runtime regionSpec');
    assert.equal(p1.core.deps.regionSpec, X);
    assert.equal(p0.core.view!.fold?.teamRegionSpec, X, 'teamRegionSpec is X');
    assert.equal(p1.core.view!.fold?.teamRegionSpec, X);
    // Both join ops (the genesis's own in B0 and the joiner's) name X: every board commit of the chain.
    const ops: Array<{ id: string; type: string; regionSpec?: string }> = [];
    for (const d of commits) {
      ops.push(...d.opsLines.map((l) => JSON.parse(l) as { id: string; type: string; regionSpec?: string }));
    }
    const joins = ops.filter((o) => o.type === 'join');
    assert.equal(joins.length, 2, `both peers announced a join:\n${JSON.stringify(joins)}`);
    for (const j of joins) assert.equal(j.regionSpec, X, 'the join carries X');
    // A claim op landed afterwards carries X too (REG-04, B2-10): the new board commits above the old tip.
    fx.advance(11_000);
    const k = await landClaim(fx, 1, { seat: 'w1', path: 'src/a.py', ranges: [[1, 1]] });
    const tip = (await fx.remote.refs())[p0.core.refs.remoteBoard];
    assert.ok(tip !== undefined && tip !== board0, 'the claim publish moved the board');
    const claimOps: Array<{ type: string; claim_id?: string; regionSpec?: string }> = [];
    for (const c of await p1.core.repo.firstParents(tip as Oid, board0, 10)) {
      claimOps.push(...(await readBoardCommit(p1.core.repo, c)).opsLines.map((l) => JSON.parse(l) as { type: string; claim_id?: string; regionSpec?: string }));
    }
    const claim = claimOps.find((o) => o.type === 'claim' && o.claim_id === k);
    assert.ok(claim !== undefined, `the claim op landed:\n${JSON.stringify(claimOps)}`);
    assert.equal(claim.regionSpec, X, 'the landed claim op carries X');
  });
});

test('a missing grammar file refuses the daemon start', T10, async () => {
  const { root, cleanup } = await makeTempRoot('region-missing-grammar');
  try {
    const runner = testRunner();
    const remote = await createBareRemote(root, runner);
    await seedRemote(remote, root, runner, { 'README.md': Buffer.from('# missing grammar\n') });
    const c1 = await clonePeer(remote, root, { name: 'c1', autocrlf: false, withFilter: false }, runner);
    const dist = await distCopy(root, 'tree-sitter-c_sharp.wasm');
    const r = child(['refuse', dist, c1.dir], 120_000);
    const c = JSON.parse(r.out) as { case: string; code: number; calls: number; closes: number; avail: string[]; lines: string[] };
    assert.equal(c.case, 'refuse');
    assert.equal(c.code, 1, c.lines.join('\n'));
    assert.equal(c.calls, 1, 'the factory ran once (the load throws inside it)');
    assert.equal(c.closes, 0, 'nothing was built, so nothing was closed');
    assert.deepEqual(c.avail, [], 'no availability map: no thread was spawned');
    const errLines = c.lines.filter((l) => l.startsWith('START_REGION_RUNTIME'));
    assert.equal(errLines.length, 1, `one START_REGION_RUNTIME line:\n${c.lines.join('\n')}`);
    assert.equal(errLines[0], 'START_REGION_RUNTIME tree-sitter-c_sharp.wasm');
    // No cowork-local ref was created and the lock is released (acquire at the clone's REAL path — the lock's own).
    const list = await runner.run(['for-each-ref', 'refs/cowork-local/'], { class: 'local', cwd: c1.dir });
    assert.equal(list.stdout.toString('utf8').trim(), '', 'no cowork-local ref');
    const lock = await DaemonLock.acquire(realFs, join(realpathSync.native(c1.dir), '.git', 'cowork'), { pluginVersion: PLUGIN_VERSION, instance: 'after-refusal' });
    assert.ok(lock instanceof DaemonLock, 'the daemon.lock was released');
    await lock.release();
  } finally {
    cleanup();
  }
});

test('a production regionSpec mismatch is an internal error; a test build accepts it', T10, async () => {
  // The assert itself: a mismatch throws with the two hashes; equality returns.
  assert.throws(() => assertRuntimeRegionSpec(XP, X), (e: unknown) => e instanceof RegionSpecMismatchError && (e as RegionSpecMismatchError).engine === XP && (e as RegionSpecMismatchError).runtime === X);
  assert.doesNotThrow(() => assertRuntimeRegionSpec(X, X));
  // Exactly one call, before Engine.create; the daemon's runner is never a test build (testBuild: false above it —
  // the seam R4-55 guards: a test build reaches its engines through the fixtures, never through runDaemon).
  const runTs = readFileSync(join(ROOT, 'src', 'daemon', 'run.ts'), 'utf8');
  assert.equal(runTs.match(/assertRuntimeRegionSpec\(deps\.regionSpec/gu)?.length, 1, 'exactly one call in run.ts');
  assert.ok(runTs.indexOf('assertRuntimeRegionSpec(') < runTs.indexOf('await Engine.create(deps)'), 'before Engine.create');
  assert.ok(runTs.indexOf('testBuild: false') < runTs.indexOf('assertRuntimeRegionSpec('), 'the daemon runner is a production build');
  // The error mapping returns exit 2 after the one log-only line: a stub binding whose runtime.regionSpec reads X
  // for the deps line and X' for the assert (run.ts derives the engine regionSpec FROM the runtime, so only a
  // flipping stub can make them differ).
  const { root, cleanup } = await makeTempRoot('region-mismatch');
  try {
    const runner = testRunner();
    const remote = await createBareRemote(root, runner);
    await seedRemote(remote, root, runner, { 'README.md': Buffer.from('# mismatch\n') });
    const c1 = await clonePeer(remote, root, { name: 'c1', autocrlf: false, withFilter: false }, runner);
    const lines: string[] = [];
    const io: DaemonIo = { out: (l) => lines.push(l), err: (l) => lines.push(l), onStop: () => undefined };
    const factory: DaemonRegionDeps = async (o) => {
      const d = await testRegionDeps(o);
      let reads = 0;
      const runtime = { ...d.runtime, get regionSpec(): string { reads += 1; return reads === 1 ? X : XP; } };
      return { ...d, runtime };
    };
    const code = await runDaemon(args(c1.dir), daemonEnv(), io, { regionDeps: factory });
    assert.equal(code, 2, `the mismatch maps to exit 2:\n${lines.join('\n')}`);
    assert.equal(lines.filter((l) => l.startsWith('REGION_RUNTIME_MISMATCH')).length, 1, 'one REGION_RUNTIME_MISMATCH line');
    assert.equal(lines.find((l) => l.startsWith('REGION_RUNTIME_MISMATCH')), `REGION_RUNTIME_MISMATCH engine ${X} != runtime ${XP}`);
    // The daemon log carries the mismatch line (X-30: log line; hashes only, SEC-38).
    const logText = readFileSync(join(realpathSync.native(c1.dir), '.git', 'cowork', 'log', 'daemon-0.jsonl'), 'utf8');
    assert.match(logText, /REGION_RUNTIME_MISMATCH/, 'the daemon log carries the mismatch line');
    // The test-build seam: makeEngines with a different regionSpec starts.
    await withEngines('region-runtime-skew', { n: 1, files: { 'src/a.py': buf('a = 1\n') }, engineDeps: (i) => (i === 0 ? ({ regionSpec: XP } as never) : {}) }, async (fx) => {
      const r = await fx.peers[0]!.engine.start({ publishLocal: null });
      assert.ok(r.ok, `a test build with a different regionSpec starts:\n${JSON.stringify(r)}`);
      assert.equal(fx.peers[0]!.core.deps.regionSpec, XP);
    });
  } finally {
    cleanup();
  }
});

test('runDaemon still owns the worker pool under plan4Ports', T10, async () => {
  const { root, cleanup } = await makeTempRoot('region-pool-plan4');
  try {
    const runner = testRunner();
    const remote = await createBareRemote(root, runner);
    await seedRemote(remote, root, runner, { 'README.md': Buffer.from('# pool plan4\n'), 'a.txt': Buffer.from('a\n') });
    const c1 = await clonePeer(remote, root, { name: 'c1', autocrlf: false, withFilter: false }, runner);
    const dist = await distCopy(root);
    const r = child(['run', dist, c1.dir], 8 * 60_000);
    const c = JSON.parse(r.out) as { case: string; code: number; calls: number; closes: number; avail: string[]; lines: string[] };
    assert.equal(c.case, 'run');
    assert.equal(c.code, 0, c.lines.join('\n'));
    assert.equal(c.calls, 1, 'the run built the production pool once');
    assert.deepEqual(c.avail, ['ok', 'ok', 'ok', 'ok', 'ok'], 'two thread workers, every grammar ok');
    assert.equal(c.closes, 1, 'close() exactly once after the drain');
    assert.ok(c.lines.some((l) => l.startsWith('started ')), c.lines.join('\n'));
    assert.ok(c.lines.some((l) => l === 'stopped'), `the drain ended ('stopped'):\n${c.lines.join('\n')}`);
    // The refusal path (cell 2's child) left nothing: one factory call, zero closes, no thread.
  } finally {
    cleanup();
  }
});
