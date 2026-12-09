// test/integration/claude.shadow.crash.test.ts — Plan 5 Task 11: kill at deny.prerecord and right after the G1 reply (06 test 16,
// TC-CCI-08, O-RECORD-FIRST unit, CCI-18 step 7). In-process: the trial drops the daemon's ShadowRecorder (its per-key memory and any
// conversion in flight) and attaches the daemon again; Task 5's attach runs convertLeftovers first (R5-55). Real-process kill -9 runs in
// Task 18's FakeHost matrix. COWORK_T11_TRIALS (default 100) sets the trials per point.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { seatHarness } from '../helpers/seatHarness.js';
import { remoteBoardTip } from '../helpers/engineFixture.js';
import { noRegions } from '../../src/claude/daemon/regions.js';
import { ShadowRecorder, applyToolInput } from '../../src/claude/daemon/shadow.js';
import { hashRouteBStdin } from '../../src/data/blobRoutes.js';
import { KilledAt, setCrashHandler } from '../../src/ports/crashpoint.js';
import { seededRandom, randomInt } from '../../src/ports/random.js';
import type { CoreOptions } from '../helpers/coreFixture.js';
import type { ClaimViewCopy, PredictResultCopy, RegionsPort } from '../../src/claude/daemon/claudeDaemon.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';

const TRIALS = Number(process.env['COWORK_T11_TRIALS'] ?? '100');
const C1 = 'aaaaaaaaaaaaaaaa';
const PATH = 'src/t9.txt';
const T9 = Array.from({ length: 9 }, (_, i) => `${i + 1}\n`).join('');
const regions: RegionsPort = {
  ...noRegions,
  claimView: (): ClaimViewCopy => ({ tip: '1'.repeat(40) as ClaimViewCopy['tip'], claims: [{
    claimId: C1, path: PATH, holder: { peer: 'f'.repeat(32), seat: '9'.repeat(32), epoch: 'e1', agent: '' }, granularity: 'block',
    label: { kind: 'block', qualname: 'lines', simple: 'lines', type: '', disc: '' }, regionSpec: 'lines', csId: 'cs1',
    source: { kind: 'folded', anchor: '0'.repeat(40), anchorBlob: null, ranges: [[1, 9]], tombstones: [] }, order: { tier: 0, a: 1, b: 1 }, grant: null, reservedForReq: null }] }),
  predict: async (): Promise<PredictResultCopy> => ({ status: 'located', diskLines: [[2, 2]], hunksInBase: [], touches: [{ claimId: C1, reason: 'overlap' }],
    moved: null, fallbackUsed: false, ownTouches: [], ownContained: false }),
};
// C1 lives only in the daemon's stub claimView above, never on the board. Since Plan 4 the engine's claim PREDICATE is the
// real one (plan4Ports' regionGate: a guard whose claim is absent from the folded view does not block, HLD-45), so it would
// release the claim:C1 PIN at the first iterations and the SHADOW could not be followed to the board. The engines' gate
// keeps claim:C1 blocking — the same world the stub view describes — and answers every other guard as the real gate does.
const holdC1: CoreOptions['ports'] = (deps) => ({
  gate: { ...deps.gate, claimStillBlocks: async (r) => r.guards.some((g) => g.name === `claim:${C1}`) || deps.gate.claimStillBlocks(r) },
});
const shadowOf = (ctx: DaemonCtx) => ctx.engine.registry().nonTerminal().find((r) => r.kind === 'PATCH' && r.guards.some((g) => g.name === `claim:${C1}`));

test('kill -9 at deny.prerecord and right after the G1 reply, 100 trials each → the record exists after restart and reaches the board after one push', { timeout: 60 * 60_000 }, async () => {
  const h = await seatHarness({ peers: 2, bindings: { regions }, files: { [PATH]: Buffer.from(T9, 'utf8') }, ports: holdC1 });
  try {
    await h.engines.startAll();
    await h.engines.rounds(2);
    const peer = h.engines.peers[0]!;
    const daemon = h.daemons[0]!;
    const ctx = daemon.ctx;
    const seat = h.fakeSeat(0);
    await seat.hello();
    await seat.hook('SessionStart', { source: 'startup', session_id: 'a1' });
    const rnd = seededRandom('t11-crash');
    const lines = [2, 3, 4, 5, 6, 7, 8];
    for (const point of ['deny.prerecord', 'after-reply'] as const) {
      for (let t = 0; t < TRIALS; t++) {
        const n = lines[randomInt(rnd, lines.length)]!;
        const input = { old_string: `${n}\n`, new_string: `L${n}-${point}-${t}\n` };
        // The fresh daemon instance composes over the current disk bytes (this task's Notes): the expected h1.
        const want = await hashRouteBStdin(peer.core.repo, applyToolInput('Edit', input, Buffer.from(T9, 'utf8'))!, PATH, false);
        let prev: ((name: string) => void) | null = null;
        if (point === 'deny.prerecord') {
          prev = setCrashHandler((name) => { if (name === 'deny.prerecord') throw new KilledAt(name); });
        } else {
          // Trial b: the reply is received, convert is held by a latch and the instance dropped before it runs.
          (ctx.shadows as unknown as { convert: ShadowRecorder['convert'] }).convert = () => new Promise(() => undefined);
        }
        try {
          await seat.hook('PreToolUse', { tool_name: 'Edit', tool_use_id: `${point}-${t}`, tool_input: { ...input, file_path: join(peer.clone.dir, 'src', 't9.txt') } }).catch(() => undefined);
        } finally {
          if (point === 'deny.prerecord') setCrashHandler(prev);
        }
        // The instance dropped; a new one attached over the same repo: convertLeftovers runs first in attach.
        (ctx as unknown as { shadows: ShadowRecorder }).shadows = new ShadowRecorder(ctx);
        await daemon.attach(peer.engine, peer.core);
        const left = (await ctx.ports.fs.readdir(join(ctx.repo.coworkDir, 'tmp')).catch(() => [] as string[])).filter((f) => f.startsWith('deny-'));
        assert.deepEqual(left, [], `${point} #${t}: every leftover converted before attach returned`);
        const rec = shadowOf(ctx);
        assert.ok(rec !== undefined && 'h1' in rec.blobs, `${point} #${t}: the SHADOW exists`);
        assert.equal(rec.blobs.h1[PATH], want, `${point} #${t}: its h1 is this trial's post-image`);
      }
    }
    // After one governed push its held/ entries are on the remote.
    await h.engines.rounds(3);
    const rec = shadowOf(ctx)!;
    const tip = await remoteBoardTip(h.engines);
    const tree = (await peer.core.repo.run(['ls-tree', '-r', '--name-only', tip!], {})).stdout.toString('utf8');
    assert.ok(tree.includes(`held/${rec.id}/h0/${PATH}`) && tree.includes(`held/${rec.id}/h1/${PATH}`));
  } finally {
    await h.cleanup();
  }
});
