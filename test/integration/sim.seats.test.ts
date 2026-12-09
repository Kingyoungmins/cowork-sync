// The `seats` profile end to end (Plan 5 Task 17; TST-03, R5-16, R5-17, R2-L2, BL2-16, Q-13, OQ-19 (r3), OQ-17 (r2)): each peer runs its
// own in-process ClaudeDaemon with its own CLAUDE_PLUGIN_DATA directory and IPC key, fake seats speak to it over the real Ipc and
// handshake, and the run passes Plan 2's six and Plan 3's ten exit oracles. Real git against file:// bare remotes; a failed run keeps
// its temp root. The Claude oracles (O-LEASE, O-SEAT, O-TURN-ORIGIN, O-HUMANONLY, O-EDITCHECK) and the F-ED-1, author_disk and repro
// cells are Task 18's (they need oraclesClaude.ts and Plan 4's claims).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASE_NAMESPACE } from '../../src/engine/refs.js';
import { canonRoot } from '../../src/data/canonRoot.js';
import { realFs, realRootProbe } from '../../src/ports/fs.js';
import { realRandom } from '../../src/ports/random.js';
import { readIpcKey } from '../../src/sec/ipcKey.js';
import { realWinAcl } from '../../src/sec/winAcl.js';
import { closeClaudePeers } from '../sim/claudePeer.js';
import { claudePeerOf } from '../sim/engineAdapter.js';
import { seatsSetup } from '../sim/fakeSeats.js';
import { SEATS_OP_KINDS } from '../sim/generators.js';
import { runSim, type Oracle, type SimContext, type SimResult } from '../sim/harness.js';
import { exitOracles } from '../sim/oracles.js';

function okOrFail(r: SimResult): void {
  assert.ok(r.ok, `run failed: ${JSON.stringify(r.failure)}; artifacts kept in ${String(r.artifactsDir)}; op-log tail ${JSON.stringify(r.opLog.slice(-8))}`);
}

/** Computes `at(ctx)` at quiescence, while the temp root still exists. */
function capture<T>(at: (ctx: SimContext) => Promise<T>): Oracle & { value: T | null } {
  const o: Oracle & { value: T | null } = {
    name: 'CAPTURE', value: null,
    async atQuiescence(ctx) {
      o.value = await at(ctx);
      return null;
    },
  };
  return o;
}

const SEAT_KINDS: ReadonlySet<string> = new Set(SEATS_OP_KINDS);
const ranSeatOps = (r: SimResult): number => r.opLog.filter((e) => SEAT_KINDS.has(e.kind) && !e.detail.includes('skipped')).length;

// Two full runSim runs: one took 2762 s on the implementer's Windows PC (p5-t17-14), so 60 min cancelled the second run (p5-t17-17).
test('seats-smoke-0: the same seed twice gives an identical op-log, trace and remote ref oids with 3 fake seats per peer', { timeout: 180 * 60_000 }, async () => {
  const runs: SimResult[] = [];
  try {
    for (let k = 0; k < 2; k++) {
      const s = seatsSetup('seats-smoke-0', { peers: 3, seatsPerPeer: 3 });
      const r = await runSim(s.tuple, s.factory, exitOracles(RELEASE_NAMESPACE, { holds: { markers: s.markers } }), s.options);
      await closeClaudePeers();
      okOrFail(r);
      runs.push(r);
    }
  } finally {
    await closeClaudePeers();
  }
  const [a, b] = runs as [SimResult, SimResult];
  assert.ok(ranSeatOps(a) > 0, 'fake seats ran ops');
  assert.deepEqual(b.opLog, a.opLog);
  assert.deepEqual(b.remoteRefs, a.remoteRefs);
});

test('peers start through Engine.start plus setupLiveRepo', { timeout: 30 * 60_000 }, async () => {
  const s = seatsSetup('seats-start-0', { peers: 3, seatsPerPeer: 1, steps: 12 });
  const probe = capture(async (ctx) => Promise.all(ctx.engines.map(async (e) => {
    const cp = claudePeerOf(e)!;
    const repo = cp.repo!;
    const live = readFileSync(join(repo.coworkDir, 'live'), 'utf8');
    const key = await readIpcKey(repo.dataDir, { fs: realFs, random: realRandom, platform: process.platform, uid: process.getuid?.() ?? null, acl: realWinAcl });
    return {
      live, root: canonRoot(realpathSync.native(e.peer.dir), realRootProbe, process.platform), keyOk: key.ok,
      daemons: cp.generation, serving: cp.daemon?.server !== null && cp.daemon !== null, dataDir: repo.dataDir,
    };
  })));
  try {
    const r = await runSim(s.tuple, s.factory, [...exitOracles(RELEASE_NAMESPACE, { holds: { markers: s.markers } }), probe], s.options);
    okOrFail(r);
    // No `dist/cli.js start`: every start row is the adapter's Engine.start (R5-17).
    assert.ok(r.opLog.filter((e) => e.kind === 'start').length >= 3);
  } finally {
    await closeClaudePeers();
  }
  const peers = probe.value!;
  assert.equal(peers.length, 3);
  const dirs = new Set<string>();
  for (const p of peers) {
    assert.equal(p.live, `${p.root}\n`, '<gitdir>/cowork/live names the canonical root');
    assert.equal(p.keyOk, true, 'CLAUDE_PLUGIN_DATA/ipc.key verifies');
    assert.ok(p.daemons >= 1 && p.serving, 'the peer daemon serves');
    dirs.add(p.dataDir);
  }
  assert.equal(dirs.size, 3, 'each peer its own CLAUDE_PLUGIN_DATA');
});
