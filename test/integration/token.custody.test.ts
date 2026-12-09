// Plan 5 Task 14: token custody (06 #38, TC-CCI-10, O-TOKEN unit, INV-CCI-TOKEN, R2-H15, SEC-24; 09 #10 note case, 09 #22). The token's name
// is never spelled here: every env key is TOKEN_ENV (L-TOKEN).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { TOKEN_ENV } from '../../src/claude/client/mcp/doorbell.js';
import { spawnDaemon } from '../../src/claude/client/spawn.js';
import { canaryScan } from '../../src/claude/daemon/mcpTools.js';
import { realFs } from '../../src/ports/fs.js';
import { realIpc } from '../../src/ports/ipc.js';
import { realRandom } from '../../src/ports/random.js';
import { realClock } from '../../src/ports/clock.js';
import { realInbox } from '../../src/ports/inbox.js';
import { realWinAcl } from '../../src/sec/winAcl.js';
import { outboxCoordSlot } from '../../src/claude/daemon/claudeDaemon.js';
import { GatedClock } from '../helpers/gatedClock.js';
import { seatHarness, seatKeyOfSocket } from '../helpers/seatHarness.js';
import { ipcCapture } from '../helpers/ipcCapture.js';
import { inboxSocket } from '../helpers/inboxSocket.js';
import { mcpStdio, callResult } from '../helpers/mcpStdio.js';

const settle = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
async function until(f: () => boolean, ms = 5_000): Promise<void> {
  for (let t = 0; t < ms && !f(); t += 10) await settle(10);
  assert.ok(f(), 'condition not reached');
}
/** Every file under dir whose bytes contain needle (dir absent → none). */
function hits(dir: string, needle: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (readFileSync(p).includes(needle)) out.push(p);
    }
  };
  walk(dir);
  return out;
}
const remoteObjects = (dir: string): Buffer =>
  spawnSync('git', ['cat-file', '--batch-all-objects', '--batch'], { cwd: dir, maxBuffer: 1 << 28 }).stdout ?? Buffer.alloc(0);

test('06 #38 / TC-CCI-10: a canary token in every hook env and the MCP env leaves zero hits', async () => {
  const canary = `COWORK_CANARY_TOKEN_${randomBytes(4).toString('hex')}`;
  const inbox = await inboxSocket('open');
  const clock = new GatedClock({ startMono: 1_000_000 });
  const h = await seatHarness({ clock });
  try {
    const d = h.daemons[0]!;
    const results: string[] = [];
    (d.ctx.ring as unknown as { onResult: (n: string, r: string) => void }).onResult = (_n, r) => { results.push(r); };
    const ipc = ipcCapture(realIpc);
    const root = d.ctx.repo.root;
    const env = { CLAUDE_PLUGIN_DATA: d.ctx.repo.dataDir, CLAUDE_CODE_MESSAGING_SOCKET: inbox.path, [TOKEN_ENV]: canary };
    const m = mcpStdio({ env, ppid: 777, cwd: root, pluginRoot: join(root, 'plugin'), home: root, platform: process.platform },
      { fs: realFs, ipc, clock: realClock, random: realRandom, inbox: realInbox, watch: () => () => undefined, acl: realWinAcl, uid: process.getuid?.() ?? null });
    await m.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.270' } });
    const key = seatKeyOfSocket(inbox.path);
    await until(() => d.ctx.seats.byKey(key)?.mcpConnected === true);
    // Hooks of another seat carry the token in their env too (the host puts it in every hook's environment, spike 02).
    const seat = h.fakeSeat(0, { env: { [TOKEN_ENV]: canary } });
    await seat.hook('SessionStart');
    await seat.hook('UserPromptSubmit');
    for (let i = 0; i < 50; i++) assert.equal(callResult(await m.rpc('tools/call', { name: 'cowork_status', arguments: {} })).isError, false);
    const seatId = d.ctx.seats.byKey(key)!.seatId!;
    for (let i = 0; i < 3; i++) d.server!.sendToSeat(seatId, { t: 'ring', event_ids: [`e${i}`], text: `ring ${i}`, nonce: `cws-${'0'.repeat(15)}${i}` });
    await until(() => results.length === 3);
    m.eof();
    await m.done;
    // The daemon's environment never carries it (§3.17.2). The spawner's recorded env: the one routine spawnDaemon, called with a hook's
    // environment that carries the token, hands the child DAEMON_ENV, which drops every CLAUDE_* value. DaemonPorts has no env member
    // (Ruling): this harness daemon runs in the test process, so its environment snapshot is process.env, which never received the token.
    const recorded: Array<Record<string, string>> = [];
    await spawnDaemon({ repoRoot: root, branch: 'main' }, {
      fs: realFs, spawner: { spawn: (_argv, e) => { recorded.push({ ...e }); } }, env: { ...process.env, CLAUDE_CODE_MESSAGING_SOCKET: inbox.path, [TOKEN_ENV]: canary },
      pluginRoot: join(root, 'plugin'), dataDir: d.ctx.repo.dataDir, version: '0.0.0-test', passthrough: [],
    });
    assert.equal(recorded.length, 1);
    assert.ok(!JSON.stringify(recorded[0]).includes(canary), "the spawner's recorded env");
    assert.deepEqual(Object.keys(recorded[0]!).filter((k) => k.startsWith('CLAUDE_')), []);
    assert.ok(!JSON.stringify(process.env).includes(canary), "the in-process daemon's environment snapshot");
    // Every frame at the Ipc port, the cowork dir, the data dir and the remote's objects: zero occurrences.
    const frames = Buffer.concat(ipc.connected.flatMap((c) => c.events.map((e) => e.bytes)));
    assert.ok(frames.length > 0);
    assert.ok(!frames.includes(canary), 'no IPC frame carries the token');
    assert.deepEqual(hits(d.ctx.repo.coworkDir, canary), []);
    assert.deepEqual(hits(d.ctx.repo.dataDir, canary), []);
    assert.ok(!remoteObjects(h.engines.remote.dir).includes(canary));
    // The only write of the token: the stub's auth line, once per ring.
    const auth = inbox.lines().filter((l) => l.includes(canary));
    assert.equal(auth.length, 3);
    for (const l of auth) assert.equal(l, JSON.stringify({ type: 'auth', token: canary }));
  } finally {
    await h.cleanup();
    await inbox.close();
  }
});

test('09 #22: a 30-minute virtual run leaves zero token hits', { skip: 'pre-release gate (C4-27): 30 min virtual, 400 hook calls, 4 rings' }, async () => {
  // Runs in the pre-release gate with the 06 #38 cell's setup over 1,800,000 ms of GatedClock: grep IPC captures, logs, hook outputs,
  // tmp/evidence.jsonl, tmp/stage/, <gitdir>/cowork/**, CLAUDE_PLUGIN_DATA/** → 0.
});

test('09 #10 note case: a note carrying the canary is refused and nothing reaches the remote', async () => {
  const canary = `COWORK_CANARY_${randomBytes(4).toString('hex')}`;
  const h = await seatHarness({ bindings: { coordTools: outboxCoordSlot } });
  try {
    const d = h.daemons[0]!;
    assert.equal(d.ctx.bindings.noteScan, canaryScan, 'a test build binds canaryScan (X-51)');
    const seat = h.fakeSeat(0);
    await seat.hello();
    const r = await seat.tool('cowork_note', { text: `see ${canary}` });
    assert.equal((r.structured as Record<string, unknown>)['code'], 'NOTE_SECRET_HIT');
    assert.ok(!r.text.includes(canary));
    await h.advance(5_000);
    assert.ok(!remoteObjects(h.engines.remote.dir).includes(canary));
    assert.deepEqual(hits(d.ctx.repo.coworkDir, canary), [], 'logs and status.json');
  } finally {
    await h.cleanup();
  }
});
