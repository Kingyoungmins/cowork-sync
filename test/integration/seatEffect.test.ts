// The seat-effect integration tests (Plan 4 Task 11; plan lines 2492–2499) — tranche A: the scripted seat's
// PRO-20 bookkeeping, the engine's CONFIRM + Algorithm CLAIM run with the draft kept in daemon memory
// (A-10, R1-092, REG-35), the deferred confirm settling at the CS boundary with R[p] as the post-image
// (T-REG-27 (b), R2-A11, REG-29), R4-31's restart drop and R4-04's claim-free captures (humans and the
// recovered CS). Tranche B (the rejection step and T-REG-13's non-LIVE paths) follows in this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEngines } from '../helpers/engineFixture.js';
import { writeWork, type PeerFixture } from '../helpers/coreFixture.js';
import { buf, editAndCapture, prep, pushCalls } from '../helpers/publishHelpers.js';
import { restartCore } from '../helpers/startFixture.js';
import { scriptedSeat } from '../helpers/seats.js';
import { fixture } from '../helpers/regionFixtures.js';
import { testSnapshot } from '../helpers/regionRuntime.js';
import { settleDeferredConfirms, seatEffectStep, claimRejectionStep } from '../../src/engine/claimsStep.js';
import { Engine } from '../../src/engine/loop.js';
import { restart } from '../../src/engine/restart.js';
import type { TreeEntry } from '../../src/git/repo.js';
import type { SeatEffect, TurnContext } from '../../src/claims/types.js';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import { Folder, type OwnClaimRejection } from '../../src/board/fold.js';
import { generateBoard, importBoard, foldAll, honestCheckpoints } from '../helpers/foldBoard.js';
import { unitService } from '../helpers/regionUnitService.js';
import { fixtureContext, makeRepoFixture } from '../helpers/repoFixture.js';
import { claimInputsResolver } from '../../src/claims/foldInputs.js';
import { ClaimStore } from '../../src/claims/store.js';
import { GitRepo } from '../../src/git/repo.js';
import { parseOid } from '../../src/git/oid.js';
import { SnapshotStore } from '../../src/regions/snapshots.js';
import { TableCache } from '../../src/regions/cache.js';
import { seededRandom } from '../../src/ports/random.js';
import { TraceRecorder } from '../sim/traceRecorder.js';
import { nr, pair as holdPair } from '../helpers/holdOpsFixture.js';
import type { PeerId } from '../../src/board/ids.js';
import type { WriterId } from '../../src/board/boardCommit.js';
import type { BlobRef } from '../../src/regions/types.js';
import type { EngineCore } from '../../src/engine/core.js';

const T = { timeout: 10 * 60_000 };
const P = 'src/p.py';
const editCrlf = (b: Buffer, row: number, text: string): Buffer => {
  const parts = b.toString('utf8').split('\r\n');
  parts[row - 1] = text;
  return Buffer.from(parts.join('\r\n'), 'utf8');
};
const opTypes = (p: PeerFixture): readonly string[] => p.core.outbox.drafts().map((d) => String(d.type));
const TURN: TurnContext = { origin: 'prompt', firstConfirmedInTurn: new Set<string>() };

test('scriptedSeat queues seat_start before its first draft and seat_end with release{seat_end} at its end', T, async () => {
  const fx = await makeEngines('seat-bookkeeping', { n: 2, files: { [P]: buf('x = 1\n') } });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    await prep(p);   // the first prepareIteration builds the TIP map the seat's pre-image reads
    const seat = scriptedSeat(p);
    assert.deepEqual(opTypes(p), []);   // nothing queued before start()
    seat.start();
    assert.deepEqual(opTypes(p), ['seat_start']);   // PRO-20: the seat opens before any claim slot exists (Task 14's)
    const r = await seat.edit(P, buf('x = 2\n'));
    assert.equal(r.status, 'confirmed');
    assert.deepEqual(opTypes(p), ['seat_start']);   // the draft takes no outbox slot before Task 14 (A-10)
    seat.end();
    const drafts = p.core.outbox.drafts();
    assert.deepEqual(drafts.map((d) => d.type), ['seat_start', 'seat_end']);   // no folded claims → no release op
    assert.deepEqual(p.core.claims.drafts(), []);   // end() discards the seat's drafts
  } finally { await fx.cleanup(); }
});

test('Engine.seatEffect runs CONFIRM and Algorithm CLAIM and keeps the draft in daemon memory', T, async () => {
  const fx = await makeEngines('seat-draft', { n: 2, files: { [P]: fixture('big_wt.py') } });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    await prep(p);   // the first prepareIteration builds the TIP map the seat's pre-image reads
    const big = fixture('big_wt.py');
    const edited = editCrlf(big, 5337, '            price -= item.discount * 2');
    await writeWork(p, P, edited);
    const pushes0 = pushCalls(p);
    const seat = scriptedSeat(p);
    const r = await seat.edit(P, edited);
    assert.equal(r.status, 'confirmed');
    assert.equal(r.drafts.length, 1);
    assert.deepEqual(r.drafts[0]!.srcRanges, [[5331, 5339]]);   // compute_total's VERIFIED extent (04 §3.6)
    assert.deepEqual(p.core.claims.drafts().map((d) => d.srcRanges), [[[5331, 5339]]]);   // A-10: the step wrote it
    // Task 13 binds claimViewStep: the tier-1 source is the store's draft — the view lists it under the fold's tip.
    const view = p.engine.claimView();
    assert.deepEqual(view?.claims.map((c) => c.source), [{ kind: 'tentative', srcBlob: p.core.claims.drafts()[0]!.srcBlob, srcRanges: [[5331, 5339]] }]);
    const events = fx.trace.events.filter((e) => (e as { kind?: string }).kind === 'claim' && (e as { action?: string }).action === 'draft');
    assert.equal(events.length, 1);
    const ev = events[0] as unknown as { claim: string; cs: string; path: string; anchor: string | null; ranges: Array<[number, number]> };
    assert.deepEqual([ev.path, ev.anchor, ev.ranges], [P, null, [[5331, 5339]]]);
    assert.equal('label' in ev, false);   // no label on the draft event (2493)
    assert.equal(pushCalls(p), pushes0);   // no object, ref or registry commit is written (A-10, REG-35)
    assert.deepEqual(opTypes(p), ['seat_start']);
  } finally { await fx.cleanup(); }
});

test('a deferred confirm ends at the CS boundary with R[p] as the post-image (T-REG-27 (b))', T, async () => {
  const fx = await makeEngines('seat-deferred', { n: 2, files: { [P]: buf('a\nb\nc\nd\n') } });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    await prep(p);   // the first prepareIteration builds the TIP map the seat's pre-image reads
    const seat = scriptedSeat(p);
    const empty = Buffer.alloc(0);
    const r1 = await seat.edit(P, empty);   // one stable read, no confirming second read
    assert.equal(r1.status, 'deferred');
    assert.deepEqual(p.core.claims.deferred(seat.csId).map((d) => d.path), [P]);
    // The next stable read re-runs it for the same cs_id with the untorn verdict (the second read arrived).
    const pre = p.core.revertTreesNow()!.TIP.get(P)!.oid;
    const post = testSnapshot(p.core.regions.deps.snapshots, P, empty, 't27');
    const r2 = await p.engine.seatEffect({ seat: seat.seat, agent: 'main', csId: seat.csId, path: P, pre, post, secondRead: post, turn: TURN });
    assert.equal(r2.status, 'confirmed');
    assert.deepEqual(r2.hunksInBase.map((h) => [h.aLo, h.aHi, h.bLo, h.bHi]), [[1, 4, 1, 0]]);
    assert.deepEqual(p.core.claims.deferred(seat.csId), []);
    // In a variant the CS closes first: settleDeferredConfirms runs with the capture's R[p] and yields the
    // same hunks as an untorn run (R2-A11, REG-29).
    const seat2 = scriptedSeat(p);
    const r3 = await seat2.edit(P, empty);
    assert.equal(r3.status, 'deferred');
    const oid = await p.core.repo.hashBytes(empty, true);
    const R = new Map<string, TreeEntry>([[P, { path: P, mode: '100644', oid }]]);
    await settleDeferredConfirms(p.core, seat2.csId, R);
    assert.deepEqual(p.core.claims.deferred(seat2.csId), []);
    const untorn = await p.engine.seatEffect({ seat: seat2.seat, agent: 'main', csId: seat2.csId, path: P, pre, post, secondRead: post, turn: TURN });
    assert.equal(untorn.status, 'confirmed');
    assert.deepEqual(untorn.hunksInBase.map((h) => [h.aLo, h.aHi, h.bLo, h.bHi]), [[1, 4, 1, 0]]);
    assert.deepEqual(p.core.claims.drafts(), []);   // an emptied path drafts nothing (the absent-path form is EMIT's, Task 14)
  } finally { await fx.cleanup(); }
});

test('a restart drops every draft; the next confirmed edit drafts again (R4-31)', T, async () => {
  const fx = await makeEngines('seat-restart', { n: 2, files: { [P]: buf('a\nb\nc\nd\ne\nf\n') } });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    await prep(p);   // the first prepareIteration builds the TIP map the seat's pre-image reads
    const seat = scriptedSeat(p);
    const r = await seat.edit(P, buf('a\nb\nc\nd\ne\nf\nCHANGED\n'));
    assert.equal(r.status, 'confirmed');
    assert.equal(p.core.claims.drafts().length, 1);
    // RESTART: a fresh EngineCore over the same clone reads its state from disk; the in-memory drafts are gone.
    await restartCore(p);
    await restart(p.core);
    assert.deepEqual(p.core.claims.drafts(), []);
    await prep(p, true);   // the fresh core's TIP for the next edit's pre-image
    // scriptedSeat only calls engine.seatEffect — bound to the fresh core directly (Engine.create cannot take
    // the fixture's daemon.lock again).
    const eng2 = { seatEffect: (e: SeatEffect) => seatEffectStep(p.core, e) } as unknown as Engine;
    const seat2 = scriptedSeat({ engine: eng2, core: p.core });
    const r2 = await seat2.edit(P, buf('a\nb\nc\nd\ne\nf\nCHANGED\nCHANGED2\n'));
    assert.equal(r2.status, 'confirmed');
    assert.equal(p.core.claims.drafts().length, 1);   // the next confirmed edit drafts again
  } finally { await fx.cleanup(); }
});

test('a human CS and a recovered CS take no claim', T, async () => {
  const fx = await makeEngines('seat-noclaim', { n: 2, files: { [P]: buf('a\nb\nc\nd\ne\nf\n') } });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    await prep(p);   // TIP for the seat helper; the capture below runs in the same prepared state
    // A human edit (no seat hooks): the 20 s quiet period captures it as a human CS — no confirm, no draft.
    await editAndCapture(fx, p, { [P]: buf('a\nb\nc\nd\ne\nf\nCHANGED\n') });
    const rows0 = p.core.cs.table().cs.filter((e) => e.paths.includes(P));
    assert.ok(rows0.length >= 1, `the human CS captured the edit: ${JSON.stringify(p.core.cs.table().cs)}`);
    assert.ok(rows0.every((e) => e.origin === 'human'));
    assert.deepEqual(p.core.claims.drafts(), []);
    // The recovered CS after a restart (HLD-36): the unpublished deltas form one recovered CS; it runs no confirm.
    await restartCore(p);
    await restart(p.core);
    await prep(p, true);
    await editAndCapture(fx, p, { [P]: buf('a\nb\nc\nd\ne\nf\nCHANGED\nHUMAN2\n') });
    const rows1 = p.core.cs.table().cs.filter((e) => e.paths.includes(P));
    assert.ok(rows1.length >= 1, `the post-restart capture covered ${P}: ${JSON.stringify(p.core.cs.table().cs)}`);
    assert.ok(rows1.every((e) => e.seat === null), 'no seat CS row (a human or recovered origin only)');
    assert.deepEqual(p.core.claims.drafts(), []);   // COO-09: humans take no claims
  } finally { await fx.cleanup(); }
});

// ---- Tranche B: the rejection step (2497) and T-REG-13's non-LIVE paths (2496) ----

const b32Id = (c: string, t: string): string => `c${c.repeat(14)}${t}`;   // 16 lowercase base32 chars (R4-24)
/** The trace of the rejection cell's fake core (the engine fixtures carry their own). */
const fxTrace = new TraceRecorder();

const REJECT = '00000000000000000000000000000001';
const REJECT_EPOCH = '00000000000000000000000000000002';
const SEAT_A = 'aa112233445566778899aabbccddeeff';
const SEAT_B = 'bb112233445566778899aabbccddeeff';
const CID_A = b32Id('a', 'q');
const CID_B = b32Id('b', 'r');
const CID_C = b32Id('c', 's');
const README = 'README.md';

test('the rejection step: an overlap rejects the later claim with its partner and blocks the draft CS, base_blob raises CLAIM_REJECTED once, the fold release lands (2497)', T, async () => {
  const f = await makeRepoFixture('seat-reject');
  const svc = await unitService();
  try {
    const repo = new GitRepo(f.runner, f.paths, fixtureContext);
    // The live tree the claims read: importBoard's inline README.md — the probe import's live commit.
    const probeGen = generateBoard('seat-reject-probe', 3);
    const probe = await importBoard(repo, 'refs/cowork-test/se-p', probeGen, honestCheckpoints(foldAll(probeGen, REJECT, parseOid('a'.repeat(40)))));
    const liveRoot = (await repo.run(['rev-parse', `${probe.L0}^{tree}`])).stdout.toString('utf8').trim();
    const ls = await repo.run(['ls-tree', liveRoot]);
    const row = ls.stdout.toString('utf8').split(String.fromCharCode(10)).find((l) => l.includes(README))!;
    const blob = row.slice(12, row.indexOf(String.fromCharCode(9))).trim();

    const gen = generateBoard('seat-reject', 4);
    const claimOp = (seq: number, cid: string, seat: string, base: string): Record<string, Json> => ({
      id: `${REJECT}/${REJECT_EPOCH}/${seq}`, type: 'claim', claim_id: cid, path: README, anchor: liveRoot, base_blob: base,
      ranges: [[1, 1]], tombstones: [], granularity: 'file',
      label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' },
      regionSpec: 'rs-1', cs_id: `${seat}/1`, holder: { peer: REJECT, seat, agent: 'main' },
    });
    const releaseOp = (seq: number, cid: string): Record<string, Json> =>
      ({ id: `${REJECT}/${REJECT_EPOCH}/${seq}`, type: 'release', claim_ids: [cid], reason: 'explicit' });
    const line = (v: Record<string, Json>): string => canonicalJson(v);
    const w = (seq: number): WriterId => ({ peer: REJECT, epoch: REJECT_EPOCH, seq });
    gen.commits = [
      { writer: null, lines: [] },
      { writer: w(4), lines: [
        line({ id: `${REJECT}/${REJECT_EPOCH}/1`, type: 'join', display: 'Ada', plugin_version: '0', plugin_sha: '', proto: 1, regionSpec: 'rs-1', config_fingerprint: { filters: {}, autocrlf: '', eol_attrs: '', git: '2' }, coauthor_optin: false }),
        line({ id: `${REJECT}/${REJECT_EPOCH}/2`, type: 'seat_start', seat_id: SEAT_A, permission_mode: 'default' }),
        line({ id: `${REJECT}/${REJECT_EPOCH}/3`, type: 'seat_start', seat_id: SEAT_B, permission_mode: 'default' }),
      ] },
      // Two claims of the same path in one commit, different seats: the pair's answer is true (file granularity),
      // and the LATER op is the invalid one (PRO-17) — CID_B rejects with the partner CID_A; CID_A lands.
      { writer: w(7), lines: [line(claimOp(5, CID_A, SEAT_A, blob)), line(claimOp(6, CID_B, SEAT_B, blob))] },
      // The release of the landed CID_A, then a re-claim of the same seat with a wrong base_blob: no pair (the
      // same holder seat is never a partner), so REG-08's row decides — 'base_blob' (CID_C).
      { writer: w(10), lines: [line(releaseOp(8, CID_A)), line(claimOp(9, CID_C, SEAT_A, 'c'.repeat(40)))] },
    ];
    // The checkpoints must byte-match the resolver fold's at their heights (here: B0 only — claims land at
    // heights 2–3, so a resolver-free fold gives the same bytes; the fold.claim.test.ts technique).
    const states = foldAll(gen, REJECT, parseOid('a'.repeat(40)));
    await importBoard(repo, 'refs/cowork-test/se-b', gen, honestCheckpoints(states));
    const oids = (await repo.run(['rev-list', '--first-parent', '--reverse', 'refs/cowork-test/se-b/board'])).stdout.toString('utf8').split('\n').filter((x) => x.length > 0).map((x) => parseOid(x));

    // The store's draft of the rejected overlap claim (its CS is what the block names).
    const resolver = claimInputsResolver(repo, svc.s);
    const claims = new ClaimStore(new SnapshotStore(), new TableCache(), seededRandom('seat-reject'));
    const CS_B = `${SEAT_B}/1`;
    claims.putDraft({
      claimId: CID_B, seat: { peer: REJECT as PeerId, seat: SEAT_B }, agent: 'main', csId: CS_B, path: README,
      srcBlob: parseOid(blob) as unknown as BlobRef, srcRanges: [[1, 1]], granularity: 'file',
      label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' },
    });

    // The fold through the real Folder + real resolver.
    const folder = new Folder(repo, REJECT as PeerId);
    folder.claimInputsResolver = resolver;
    const out = await folder.foldTo(oids[oids.length - 1]!, null, 'rs-1');
    const rejections = out.ownRejections.filter((r) => r.type === 'claim') as OwnClaimRejection[];
    assert.deepEqual(rejections.map((r) => r.claimReason), ['claim_overlap', 'base_blob'], JSON.stringify(out.ownRejections));
    assert.equal(rejections[0]!.claimId, CID_B);
    assert.equal(rejections[0]!.overlaps, CID_A, `the fold names the partner (got ${String(rejections[0]!.overlaps)})`);
    assert.equal(rejections[1]!.claimId, CID_C);
    assert.equal(out.state.claims[CID_A]!.state, 'RELEASED', 'the earlier claim of the pair landed and the fold release ended it');
    assert.equal(out.state.claims[CID_A]!.release_reason, 'explicit');
    assert.equal(out.state.claims[CID_B], undefined, 'a rejected claim leaves no record');
    assert.equal(out.state.claims[CID_C], undefined);

    // The step: the overlap blocks the draft's CS with the partner id; base_blob raises once (trace + code).
    const core = { peerId: REJECT, folder, claims, view: null, holdCode: null, outbox: { removeClaimSlot: () => undefined }, deps: { trace: fxTrace, log: { write: () => undefined } } } as unknown as EngineCore;
    claimRejectionStep(core);
    assert.equal(claims.blockedBy(CS_B), CID_A, `the CS block (blockedAll=${JSON.stringify(claims.blockedAll())})`);
    assert.equal(claims.blockedBy(`${SEAT_A}/1`), null, 'the landed claim had no rejection of its own');
    const rejected = fxTrace.events.filter((e) => (e as { kind?: string }).kind === 'claim' && (e as { action?: string }).action === 'rejected');
    assert.equal(rejected.length, 1);
    assert.equal((rejected[0] as unknown as { claim: string }).claim, CID_C);
    assert.deepEqual(core.holdCode, { code: 'CLAIM_REJECTED', params: { claim_id: CID_C, reason: 'base_blob' } });

    // Once per (claim_id, reason): a refold (a fresh Folder re-queues the same rejections) raises nothing new.
    const folder2 = new Folder(repo, REJECT as PeerId);
    folder2.claimInputsResolver = resolver;
    await folder2.foldTo(oids[oids.length - 1]!, null, 'rs-1');
    core.holdCode = null;
    claimRejectionStep(core);
    assert.equal(core.holdCode, null, 'the dedupe held');
    assert.equal(fxTrace.events.filter((e) => (e as { kind?: string }).kind === 'claim' && (e as { action?: string }).action === 'rejected').length, 1);
    assert.equal(claims.blockedBy(CS_B), CID_A, 'the overlap block is idempotent');
  } finally {
    await svc.close();
    await f.cleanup();
  }
});

test('the seat effect defers with an empty result on every non-LIVE path and confirms the LIVE one (T-REG-13, contract addition 2)', T, async () => {
  const fx = await makeEngines('seat-nonlive', {
    n: 2, files: { [P]: buf('x = 1\n'), '.gitignore': buf('# ignored\n'), 'CLAUDE.md': buf('# q\n'), 'notes/keep.txt': buf('keep\n') },
  });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    await prep(p);   // TIP for the pre-images; a current scope for the hold's local_only recompute
    // LOCAL_ONLY: a whole-path secret-scan record masks notes/keep.txt (HLD-03, D5 row 9). The scope the
    // step's guard reads is the iteration's, so a second prep makes the hold visible to it.
    const base = await p.core.repo.hashBytes(Buffer.from('keep\n', 'utf8'), true);
    const holdId = await p.core.holds.hold(nr({
      paths: ['notes/keep.txt'], guard: 'secret-scan', origin: 'human',
      blobs: holdPair(base, base, 'notes/keep.txt'),
    }));
    assert.equal(p.core.holds.get(holdId)!.local_only, true, `the record masks its path (${holdId})`);
    await prep(p);
    // The classes the step's guard reads, grounded directly (D5: row 6, row 9, row 1).
    const paths = ['.gitignore', 'notes/keep.txt', 'CLAUDE.md'];
    const info = await p.core.revertPaths(paths);
    assert.deepEqual(paths.map((q) => info(q).cls), ['SAVE_ONLY', 'LOCAL_ONLY', 'QUARANTINED'], JSON.stringify(paths.map((q) => info(q))));

    const seat = scriptedSeat(p);
    seat.start();
    const pre = (path: string): BlobRef | 'ABSENT' => p.core.revertTreesNow()!.TIP.get(path)?.oid ?? 'ABSENT';
    const post = (path: string, bytes: Buffer, tag: string) => testSnapshot(p.core.regions.deps.snapshots, path, bytes, tag);
    const eff = (path: string, pr: BlobRef | 'ABSENT', po: ReturnType<typeof post>): SeatEffect =>
      ({ seat: seat.seat, agent: 'main', csId: seat.csId, path, pre: pr, post: po, turn: TURN });
    // The LIVE control confirms and drafts.
    const ctl = await p.engine.seatEffect(eff(P, pre(P), post(P, buf('x = 2\n'), 'ctl')));
    assert.equal(ctl.status, 'confirmed');
    assert.equal(ctl.drafts.length, 1);
    // Every non-LIVE class defers undecided before any table job: no hunks, no touches, no draft, no deferral.
    const variants: Array<[string, Buffer]> = [
      ['.gitignore', buf('# changed\n')],            // SAVE_ONLY (row 6)
      ['CLAUDE.md', buf('# changed\n')],             // QUARANTINED (row 1)
      ['notes/keep.txt', buf('masked\n')],           // LOCAL_ONLY (row 9, the record's guard)
    ];
    for (const [path, bytes] of variants) {
      const r = await p.engine.seatEffect(eff(path, pre(path), post(path, bytes, path.replace(/\W/g, '_'))));
      assert.equal(r.status, 'deferred', `${path}: ${r.status}`);
      assert.deepEqual(r.hunksInBase, [], path);
      assert.deepEqual(r.touches, [], path);
      assert.deepEqual(r.localTouches, [], path);
      assert.deepEqual(r.drafts, [], path);
    }
    assert.equal(p.core.claims.drafts().length, 1, 'only the LIVE control drafted');
    assert.deepEqual(p.core.claims.deferred(seat.csId), [], 'a non-LIVE path never defers a confirm either');
  } finally { await fx.cleanup(); }
});


