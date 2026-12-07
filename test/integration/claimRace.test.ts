// The claim race's publish-side integration (Plan 4 Task 14c), over each peer's own gate binding (regionGate,
// gateB1's R4-77/X-15 form): a confirmed edit whose CS touches a held claim is pinned whole at B1 (K3) — the
// composition drops the CS, the belt-and-braces precheck at the build blocks the slot's claim fill (the store
// block, R4-28) and demotes the slot, so an idle peer whose only op is that claim never pushes until the
// overlap resolves; the released claim lets the CS publish with its claim riding the code commit, anchored at
// it (EMIT step 5 clears the store block); and the EMIT seam the engine build uses
// (findTargets/draftFill/claimPrecheck) answers the same fill and the same block the engine hit (contract
// additions 1–2). Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEngines } from '../helpers/engineFixture.js';
import { scriptedSeat } from '../helpers/seats.js';
import { buf, prep, remoteBoard, remoteLiveCode, pushCalls, editAndCapture, treeOf } from '../helpers/publishHelpers.js';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import { parseOpLine, type ClaimOp } from '../../src/board/ops.js';
import { landClaim, landRelease } from '../helpers/claimBoard.js';
import { claimGateHost, regionGate } from '../../src/claims/gate.js';
import type { RegionHost } from '../../src/claims/host.js';
import type { PublishGatePort } from '../../src/holds/ports.js';
import { guardName } from '../../src/holds/record.js';
import { publishStep } from '../../src/engine/publish.js';
import { claimRejectionStep } from '../../src/engine/claimsStep.js';
import { claimPrecheck, draftFill, findTargets, type EmitInput } from '../../src/claims/emit.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import { diffPaths } from '../../src/engine/treeDiff.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { Op } from '../../src/board/ops.js';
import { randomHex } from '../../src/ports/random.js';
import { blobIdOf } from '../helpers/regionRuntime.js';
import { restartEngine } from '../helpers/loopHoldsFixture.js';

type Fx = Awaited<ReturnType<typeof makeEngines>>;
type Peer = Fx['peers'][number];

/** The F4 cells' node:test timeout: each drives real clones through many pushes, and under the PC-wide test load one
 *  push can take a minute (a timeout is never evidence, R-F4-14). */
const T10 = { timeout: 120 * 60_000 };

/** Iterates `p` until its outbox drains (the push landed), past the sliding team guard's spacing. */
async function pump(fx: Fx, p: Peer, tries = 40): Promise<void> {
  for (let i = 0; i < tries && p.core.outbox.size > 0; i++) {
    fx.advance(120_000);
    await publishStep(p.core, await prep(p));
  }
  assert.equal(p.core.outbox.size, 0, `${p.name}: the push never landed`);
}

/** Every op of the board commits after `from` up to and including `to`, walking `to`'s first parents. */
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

const boardTip = async (fx: Fx, p: Peer): Promise<Oid> => parseOid((await remoteBoard(fx, p))!);

/** One unrelated board-only push of `p`: a fresh seat's seat_start (a valid op of its own), pumped to landing;
 *  returns the ops of the commits it landed. */
async function unrelatedPush(fx: Fx, p: Peer): Promise<Op[]> {
  const before = await boardTip(fx, p);
  p.core.outbox.add({ type: 'seat_start', seat_id: randomHex(p.core.deps.ports.random, 16), permission_mode: 'default' });
  await pump(fx, p);
  return opsSince(p, before, await boardTip(fx, p));
}

const claimIdsOf = (ops: readonly Op[]): string[] => ops.filter((o): o is ClaimOp => o.type === 'claim').map((o) => o.claim_id);

const withRow = (b: Buffer, row: number, text: string): Buffer => {
  const ls = b.toString('utf8').split('\n');
  ls[row - 1] = text;
  return Buffer.from(ls.join('\n'), 'utf8');
};

const MP = 'src/m.py';
const OTHER = 'src/other.py';

/** The 15-row module: units a 1–2, b 5–7, c 10–15. */
const M15 = (): Buffer =>
  buf([
    'def a():',          // 1
    '    return 1',      // 2
    '',                  // 3
    '',                  // 4
    'def b(x):',         // 5
    '    y = x + 1',     // 6
    '    return y',      // 7
    '',                  // 8
    '',                  // 9
    'def c():',          // 10
    '    v = 3',         // 11
    '    w = v * 2',     // 12
    '    u = w + 1',     // 13
    '    return u',      // 14
    '',                  // 15
  ].join('\n'));
const M15_B2 = (): Buffer => Buffer.from(M15().toString('utf8').replace('    y = x + 1', '    y = x + 2'), 'utf8');
const OTHER1 = (): Buffer => buf('export const other = 1;\n');

/** This peer's own gate binding: regionGate over the view its RegionHost carries at call time (R4-77, X-15). */
const ownGate = (host: RegionHost): PublishGatePort => {
  const port = (): PublishGatePort => regionGate(claimGateHost(host.get()));
  return {
    gate: async (repo, tip, A, R, paths, csIds) => port().gate(repo, tip, A, R, paths, csIds),
    claimStillBlocks: async (r) => port().claimStillBlocks(r),
  };
};
const GATE = (deps: { regions: { host: RegionHost } }): { gate: PublishGatePort } => ({ gate: ownGate(deps.regions.host) });

/** The remote board's claims across its whole first-parent chain (ops accumulate) and the live head of its
 *  newest commit (the first walk step — the walk runs newest → oldest). */
async function boardOf(fx: Fx, p: Peer): Promise<{ claims: ClaimOp[]; liveCode: Oid }> {
  const b = await remoteBoard(fx, p);
  assert.ok(b !== undefined, 'a remote board');
  const start = parseOid(b);
  assert.ok(start !== null, 'a board oid');
  const bc0 = await readBoardCommit(p.core.repo, start);
  const liveCode = bc0.liveCode;
  const claims: ClaimOp[] = [];
  let cur: Oid | null = start;
  for (let i = 0; i < 60 && cur !== null; i++) {
    const bc = await readBoardCommit(p.core.repo, cur);
    for (const l of bc.opsLines) {
      const o = parseOpLine(l);
      if (o !== null && o.type === 'claim') claims.push(o);
    }
    cur = bc.firstParent;
  }
  return { claims, liveCode };
}

/** The newest op of `claimId` on the board — the walk collects ops newest-first, so the first match. */
const latest = (claims: readonly ClaimOp[], claimId: string): ClaimOp | undefined =>
  claims.find((o) => o.claim_id === claimId);

/** The peer's K3 pin whose claim guard names `claimId` (a made B1 record), or undefined. */
function claimPinOf(p: Peer, claimId: string): string | undefined {
  return p.core.holds.nonTerminal().find((r) => r.guards.some((g) => guardName(g) === 'claim' && g.name.slice('claim:'.length) === claimId))?.id;
}

/** The seat's confirmed edit, captured (the ready CS the engine's own loop then composes at its publish). */
async function editCaptured(fx: Fx, p: Peer, bytes: Buffer): Promise<void> {
  const seat = scriptedSeat(p);
  await seat.edit(MP, bytes);
  await editAndCapture(fx, p, { [MP]: bytes });
}

test('T-REG-19: a precheck-blocked composition aborts the build, the restart loop\u2019s recomposition pins the group and a later window lands it', { timeout: 120_000 }, async () => {
  const fx = await makeEngines('claim-race-block', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() }, ports: GATE });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    // peer 1 holds b (rows 5–7) from the board.
    const held = await landClaim(fx, 1, { seat: 'w1', path: MP, ranges: [[5, 7]] });
    // peer 0's confirmed edit of b: the ready CS composes with the slot's claim fill, which touches the held
    // record — B1 pins the group whole (K3) before anything is built, the CS is dropped, and the board-only
    // build of the initiating slot's fill meets the same record at the precheck (REG-22): the store block
    // (R4-28), the slot demoted and the fill dropped with the aborted intent (nothing of the claim pushed).
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k = p0.core.claims.drafts()[0]!.claimId;
    await editAndCapture(fx, p0, { [MP]: M15_B2() });
    await fx.rounds(8, 120_000);
    assert.ok(claimPinOf(p0, held) !== undefined, `the K3 pin: ${JSON.stringify(p0.core.holds.nonTerminal().map((r) => r.guards))}`);
    const { claims } = await boardOf(fx, p0);
    assert.equal(claims.some((o) => o.claim_id === k), false, 'the blocked CS was dropped, its claim is not on the board');
    assert.equal(claims.some((o) => o.claim_id === held), true, 'the covering claim is on the board');
    assert.equal(p0.core.claims.blockedAll().some(([, ov]) => ov === held), true, `the store block: ${JSON.stringify(p0.core.claims.blockedAll())}`);
    const slot = p0.core.outbox.claimSlotView(k);
    assert.ok(slot !== null, 'the draft keeps its slot');
    assert.equal(slot.initiates, false, 'the blocked slot stopped initiating (no empty-commit storm)');
    // A later window: peer 1 releases, the CS composes clean and publishes with the claim riding the code commit.
    await landRelease(fx, 1, [held], 'explicit');
    await fx.rounds(8, 120_000);
    const { claims: after, liveCode } = await boardOf(fx, p0);
    const op = latest(after, k);
    assert.ok(op !== undefined, 'the CS published after the release');
    assert.equal(op.anchor, liveCode, 'the claim anchored at the code commit');
    assert.equal(liveCode, await remoteLiveCode(fx, p0), 'the push rode the live ref');
    assert.deepEqual(p0.core.claims.blockedAll(), [], 'the release cleared the store block (EMIT step 5)');
    assert.equal(claimPinOf(p0, held), undefined, 'the released claim resolved the pin');
  } finally { await fx.cleanup(); }
});

test('an idle peer whose only op is a blocked slot\u2019s claim never pushes until the overlap resolves', { timeout: 120_000 }, async () => {
  const fx = await makeEngines('claim-race-idle', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() }, ports: GATE });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    const held = await landClaim(fx, 1, { seat: 'w1', path: MP, ranges: [[5, 7]] });
    await prep(p0);
    await editCaptured(fx, p0, M15_B2());
    await fx.rounds(8, 120_000);   // the pin, the precheck block and the demotion all settle
    const attempts = pushCalls(p0);
    await fx.rounds(6, 120_000);
    assert.equal(pushCalls(p0), attempts, 'no push while the only op is the blocked slot\u2019s claim');
    // The resolution: peer 1 releases; the next window publishes the CS and the claim rides the code commit.
    await landRelease(fx, 1, [held], 'explicit');
    await fx.rounds(8, 120_000);
    const { claims, liveCode } = await boardOf(fx, p0);
    const op = latest(claims, p0.core.claims.drafts()[0]!.claimId);
    assert.ok(op !== undefined, 'the claim landed after the release');
    assert.equal(op.anchor, liveCode, 'anchored at the code commit');
  } finally { await fx.cleanup(); }
});

test('the EMIT seam contract: findTargets, draftFill and claimPrecheck answer the same fill and block the engine build hit', { timeout: 120_000 }, async () => {
  const fx = await makeEngines('claim-race-seam', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() }, ports: GATE });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    const held = await landClaim(fx, 1, { seat: 'w1', path: MP, ranges: [[5, 7]] });
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());   // the draft, never published: the seam answers before any build
    const draft = p0.core.claims.drafts()[0]!;
    const it = await prep(p0);
    const host = claimHostOf(p0.core);
    const liveCode = await remoteLiveCode(fx, p0);
    const liveTree = await p0.core.repo.readTreeMap(liveCode);
    const inp: EmitInput = { host, liveCode, liveTree, changedPaths: new Set(diffPaths(it.tipMap, liveTree)), state: it.fold };
    const targets = findTargets(inp);
    assert.deepEqual(targets.map((t) => t.claimId), [draft.claimId], 'every confirmed draft is a target (R4-32)');
    const fill = await draftFill(host, draft, liveCode, liveTree);
    assert.ok(fill !== null, 'the EMIT verdict fills the target');
    assert.equal(fill.path, MP);
    assert.equal(fill.holder.peer, p0.core.peerId);
    assert.deepEqual(fill.ranges, [[5, 7]], 'the fill covers b at the tip');
    const blocks = claimPrecheck([fill], it.fold, host);
    assert.equal(blocks.length, 1, JSON.stringify(blocks));
    assert.equal(blocks[0]!.claimId, draft.claimId, 'the block names the op\u2019s claim');
    assert.equal(blocks[0]!.overlaps, held, 'the block names the covering claim (the engine\u2019s precheck block)');
  } finally { await fx.cleanup(); }
});

// ---- F4 (a4-emit): the draft lifetime, own records, the empty-commit storm and the precheck miss ----

test('F4-70/F4-71: a landed claim\u2019s draft is gone, its own HELD record is EMIT\u2019s target, and a release{explicit} sticks across 20 unrelated pushes', T10, async () => {
  const fx = await makeEngines('claim-race-draftlife', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k = p0.core.claims.drafts()[0]!.claimId;
    await pump(fx, p0);   // the board-only push lands seat_start and k
    const it = await prep(p0);
    assert.equal(it.fold.claims[k]?.state, 'HELD', 'the claim landed');
    // F4-70 (1): the folded record took over; the store holds no draft for k (its srcBlob pin left with it).
    assert.deepEqual(p0.core.claims.drafts().map((d) => d.claimId), [], 'no draft for the landed claim');
    // F4-71: the own HELD record is EMIT's target on a change of its path \u2014 a record target, not a draft.
    const host = claimHostOf(p0.core);
    assert.ok(host.localSeats().has(seat.seat), `localSeats names the seat id: ${JSON.stringify([...host.localSeats()])}`);
    const targets = findTargets({ host, liveCode: it.tip, liveTree: it.tipMap, changedPaths: new Set([MP]), state: it.fold });
    assert.deepEqual(targets.map((t) => ({ id: t.claimId, draft: t.draft !== null, rec: t.rec !== null })), [{ id: k, draft: false, rec: true }]);
    // F4-70 (2): release{explicit} lands \u2192 RELEASED, and no later push re-sends the claim (PRO-24, R4-28).
    p0.core.outbox.add({ type: 'release', claim_ids: [k], reason: 'explicit' });
    await pump(fx, p0);
    assert.equal((await prep(p0)).fold.claims[k]?.state, 'RELEASED', 'the release landed');
    for (let i = 0; i < 20; i++) {
      const ops = await unrelatedPush(fx, p0);
      assert.deepEqual(claimIdsOf(ops), [], `unrelated push ${i + 1}: no claim op re-sent`);
    }
    assert.equal((await prep(p0)).fold.claims[k]?.state, 'RELEASED', 'the release sticks after 20 unrelated pushes');
  } finally { await fx.cleanup(); }
});

test('T-PRO-05: a validator-rejected own claim is not K3, raises CLAIM_REJECTED once and is never re-sent', T10, async () => {
  const fx = await makeEngines('claim-race-tpro05', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    // The live code first moves once (an unrelated code push), so it has a parent every clone holds.
    const live0 = await remoteLiveCode(fx, p0);
    const { it: itO } = await editAndCapture(fx, p0, { [OTHER]: buf('export const other = 2;\n') });
    await publishStep(p0.core, itO);
    for (let i = 0; i < 10 && (await remoteLiveCode(fx, p0)) === live0; i++) {
      fx.advance(120_000);
      await publishStep(p0.core, await prep(p0));
    }
    assert.notEqual(await remoteLiveCode(fx, p0), live0, 'the live code moved');
    await prep(p0);
    // Test-only (plan :2757): every fill of p0 is anchored at the parent of the live code, so the op folds
    // claim_invalid with reason 'anchor' (PRO-17's anchor row, C4-26).
    const parent = live0;
    const outbox = p0.core.outbox;
    const fill = outbox.fillClaim.bind(outbox);
    outbox.fillClaim = (id, c) => fill(id, { ...c, anchor: parent });
    const rejected0 = fx.trace.ofKind('claim').filter((e) => e.action === 'rejected').length;
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k = p0.core.claims.drafts()[0]!.claimId;
    const start = await boardTip(fx, p0);
    await pump(fx, p0);
    const it = await prep(p0);
    assert.ok(claimIdsOf(await opsSince(p0, start, await boardTip(fx, p0))).includes(k), 'the op was pushed once');
    assert.equal(it.fold.claims[k], undefined, 'the op folded invalid: no record');
    assert.deepEqual(p0.core.holdCode, { code: 'CLAIM_REJECTED', params: { claim_id: k, reason: 'anchor' } });
    assert.equal(claimPinOf(p0, k), undefined, 'not K3: no PIN');
    assert.deepEqual(p0.core.claims.blockedAll(), [], 'no CS block');
    assert.deepEqual(p0.core.claims.drafts().map((d) => d.claimId), [k], 'k stays a TENTATIVE draft');
    // Never re-sent: 20 rounds, each with an unrelated push of p0's.
    for (let i = 0; i < 20; i++) {
      const ops = await unrelatedPush(fx, p0);
      assert.deepEqual(claimIdsOf(ops), [], `round ${i + 1}: the rejected op is never re-sent`);
    }
    assert.equal(fx.trace.ofKind('claim').filter((e) => e.action === 'rejected').length - rejected0, 1, 'one rejected trace');
    // A second forced rejection of (k, anchor): the seat's changed edit re-drafts k (reuse) and re-sends it once;
    // it folds invalid again and raises no second code (PRO-38).
    p0.core.holdCode = null;
    await seat.edit(MP, withRow(M15(), 6, '    y = x + 3'));
    assert.deepEqual(p0.core.claims.drafts().map((d) => d.claimId), [k], 'the changed edit reuses k');
    await pump(fx, p0);
    await prep(p0);
    assert.equal(p0.core.holdCode, null, 'no second CLAIM_REJECTED for (k, anchor)');
    assert.equal(fx.trace.ofKind('claim').filter((e) => e.action === 'rejected').length - rejected0, 1, 'still one rejected trace');
  } finally { await fx.cleanup(); }
});

test('F4-72: an initiating slot EMIT can no longer fill makes no further push (no empty-commit storm)', T10, async () => {
  const fx = await makeEngines('claim-race-emptystorm', { n: 2, files: { [MP]: M15() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k = p0.core.claims.drafts()[0]!.claimId;
    assert.equal(p0.core.outbox.claimSlotView(k)?.initiates, true, 'the confirm slotted the draft, initiating');
    // p1 deletes b (rows 5\u20139) and lands its code before p0 pushes.
    const rows = M15().toString('utf8').split('\n');
    const { it: it1 } = await editAndCapture(fx, p1, { [MP]: Buffer.from([...rows.slice(0, 4), ...rows.slice(9)].join('\n'), 'utf8') });
    await publishStep(p1.core, it1);
    let code: Oid | null = null;
    for (let i = 0; i < 10 && code === null; i++) {
      await pump(fx, p1);
      code = (await publishStep(p1.core, await prep(p1))).c;
      if (code === null) fx.advance(120_000);
    }
    assert.ok(code !== null, 'p1 landed the deletion of b');
    // p0's windows until its one real op (the seat_start) lands.
    for (let i = 0; i < 10 && p0.core.outbox.size > 0; i++) {
      fx.advance(120_000);
      await publishStep(p0.core, await prep(p0));
    }
    assert.equal(p0.core.outbox.size, 0, 'the seat_start landed');
    const attempts = pushCalls(p0);
    for (let w = 0; w < 4; w++) {
      fx.advance(120_000);
      await publishStep(p0.core, await prep(p0));
    }
    assert.equal(pushCalls(p0) - attempts, 0, 'no push attempt in the next 4 windows');
    assert.equal(p0.core.outbox.claimSlotView(k)?.initiates ?? false, false, 'the unfillable slot no longer initiates');
  } finally { await fx.cleanup(); }
});

test('F4-73: a foreign anchor whose lines are not cached never throws the build \u2014 the build reads them, the precheck blocks, and no push carries the claim', T10, async () => {
  const fx = await makeEngines('claim-race-precheckmiss', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const held = await landClaim(fx, 1, { seat: 'w1', path: MP, ranges: [[5, 7]] });   // anchored on M15's blob X
    const X = blobIdOf(M15());
    // p0 changes c (row 12) and lands it: TIP[m.py] = Y \u2260 X while p1's record stays anchored on X.
    const Y = withRow(M15(), 12, '    w = v * 3');
    const { it: itC } = await editAndCapture(fx, p0, { [MP]: Y });
    await publishStep(p0.core, itC);
    for (let i = 0; i < 10 && (await treeOf(p0, await remoteLiveCode(fx, p0))).get(MP)?.oid !== blobIdOf(Y); i++) {
      fx.advance(120_000);
      await publishStep(p0.core, await prep(p0));
    }
    assert.equal((await treeOf(p0, await remoteLiveCode(fx, p0))).get(MP)?.oid, blobIdOf(Y), 'TIP carries Y');
    // X's line array leaves p0's cache (an LRU eviction, or a restart that never parsed it): a miss for the precheck.
    const cache = p0.core.claims.cache;
    const lines = cache.lines.bind(cache);
    cache.lines = (ref) => (ref === X ? undefined : lines(ref));
    const seat = scriptedSeat(p0);
    await seat.edit(MP, withRow(Y, 6, '    y = x + 2'));
    const k0 = p0.core.claims.drafts()[0]!.claimId;
    const start = await boardTip(fx, p0);
    let threw: unknown = null;
    for (let i = 0; i < 10 && p0.core.outbox.size > 0; i++) {
      fx.advance(120_000);
      try {
        await publishStep(p0.core, await prep(p0));
      } catch (e) {
        threw = e;
        break;
      }
    }
    assert.equal(threw, null, `publishStep threw: ${String(threw)}`);
    assert.equal(p0.core.outbox.size, 0, 'the window\u2019s other op (the seat_start) landed');
    // ROBUST I-1: the build reads the missing line array itself (as the merge checks' load does), so the precheck
    // decides and blocks (REG-22, R4-28) instead of letting the pair through to fold claim_overlap and be re-sent.
    assert.deepEqual(claimIdsOf(await opsSince(p0, start, await boardTip(fx, p0))).filter((id) => id === k0), [], 'k0 was never pushed');
    assert.equal(p0.core.claims.blockedBy(seat.csId), held, 'the precheck blocks the CS on p1\u2019s claim');
    // Later pushes of any kind never carry it while the overlap stands (R4-35: never re-sent unchanged).
    for (let i = 0; i < 3; i++) {
      const ops = await unrelatedPush(fx, p0);
      assert.deepEqual(claimIdsOf(ops).filter((id) => id === k0), [], `later push ${i + 1}: k0 is not re-sent`);
    }
    assert.equal((await prep(p0)).fold.claims[k0], undefined, 'no record for k0');
    // ROBUST M-2 / SPEC M-1: the blocked slot stopped initiating; the seat's next (changed) confirm of k0 makes it
    // initiate again (R4-35: a new or changed draft starts a push).
    assert.equal(p0.core.outbox.claimSlotView(k0)?.initiates, false, 'the blocked slot does not initiate');
    await seat.edit(MP, withRow(Y, 6, '    y = x + 3'));
    assert.deepEqual(p0.core.claims.drafts().map((d) => d.claimId), [k0], 'the changed confirm reuses k0');
    assert.equal(p0.core.outbox.claimSlotView(k0)?.initiates, true, 'the changed draft initiates again');
  } finally { await fx.cleanup(); }
});

test('F4-70 seat end: once a seat’s seat_end is queued its TENTATIVE drafts and slots are gone and no push carries them (PRO-20, plan :2493)', T10, async () => {
  const fx = await makeEngines('claim-race-seatend', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k = p0.core.claims.drafts()[0]!.claimId;
    assert.ok(p0.core.outbox.claimSlotView(k) !== null, 'the draft has its slot');
    // The production seat end (src/claude/daemon/seats.ts): one seat_end draft for the seat — the scripted seat's own
    // end() also discards the drafts by hand, so this cell queues the op the way the daemon does and nothing else.
    p0.core.outbox.add({ type: 'seat_end', seat_id: seat.seat, permission_mode: 'default' });
    const start = await boardTip(fx, p0);
    await pump(fx, p0);
    const ops = await opsSince(p0, start, await boardTip(fx, p0));
    assert.deepEqual(ops.map((o) => o.type).filter((t) => t === 'seat_start' || t === 'seat_end'), ['seat_start', 'seat_end'], 'the seat ops landed');
    assert.deepEqual(claimIdsOf(ops), [], 'no claim op of the ended seat was pushed');
    assert.deepEqual(p0.core.claims.drafts(), [], 'its draft is discarded (and unpinned)');
    assert.deepEqual(p0.core.outbox.claimSlots(), [], 'its slot is gone');
    await prep(p0);
    assert.deepEqual(p0.core.claims.drafts(), [], 'still none after the seat_end folded');
  } finally { await fx.cleanup(); }
});

test('the race across a CAS loss: the rebuilt intent drops the op and blocks the CS, and the window’s code still publishes (T-REG-19, OQ-12; plan :2755, F4-74)', T10, async () => {
  const fx = await makeEngines('claim-race-cas', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);
    // p0: a seat's confirmed edit of b (the claim k0, not yet on the board) and a human CS on the other path.
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k0 = p0.core.claims.drafts()[0]!.claimId;
    const { it: itO } = await editAndCapture(fx, p0, { [OTHER]: buf('export const other = 2;\n') });
    // p1 lands its claim on b while p0's intent (built without it) is parked at publish.beforePush.
    // The scheduler is shared by both peers: p1's own push inside landClaim yields at publish.beforePush too, so the
    // hook marks itself fired before it lands anything (as emitPublish's CAS-loss cell does).
    let held: string | null = null;
    let fired = false;
    fx.scheduler.onYield = async (name) => {
      if (name !== 'publish.beforePush' || fired) return;
      fired = true;
      held = await landClaim(fx, 1, { seat: 'w1', path: MP, ranges: [[5, 7]] });
    };
    const start = await boardTip(fx, p0);
    let r = await publishStep(p0.core, itO);
    for (let i = 0; i < 10 && held === null; i++) {
      fx.advance(120_000);
      r = await publishStep(p0.core, await prep(p0));
    }
    fx.scheduler.onYield = null;
    assert.ok(held !== null, 'p1 landed during p0’s parked push');
    assert.equal(r.outcome, 'lease_lost', `the parked push lost the CAS: ${JSON.stringify(r)}`);
    // The rebuild at the new tip: the precheck meets p1's record — k0 is dropped, its CS blocked; the code goes out.
    for (let i = 0; i < 10 && (await treeOf(p0, await remoteLiveCode(fx, p0))).get(OTHER)?.oid !== blobIdOf(buf('export const other = 2;\n')); i++) {
      fx.advance(120_000);
      await publishStep(p0.core, await prep(p0));
    }
    assert.equal((await treeOf(p0, await remoteLiveCode(fx, p0))).get(OTHER)?.oid, blobIdOf(buf('export const other = 2;\n')), 'the window’s code published');
    assert.deepEqual(claimIdsOf(await opsSince(p0, start, await boardTip(fx, p0))).filter((id) => id === k0), [], 'k0 is in no pushed ops.jsonl');
    assert.equal(p0.core.claims.blockedBy(seat.csId), held, 'its CS is blocked on p1’s claim');
  } finally { await fx.cleanup(); }
});

test('a generic-check rejection of an own claim op is renumbered and never K3 (PRO-24 bullet 1, R4-28)', T10, async () => {
  const fx = await makeEngines('claim-race-generic', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    await seat.edit(MP, M15_B2());
    const k = p0.core.claims.drafts()[0]!.claimId;
    const self = { peer: p0.core.peerId, epoch: p0.core.view!.meta.epoch };
    let next = 40;
    const id0 = p0.core.outbox.allocateClaimSlot(k, { next: () => next++ }, self);
    // The fold reports a generic-check rejection of k's op (no claimReason: a generic row, PRO-24 bullet 1).
    const folder = p0.core.folder;
    const take = folder.takeClaimRejections.bind(folder);
    folder.takeClaimRejections = () => [{ type: 'claim', reason: 'generic', claimId: k, opId: id0 } as unknown as ReturnType<typeof take>[number]];
    const code0 = p0.core.holdCode;
    claimRejectionStep(p0.core);
    folder.takeClaimRejections = take;
    assert.deepEqual(p0.core.claims.blockedAll(), [], 'no blockCs');
    assert.equal(p0.core.holdCode, code0, 'no code');
    assert.ok(p0.core.outbox.claimSlots().includes(k), 'the slot is kept');
    assert.deepEqual(p0.core.claims.drafts().map((d) => d.claimId), [k], 'the draft is kept');
    // renumberAtOrBelow re-numbers the kept slot like any op (PRO-09).
    p0.core.outbox.renumberAtOrBelow(40, { next: () => next++ }, self);
    const id1 = p0.core.outbox.allocateClaimSlot(k, { next: () => next++ }, self);
    assert.notEqual(id1, id0, `renumbered: ${id0} -> ${id1}`);
    assert.ok(Number(id1.slice(id1.lastIndexOf('/') + 1)) > 40);
  } finally { await fx.cleanup(); }
});

test('a restart drops unemitted drafts and unlanded claim slots (R4-31, 2Q-18)', T10, async () => {
  const fx = await makeEngines('claim-race-restart', { n: 2, files: { [MP]: M15(), [OTHER]: OTHER1() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    // One edit: b changed (its unit is in TIP: an initiating slot) and a new unit d appended (local-only: no slot).
    const withD = Buffer.concat([M15_B2(), buf('\n\ndef d():\n    return 4\n')]);
    await seat.edit(MP, withD);
    const drafts = p0.core.claims.drafts();
    assert.equal(drafts.length, 2, JSON.stringify(drafts.map((d) => d.srcRanges)));
    const kb = drafts.find((d) => d.srcRanges[0]![0] === 5)!.claimId;
    const kd = drafts.find((d) => d.claimId !== kb)!.claimId;
    assert.ok(p0.core.outbox.claimSlotView(kb) !== null, 'b has its slot');
    assert.equal(p0.core.outbox.claimSlotView(kd), null, 'd is local-only: no slot');
    let next = 900;
    const id = p0.core.outbox.allocateClaimSlot(kb, { next: () => next++ }, { peer: p0.core.peerId, epoch: p0.core.view!.meta.epoch });
    assert.ok(id.endsWith('/900'), id);
    // The slot also carries a fill (as a build leaves it): its entry exists, and the journaled form still omits it.
    const tipNow = p0.core.leasedFold!.tip;
    const fill = await draftFill(claimHostOf(p0.core), drafts.find((d) => d.claimId === kb)!, tipNow, p0.core.revertTreesNow()!.TIP);
    assert.ok(fill !== null, 'b fills at the tip');
    p0.core.outbox.fillClaim(kb, fill);
    assert.equal(p0.core.outbox.size, 2, 'the seat_start and the filled slot’s entry');
    assert.equal(JSON.stringify(p0.core.outbox.toJson()).includes('"claim"'), false, 'the journaled outbox form holds no claim');
    await restartEngine(p0);
    assert.deepEqual(p0.core.claims.drafts(), [], 'no draft after the restart');
    assert.deepEqual(p0.core.outbox.claimSlots(), [], 'no claim slot after the restart');
    assert.equal(JSON.stringify(p0.core.view!.meta.outbox).includes('"claim"'), false, 'the journaled outbox has no slot');
    // The seat's next edit of b drafts again.
    await prep(p0);
    const again = scriptedSeat(p0);
    await again.edit(MP, M15_B2());
    assert.equal(p0.core.claims.drafts().length, 1, 'the next edit of b drafts again');
  } finally { await fx.cleanup(); }
});
