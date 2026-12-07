// Claim states across the push-state rows (Plan 4 Task 14, plan :2764–2766; 02-protocol §3.8 PRO-45, PRO-31; F4-74):
// a confirmed draft's claim op leaves only where claims may leave — under an EPOCH FREEZE the release a peer queued
// still lands (releases are in the FREEZE board-only list, glossary §8), the claim op stays TENTATIVE in its slot,
// and once the freeze ends the claim lands in the next window. Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import { parseOpLine, type ClaimOp, type Op } from '../../src/board/ops.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import { makeEngines } from '../helpers/engineFixture.js';
import { landClaim } from '../helpers/claimBoard.js';
import { writeWork } from '../helpers/coreFixture.js';
import { buf, prep, remoteBoard } from '../helpers/publishHelpers.js';
import { scriptedSeat } from '../helpers/seats.js';
import { gitIn } from '../helpers/startFixture.js';

/** Engine cells under the PC-wide test load: a timeout is never evidence (R-F4-14). */
const T = { timeout: 120 * 60_000 };
type Fx = Awaited<ReturnType<typeof makeEngines>>;
type Peer = Fx['peers'][number];
const MP = 'src/m.py';
const OTHER = 'src/other.py';
/** M15 (Task 13's notation): unit a rows 1–2, b rows 5–7, c rows 10–15. */
const ROWS = ['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'];
const M15 = (): Buffer => buf(ROWS.join('\n') + '\n');
const M15_B2 = (): Buffer => buf([...ROWS.slice(0, 5), '    y = x + 2', ...ROWS.slice(6)].join('\n') + '\n');

const boardTip = async (fx: Fx, p: Peer): Promise<Oid> => parseOid((await remoteBoard(fx, p))!);

/** Every op of the board commits after `from` up to `to` (first parents of `to`). */
async function opsSince(p: Peer, from: Oid, to: Oid): Promise<Op[]> {
  const out: Op[] = [];
  let cur: Oid | null = to;
  for (let i = 0; i < 200 && cur !== null && cur !== from; i++) {
    const bc = await readBoardCommit(p.core.repo, cur);
    for (const l of bc.opsLines) {
      const o = parseOpLine(l);
      if (o !== null) out.push(o);
    }
    cur = bc.firstParent;
  }
  assert.equal(cur, from, 'the walk reached the starting board commit');
  return out;
}
const claimIdsOf = (ops: readonly Op[]): string[] => ops.filter((o): o is ClaimOp => o.type === 'claim').map((o) => o.claim_id);

/** `n` engine iterations of every peer, each past the sliding team guard's spacing. The engine loop (Engine.iterate)
 *  runs the EPOCH check that records the freeze (meta.freeze_reasons, the push state 'frozen'); a bare publishStep
 *  would not. */
async function windows(fx: Fx, _p: Peer, n: number): Promise<void> {
  await fx.rounds(n, 120_000);
}

test('claims stay TENTATIVE under FREEZE and publish after it (PRO-31, PRO-45, REG-11; plan :2765, F4-74)', T, async () => {
  const fx = await makeEngines('claim-states-freeze', { n: 2, files: { [MP]: M15(), [OTHER]: buf('export const other = 1;\n') } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const k2 = await landClaim(fx, 0, { seat: 'w1', path: MP, ranges: [[10, 15]] });   // a HELD claim of p0 on c
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());   // a confirmed draft on b: its slot initiates (R4-35)
    const k = p0.core.claims.drafts()[0]!.claimId;
    // The EPOCH freeze: a stash in p0's clone (epoch.test.ts's stash scenario).
    await writeWork(p0, OTHER, 'export const other = 9;\n');
    await gitIn(p0, ['stash', 'push', '-q']);
    p0.core.outbox.add({ type: 'release', claim_ids: [k2], reason: 'explicit' });
    const start = await boardTip(fx, p0);
    await windows(fx, p0, 6);
    const frozenOps = await opsSince(p0, start, await boardTip(fx, p0));
    assert.ok(frozenOps.some((o) => o.type === 'release'), `the release landed under FREEZE: ${JSON.stringify(frozenOps.map((o) => o.type))}`);
    assert.deepEqual(claimIdsOf(frozenOps), [], 'the claim op did not leave under FREEZE');
    assert.equal((await prep(p0)).fold.claims[k2]?.state, 'RELEASED', 'k2 released');
    assert.deepEqual(p0.core.claims.drafts().map((d) => d.claimId), [k], 'k stays a TENTATIVE draft');
    // E1: the stash pops, the freeze ends, and the claim lands in the next window.
    await gitIn(p0, ['stash', 'pop', '-q']);
    const thawed = await boardTip(fx, p0);
    for (let i = 0; i < 10 && p0.core.claims.drafts().length > 0; i++) await windows(fx, p0, 1);
    assert.ok(claimIdsOf(await opsSince(p0, thawed, await boardTip(fx, p0))).includes(k), 'the claim landed after the freeze');
    assert.equal((await prep(p0)).fold.claims[k]?.state, 'HELD', 'k folds HELD');
  } finally { await fx.cleanup(); }
});
