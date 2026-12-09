// Plan 5 Task 9: the daemon lifetime with no session (06 §3.17.1, 06 test 42 lifetime, TC-CCI-11, CCI-50 exit path,
// INV-CCI-NO-ORPHAN, R5-35). Every MCP server killed and no hook after t0: from t0 + 120 s no detection tick and no
// working-tree write while the ready pair and the pending ops still publish; at t0 + 600 s runLoop drains IDLE_NO_SESSION,
// the last status.json is down + IDLE_NO_SESSION and the live marker stays (an idle exit keeps the repo live).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LEASE_EXIT_MS, LEASE_STOP_SYNC_MS } from '../../src/ports/lease.js';
import { runLoop } from '../../src/engine/loop.js';
import type { StatusJson } from '../../src/engine/status.js';
import { liveMarkerContent } from '../../src/claude/daemon/liveness.js';
import { seededRandom } from '../../src/ports/random.js';
import { VirtualScheduler } from '../sim/vscheduler.js';
import { workPath, writeWork } from '../helpers/coreFixture.js';
import { countCalls } from '../helpers/engineFixture.js';
import { seatHarness } from '../helpers/seatHarness.js';

const sleepReal = (ms: number): Promise<void> => new Promise<void>((r) => { setTimeout(r, ms).unref(); });

test('kill every MCP server and stop hooks: no snapshot or write after 2 min, only captured trees published, no process after 10 min, last status.json down + IDLE_NO_SESSION', async () => {
  const h = await seatHarness({ peers: 1, humanLeaseMin: 0, files: { 'w.txt': Buffer.from('w0\n') } });   // R5-62: the drain is the seat lease's
  try {
    const fx = h.engines;
    await fx.startAll();
    const p = fx.peers[0]!;
    const ctx = h.daemons[0]!.ctx;
    const marker = join(ctx.repo.coworkDir, 'live');
    await writeFile(marker, liveMarkerContent(ctx.repo.root));
    const seat = h.fakeSeat(0);
    await seat.hello();
    await seat.hook('SessionStart', {});
    // A ready pair captured just before t0: an edit observed and closed by the quiet period.
    await writeWork(p, 'w.txt', 'w1\n');
    for (let i = 0; i < 10 && p.core.cs.ready().length === 0; i++) { fx.advance(21_000); await p.engine.iterate(); }
    const lease = h.daemons[0]!.engineDeps.lease;
    await seat.mcpEof();   // t0: every seat ends (mcp_eof), no hook after
    seat.kill();
    while (lease.idleMs() < LEASE_STOP_SYNC_MS) await h.advance(10_000);
    // "No snapshot" is no capture (Plan 2 Task 17's CCI-50 ruling: the lease-idle capture gate): no materialization; the
    // read-only detection tick goes on.
    const ticks = countCalls(p.core.snapshot, 'materialize');
    const mtime = (await stat(workPath(p, 'w.txt'))).mtimeMs;
    await writeWork(p, 'w.txt', 'w2 after the idle edge\n');   // a later edit is never captured
    const after = (await stat(workPath(p, 'w.txt'))).mtimeMs;
    assert.notEqual(after, mtime);
    while (lease.idleMs() < LEASE_EXIT_MS - 20_000) { await h.advance(10_000); await p.engine.iterate(); }
    ticks.restore();
    assert.equal(ticks.n, 0, 'no capture (materialization) from t0 + 120 s');
    assert.equal((await stat(workPath(p, 'w.txt'))).mtimeMs, after, 'no daemon working-tree write');
    assert.equal(p.core.cs.ready().length, 0, 'the captured ready pair published');
    const sched = new VirtualScheduler(p.clock, seededRandom('lifetime-drain'));
    const handle = runLoop(p.engine, { scheduler: sched, clock: p.clock, lease });
    let finished = false;
    void handle.finished.then(() => { finished = true; });
    for (let i = 0; i < 80 && !finished; i++) { await h.advance(5_000); await sched.step(); await sleepReal(1); }
    assert.ok(finished, 'runLoop drained: the process would exit');
    await handle.finished;
    const s = JSON.parse((await readFile(join(p.deps.paths.coworkDir, 'status.json'))).toString('utf8')) as StatusJson;
    assert.deepEqual([s.state, s.message_code], ['down', 'IDLE_NO_SESSION']);
    assert.ok((await ctx.ports.fs.lstat(marker)) !== null, 'the idle exit keeps the live marker');
  } finally {
    await h.cleanup();
  }
});
