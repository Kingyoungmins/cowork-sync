// The EMIT→publish integration test (Plan 4 Task 14; plan §Task 14 "Tests", 04 §3.5 Algorithm EMIT, 01-engine
// §3.12 "Ops riding with code"): a scripted seat's confirmed edit is emitted by the board-only push through the
// real emitStep (no claimBoard stand-in), the claim rides the push intent's ops with a kept id across a CAS-loss
// rebuild (PRO-09), and a re-anchor rides the pushes that already happen — (a) the own code commit, (b) any other
// push — and never initiates one (R4-35). The claim's post image is written nowhere (REG-35). Git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import { parseOpLine, type ClaimOp } from '../../src/board/ops.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import { publishStep } from '../../src/engine/publish.js';
import type { PeerFixture } from '../helpers/coreFixture.js';
import { makeEngines } from '../helpers/engineFixture.js';
import { blobIdOf } from '../helpers/regionRuntime.js';
import { buf, editAndCapture, prep, pushCalls, remoteBoard, remoteLiveCode } from '../helpers/publishHelpers.js';
import { scriptedSeat } from '../helpers/seats.js';
import { testRunner } from '../helpers/tmp.js';

const T = { timeout: 10 * 60_000 };
type Fx = Awaited<ReturnType<typeof makeEngines>>;
type Peer = PeerFixture;
const MP = 'src/m.py';
const OTHER = 'src/other.py';
/** M15 (emit.test's notation): unit a rows 1–2, b rows 5–7, c rows 10–15; rows 3, 4, 8, 9 blank. */
const M15 = (): Buffer => buf(['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'].join('\n'));
/** M15{6:    y = x + 2} — the seat's first edit of b. */
const M15_B2 = (): Buffer => withRow(M15(), 6, '    y = x + 2');
/** The other path's file, never claimed: its CS carries the drift re-anchor (b). */
const OTHER1 = (): Buffer => buf('export const other = 1;\n');
const withRow = (b: Buffer, row: number, text: string): Buffer => {
  const ls = b.toString('utf8').split('\n');
  ls[row - 1] = text;
  return Buffer.from(ls.join('\n'), 'utf8');
};
/** Inserts `rows` before row `at` (1-based) — the four top rows move b to rows 9–11. */
const insertRows = (b: Buffer, at: number, rows: readonly string[]): Buffer => {
  const ls = b.toString('utf8').split('\n');
  ls.splice(at - 1, 0, ...rows);
  return Buffer.from(ls.join('\n'), 'utf8');
};
/** Appends n rows below c (b's rows unchanged): the churn of the drift re-anchor (b). */
const appendRows = (b: Buffer, n: number): Buffer =>
  buf(`${b.toString('utf8')}\n${Array.from({ length: n }, (_, i) => `extra_${i} = ${i}`).join('\n')}\n`);

const claimOpsOf = (opsLines: readonly string[]): ClaimOp[] =>
  opsLines.map((l) => parseOpLine(l)).filter((o): o is ClaimOp => o !== null && o.type === 'claim');

/** The remote board's newest commit read through p's clone: its claim ops, op types and live code. */
async function boardOf(fx: Fx, p: Peer): Promise<{ claims: ClaimOp[]; types: string[]; liveCode: Oid }> {
  const b = await remoteBoard(fx, p);
  assert.ok(b !== undefined, 'a remote board');
  const bc = await readBoardCommit(p.core.repo, parseOid(b));
  return { claims: claimOpsOf(bc.opsLines), types: bc.opsLines.map((l) => parseOpLine(l)?.type ?? '?'), liveCode: bc.liveCode };
}

/** Iterates `p` until its outbox drains (the push landed), past the sliding team guard's spacing (the attempt
 *  windows landClaim's loop also walks). Each try advances 120 s so a deferred window is re-admitted. */
async function pump(fx: Fx, p: Peer, tries = 40): Promise<void> {
  for (let i = 0; i < tries && p.core.outbox.size > 0; i++) {
    fx.advance(120_000);
    await publishStep(p.core, await prep(p));
  }
  assert.equal(p.core.outbox.size, 0, `${p.name}: the push never landed`);
}

test('T-REG-27 (d): a confirmed edit\'s draft is emitted by a board-only push before any capture, and no object is written for it', T, async () => {
  const fx = await makeEngines('emit-publish-treg27d', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);   // the TIP map the seat's pre-image reads
    const seat = scriptedSeat(p0);
    const r = await seat.edit(MP, M15_B2());
    assert.equal(r.status, 'confirmed');
    const draft = p0.core.claims.drafts()[0]!;
    assert.deepEqual(draft.srcRanges, [[5, 7]]);
    assert.deepEqual(p0.core.outbox.drafts().map((d) => d.type), ['seat_start'], 'the claim rides its slot, not a draft entry (A-10)');
    const slot = p0.core.outbox.claimSlotView(draft.claimId);
    assert.ok(slot !== null && slot.initiates, 'seatEffectStep slotted the draft (R4-35)');
    assert.equal(slot.filled, false, 'the fill is EMIT\'s, computed at the build');
    const pushed0 = pushCalls(p0);
    await pump(fx, p0);   // the board-only push lands past the guard's spacing
    const { claims, types, liveCode } = await boardOf(fx, p0);
    assert.deepEqual(types, ['seat_start', 'claim'], 'the seat_start precedes the claim (T-PRO-01)');
    assert.deepEqual(claims.map((o) => o.claim_id), [draft.claimId]);
    assert.deepEqual(claims[0]!.ranges, [[5, 7]], 'the snap of the b unit is the oracle');
    assert.deepEqual(claims[0]!.tombstones, []);
    assert.equal(claims[0]!.anchor, liveCode, 'a board-only push anchors TIP (REG-08)');
    assert.equal(await remoteLiveCode(fx, p0), liveCode, 'the live code is unchanged');
    // REG-35: the post image exists in no git object store — only the peer's snapshot store holds it.
    const post = blobIdOf(M15_B2());
    assert.equal(await p0.core.repo.hasObject(post, 'blob'), false, 'no blob in p0\'s clone');
    const rr = await testRunner().run(['cat-file', '-t', post], { class: 'local', cwd: fx.remote.dir });
    assert.notEqual(rr.code, 0, 'no blob on the remote');
    const ins = await p0.engine.inspect();
    assert.deepEqual(ins.ready, [], 'no capture: the edit was seat-only');
    assert.equal(pushCalls(p0), pushed0 + 1, 'one governed attempt landed the board-only push');
  } finally { await fx.cleanup(); }
});

test('the board-only claim push is an ordinary governed attempt (R2-K04, glossary §27.2)', T, async () => {
  const fx = await makeEngines('emit-publish-guard', { n: 2, files: { [MP]: M15() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const pushed0 = pushCalls(p0);
    p0.core.governor.onFetch(parseOid((await remoteBoard(fx, p0))!), 12, false, true);   // 12 landed board commits observed in the last 60 s
    const r = await publishStep(p0.core, await prep(p0));
    assert.deepEqual([r.outcome, r.why], ['skipped', 'window'], 'the sliding team guard deferred the attempt');
    assert.equal(pushCalls(p0), pushed0, 'no push happened');
    const slot = p0.core.outbox.claimSlotView(p0.core.claims.drafts()[0]!.claimId);
    assert.ok(slot !== null && slot.initiates, 'the slot waits for its build\'s fill');
    fx.advance(120_000);   // the 60 s window slides out; the guard admits
    const r2 = await publishStep(p0.core, await prep(p0));
    assert.equal(r2.outcome, 'landed');
    assert.equal(pushCalls(p0), pushed0 + 1);
    assert.deepEqual((await boardOf(fx, p0)).claims.map((o) => o.claim_id), [p0.core.claims.drafts()[0]!.claimId]);
  } finally { await fx.cleanup(); }
});

test('a CAS-loss rebuild keeps the op id and recomputes anchor and ranges (PRO-09, PRO-31, R4-32)', T, async () => {
  const fx = await makeEngines('emit-publish-cas', { n: 2, files: { [MP]: M15() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, withRow(M15(), 6, '    y = x + 2'));   // the draft k
    const captured: { claim: ClaimOp | null } = { claim: null };
    fx.scheduler.onYield = async (name) => {
      if (name !== 'publish.beforePush' || captured.claim !== null) return;
      const intent = p0.core.view!.intent as { kind: string; bnew: Oid | null };
      assert.equal(intent.kind, 'push');
      assert.ok(intent.bnew !== null);
      const bc = await readBoardCommit(p0.core.repo, intent.bnew);
      captured.claim = claimOpsOf(bc.opsLines)[0] ?? null;
      // p1 lands its own live-code commit while p0's push is parked: four rows above a move b to rows 9–11.
      // p1's first publish is board-only (ENG-52 step 8's join window: join, seat_start, claim); the code commit
      // needs a second window, so the loop runs until p1's C is on the remote.
      const { it: it1 } = await editAndCapture(fx, p1, { [MP]: insertRows(M15(), 1, ['def z():', '    return 0', '', '']) });
      await publishStep(p1.core, it1);
      let code: Oid | null = null;
      for (let i = 0; i < 10 && code === null; i++) {
        await pump(fx, p1);
        code = (await publishStep(p1.core, await prep(p1))).c;
        if (code === null) fx.advance(120_000);
      }
      assert.ok(code !== null, 'p1 never landed its code commit');
    };
    let first: Awaited<ReturnType<typeof publishStep>> | null = null;
    for (let i = 0; ; i++) {
      first = await publishStep(p0.core, await prep(p0));
      if (captured.claim !== null) break;   // the race attempt: the hook parked it at beforePush and landed p1
      assert.ok(i < 10, `the guard never admitted the attempt: ${JSON.stringify(first)}`);
      assert.deepEqual([first!.outcome, first!.why], ['skipped', 'window'], JSON.stringify(first));
      fx.advance(120_000);   // the sliding guard's spacing; the attempt is retried
    }
    fx.scheduler.onYield = null;
    assert.ok(captured.claim !== null, 'the journaled Bnew carries the claim op');
    const fc = captured.claim;
    assert.equal(first!.outcome, 'lease_lost', `the parked push lost the CAS: ${JSON.stringify(first)}`);
    // The next window: the rebuild keeps the op id (the slot's kept seq) and recomputes at the new tip.
    let second: Awaited<ReturnType<typeof publishStep>> | null = null;
    for (let i = 0; ; i++) {
      second = await publishStep(p0.core, await prep(p0));
      if (second.outcome !== 'skipped' || second.why !== 'window') break;
      assert.ok(i < 10, 'the rebuild never landed');
      fx.advance(120_000);
    }
    assert.equal(second!.outcome, 'landed', JSON.stringify(second));
    const { claims, liveCode } = await boardOf(fx, p0);
    assert.deepEqual(claims.map((o) => o.claim_id), [fc.claim_id], 'the kept op id (PRO-09)');
    assert.equal(claims[0]!.id, fc.id, 'the id is byte-equal, not a re-mint');
    assert.equal(liveCode, await remoteLiveCode(fx, p0), 'the push rode the new tip');
    assert.equal(claims[0]!.anchor, liveCode, 'the recomputed anchor is the new tip');
    assert.deepEqual(claims[0]!.ranges, [[9, 11]], 'the recomputed image at the new tip');
  } finally { await fx.cleanup(); }
});

test('T-REG-05 board half: a move within a file publishes the old location’s tombstone and the new location’s claim in one board commit, and both fold (REG-09, REG-10, R1-097; plan :2750, F4-74)', { timeout: 120 * 60_000 }, async () => {
  const fx = await makeEngines('emit-publish-move', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k = p0.core.claims.drafts()[0]!.claimId;
    await pump(fx, p0);   // k lands: HELD on b at L1 (the live code), its draft retired (F4-70)
    const held = (await prep(p0)).fold.claims[k]!;
    assert.equal(held.state, 'HELD');
    const L1 = held.anchor;
    // s1 applies M15↓b (b with its two trailing blank rows moved below c: b at rows 13–15) and its CS publishes.
    const ls = M15().toString('utf8').split('\n');
    const moved = buf([...ls.slice(0, 4), ...ls.slice(9), '', '', ...ls.slice(4, 7)].join('\n'));
    await seat.edit(MP, moved);
    const { it } = await editAndCapture(fx, p0, { [MP]: moved });
    await publishStep(p0.core, it);
    for (let i = 0; i < 10 && (await boardOf(fx, p0)).liveCode === L1; i++) {
      fx.advance(120_000);
      await publishStep(p0.core, await prep(p0));
    }
    const { claims, liveCode } = await boardOf(fx, p0);
    assert.notEqual(liveCode, L1, 'the move published');
    const tomb = claims.find((o) => o.claim_id === k);
    assert.ok(tomb !== undefined, `the old location's op rides the code commit: ${JSON.stringify(claims.map((o) => o.claim_id))}`);
    assert.deepEqual(tomb.ranges, [], 'b’s old rows are gone (REG-10)');
    assert.deepEqual(tomb.tombstones, [{ anchor: L1, ranges: [[5, 7]] }], 'the tombstone keeps the record’s last anchor commit');
    const fresh = claims.find((o) => o.claim_id !== k && o.ranges[0]?.[0] === 13);
    assert.ok(fresh !== undefined, `the new location's claim is in the same board commit (REG-09): ${JSON.stringify(claims.map((o) => [o.claim_id, o.ranges]))}`);
    assert.deepEqual(fresh.ranges, [[13, 15]]);
    const fold = (await prep(p0)).fold;
    assert.equal(fold.claims[k]?.state, 'HELD', 'the tombstone op folds valid (re-anchored with its tombstone)');
    assert.deepEqual(fold.claims[k]?.tombstones, [{ anchor: L1, ranges: [[5, 7]] }]);
    assert.equal(fold.claims[fresh.claim_id]?.state, 'HELD', 'the new-location claim folds HELD');
  } finally { await fx.cleanup(); }
});

test('re-anchor (a) rides the own code commit; re-anchor (b) waits for another push (R1-096, REG-11, R4-35)', T, async () => {
  const fx = await makeEngines('emit-publish-reanchor', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k = p0.core.claims.drafts()[0]!.claimId;
    await fx.rounds(2);   // the claim lands and the fold holds it
    const before = pushCalls(p0);
    // (a): the own CS on b publishes — its board commit carries k's re-anchor, no extra push.
    const { it: itA } = await editAndCapture(fx, p0, { [MP]: withRow(M15(), 6, '    y = x + 3') });
    const r = await publishStep(p0.core, itA);
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    const bc = await readBoardCommit(p0.core.repo, parseOid((await remoteBoard(fx, p0))!));
    const re = claimOpsOf(bc.opsLines).find((o) => o.claim_id === k);
    assert.ok(re !== undefined, 'the re-anchor rides the code commit');
    assert.equal(re.anchor, bc.liveCode, 'the anchor is C');
    assert.equal(pushCalls(p0), before + 1, 'one attempt total: the re-anchor made no extra push');
    // (b): p1 churns 1,001 rows below c over three code pushes — p0 makes zero attempts of its own.
    let cur = M15();
    for (const chunk of [300, 300, 401]) {
      cur = appendRows(cur, chunk);
      const { it: it1 } = await editAndCapture(fx, p1, { [MP]: cur });
      await publishStep(p1.core, it1);
      await pump(fx, p1);
    }
    const attempts0 = pushCalls(p0);
    await fx.rounds(40);
    assert.equal(pushCalls(p0), attempts0, 'the drift never initiates a push (R4-35)');
    // p0's next CS (on the other path) carries k's drift re-anchor.
    const { it: itB } = await editAndCapture(fx, p0, { [OTHER]: buf('export const other = 2;\n') });
    const r2 = await publishStep(p0.core, itB);
    assert.equal(r2.outcome, 'landed', JSON.stringify(r2));
    const bc2 = await readBoardCommit(p0.core.repo, parseOid((await remoteBoard(fx, p0))!));
    const re2 = claimOpsOf(bc2.opsLines).find((o) => o.claim_id === k);
    assert.ok(re2 !== undefined, 'the drift re-anchor rode the unrelated CS\'s push');
    assert.equal(re2.anchor, bc2.liveCode);
    assert.deepEqual(re2.ranges, [[5, 7]], 'b\'s rows are unchanged by the churn');
  } finally { await fx.cleanup(); }
});
