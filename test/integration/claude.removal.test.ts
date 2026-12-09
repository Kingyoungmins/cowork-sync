// Plan 5 Task 9: the LIF-36 removal stopgap (06 §3.17.4, 09 test 23, 06 test 42 disable/key part, TC-CCI-11, CCI-53, R2-I4,
// R5-51, OQ-13 (r2)). Liveness's first check after the change answers 'shutdown'; removalShutdown removes this daemon's live
// marker before any push, makes no snapshot or working-tree write, pushes once with the seat_end and leave ops, logs
// DAEMON_REMOVED and raises one NT_PLUGIN_REMOVED. The seat harness (real git, file:// remote, the real Ipc port).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Liveness, liveMarkerContent, removalShutdown } from '../../src/claude/daemon/liveness.js';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import type { Oid } from '../../src/git/oid.js';
import { readWork, workPath, writeWork } from '../helpers/coreFixture.js';
import { countCalls, remoteBoardTip } from '../helpers/engineFixture.js';
import { seatHarness } from '../helpers/seatHarness.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';

test('plugin disabled or ipc.key deleted → removal shutdown within 30 s plus one drain push; no working-tree mtime change afterwards', async () => {
  // The three runs of the check: the first Liveness.check() after each change answers 'shutdown'.
  for (const change of ['enabledPlugins', 'ipc.key', 'runtime'] as const) {
    const st = { plugin: true, key: 'k' as string | null, runtime: true };
    let shut = 0;
    const l = new Liveness({} as DaemonCtx, { pluginEnabled: async () => st.plugin, keyHash: async () => st.key, runtimeExists: async () => st.runtime, shutdown: async () => { shut += 1; } });
    assert.equal(await l.check(), 'ok');
    if (change === 'enabledPlugins') st.plugin = false; else if (change === 'ipc.key') st.key = null; else st.runtime = false;
    assert.deepEqual([await l.check(), shut], ['shutdown', 1], change);
  }

  const h = await seatHarness({ peers: 1, files: { 'w.txt': Buffer.from('w\n'), 'x.txt': Buffer.from('x0\n') } });
  try {
    const fx = h.engines;
    await fx.startAll();
    await fx.rounds(3);
    const p = fx.peers[0]!;
    const ctx = h.daemons[0]!.ctx;
    const seat = h.fakeSeat(0);
    await seat.hello();
    await seat.hook('SessionStart', {});
    const seatId = seat.seatId()!;
    const marker = join(ctx.repo.coworkDir, 'live');
    await writeFile(marker, liveMarkerContent(ctx.repo.root));
    // Recorders: the log, the notifier, and the instant the marker is unlinked relative to the trace.
    const logged: string[] = [];
    (ctx as { log: DaemonCtx['log'] }).log = { write: (_l, code) => { logged.push(code); } };
    const raised: string[] = [];
    (ctx.ports as { notifier: DaemonCtx['ports']['notifier'] }).notifier = { raise: (cls) => { raised.push(cls); } };
    const fs = ctx.ports.fs as { unlink: (p: string) => Promise<void> };
    const unlink = fs.unlink.bind(fs);
    let unlinkAt = -1;
    fs.unlink = async (x: string) => { if (x === marker) unlinkAt = h.trace.events.length; return unlink(x); };
    const mtime = async (): Promise<number> => (await stat(workPath(p, 'w.txt'))).mtimeMs;
    const before = await mtime();
    await fx.rounds(2);   // the seat_start and the seat's health events have left
    // A ready pair captured before the removal (a local edit closed by the quiet period) — the removal's push must carry it.
    // Captured under a FREEZE (no code publish, captures go on), lifted just before the removal, so it waits for that push.
    await p.engine.setFreezeReason('NOHOOKS', true, 'test');
    await writeWork(p, 'x.txt', 'x1 local\n');
    for (let i = 0; i < 10 && p.core.cs.ready().length === 0; i++) { fx.advance(21_000); await p.engine.iterate(); }
    assert.ok(p.core.cs.ready().length > 0, 'a captured ready pair waits');
    // An incoming team change to w.txt, fetched and folded while still frozen (no apply): with the removal's lease forced
    // idle it must never reach the disk, and the removal's push leases against the current board.
    await fx.pushTeamChange({ 'w.txt': Buffer.from('w team\n') });
    for (let i = 0; i < 4 && (await p.core.repo.readRef(p.core.refs.localBoard)) !== (await remoteBoardTip(fx)); i++) { fx.advance(21_000); await p.engine.iterate(); }
    assert.equal(await p.core.repo.readRef(p.core.refs.localBoard), await remoteBoardTip(fx), 'the team change is fetched');
    assert.equal((await readWork(p, 'w.txt'))?.toString('utf8'), 'w\n', 'frozen: not applied');
    await p.engine.setFreezeReason('NOHOOKS', false, 'test');
    const tip0 = (await remoteBoardTip(fx)) as Oid;
    const mark = h.trace.events.length;
    // "No snapshot" is no capture (Plan 2 Task 17's CCI-50 ruling: the lease-idle capture gate): no materialization and no
    // working-tree write; the read-only detection tick goes on.
    const spies = [countCalls(p.core.snapshot, 'materialize')];

    // The seat_start push of the rounds above may have closed the push window: the removal waits on the harness clock.
    await removalShutdown(p.engine, ctx, (ms) => h.advance(ms));
    fs.unlink = unlink;
    assert.equal((await ctx.ports.fs.lstat(marker)), null, 'the live marker is removed');
    const pushes = h.trace.since(mark).map((e, i) => ({ e, i: mark + i })).filter((x) => x.e.kind === 'push');
    assert.equal(pushes.length, 1, 'one drain push');
    assert.ok(unlinkAt >= 0 && unlinkAt <= pushes[0]!.i, 'the marker removal precedes any push');
    assert.equal(ctx.seats.seatActivity(seatId), 'ENDED', 'every live seat ended');
    await p.core.fetcher.fetch(true);
    const tip = (await remoteBoardTip(fx)) as Oid;
    const types: string[] = [];
    for (const b of await p.core.repo.firstParents(tip, tip0, 1_000)) {
      for (const l of (await readBoardCommit(p.core.repo, b)).opsLines) types.push((JSON.parse(l) as { type: string }).type);
    }
    assert.ok(types.includes('seat_end') && types.includes('leave'), `seat_end and leave pushed: ${JSON.stringify(types)}`);
    // The captured ready tree published with it: the one publish of the removal composed the change set commit C with
    // x.txt's captured local edit; nothing is ready any more.
    assert.equal(p.core.cs.ready().length, 0, 'the ready pair published');
    const pubs = h.trace.since(mark).filter((e): e is Extract<typeof e, { kind: 'publish' }> => e.kind === 'publish');
    assert.equal(pubs.length, 1, 'one publish');
    const c = pubs[0]!.c as Oid | null;
    assert.notEqual(c, null, 'the publish carries a change-set commit');
    const xEntry = (await p.core.repo.readTreeMap((await p.core.repo.readCommit(c!)).tree)).get('x.txt');
    assert.equal((await p.core.repo.readBlob(xEntry!.oid)).toString('utf8').replace(/\r\n/g, '\n'), 'x1 local\n');
    assert.deepEqual([logged.filter((c) => c === 'DAEMON_REMOVED').length, raised], [1, ['NT_PLUGIN_REMOVED']]);

    // Afterwards (until the exit): no snapshot and no working-tree write.
    await fx.rounds(4);
    for (const s of spies) s.restore();
    assert.deepEqual(spies.map((s) => s.n), [0], 'no materialization (capture) after the removal');
    assert.equal(await mtime(), before, 'the working file mtime is unchanged');
    assert.equal((await readWork(p, 'w.txt'))?.toString('utf8'), 'w\n', 'the incoming team change was never applied');
  } finally {
    await h.cleanup();
  }
});
