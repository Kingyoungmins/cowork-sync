// Task 15's D8 step 4 integration test (03-data §6 "TIP breached the holder's earlier claim", R4-49) plus the
// O-OFFDISK claim-breach exception (11 §3.4's "except a claim-breach path pin", R4-58). The scenario: p0 holds
// HELD k0 on src/m.py (claimBoard's landClaim, contract addition 2), its unpublished edit of row 6 races Plan 3's
// team writer (the non-conforming teammate — no B1, no placement, so the breach can land at all, I-DAT-13's
// shape) pushing a different row 6; p0's apply runs conflict() with the bound tie-break → 'breach' → TAKE_TIP
// with breach: true: the disk holds TIP's blob, one CONFLICTED record born `conflict` with the composed guard
// `claim-breach` (R4-47's add), OFF_DISK after the write; the next MASK's P[src/m.py] is A[src/m.py] (MASK step
// 4 pins the path); the breach sink got one hit carrying the record's id (X-28), one daemon-log line, one
// `breach` trace event, and the apply's report has no breach field (DAT-44, B2-06, R4-51). The oracle half runs
// Plan 3's oracleOffDisk over the run's own trace through a forked SimContext (its own judgment cursor): the
// run passes with the composed OFF_DISK record; stripping the guard by a plant (a test-side registry commit,
// Plan 3's plantRegistry form) — an OFF_DISK revert PATCH without `claim-breach` that still changes P — fails
// it. Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep } from '../../src/engine/apply.js';
import { prepareIteration, type EngineCore } from '../../src/engine/core.js';
import { maskStep } from '../../src/engine/holdSteps.js';
import { guardName, makeGuard, type HoldRecord } from '../../src/holds/record.js';
import type { BreachHit } from '../../src/claims/types.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { realRandom } from '../../src/ports/random.js';
import { GitRepo } from '../../src/git/repo.js';
import { landClaim } from '../helpers/claimBoard.js';
import { withEngines, type EngineFixture } from '../helpers/engineFixture.js';
import { readWork, writeWork, type PeerFixture } from '../helpers/coreFixture.js';
import { LogRecorder, prep, remoteLiveCode, stateA, treeOf } from '../helpers/publishHelpers.js';
import type { Oid } from '../../src/git/oid.js';
import { fresh } from '../helpers/holdsOracleScript.js';
import { oracleOffDisk, plantRegistry } from '../sim/oraclesHolds.js';
import { TraceRecorder } from '../sim/traceRecorder.js';
import type { PeerClone } from '../sim/peers.js';
import type { SimContext } from '../sim/harness.js';
import { testRunner } from '../helpers/tmp.js';

const T10 = { timeout: 10 * 60_000 };
const M = 'src/m.py';
const H = 'a'.repeat(32);   // p0's claim-holder seat id

/** M15's shape (test/unit/tieBreak.test.ts): 15 rows — def a rows 1–2, def b rows 5–7, def c rows 10–15. */
const ROWS = ['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'];
const M15 = (): Buffer => Buffer.from(ROWS.join('\n') + '\n', 'utf8');
/** `base` with one row replaced — the pushes cumulate (each push's bytes carry the earlier edits). */
const setRow = (base: Buffer, row: number, text: string): Buffer => {
  const parts = base.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  parts[row - 1] = text;
  return Buffer.from(parts.join('\n') + '\n', 'utf8');
};

/** The breach-port spy (deps.regions.breach) and the daemon-log recorder (deps.log), both read at call time. */
interface Spy { hits: BreachHit[]; calls: number }
function watch(p: PeerFixture): Spy {
  const s: Spy = { hits: [], calls: 0 };
  (p.core.deps.regions as unknown as { breach: { onBreach: (hits: readonly BreachHit[]) => void } }).breach = {
    onBreach: (hits) => { s.calls += 1; s.hits.push(...hits); },
  };
  p.core.deps.log = new LogRecorder();
  return s;
}

const conflictedK4 = (p: PeerFixture): HoldRecord[] =>
  p.core.holds.nonTerminal().filter((r) => r.kind === 'PATCH' && r.state === 'CONFLICTED');

/** The D8 step 4 scenario's steps, shared by both tests: the claim, the racing team push and the unpublished
 *  local edit, then the apply. Returns the team commit the walk reported (p1's C). */
async function d8Steps(fx: EngineFixture, spy: Spy): Promise<{ k0: string; teamC: string }> {
  const p0 = fx.peers[0]!;
  const k0 = await landClaim(fx, 0, { seat: H, path: M, ranges: [[6, 6]] });
  const base = M15();
  await fx.pushTeamChange({ [M]: setRow(base, 6, '    y = x + 2') });
  const teamC = await remoteLiveCode(fx, p0);
  await writeWork(p0, M, setRow(base, 6, '    y = x + 3'));
  await prep(p0);
  fx.advance(10_000);
  const it = await prep(p0, true);
  await applyStep(p0.core, it);
  assert.equal(spy.calls, 1, `one onBreach call: ${JSON.stringify(spy.calls)}`);
  return { k0, teamC };
}

/** The forked SimContext Plan 3's oracles judge over an engine-fixture run: peers from the fixture, the run's
 *  own TraceRecorder (every event the core steps emitted), a scratch git runner (the oracles' own runner, never
 *  the engines'), a null random. The oracle state is per-WeakMap, so each fork judges from scratch. */
function simCtxOf(fx: EngineFixture): SimContext {
  return {
    root: fx.root, remote: fx.remote,
    peers: fx.peers.map((p) => p.clone) as PeerClone[],
    git: testRunner(), random: realRandom,
    clocks: new Map(fx.peers.map((p) => [p.name, p.clock])), scheduler: fx.scheduler, opLog: [],
    seed: 'claim-breach', engines: [], trace: fx.trace as unknown as TraceRecorder,
    phase: 'ops', quiescence: null,
  };
}

test('D8 step 4: TIP changing rows inside the holder\u2019s earlier claim', T10, async () => {
  await withEngines('p4-claim-breach', { n: 2, files: { [M]: M15() } }, async (fx) => {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const spy = watch(p0);
    const { k0, teamC } = await d8Steps(fx, spy);
    // The disk holds TIP's blob (the verdict's TAKE_TIP): p0's working file, byte for byte (F4-89: the remote's live
    // code is the team commit whatever p0's disk holds); the remote still holds the team commit.
    const tipBlob = (await treeOf(p0, teamC as Oid)).get(M)!.oid;
    assert.deepEqual(await readWork(p0, M), await p0.core.repo.readBlob(tipBlob), 'p0\'s disk holds TIP\'s blob');
    assert.equal((await remoteLiveCode(fx, p0)), teamC);
    // One CONFLICTED record: born `conflict`, the composed `claim-breach` added (R4-49's guards).
    const rec = conflictedK4(p0).find((x) => x.paths.includes(M));
    assert.ok(rec !== undefined, `a CONFLICTED record on ${M}: ${JSON.stringify(conflictedK4(p0).map((x) => x.paths))}`);
    assert.deepEqual(rec.guards.map(guardName), ['conflict', 'claim-breach']);
    // OFF_DISK after the write (the write displaced the record's residence).
    assert.equal(rec.residence, 'OFF_DISK', JSON.stringify(rec.residence));
    // MASK step 4 pins the path: the next MASK's P[src/m.py] is A[src/m.py].
    fx.advance(6_000);
    await maskStep(p0.core, await prep(p0, true));
    const a = await stateA(p0);
    assert.equal(p0.core.sPub?.entries.get(M)?.oid, a.get(M)?.oid, 'P[src/m.py] = A[src/m.py]');
    // The breach sink's one hit, carrying the K4 record's id (X-28), one daemon-log line, one trace event.
    assert.deepEqual(spy.hits, [{ claimId: k0, holder: { peer: p0.core.peerId, seat: H }, commit: teamC, path: M, baseMove: false, holdId: rec.id }]);
    const log = p0.core.deps.log as LogRecorder;
    const lines = log.lines.filter((l) => l.code === 'CLAIM_BREACH_HIT');
    assert.equal(lines.length, 1, `one log line: ${JSON.stringify(log.lines.map((l) => l.code))}`);
    const ev = fx.trace.ofKind('breach');
    assert.equal(ev.length, 1, `one breach event: ${JSON.stringify(ev.length)}`);
    assert.deepEqual({ claim: ev[0]!.claim, commit: ev[0]!.commit, path: ev[0]!.path, baseMove: ev[0]!.baseMove }, { claim: k0, commit: teamC, path: M, baseMove: false });
    // The apply's report has no breach field (DAT-44, R4-51: the sink is the only route).
    const mark = fx.trace.events.length;
    await writeWork(p0, M, setRow(M15(), 6, '    y = x + 4'));
    await prep(p0);
    fx.advance(10_000);
    const r = await applyStep(p0.core, await prep(p0, true));
    assert.ok(!('breach' in r), 'no breach field on the apply report');
    assert.ok(fx.trace.since(mark).every((e: TraceEvent) => e.kind !== 'breach'));
  });
});

test('O-OFFDISK\u2019s claim-breach exception', T10, async () => {
  await withEngines('p4-claim-breach-oracle', { n: 2, files: { [M]: M15() } }, async (fx) => {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const spy = watch(p0);
    const { k0 } = await d8Steps(fx, spy);
    const breachId = spy.hits[0]!.holdId;
    assert.ok(breachId !== null, 'the hit carries the K4 record\u2019s id');
    // The MASK step 4 pin's own mask event (the OFF_DISK record explaining src/m.py).
    fx.advance(6_000);
    await maskStep(p0.core, await prep(p0, true));
    // Positive: Plan 3's oracle, with the amended clause, passes over the run's own trace (the OFF_DISK
    // CONFLICTED record carrying `claim-breach` explains src/m.py).
    const ctx = simCtxOf(fx);
    const pos = await fresh(() => oracleOffDisk(), ctx);
    assert.equal(pos, null, `O-OFFDISK passes: ${JSON.stringify(pos)}`);
    // Negative: the same record replanted as an OFF_DISK PARKED `revert` PATCH — an OFF_DISK record without
    // `claim-breach` whose P-influence (the earlier mask event's pin of src/m.py) persists — fails it.
    await plantRegistry(ctx, 0, breachId, (r) => ({ ...r, state: 'PARKED', guards: [makeGuard('revert')] }));
    const neg = await fresh(() => oracleOffDisk(), ctx);
    assert.ok(neg !== null, `the stripped record fails O-OFFDISK: ${JSON.stringify(neg)}`);
    assert.ok(k0.length > 0);
  });
});

// F4-88 (t15-t16#7): a breach on a path whose local side carries restore-marker rows (no record holds them: the
// K4 goes through k4OverMarkerFile, R3-EF4-15) composes `claim-breach` on the K4 record like the plain branch, and
// the hit carries that record's id (X-28).
test('D8 step 4 on a marker file: the K4 over the marker file carries claim-breach (F4-88)', T10, async () => {
  await withEngines('p4-claim-breach-markers', { n: 2, files: { [M]: M15() } }, async (fx) => {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const spy = watch(p0);
    const k0 = await landClaim(fx, 0, { seat: H, path: M, ranges: [[6, 6]] });
    await fx.pushTeamChange({ [M]: setRow(M15(), 6, '    y = x + 2') });
    const marked = M15().toString('utf8').replace('    y = x + 1\n',
      '<<<<<<< cowork:disk\n    y = x + 3\n||||||| cowork:base\n    y = x + 1\n=======\n    y = x + 9\n>>>>>>> cowork:held\n');
    await writeWork(p0, M, marked);
    await prep(p0);
    fx.advance(10_000);
    await applyStep(p0.core, await prep(p0, true));
    const recs = conflictedK4(p0).filter((x) => x.paths.includes(M) && !p0.core.holds.isCompanion(x.id));
    assert.equal(recs.length, 1, `one K4 record on ${M}: ${JSON.stringify(conflictedK4(p0).map((x) => [x.id, x.guards.map(guardName)]))}`);
    assert.deepEqual(recs[0]!.guards.map(guardName), ['conflict', 'claim-breach'], 'the marker branch composes claim-breach');
    assert.equal(spy.calls, 1, 'one onBreach call');
    assert.deepEqual(spy.hits.map((h) => [h.claimId, h.holdId]), [[k0, recs[0]!.id]], 'the hit carries the K4 record\'s id');
  });
});
