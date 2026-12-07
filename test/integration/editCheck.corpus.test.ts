// The edit-check corpus (Plan 4 Task 10): every test/fixtures/regions/editcheck/**/*.json case but burst.json, driven
// through the real EditCheckPort binding on a file:// fixture repo (the same harness as editCheckPort.test.ts) — the
// verdict, the failed set (the case's one check number or none, R4-70) and the reason (with the pinned line where the
// case carries one, F14) must match the manifest's expectation. tc09's 24 per-language cases and the @tip forms ride
// the same walk; burst.json is its own test: every save of a rapid edit burst passes checks 1–4.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { PeerId } from '../../src/board/ids.js';
import { AttrCache } from '../../src/data/attrs.js';
import type { ScopeClass } from '../../src/data/scope.js';
import { type Oid } from '../../src/git/oid.js';
import type { TreeEntry } from '../../src/git/repo.js';
import type { ClaimHostView } from '../../src/claims/host.js';
import type { HunkAttributionPort } from '../../src/claims/attribution.js';
import type { BreachPort } from '../../src/claims/breach.js';
import type { SuspectPort } from '../../src/claims/ports.js';
import type { ClaimStore } from '../../src/claims/store.js';
import { regionEditCheck } from '../../src/claims/editCheckPort.js';
import { realFs } from '../../src/ports/fs.js';
import { clockBudgets } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import type { RegionWorkers } from '../../src/regions/pool.js';
import { RegionService } from '../../src/regions/service.js';
import { SnapshotStore } from '../../src/regions/snapshots.js';
import { inlineWorkers } from '../../src/regions/worker/inline.js';
import { commitFiles } from '../helpers/commitFiles.js';
import { editCheckCases, type FixtureBytes } from '../helpers/regionFixtures.js';
import { readGuard } from '../helpers/regionAsserts.js';
import { testRegionRuntime } from '../helpers/regionRuntime.js';
import { makeRepoFixture, type RepoFixture } from '../helpers/repoFixture.js';
import { TraceRecorder } from '../sim/traceRecorder.js';
import { VirtualClock } from '../sim/vclock.js';

const T = { timeout: 10 * 60_000 };

interface Suite { f: RepoFixture; workers: RegionWorkers; attrs: AttrCache; epochBase: Oid; host: ClaimHostView; }
let S: Suite;

before(async () => {
  const f = await makeRepoFixture('edit-check-corpus');
  const workers = await inlineWorkers(await testRegionRuntime());
  const runtime = await testRegionRuntime();
  const attrs = new AttrCache(f.repo, realFs);
  const snapshots = new SnapshotStore();
  const clock = new VirtualClock();
  const s = new RegionService({
    repo: readGuard(f.repo, snapshots), workers, budgets: clockBudgets(clock), cache: new TableCache(), snapshots,
    regionSpec: runtime.regionSpec, log: { write: () => undefined }, clock, attrs: (e, p) => attrs.snapshot(e, p),
    privateIndex: join(f.paths.gitDir, 'cowork', 'private.index'), onBudget: () => undefined,
  });
  const epochBase = await commitFiles(f, { 'README.md': 'epoch\n' });
  const host: ClaimHostView = {
    repo: f.repo, regions: s, store: {} as ClaimStore, self: 'p1' as PeerId, epoch: 'test', regionSpec: 'PLAN2',
    fold: () => null, view: () => null, scope: (): ScopeClass => 'LIVE',
    epochBase: () => epochBase, tipMap: () => new Map(), localSeats: () => new Set(),
    peerDisplay: () => 'p1', attribution: {} as HunkAttributionPort, suspect: {} as SuspectPort, breach: {} as BreachPort,
    flags: { perPcForeignness: false, matchByLabel: false, skipChecks: new Set() },
    raise: () => undefined, trace: new TraceRecorder(), log: { write: () => undefined },
  };
  S = { f, workers, attrs, epochBase, host };
});

after(async () => {
  await S.workers.close();
  await S.f.cleanup();
});

const bytesOf = (v: FixtureBytes | null): Buffer | null =>
  v === null ? null : (typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(v.b64, 'base64'));

async function sideTree(files: Record<string, FixtureBytes | null>): Promise<Oid> {
  const entries = new Map<string, TreeEntry>();
  for (const [path, v] of Object.entries(files)) {
    const bytes = bytesOf(v);
    if (bytes === null) continue;
    entries.set(path, { path, mode: '100644', oid: await S.f.repo.hashBytes(bytes, true) });
  }
  return S.f.repo.writeTreeMap(entries, join(S.f.paths.coworkDir, 'tmp', `eccorpus-${process.pid}`));
}

const cases = editCheckCases();
for (const c of cases) {
  test(`corpus ${c.name} → ${c.expect}${c.reason === undefined ? '' : ` ${c.reason}`}${c.line === undefined ? '' : ` @${c.line}`}`, T, async () => {
    const A = await sideTree(c.A);
    const R = await sideTree(c.R);
    const tip = await sideTree(c.TIP);
    const paths = [...new Set([...Object.keys(c.A), ...Object.keys(c.R), ...Object.keys(c.TIP)])].sort();
    const v = await regionEditCheck(S.host).check(S.f.repo, A, R, tip, paths, { csId: 'corpus' });
    if (c.expect === 'pass') {
      assert.equal(v.verdict, 'pass', `entries: ${JSON.stringify(v.verdict === 'pass' ? [] : v.entries)}`);
      return;
    }
    assert.equal(v.verdict, 'fail');
    if (v.verdict !== 'fail') return;
    assert.deepEqual(v.failed, c.check === null ? [] : [c.check]);
    const entries = v.entries ?? [];
    const same = entries.filter((e) => e.reason === c.reason);
    assert.ok(same.length >= 1, `no ${String(c.reason)} entry in ${JSON.stringify(entries)}`);
    if (c.line !== undefined) assert.ok(same.some((e) => e.line === c.line), `the pinned line ${c.line} is missing from ${JSON.stringify(same)}`);
  });
}

// ---- the M46 kill matrix (TC-TST-02 form; B2-13, R4-62): skipChecks is the one M46 site ------------------------------- ------------

test('corpus M46 kills: each M46_n lets its check-n fail fixture pass and no other', T, async () => {
  const fails = cases.filter((c) => c.expect === 'fail' && c.check !== null);
  assert.ok(fails.length >= 16, `the corpus carries the check fail fixtures (${fails.length})`);
  for (const n of [1, 2, 3, 4] as const) {
    const host = { ...S.host, flags: { ...S.host.flags, skipChecks: new Set([n]) } } as ClaimHostView;
    for (const c of fails) {
      const A = await sideTree(c.A);
      const R = await sideTree(c.R);
      const tip = await sideTree(c.TIP);
      const paths = [...new Set([...Object.keys(c.A), ...Object.keys(c.R), ...Object.keys(c.TIP)])].sort();
      const v = await regionEditCheck(host).check(S.f.repo, A, R, tip, paths, { csId: `m46/${n}` });
      if (c.check === n) {
        assert.equal(v.verdict, 'pass', `M46_${n} must let ${c.name} pass (got ${JSON.stringify(v)})`);
      } else {
        assert.equal(v.verdict, 'fail', `M46_${n} must keep ${c.name} failing`);
        if (v.verdict === 'fail') assert.deepEqual(v.failed, [c.check], `${c.name} under M46_${n}`);
      }
    }
  }
});

// ---- burst.json: the rapid-edit script ----------------------------------------------------------------------------------------------

interface BurstEdit { atMs: number; bytes: string; }
interface Burst { path: string; function: string; base: string; edits: BurstEdit[]; }

test('corpus burst.json: every save of the rapid edit burst passes the checks', T, async () => {
  const b = JSON.parse((await realFs.readFile(join('test', 'fixtures', 'regions', 'editcheck', 'burst.json'))).toString('utf8')) as unknown as Burst;
  const port = regionEditCheck(S.host);
  const A = await S.f.repo.writeTreeMap(new Map([[b.path, { path: b.path, mode: '100644', oid: await S.f.repo.hashBytes(Buffer.from(b.base, 'utf8'), true) } as TreeEntry]]), join(S.f.paths.coworkDir, 'tmp', `ecburst-${process.pid}`));
  // Nothing is published during the burst (0–1,900 ms, one quiet window), so the published base stays A and TIP = A:
  // M[p] = R[p] (R4-40), i.e. every save is itself the merged content and must pass checks 1–4 on its own.
  for (const [i, e] of b.edits.entries()) {
    const R = await S.f.repo.writeTreeMap(new Map([[b.path, { path: b.path, mode: '100644', oid: await S.f.repo.hashBytes(Buffer.from(e.bytes, 'utf8'), true) } as TreeEntry]]), join(S.f.paths.coworkDir, 'tmp', `ecburst-${process.pid}`));
    const v = await port.check(S.f.repo, A, R, A, [b.path], { csId: 'burst' });
    assert.deepEqual(v, { verdict: 'pass' }, `edit ${i} (atMs ${e.atMs}) must pass`);
  }
  assert.ok(b.edits.length >= 10, 'the burst carries a real sequence of saves');
});
