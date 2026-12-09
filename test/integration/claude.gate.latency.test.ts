// Plan 5 Task 10 (integration): gate latency and the reply path (06 test 8 daemon half, TC-CCI-03, CCI-12, BL2-21, R1-401, R5-32). A fake
// seat sends 500 edit-class PreToolUse hooks over the real Ipc port. The daemon's handling time is measured by the test (frame receipt, when
// SeatRegistry.fromHook runs, to the reply write, when the server calls recordHookHandling right after sc.send) in real time, not traced.
// The end-to-end ≤ 100 ms half is Task 17's FakeHost leg.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import { seatHarness, type SeatHarness } from '../helpers/seatHarness.js';
import { spyRunner, type GitCall } from '../helpers/snapFixture.js';
import { writeWork } from '../helpers/coreFixture.js';
import { generateBigBomCrlf } from '../sim/fixtures/bigBomCrlf.js';
import { seededRandom } from '../../src/ports/random.js';
import { C } from '../../src/claude/wire/constants.js';
import type { GitRunner } from '../../src/git/runner.js';

const T30 = { timeout: 30 * 60_000 };
const N = 500;

/** Stamps frame receipt and reply write of each hook in order (hooks are sent one at a time). */
function instrument(h: SeatHarness, timeline?: string[]): number[] {
  const ctx = h.daemons[0]!.ctx;
  const samples: number[] = [];
  let recv = 0;
  const seats = ctx.seats as { fromHook: (...a: unknown[]) => unknown };
  const fromHook = seats.fromHook.bind(seats);
  seats.fromHook = (...a: unknown[]) => { recv = performance.now(); timeline?.push('recv'); return fromHook(...a); };
  const health = ctx.health as { recordHookHandling: (ms: number) => void };
  const record = health.recordHookHandling.bind(health);
  health.recordHookHandling = (ms: number) => { samples.push(performance.now() - recv); timeline?.push('reply'); record(ms); };
  return samples;
}

const p95 = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1] ?? 0;

test('latency: 500 gate requests while six 1.3 MB files are applied: daemon ≤ 15 ms p95, event-loop delay ≤ 20 ms, zero G4', T30, async () => {
  const h = await seatHarness({ peers: 2 });
  try {
    const fx = h.engines;
    await fx.startAll();
    await fx.rounds(2);
    const seat = h.fakeSeat(0);
    await seat.hello();
    await seat.hook('SessionStart', { source: 'startup', session_id: 'a1' });
    const random = seededRandom('p5-gate-latency');
    const big: Record<string, Buffer> = {};
    for (let i = 0; i < 6; i++) big[`big/b${i}.py`] = generateBigBomCrlf(26_436, random);
    await fx.pushTeamChange(big);
    const samples = instrument(h);
    const loop = monitorEventLoopDelay({ resolution: 1 });
    loop.enable();
    let applying = true;
    const applier = (async () => {
      while (applying) {
        await h.advance(2_500);
        await fx.peers[0]!.engine.iterate();
      }
    })();
    let g4 = 0;
    try {
      for (let i = 0; i < N; i++) {
        const r = await seat.hook('PreToolUse', { tool_name: 'Edit', tool_use_id: `lat-${i}` });
        if (r.exit !== 0) g4 += 1;
      }
    } finally {
      applying = false;
      await applier;
      loop.disable();
    }
    assert.equal(g4, 0, 'zero G4 (every edit answered G2)');
    assert.equal(samples.length >= N, true, `${samples.length} handled`);
    const daemonP95 = p95(samples.slice(-N));
    const maxDelayMs = loop.max / 1e6;
    if (process.platform === 'win32') {
      assert.ok(daemonP95 <= C.GATE_DAEMON_P95_MS, `daemon handling p95 ${daemonP95.toFixed(2)} ms ≤ ${C.GATE_DAEMON_P95_MS}`);
      assert.ok(maxDelayMs <= C.EVENT_LOOP_BLOCK_MS, `event-loop delay max ${maxDelayMs.toFixed(2)} ms ≤ ${C.EVENT_LOOP_BLOCK_MS}`);
    } else {
      // Measured on every OS; the gate is enforced on windows-latest (R5-32).
      console.log(`daemon p95 ${daemonP95.toFixed(2)} ms, event-loop max ${maxDelayMs.toFixed(2)} ms`);
    }
  } finally {
    await h.cleanup();
  }
});

test('the gate reply path spawns no git process', T30, async () => {
  const h = await seatHarness({ peers: 1 });
  try {
    const fx = h.engines;
    await fx.startAll();
    await fx.rounds(2);
    const p = fx.peers[0]!;
    await writeWork(p, 'src/a.ts', 'export const a = 1;\n');   // a target file: every G2 holds a pre-image to settle
    // A tick admits it first: until one has listed it, a new path is a pending new path (06 §3.5.2 row 5, NF-1), G2 with no
    // claim and no pre-image to settle.
    await fx.rounds(1);
    const seat = h.fakeSeat(0);
    await seat.hello();
    await seat.hook('SessionStart', { source: 'startup', session_id: 'a1' });
    const timeline: string[] = [];
    const calls: GitCall[] = [];
    const repo = p.core.repo as unknown as { runner: GitRunner };
    repo.runner = spyRunner(repo.runner, calls, timeline);
    instrument(h, timeline);
    for (let i = 0; i < N; i++) {
      const r = await seat.hook('PreToolUse', { tool_name: 'Edit', tool_use_id: `rp-${i}` });
      assert.equal(r.exit, 0);
    }
    await h.daemons[0]!.ctx.reads.drain();
    // Between each frame's receipt and its reply write: no git call.
    let open = false;
    let inside = 0;
    for (const t of timeline) {
      if (t === 'recv') open = true;
      else if (t === 'reply') open = false;
      else if (open) inside += 1;
    }
    assert.equal(inside, 0, 'zero git calls between a frame\'s receipt and its reply write');
    // Each G2's pre-image settle (hash-object --stdin --path, never -w) runs after the reply.
    const hashes = calls.filter((c) => c.args[0] === 'hash-object');
    assert.ok(hashes.length >= 1, 'the settles ran after the replies');
    assert.ok(hashes.every((c) => c.args.includes('--stdin') && !c.args.includes('-w') && c.args.some((a) => a.startsWith('--path'))), JSON.stringify(hashes.slice(0, 2)));
  } finally {
    await h.cleanup();
  }
});
