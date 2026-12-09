// Plan 5 Task 9: NO_HOOKS end to end (06 test 27, CCI-35, SEC-29 second clause, R2-B11) — a seat that calls a cowork MCP tool
// with no hook within 10 s is NO_HOOKS and the checkout freezes NOHOOKS; a change with no seat window is human-class: the
// hook attribution answers false and the change opens Plan 3's human change-set. The seat harness (real git, file:// remote).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeWork } from '../helpers/coreFixture.js';
import { seatHarness } from '../helpers/seatHarness.js';

test('unreported writes are human-class', async () => {
  const h = await seatHarness({ peers: 1 });
  try {
    const fx = h.engines;
    await fx.startAll();
    await fx.rounds(3);
    const p = fx.peers[0]!;
    const daemon = h.daemons[0]!;
    const ctx = daemon.ctx;
    const seat = h.fakeSeat(0);
    await seat.hello();                     // paired by hello only: no hook ever
    const id = seat.seatId()!;
    ctx.health.onMcpToolCall(id);
    await h.advance(10_000);
    await ctx.health.tick();
    assert.equal(ctx.seats.seatWiring(id).wiring, 'NO_HOOKS');
    assert.deepEqual(p.core.view!.meta.freeze_reasons, ['NOHOOKS'], 'FREEZE NOHOOKS by one transition');

    await writeWork(p, 'h.ts', 'human\n');
    assert.equal(daemon.engineDeps.attribution.hookAttributed('h.ts'), false, 'no seat window: not hook-attributed');
    for (let i = 0; i < 4; i++) { fx.advance(21_000); await p.engine.iterate(); }
    const rows = p.core.cs.table().cs.filter((e) => e.paths.includes('h.ts'));
    assert.ok(rows.length >= 1 && rows.every((e) => e.origin === 'human'), `a human CS: ${JSON.stringify(p.core.cs.table().cs)}`);
  } finally {
    await h.cleanup();
  }
});
