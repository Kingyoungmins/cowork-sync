// Plan 5 Task 9: the DEGRADED integration leg (06 test 28, CCI-34, TC-CCI-13 first half, R1-807, R2-B9, R5-25) — a seat
// whose host timed a gate out (an unmatched edit Post) keeps a teammate's change to its 30-min read set pending as read_lease
// (source 'degraded'), while a change to another seat's read file applies. The seat harness (real git, file:// remote, the
// real Ipc port); ReadSets is a double (Task 12's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReadSets } from '../../src/claude/daemon/post.js';
import { bindEngineClaude, harnessRounds } from '../helpers/claudeRig.js';
import { readWork } from '../helpers/coreFixture.js';
import { seatHarness } from '../helpers/seatHarness.js';

test('health.degraded integration leg: a peer change to the DEGRADED seat\'s read file stays pending read_lease (source degraded) while a change to another seat\'s read file applies', async () => {
  const reads = new Map<string, Set<string>>();
  const readSets = Object.assign(new ReadSets(), { fullReadSet: (seatId: string) => reads.get(seatId) ?? new Set<string>() });
  const h = await seatHarness({ peers: 1, files: { 'r.ts': Buffer.from('r0\n'), 'b.ts': Buffer.from('b0\n') }, ctx: { readSets } });
  try {
    bindEngineClaude(h);   // the production composition: the engine's ClaudeEnginePort is the daemon's ctx.defer
    const fx = h.engines;
    await fx.startAll();
    await harnessRounds(h, 3);
    const p = fx.peers[0]!;
    const ctx = h.daemons[0]!.ctx;
    const a = h.fakeSeat(0);
    const b = h.fakeSeat(0);
    for (const s of [a, b]) { await s.hello(); await s.hook('SessionStart', {}); }
    reads.set(a.seatId()!, new Set(['r.ts']));
    reads.set(b.seatId()!, new Set(['b.ts']));
    ctx.health.onPost(a.seatId()!, 'tu-9');   // a Post with no gate request: the host timed the PreToolUse out
    assert.ok(ctx.seats.seatWiring(a.seatId()!).flags.includes('DEGRADED'));
    assert.deepEqual([...ctx.health.degradedPaths()], [['r.ts', a.seatId()!]]);
    // Two change sets: the paths of one CS form one write group and apply together, so one CS per file.
    await fx.pushTeamChange({ 'r.ts': Buffer.from('r1\n') });
    await fx.pushTeamChange({ 'b.ts': Buffer.from('b1\n') });
    for (let i = 0; i < 14 && (await readWork(p, 'b.ts'))?.toString('utf8') !== 'b1\n'; i++) await harnessRounds(h, 1);
    assert.equal((await readWork(p, 'b.ts'))?.toString('utf8'), 'b1\n', 'the other seat\'s read file applies');
    assert.equal((await readWork(p, 'r.ts'))?.toString('utf8'), 'r0\n', 'the DEGRADED seat\'s read file stays pending');
    const tag = ctx.defer.tags().get('r.ts');
    assert.deepEqual([tag?.reason, tag?.source], ['read_lease', 'degraded']);
  } finally {
    await h.cleanup();
  }
});
