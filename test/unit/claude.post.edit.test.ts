// test/unit/claude.post.edit.test.ts — Plan 5 Task 12: the edit-class PostToolUse (handleEditPost, the post.edit step),
// K2 at an edit Post, the wake-scope hook point at an edit Post and the held-range overlay, over the postCtx double.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleEditPost, postState, HeldRangeOverlay, wakeBackstop } from '../../src/claude/daemon/post.js';
import type { DiskSnapshot } from '../../src/claude/daemon/hookRead.js';
import type { OidOrAbsent } from '../../src/git/oid.js';
import * as postMod from '../../src/claude/daemon/post.js';
import { runStep, type StepId } from '../../src/claude/daemon/pipeline.js';
import { noRegions } from '../../src/claude/daemon/regions.js';
import type { ConfirmResultCopy } from '../../src/claude/daemon/claudeDaemon.js';
import type { ReplyDraft } from '../../src/claude/daemon/ctx.js';
import { postCtx, postReq, postSeat, editLease, folded, viewOf, oidOf, S, PEER_B } from '../helpers/postCtx.js';

const B_SEAT = '2'.repeat(32);
const confirmed = (o: Partial<ConfirmResultCopy> = {}): ConfirmResultCopy =>
  ({ status: 'confirmed', hunksInBase: [{ aLo: 2, aHi: 2, bLo: 2, bHi: 2 }], touches: [], localTouches: [], drafts: [], notOwnContained: [], ...o });
const draft = (): ReplyDraft => ({ carrier: 'post', items: [], deny: null, block: null, done: false });

test('post.emptyOrShrunk: a 0-byte post-image confirms no claim, raises no K2, takes no checkpoint until a second stable read ≥ 300 ms later', async () => {
  const pre = 'x'.repeat(1_000);
  // 0 bytes, still 0 at +300 ms: confirmation runs then.
  {
    const d = postCtx();
    editLease(d, 'src/f.ts', pre);
    d.set.file('src/f.ts', '');
    const out = await handleEditPost(postReq({}), d.ctx);
    assert.equal(out.block, null);
    assert.equal(d.effects.length, 0, 'seatEffect not called on the reply');
    assert.notEqual(out.trigger, null);
    assert.equal(out.trigger!.known.get('src/f.ts')!.size, 0, 'the trigger carries the 0-byte post (Task 13 records skip: shrink)');
    assert.equal(out.trigger!.pre?.get('src/f.ts')?.size, 1_000, 'and its pre-image (Task 13, skip 3: emptyOrShrunk(pre, post))');
    await d.tick(299);
    assert.equal(d.effects.length, 0);
    await d.tick(1);
    assert.equal(d.effects.length, 1, 'the second stable read confirms');
    assert.deepEqual(d.effects[0]!.post, { kind: 'disk', path: 'src/f.ts', oid: oidOf('') });
  }
  // Refilled by +300 ms: the refilled bytes are the post-image.
  {
    const d = postCtx();
    editLease(d, 'src/f.ts', pre);
    d.set.file('src/f.ts', '');
    await handleEditPost(postReq({}), d.ctx);
    d.set.file('src/f.ts', 'y'.repeat(1_000));
    await d.tick(300);
    assert.equal(d.effects.length, 1);
    assert.deepEqual(d.effects[0]!.post, { kind: 'disk', path: 'src/f.ts', oid: oidOf('y'.repeat(1_000)) });
  }
  // 499 bytes behaves like 0; 500 bytes does not.
  for (const [n, deferred] of [[499, true], [500, false]] as const) {
    const d = postCtx();
    editLease(d, 'src/f.ts', pre);
    d.set.file('src/f.ts', 'z'.repeat(n));
    await handleEditPost(postReq({}), d.ctx);
    assert.equal(d.effects.length, deferred ? 0 : 1, `${n} bytes`);
  }
});

test('06 test 10 post-diff half: EOL-only and BOM-only hunks create no claims and no causer events', async () => {
  {
    const d = postCtx();
    editLease(d, 'src/f.ts', 'a\r\nb\r\n');
    d.set.file('src/f.ts', 'a\nb\n');
    const out = await handleEditPost(postReq({}), d.ctx);
    assert.equal(d.effects.length, 0);
    assert.equal(d.signals.length, 0, 'no effect signal');
    assert.equal(out.trigger, null);
    assert.equal(out.block, null);
  }
  {
    const d = postCtx();
    editLease(d, 'src/f.ts', '﻿a\r\nb\r\n');
    d.set.file('src/f.ts', '﻿a\r\nB\r\n');
    await handleEditPost(postReq({}), d.ctx);
    assert.equal(d.effects.length, 1);
    const e = d.effects[0]!;
    assert.equal(e.seat, S);
    assert.equal(e.csId, `${S}/1`);
    assert.equal(e.path, 'src/f.ts');
    assert.deepEqual(e.pre, { kind: 'disk', path: 'src/f.ts', oid: oidOf('﻿a\r\nb\r\n') });
    assert.deepEqual(e.post, { kind: 'disk', path: 'src/f.ts', oid: oidOf('﻿a\r\nB\r\n') }, 'the post keeps BOM and CRLF');
  }
});

test("confirmation tags the hunks with the open cs_id and tool_use_id; the drafts stay Plan 4's", async () => {
  const d = postCtx();
  editLease(d, 'src/f.ts', 'a\nb\n');
  d.set.file('src/f.ts', 'a\nB\n');
  d.set.regions({ seatEffect: async () => confirmed({ drafts: [{ claimId: 'd1' } as never] }) });
  const out = await handleEditPost(postReq({}), d.ctx);
  assert.deepEqual(d.signals, [{ kind: 'effect', seat: S, agent: null, toolUseId: 'tu1', paths: ['src/f.ts'], turnOrigin: 'prompt' }]);
  assert.equal(d.effects[0]!.csId, `${S}/1`);
  assert.equal(out.block, null);
  assert.equal(d.records.length, 0, 'Plan 5 drafts no claim op and records nothing on a clean confirmation');
  // 'deferred' → seatEffect again for the same csId at the next stable read.
  const d2 = postCtx();
  editLease(d2, 'src/f.ts', 'a\nb\n');
  d2.set.file('src/f.ts', 'a\nB\n');
  let n = 0;
  d2.set.regions({ seatEffect: async () => (++n === 1 ? confirmed({ status: 'deferred' }) : confirmed()) });
  await handleEditPost(postReq({}), d2.ctx);
  assert.equal(d2.effects.length, 1);
  await d2.tick(300);
  assert.equal(d2.effects.length, 2);
  assert.equal(d2.effects[1]!.csId, `${S}/1`);
});

test('a confirmation slower than 250 ms: the reply goes without it and its K2 result rides the next hook as a mandatory HELD_CS event', async () => {
  const d = postCtx();
  const view = viewOf([folded('c1', 'src/f.ts', { peer: PEER_B, seat: B_SEAT })]);
  editLease(d, 'src/f.ts', 'a\nb\n', { view });
  d.set.file('src/f.ts', 'a\nB\n');
  d.set.regions({
    seatEffect: () => new Promise((res) => {
      d.ctx.ports.scheduler.schedule(() => { res(confirmed({ touches: [{ claimId: 'c1', holder: { peer: PEER_B as never, seat: B_SEAT }, reason: 'inside' }] })); }, d.clock.monoMs() + 400);
    }),
  });
  const p = handleEditPost(postReq({}), d.ctx);
  await d.tick(250);
  const out = await p;
  assert.equal(out.block, null, 'the reply is sent without the late result');
  assert.equal(d.events.length, 0);
  await d.tick(200);
  const held = d.events.filter((e) => e.code === 'HELD_CS');
  assert.equal(held.length, 1);
  assert.equal(held[0]!.mandatory, true);
  assert.equal(held[0]!.seat, S);
});

test('an unmatched Post has no pre-image: nothing is confirmed, held or checkpointed', async () => {
  const d = postCtx();
  d.set.file('src/f.ts', 'a\nB\n');
  const out = await handleEditPost(postReq({ toolUseId: 'nobody' }), d.ctx);
  assert.equal(d.effects.length, 0);
  assert.equal(d.signals.length, 0);
  assert.equal(out.trigger, null);
  assert.equal(d.windows.length, 0, 'no grace window');
  assert.equal(d.records.length, 0);
});

test('the view blob becomes the post-image and the formatter grace opens', async () => {
  const d = postCtx();
  editLease(d, 'src/f.ts', 'a\nb\n');
  d.set.file('src/f.ts', 'a\nB\n');
  const out = await handleEditPost(postReq({}), d.ctx);
  assert.equal(d.ctx.views.get(S, 'src/f.ts')!.oid, oidOf('a\nB\n'));
  assert.deepEqual(d.windows, [{ m: 'onEditPost', a: [S, 'src/f.ts', 'tu1'] }]);
  assert.equal(out.trigger!.source, 'edit_post');
  assert.equal(out.trigger!.csId, `${S}/1`);
  assert.equal(out.trigger!.pre?.get('src/f.ts')?.oid, oidOf('a\nb\n'), 'the trigger carries the pre-image (Task 13, skip 3)');
});

test('held ranges are refreshed after every PostToolUse on the path', async () => {
  const X = 'x'.repeat(40);
  const run = async (mapped: 'TOMBSTONE' | 'WHOLE_FILE' | null, useNoRegions = false): Promise<ReturnType<HeldRangeOverlay['get']>> => {
    const d = postCtx();
    d.set.materialized('src/f.ts', X as never);
    d.set.heldRanges('src/f.ts', [[10, 12]]);
    if (!useNoRegions) {
      d.set.regions({ mapRanges: async (from, _to, ranges) => {
        assert.equal(from, X);
        assert.deepEqual(ranges, [[10, 12]]);
        return mapped ?? [[13, 15]];
      } });
    } else d.set.regions({ mapRanges: noRegions.mapRanges });
    editLease(d, 'src/f.ts', 'l\n'.repeat(20));
    d.set.file('src/f.ts', `n\nn\nn\n${'l\n'.repeat(20)}`);
    await handleEditPost(postReq({}), d.ctx);
    return postState(d.ctx).overlay.get('src/f.ts', X as never);
  };
  assert.deepEqual(await run(null), [[13, 15]]);
  assert.deepEqual(await run('TOMBSTONE'), [[1, 23]]);
  assert.deepEqual(await run('WHOLE_FILE'), [[1, 23]]);
  assert.deepEqual(await run(null, true), [[10, 12]], 'noRegions.mapRanges returns its input: the maskStep ranges stay');
  // The next materialization replaces the overlay.
  const ov = new HeldRangeOverlay();
  ov.set('p', [[13, 15]], X as never);
  assert.deepEqual(ov.get('p', X as never), [[13, 15]]);
  assert.equal(ov.get('p', 'z'.repeat(40) as never), null);
});

test('a NOT_SHARED edit is recorded as a not-shared item of the turn', async () => {
  const d = postCtx();
  d.set.scope('.claude/settings.json', 'QUARANTINED');
  editLease(d, '.claude/settings.json', '{}');
  d.set.file('.claude/settings.json', '{"a":1}');
  const out = await handleEditPost(postReq({ path: '.claude/settings.json' }), d.ctx);
  assert.deepEqual(d.items.forTurn(S), [{ agentId: null, kind: 'not_shared', id: '.claude/settings.json' }]);
  assert.equal(d.effects.length, 0, 'no claim');
  assert.equal(d.records.length, 0, 'no K2');
  assert.equal(out.block, null);
});

test('new-file fix round 1: a pending new path (ignore status or attributes not known yet) gets no claim, no K2 and no not-shared item', async () => {
  // The path may be ignored (never to be shared) or admitted at the next tick: the Post neither claims it nor tells the turn it is not
  // shared; the effect signal still names it, so the tick that admits it attributes it.
  const d = postCtx();
  d.set.scopeFn('config/database.yml', () => ({ cls: 'NOT_ADMITTED', reason: null, pending: true }));
  editLease(d, 'config/database.yml', null);
  d.set.file('config/database.yml', 'password: x\n');
  const out = await handleEditPost(postReq({ path: 'config/database.yml' }), d.ctx);
  assert.deepEqual(d.items.forTurn(S), [], 'no not-shared item');
  assert.equal(d.effects.length, 0, 'no claim');
  assert.equal(d.records.length, 0, 'no K2');
  assert.ok(d.hashes.every((h) => h.path !== 'config/database.yml'), 'no blob of it');
  assert.deepEqual(out.effects, [{ path: 'config/database.yml' }]);
});

test('new-file fix round 1: the Post classes a new path with its size on disk, as the gate did with the Write content (U10 > 1 MiB)', async () => {
  const d = postCtx();
  const cap = 1_048_576;
  d.set.scopeFn('big.txt', (size) => (size !== undefined && size > cap ? { cls: 'NOT_ADMITTED', reason: 'too-large' } : { cls: 'LIVE', reason: null }));
  editLease(d, 'big.txt', null);
  d.set.file('big.txt', 'x'.repeat(cap + 1));
  await handleEditPost(postReq({ path: 'big.txt' }), d.ctx);
  assert.deepEqual(d.scopeAsks.find((a) => a.path === 'big.txt'), { path: 'big.txt', size: cap + 1 });
  assert.deepEqual(d.items.forTurn(S), [{ agentId: null, kind: 'not_shared', id: 'big.txt' }]);
  assert.equal(d.effects.length, 0, 'no claim, as row 5 took none');
});

test('new-file fix round 2: the wake-turn backstop classes a new path with its post-image size (U10): an over-cap new file is no LIVE change, no blob', async () => {
  const d = postCtx();
  const cap = 1_048_576;
  d.set.scopeFn('big.bin', (size) => (size !== undefined && size > cap ? { cls: 'NOT_ADMITTED', reason: 'too-large' } : { cls: 'LIVE', reason: null }));
  const bytes = Buffer.from('x'.repeat(cap + 1));
  const post: DiskSnapshot = d.adopt({ path: 'big.bin', oid: oidOf('big') as OidOrAbsent, bytes, spill: null, size: bytes.length });
  const items = await wakeBackstop(d.ctx, S, `${S}/1`, [{ path: 'big.bin', hunks: [], post }], 'post');
  assert.deepEqual(items, []);
  assert.deepEqual(d.scopeAsks.filter((a) => a.path === 'big.bin'), [{ path: 'big.bin', size: cap + 1 }]);
  assert.ok(d.hashes.every((h) => h.path !== 'big.bin'), 'no record blob of it');
});

test('K2 at an edit Post: one PIN for the whole CS before the reply, a block naming the record; a repeat joins; a claim folded after the Pre is no K2', async () => {
  const touch = confirmed({ touches: [{ claimId: 'c1', holder: { peer: PEER_B as never, seat: B_SEAT }, reason: 'inside' }] });
  const d = postCtx();
  const view = viewOf([folded('c1', 'src/f.ts', { peer: PEER_B, seat: B_SEAT })]);
  d.set.csPaths(`${S}/1`, ['src/f.ts', 'src/g.ts']);
  d.set.file('src/g.ts', 'g\n');
  editLease(d, 'src/f.ts', 'a\nb\n', { view });
  d.set.file('src/f.ts', 'a\nB\n');
  d.set.regions({ seatEffect: async () => touch });
  const dr = draft();
  await runStep('post.edit' as StepId, postReq({}), dr, d.ctx);
  assert.equal(d.records.length, 1);
  const rec = d.records[0]!;
  assert.equal(rec.kind, 'PIN');
  assert.deepEqual(rec.guards.map((g) => g.name), ['claim:c1']);
  assert.deepEqual(rec.cs_ids, [`${S}/1`]);
  assert.deepEqual(rec.paths, ['src/f.ts', 'src/g.ts']);
  assert.equal(rec.offer, 'pending_leftover');
  assert.equal(rec.origin, S);
  assert.ok(d.hashes.every((h) => h.write && h.path !== null), 'record blobs only through hashRouteBStdin(…, true) with --path');
  assert.deepEqual(dr.block, { code: 'HELD_CS', params: { rid: rec.id, cs: `${S}/1`, label: 'foo', holder: 'Minji' } });
  assert.deepEqual(d.items.forTurn(S), [{ agentId: null, kind: 'held', id: rec.id }]);
  // A second hit on c1 in the same CS joins (same id, no new record, no onK2 call).
  let onK2 = 0;
  d.set.coordHooks({ onK2: async () => { onK2 += 1; return []; } });
  editLease(d, 'src/f.ts', 'a\nB\n', { view, toolUseId: 'tu2' });
  d.set.file('src/f.ts', 'a\nBB\n');
  const dr2 = draft();
  await runStep('post.edit' as StepId, postReq({ toolUseId: 'tu2' }), dr2, d.ctx);
  assert.equal(d.records.length, 1);
  assert.equal((dr2.block!.params as { rid: string }).rid, rec.id);
  assert.equal(onK2, 0);
  // c1 not in the claim view of the Pre (folded after it): no K2.
  const d3 = postCtx();
  editLease(d3, 'src/f.ts', 'a\nb\n', { view: viewOf([]) });
  d3.set.file('src/f.ts', 'a\nB\n');
  d3.set.regions({ seatEffect: async () => touch });
  const dr3 = draft();
  await runStep('post.edit' as StepId, postReq({}), dr3, d3.ctx);
  assert.equal(d3.records.length, 0);
  assert.equal(dr3.block, null);
  // PostToolUse never writes the author's working tree.
  assert.deepEqual([...d.writes, ...d3.writes], []);
});

test('a wake-turn edit Post calls WakeScopePort.backstop before the reply; plan5WakeScope creates nothing; a human turn never calls it', async () => {
  const calls: unknown[][] = [];
  for (const scripted of [false, true]) {
    const d = postCtx();
    const seat = postSeat({ origin: 'wake' });
    d.set.seat(seat);
    d.set.openCs(`${S}/2`);
    editLease(d, 'src/out.ts', 'a\n');
    d.set.file('src/out.ts', 'b\n');
    if (scripted) d.set.wakeScope({ gateEdit: () => 'allow', backstop: async (...a) => { calls.push(a); return { holdId: 'W1' }; } });
    const dr = draft();
    await runStep('post.edit' as StepId, postReq({ path: 'src/out.ts', seat }), dr, d.ctx);
    if (!scripted) {
      assert.equal(dr.items.length, 0, 'plan5WakeScope: nothing held');
      continue;
    }
    assert.equal(calls.length, 1);
    const [seatId, csId, changes, at] = calls[0] as [string, string, Array<{ path: string; h1: string; localOnly: boolean }>, string];
    assert.equal(seatId, S);
    assert.equal(csId, `${S}/2`);
    assert.equal(at, 'post');
    assert.deepEqual(changes.map((c) => [c.path, c.localOnly]), [['src/out.ts', false]]);
    assert.match(changes[0]!.h1, /^[0-9a-f]{40}$/);
    assert.deepEqual(dr.items.map((i) => [i.code, i.params, i.family, i.mandatory]),
      [['OWN_CHANGE_HELD', { rid: 'W1', path: 'src/out.ts', reason: 'wake-scope' }, 'own_change_held_wake', true]]);
    assert.deepEqual(d.items.forTurn(S), [{ agentId: null, kind: 'held', id: 'W1' }]);
  }
  // A human-origin turn never calls backstop.
  const d = postCtx();
  d.set.wakeScope({ gateEdit: () => 'allow', backstop: async (...a) => { calls.push(a); return { holdId: 'W2' }; } });
  editLease(d, 'src/out.ts', 'a\n');
  d.set.file('src/out.ts', 'b\n');
  await runStep('post.edit' as StepId, postReq({ path: 'src/out.ts' }), draft(), d.ctx);
  assert.equal(calls.length, 1);
});

// ---- fix round 1 ------------------------------------------------------------------------------------------------------

/** Starts p and reports whether it settled after the clock moved by ms (never hangs on an unbounded await). */
async function settledWithin(d: ReturnType<typeof postCtx>, p: Promise<unknown>, ms: number): Promise<boolean> {
  let done = false;
  void p.then(() => { done = true; }, () => { done = true; });
  await d.tick(ms);
  await new Promise((r) => { setImmediate(r); });
  return done;
}

test('fix round 1 (item 2): a late confirmation that comes back deferred after the lease was released still retries (its snapshots are its own)', async () => {
  const d = postCtx();
  editLease(d, 'src/f.ts', 'a\nb\n');
  d.set.file('src/f.ts', 'a\nB\n');
  let n = 0;
  d.set.regions({
    seatEffect: () => (++n === 1
      ? new Promise((res) => { d.ctx.ports.scheduler.schedule(() => { res(confirmed({ status: 'deferred' })); }, d.clock.monoMs() + 400); })
      : Promise.resolve(confirmed())),
  });
  const p = handleEditPost(postReq({}), d.ctx);
  await d.tick(250);
  await p;
  d.leases.release('tu1', 'post');                                       // the lease.release step after the reply
  await d.tick(200);                                                     // the late result: deferred
  await d.tick(300);                                                     // the retry at the next stable read
  assert.equal(d.effects.length, 2, 'seatEffect is called again');
  assert.equal(d.logs.filter((l) => l[1] === 'DAEMON_INTERNAL_ERROR').length, 0);
});

test('fix round 1 (item 3): the NOT_SHARED and the empty-or-shrunk Posts never wait past CONFIRM_P95_MS for the effect signal', async () => {
  {
    const d = postCtx();
    d.set.signalDelayMs(400);
    d.set.scope('.claude/settings.json', 'QUARANTINED');
    editLease(d, '.claude/settings.json', '{}');
    d.set.file('.claude/settings.json', '{"a":1}');
    assert.equal(await settledWithin(d, handleEditPost(postReq({ path: '.claude/settings.json' }), d.ctx), 250), true, 'NOT_SHARED');
  }
  {
    const d = postCtx();
    d.set.signalDelayMs(400);
    editLease(d, 'src/f.ts', 'x'.repeat(1_000));
    d.set.file('src/f.ts', '');
    assert.equal(await settledWithin(d, handleEditPost(postReq({}), d.ctx), 250), true, 'empty-or-shrunk');
  }
});

test('fix round 1 (item 1): a required-filter failure gives the wake backstop no h1 for that path and localOnly, never an unfiltered hash', async () => {
  const d = postCtx();
  const seat = postSeat({ origin: 'wake' });
  d.set.seat(seat);
  d.set.filterFails('src/out.ts');
  const calls: unknown[][] = [];
  d.set.wakeScope({ gateEdit: () => 'allow', backstop: async (...a) => { calls.push(a); return null; } });
  editLease(d, 'src/out.ts', 'a\n');
  d.set.file('src/out.ts', 'b\n');
  await runStep('post.edit' as StepId, postReq({ path: 'src/out.ts', seat }), draft(), d.ctx);
  const changes = calls[0]![2] as Array<{ path: string; h1: unknown; localOnly: boolean }>;
  assert.deepEqual(changes.map((c) => [c.path, c.h1, c.localOnly]), [['src/out.ts', null, true]]);
  assert.ok(d.hashes.every((h) => h.path !== null), 'never hash-object --stdin without --path');
});

test('fix round 1 (item 6): an ABSENT post-image clears the held-range overlay', async () => {
  const X = 'x'.repeat(40);
  const d = postCtx();
  d.set.materialized('src/f.ts', X as never);
  d.set.heldRanges('src/f.ts', [[10, 12]]);
  d.set.regions({ mapRanges: async () => [[13, 15]] });
  editLease(d, 'src/f.ts', 'l\n'.repeat(20));
  d.set.file('src/f.ts', `n\n${'l\n'.repeat(20)}`);
  await handleEditPost(postReq({}), d.ctx);
  assert.deepEqual(postState(d.ctx).overlay.get('src/f.ts', X as never), [[13, 15]]);
  editLease(d, 'src/f.ts', `n\n${'l\n'.repeat(20)}`, { toolUseId: 'tu2' });
  d.set.file('src/f.ts', null);
  await handleEditPost(postReq({ toolUseId: 'tu2' }), d.ctx);
  await d.tick(300);
  assert.equal(postState(d.ctx).overlay.get('src/f.ts', X as never), null);
});

test("fix round 1 (item 8): a seat's end drops its post state (views, read sets, late items, the previous-call instant)", async () => {
  const d = postCtx();
  d.set.file('src/f.ts', 'a\n');
  editLease(d, 'src/f.ts', 'z\n');
  await handleEditPost(postReq({}), d.ctx);
  d.ctx.readSets.recordFull(S, 'src/f.ts');
  postState(d.ctx).lastCall.set(S, 5);
  postMod.dropPostSeat(d.ctx, S);
  assert.equal(postState(d.ctx).lastCall.has(S), false);
  assert.equal(d.ctx.views.get(S, 'src/f.ts'), null);
  assert.equal(d.ctx.readSets.fullReadSet(S).size, 0);
});

test('Task 11 fix round 1 (item 4): the claims a seat first confirmed in its turn reach its next seatEffect through the post path; a new turn starts empty', async () => {
  const d = postCtx();
  editLease(d, 'src/f.ts', 'a\nb\n');
  d.set.file('src/f.ts', 'a\nB\n');
  d.set.regions({ seatEffect: async () => confirmed({ drafts: [{ claimId: 'd1' } as never] }) });
  await handleEditPost(postReq({}), d.ctx);
  assert.deepEqual([...d.effects[0]!.turn.firstConfirmedInTurn], [], 'nothing confirmed yet in this turn');
  editLease(d, 'src/f.ts', 'a\nB\n', { toolUseId: 'tu2' });
  d.set.file('src/f.ts', 'a\nC\n');
  d.set.regions({ seatEffect: async () => confirmed() });
  await handleEditPost(postReq({ toolUseId: 'tu2' }), d.ctx);
  assert.deepEqual([...d.effects[1]!.turn.firstConfirmedInTurn], ['d1'], 'the turn\'s first-confirmed claim reaches the next confirmation (R1-111)');
  // A new turn (promptId p2): empty again.
  const next = postSeat({ promptId: 'p2' });
  d.set.seat(next);
  editLease(d, 'src/f.ts', 'a\nC\n', { toolUseId: 'tu3' });
  d.set.file('src/f.ts', 'a\nD\n');
  await handleEditPost(postReq({ toolUseId: 'tu3', seat: next }), d.ctx);
  assert.deepEqual([...d.effects[2]!.turn.firstConfirmedInTurn], []);
});
