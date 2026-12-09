// test/integration/claude.shadow.test.ts — Plan 5 Task 11: record first (06 test 16, TC-CCI-08, CCI-18, CCI-19, INV-ONE-EVENT,
// INV-CCI-RECORD-FIRST, O-RECORD-FIRST unit, R1-409, R1-410, P4X-07). Real git: a seat harness of two peers whose RegionsPort double holds
// a foreign HELD claim C1 on src/t9.txt; every edit-class PreToolUse that touches it is a K1 deny.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { seatHarness, type SeatHarness } from '../helpers/seatHarness.js';
import { remoteBoardTip } from '../helpers/engineFixture.js';
import { noRegions } from '../../src/claude/daemon/regions.js';
import { ShadowRecorder } from '../../src/claude/daemon/shadow.js';
import { hashRouteBStdin } from '../../src/data/blobRoutes.js';
import type { ClaimViewCopy, PredictResultCopy, RegionsPort, ViewClaimCopy } from '../../src/claude/daemon/claudeDaemon.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import type { HoldRecord } from '../../src/holds/record.js';

const T10 = { timeout: 10 * 60_000 };
const C1 = 'aaaaaaaaaaaaaaaa';                       // a claim id of the fold's grammar ([a-z2-7]{16})
const FOREIGN = 'f'.repeat(32);
const PATH = 'src/t9.txt';
const T9 = Array.from({ length: 9 }, (_, i) => `${i + 1}\n`).join('');
const compose = (...pairs: Array<[string, string]>): string => pairs.reduce((s, [a, b]) => s.replace(a, b), T9);

const c1: ViewClaimCopy = {
  claimId: C1, path: PATH, holder: { peer: FOREIGN, seat: '9'.repeat(32), epoch: 'e1', agent: '' }, granularity: 'block',
  label: { kind: 'block', qualname: 'lines', simple: 'lines', type: '', disc: '' }, regionSpec: 'lines', csId: 'cs1',
  source: { kind: 'folded', anchor: '0'.repeat(40), anchorBlob: null, ranges: [[1, 9]], tombstones: [] }, order: { tier: 0, a: 1, b: 1 }, grant: null, reservedForReq: null,
};
/** A RegionsPort double: the claim view holds C1; predict reports a touch on it for src/t9.txt. */
const regions: RegionsPort = {
  ...noRegions,
  claimView: (): ClaimViewCopy => ({ tip: '1'.repeat(40) as ClaimViewCopy['tip'], claims: [c1] }),
  predict: async (q): Promise<PredictResultCopy> => ({ status: 'located', diskLines: [[2, 2]], hunksInBase: [], touches: q.path === PATH ? [{ claimId: C1, reason: 'overlap' }] : [],
    moved: null, fallbackUsed: false, ownTouches: [], ownContained: false }),
};

async function waitFor(cond: () => boolean | Promise<boolean>, what: string, capMs = 30_000): Promise<void> {
  const end = Date.now() + capMs;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`waitFor timed out after ${capMs} ms: ${what}`);
    await new Promise<void>((r) => { setTimeout(r, 5).unref(); });
  }
}
const shadowsOf = (ctx: DaemonCtx): HoldRecord[] => ctx.engine.registry().nonTerminal().filter((r) => r.kind === 'PATCH' && r.guards.some((g) => g.name === `claim:${C1}`));
const tmpFiles = async (ctx: DaemonCtx): Promise<string[]> => (await ctx.ports.fs.readdir(join(ctx.repo.coworkDir, 'tmp')).catch(() => [] as string[])).filter((n) => n.startsWith('deny-'));

async function rig(o: { agentId?: string | null } = {}): Promise<{ h: SeatHarness; ctx: DaemonCtx; seat: ReturnType<SeatHarness['fakeSeat']>; root: string; seatId: string;
  edit: (oldS: string, newS: string, id: string) => Promise<{ exit: number; reason: string }> }> {
  const h = await seatHarness({ peers: 2, bindings: { regions }, files: { [PATH]: Buffer.from(T9, 'utf8') } });
  await h.engines.startAll();
  await h.engines.rounds(2);
  const ctx = h.daemons[0]!.ctx;
  const seat = h.fakeSeat(0, o.agentId === undefined ? {} : { agentId: o.agentId });
  await seat.hello();
  await seat.hook('SessionStart', { source: 'startup', session_id: 'a1' });
  await seat.hook('UserPromptSubmit', { prompt_id: 'p1' });
  const root = h.engines.peers[0]!.clone.dir;
  const edit = async (oldS: string, newS: string, id: string): Promise<{ exit: number; reason: string }> => {
    const r = await seat.hook('PreToolUse', { tool_name: 'Edit', tool_use_id: id, prompt_id: 'p1', tool_input: { old_string: oldS, new_string: newS, file_path: join(root, 'src', 't9.txt') } });
    return { exit: r.exit, reason: `${r.stderr}${r.reply?.text ?? ''}` };
  };
  return { h, ctx, seat, root, seatId: seat.seatId() ?? '', edit };
}

test('3 chained denied Edits → one SHADOW whose h1 is all three applied to h0, mirrored as held/<id>/h0|h1/<path>; 6 retries → 1 record, 1 event; the 3rd+ reason carries the escalation clause in T1R ≤ 300', T10, async () => {
  const { h, ctx, edit, root, seatId } = await rig();
  try {
    const repo = h.engines.peers[0]!.core.repo;
    const outboxKinds = (): string[] => h.outboxOf(0).drafts().map((d) => (d as { type: string }).type);
    const before = outboxKinds();
    const mark = h.trace.events.length;
    const reasons: string[] = [];
    for (const [i, [a, b]] of ([['2\n', 'two\n'], ['6\n', 'six\n'], ['8\n', 'eight\n']] as Array<[string, string]>).entries()) {
      const r = await edit(a, b, `k${i}`);
      assert.equal(r.exit, 2, `edit ${i}: a K1 deny`);
      reasons.push(r.reason);
    }
    await waitFor(async () => shadowsOf(ctx).length === 1 && (await tmpFiles(ctx)).length === 0, 'the conversions settled');
    const [rec] = shadowsOf(ctx);
    assert.ok(rec !== undefined);
    assert.equal(rec.kind, 'PATCH');
    assert.deepEqual(rec.guards.map((g) => g.name), [`claim:${C1}`]);
    assert.deepEqual([rec.residence, rec.state, rec.offer, rec.origin, rec.displaced_by], ['OFF_DISK', 'PARKED', 'pending_leftover', seatId, null]);
    const want0 = await hashRouteBStdin(repo, Buffer.from(T9, 'utf8'), PATH, false);
    const want1 = await hashRouteBStdin(repo, Buffer.from(compose(['2\n', 'two\n'], ['6\n', 'six\n'], ['8\n', 'eight\n']), 'utf8'), PATH, false);
    assert.ok('h1' in rec.blobs);
    assert.equal(rec.blobs.h0[PATH], want0, 'h0 = T9\'s blob');
    assert.equal(rec.blobs.h1[PATH], want1, 'h1 = all three applied to h0');
    // Six more identical retries: no registry head change (equal h1, HLD-07), no request or event op; the 3rd+ reason escalates in T1R ≤ 300.
    // (Before the push: the double's C1 is in no fold, so once the engine evaluates the record's claim: guard the record ends.)
    const head = ctx.engine.registry().head();
    for (let i = 0; i < 6; i++) {
      const r = await edit('8\n', 'eight\n', `r${i}`);
      assert.equal(r.exit, 2);
      reasons.push(r.reason);
    }
    // The forms (the gate's hook trace rows), the caps on the reason exactly as the hook printed it (stderr carries the reason and nothing
    // else), and the escalation clause from the 3rd deny on the key (Plan 6 registers the catalog text; until then the code line carries
    // escalate=1).
    const forms = h.trace.events.slice(mark).filter((e) => e.kind === 'hook' && (e as { outcome: string }).outcome === 'g1').map((e) => (e as { form?: string }).form);
    assert.deepEqual(forms, ['T1', ...Array<string>(8).fill('T1R')], 'T1 on the first deny of C1 in the turn, T1R after');
    assert.ok(reasons[0]!.length <= 1_050, 'T1 ≤ 1,050');
    for (const [i, r] of reasons.entries()) {
      if (i > 0) assert.ok(r.length <= 300, `deny ${i}: T1R ≤ 300 (got ${r.length})`);
      assert.equal(r.includes('escalate=1'), i >= 2, `deny ${i}: the escalation clause from the 3rd deny on the key`);
    }
    await waitFor(async () => (await tmpFiles(ctx)).length === 0, 'the retries converted');
    assert.equal(ctx.engine.registry().head(), head, 'six retries change no registry head');
    assert.equal(shadowsOf(ctx).length, 1, 'one record');
    const after = outboxKinds().slice(before.length);
    assert.equal(after.filter((k) => k === 'request' || k === 'event').length, 0, 'no request or event op');
    assert.equal(await readFile(join(root, PATH), 'utf8'), T9, 'the working file never changes');
    assert.deepEqual(ctx.items.unacked(seatId).filter((id) => id === rec.id), [rec.id], 'TurnItems lists the record id once');
    // One hold op per governed window: the iteration drafts the record's hold op (Outbox.replaceHold, one per hold id), never one per deny.
    await h.engines.peers[0]!.engine.iterate();
    const holdDrafts = h.outboxOf(0).drafts().filter((d) => (d as { type: string; hold_id?: string }).type === 'hold' && (d as { hold_id?: string }).hold_id === rec.id);
    assert.ok(holdDrafts.length <= 1, `one hold op for the record in this window (got ${holdDrafts.length})`);
    // After one governed push the board tip carries held/<hold_id>/h0|h1/<path>.
    await h.engines.rounds(3);
    const tip = await remoteBoardTip(h.engines);
    assert.ok(tip !== undefined);
    const tree = (await repo.run(['ls-tree', '-r', '--name-only', tip], {})).stdout.toString('utf8');
    assert.ok(tree.includes(`held/${rec.id}/h0/${PATH}`) && tree.includes(`held/${rec.id}/h1/${PATH}`), 'mirrored on the board');
  } finally {
    await h.cleanup();
  }
});

test('the tmp record is fsynced, 0600 and on the worktree\'s volume before the G1 reply', T10, async () => {
  const { h, ctx, edit } = await rig();
  try {
    // Hold every conversion until the test looked at the tmp files.
    const real = ctx.shadows.convert.bind(ctx.shadows);
    let release!: () => void;
    const latch = new Promise<void>((r) => { release = r; });
    (ctx.shadows as unknown as { convert: ShadowRecorder['convert'] }).convert = async (id, b) => { await latch; return real(id, b); };
    const mark = h.trace.events.length;
    assert.equal((await edit('2\n', 'two\n', 'k1')).exit, 2);
    const ev = h.trace.events.slice(mark);
    const pre = ev.findIndex((e) => e.kind === 'deny_record' && (e as { phase: string }).phase === 'prerecord');
    const reply = ev.findIndex((e) => e.kind === 'hook' && (e as { event: string }).event === 'PreToolUse');
    assert.ok(pre >= 0 && pre < reply, 'deny_record{prerecord} precedes the reply\'s hook event');
    const id = (ev[pre] as { id: string }).id;
    const f1 = join(ctx.repo.coworkDir, 'tmp', `deny-${id}-1.bin`);
    const b1 = await readFile(f1);
    const meta = JSON.parse(b1.subarray(0, b1.indexOf(0x0a)).toString('utf8')) as { base_len: number; post_len: number };
    assert.equal(meta.base_len, Buffer.byteLength(T9), 'the meta line plus base and post bytes');
    if (process.platform !== 'win32') assert.equal((await ctx.ports.fs.lstat(f1))!.mode & 0o777, 0o600);
    assert.equal((await edit('6\n', 'six\n', 'k2')).exit, 2);
    const b2 = await readFile(join(ctx.repo.coworkDir, 'tmp', `deny-${id}-2.bin`));
    assert.equal((JSON.parse(b2.subarray(0, b2.indexOf(0x0a)).toString('utf8')) as { base_len: number | null }).base_len, null, 'a repeat writes the post bytes only');
    release();
    await waitFor(async () => (await tmpFiles(ctx)).length === 0, 'convert deletes every deny-<id>-*.bin');
  } finally {
    await h.cleanup();
  }
});

test('a broken clean filter → local_only stub, no blob on the remote', T10, async () => {
  const h = await seatHarness({ peers: 2, bindings: { regions }, files: { [PATH]: Buffer.from(T9, 'utf8'), '.gitattributes': Buffer.from('*.txt filter=broken\n', 'utf8') } });
  try {
    await h.engines.startAll();
    await h.engines.rounds(2);
    const p = h.engines.peers[0]!;
    await p.core.repo.run(['config', 'filter.broken.clean', 'false'], {});
    await p.core.repo.run(['config', 'filter.broken.required', 'true'], {});
    const ctx = h.daemons[0]!.ctx;
    const seat = h.fakeSeat(0);
    await seat.hello();
    await seat.hook('SessionStart', { source: 'startup', session_id: 'a1' });
    const r = await seat.hook('PreToolUse', { tool_name: 'Edit', tool_use_id: 'k1', tool_input: { old_string: '2\n', new_string: 'COWORK_CANARY_k1\n', file_path: join(p.clone.dir, 'src', 't9.txt') } });
    assert.equal(r.exit, 2);
    await waitFor(async () => shadowsOf(ctx).length === 1 && (await tmpFiles(ctx)).length === 0, 'the conversion settled');
    const [rec] = shadowsOf(ctx);
    assert.deepEqual(rec!.guards.map((g) => g.name), [`claim:${C1}`, 'filter-failure']);
    assert.ok('h1' in rec!.blobs && Object.keys(rec!.blobs.h1).length === 0, 'no h1');
    assert.equal(rec!.local_only, true);
    await h.engines.rounds(3);
    const tip = await remoteBoardTip(h.engines);
    const tree = (await p.core.repo.run(['ls-tree', '-r', '--name-only', tip!], {})).stdout.toString('utf8');
    assert.ok(!tree.includes(`held/${rec!.id}/`), 'the content-free stub has no held/ subtree');
    const objs = (await p.core.repo.run(['--git-dir', h.engines.remote.dir, 'rev-list', '--all', '--objects'], {})).stdout.toString('utf8').split('\n').map((l) => l.split(' ')[0]!).filter(Boolean);
    for (const o of objs) {
      const t = (await p.core.repo.run(['--git-dir', h.engines.remote.dir, 'cat-file', '-p', o], { okCodes: [0, 128] })).stdout.toString('utf8');
      assert.ok(!t.includes('COWORK_CANARY_k1'), `remote object ${o} carries no post-image bytes`);
    }
  } finally {
    await h.cleanup();
  }
});

test('a daemon restart mid-turn composes a repeat over the current disk bytes', T10, async () => {
  const { h, ctx, edit, root } = await rig();
  try {
    const repo = h.engines.peers[0]!.core.repo;
    assert.equal((await edit('2\n', 'two\n', 'k1')).exit, 2);
    await waitFor(async () => shadowsOf(ctx).length === 1 && (await tmpFiles(ctx)).length === 0, 'converted');
    const first = shadowsOf(ctx)[0]!;
    // The restart drops the per-key memory; the user changed line 9 on disk meanwhile.
    (ctx as unknown as { shadows: ShadowRecorder }).shadows = new ShadowRecorder(ctx);
    const disk = T9.replace('9\n', 'nine\n');
    await writeFile(join(root, PATH), disk);
    assert.equal((await edit('6\n', 'six\n', 'k2')).exit, 2);
    await waitFor(async () => (await tmpFiles(ctx)).length === 0, 'converted');
    const recs = shadowsOf(ctx);
    assert.equal(recs.length, 1, 'no second record');
    assert.equal(recs[0]!.id, first.id);
    assert.ok('h1' in recs[0]!.blobs && 'h1' in first.blobs);
    assert.equal(recs[0]!.blobs.h0[PATH], first.blobs.h0[PATH], 'the first-deny h0 stays');
    assert.equal(recs[0]!.blobs.h1[PATH], await hashRouteBStdin(repo, Buffer.from(disk.replace('6\n', 'six\n'), 'utf8'), PATH, false), 'h1 = the repeat over the current disk bytes');
  } finally {
    await h.cleanup();
  }
});

test('diskSnapshotId handles never leave the daemon', T10, async () => {
  const { h, ctx, edit } = await rig({ agentId: 'a1' });
  try {
    assert.equal((await edit('2\n', 'two\n', 'k1')).exit, 2);
    await waitFor(async () => shadowsOf(ctx).length === 1 && (await tmpFiles(ctx)).length === 0, 'converted');
    assert.equal(shadowsOf(ctx)[0]!.origin.endsWith('/a1'), true, 'origin <S>/a1 for an agent\'s Edit');
    const status = await readFile(join(ctx.repo.coworkDir, 'status.json'), 'utf8').catch(() => '');
    const trace = JSON.stringify(h.trace.events);
    for (const [what, text] of [['trace', trace], ['status.json', status]] as const) {
      assert.ok(!/"preHeld"|"bytes"|"spill"|"kind":"disk"/.test(text), `${what} holds no HeldRead/DiskSnapshot field`);
      assert.ok(!text.includes('two\n') && !text.includes('two\\n'), `${what} holds no working-tree bytes`);
    }
  } finally {
    await h.cleanup();
  }
});
