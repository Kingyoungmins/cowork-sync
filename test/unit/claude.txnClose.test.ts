// test/unit/claude.txnClose.test.ts — Plan 5 Task 12: the TXN close (closeTxn, the txn.close step, the hookless-close
// subscription), K2 at a TXN close, the wake-scope hook point at a TXN close and the Stop items by agent, over the
// postCtx double. The real-git forms of these cells (live tips, governed windows, KilledAt) are the pre-release gate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeTxn, subscribeTxnClose, onCloseTrigger } from '../../src/claude/daemon/txnClose.js';
import { runStep, type StepId } from '../../src/claude/daemon/pipeline.js';
import { stopDecision, noDueRequests } from '../../src/claude/daemon/stop.js';
import type { ConfirmResultCopy, ClaimViewCopy } from '../../src/claude/daemon/claudeDaemon.js';
import type { ReplyDraft } from '../../src/claude/daemon/ctx.js';
import type { Txn, ReleaseWhy } from '../../src/claude/daemon/leases.js';
import type { FsLstat } from '../../src/ports/fs.js';
import type { OidOrAbsent } from '../../src/git/oid.js';
import type { HookPayload } from '../../src/claude/wire/frames.js';
import { postCtx, postReq, postSeat, editLease, folded, viewOf, oidOf, S, PEER_B, type PostDouble } from '../helpers/postCtx.js';

const B_SEAT = '2'.repeat(32);
const confirmed = (o: Partial<ConfirmResultCopy> = {}): ConfirmResultCopy =>
  ({ status: 'confirmed', hunksInBase: [{ aLo: 1, aHi: 1, bLo: 1, bHi: 1 }], touches: [], localTouches: [], drafts: [], notOwnContained: [], ...o });
const draft = (): ReplyDraft => ({ carrier: 'post', items: [], deny: null, block: null, done: false });

/** Opens a TXN over the files as they are now (S_open = their content oids and stats). */
function openTxn(d: PostDouble, files: Record<string, string>, o: { tool?: 'Bash' | 'PowerShell' | 'Monitor'; view?: ClaimViewCopy | null; id?: string; background?: boolean } = {}): Txn {
  const entries = new Map<string, { oid: OidOrAbsent; stat: FsLstat | null }>();
  for (const [p, b] of Object.entries(files)) {
    d.set.file(p, b);
    entries.set(p, { oid: oidOf(b) as OidOrAbsent, stat: null });
  }
  d.set.snapshot(entries);
  return d.leases.openTxn({ toolUseId: o.id ?? 'tx1', seatId: S, agentId: null, sessionId: 's1', tool: o.tool ?? 'Bash', foldHeight: 12,
    sOpen: Object.fromEntries([...entries].map(([p, e]) => [p, e.oid])), approximate: false, background: o.background ?? false, csId: null, view: o.view ?? null });
}

/** Records the stats S_open saw (after openTxn wrote the files), so only files written later are stat-dirty. */
async function settleStats(d: PostDouble): Promise<void> {
  const entries = d.ctx.engine.snapshotEntries();
  const next = new Map<string, { oid: OidOrAbsent; stat: FsLstat | null }>();
  for (const [p, e] of entries) next.set(p, { oid: e.oid, stat: await d.ctx.ports.fs.lstat(`/repo/${p}`) });
  d.set.snapshot(next);
}

test('a TXN close snapshots the dirty paths, attributes them to the seat\'s open CS and is edit-checkpoint trigger (b) only for an own-call Bash or PowerShell close', async () => {
  const mk = async (why: ReleaseWhy, tool: 'Bash' | 'PowerShell' | 'Monitor' = 'Bash', change = true) => {
    const d = postCtx();
    const files: Record<string, string> = {};
    for (let i = 0; i < 200; i++) files[`src/f${i}.ts`] = `v${i}\n`;
    const t = openTxn(d, files, { tool });
    await settleStats(d);
    if (change) {
      for (const i of [3, 50, 199]) d.set.file(`src/f${i}.ts`, `changed${i}\n`);
      d.set.file('src/new.ts', 'new\n');
      d.set.untracked(['src/new.ts']);
    }
    d.fileReads.length = 0;
    const out = await closeTxn(t, why, d.ctx);
    return { d, out, t };
  };
  const { d, out } = await mk('post');
  assert.deepEqual([...new Set(d.fileReads)].sort(), ['src/f199.ts', 'src/f3.ts', 'src/f50.ts', 'src/new.ts'], 'exactly the stat-dirty paths and the new file are read');
  const paths = ['src/f3.ts', 'src/f50.ts', 'src/f199.ts', 'src/new.ts'];
  assert.deepEqual(d.signals, [{ kind: 'effect', seat: S, agent: null, toolUseId: 'tx1', paths, turnOrigin: 'prompt' }]);
  const ac = d.windows.find((w) => w.m === 'attributeClosed')!;
  assert.deepEqual(ac.a[1], paths);
  assert.equal((ac.a[0] as Txn).csId, `${S}/1`);
  assert.equal(ac.a[2], d.clock.monoMs() + 5_000, 'untilMono = 2 loop periods');
  assert.deepEqual(out.trigger && [out.trigger.source, out.trigger.paths, out.trigger.csId], ['txn_close', paths, `${S}/1`]);
  for (const why of ['post_failure', 'background_return', 'cap'] as const) assert.notEqual((await mk(why)).out.trigger, null, why);
  assert.notEqual((await mk('post', 'PowerShell')).out.trigger, null);
  assert.equal((await mk('post', 'Monitor')).out.trigger, null, 'Monitor');
  for (const why of ['permission_denied', 'new_turn', 'stop', 'stop_failure', 'session_end', 'seat_end'] as const) assert.equal((await mk(why)).out.trigger, null, why);
  assert.equal((await mk('post', 'Bash', false)).out.trigger, null, 'nothing attributed');
});

test('a 30-file codemod in one TXN is one effect with all 30 paths', async () => {
  const d = postCtx();
  const files: Record<string, string> = {};
  for (let i = 0; i < 30; i++) files[`src/m${i}.ts`] = `old${i}\n`;
  const t = openTxn(d, files);
  await settleStats(d);
  for (let i = 0; i < 30; i++) {
    d.set.file(`src/m${i}.ts`, `new${i}\n`);
    d.clock.advance(100);
  }
  await closeTxn(t, 'post', d.ctx);
  assert.equal(d.signals.length, 1);
  assert.equal((d.signals[0] as unknown as { paths: string[] }).paths.length, 30);
});

const k2Setup = (d: PostDouble, o: { inView?: boolean } = {}): Txn => {
  d.set.regions({ seatEffect: async (e) => (e.path === 'src/f.py'
    ? confirmed({ touches: [{ claimId: 'c1', holder: { peer: PEER_B as never, seat: B_SEAT }, reason: 'inside' }] }) : confirmed()) });
  const view = viewOf(o.inView === false ? [] : [folded('c1', 'src/f.py', { peer: PEER_B, seat: B_SEAT })]);
  return openTxn(d, { 'src/f.py': 'def foo():\n  return 1\n' }, { view });
};

test('Bash python -c rewrite of a foreign-held function: one PIN for the whole CS before the reply; the block names the record; a second hit joins; a claim folded after the open is no K2', async () => {
  const d = postCtx();
  d.set.csPaths(`${S}/1`, ['src/f.py']);
  const t = k2Setup(d);
  await settleStats(d);
  d.set.file('src/f.py', 'def foo():\n  return 2\n');
  const dr = draft();
  await runStep('txn.close' as StepId, postReq({ tool: 'Bash', toolUseId: t.toolUseId, path: null }), dr, d.ctx);
  assert.equal(d.leases.txn(t.toolUseId), null, 'released through LeaseTable.release');
  assert.equal(d.records.length, 1);
  const rec = d.records[0]!;
  assert.deepEqual([rec.kind, rec.guards.map((g) => g.name), rec.cs_ids, rec.paths, rec.offer, rec.origin],
    ['PIN', ['claim:c1'], [`${S}/1`], ['src/f.py'], 'pending_leftover', S]);
  assert.deepEqual(d.hashes.map((h) => [h.path, h.bytes, h.write]), [['src/f.py', 'def foo():\n  return 2\n', true]], 'h1 = the post-image through the clean path');
  assert.deepEqual(dr.block, { code: 'HELD_CS', params: { rid: rec.id, cs: `${S}/1`, label: 'foo', holder: 'Minji' } });
  assert.equal(d.writes.length, 0, "the author's bytes stay what the script wrote");
  // A second hit on c1 in the same CS joins.
  const t2 = openTxn(d, { 'src/f.py': 'def foo():\n  return 2\n' }, { view: t.view, id: 'tx2' });
  await settleStats(d);
  d.set.file('src/f.py', 'def foo():\n  return 3\n');
  const dr2 = draft();
  await runStep('txn.close' as StepId, postReq({ tool: 'Bash', toolUseId: t2.toolUseId, path: null }), dr2, d.ctx);
  assert.equal(d.records.length, 1);
  assert.equal((dr2.block!.params as { rid: string }).rid, rec.id);
  // c1 folded after the open (absent from Txn.view): no K2, no PIN.
  const d3 = postCtx();
  const t3 = k2Setup(d3, { inView: false });
  await settleStats(d3);
  d3.set.file('src/f.py', 'def foo():\n  return 2\n');
  const out3 = await closeTxn(t3, 'post', d3.ctx);
  assert.equal(out3.block, null);
  assert.equal(d3.records.length, 0);
});

test('.envrc edited in the same turn: the PIN lists no .envrc and no .envrc blob is hashed', async () => {
  const d = postCtx();
  d.set.scope('.envrc', 'NOT_ADMITTED');
  editLease(d, '.envrc', 'A=1\n', { toolUseId: 'tuE' });
  d.set.file('.envrc', 'A=1\nCOWORK_CANARY_env1=x\n');
  await runStep('post.edit' as StepId, postReq({ path: '.envrc', toolUseId: 'tuE' }), draft(), d.ctx);
  d.set.csPaths(`${S}/1`, ['.envrc', 'src/f.py']);
  const t = k2Setup(d);
  await settleStats(d);
  d.set.file('src/f.py', 'def foo():\n  return 2\n');
  await closeTxn(t, 'post', d.ctx);
  assert.deepEqual(d.records[0]!.paths, ['src/f.py']);
  assert.ok(d.hashes.every((h) => h.path !== '.envrc' && !h.bytes.includes('COWORK_CANARY_env1')), 'no .envrc blob');
  assert.equal(d.writes.length, 0);
});

test('new-file fix round 1: a TXN close classes a new file by its size and skips a pending one: no seat effect, not in the PIN, no blob', async () => {
  const cap = 1_048_576;
  const d = postCtx();
  d.set.scopeFn('big.bin', (size) => (size !== undefined && size > cap ? { cls: 'NOT_ADMITTED', reason: 'too-large' } : { cls: 'LIVE', reason: null }));
  d.set.scopeFn('config/database.yml', () => ({ cls: 'NOT_ADMITTED', reason: null, pending: true }));
  d.set.csPaths(`${S}/1`, ['src/f.py', 'big.bin', 'config/database.yml']);
  const t = k2Setup(d);
  await settleStats(d);
  d.set.file('src/f.py', 'def foo():\n  return 2\n');
  d.set.file('big.bin', 'x'.repeat(cap + 1));
  d.set.file('config/database.yml', 'password: x\n');
  d.set.untracked(['big.bin', 'config/database.yml']);
  await closeTxn(t, 'post', d.ctx);
  assert.deepEqual(d.effects.map((e) => e.path), ['src/f.py'], 'a seat effect only for the LIVE path');
  assert.deepEqual(d.records[0]?.paths, ['src/f.py'], 'the PIN names neither new file');
  assert.ok(d.hashes.every((h) => h.path === 'src/f.py'), 'no blob of either new file');
  assert.ok(d.scopeAsks.some((a) => a.path === 'big.bin' && a.size === cap + 1), 'big.bin was classed with its size');
});

test('a TXN closed by cap or background return carries its K2 block on the seat\'s next hook (mandatory HELD_CS, once)', async () => {
  for (const why of ['cap', 'background_return'] as const) {
    const d = postCtx();
    subscribeTxnClose(d.ctx);
    const triggers: unknown[] = [];
    const off = onCloseTrigger((t) => { triggers.push(t); });
    const t = k2Setup(d);
    await settleStats(d);
    d.set.file('src/f.py', 'def foo():\n  return 2\n');
    d.leases.release(t.toolUseId, why);
    await d.tick(0);
    off();
    const held = d.events.filter((e) => e.code === 'HELD_CS');
    assert.equal(held.length, 1, why);
    assert.equal(held[0]!.mandatory, true);
    assert.equal(triggers.length, 1, 'trigger (b) of a hookless close goes to onCloseTrigger');
  }
  // A hook-carried close is not run twice by the subscription.
  const d = postCtx();
  subscribeTxnClose(d.ctx);
  const t = k2Setup(d);
  await settleStats(d);
  d.set.file('src/f.py', 'def foo():\n  return 2\n');
  await runStep('txn.close' as StepId, postReq({ tool: 'Bash', toolUseId: t.toolUseId, path: null }), draft(), d.ctx);
  await d.tick(0);
  assert.equal(d.events.filter((e) => e.code === 'HELD_CS').length, 0);
  assert.equal(d.signals.length, 1);
});

test('a wake-turn TXN close calls backstop(S, csId, changes, "txn") with LIVE paths only, before the reply', async () => {
  const d = postCtx();
  const seat = postSeat({ origin: 'wake' });
  d.set.seat(seat);
  d.set.openCs(`${S}/2`);
  d.set.scope('dist/x.js', 'SAVE_ONLY');
  const calls: unknown[][] = [];
  d.set.wakeScope({ gateEdit: () => 'allow', backstop: async (...a) => { calls.push(a); return { holdId: 'W1' }; } });
  const t = openTxn(d, { 'src/out.ts': 'a\n', 'src/in.ts': 'b\n', 'dist/x.js': 'c\n' });
  await settleStats(d);
  d.set.file('src/out.ts', 'A\n');
  d.set.file('src/in.ts', 'B\n');
  d.set.file('dist/x.js', 'C\n');
  const dr = draft();
  await runStep('txn.close' as StepId, postReq({ tool: 'Bash', toolUseId: t.toolUseId, path: null, seat }), dr, d.ctx);
  assert.equal(calls.length, 1);
  const [seatId, csId, changes, at] = calls[0] as [string, string, Array<{ path: string; h1: string; localOnly: boolean }>, string];
  assert.deepEqual([seatId, csId, at], [S, `${S}/2`, 'txn']);
  assert.deepEqual(changes.map((c) => c.path).sort(), ['src/in.ts', 'src/out.ts'], 'ignored build output is never passed');
  assert.ok(changes.every((c) => /^[0-9a-f]{40}$/.test(c.h1) && c.localOnly === false));
  assert.deepEqual(dr.items.map((i) => [i.code, (i.params as { reason: string }).reason, i.mandatory]), [['OWN_CHANGE_HELD', 'wake-scope', true]]);
});

test('one K2-held CS and one NOT_SHARED path by a subagent in one turn → exactly one Stop block naming both, keyed by agent_id', async () => {
  const d = postCtx();
  d.set.csPaths(`${S}/1`, ['src/f.py']);
  const t = k2Setup(d);
  await settleStats(d);
  d.set.file('src/f.py', 'def foo():\n  return 2\n');
  await runStep('txn.close' as StepId, postReq({ tool: 'Bash', toolUseId: t.toolUseId, path: null }), draft(), d.ctx);
  d.set.scope('.claude/settings.json', 'QUARANTINED');
  d.leases.acquireInflight({ toolUseId: 'tuA', seatId: S, agentId: 'a1', sessionId: 's1', path: '.claude/settings.json', foldHeight: 12, pre: null, approximate: false,
    synthetic: false, preHeld: null, view: null, tentative: null });
  d.set.file('.claude/settings.json', '{}');
  await runStep('post.edit' as StepId, postReq({ path: '.claude/settings.json', toolUseId: 'tuA', agent: 'a1' }), draft(), d.ctx);
  const pin = d.records[0]!.id;
  const stop = { event: 'Stop', stop_hook_active: false, ids_in_last_message: [], background_tasks_running: 0 } as unknown as Extract<HookPayload, { event: 'Stop' }>;
  const out = stopDecision(postSeat(), stop, d.items, noDueRequests, false);
  assert.notEqual(out.block, null);
  assert.deepEqual(JSON.parse(out.block!.params['items'] as string), [{ agent: null, kind: 'held', id: pin }, { agent: 'a1', kind: 'not_shared', id: '.claude/settings.json' }]);
});

// ---- fix round 1 ------------------------------------------------------------------------------------------------------

test('fix round 1 (item 1): a required-filter failure at K2: the PIN is born local_only with guard filter-failure, no h1 for that path, never an unfiltered hash', async () => {
  const d = postCtx();
  d.set.csPaths(`${S}/1`, ['src/f.py', 'src/g.py']);
  d.set.file('src/g.py', 'g\n');
  d.set.filterFails('src/f.py');
  const t = k2Setup(d);
  await settleStats(d);
  d.set.file('src/f.py', 'def foo():\n  return 2\n');
  const out = await closeTxn(t, 'post', d.ctx);
  assert.equal(d.records.length, 1);
  const rec = d.records[0]!;
  assert.deepEqual(d.births, [{ id: rec.id, localOnly: true }], 'local_only from the first commit');
  assert.deepEqual(rec.guards.map((g) => g.name).sort(), ['claim:c1', 'filter-failure']);
  const h1 = (rec.blobs as { h1: Record<string, string> }).h1;
  assert.equal(Object.hasOwn(h1, 'src/f.py'), false, 'no h1 for the failed path');
  assert.ok(Object.hasOwn(h1, 'src/g.py'));
  assert.ok(d.hashes.every((h) => h.path !== null), 'never hash-object --stdin without --path (no --no-filters -w)');
  assert.equal(out.block?.code, 'HELD_CS');
});

test('fix round 1 (item 3): a hook-carried TXN close answers within CONFIRM_P95_MS; the late K2 block rides the next hook and its trigger goes to onCloseTrigger', async () => {
  const d = postCtx();
  d.set.signalDelayMs(400);
  const t = k2Setup(d);
  await settleStats(d);
  d.set.file('src/f.py', 'def foo():\n  return 2\n');
  const triggers: unknown[] = [];
  const off = onCloseTrigger((x) => { triggers.push(x); });
  const dr = draft();
  let done = false;
  void runStep('txn.close' as StepId, postReq({ tool: 'Bash', toolUseId: t.toolUseId, path: null }), dr, d.ctx).then(() => { done = true; });
  await d.tick(250);
  await new Promise((r) => { setImmediate(r); });
  assert.equal(done, true, 'the step returned at the bound');
  assert.equal(dr.block, null);
  await d.tick(200);
  off();
  assert.equal(d.events.filter((e) => e.code === 'HELD_CS' && e.mandatory).length, 1);
  assert.equal(triggers.length, 1);
});

test('fix round 1 (item 4): a path changed in the window is dirty even when a snapshot taken mid-window already recorded its new stat', async () => {
  const d = postCtx();
  const t = openTxn(d, { 'src/a.ts': 'a\n', 'src/b.ts': 'b\n' });
  await settleStats(d);
  d.set.file('src/a.ts', 'A\n');
  // A snapshot completes mid-window: its entry for src/a.ts carries the new oid and the current stat.
  const mid = new Map(d.ctx.engine.snapshotEntries());
  mid.set('src/a.ts', { oid: oidOf('A\n') as OidOrAbsent, stat: await d.ctx.ports.fs.lstat('/repo/src/a.ts') });
  d.set.snapshot(mid);
  const out = await closeTxn(t, 'post', d.ctx);
  assert.deepEqual(out.attributed.map((a) => a.path), ['src/a.ts']);
});
