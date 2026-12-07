// The EditCheckPort binding on a real clone (Plan 4 Task 10; REG-36, HLD-67 step 2; R4-39, R4-40, R4-41, R4-73): a
// file:// fixture repo, trees from writeTreeMap, the pinned grammars on inlineWorkers, a readGuard repo and a
// LogRecorder. Checks the M rules (TIP = A ⇒ M = R; R = TIP ⇒ R; the one merge-file over real bytes, NOTHING written —
// L-REGION-WRITE, INV-REG-READ), the conflicted and not_supplied classifications, the LIVE scope filter, the per-CS
// queue (the running one never cancelled, a newer waiting call replaces the older, csId-less calls never queued) and
// the one EDIT_CHECK_OVERRUN record of an abandoned job (X-30).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { PeerId } from '../../src/board/ids.js';
import { AttrCache } from '../../src/data/attrs.js';
import type { ScopeClass } from '../../src/data/scope.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import { captureStep, queueSignal } from '../../src/engine/csStep.js';
import { readCsTable } from '../../src/engine/state.js';
import type { IterationCtx } from '../../src/engine/core.js';
import { type Oid } from '../../src/git/oid.js';
import { GitRepo, type TreeEntry } from '../../src/git/repo.js';
import type { GitRunner } from '../../src/git/runner.js';
import type { ClaimHostView } from '../../src/claims/host.js';
import type { HunkAttributionPort } from '../../src/claims/attribution.js';
import type { BreachPort } from '../../src/claims/breach.js';
import type { SuspectPort } from '../../src/claims/ports.js';
import type { ClaimStore } from '../../src/claims/store.js';
import { regionEditCheck } from '../../src/claims/editCheckPort.js';
import { regionT0 } from '../../src/claims/t0.js';
import { HUMAN_CS_QUIET_MS } from '../../src/holds/changesets.js';
import type { EditCheckOpts, EditCheckVerdict } from '../../src/holds/ports.js';
import type { CsSignal } from '../../src/holds/signals.js';
import { realFs } from '../../src/ports/fs.js';
import type { Log } from '../../src/ports/log.js';
import { clockBudgets, testBudgetInjector } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import type { RegionWorkers } from '../../src/regions/pool.js';
import { RegionService } from '../../src/regions/service.js';
import { SnapshotStore } from '../../src/regions/snapshots.js';
import { inlineWorkers } from '../../src/regions/worker/inline.js';
import { commitFiles } from '../helpers/commitFiles.js';
import { workPath, type PeerFixture } from '../helpers/coreFixture.js';
import { buf, lines, prep, withCores } from '../helpers/publishHelpers.js';
import { LogRecorder } from '../helpers/publishHelpers.js';
import { looseObjectCount, readGuard } from '../helpers/regionAsserts.js';
import { testRegionRuntime } from '../helpers/regionRuntime.js';
import { fixtureContext, makeRepoFixture, type RepoFixture } from '../helpers/repoFixture.js';
import { testRunner } from '../helpers/tmp.js';
import { TraceRecorder } from '../sim/traceRecorder.js';
import { VirtualClock } from '../sim/vclock.js';

const T = { timeout: 10 * 60_000 };

interface Suite { f: RepoFixture; workers: RegionWorkers; attrs: AttrCache; epochBase: Oid; }
let S: Suite;

before(async () => {
  const f = await makeRepoFixture('edit-check-port');
  S = { f, workers: await inlineWorkers(await testRegionRuntime()), attrs: new AttrCache(f.repo, realFs), epochBase: await commitFiles(f, { 'README.md': 'epoch\n' }) };
});

after(async () => {
  await S.workers.close();
  await S.f.cleanup();
});

// ---- harness -----------------------------------------------------------------------------------------------------------------------

const PY1 = 'def foo(a, b):\n    """Price of a line."""\n    return a * b\n\ndef helper(x):\n    return round(x, 2)\n';
const PY_BIG = `${PY1}def spare():\n    return 1\n\n\ndef spare2():\n    return 2\n\n\ndef spare3():\n    return 3\n`;

async function treeOf(files: Record<string, Buffer>): Promise<Oid> {
  const entries = new Map<string, TreeEntry>();
  for (const [path, bytes] of Object.entries(files)) entries.set(path, { path, mode: '100644', oid: await S.f.repo.hashBytes(bytes, true) });
  return S.f.repo.writeTreeMap(entries, join(S.f.paths.coworkDir, 'tmp', `ecport-${process.pid}`));
}

interface Svc { s: RegionService; snapshots: SnapshotStore; host: ClaimHostView; }
async function service(log: Log, inject?: ReturnType<typeof testBudgetInjector>): Promise<Svc> {
  const runtime = await testRegionRuntime();
  const snapshots = new SnapshotStore();
  const clock = new VirtualClock();
  const s = new RegionService({
    repo: readGuard(S.f.repo, snapshots), workers: S.workers, budgets: clockBudgets(clock, inject),
    cache: new TableCache(), snapshots, regionSpec: runtime.regionSpec, log, clock,
    attrs: (e, p) => S.attrs.snapshot(e, p), privateIndex: join(S.f.paths.gitDir, 'cowork', 'private.index'), onBudget: () => undefined,
  });
  const host: ClaimHostView = {
    repo: S.f.repo, regions: s, store: {} as ClaimStore, self: 'p1' as PeerId, epoch: 'test', regionSpec: 'PLAN2',
    fold: () => null, view: () => null,
    scope: (p): ScopeClass => (p.startsWith('secret/') ? 'SAVE_ONLY' : 'LIVE'),
    epochBase: () => S.epochBase, tipMap: () => new Map(), localSeats: () => new Set(),
    peerDisplay: () => 'p1', attribution: {} as HunkAttributionPort, suspect: {} as SuspectPort, breach: {} as BreachPort,
    flags: { perPcForeignness: false, matchByLabel: false, skipChecks: new Set() },
    raise: () => undefined, trace: new TraceRecorder(), log,
  };
  return { s, snapshots, host };
}

async function verdict(repo: GitRepo, host: ClaimHostView, a: Oid, r: Oid, tip: Oid, paths: readonly string[], opts?: EditCheckOpts): Promise<EditCheckVerdict> {
  return regionEditCheck(host).check(repo, a, r, tip, paths, opts);
}

// ---- the M rules and the checks ----------------------------------------------------------------------------------------------------

test('regionEditCheck: a check-1 fail carries the failed number and the entry; nothing is written (L-REGION-WRITE, INV-REG-READ)', T, async () => {
  const { s, snapshots, host } = await service({ write: () => undefined });
  const libV1 = Buffer.from(PY1);
  const A = await treeOf({ 'lib.py': libV1, 'other.txt': Buffer.from('x\n') });
  const R = await treeOf({ 'lib.py': Buffer.from(PY1.replace('return a * b', 'return (a * b')), 'other.txt': Buffer.from('x\n') });
  const before = await looseObjectCount(S.f.paths.gitDir);
  const v = await verdict(S.f.repo, host, A, R, A, ['lib.py'], { csId: 'c1' });
  const after = await looseObjectCount(S.f.paths.gitDir);
  assert.equal(v.verdict, 'fail');
  if (v.verdict === 'fail') {
    assert.deepEqual(v.failed, [1]);
    assert.equal(v.entries?.[0]?.check, 1);
    assert.equal(v.entries?.[0]?.path, 'lib.py');
    assert.equal(v.entries?.[0]?.reason, 'new_error_node');
    assert.equal(typeof v.entries?.[0]?.line, 'number');
  }
  assert.equal(after, before, 'merge-file ran in memory; no object appeared');
  assert.equal(snapshots.size, 0, 'the merged bytes are released when the call returns');
  void s;
});

test('regionEditCheck: TIP = A ⇒ M = R (check 4 sees R’s size); R = TIP ⇒ R wins without a merge', T, async () => {
  const { host } = await service({ write: () => undefined });
  const A = await treeOf({ 'lib.py': Buffer.from(PY_BIG) });
  // R keeps lib.py valid but tiny (32 bytes, far under 50 % of TIP's 182): M = R ⇒ shrink.
  const small = await treeOf({ 'lib.py': Buffer.from('def foo(a, b):\n    return a * b\n') });
  const vSmall = await verdict(S.f.repo, host, A, small, A, ['lib.py'], { csId: 'c2' });
  assert.equal(vSmall.verdict, 'fail');
  if (vSmall.verdict === 'fail') assert.deepEqual(vSmall.failed, [4]);
  // R grows over TIP: M = R, clean ⇒ pass (a wrong M would trip the R4-41 assertion into incomplete).
  const big = await treeOf({ 'lib.py': Buffer.from(`${PY_BIG}# tail\n`) });
  assert.deepEqual(await verdict(S.f.repo, host, A, big, A, ['lib.py'], { csId: 'c2' }), { verdict: 'pass' });
  // R = TIP (both shrink against A) ⇒ R wins, no merge, no check-4 against A ⇒ pass.
  const both = await treeOf({ 'lib.py': Buffer.from(PY1) });
  assert.deepEqual(await verdict(S.f.repo, host, A, both, both, ['lib.py'], { csId: 'c2' }), { verdict: 'pass' });
});

test('regionEditCheck: both sides changed — the engine merge-file decides: a textual clash conflicts, a clean merge passes', T, async () => {
  const { host } = await service({ write: () => undefined });
  const A = await treeOf({ 'lib.py': Buffer.from(PY1) });
  // R appends one tail line, TIP appends a different one at the same spot: merge-file rc > 0 → conflicted.
  const rTail = await treeOf({ 'lib.py': Buffer.from(`${PY1}# r\n`) });
  const tipTail = await treeOf({ 'lib.py': Buffer.from(`${PY1}# tip\n`) });
  const vClash = await verdict(S.f.repo, host, A, rTail, tipTail, ['lib.py'], { csId: 'c6' });
  assert.equal(vClash.verdict, 'fail');
  if (vClash.verdict === 'fail') assert.deepEqual(vClash.entries?.map((e) => [e.path, e.reason]), [['lib.py', 'merge_conflict']]);
  // R edits helper's body, TIP appends far away from it (the base is the longer PY_BIG): a clean engine merge.
  const A3 = await treeOf({ 'lib.py': Buffer.from(PY_BIG) });
  const rBody = await treeOf({ 'lib.py': Buffer.from(PY_BIG.replace('return round(x, 2)', 'return round(x, 3)')) });
  const tipGrow = await treeOf({ 'lib.py': Buffer.from(`${PY_BIG}def spare4():\n    return 4\n`) });
  assert.deepEqual(await verdict(S.f.repo, host, A3, rBody, tipGrow, ['lib.py'], { csId: 'c6' }), { verdict: 'pass' });
});

test('regionEditCheck: modify/delete and add/add are merge_conflict entries with no check number', T, async () => {
  const { host } = await service({ write: () => undefined });
  const A = await treeOf({ 'lib.py': Buffer.from(PY1), 'other.txt': Buffer.from('x\n') });
  // modify/delete: R deletes lib.py, TIP rewrites it.
  const rDel = await treeOf({ 'other.txt': Buffer.from('x\n') });
  const tipMod = await treeOf({ 'lib.py': Buffer.from(`${PY1}# tip\n`), 'other.txt': Buffer.from('x\n') });
  const vDel = await verdict(S.f.repo, host, A, rDel, tipMod, ['lib.py'], { csId: 'c3' });
  assert.equal(vDel.verdict, 'fail');
  if (vDel.verdict === 'fail') {
    assert.deepEqual(vDel.failed, [], 'merge_conflict has no check number');
    assert.deepEqual(vDel.entries?.map((e) => [e.path, e.reason]), [['lib.py', 'merge_conflict']]);
  }
  // add/add different content: lib2.py absent from A (the merge-file base is the empty blob).
  const rAdd = await treeOf({ 'lib.py': Buffer.from(PY1), 'lib2.py': Buffer.from('x = 1\n'), 'other.txt': Buffer.from('x\n') });
  const tipAdd = await treeOf({ 'lib.py': Buffer.from(PY1), 'lib2.py': Buffer.from('y = 2\n'), 'other.txt': Buffer.from('x\n') });
  const vAdd = await verdict(S.f.repo, host, A, rAdd, tipAdd, ['lib.py', 'lib2.py'], { csId: 'c3' });
  assert.equal(vAdd.verdict, 'fail');
  if (vAdd.verdict === 'fail') assert.deepEqual(vAdd.entries?.map((e) => [e.path, e.reason]), [['lib2.py', 'merge_conflict']]);
});

test('regionEditCheck: an unreadable TIP side is not_supplied → no_merge; SAVE_ONLY paths are never checked', T, async () => {
  const { host } = await service({ write: () => undefined });
  const A = await treeOf({ 'lib.py': Buffer.from(PY1) });
  // A tree whose lib.py blob does not exist: hash -w the bytes, build the tree, then delete the loose object file,
  // so the merge-file side read fails (NOT_RUN, rc −1) and the port classifies not_supplied → no_merge. R differs
  // from A so the path is LIVE and the merge leg really runs.
  const ghost = await S.f.repo.hashBytes(Buffer.from('ghost\n'), true);
  const badTree = await S.f.repo.writeTreeMap(new Map([['lib.py', { path: 'lib.py', mode: '100644', oid: ghost } as TreeEntry]]), join(S.f.paths.coworkDir, 'tmp', `ecport-ghost-${process.pid}`));
  await realFs.rmrf(join(S.f.paths.gitDir, 'objects', ghost.slice(0, 2), ghost.slice(2)));
  const rLive = await treeOf({ 'lib.py': Buffer.from(`${PY1}# r\n`) });
  const vNoMerge = await verdict(S.f.repo, host, A, rLive, badTree, ['lib.py'], { csId: 'c4' });
  // The unreadable TIP blob not-supplies the merge (no_merge, no check number); the same ghost blob also stops the
  // caller search over M', so the whole verdict may degrade to incomplete (P2) — either way the entry is the answer.
  assert.ok(vNoMerge.verdict === 'fail' || vNoMerge.verdict === 'incomplete');
  assert.deepEqual(vNoMerge.entries?.map((e) => [e.path, e.reason]), [['lib.py', 'no_merge']]);
  if (vNoMerge.verdict === 'fail') assert.deepEqual(vNoMerge.failed, [], 'no_merge has no check number');
  // a shrinking secret/ path is SAVE_ONLY (the host's scope): never checked, never merged.
  const A2 = await treeOf({ 'secret/k.txt': Buffer.from('aaaaaaaaaaaaaaaaaaaa\n') });
  const r2 = await treeOf({ 'secret/k.txt': Buffer.from('a\n') });
  assert.deepEqual(await verdict(S.f.repo, host, A2, r2, A2, ['secret/k.txt'], { csId: 'c4' }), { verdict: 'pass' });
});

test('regionEditCheck: R = A paths are filtered before anything runs — a TIP move of one is never a conflict', T, async () => {
  const { host } = await service({ write: () => undefined });
  const A = await treeOf({ 'lib.py': Buffer.from(PY1), 'same.txt': Buffer.from('one\n'), 'other.txt': Buffer.from('x\n') });
  const R = await treeOf({ 'lib.py': Buffer.from(PY1.replace('return a * b', 'return (a * b')), 'same.txt': Buffer.from('one\n'), 'other.txt': Buffer.from('x\n') });
  const tipMod = await treeOf({ 'lib.py': Buffer.from(PY1), 'same.txt': Buffer.from('one\ntwo\n'), 'other.txt': Buffer.from('x\n') });
  // lib.py is LIVE and fails check 1; same.txt is R = A (not published) although TIP moved it: filtered ⇒ no merge_conflict.
  const v = await verdict(S.f.repo, host, A, R, tipMod, ['same.txt', 'lib.py'], { csId: 'c5' });
  assert.equal(v.verdict, 'fail');
  if (v.verdict === 'fail') {
    assert.deepEqual(v.failed, [1]);
    assert.deepEqual(v.entries?.map((e) => e.path), ['lib.py']);
  }
});

// ---- the per-CS queue and the overrun record ----------------------------------------------------------------------------------------

test('regionEditCheck: the per-CS queue — the running check is never cancelled, a newer waiting call replaces the older, csId-less calls never queue', T, async () => {
  const inject = testBudgetInjector();
  inject.stallMs('edit_check', 400);
  const { snapshots, host } = await service({ write: () => undefined }, inject);
  const port = regionEditCheck(host);
  const A = await treeOf({ 'lib.py': Buffer.from(PY1) });
  const RSlow = await treeOf({ 'lib.py': Buffer.from(`${PY1}# r1\n`) });
  const RMid = await treeOf({ 'lib.py': Buffer.from(`${PY1}# r2\n`) });
  const RLast = await treeOf({ 'lib.py': Buffer.from(`${PY1}# r3\n`) });
  const p1 = port.check(S.f.repo, A, RSlow, A, ['lib.py'], { csId: 'qc', mode: 'checkpoint' });   // consumes the 400 ms stall
  const p2 = port.check(S.f.repo, A, RMid, A, ['lib.py'], { csId: 'qc', mode: 'checkpoint' });    // waits
  const p3 = port.check(S.f.repo, A, RLast, A, ['lib.py'], { csId: 'qc', mode: 'checkpoint' });   // replaces p2
  const direct = port.check(S.f.repo, A, RSlow, A, ['lib.py']);                                   // no csId: never queued or replaced
  assert.deepEqual(await p2, { verdict: 'incomplete', entries: [] }, 'the replaced waiting call resolves at once');
  assert.deepEqual(await direct, { verdict: 'pass' }, 'the csId-less call runs to its own answer');
  assert.deepEqual(await p1, { verdict: 'pass' }, 'the running check is never cancelled');
  assert.deepEqual(await p3, { verdict: 'pass' }, 'the newest waiting call runs after the running one');
  assert.equal(snapshots.size, 0);
});

test('regionEditCheck: an abandoned job (expired edit_check) writes one EDIT_CHECK_OVERRUN {cs_id}; an incomplete-with-entries writes none', T, async () => {
  const logs = new LogRecorder();
  const inject = testBudgetInjector();
  inject.expire('edit_check', 1);
  const { host } = await service(logs, inject);
  const A = await treeOf({ 'lib.py': Buffer.from(PY1) });
  const R = await treeOf({ 'lib.py': Buffer.from(`${PY1}# r\n`) });
  assert.deepEqual(await verdict(S.f.repo, host, A, R, A, ['lib.py'], { csId: 'oc' }), { verdict: 'incomplete', entries: [] });
  const overrun = logs.lines.filter((l) => l.code === 'EDIT_CHECK_OVERRUN');
  assert.equal(overrun.length, 1);
  assert.deepEqual(overrun[0]?.params, { cs_id: 'oc' });
  // incomplete WITH entries: the entries found before the stop ride the verdict, no OVERRUN record.
  const logs2 = new LogRecorder();
  const inject2 = testBudgetInjector();
  inject2.expire('caller_grep', 1);
  const { host: host2 } = await service(logs2, inject2);
  const small = await treeOf({ 'lib.py': Buffer.from('def foo(a, b):\n    return a\n') });
  const v = await verdict(S.f.repo, host2, A, small, A, ['lib.py'], { csId: 'oc2' });
  assert.equal(v.verdict, 'incomplete');
  if (v.verdict === 'incomplete') assert.deepEqual(v.entries?.map((e) => e.reason), ['shrink']);
  assert.deepEqual(logs2.lines.filter((l) => l.code === 'EDIT_CHECK_OVERRUN'), []);
});

test('regionEditCheck: a parse-incomplete and a missing-blob incomplete are not overruns — no EDIT_CHECK_OVERRUN (F4-47, X-30)', T, async () => {
  // a parse overrun (NO_TABLE{budget}) with no entry found before it: incomplete, entries [], and no perf-count record
  const logs = new LogRecorder();
  const inject = testBudgetInjector();
  inject.expire('parse', 10);
  const { host } = await service(logs, inject);
  const A = await treeOf({ 'lib.py': Buffer.from(PY1) });
  const R = await treeOf({ 'lib.py': Buffer.from(`${PY1}# parse\n`) });
  assert.deepEqual(await verdict(S.f.repo, host, A, R, A, ['lib.py'], { csId: 'pi' }), { verdict: 'incomplete', entries: [] });
  assert.deepEqual(logs.lines.filter((l) => l.code === 'EDIT_CHECK_OVERRUN'), [], 'a parse overrun is not an edit-check overrun');
  // a missing object: TIP = A whose lib.py blob is gone from the store (M = R exists) → incomplete, entries [], no record
  const logs2 = new LogRecorder();
  const { host: host2 } = await service(logs2);
  const ghost = await S.f.repo.hashBytes(Buffer.from(`${PY1}# ghost tip\n`), true);
  const ghostTree = await S.f.repo.writeTreeMap(new Map([['lib.py', { path: 'lib.py', mode: '100644', oid: ghost } as TreeEntry]]), join(S.f.paths.coworkDir, 'tmp', `ecport-ghost2-${process.pid}`));
  await realFs.rmrf(join(S.f.paths.gitDir, 'objects', ghost.slice(0, 2), ghost.slice(2)));
  const R2 = await treeOf({ 'lib.py': Buffer.from(`${PY1}# r2\n`) });
  assert.deepEqual(await verdict(S.f.repo, host2, ghostTree, R2, ghostTree, ['lib.py'], { csId: 'mi' }), { verdict: 'incomplete', entries: [] });
  assert.deepEqual(logs2.lines.filter((l) => l.code === 'EDIT_CHECK_OVERRUN'), [], 'a missing blob is not an edit-check overrun');
});

// ---- the merge-file shape, the predict mode and the multi-entry port verdict --------------------------------------------------------

/** A runner that records every merge-file argv (gitCallsOf is a core fixture's FaultFs, not a bare GitRepo's). */
function recordingRunner(inner: GitRunner): GitRunner & { mergeCalls: string[][] } {
  const mergeCalls: string[][] = [];
  const wrapped: GitRunner = {
    async run(args, opts) {
      if (args[0] === 'merge-file') mergeCalls.push([...args]);
      return inner.run(args, opts);
    },
  };
  return Object.assign(wrapped, { mergeCalls });
}

test('regionEditCheck: TIP ≠ A on two paths runs exactly two merge-file calls, current R[p], base A[p], other TIP[p], in path order, and writes nothing', T, async () => {
  const { host } = await service({ write: () => undefined });
  const lib = Buffer.from(PY1);
  const utilA = Buffer.from('def foo(a, b):\n    return a + b\n\ndef bar():\n    return 0\n');
  const hash = async (bytes: Buffer): Promise<Oid> => S.f.repo.hashBytes(bytes, true);
  const [libA, libR, libTip, utilAoid, utilR, utilTip] = [
    lib, Buffer.from(PY1.replace('return a * b', 'return (a * b')), Buffer.from(`${PY1}# tip\n`),
    utilA, Buffer.from(utilA.toString('utf8').replace('return a + b', 'return (a + b')), Buffer.from(`${utilA.toString('utf8')}# util tip\n`),
  ].map((b) => hash(b));
  const tree = async (files: Record<string, Oid>): Promise<Oid> => {
    const entries = new Map<string, TreeEntry>();
    for (const [path, oid] of Object.entries(files)) entries.set(path, { path, mode: '100644', oid });
    return S.f.repo.writeTreeMap(entries, join(S.f.paths.coworkDir, 'tmp', `ecport-argv-${process.pid}`));
  };
  const A = await tree({ 'lib.py': await libA, 'util.py': await utilAoid });
  const R = await tree({ 'lib.py': await libR, 'util.py': await utilR });
  const TIP = await tree({ 'lib.py': await libTip, 'util.py': await utilTip });
  const rec = recordingRunner(testRunner());   // a fresh runner (the fixture's own is GitRepo-private); behaviour is identical
  const repo = new GitRepo(rec as unknown as GitRunner, S.f.paths, fixtureContext);
  const before = await looseObjectCount(S.f.paths.gitDir);
  const v = await regionEditCheck(host).check(repo, A, R, TIP, ['lib.py', 'util.py'], { csId: 'argv' });
  const after = await looseObjectCount(S.f.paths.gitDir);
  assert.equal(v.verdict, 'fail', JSON.stringify(v));
  if (v.verdict === 'fail') assert.deepEqual(v.failed, [1], 'the distinct check numbers of the two paths');
  assert.equal(rec.mergeCalls.length, 2, 'one merge-file per LIVE path with TIP ≠ A');
  for (const [i, call] of rec.mergeCalls.entries()) {
    const [rOid, aOid, tipOid] = i === 0 ? [libR, libA, libTip] : [utilR, utilAoid, utilTip];
    assert.equal(call[0], 'merge-file');
    assert.ok(call.includes('-p'), 'the unified-patch form');
    const sides = call.slice(-3).map((f) => (/([0-9a-f]{40})$/.exec(f)?.[1] ?? f));   // the scratch file name ends with the oid
    assert.deepEqual(sides, [await rOid, await aOid, await tipOid], `call ${i}: current R, base A, other TIP: ${JSON.stringify(call)}`);
  }
  assert.equal(after, before, 'nothing written');
});

test('regionEditCheck: the predict mode through the port — the size part never fails a 60 % shrink (D2)', T, async () => {
  const { host } = await service({ write: () => undefined });
  const big = Buffer.from(Array.from({ length: 100 }, (_, i) => `x${i} = ${i}\n`).join(''));
  const A = await treeOf({ 'c.py': big });
  // Whole rows only (a mid-row cut would add an unterminated ERROR node and trip check 1): 28 of 100 rows ≈ 28 %.
  const R = await treeOf({ 'c.py': Buffer.from(Array.from({ length: 28 }, (_, i) => `x${i} = ${i}\n`).join('')) });
  assert.deepEqual(await verdict(S.f.repo, host, A, R, A, ['c.py'], { csId: 'pd', mode: 'checkpoint' }),
    { verdict: 'fail', failed: [4], entries: [{ check: 4, path: 'c.py', reason: 'shrink' }] });
  assert.deepEqual(await verdict(S.f.repo, host, A, R, A, ['c.py'], { csId: 'pd', mode: 'predict' }), { verdict: 'pass' });
});

test('regionEditCheck: the port verdict carries the entries and failed is their distinct check numbers (contract addition 2)', T, async () => {
  const { host } = await service({ write: () => undefined });
  const A = await treeOf({
    'a.py': Buffer.from(PY1), 'b.py': Buffer.from('def foo(a, b):\n    return a + b\n\ndef bar():\n    return 0\n'), 'c.py': Buffer.from(PY1),
  });
  // a.py: both sides appended at the same spot → merge-file rc > 0 → merge_conflict (no check number).
  // b.py: TIP = A ⇒ M = R, a 31-byte blob under half of TIP's 62 → shrink. c.py: M = R with a new paren error → check 1.
  const R = await treeOf({
    'a.py': Buffer.from(`${PY1}# r\n`), 'b.py': Buffer.from('def foo(a):\n    return a\n'), 'c.py': Buffer.from(PY1.replace('return a * b', 'return (a * b')),
  });
  const TIP = await treeOf({
    'a.py': Buffer.from(`${PY1}# tip\n`), 'b.py': Buffer.from('def foo(a, b):\n    return a + b\n\ndef bar():\n    return 0\n'), 'c.py': Buffer.from(PY1),
  });
  const v = await verdict(S.f.repo, host, A, R, TIP, ['a.py', 'b.py', 'c.py'], { csId: 'me' });
  assert.equal(v.verdict, 'fail', JSON.stringify(v));
  if (v.verdict === 'fail') {
    assert.deepEqual(v.failed, [1, 4], 'the distinct check numbers, sorted');
    assert.deepEqual(v.entries?.map((e) => [e.path, e.check ?? null, e.reason]), [
      ['c.py', 1, 'new_error_node'], ['b.py', 4, 'shrink'], ['a.py', null, 'merge_conflict'],
    ]);
  }
});

// ---- the edit_check trace of the real binding under Plan 3's flow (B2-14) ------------------------------------------------------------

const TRACE_FILES: Record<string, Buffer> = { 'README.md': buf('# edit check trace\n'), 'a.py': buf(lines(30, (i) => `a_${i} = ${i}`)) };
const SEAT = 'a'.repeat(32);
let traceTool = 0;
const traceEffect = (paths: readonly string[]): CsSignal => ({ kind: 'effect', seat: SEAT, agent: null, toolUseId: `toolu_${++traceTool}`, paths, turnOrigin: 'prompt' });
async function traceSeatWrite(p: PeerFixture, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) await workPathWrite(p, path, text);
  queueSignal(p.core, traceEffect(Object.keys(files)));
  await prep(p);
}
async function workPathWrite(p: PeerFixture, path: string, text: string): Promise<void> {
  await writeFile(workPath(p, path), Buffer.from(text, 'utf8'));
}
test('regionEditCheck under Plan 3\'s flow: the edit_check trace carries the failed check numbers only (B2-14)', { timeout: 10 * 60_000 }, async () => {
  await withCores('ec-region-trace', { n: 1, files: TRACE_FILES, ports: (deps) => ({
    editCheck: {
      check: (repo, a, r, tip, csPaths, opts) => regionEditCheck(deps.regions.host.get()).check(repo, a, r, tip, csPaths, opts),
    },
  }) }, async (fx) => {
    const p = fx.peers[0] as PeerFixture;
    // A passing capture: the trace carries checks: [].
    await traceSeatWrite(p, { 'a.py': lines(30, (i) => `a_${i} = ${i}${i === 3 ? ' # touched' : ''}`) });
    assert.equal(queueSignal(p.core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: 1, paths: ['a.py'] }), true);
    const pass = await captureStep(p.core, await prep(p, true));
    assert.equal(pass.candidates[0]?.verdict, 'pass', JSON.stringify(pass.candidates));
    const ev1 = fx.trace.events.filter((e) => e.kind === 'edit_check')[0] as { cs: string; verdict: string; checks?: number[]; path?: unknown; reason?: unknown; line?: unknown };
    assert.equal(ev1.verdict, 'pass');
    assert.deepEqual(ev1.checks, []);
    assert.equal('path' in ev1 || 'reason' in ev1 || 'line' in ev1, false, 'no display data rides the trace (D1)');
    // A failing capture: the trace carries checks: [1] and still no path, reason or line.
    await traceSeatWrite(p, { 'a.py': lines(30, (i) => `a_${i} = ${i}${i === 8 ? ' (a' : ''}`) });
    assert.equal(queueSignal(p.core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: 2, paths: ['a.py'] }), true);
    const fail = await captureStep(p.core, await prep(p, true));
    assert.equal(fail.candidates[0]?.verdict, 'fail', JSON.stringify(fail.candidates));
    const ev2 = fx.trace.events.filter((e) => e.kind === 'edit_check')[1] as { cs: string; verdict: string; checks?: number[]; path?: unknown };
    assert.equal(ev2.verdict, 'fail');
    assert.deepEqual(ev2.checks, [1]);
    assert.equal('path' in ev2, false);
  });
});

// ---- Plan 4 Task 10 cells restored by F4-46 (plan :2398, :2403, :2404) --------------------------------------------------------------

/** commitFiles' RepoFixture stand-in over a core peer (the t0Regions harness form). */
function fxOfPeer(p: PeerFixture): Parameters<typeof commitFiles>[0] {
  return { paths: { workTree: p.deps.paths.workTree, gitDir: p.deps.paths.gitDir, coworkDir: p.deps.paths.coworkDir }, repo: p.core.repo } as unknown as Parameters<typeof commitFiles>[0];
}

test('T-REG-29 timing half: an injected 0.6 s worker stall is incomplete with no REGION_BUDGET, no record and no message', { timeout: 10 * 60_000 }, async () => {
  await withCores('ec-treg29-timing', { n: 1, files: { 'README.md': buf('# timing\n'), 'lib.py': buf(PY1) } }, async (fx) => {
    const p = fx.peers[0] as PeerFixture;
    const core = p.core;
    const logs = new LogRecorder();
    p.deps.log = logs;
    const raises: unknown[] = [];
    await prep(p);   // a prepared iteration classes the paths (claimHostOf's scope is UNMANAGED before one)
    const host: ClaimHostView = { ...claimHostOf(core), raise: (code, params) => { raises.push([code, params]); } };
    const A = (await core.repo.readCommit((await core.repo.resolve('HEAD'))!)).tree;
    const R = await commitFiles(fxOfPeer(p), { 'README.md': buf('# timing\n'), 'lib.py': buf(`${PY1}# stalled edit\n`) });
    // the next edit_check deadline reports 600 ms elapsed: expired at creation against its 500 ms budget (no clock moves)
    const inject = testBudgetInjector();
    (core.regions.deps as { budgets: unknown }).budgets = clockBudgets(p.clock, inject);
    inject.stallMs('edit_check', 600);
    const registry = core.holds.head();
    const outbox = JSON.stringify(core.outbox.toJson());
    const holdCode = core.holdCode;
    const csId = `${SEAT}/1`;
    const v = await regionEditCheck(host).check(core.repo, A, R, A, ['lib.py'], { csId });
    assert.deepEqual(v, { verdict: 'incomplete', entries: [] });
    assert.deepEqual(raises, [], 'host.raise is never called');
    assert.equal(core.holds.head(), registry, 'the registry head');
    assert.equal(JSON.stringify(core.outbox.toJson()), outbox, 'the outbox');
    assert.equal(core.holdCode, holdCode, 'status.json message_code (core.holdCode)');
    assert.deepEqual(logs.lines.filter((l) => l.code === 'REGION_BUDGET'), [], 'no REGION_BUDGET in the daemon log');
    assert.deepEqual(logs.lines.filter((l) => l.code === 'EDIT_CHECK_OVERRUN').map((l) => l.params), [{ cs_id: csId }], 'one EDIT_CHECK_OVERRUN {cs_id} (X-30)');
  });
});

test('Plan 3’s last_check slot is fed from this verdict at HLD-67 step 4 (X-05, X-06, X-08)', { timeout: 10 * 60_000 }, async () => {
  await withCores('ec-region-lastcheck', { n: 1, files: TRACE_FILES, ports: (deps) => ({
    editCheck: {
      check: (repo, a, r, tip, csPaths, opts) => regionEditCheck(deps.regions.host.get()).check(repo, a, r, tip, csPaths, opts),
    },
  }) }, async (fx) => {
    const p = fx.peers[0] as PeerFixture;
    const core = p.core;
    const cs = `${SEAT}/1`;
    const lc = core.cs.lastCheck;
    // candSeq 1: a new error node at row 8 → {kind: 'fail', check: 1, path, line} from entries[0], more = entries.length − 1
    await traceSeatWrite(p, { 'a.py': lines(30, (i) => `a_${i} = ${i}${i === 8 ? ' (a' : ''}`) });
    assert.equal(queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: 1, paths: ['a.py'] }), true);
    const fail = await captureStep(core, await prep(p, true));
    assert.equal(fail.candidates[0]?.verdict, 'fail', JSON.stringify(fail.candidates));
    assert.deepEqual(lc.get(cs), { edit_n: 1, kind: 'fail', check: 1, path: 'a.py', line: 8, more: 0 });
    // candSeq 2: an abandoned check (the next edit_check deadline reports 600 ms elapsed) → kind 'incomplete'
    const inject = testBudgetInjector();
    (core.regions.deps as { budgets: unknown }).budgets = clockBudgets(p.clock, inject);
    inject.stallMs('edit_check', 600);
    fx.advance(2_000);
    await traceSeatWrite(p, { 'a.py': lines(30, (i) => `a_${i} = ${i}${i === 8 ? ' (b' : ''}`) });
    assert.equal(queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: 2, paths: ['a.py'] }), true);
    const inc = await captureStep(core, await prep(p, true));
    assert.equal(inc.candidates[0]?.verdict, 'incomplete', JSON.stringify(inc.candidates));
    assert.deepEqual(lc.get(cs), { edit_n: 2, kind: 'incomplete', more: 0 });
    // candSeq 3: a passing capture clears it; the CS's close clears the slot
    fx.advance(2_000);
    await traceSeatWrite(p, { 'a.py': lines(30, (i) => `a_${i} = ${i}${i === 8 ? ' # fixed' : ''}`) });
    assert.equal(queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: 3, paths: ['a.py'] }), true);
    const pass = await captureStep(core, await prep(p, true));
    assert.equal(pass.candidates[0]?.verdict, 'pass', JSON.stringify(pass.candidates));
    assert.equal(lc.get(cs), null, 'a passing capture clears last_check');
    // candSeq 4 (round 1, SPEC M-3): two entries on a.py — its new error node at row 8 and a shrink (10 of 30 rows kept) — so
    // more = 1; then the CS's close clears the slot it holds
    fx.advance(2_000);
    await traceSeatWrite(p, { 'a.py': lines(10, (i) => `a_${i} = ${i}${i === 8 ? ' (c' : ''}`) });
    fx.advance(1_500);
    await prep(p);   // a shrink is read from its second stable tick (R-25)
    assert.equal(queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: 4, paths: ['a.py'] }), true);
    const two = await captureStep(core, await prep(p, true));
    assert.equal(two.candidates[0]?.verdict, 'fail', JSON.stringify(two.candidates));
    assert.deepEqual(lc.get(cs), { edit_n: 4, kind: 'fail', check: 1, path: 'a.py', line: 8, more: 1 });
    queueSignal(core, { kind: 'stop', seat: SEAT });
    assert.equal(lc.get(cs), null, 'the CS’s close clears a failing slot');
  });
  // no Plan 4 module calls a LastCheckStore writer (R4-43 as amended): the slot is Plan 3's, fed only from the verdict
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
  for (const f of [...walk('src/claims'), ...walk('src/regions')]) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /lastCheck|LastCheckStore|recordFor\(|passedFor\(/u, `${f} touches the last_check store`);
  }
});

test('05 U10 with the real binding, and D1: the failed list is display data written nowhere (HLD-67 steps 2–4, R4-08)', { timeout: 40 * 60_000 }, async () => {
  const PRICING = "CURRENCY = 'EUR'\n\n\ndef compute_price(qty, unit):\n    return qty * unit\n\n\ndef fmt(x):\n    return f'{x:.2f}'\n";
  const ORDERS = 'from pricing import compute_price\n\n\ndef checkout(qty):\n    return compute_price(qty, 2)\n';
  const A_PY = lines(30, (i) => `a_${i} = ${i}`);
  const NOTES_MD = lines(40, (i) => `prose line ${i} of the notes`);
  await withCores('ec-region-u10', {
    n: 1, files: { 'README.md': buf('# u10\n'), 'pricing.py': buf(PRICING), 'orders.py': buf(ORDERS), 'a.py': buf(A_PY), 'notes.md': buf(NOTES_MD) },
    ports: (deps) => ({ editCheck: { check: (repo, a, r, tip, csPaths, opts) => regionEditCheck(deps.regions.host.get()).check(repo, a, r, tip, csPaths, opts) } }),
  }, async (fx) => {
    const p = fx.peers[0] as PeerFixture;
    const core = p.core;
    const cs = `${SEAT}/1`;
    const logs = new LogRecorder();
    p.deps.log = logs;
    let candSeq = 0;
    /** One edit of the seat, a stable read, an edit checkpoint and the capture; the verdict of the CS's candidate. */
    const step = async (files: Record<string, string>): Promise<{ verdict: string; ready: string | null }> => {
      await traceSeatWrite(p, files);
      fx.advance(1_500);
      await prep(p);
      candSeq += 1;
      assert.equal(queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq, paths: Object.keys(files) }), true);
      const r = await captureStep(core, await prep(p, true));
      fx.advance(2_000);
      return { verdict: r.candidates.find((c) => c.csId === cs)?.verdict ?? 'none', ready: core.view!.ready.find((x) => x.csId === cs)?.R ?? null };
    };
    const board = async (): Promise<string | undefined> => (await fx.remote.refs())[core.refs.remoteBoard];
    const failStep = async (files: Record<string, string>, check: number, why: string): Promise<void> => {
      const registry = core.holds.head();
      const before = await board();
      const readyBefore = core.view!.ready.find((x) => x.csId === cs)?.R ?? null;
      const events = fx.trace.events.length;
      const v = await step(files);
      assert.equal(v.verdict, 'fail', why);
      assert.equal(core.cs.lastCheck.get(cs)?.check, check, `${why}: last_check.check`);
      assert.equal(v.ready, readyBefore, `${why}: a fail leaves the earlier ready pair`);
      assert.equal(core.holds.head(), registry, `${why}: no registry commit`);
      assert.equal(await board(), before, `${why}: no board op`);
      const forbidden: ReadonlySet<string> = new Set(['hold', 'incident', 'publish', 'push', 'breach', 'claim']);
      assert.deepEqual(fx.trace.events.slice(events).map((e) => e.kind).filter((k) => forbidden.has(k)), [], `${why}: no hold, incident, publish or push event`);
    };
    const passStep = async (files: Record<string, string>, why: string): Promise<void> => {
      const readyBefore = core.view!.ready.find((x) => x.csId === cs)?.R ?? null;
      const v = await step(files);
      assert.equal(v.verdict, 'pass', why);
      assert.notEqual(v.ready, readyBefore, `${why}: the pass replaces the ready pair`);
    };
    // (1) an unclosed bracket, then closed
    await failStep({ 'a.py': lines(30, (i) => `a_${i} = ${i}${i === 8 ? ' (a' : ''}`) }, 1, 'check 1');
    await passStep({ 'a.py': lines(30, (i) => `a_${i} = ${i}${i === 8 ? ' # ok' : ''}`) }, 'check 1 fixed');
    // (2) a parameter made required while orders.py (another file of the merged tree) is not updated, then updated in the same CS
    const pricing3 = PRICING.replace('def compute_price(qty, unit):', 'def compute_price(qty, unit, currency):');
    await failStep({ 'pricing.py': pricing3 }, 2, 'check 2');
    await passStep({ 'orders.py': ORDERS.replace('compute_price(qty, 2)', "compute_price(qty, 2, 'EUR')") }, 'check 2 fixed');
    // (3) an import of a name the merged tree lacks, then defined
    const orders3 = ORDERS.replace('compute_price(qty, 2)', "compute_price(qty, 2, 'EUR')").replace('from pricing import compute_price\n', 'from pricing import compute_price\nfrom pricing import CURRENCY_DEFAULT\n');
    await failStep({ 'orders.py': orders3 }, 3, 'check 3');
    await passStep({ 'pricing.py': `CURRENCY_DEFAULT = 'EUR'\n${pricing3}` }, 'check 3 fixed');
    // (3) the other half (round 1, SPEC M-4): a call to a function the CS removed (orders.py calls compute_price), then restored
    const noCompute = pricing3.replace('def compute_price(qty, unit, currency):\n    return qty * unit\n', '');
    assert.notEqual(noCompute, pricing3);
    await failStep({ 'pricing.py': `CURRENCY_DEFAULT = 'EUR'\n${noCompute}` }, 3, 'check 3 removed name');
    await passStep({ 'pricing.py': `CURRENCY_DEFAULT = 'EUR'\n${pricing3}# restored\n` }, 'check 3 removed name fixed');
    // (4) a > 50 % shrink of a touched file and of a grammarless file (U10's duplicated definition needs the merge to
    // duplicate it — TIP ≠ A at the checkpoint, which this flow's apply rebases away; a duplicate R itself writes is within
    // max(TIP, R) by REG-24 form (b); the merged form is editCheck.test.ts's multi-entry e.py case)
    await failStep({ 'notes.md': lines(10, (i) => `prose line ${i} of the notes`) }, 4, 'grammarless shrink');
    await failStep({ 'a.py': lines(5, (i) => `a_${i} = ${i}`) }, 4, 'check 4 shrink');
    // the last passing pair is journaled and publishes
    const last = core.view!.ready.find((x) => x.csId === cs)!;
    fx.advance(6_000);
    const { publishStep } = await import('../../src/engine/publish.js');
    const pub = await publishStep(core, await prep(p));
    assert.equal(pub.outcome, 'landed', JSON.stringify(pub));
    const out = await core.repo.readTreeMap((await core.repo.readCommit(pub.c!)).tree);
    assert.equal(out.get('a.py')?.oid, (await core.repo.readTreeMap(last.R)).get('a.py')?.oid, 'the last passing capture published');
    // D1: no trace event, log line, outbox entry or registry state carries an entry's reason or its path:line
    // the edit-check-only reasons (a word like `shrink` also names the capture's shrink guard, so it is not a marker of an entry)
    const reasons = ['new_error_node', 'incompatible_caller', 'unresolved_import', 'removed_name_called', 'label_count'];
    const written = [JSON.stringify(fx.trace.events), JSON.stringify(logs.lines), JSON.stringify(core.outbox.toJson()), JSON.stringify(core.cs.table())];
    for (const w of written) for (const r of reasons) assert.equal(w.includes(r), false, `${r} written: ${w.slice(0, 200)}`);
  });
});

test('the latest passing candidate becomes the ready pair under Plan 3’s flow (plan :2397; R2-E13, HLD-67 step 2)', { timeout: 30 * 60_000 }, async () => {
  await withCores('ec-region-latest', { n: 1, files: TRACE_FILES, ports: (deps) => ({
    editCheck: { check: (repo, a, r, tip, csPaths, opts) => regionEditCheck(deps.regions.host.get()).check(repo, a, r, tip, csPaths, opts) },
  }) }, async (fx) => {
    const p = fx.peers[0] as PeerFixture;
    const core = p.core;
    const cs = `${SEAT}/1`;
    const content = (k: number): string => lines(30, (i) => `a_${i} = ${i}${i === 3 ? ` # edit ${k}` : ''}`);
    // a latch on the region workers: the first job of the first check waits until the test opens it
    const deps = core.regions.deps as { workers: RegionWorkers };
    const inner = deps.workers;
    let open: () => void = () => undefined;
    const latch = new Promise<void>((res) => { open = res; });
    let held = false;
    deps.workers = {
      run: async (job: never, prio: Parameters<RegionWorkers['run']>[1], d: Parameters<RegionWorkers['run']>[2]): Promise<unknown> => {
        if (!held) { held = true; await latch; }
        return inner.run(job, prio, d);
      },
      availability: () => inner.availability(),
      close: () => inner.close(),
    } as unknown as RegionWorkers;
    // candSeq 1: its check starts and is held on the latch
    await traceSeatWrite(p, { 'a.py': content(1) });
    assert.equal(queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: 1, paths: ['a.py'] }), true);
    const first = captureStep(core, await prep(p, true));
    // wait until the first check really sits on the latch (its candidate tree is built by then), so the later writes
    // cannot leak into candSeq 1's capture
    while (!held) await new Promise((res) => setTimeout(res, 10));
    // candSeq 2…20 arrive while the first check waits (each one a new content). The latch holds real time only: moving the
    // virtual clock 2 s here would expire the held check's own 1× budget (500 ms) and abandon it — the T-REG-29 timing
    // half — so the 2 s of the plan's wording pass after the latch opens
    for (let k = 2; k <= 20; k++) {
      await workPathWrite(p, 'a.py', content(k));
      queueSignal(core, traceEffect(['a.py']));
      queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: k, paths: ['a.py'] });
    }
    open();
    const r1 = await first;
    fx.advance(2_000);
    assert.deepEqual(r1.candidates.map((c) => c.verdict), ['pass'], 'the running check is never cancelled and passes');
    const readyText = async (): Promise<string> => {
      const tree = await core.repo.readTreeMap(core.view!.ready.find((x) => x.csId === cs)!.R);
      return (await core.repo.readBlob(tree.get('a.py')!.oid)).toString('utf8');
    };
    assert.equal(await readyText(), content(1), 'the held check settles candSeq 1’s own capture');
    // the next capture settles the waiting candidates over the newest content: candSeq 20's content is the ready pair
    fx.advance(1_500);
    await prep(p);
    const r2 = await captureStep(core, await prep(p, true));
    assert.ok(r2.candidates.length > 0 && r2.candidates.every((c) => c.verdict === 'pass'), JSON.stringify(r2.candidates));
    const pair = core.view!.ready.find((x) => x.csId === cs)!;
    const R = await core.repo.readTreeMap(pair.R);
    assert.equal((await core.repo.readBlob(R.get('a.py')!.oid)).toString('utf8'), content(20), 'candSeq 20’s content is the ready pair');
    deps.workers = inner;
  });
});

test('INV-REG-EDITCHECK unit form: a failing check changes when a capture is taken, never what is pushed (plan :2405; R2-E14)', { timeout: 45 * 60_000 }, async () => {
  /** One scripted turn: two passing edits with an edit checkpoint each, then the seat's stop; every publish window recorded. */
  const turn = async (label: string, port: 'region' | 'fail'): Promise<{ pushed: string[]; beforeClose: string[]; t0: string[]; records: number; holdCode: unknown }> => {
    const verdicts: string[] = [];
    let out: { pushed: string[]; beforeClose: string[]; t0: string[]; records: number; holdCode: unknown } | null = null;
    await withCores(label, { n: 1, files: TRACE_FILES, ports: (deps) => ({
      editCheck: port === 'region'
        ? { check: (repo, a, r, tip, csPaths, opts) => regionEditCheck(deps.regions.host.get()).check(repo, a, r, tip, csPaths, opts) }
        : { check: async () => ({ verdict: 'fail' as const, failed: [1 as const], entries: [{ check: 1 as const, path: 'a.py', reason: 'new_error_node' as const, line: 1 }] }) },
      t0Regions: {
        check: async (repo, tip, o, paths, ctx) => {
          const v = await regionT0(deps.regions.host).check(repo, tip, o, paths, ctx);
          verdicts.push(JSON.stringify(v));
          return v;
        },
      },
    }) }, async (fx) => {
      const p = fx.peers[0] as PeerFixture;
      const core = p.core;
      const { publishStep } = await import('../../src/engine/publish.js');
      const pushed: string[] = [];
      const window = async (): Promise<void> => {
        fx.advance(6_000);
        const r = await publishStep(core, await prep(p));
        if (r.c !== null) {
          const tree = await core.repo.readTreeMap((await core.repo.readCommit(r.c)).tree);
          pushed.push((await core.repo.readBlob(tree.get('a.py')!.oid)).toString('utf8'));
        }
      };
      for (const [k, seq] of [[5, 1], [9, 2]] as const) {
        await traceSeatWrite(p, { 'a.py': lines(30, (i) => `a_${i} = ${i}${i === k ? ' # turn edit' : ''}`) });
        fx.advance(1_500);
        await prep(p);
        assert.equal(queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: seq, paths: ['a.py'] }), true);
        await captureStep(core, await prep(p, true));
        await window();
      }
      const beforeClose = [...pushed];
      queueSignal(core, { kind: 'stop', seat: SEAT });
      fx.advance(1_500);
      await captureStep(core, await prep(p, true));
      await window();
      await window();
      out = { pushed, beforeClose, t0: verdicts, records: core.holds.all().length, holdCode: core.holdCode };
    });
    return out!;
  };
  const real = await turn('ec-inv-editcheck-region', 'region');
  const failing = await turn('ec-inv-editcheck-fail', 'fail');
  const last = lines(30, (i) => `a_${i} = ${i}${i === 9 ? ' # turn edit' : ''}`);
  // the real binding publishes at its passing checkpoints; the failing port publishes nothing before the close
  assert.ok(real.beforeClose.length >= 1, JSON.stringify(real));
  assert.deepEqual(failing.beforeClose, [], 'a failing check changes when a capture is taken: nothing before the close');
  // the closing capture publishes through T0; both runs end with the same pushed content, and every T0 verdict passed
  assert.equal(failing.pushed.at(-1), last, JSON.stringify(failing));
  assert.equal(real.pushed.at(-1), last, JSON.stringify(real));
  for (const r of [real, failing]) {
    assert.ok(r.t0.length >= 1 && r.t0.every((v) => v === '{"pass":true}'), `every pushed blob passed T0: ${JSON.stringify(r.t0)}`);
    assert.equal(r.records, 0, 'no record from the edit check');
    assert.equal(r.holdCode, null, 'no message');
  }
});

test('a human CS and a recovered CS never call regionEditCheck (R2-E02, HLD-67)', { timeout: 10 * 60_000 }, async () => {
  let calls = 0;
  const pyRows = (name: string, tag = ''): string => lines(12, (i) => `${name}_${i} = ${i}${i === 4 ? tag : ''}`);
  await withCores('ec-human-region', {
    n: 1, files: { 'README.md': buf('# human\n'), 'h.py': buf(pyRows('h')), 'x.py': buf(pyRows('x')) },
    ports: (deps) => ({
      editCheck: {
        check: (repo, a, r, tip, csPaths, opts) => {
          calls += 1;   // the counting wrapper (plan :2403)
          return regionEditCheck(deps.regions.host.get()).check(repo, a, r, tip, csPaths, opts);
        },
      },
    }),
  }, async (fx) => {
    const p = fx.peers[0] as PeerFixture;
    const core = p.core;
    const human = `${core.peerId}/human/1`;
    // a human CS: unattributed edits, captured at its 20 s quiet close; an edit checkpoint of a seat with no CS changes nothing
    await workPathWrite(p, 'h.py', pyRows('h', ' # human'));
    await prep(p);
    assert.equal(queueSignal(core, { kind: 'checkpoint', seat: SEAT, source: 'edit', candSeq: 1, paths: ['h.py'] }), true);
    fx.advance(HUMAN_CS_QUIET_MS);
    const first = await captureStep(core, await prep(p, true));
    assert.deepEqual(first.captured, [human]);
    assert.deepEqual(first.candidates, []);
    // a recovered CS (the table journaled, the cache lost): its deltas are captured at its close, never checked
    core.cs.restore(core.view!.ready, core.view!.meta.cs_human_next, await readCsTable(core.repo, core.view!), null);
    await workPathWrite(p, 'x.py', pyRows('x', ' # recovered'));
    await prep(p);
    assert.ok(core.cs.table().cs.some((e) => e.kind === 'recovered' && e.paths.includes('x.py')));
    fx.advance(HUMAN_CS_QUIET_MS);
    const second = await captureStep(core, await prep(p, true));
    assert.equal(second.captured.length, 1);
    assert.deepEqual(second.candidates, []);
    assert.equal(calls, 0, 'regionEditCheck was never called');
    assert.deepEqual(fx.trace.events.filter((e) => e.kind === 'edit_check'), []);
  });
});

test('Plan 3’s grammarless editcheck cases keep their verdicts with regionEditCheck injected (R4-58, B3-01, R3-03)', { timeout: 10 * 60_000 }, async () => {
  // editcheck.test.ts "grammarlessEditCheck passes checks 1–3 and fails check 4 …" re-run through the region binding: the same
  // verdicts and check numbers (the region binding adds its entries, D1 display data)
  // big.txt and other.txt are in the clone, so the prepared iteration classes them LIVE (an unknown path is UNMANAGED)
  await withCores('ec-grammarless-region', { n: 1, files: { 'README.md': buf('# grammarless\n'), 'big.txt': buf('y'.repeat(1_000)), 'other.txt': buf('y'.repeat(1_000)) } }, async (fx) => {
    const p = fx.peers[0] as PeerFixture;
    const repo = p.core.repo;
    await prep(p);   // a prepared iteration classes the paths (claimHostOf's scope is UNMANAGED before one)
    const port = regionEditCheck(claimHostOf(p.core));
    const scratch = p.core.scratch('cmp');
    const entry = async (path: string, size: number): Promise<TreeEntry> => ({ path, mode: '100644', oid: await repo.hashBytes(Buffer.from('y'.repeat(size), 'utf8'), true) });
    const tree = async (es: TreeEntry[]): Promise<Oid> => repo.writeTreeMap(new Map(es.map((e) => [e.path, e])), scratch);
    const base = await entry('big.txt', 1_000);
    const other = await entry('other.txt', 1_000);
    const A = await tree([base, other]);
    const TIP = A;
    const r = async (es: TreeEntry[]): Promise<Oid> => tree([other, ...es]);
    const shape = (v: EditCheckVerdict): unknown => (v.verdict === 'fail' ? { verdict: v.verdict, failed: v.failed } : { verdict: v.verdict });
    const reasons = (v: EditCheckVerdict): unknown => (v.verdict === 'pass' ? [] : (v.entries ?? []).map((e) => [e.check ?? null, e.path, e.reason]));
    // 499 bytes of a 1,000-byte TIP blob: under 50 %
    const v499 = await port.check(repo, A, await r([await entry('big.txt', 499)]), TIP, ['big.txt']);
    assert.deepEqual(shape(v499), { verdict: 'fail', failed: [4] });
    assert.deepEqual(reasons(v499), [[4, 'big.txt', 'shrink']]);
    // empty, and absent (deleted)
    const v0 = await port.check(repo, A, await r([await entry('big.txt', 0)]), TIP, ['big.txt']);
    assert.deepEqual(shape(v0), { verdict: 'fail', failed: [4] });
    assert.deepEqual(reasons(v0), [[4, 'big.txt', 'emptied']]);
    const vDel = await port.check(repo, A, await r([]), TIP, ['big.txt']);
    assert.deepEqual(shape(vDel), { verdict: 'fail', failed: [4] });
    assert.deepEqual(reasons(vDel), [[4, 'big.txt', 'deleted']]);
    // exactly 500 bytes, a growth and a path absent from TIP pass
    assert.deepEqual(await port.check(repo, A, await r([await entry('big.txt', 500)]), TIP, ['big.txt']), { verdict: 'pass' });
    assert.deepEqual(await port.check(repo, A, await r([await entry('big.txt', 1_500)]), TIP, ['big.txt']), { verdict: 'pass' });
    assert.deepEqual(await port.check(repo, A, await r([base, await entry('new.txt', 3)]), TIP, ['new.txt']), { verdict: 'pass' });
    // restricted to the CS's paths: a shrink of a path the CS does not hold is not checked
    const shrunkOther = await tree([base, await entry('other.txt', 10)]);
    assert.deepEqual(await port.check(repo, A, shrunkOther, TIP, ['big.txt']), { verdict: 'pass' });
    // both sides rewrote the one-line file: the merge conflicts
    const tipBig = await tree([await entry('big.txt', 2_000), other]);
    assert.deepEqual(await port.check(repo, A, await r([await entry('big.txt', 999)]), tipBig, ['big.txt']), { verdict: 'fail', failed: [], entries: [{ path: 'big.txt', reason: 'merge_conflict' }] });
    // commits are accepted for trees
    const head = (await repo.resolve('HEAD'))!;
    assert.deepEqual(await port.check(repo, head, head, head, ['README.md']), { verdict: 'pass' });
  });
});

