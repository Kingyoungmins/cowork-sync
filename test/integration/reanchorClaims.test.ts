// Plan 4 Task 16 (PRO-25's claim half, B2-05's recover clause, R4-33): a re-anchor drops the old epoch's claim
// slots and drafts, and the refold's own-epoch join releases the old epoch's claims (fold.ts's join rule) —
// `test/integration/reanchorClaims.test.ts`, plan cell "PRO-25 re-anchor mode drops old-epoch claim slots and
// drafts; the old claims fold RELEASED superseded".
// The T-PRO-40 fold-half cell (a refold over a diverged chain resolves claim inputs per commit and equals a fresh
// fold) is the refold machinery already exercised here through recover's rebuilt fold equality and is added with
// Plan 6's O-1 resolver wiring; this file carries the PRO-25 cell now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import { parseOpId } from '../../src/board/ids.js';
import { newClaimId } from '../../src/claims/store.js';
import { recover, type RecoverResult } from '../../src/engine/recover.js';
import type { Oid } from '../../src/git/oid.js';
import type { CoreFixture, PeerFixture } from '../helpers/coreFixture.js';
import { landClaim } from '../helpers/claimBoard.js';
import { catchUp, forceRemote, poll } from '../helpers/incidentFixture.js';
import { buf, withCores } from '../helpers/publishHelpers.js';

const PAST_WINDOW_MS = 11_000;

const FILES: Record<string, Buffer> = {
  'README.md': buf('# reanchor claims fixture\n'),
  'x.txt': buf('x v0\n'),
  'y.txt': buf('y v0\n'),
};

const LABEL_EMPTY = { kind: '', qualname: '', simple: '', type: '', disc: '' };

async function detect(fx: CoreFixture, p: PeerFixture): Promise<void> {
  assert.equal((await poll(p)).incident, true, `${p.name}: INCIDENT`);
  fx.advance(PAST_WINDOW_MS);
  assert.equal((await poll(p)).incident, true);
}

function okPreview(r: RecoverResult): asserts r is Extract<RecoverResult, { ok: true }> {
  assert.ok(r.ok, `recover refused: ${JSON.stringify(r)}`);
}

/** px follows the board by folding (a poll): a board-only commit (a claim or a join) applies nothing, so `laB` —
 *  which only an apply moves (02 §3.5's apply row) — does not follow it; `catchUp`'s laB pin holds for a peer
 *  whose own publish or a live-code change applies (py's own pushes and the team's file pushes keep py fresh). */
async function foldUp(fx: CoreFixture, p: PeerFixture): Promise<void> {
  const r = await poll(p);
  assert.equal(r.incident, false, `${p.name}: unexpected incident while catching up`);
}

test('PRO-25 re-anchor drops the old epoch\'s claim slot and drafts; the refold releases the old claims as RELEASED superseded under the new-epoch join', async () => {
  await withCores('p4-reanchor-claims', { n: 2, files: FILES }, async (fx) => {
    const [px, py] = [fx.peers[0]!, fx.peers[1]!];
    const refs = py.core.refs;
    // B1 (X). Y lands claim k: its board-only commit Bk rides B1 and stays an ANCESTOR of everything that follows —
    // the restore below keeps it, and the refolded fold of the recovered tip still carries k's row.
    const { board: B1 } = await fx.pushTeamChange({ 'x.txt': buf('x v1\n') });
    const k = await landClaim(fx, 1, { seat: 'w1', path: 'x.txt', ranges: [[1, 1]] });
    await foldUp(fx, px);
    await catchUp(fx, py);   // py's landClaim loop's last prep folds the board BEFORE its push: fold the tip that carries k
    // The claim's board-only commit (k's row is folded here; the refold's input).
    const Bk = (await fx.remote.refs())[refs.remoteBoard] as Oid;
    const kRec0 = py.core.leasedFold?.state.claims[k];
    assert.ok(kRec0 !== undefined, 'k folded');
    assert.equal(kRec0.state, 'HELD');
    const seatId = kRec0.holder.seat;
    const epoch0 = py.core.view!.meta.epoch;
    assert.equal(kRec0.holder.epoch, epoch0);

    // The team pushes twice (both ride k's commit — it stays an ancestor of the chain); px folds the second so its
    // own tip is BEYOND the rewind target below (T == la_B would be "nothing new", incident.ts's order).
    const { board: B2x } = await fx.pushTeamChange({ 'x.txt': buf('x v2\n') });
    assert.notEqual(B2x, Bk);
    await foldUp(fx, px);
    await catchUp(fx, py);
    const { board: B3x } = await fx.pushTeamChange({ 'x.txt': buf('x v3\n') });
    await foldUp(fx, px);
    // Y's second own commit k0 rides B3x — a CHILD of the restore's X, so the restore drops it and py's LA_B (k0's
    // commit) is off the restored chain: the re-anchor's trigger. px never folds it (foldUp(px) would move its laB).
    const k0 = await landClaim(fx, 1, { seat: 'w1', path: 'x.txt', ranges: [[8, 9]], csId: `${seatId}/5` });
    // One synthetic change rides k0's commit and py APPLIES it — py's laB := B4y2 (px never folds it: its laB stays
    // B3x, the restore's X). The restore drops B4y2 with k0's commit, so py's laB is off the restored chain (the
    // template's late peer: its laB was its own applied commit on the doomed segment).
    const { board: B4y2 } = await fx.pushTeamChange({ 'y2.txt': buf('y2 on the doomed segment\n') });
    await catchUp(fx, py);
    const pxLaB = px.core.view!.laB;
    assert.equal(pxLaB, B3x);

    // A filled, unlanded slot k2 and a confirmed draft d live only in memory (R4-31): nothing landed for them.
    // They are built NOW, after Y's last landed publish (a slot's fill entry is an outbox entry: EMIT's land loop
    // would sit on it and never reach outbox.size 0).
    const k2 = newClaimId(py.core.deps.ports.random);
    py.core.outbox.addClaimSlot(k2, { initiates: true });
    py.core.outbox.fillClaim(k2, {
      type: 'claim', claim_id: k2, path: 'x.txt', anchor: kRec0.anchor, base_blob: kRec0.base_blob as Oid, ranges: [[2, 3]],
      tombstones: [], granularity: 'symbol', label: LABEL_EMPTY, regionSpec: py.core.deps.regionSpec,
      cs_id: `${seatId}/2`, holder: { peer: py.core.peerId, seat: seatId, agent: 'main' },
    });
    const d = newClaimId(py.core.deps.ports.random);
    py.core.claims.putDraft({
      claimId: d, seat: { peer: py.core.peerId, seat: seatId }, agent: 'main', csId: `${seatId}/3`, path: 'x.txt',
      srcBlob: kRec0.base_blob as Oid, srcRanges: [[4, 5]], granularity: 'symbol', label: LABEL_EMPTY,
    });
    assert.deepEqual(py.core.outbox.claimSlots(), [k2]);
    assert.equal(py.core.outbox.claimSlotView(k2)?.filled, true);
    assert.deepEqual(py.core.claims.drafts().map((x) => x.claimId), [d]);

    // The board rewinds to B2x; X detects it and restores ITS tip B3x (k's commit is B3x's ancestor: it survives;
    // k0's and B4y2's are not: dropped).
    await forceRemote(fx, px, refs.remoteBoard, B2x);
    await detect(fx, px);
    const px1 = await recover(px.core, null);
    okPreview(px1);
    assert.deepEqual([px1.preview.mode, px1.preview.X], ['restore', pxLaB]);
    okPreview(await recover(px.core, px1.preview.id));
    assert.equal((await fx.remote.refs())[refs.remoteBoard], pxLaB, 'the restore re-publishes X\'s own tip');
    await fx.pushTeamChange({ 't.txt': buf('t on the new chain\n') });
    const { board: Bn } = await fx.pushTeamChange({ 'x.txt': buf('x v4 on the new chain\n') });
    await foldUp(fx, px);

    // Y wakes with the incident (its own k0 commit and lease are off the chain) and re-anchors onto Bn in one
    // state update: no claim slot, no confirmed draft, the outbox rebuilt with the new epoch's join leading
    // (PRO-25's drop and the rebuild's own join).
    await detect(fx, py);
    const prev = await recover(py.core, null);
    okPreview(prev);
    assert.equal(prev.preview.mode, 'reanchor');
    okPreview(await recover(py.core, prev.preview.id));
    const view = py.core.view!;
    const epoch1 = view.meta.epoch;
    assert.notEqual(epoch1, epoch0, 'a new epoch');
    assert.deepEqual(py.core.outbox.claimSlots(), [], 'no claim slot after the re-anchor');
    assert.deepEqual(py.core.claims.drafts(), [], 'no confirmed draft after the re-anchor');
    const rebuilt = (view.meta.outbox as { entries: Array<{ draft: { type: string }; op: unknown }> }).entries;
    assert.deepEqual([rebuilt[0]!.draft.type, rebuilt[0]!.op], ['join', null], 'the new epoch\'s join leads');
    assert.equal(view.meta.fold_board, Bn, 'the refolded fold of the recovered tip persisted');

    // The rebuilt join lands; then every op Y sends names neither k, k0, k2 nor d, and the refold released the old
    // epoch's HELD k as RELEASED 'superseded' — the fold-set reason, never an op's — while k0's op (it rode the
    // destroyed segment) is not on the recovered chain at all.
    for (let i = 0; i < 6 && py.core.outbox.size > 0; i++) {
      fx.advance(PAST_WINDOW_MS);
      await poll(py);
    }
    assert.equal(py.core.outbox.size, 0, 'the rebuilt ops landed');
    await foldUp(fx, px);
    const kRec = px.core.leasedFold?.state.claims[k];
    assert.ok(kRec !== undefined, 'k is on the recovered chain');
    assert.equal(kRec.state, 'RELEASED', 'the old epoch\'s claim left the fold');
    assert.equal(kRec.release_reason, 'superseded', 'the fold-set reason (never an op\'s)');
    assert.equal(px.core.leasedFold?.state.claims[k0], undefined, 'k0 is not on the recovered chain at all');
    const boardTip = (await fx.remote.refs())[refs.remoteBoard] as Oid;
    const own: Array<{ id: string; type: string; claim_id?: string }> = [];
    for (const c of await py.core.repo.firstParents(boardTip, Bn, 10)) {
      const ops = (await readBoardCommit(py.core.repo, c)).opsLines.map((l) => JSON.parse(l) as { id: string; type: string; claim_id?: string });
      own.unshift(...ops.filter((o) => parseOpId(o.id)?.peer === py.core.peerId));
    }
    assert.deepEqual(own.filter((o) => o.type !== 'hold').map((o) => o.type), ['join'], 'only the join (no claim op of k/k0/k2, no draft op)');
    assert.equal(own.some((o) => o.claim_id === k || o.claim_id === k0 || o.claim_id === k2 || o.claim_id === d), false);

    // The next confirmed edit drafts a new claim under the new epoch (REG-19's row keeps the writer's epoch). The
    // fold's join effect ends the old epoch's seats (fold.ts's join rule), so the seat re-starts under e2 — EMIT's
    // seat bookkeeping queues the seat_start (Plan 6 binds its emitter).
    py.core.outbox.add({ type: 'seat_start', seat_id: seatId, permission_mode: 'default' });
    const k3 = await landClaim(fx, 1, { seat: 'w1', path: 'x.txt', ranges: [[6, 7]], csId: `${seatId}/4` });
    await foldUp(fx, px);
    const k3Rec = px.core.leasedFold?.state.claims[k3];
    assert.ok(k3Rec !== undefined, 'k3 folded');
    assert.equal(k3Rec.holder.peer, py.core.peerId);
    assert.equal(k3Rec.holder.epoch, epoch1, 'the new claim is the new epoch\'s');
    assert.notEqual(k3, k);
  });
});
