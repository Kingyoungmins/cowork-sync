// The B1 gate over the real gate binding (Plan 4 Task 12; plan 2554–2577): each peer's own regionGate —
// claimGateHost over its RegionHost view — injected through CoreOptions.ports's function form (R4-77, X-15),
// claims landed through claimBoard's landClaim/landRelease (contract addition 2, Task 14's EMIT stand-in). A
// hook-free seat rewrite of a held function is K3-held whole before P (T-REG-12), another PC's human edit is K6
// (T-REG-12), two holder seats give one PIN with one claim guard per claim, earliest first (R4-74), the report
// names every PIN (claimPins, X-28), the released claim lets one commit carry the group (05 I2), and a leased
// tip that moved under the fold fails closed (contract addition 1, R4-37). Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { claimGateHost, regionGate } from '../../src/claims/gate.js';
import { newClaimId } from '../../src/claims/store.js';
import type { RegionHost } from '../../src/claims/host.js';
import { applyStep } from '../../src/engine/apply.js';
import type { IterationCtx } from '../../src/engine/core.js';
import { captureStep, queueSignal } from '../../src/engine/csStep.js';
import { recordStep } from '../../src/engine/holdSteps.js';
import { publishPending, publishStep, type ClaimPinEntry, type PublishReport } from '../../src/engine/publish.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import type { ClaimGrant } from '../../src/board/fold.js';
import { parseOpLine } from '../../src/board/ops.js';
import { guardName, type HoldRecord } from '../../src/holds/record.js';
import type { PublishGatePort } from '../../src/holds/ports.js';
import { landClaim, landRelease } from '../helpers/claimBoard.js';
import { prep, failedResult, pushCalls, remoteLiveCode, setMutants, treeOf, withCores, wrapGit } from '../helpers/publishHelpers.js';
import { fixture } from '../helpers/regionFixtures.js';
import { readWork, writeWork, type CoreFixture, type PeerFixture } from '../helpers/coreFixture.js';
import { boardsSince, holdOpsSince, remoteTip } from '../helpers/mirrorFixture.js';
import { readBoardCommit } from '../../src/board/boardCommit.js';

const T10 = { timeout: 10 * 60_000 };
const S0 = 'a'.repeat(32);   // peer 0's seat id (the 32-hex segment its seat CS spells; the holder seat of nothing)
const T1 = 'b'.repeat(32);   // peer 1's seat (the first claim holder)
const U1 = 'c'.repeat(32);   // peer 2's seat (the second holder)
const S2 = 'd'.repeat(32);   // peer 0's sibling seat (the later one in T-REG-18/TC-REG-07)
const V1 = 'e'.repeat(32);   // peer 1's grantee seat (T-REG-19)
const P = 'p.py';
/** 60 rows `p_<i> = <i>`, row 11 is `p_10 = 10`, row 31 is `p_30 = 30`. */
const py = (tag = ''): string => `${Array.from({ length: 60 }, (_, i) => `p_${i} = ${i}${tag === '' || i === 10 ? tag : ''}`).join('\n')}\n`;
const FILES: Record<string, Buffer> = {
  'README.md': Buffer.from('# gate B1 fixture\n'),
  'p.py': Buffer.from(py()),
  'pricing.py': Buffer.from('pricing_0 = 0\n'),
  'orders.py': Buffer.from('orders_0 = 0\n'),
  'reports.py': Buffer.from('reports_0 = 0\n'),
};

let tool = 0;

/** This peer's own gate binding: regionGate over the view its RegionHost carries at call time (R4-77, X-15). */
const ownGate = (host: RegionHost): PublishGatePort => {
  const port = (): PublishGatePort => regionGate(claimGateHost(host.get()));
  return {
    gate: async (repo, tip, A, R, paths, csIds) => port().gate(repo, tip, A, R, paths, csIds),
    claimStillBlocks: async (r) => port().claimStillBlocks(r),
  };
};

const PORTS = (deps: { regions: { host: RegionHost } }): { gate: PublishGatePort } => ({ gate: ownGate(deps.regions.host) });

/** One publishStep in an open governor window. */
async function publish(fx: CoreFixture, p: PeerFixture): Promise<PublishReport> {
  fx.advance(6_000);
  return publishStep(p.core, await prep(p));
}

/** A human edit closed by its 20 s quiet period and captured. */
async function humanEdit(fx: CoreFixture, p: PeerFixture, files: Record<string, string>): Promise<string[]> {
  for (const [path, text] of Object.entries(files)) await writeWork(p, path, text);
  await prep(p);
  fx.advance(20_000);
  const it = await prep(p, true);
  return (await captureStep(p.core, it)).captured;
}

/** A hook-free seat write (a plain disk write, the daemon-side form) closed with `stop` and captured. */
async function seatEdit(fx: CoreFixture, p: PeerFixture, seat: string, files: Record<string, string>): Promise<string[]> {
  for (const [path, text] of Object.entries(files)) await writeWork(p, path, text);
  queueSignal(p.core, { kind: 'effect', seat, agent: null, toolUseId: `toolu_${++tool}`, paths: Object.keys(files), turnOrigin: 'prompt' });
  await prep(p);
  queueSignal(p.core, { kind: 'stop', seat });
  fx.advance(20_000);
  const it = await prep(p, true);
  return (await captureStep(p.core, it)).captured;
}

/** The one claim PIN of this window's report (the only kind the B1 slot makes). */
const pinOf = (r: PublishReport): ClaimPinEntry => {
  assert.ok(r.claimPins !== undefined && r.claimPins.length === 1, `one claimPins entry: ${JSON.stringify(r)}`);
  return r.claimPins[0]!;
};

/** Every non-terminal PIN record carrying a claim guard (the K3/K6 records the B1 slot made). */
const claimPinsOf = (p: PeerFixture): HoldRecord[] => p.core.holds.nonTerminal().filter((r) => r.kind === 'PIN' && r.guards.some((g) => guardName(g) === 'claim'));

test('T-REG-12: a hook-free seat rewrite of a held function is held whole as one K3 PIN before P; nothing reaches the live ref; a repeat block attaches to the same record (HLD-07)', T10, async () => {
  await withCores('gateb1-k3', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const p1 = fx.peers[1]!;
    const tip0 = await remoteLiveCode(fx, p0);
    const claimId = await landClaim(fx, 1, { seat: T1, path: P, ranges: [[11, 11]] });
    const cs = await seatEdit(fx, p0, S0, { [P]: py(' # seat').replace('p_10 = 10', 'p_10 = 100') });
    assert.equal(cs.length, 1);
    const board0 = await remoteTip(fx, p0);
    const it = await prep(p0);
    const r = await publish(fx, p0);
    assert.equal(r.c, null, 'the group is held, nothing composed for it');
    const pin = pinOf(r);
    assert.equal(pin.kind, 'K3');
    assert.deepEqual(pin.claimIds, [claimId]);
    assert.deepEqual(pin.holders, [{ peer: p1.core.peerId, seat: T1 }]);
    assert.deepEqual(pin.csIds, cs);
    assert.equal(pin.detail?.blocked[0]?.reason, 'base-overlap');
    const rec = p0.core.holds.get(pin.holdId)!;
    assert.deepEqual(rec.guards.map((g) => g.name), [`claim:${claimId}`]);
    const R = await p0.core.repo.readTreeMap(p0.core.view!.ready.find((x) => x.csId === cs[0])!.R);
    assert.ok('h1' in rec.blobs);
    assert.equal(rec.blobs.h0[P], it.A.get(P)!.oid, 'H0 = A');
    assert.equal(rec.blobs.h1[P], R.get(P)!.oid, 'H1 = R over the rebased ready tree');
    assert.equal((await readWork(p0, P))!.includes('p_10 = 100'), true, 'the disk keeps the seat write');
    assert.equal(await remoteLiveCode(fx, p0), tip0, 'nothing reached the remote live ref');
    // The claim still stands, so the next window's gate blocks again — the same record (HLD-07): no second
    // record, no rev bump, and the report makes no new PIN entry (the paths are already held by the record).
    const rev1 = rec.rev;
    fx.advance(90_000);
    const r2 = await publishStep(p0.core, await prep(p0));
    assert.deepEqual(r2.claimPins, [], 'no new PIN entry for the repeat block');
    assert.equal(p0.core.holds.get(pin.holdId)!.rev, rev1, 'the record is untouched (HLD-07)');
    assert.equal(claimPinsOf(p0).length, 1, 'no second record');
    assert.equal(await remoteLiveCode(fx, p0), tip0, 'nothing reached the remote live ref');
    // The record's hold op reached the board (with the first window's push, or a later board-only push).
    for (let i = 0; i < 4 && p0.core.outbox.size > 0; i++) {
      fx.advance(90_000);
      const itd = await prep(p0);
      await publishStep(p0.core, itd);
      await publishPending(p0.core, itd);
    }
    const ops = (await holdOpsSince(p0, board0, await remoteTip(fx, p0))).filter((x) => x.op.hold_id === pin.holdId);
    assert.equal(ops.length, 1, `the hold op landed (${ops.length})`);
  });
});

test('T-REG-12 human case: another PC\'s human editor save into the held function is one K6 PIN over the human CS; nothing publishes for its group', T10, async () => {
  await withCores('gateb1-k6', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const p1 = fx.peers[1]!;
    const tip0 = await remoteLiveCode(fx, p0);
    const claimId = await landClaim(fx, 1, { seat: T1, path: P, ranges: [[11, 11]] });
    const cs = await humanEdit(fx, p0, { [P]: py().replace('p_10 = 10', 'p_10 = 100') });
    assert.equal(cs.length, 1);
    assert.match(cs[0]!, /\/human\/\d+$/, 'the human CS');
    const r = await publish(fx, p0);
    assert.equal(r.c, null);
    const pin = pinOf(r);
    assert.equal(pin.kind, 'K6', 'every group CS is a human CS');
    assert.deepEqual(pin.claimIds, [claimId]);
    assert.deepEqual(pin.csIds, cs);
    const rec = p0.core.holds.get(pin.holdId)!;
    assert.deepEqual(rec.guards.map((g) => g.name), [`claim:${claimId}`]);
    assert.equal(await remoteLiveCode(fx, p0), tip0, 'nothing published for the group');
  });
});

test('A group blocked by claims of two holder seats is one PIN with one claim guard per claim, earliest first (R4-74), and the report entry names both claims and holders (X-28)', T10, async () => {
  await withCores('gateb1-two', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const p1 = fx.peers[1]!;
    const p2 = fx.peers[2]!;
    const earlier = await landClaim(fx, 1, { seat: T1, path: P, ranges: [[11, 11]] });
    const later = await landClaim(fx, 2, { seat: U1, path: P, ranges: [[31, 31]] });
    const cs = await seatEdit(fx, p0, S0, { [P]: py().replace('p_10 = 10', 'p_10 = 100').replace('p_30 = 30', 'p_30 = 300') });
    assert.equal(cs.length, 1);
    const r = await publish(fx, p0);
    assert.equal(r.c, null);
    const pin = pinOf(r);
    assert.deepEqual(pin.claimIds, [earlier, later], 'the guards in claim order (the earlier fold first)');
    assert.deepEqual(pin.holders, [{ peer: p1.core.peerId, seat: T1 }, { peer: p2.core.peerId, seat: U1 }]);
    const rec = p0.core.holds.get(pin.holdId)!;
    assert.deepEqual(rec.guards.map((g) => g.name), [`claim:${earlier}`, `claim:${later}`]);
    assert.equal(rec.guards.length, 2, 'one record, two claim guards (R4-74)');
    assert.equal(pin.kind, 'K3');
    assert.deepEqual(pin.detail?.blocked.map((b) => b.claimId), [earlier, later]);
  });
});

test('05 I2 with real claims: the claim first holds the whole change-set, and after the release the claim PREDICATE lets one live commit carry all three files', T10, async () => {
  await withCores('gateb1-i2', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const p1 = fx.peers[1]!;
    const tip0 = await remoteLiveCode(fx, p0);
    const claimId = await landClaim(fx, 1, { seat: T1, path: 'orders.py', ranges: [[1, 1]] });
    const cs = await seatEdit(fx, p0, S0, {
      'pricing.py': 'pricing_0 = 1\n',
      'orders.py': 'orders_0 = 1\n',
      'reports.py': 'reports_0 = 1\n',
    });
    assert.equal(cs.length, 1);
    const r = await publish(fx, p0);
    assert.equal(r.c, null);
    const pin = pinOf(r);
    assert.deepEqual(pin.claimIds, [claimId]);
    const rec = p0.core.holds.get(pin.holdId)!;
    assert.deepEqual(rec.paths, ['orders.py', 'pricing.py', 'reports.py'].sort());
    assert.equal(await remoteLiveCode(fx, p0), tip0, 'the remote live tree shows no change while held');
    // The release folds RELEASED; the claim PREDICATE (recordStep) answers false and releases the guard; the
    // journaled group is composed again and one commit carries all three (B3-03, R1-058).
    await landRelease(fx, 1, [claimId], 'explicit');
    const it0 = await prep(p0, true);
    const ap = await applyStep(p0.core, it0);
    await recordStep(p0.core, it0, ap);
    const released = p0.core.holds.get(pin.holdId)!;
    assert.equal(released.guards.some((g) => g.name === 'claim'), false, 'the claim guard is released');
    const done = await publish(fx, p0);
    assert.equal(done.outcome, 'landed', JSON.stringify(done));
    const live = await remoteLiveCode(fx, p0);
    assert.notEqual(live, tip0);
    const tree = await treeOf(p0, live);
    for (const path of ['pricing.py', 'orders.py', 'reports.py']) {
      assert.equal((await p0.core.repo.readBlob(tree.get(path)!.oid)).toString('utf8'), `${path.split('.')[0] as string}_0 = 1\n`, `${path} carried`);
    }
    assert.equal(claimPinsOf(p0).filter((x) => x.id === pin.holdId).length, 0, 'the released claim guard left no claim PIN');
  });
});

test('A leased tip that moved under the fold fails closed: the window ends skipped with no push and no record, and the next window publishes normally (R4-37, contract addition 1)', T10, async () => {
  await withCores('gateb1-tip', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const claimId = await landClaim(fx, 1, { seat: T1, path: P, ranges: [[11, 11]] });
    const cs = await seatEdit(fx, p0, S0, { [P]: py().replace('p_10 = 10', 'p_10 = 100') });
    const staleFold = p0.core.leasedFold;   // the fold at the pre-teammate board tip (the seatEdit windows' last fold)
    assert.ok(staleFold !== null);
    // A teammate's code push moves the board; the test seam then keeps the leased fold (the claim host's fold())
    // back at the older tip while the window's lease (it.T) is the new one — Plan 3's B1 slot calls
    // gate(repo, <the leased tip>, …) against a host folded at the previous tip → GateTipError, fail closed.
    await fx.pushTeamChange({ 'README.md': Buffer.from('# gate B1 fixture — teammate note\n') });
    const it = await prep(p0);   // the fetch observes the teammate's tip — the anchor (the window clock) moves here
    assert.notEqual(it.T, staleFold.tip, 'the board moved under the kept fold');
    fx.advance(90_000);   // the governor's next window: Δ since the anchor ≥ G_eff (≥ 60 s)
    p0.core.leasedFold = { tip: staleFold.tip, state: staleFold.state };
    const r2 = await publishStep(p0.core, it);
    assert.equal(r2.outcome, 'skipped');
    assert.equal(r2.why, 'gate_tip_moved');
    assert.deepEqual(r2.claimPins, []);
    assert.equal(claimPinsOf(p0).length, 0, 'no record made');
    const liveTip = await remoteLiveCode(fx, p0);   // the teammate's push moved the live ref; p.py must be untouched
    const blob = await p0.core.repo.readBlob((await treeOf(p0, liveTip)).get(P)!.oid);
    assert.equal(blob.toString('utf8'), py(), 'nothing of the group reached the remote live ref');
    // The next window: prepareIteration leases the fold again and the group gates and publishes normally.
    fx.advance(90_000);
    const r3 = await publishStep(p0.core, await prep(p0));
    assert.notEqual(r3.why, 'gate_tip_moved');
    assert.equal(r3.c, null, 'the group gates and is held');
    const pin = pinOf(r3);
    assert.equal(pin.kind, 'K3');
    assert.deepEqual(pin.claimIds, [claimId]);
    const rec = p0.core.holds.get(pin.holdId)!;
    assert.deepEqual(rec.guards.map((g) => g.name), [`claim:${claimId}`]);
    assert.deepEqual(rec.cs_ids, cs, 'the pinned group is S0\'s CS');
    assert.equal(claimId.length, 16);
  });
});

test('T-REG-18 B1 half: the later sibling seat is held at B1 and pushes no overlapping claim op (REG-21, R1-126)', T10, async () => {
  await withCores('gateb1-sibling', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    // The earlier sibling S0's confirmed TENTATIVE claim (the store's tier-1 draft — the hook's CONFIRM would
    // have written it); S2's hook-free write into the same unit is the later seat.
    const cs0 = await seatEdit(fx, p0, S0, { [P]: py().replace('p_10 = 10', 'p_10 = 11') });
    assert.equal(cs0.length, 1);
    const s0Cs = p0.core.cs.table().cs.find((e) => e.seat === S0)!.cs_id;
    const draftId = newClaimId(p0.core.deps.ports.random);
    p0.core.claims.putDraft({
      claimId: draftId, seat: { peer: p0.core.peerId, seat: S0 }, agent: 'main', csId: s0Cs, path: P,
      srcBlob: await p0.core.repo.hashBytes(Buffer.from(py().replace('p_10 = 10', 'p_10 = 11')), true),
      srcRanges: [[10, 11]], granularity: 'symbol', label: { kind: '', qualname: '', simple: '', type: '', disc: '' },
    });
    const board0 = await remoteTip(fx, p0);
    const cs = await seatEdit(fx, p0, S2, { [P]: py().replace('p_10 = 10', 'p_10 = 12') });
    assert.equal(cs.length >= 1, true, `the S2 capture: ${JSON.stringify(cs)}`);
    const s2Cs = p0.core.cs.table().cs.find((e) => e.seat === S2)!.cs_id;
    const r = await publish(fx, p0);
    const pin = pinOf(r);
    assert.equal(pin.kind, 'K3', 'the later sibling is held at B1 (REG-21)');
    assert.deepEqual(pin.claimIds, [draftId], 'the earlier sibling\'s TENTATIVE claim is the blocking claim');
    const rec = p0.core.holds.get(pin.holdId)!;
    assert.deepEqual([...rec.cs_ids].sort(), [s0Cs, s2Cs].sort(), 'the group carries both sibling CSs');
    assert.deepEqual(rec.paths, [P]);
    // No overlapping claim op of the run reached the board (T-REG-18): every op line of the board commits
    // after board0 is scanned and none is a claim (the drafts have no outbox slot before Task 14, A-10).
    for (const b of await boardsSince(p0, board0, await remoteTip(fx, p0))) {
      const bc = await readBoardCommit(p0.core.repo, b);
      for (const l of bc.opsLines) {
        const op = parseOpLine(l);
        assert.ok(op === null || op.type !== 'claim', `no claim op of the run on the board: ${l}`);
      }
    }
  });
});

test('an own claim op folded invalid by overlap is K3-held at its group\'s next B1 call (R4-28, PRO-24, R2-M01)', T10, async () => {
  await withCores('gateb1-ownoverlap', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    // T1's HELD claim on row 11 (peer 1).
    const heldId = await landClaim(fx, 1, { seat: T1, path: P, ranges: [[11, 11]] });
    // S0's overlapping claim op (rows 10–12 over T1's row 11) lands on a quiet board — peer 0 has no ready
    // CS yet, so the landing push carries the op alone. The fold rejects it (claim_overlap, the covering
    // claim T1) and claimRejectionStep (core.ts, after the fold) blocks the CS of the store's draft with
    // that claim_id (R4-28); the gate reports the block with no touching hunk (PRO-24 bullet 2).
    const s0Cs = `${S0}/1`;   // the seat CS the capture below mints (`<seat_id>/<turn>`)
    const draftId = newClaimId(p0.core.deps.ports.random);
    await landClaim(fx, 0, { seat: S0, path: P, ranges: [[10, 12]], claimId: draftId, csId: s0Cs });
    p0.core.claims.putDraft({
      claimId: draftId, seat: { peer: p0.core.peerId, seat: S0 }, agent: 'main', csId: s0Cs, path: P,
      srcBlob: await p0.core.repo.hashBytes(Buffer.from(py()), true),
      srcRanges: [[10, 12]], granularity: 'symbol', label: { kind: '', qualname: '', simple: '', type: '', disc: '' },
    });
    // The rejection drains at the next fold (claimRejectionStep runs after every fold, core.ts): the S0 commit's
    // fold happens in the capture's first prep, and the step blocks the CS of the store's draft with that
    // claim_id — the draft must still exist (its fate is Task 14's bookkeeping), so the cell keeps it.
    const cs = await seatEdit(fx, p0, S0, { [P]: py().replace('p_30 = 30', 'p_30 = 31') });
    assert.equal(cs.includes(s0Cs), true, `the seat CS captured: ${JSON.stringify(cs)}`);
    const r = await publish(fx, p0);
    assert.deepEqual(p0.core.claims.blockedAll(), [[s0Cs, heldId]], 'the rejection blocked the covering CS');
    const pin = pinOf(r);
    assert.deepEqual(pin.claimIds, [heldId]);
    const blocked = pin.detail?.blocked ?? [];
    assert.equal(blocked.some((b) => b.reason === 'claim_overlap' && b.csId === s0Cs && b.claimId === heldId), true, `the rejected own claim blocks its CS: ${JSON.stringify(blocked)}`);
    assert.deepEqual(p0.core.holds.get(pin.holdId)!.cs_ids, cs);
  });
});

test('TC-REG-07 / T-REG-17 with M21: the own-PC human publishes, a same-PC sibling is held, and M21 lets the sibling through', T10, async () => {
  await withCores('gateb1-m21', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const claimId = await landClaim(fx, 0, { seat: T1, path: P, ranges: [[11, 11]] });   // T1 held by peer 0's daemon
    // The own-PC human's edit INSIDE the claim is not foreign (the human exception) and publishes.
    await humanEdit(fx, p0, { [P]: py().replace('p_10 = 10', 'p_10 = 111') });
    const rh = await publish(fx, p0);
    assert.equal(rh.outcome, 'landed', `the own-PC human publishes: ${JSON.stringify(rh)}`);
    const cs = await seatEdit(fx, p0, S2, { [P]: py().replace('p_10 = 10', 'p_10 = 12') });
    const r = await publish(fx, p0);
    const pin = pinOf(r);
    assert.equal(pin.kind, 'K3');
    assert.deepEqual(pin.claimIds, [claimId]);
    assert.deepEqual(p0.core.holds.get(pin.holdId)!.cs_ids, cs, 'the sibling seat\'s CS is held (T-REG-17)');
    // M21 (perPcForeignness): foreignness compares peers, so the same-PC sibling's hunks are not foreign and
    // the claim predicate answers false — the record's guard releases at the record step (cell 4's pattern),
    // the released record stops holding the group back, and the window publishes the sibling's edit.
    setMutants(p0, ['M21']);
    p0.deps.regions.host.attach(claimHostOf(p0.core));   // the flags are read at attach (claimHostOf)
    const itM = await prep(p0, true);
    const apM = await applyStep(p0.core, itM);
    await recordStep(p0.core, itM, apM);
    fx.advance(90_000);
    const withM21 = await publishStep(p0.core, await prep(p0));
    assert.equal(withM21.outcome, 'landed', `M21 lets the sibling through: ${JSON.stringify(withM21)}`);
    const blob = await p0.core.repo.readBlob((await treeOf(p0, await remoteLiveCode(fx, p0))).get(P)!.oid);
    assert.equal(blob.toString('utf8'), py().replace('p_10 = 10', 'p_10 = 12'), 'the sibling\'s edit is on the remote');
  });
});

test('T-REG-06 gate half: a claimed premerge function holds the requester\'s CS before P is composed (R1-125)', T10, async () => {
  await withCores('gateb1-premerge', { n: 3, files: { 'src/pricing.py': fixture('premerge/base.py') }, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const claimId = await landClaim(fx, 1, { seat: T1, path: 'src/pricing.py', ranges: [[2, 9]] });
    // The same-tail neighbour (peer 2's compute_tax append) lands on the remote first; peer 0 observes it
    // before the requester's edit so A[p] is the teammate's tree when the CS captures.
    await fx.pushTeamChange({ 'src/pricing.py': fixture('premerge/theirs.py') });
    const theirs = fixture('premerge/theirs.py').toString('utf8');
    const ours = fixture('premerge/ours.py').toString('utf8');
    await prep(p0);
    const cs = await seatEdit(fx, p0, S0, { 'src/pricing.py': ours });
    assert.equal(cs.length, 1);
    const r = await publish(fx, p0);
    const pin = pinOf(r);
    assert.equal(pin.kind, 'K3', 'the requester\'s CS is held before P');
    assert.deepEqual(pin.claimIds, [claimId]);
    const blob = await p0.core.repo.readBlob((await treeOf(p0, await remoteLiveCode(fx, p0))).get('src/pricing.py')!.oid);
    assert.equal(blob.toString('utf8'), theirs, 'compute_tax stays byte-identical to peer 2\'s version and nothing of the CS landed');
  });
});

test('T-REG-19 grant admission: the granted cs_id publishes, the holder\'s own edit is never blocked, the grantee\'s next CS is held (T-REG-19, R1-124, R4-06)', T10, async () => {
  await withCores('gateb1-grant', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const p1 = fx.peers[1]!;
    const claimId = await landClaim(fx, 1, { seat: T1, path: P, ranges: [[11, 11]] });
    // No answer folds before Plan 6 (R4-06): the grant is seeded on the leased fold's record after each
    // window's prep (a re-fold rebuilds the state, so the patch follows it; applyGrant stays Plan 6's caller).
    // The grantee is peer 1's V1 seat; its first CS id is `<seat_id>/<turn>` (the CS table's form).
    await seatEdit(fx, p1, V1, { [P]: py().replace('p_10 = 10', 'p_10 = 11') });
    const granted = p1.core.cs.table().cs.find((e) => e.seat === V1)!.cs_id;
    const G: ClaimGrant = { req_id: '01ARZ3NDEKTSV4RRFFQ69G5FAV', grantee: { peer: p1.core.peerId, epoch: p1.core.revertEpoch() ?? '', seat: V1 }, cs_id: granted, since_height: 0 };
    const publishGranted = async (): Promise<PublishReport> => {
      fx.advance(6_000);
      const it = await prep(p1);
      const f = p1.core.leasedFold;
      const cur = f?.state.claims[claimId];
      assert.ok(cur !== undefined, 'the claim record is folded');
      f!.state.claims[claimId] = { ...cur, grant: G };
      return publishStep(p1.core, it);
    };
    const r1 = await publishGranted();
    assert.equal(r1.outcome, 'landed', `the granted cs_id is admitted (PRO-19): ${JSON.stringify(r1)}`);
    // The holder's own edit inside its own claim is never blocked (REG-19): T1's CS publishes.
    const csT = await seatEdit(fx, p1, T1, { [P]: py().replace('p_11 = 11', 'p_11 = 110') });
    fx.advance(6_000);
    const r2 = await publishStep(p1.core, await prep(p1));
    assert.equal(r2.outcome, 'landed', `the holder's own edit publishes: ${JSON.stringify(r2)}`);
    assert.ok(claimPinsOf(p1).every((x) => !x.cs_ids.includes(csT[0]!)), 'the holder\'s CS was never pinned');
    // The grantee's NEXT CS (`<seat_id>/2`, same lines) is not the granted cs_id — held at B1.
    const cs2 = await seatEdit(fx, p1, V1, { [P]: py().replace('p_10 = 10', 'p_10 = 12') });
    const r3 = await publishGranted();
    const pin = pinOf(r3);
    assert.equal(pin.kind, 'K3');
    assert.deepEqual(p1.core.holds.get(pin.holdId)!.cs_ids, cs2);
  });
});

test('05 I16: each K3 PIN contains only the LIVE path, and the remote never carries the quarantined bytes (HLD-45, INV-SECRET)', T10, async () => {
  await withCores('gateb1-i16', { n: 3, files: { ...FILES, 'src/a.py': Buffer.from('a_0 = 0\na_1 = 1\n') }, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const claimId = await landClaim(fx, 1, { seat: T1, path: 'src/a.py', ranges: [[1, 1]] });
    const ci = Buffer.from('name: ci\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n');
    // The group edits row 1 (inside T1's claim on src/a.py) and adds the QUARANTINED workflow file.
    const cs = await seatEdit(fx, p0, S0, { 'src/a.py': 'a_0 = 0 edited\na_1 = 1\na_2 = 2\n', '.github/workflows/ci.yml': ci.toString('utf8') });
    assert.equal(cs.length, 1, 'one group over both paths');
    const r = await publish(fx, p0);
    const pin = pinOf(r);
    const rec = p0.core.holds.get(pin.holdId)!;
    assert.deepEqual(rec.paths, ['src/a.py'], `the PIN takes only the LIVE path: ${JSON.stringify(rec.paths)}`);
    assert.equal((await readWork(p0, '.github/workflows/ci.yml'))?.toString('utf8'), ci.toString('utf8'), 'the workflow file stays on disk');
    // INV-SECRET over the remote: no object reachable from refs/cowork/* shows the workflow bytes.
    const scan = spawnSync('git', ['--git-dir', fx.remote.dir, 'cat-file', '--batch-all-objects', '--batch'], { encoding: 'buffer', maxBuffer: 1 << 28 });
    assert.equal(scan.status, 0);
    assert.equal((scan.stdout as Buffer).includes(ci), false, 'the workflow bytes are on no pushed object');
  });
});

test('B1 is recomputed from scratch after a CAS loss against the new tip\'s claim view (R1-122, ENG-40)', T10, async () => {
  await withCores('gateb1-cas', { n: 3, files: FILES, ports: PORTS }, async (fx) => {
    const p0 = fx.peers[0]!;
    const cs = await seatEdit(fx, p0, S0, { [P]: py().replace('p_10 = 10', 'p_10 = 100') });
    assert.equal(cs.length, 1);
    // The first push attempt loses the lease to a teammate board push; in that window peer 1 lands the
    // claim on the edited function — the retry must gate against the new leased tip and hold the CS.
    fx.advance(6_000);
    const it0 = await prep(p0);
    let landed = false;
    const restore = wrapGit(p0, async (args, opts, inner) => {
      if (!landed && args[0] === 'push') {
        landed = true;
        await landClaim(fx, 1, { seat: T1, path: P, ranges: [[11, 11]] });
        return failedResult(1, `To ${fx.remote.url}\n !\t${it0.T}:refs/cowork/${p0.core.refs.remoteBoard}\t[rejected] (fast-forward)\n`);
      }
      return inner(args, opts);
    });
    const r = await publishStep(p0.core, it0);
    restore();
    assert.equal(['lease_lost', 'transient'].includes(r.outcome), true, `the first attempt is a CAS loss: ${JSON.stringify(r)}`);
    const tip = await remoteLiveCode(fx, p0);
    assert.equal((await treeOf(p0, tip)).get(P)!.oid === it0.tipMap.get(P)!.oid, true, 'nothing of the CS landed');
    // The next window recomputes B1 from scratch at the new leased tip: the new claim view holds the CS.
    fx.advance(90_000);
    const r2 = await publishStep(p0.core, await prep(p0));
    const pin = pinOf(r2);
    assert.equal(pin.kind, 'K3', 'the retry gates at the new tip and holds the CS');
    const rec = p0.core.holds.get(pin.holdId)!;
    assert.deepEqual(rec.cs_ids, cs);
  });
});
