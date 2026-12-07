// The revert prediction's integration cells (05 REV step 6; R4-46, TC-F10-08/-09/-14/-15): the result buffers
// stand in for Plan 3 Task 17's revertInverse() (Cross-plan C-2, X-09) — Plan 7's verb is the production caller.
// BUSY is the F10 precondition and predictRevert builds it itself (A = TIP on every result path).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { predictRevert } from '../../src/claims/revertPredict.js';
import { GateTipError } from '../../src/claims/gate.js';
import { predictRevertStep } from '../../src/engine/claimsStep.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import { hashRouteC } from '../../src/data/blobRoutes.js';
import { landClaim } from '../helpers/claimBoard.js';
import { looseObjectCount } from '../helpers/regionAsserts.js';
import { prep, withCores, wrapGit } from '../helpers/publishHelpers.js';

const T10 = { timeout: 10 * 60_000 };
const P = 'src/p.py';
const T1 = 'b'.repeat(32);
const FILES: Record<string, Buffer> = { [P]: Buffer.from(Array.from({ length: 60 }, (_, i) => `p_${i} = ${i}`).join('\n') + '\n') };
const py = (): string => FILES[P]!.toString('utf8');
/** A result editing the claimed rows (10–12). */
const touchBuf = (): Buffer => Buffer.from(py().replace('p_10 = 10', 'p_10 = 1000').replace('p_11 = 11', 'p_11 = 1001').replace('p_12 = 12', 'p_12 = 1002'), 'utf8');
/** A result editing an unclaimed row. */
const farBuf = (): Buffer => Buffer.from(py().replace('p_30 = 30', 'p_30 = 3000'), 'utf8');
/** A result whose bytes carry conflict markers (the check-1 trigger), still on an unclaimed row. */
const markerBuf = (): Buffer => Buffer.from(py().replace('p_30 = 30', '<<<<<<< HEAD\np_30 = 3000'), 'utf8');

test('TC-F10-08/-09: wouldHold names the touched claim over the synthetic human CS; an unrelated result holds nothing; a deletion degrades whole (R1-127, 2X-04, T-REG-19)', T10, async () => {
  await withCores('rvp-touch', { n: 2, files: FILES }, async (fx) => {
    const p0 = fx.peers[0]!;
    const heldId = await landClaim(fx, 1, { seat: T1, path: P, ranges: [[10, 12]] });
    await prep(p0);
    const tip = p0.core.leasedFold!.tip;
    const r1 = await predictRevertStep(p0.core, new Map([[P, touchBuf()]]), tip);
    assert.equal(r1.wouldHold.length, 1, JSON.stringify(r1.wouldHold));
    assert.equal(r1.wouldHold[0]!.claimId, heldId);
    assert.equal(r1.wouldHold[0]!.csId, `${p0.core.peerId}/human/0`, 'the synthetic human CS of this PC');
    assert.equal(r1.wouldHold[0]!.reason, 'base-overlap');
    assert.deepEqual(r1.wouldHold[0]!.holder, { peer: p1PeerId(fx), seat: T1 });
    assert.deepEqual(r1.wouldBreak, []);
    const r2 = await predictRevertStep(p0.core, new Map([[P, farBuf()]]), tip);
    assert.deepEqual(r2.wouldHold, [], 'an unclaimed edit holds nothing');
    assert.deepEqual(r2.wouldBreak, []);
    const r3 = await predictRevertStep(p0.core, new Map([[P, 'ABSENT' as const]]), tip);
    assert.equal(r3.wouldHold.length >= 1, true, `the deletion degrades whole-file against the claim: ${JSON.stringify(r3.wouldHold)}`);
    assert.deepEqual(r3.wouldBreak, [], 'the size part is a checkpoint-only half (editCheck.ts): a predict-mode preview reports no size entries');
  });
});

test('TC-F10-15 verdict half: a preview runs no merge and wouldBreak reports the check entries (F-03, 2X-02)', T10, async () => {
  await withCores('rvp-nomerge', { n: 2, files: FILES }, async (fx) => {
    const p0 = fx.peers[0]!;
    await prep(p0);
    const tip = p0.core.leasedFold!.tip;
    let merges = 0;
    const restore = wrapGit(p0, async (args, _opts, inner) => {
      if (args[0] === 'merge-file' || args[0] === 'merge-tree') merges += 1;
      return inner(args, _opts);
    });
    const r = await predictRevertStep(p0.core, new Map([[P, markerBuf()]]), tip);
    restore();
    assert.equal(merges, 0, 'no merge-file and no merge-tree during the call (M\' IS the result buffer)');
    assert.equal(r.wouldBreak.length, 1, JSON.stringify(r.wouldBreak));
    assert.equal(r.wouldBreak[0]!.path, P);
    assert.equal(r.wouldBreak[0]!.reason, 'conflict_markers', 'the check-1 marker row of M\'');
    assert.deepEqual(r.wouldHold, []);
  });
});

test('Engine.predictRevert delegates to predictRevertStep at the leased tip; a foreign tip rejects with GateTipError (B-8, contract additions 1 and 4)', T10, async () => {
  await withCores('rvp-delegate', { n: 2, files: FILES }, async (fx) => {
    const p0 = fx.peers[0]!;
    await prep(p0);
    const tip = p0.core.leasedFold!.tip;
    const results = new Map([[P, touchBuf()]]);
    const viaStep = await predictRevertStep(p0.core, results, tip);
    const viaHost = await predictRevert(claimHostOf(p0.core), results, tip);
    assert.deepEqual(viaStep, viaHost, 'the step is the body of the engine entry (R4-46)');
    const other = await p0.core.repo.resolve(`${tip}^`);
    assert.ok(other !== null && other !== tip);
    await assert.rejects(predictRevertStep(p0.core, results, other!), GateTipError);
    await assert.rejects(predictRevert(claimHostOf(p0.core), results, other!), GateTipError);
  });
});

test('TC-F10-14 verdict half: a preview writes nothing and keeps nothing (R2-M07, REG-35/36 F10 clauses)', T10, async () => {
  await withCores('rvp-keeps', { n: 2, files: FILES }, async (fx) => {
    const p0 = fx.peers[0]!;
    await landClaim(fx, 1, { seat: T1, path: P, ranges: [[10, 12]] });
    await prep(p0);
    const tip = p0.core.leasedFold!.tip;
    const core = p0.core;
    const head = core.holds.head();
    const outbox = JSON.parse(JSON.stringify(core.outbox.toJson())) as unknown;
    const stateRef = await core.repo.resolve(core.refs.state);
    const loose = await looseObjectCount(core.deps.paths.gitDir);
    const events = fx.trace.events.length;
    const size = core.regions.deps.snapshots.size;
    const r = await predictRevertStep(core, new Map([[P, touchBuf()]]), tip);
    assert.equal(r.wouldHold.length, 1, 'the run is a real block, so the nothing-written half is proven');
    assert.equal(core.regions.deps.snapshots.size, size, 'the buffers are released');
    assert.equal(core.holds.head(), head);
    assert.deepEqual(JSON.parse(JSON.stringify(core.outbox.toJson())), outbox);
    assert.equal(await core.repo.resolve(core.refs.state), stateRef);
    assert.equal(await looseObjectCount(core.deps.paths.gitDir), loose);
    assert.equal(fx.trace.events.length, events, 'no gate or edit_check trace event');
    assert.equal(fx.trace.events.slice(events).some((e) => e.kind === 'gate' || e.kind === 'edit_check'), false);
    const oid = await hashRouteC(core.repo, touchBuf(), false);
    assert.equal(await core.repo.hasObject(oid, 'blob'), false, `the buffer's oid is ${oid} and no object carries it`);
  });
});

/** The peer id of peer 1 (the claim holder's display peer id; the fixture's peer ids are the engine's). */
function p1PeerId(fx: Parameters<Parameters<typeof withCores>[2]>[0]): string {
  return fx.peers[1]!.core.peerId;
}
