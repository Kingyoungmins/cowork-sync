// Task 15's integration placement tests (T-REG-06 and X7 through the engine; R1-133, B2-08, R2-M02, R4-48, R4-38,
// R4-79, R4-47): the placement sub-checks run on every apply/publish merge (both sides changed), a natural
// same-tail race composes cleanly (both peers' appended audit rows stay in their own functions — every real
// merge this repo's git produces keeps the local rows in place: the checked-in pair, the moved-neighbour form and
// the same_head slide all probe clean; the regionFixtures.git cell pins the clean merge), the OUT blob is parsed
// once per window and the other readers hit the shared TableCache (04 §3.8's reuse), the publish-side T0 slot
// carries ctx {a, p, csIds} to the region port (a recording wrap of regionT0, Plan 3's function form) and the
// bound grammar hooks give D9's insertion-concat (TIP's block first, the separator's blank rows) and the
// unqualified duplicate-label candidate (TAKE_TIP + K4). Expectations named "pinned" were fixed at the first
// green run (R4-21). Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep } from '../../src/engine/apply.js';
import { currentA, prepareIteration, type IterationCtx } from '../../src/engine/core.js';
import { publishStep } from '../../src/engine/publish.js';
import { regionT0 } from '../../src/claims/t0.js';
import type { T0Ctx, T0RegionsPort, T0Verdict } from '../../src/holds/ports.js';
import { guardName } from '../../src/holds/record.js';
import type { RegionHost } from '../../src/claims/host.js';
import type { Oid } from '../../src/git/oid.js';
import type { GitRepo } from '../../src/git/repo.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import type { RegionJob, RegionWorkers, WorkerPriority } from '../../src/regions/pool.js';
import type { BlobRef } from '../../src/regions/types.js';
import type { Deadline } from '../../src/regions/budgets.js';
import { captureReady, remoteLiveCode, treeOf, withCores } from '../helpers/publishHelpers.js';
import { fixture } from '../helpers/regionFixtures.js';
import { readWork, writeWork, type PeerFixture } from '../helpers/coreFixture.js';

const T10 = { timeout: 10 * 60_000 };
const PATH = 'src/pricing.py';
const buf = (s: string): Buffer => Buffer.from(s, 'utf8');

let iter = 0;

/** prepareIteration with a fresh fetch; the iteration must be prepared. */
async function prep(p: PeerFixture, materialize: boolean | 'auto' = false): Promise<IterationCtx> {
  const r = await prepareIteration(p.core, ++iter, { materialize, forceFetch: true });
  assert.ok(r.ok, `prepareIteration failed: ${JSON.stringify(r)}`);
  return r.it;
}

/** M15 (the claim-order fixture of test/unit/tieBreak.test.ts): 15 rows; defs a, b, c; rows 3, 4, 8, 9 blank. */
const M15 = (): Buffer => buf(['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'].join('\n') + '\n');

/** The same-tail composition real git merges cleanly (pinned by the probe at the first green run): base with both
 *  peers' audit rows in their own functions — ours' after compute_total's tail row, theirs' after compute_tax's. */
const compose = (): Buffer => {
  const tail = '    return round(total, 2)';
  const rows = fixture('premerge/base.py').toString('utf8').split('\n');
  const t1 = rows.indexOf(tail);
  const t2 = rows.indexOf(tail, t1 + 1);
  return buf([...rows.slice(0, t1 + 1), '    audit("order", total)', ...rows.slice(t1 + 1, t2 + 1), '    audit("tax", total)', ...rows.slice(t2 + 1)].join('\n'));
};

/** The CONFLICTED PATCH records' (guard, first path) pairs — the K4s the placement routing and D9 made. */
const conflictedK4 = (p: PeerFixture): Array<{ guard: string; path: string }> =>
  p.core.holds.nonTerminal().filter((r) => r.kind === 'PATCH' && r.state === 'CONFLICTED')
    .flatMap((r) => r.paths.map((path) => ({ guard: guardName(r.guards[0]!), path })));

test('T-REG-06 apply: the same-tail race composes cleanly, no placement failure, no record', T10, async () => {
  await withCores('p4-placement-apply', { n: 2, files: { [PATH]: fixture('premerge/base.py') } }, async (fx) => {
    const p0 = fx.peers[0]!;
    const ours = fixture('premerge/ours.py').toString('utf8');
    const theirs = fixture('premerge/theirs.py').toString('utf8');
    // The teammate's append to compute_tax lands on the remote first; p0's unpublished append to compute_total
    // (a plain disk write, the daemon-side form) races it at the identical tail boundary.
    await fx.pushTeamChange({ [PATH]: fixture('premerge/theirs.py') });
    await writeWork(p0, PATH, ours);
    await prep(p0);
    fx.advance(10_000);
    const mark = fx.trace.events.length;
    const it = await prep(p0);
    const r = await applyStep(p0.core, it);
    // The apply ran and wrote the composed result: both audit rows stay in their own functions (real git's clean
    // merge; the identity check ran — both sides changed — and passed, so no placement event and no record).
    assert.deepEqual(r.written, [PATH]);
    assert.equal(r.records.length, 0, `no records: ${JSON.stringify(r.records)}`);
    assert.equal((await readWork(p0, PATH))!.toString('utf8'), compose().toString('utf8'), 'the disk holds the composition');
    const ev = fx.trace.since(mark).filter((e): e is Extract<TraceEvent, { kind: 'placement' }> => e.kind === 'placement');
    assert.deepEqual(ev, [], 'no placement events');
    // The apply wrote locally and pushed nothing (INV-ONE-EVENT): the remote's live code is still the team commit.
    const blob = await p0.core.repo.readBlob((await treeOf(p0, await remoteLiveCode(fx, p0))).get(PATH)!.oid);
    assert.equal(blob.toString('utf8'), theirs, 'the remote still holds the team commit');
  });
});

test('T-REG-06 publish: the composed same-tail race publishes whole, OUT is the composition', T10, async () => {
  await withCores('p4-placement-publish', { n: 2, files: { [PATH]: fixture('premerge/base.py'), 'src/other.py': buf('other_0 = 0\n') } }, async (fx) => {
    const p0 = fx.peers[0]!;
    await fx.pushTeamChange({ [PATH]: fixture('premerge/theirs.py') });
    // p0's ready CS covers the premerge path and src/other.py.
    await writeWork(p0, PATH, fixture('premerge/ours.py'));
    await writeWork(p0, 'src/other.py', 'other_1 = 1\n');
    await prep(p0);
    fx.advance(20_000);
    const it = await prep(p0, true);
    await captureReady(p0, it);
    const r = await publishStep(p0.core, await prep(p0));
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    // No conflicted record, no PIN (OQ-23's placement never fired: the identity passed).
    assert.equal(conflictedK4(p0).length, 0);
    assert.equal(p0.core.holds.nonTerminal().filter((x) => x.kind === 'PIN').length, 0);
    // C carries src/other.py and the composed premerge path.
    const map = await treeOf(p0, await remoteLiveCode(fx, p0));
    assert.equal((await p0.core.repo.readBlob(map.get('src/other.py')!.oid)).toString('utf8'), 'other_1 = 1\n');
    assert.equal((await p0.core.repo.readBlob(map.get(PATH)!.oid)).toString('utf8'), compose().toString('utf8'), 'OUT is the composition');
    const ev = fx.trace.events.filter((e): e is Extract<TraceEvent, { kind: 'placement' }> => e.kind === 'placement' && e.use === 'publish');
    assert.deepEqual(ev, [], 'no placement events');
  });
});

test('placement and T0 share one parse of OUT per window (the TableCache reuse)', T10, async () => {
  await withCores('p4-placement-reuse', { n: 2, files: { [PATH]: fixture('premerge/base.py') } }, async (fx) => {
    const p0 = fx.peers[0]!;
    await fx.pushTeamChange({ [PATH]: fixture('premerge/theirs.py') });
    await writeWork(p0, PATH, fixture('premerge/ours.py'));
    await prep(p0);
    fx.advance(20_000);
    const it = await prep(p0, true);
    await captureReady(p0, it);
    // The spy records every table job's blob ref: the OUT blob (the composition) is parsed once — T0's tripwire
    // fills the cache and the placement's (a) identity (the out view) hits it (04 §3.8's reuse), and vice versa.
    const workers = p0.core.regions.deps.workers;
    const orig = workers.run.bind(workers);
    const tableRefs: BlobRef[] = [];
    workers.run = (async (job: RegionJob, priority: WorkerPriority, deadline: Deadline | null) => {
      if (job.kind === 'table') tableRefs.push(job.ref);
      return orig(job, priority, deadline);
    }) as unknown as typeof workers.run;
    const r = await publishStep(p0.core, await prep(p0));
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    const map = await treeOf(p0, await remoteLiveCode(fx, p0));
    const outBlob = map.get(PATH)!.oid;   // OUT[p] = the composed blob
    assert.equal(tableRefs.filter((ref) => ref === outBlob).length, 1, `one parse of the OUT blob: ${JSON.stringify(tableRefs.map(String))}`);
  });
});

test('the T0 slot passes ctx {a, p, csIds} and gets item-2 findings (X7 through the engine)', T10, async () => {
  await withCores('p4-placement-t0ctx', {
    n: 2,
    // Task 2's X7 fixture (the T-REG-09 port test's bytes): lib.py's foo(a, b) → foo(a); orders.py's subtotal
    // updated, checkout's row 14 call (theirs') untouched.
    files: { 'lib.py': fixture('interface/X7/base/lib.py'), 'orders.py': fixture('interface/X7/base/orders.py') },
    // The recording wrap of the region T0 over the claim host (X-15's `ports: (deps) => ({t0Regions: …})`).
    ports: (deps: { regions: { host: RegionHost } }) => ({ t0Regions: recording(regionT0(deps.regions.host)) }),
  }, async (fx) => {
    const p0 = fx.peers[0]!;
    // p0's CS first: foo(a) (the breaking change) + the updated subtotal caller — the CS is captured before the
    // teammate's commit is fetched, so the publish's merge base A stays the original rows and OUT (the CAS
    // re-merge) carries both callers' edits.
    await writeWork(p0, 'lib.py', fixture('interface/X7/ours/lib.py'));
    await writeWork(p0, 'orders.py', fixture('interface/X7/ours/orders.py'));
    await prep(p0);
    fx.advance(20_000);
    const it = await prep(p0, true);
    const pair = await captureReady(p0, it);
    const aTree = (await currentA(p0.core)).aTree;   // the CS's base, read before the teammate's commit lands
    // THEN p1 lands theirs: checkout's new 2-argument call at row 14 (orders.py), lib.py unchanged.
    await fx.pushTeamChange({ 'lib.py': fixture('interface/X7/theirs/lib.py'), 'orders.py': fixture('interface/X7/theirs/orders.py') });
    await prep(p0);      // the fetch reveals the team commit (a foreign first-parent commit moves the anchor)
    fx.advance(90_000);  // the window reopens past the pre-emption spacing (gateB1's direct publish spacing)
    const r = await publishStep(p0.core, await prep(p0));
    // The recorded call carries ctx = {a, p, csIds}.
    const call = recorder.calls.find((c) => c.ctx?.csIds.includes(pair.csId))!;
    assert.ok(call.ctx !== undefined, 'the T0 slot passed ctx');
    assert.deepEqual(Object.keys(call.ctx).sort(), ['a', 'csIds', 'p']);
    assert.equal(call.ctx.a, aTree);
    // The verdict: item 2, the old-arity caller finding attributing to lib.py (pinned at the first green run).
    const v = call.verdict as Extract<T0Verdict, { pass: false }>;
    assert.deepEqual(v, {
      pass: false, paths: ['lib.py'], item: 2,
      findings: [{ check: 2, path: 'orders.py', line: 14, reason: 'incompatible_caller', symbol: { qualname: 'foo', simple: 'foo' } }],
    });
    // One K7 PIN with guard `t0` over the CS's LIVE paths; nothing of the group published.
    const pin = p0.core.holds.nonTerminal().find((x) => x.kind === 'PIN' && x.guards.some((g) => guardName(g) === 't0'));
    assert.ok(pin !== undefined, 'one K7 PIN with guard t0');
    assert.deepEqual([...pin.paths].sort(), ['lib.py', 'orders.py']);
    assert.equal(r.k7.length, 1);
    const map = await treeOf(p0, await remoteLiveCode(fx, p0));
    assert.equal((await p0.core.repo.readBlob(map.get('lib.py')!.oid)).toString('utf8'), fixture('interface/X7/theirs/lib.py').toString('utf8'), 'lib.py is unchanged on the remote');
  });
});

test('apply binds the grammar hooks: an EOF-append race concats with TIP\'s block first and 2 blank rows, a duplicate label takes TIP', T10, async () => {
  await withCores('p4-placement-d9', { n: 2, files: { 'src/m.py': M15() } }, async (fx) => {
    const p0 = fx.peers[0]!;
    for (const p of fx.peers) p.core.config.merge.insertionMerge.push('src/*.py');   // D9 (a) needs the path configured
    // Race 1: two different top-level defs appended at EOF → D9's insertion-concat: TIP's block first, then the
    // separator's blank rows (the need; no trailing or leading blanks on either side), then LOCAL's block.
    await fx.pushTeamChange({ 'src/m.py': buf(M15().toString('utf8') + 'def second():\n    return 1\n') });
    await writeWork(p0, 'src/m.py', buf(M15().toString('utf8') + 'def first():\n    return 0\n'));
    await prep(p0);
    fx.advance(10_000);
    await applyStep(p0.core, await prep(p0));
    assert.equal((await readWork(p0, 'src/m.py'))!.toString('utf8'), M15().toString('utf8') + 'def second():\n    return 1\n\n\ndef first():\n    return 0\n', 'the concat form with TIP\'s block first and exactly 2 blank rows');
    assert.equal(conflictedK4(p0).length, 0, 'no record for a concat');
    // Race 2: two `def dup` bodies → the label count above max(TIP, local) → not qualified → TAKE_TIP + K4.
    await fx.pushTeamChange({ 'src/m.py': buf(M15().toString('utf8') + 'def dup():\n    return 1\n') });
    await writeWork(p0, 'src/m.py', buf(M15().toString('utf8') + 'def dup():\n    return 2\n'));
    await prep(p0);
    fx.advance(10_000);
    await applyStep(p0.core, await prep(p0));
    assert.equal((await readWork(p0, 'src/m.py'))!.toString('utf8'), M15().toString('utf8') + 'def dup():\n    return 1\n', 'the disk holds TIP');
    assert.equal(conflictedK4(p0).length, 1, 'the K4 record for the unqualified candidate');
  });
});

// ---- the T0 recorder (the recorded calls and verdicts; X7) ------------------------------------------------------------

interface RecordedCall { tip: Oid; out: Oid; paths: readonly string[]; ctx?: T0Ctx; verdict: T0Verdict }

const recorder: { calls: RecordedCall[] } = { calls: [] };

/** A recording wrap of the region T0 port (the calls' args and verdicts). */
function recording(port: T0RegionsPort): T0RegionsPort {
  return {
    async check(repo: GitRepo, tip: Oid, out: Oid, paths: readonly string[], ctx?: T0Ctx): Promise<T0Verdict> {
      const v = await port.check(repo, tip, out, paths, ctx);
      recorder.calls.push({ tip, out, paths, ctx, verdict: v });
      return v;
    },
  };
}

// F4-86 (t15-t16#5): a placement failure on a path the rc-1 loop already CONCATed takes TIP's entry on disk and in
// OUT (04 §3.8: a failed path takes "TIP's entry … on disk and in OUT"), never the same CONCAT again. The race: TIP
// appends `def second()` at EOF; the local side appends an indented row continuing `def c()`. D9 concatenates
// (TIP's block, 2 blank rows, LOCAL's block — the tripwire passes), but in OUT the local row lands inside `second`:
// sub-check (a) fails the path (label c → second).
const SECOND = 'def second():\n    return 1\n';
const EXTRA = '    extra = 1\n';
test('apply: a placement failure on a D9 CONCAT path takes TIP on disk with a K4 record (F4-86)', T10, async () => {
  await withCores('p4-placement-concat-fail-apply', { n: 2, files: { 'src/m.py': M15() } }, async (fx) => {
    const p0 = fx.peers[0]!;
    for (const p of fx.peers) p.core.config.merge.insertionMerge.push('src/*.py');
    await fx.pushTeamChange({ 'src/m.py': buf(M15().toString('utf8') + SECOND) });
    await writeWork(p0, 'src/m.py', buf(M15().toString('utf8') + EXTRA));
    await prep(p0);
    fx.advance(10_000);
    const mark = fx.trace.events.length;
    await applyStep(p0.core, await prep(p0));
    const ev = fx.trace.since(mark).filter((e): e is Extract<TraceEvent, { kind: 'placement' }> => e.kind === 'placement');
    assert.deepEqual(ev.map((e) => [e.path, e.sub]), [['src/m.py', 'a']], 'precondition: the identity check failed the CONCAT path');
    assert.equal((await readWork(p0, 'src/m.py'))!.toString('utf8'), M15().toString('utf8') + SECOND, 'the disk holds TIP');
    assert.deepEqual(conflictedK4(p0).map((r) => r.path), ['src/m.py'], 'the K4 record holds the local side');
  });
});

test('publish: a placement failure on a D9 CONCAT path publishes TIP\'s entry in OUT with a K4 record (F4-86)', T10, async () => {
  await withCores('p4-placement-concat-fail-publish', { n: 2, files: { 'src/m.py': M15(), 'src/other.py': buf('other_0 = 0\n') } }, async (fx) => {
    const p0 = fx.peers[0]!;
    for (const p of fx.peers) p.core.config.merge.insertionMerge.push('src/*.py');
    await writeWork(p0, 'src/m.py', buf(M15().toString('utf8') + EXTRA));
    await writeWork(p0, 'src/other.py', 'other_1 = 1\n');
    await prep(p0);
    fx.advance(20_000);
    await captureReady(p0, await prep(p0, true));
    await fx.pushTeamChange({ 'src/m.py': buf(M15().toString('utf8') + SECOND) });
    await prep(p0);       // the fetch reveals the team commit
    fx.advance(90_000);   // the window reopens past the pre-emption spacing (gateB1's direct publish spacing)
    const mark = fx.trace.events.length;
    const r = await publishStep(p0.core, await prep(p0));
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    const ev = fx.trace.since(mark).filter((e): e is Extract<TraceEvent, { kind: 'placement' }> => e.kind === 'placement' && e.use === 'publish');
    assert.deepEqual(ev.map((e) => [e.path, e.sub]), [['src/m.py', 'a']], 'precondition: the identity check failed the CONCAT path');
    const map = await treeOf(p0, await remoteLiveCode(fx, p0));
    assert.equal((await p0.core.repo.readBlob(map.get('src/m.py')!.oid)).toString('utf8'), M15().toString('utf8') + SECOND, 'OUT carries TIP\'s entry');
    assert.equal((await p0.core.repo.readBlob(map.get('src/other.py')!.oid)).toString('utf8'), 'other_1 = 1\n', 'the rest of the group published');
    assert.deepEqual(conflictedK4(p0).map((x) => x.path), ['src/m.py'], 'the K4 record holds the local side');
  });
});

// F4-87 (t15-t16#6): a language whose grammar is not available is grammarless (04 §6: "Language [is] treated as
// grammarless (path class 5/6)"), so without the insertionMerge glob an EOF-append race is not concatenated (D9 (b)):
// TAKE_TIP and a K4 record. Race 1 is the control (the grammar is available: D9 concatenates); in race 2 only the
// pool's availability says C# is unavailable.
test('apply: a C# EOF-append race with the C# grammar unavailable and no insertionMerge glob takes TIP + K4 (F4-87)', T10, async () => {
  const CS = 'src/A.cs';
  const base = 'class A\n{\n    void M() { }\n}\n';
  await withCores('p4-placement-grammar-unavailable', { n: 2, files: { [CS]: buf(base) } }, async (fx) => {
    const p0 = fx.peers[0]!;
    // Race 1 (control): C# has its grammar → D9 (b) holds without a glob → CONCAT, no record.
    // One-row classes: merge-file finds no common row inside the two appended blocks.
    await fx.pushTeamChange({ [CS]: buf(`${base}class B { }\n`) });
    await writeWork(p0, CS, `${base}class C { }\n`);
    await prep(p0);
    fx.advance(10_000);
    await applyStep(p0.core, await prep(p0));
    const merged = (await readWork(p0, CS))!.toString('utf8');
    assert.ok(merged.includes('class B') && merged.includes('class C'), `precondition: the available grammar concatenates: ${JSON.stringify(merged)}`);
    assert.equal(conflictedK4(p0).length, 0, 'precondition: no record for a concat');
    // Race 2: the pool reports C# unavailable → grammarless → no glob → TAKE_TIP + K4.
    const workers = p0.core.regions.deps.workers;
    const avail = workers.availability.bind(workers);
    workers.availability = () => new Map([...avail()].map(([l, v]) => [l, l === 'c_sharp' ? 'unavailable' as const : v]));
    fx.advance(10_000);
    await prep(p0);
    const tipNow = (await treeOf(p0, await remoteLiveCode(fx, p0))).get(CS)!.oid;
    const tipText = (await p0.core.repo.readBlob(tipNow)).toString('utf8');
    await fx.pushTeamChange({ [CS]: buf(`${tipText}class D { }\n`) });
    await writeWork(p0, CS, `${merged}class E { }\n`);
    await prep(p0);
    fx.advance(10_000);
    await applyStep(p0.core, await prep(p0));
    assert.equal((await readWork(p0, CS))!.toString('utf8'), `${tipText}class D { }\n`, 'the disk holds TIP (no concat)');
    assert.deepEqual(conflictedK4(p0).map((r) => r.path), [CS], 'the K4 record holds the local side');
  });
});
