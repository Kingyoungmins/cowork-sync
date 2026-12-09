// Plan 5 Task 14: runMcpServer on PassThrough stdio, real Ipc, a seatHarness daemon (R2-H1…R2-H4, R2-H16, CCI-47, CCI-48, R1-104, A14-3, A14-5,
// 06 #26 #36 #43, 09 #30 MCP half). GatedClock where the server sleeps (heartbeats, backoff, the 30 s re-check); real time for EOF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { TOKEN_ENV } from '../../src/claude/client/mcp/doorbell.js';
import type { McpDeps, McpEnv } from '../../src/claude/client/mcp/server.js';
import { canonRoot } from '../../src/data/canonRoot.js';
import { realFs, realRootProbe } from '../../src/ports/fs.js';
import { realIpc } from '../../src/ports/ipc.js';
import { realRandom } from '../../src/ports/random.js';
import { realClock, type Clock } from '../../src/ports/clock.js';
import { realInbox } from '../../src/ports/inbox.js';
import { realWinAcl, type WinAcl } from '../../src/sec/winAcl.js';
import type { CoordToolsPort, ToolResult } from '../../src/claude/daemon/claudeDaemon.js';
import { TOOL_NAMES } from '../../src/claude/client/mcp/tools.js';
import { GatedClock } from '../helpers/gatedClock.js';
import { seatHarness, seatKeyOfSocket, type SeatHarness } from '../helpers/seatHarness.js';
import { mcpStdio, toolNames, callResult } from '../helpers/mcpStdio.js';
import { inboxSocket } from '../helpers/inboxSocket.js';
import { PLUGIN_VERSION } from '../../src/version.js';

const settle = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
async function until(f: () => boolean, ms = 5_000): Promise<void> {
  for (let t = 0; t < ms && !f(); t += 10) await settle(10);
  assert.ok(f(), 'condition not reached');
}

function envOf(cwd: string, o: { data?: string | null; socket?: string; extra?: Record<string, string> } = {}): McpEnv {
  const home = mkdtempSync(join(tmpdir(), 'mcp-home-'));
  const env: Record<string, string> = { ...(o.extra ?? {}) };
  if (o.data !== null && o.data !== undefined) env['CLAUDE_PLUGIN_DATA'] = o.data;
  if (o.socket !== undefined) { env['CLAUDE_CODE_MESSAGING_SOCKET'] = o.socket; env[TOKEN_ENV] = 'COWORK_CANARY_TOKEN_srv'; }
  return { env, ppid: 4_242, cwd, pluginRoot: join(home, 'plugins', 'cache', 'commonhold', 'commonhold', '0.2.0'), home, platform: process.platform };
}
function depsOf(clock: Clock, o: Partial<McpDeps> = {}): McpDeps {
  return { fs: realFs, ipc: realIpc, clock, random: realRandom, inbox: realInbox, watch: () => () => undefined, acl: realWinAcl, uid: process.getuid?.() ?? null, ...o };
}
/** A bare git work tree (`.git` a directory) for the non-live cells. */
function bareTree(): { root: string; gitdir: string } {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'mcp-repo-')));
  mkdirSync(join(root, '.git', 'cowork'), { recursive: true });
  return { root, gitdir: join(root, '.git') };
}
const INIT = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.270' } };

test('06 #36: non-live → one tool ≤ 400; creating the live marker → tools/list_changed and eight tools ≤ 3,000', async () => {
  const t = bareTree();
  let fire: (() => void) | null = null;
  const watched: string[] = [];
  const clock = new GatedClock({ startMono: 1_000 });
  const m = mcpStdio(envOf(t.root), depsOf(clock, { watch: (p, cb) => { watched.push(p); fire = cb; return () => undefined; } }));
  const init = await m.rpc('initialize', INIT);
  assert.deepEqual((init['result'] as { serverInfo: unknown }).serverInfo, { name: 'commonhold', version: PLUGIN_VERSION }, 'the rename: serverInfo names the product');
  assert.deepEqual(toolNames(await m.rpc('tools/list')), ['cowork_status']);
  // win32: the repo walk canonicalizes the drive letter (c:\ vs C:\); the path is otherwise the same.
  const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p);
  assert.deepEqual(watched.map(fold), [fold(join(t.gitdir, 'cowork', 'live'))]);
  writeFileSync(join(t.gitdir, 'cowork', 'live'), `${canonRoot(t.root, realRootProbe, process.platform)}\n`);
  fire!();
  assert.deepEqual(m.notifications(), ['notifications/tools/list_changed']);
  assert.deepEqual(toolNames(await m.rpc('tools/list')), [...TOOL_NAMES]);
  m.eof();
  await m.done;
  // With a no-op watch the 30 s re-check sees the marker.
  const t2 = bareTree();
  const c2 = new GatedClock({ startMono: 1_000 });
  const m2 = mcpStdio(envOf(t2.root), depsOf(c2));
  await m2.rpc('initialize', INIT);
  writeFileSync(join(t2.gitdir, 'cowork', 'live'), `${canonRoot(t2.root, realRootProbe, process.platform)}\n`);
  c2.advance(29_000);
  await settle(20);
  assert.deepEqual(m2.notifications(), []);
  c2.advance(1_000);
  await until(() => m2.notifications().length === 1);
  assert.equal(toolNames(await m2.rpc('tools/list')).length, 8);
  m2.eof();
  await m2.done;
});

async function withDaemon<T>(f: (h: SeatHarness, clock: GatedClock, root: string, data: string) => Promise<T>, o?: { coordTools?: CoordToolsPort }): Promise<T> {
  const clock = new GatedClock({ startMono: 1_000_000 });
  const h = await seatHarness({ clock, ...(o?.coordTools !== undefined ? { bindings: { coordTools: o.coordTools } } : {}) });
  try {
    const root = h.daemons[0]!.ctx.repo.root;
    return await f(h, clock, root, h.daemons[0]!.ctx.repo.dataDir);
  } finally {
    await h.cleanup();
  }
}

test('initialize below 2.1.270 → only cowork_status carrying CC_TOO_OLD, and the daemon gives edit-class calls CC_TOO_OLD', async () => {
  await withDaemon(async (h, clock, root, data) => {
    const socket = 'mcp-old-socket';
    const m = mcpStdio(envOf(root, { data, socket }), depsOf(clock));
    await m.rpc('initialize', { ...INIT, clientInfo: { name: 'claude-code', version: '2.1.269' } });
    assert.deepEqual(toolNames(await m.rpc('tools/list')), ['cowork_status']);
    const r = callResult(await m.rpc('tools/call', { name: 'cowork_status', arguments: {} }));
    assert.equal(r.isError, false);
    assert.deepEqual(r.structuredContent, { ok: false, code: 'CC_TOO_OLD', params: { have: '2.1.269', need: '2.1.270' } });
    await until(() => h.daemons[0]!.ctx.seats.byKey(seatKeyOfSocket(socket))?.ccVersion === '2.1.269');
    m.eof();
    await m.done;
    // 2.1.270 → eight tools.
    const m2 = mcpStdio(envOf(root, { data, socket: 'mcp-new-socket' }), depsOf(clock));
    await m2.rpc('initialize', INIT);
    assert.equal(toolNames(await m2.rpc('tools/list')).length, 8);
    m2.eof();
    await m2.done;
  });
});

test('hello after the handshake, heartbeats every 15 s, reconnect with the same seat_id', async () => {
  await withDaemon(async (h, clock, root, data) => {
    const socket = 'mcp-hb-socket';
    const d = h.daemons[0]!;
    let beats = 0;
    const orig = d.ctx.seats.onHeartbeat.bind(d.ctx.seats);
    (d.ctx.seats as unknown as { onHeartbeat: typeof orig }).onHeartbeat = (s) => { beats++; orig(s); };
    const m = mcpStdio(envOf(root, { data, socket }), depsOf(clock));
    await m.rpc('initialize', INIT);
    const key = seatKeyOfSocket(socket);
    await until(() => d.ctx.seats.byKey(key)?.seatId !== undefined && d.ctx.seats.byKey(key)?.seatId !== null);
    const seat = d.ctx.seats.byKey(key)!;
    assert.match(seat.seatId!, /^[0-9a-f]{32}$/);
    assert.equal(seat.claudePid, 4_242);
    assert.equal(seat.mcpConnected, true);
    for (let i = 0; i < 4; i++) { clock.advance(15_000); await until(() => beats === i + 1); }
    assert.equal(beats, 4, '4 heartbeats in 60 s');
    // The daemon closes its endpoint and rebinds: the server reconnects with backoff and sends hello with the same seat_id.
    const firstId = seat.seatId;
    await d.close('removal');
    await settle(30);
    assert.equal(await d.listen(), 'serving');
    for (let i = 0; i < 6 && d.ctx.seats.byKey(key)?.mcpConnected !== true; i++) { clock.advance(2 ** i * 1_000); await settle(100); }
    await until(() => d.ctx.seats.byKey(key)?.mcpConnected === true);
    assert.equal(d.ctx.seats.byKey(key)!.seatId, firstId);
    m.eof();
    await m.done;
  });
});

test('06 #43 MCP half: with the daemon down the MCP server spawns nothing and the seat shows HOOK_ONLY', async () => {
  // McpDeps has no spawner member, and the MCP tier names no child_process (L-SPAWN, lint-enforced; checked here on the source too).
  const keys = Object.keys(depsOf(realClock)).sort();
  assert.deepEqual(keys, ['acl', 'clock', 'fs', 'inbox', 'ipc', 'random', 'uid', 'watch']);
  for (const f of ['src/claude/client/mcp/server.ts', 'src/claude/client/mcp/doorbell.ts', 'src/claude/client/mcp/tools.ts', 'src/entry/mcp.ts']) {
    const src = readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
    assert.ok(!/child_process|spawnDaemon|client\/spawn/.test(src), f);
  }
});

test('stdin EOF → seat_end, then exit within 1 s', async () => {
  await withDaemon(async (h, clock, root, data) => {
    const socket = 'mcp-eof-socket';
    const m = mcpStdio(envOf(root, { data, socket }), depsOf(clock));
    await m.rpc('initialize', INIT);
    const key = seatKeyOfSocket(socket);
    await until(() => h.daemons[0]!.ctx.seats.byKey(key)?.mcpConnected === true);
    const t0 = performance.now();
    m.eof();
    await m.done;
    assert.ok(performance.now() - t0 <= 1_000, 'resolved within 1 s of EOF');
    await until(() => h.daemons[0]!.ctx.seats.byKey(key)?.ended === true);
  });
});

test('09 #30 MCP half: without CLAUDE_PLUGIN_DATA the server derives the data dir and pairs; a key with mode 0644 (POSIX) or an Everyone ACE (win32) is never used', async () => {
  await withDaemon(async (h, clock, root, data) => {
    // The derived directory is <home>/.claude/plugins/data/<plugin id>: point it at the harness's data dir by laying the key there.
    const env = envOf(root, { data: null, socket: 'mcp-derived' });
    const { resolveDataDir } = await import('../../src/data/pluginDataDir.js');
    const derived = resolveDataDir(env.env, env.home, env.platform, env.pluginRoot);
    assert.ok(derived !== null && derived.startsWith(join(env.home, '.claude', 'plugins', 'data')), String(derived));
    mkdirSync(derived, { recursive: true });
    const { cpSync } = await import('node:fs');
    cpSync(data, derived, { recursive: true });
    if (process.platform === 'win32') {
      // The copy carries no user-only DACL stamp for the new directory; the real ACL check decides — a pairing proves the key was used.
      const sid = await realWinAcl.currentUserSid();
      await realWinAcl.protectDir(derived, sid);
      await realWinAcl.restrictToUser(join(derived, 'ipc.key'), sid);
    }
    const m = mcpStdio(env, depsOf(clock));
    await m.rpc('initialize', INIT);
    await until(() => h.daemons[0]!.ctx.seats.byKey(seatKeyOfSocket('mcp-derived'))?.mcpConnected === true, 8_000);
    m.eof();
    await m.done;
    // A key the ACL check refuses: no connect; cowork_status answers the cause.
    const broad: WinAcl = { ...realWinAcl, readSddl: async () => 'O:BAG:SYD:P(A;;FA;;;WD)' };
    const env2 = envOf(root, { data, socket: 'mcp-acl' });
    if (process.platform !== 'win32') (await import('node:fs')).chmodSync(join(data, 'ipc.key'), 0o644);
    const m2 = mcpStdio(env2, depsOf(clock, { acl: broad }));
    await m2.rpc('initialize', INIT);
    // The refusal needs the key check to finish (a real whoami on win32): ask until the first attempt has named its cause.
    let st = callResult(await m2.rpc('tools/call', { name: 'cowork_status', arguments: {} }));
    for (let i = 0; i < 80 && (st.structuredContent as { cause?: string }).cause !== 'SEC_REFUSE_IPC_ACL'; i++) {
      await settle(100);
      st = callResult(await m2.rpc('tools/call', { name: 'cowork_status', arguments: {} }));
    }
    assert.deepEqual(st.structuredContent, { daemon: 'down', cause: 'SEC_REFUSE_IPC_ACL' });
    assert.equal(h.daemons[0]!.ctx.seats.byKey(seatKeyOfSocket('mcp-acl')), null, 'never connected');
    m2.eof();
    await m2.done;
  });
});

test('tools/call maps to one tool frame and every result is a non-error result', async () => {
  const refuse = async (): Promise<ToolResult> => ({ ok: false, code: 'UNKNOWN_ID', text: 'r'.repeat(900) });
  const okLong = async (): Promise<ToolResult> => ({ ok: true, text: 'k'.repeat(9_000) });
  const ports: Array<[string, CoordToolsPort]> = [
    ['ok', { request: okLong, respond: okLong, note: okLong, release: okLong, show: okLong, status: okLong }],
    ['refusal', { request: refuse, respond: refuse, note: refuse, release: refuse, show: refuse, status: refuse }],
  ];
  for (const [kind, port] of ports) {
    await withDaemon(async (h, clock, root, data) => {
      const socket = `mcp-calls-${kind}`;
      const m = mcpStdio(envOf(root, { data, socket }), depsOf(clock));
      await m.rpc('initialize', INIT);
      await until(() => h.daemons[0]!.ctx.seats.byKey(seatKeyOfSocket(socket))?.mcpConnected === true);
      const args: Record<string, unknown> = {
        cowork_status: {}, cowork_show: { id: 'R00000000' }, cowork_request: { rid: 'R00000000', mode: 'handoff' }, cowork_respond: { rid: 'R00000000', verb: 'decline' },
        cowork_note: { text: 'n' }, cowork_release: { claim_id: 'all' }, cowork_checkpoint: {}, cowork_resolve: { id: 'R00000000', mode: 'restore' },
      };
      for (const name of TOOL_NAMES) {
        const r = callResult(await m.rpc('tools/call', { name, arguments: args[name] }));
        assert.equal(r.isError, false, `${kind} ${name}`);
        assert.equal(r.content.length, 1);
        assert.ok(r.content[0]!.text.length <= (name === 'cowork_show' ? 8_000 : 400), `${kind} ${name} ${r.content[0]!.text.length}`);
      }
      m.eof();
      await m.done;
    }, { coordTools: port });
  }
});

test('daemon down → cowork_status and cowork_show answer {daemon: \'down\', cause}, other tools {ok: false, code: \'DAEMON_DOWN\'}', async () => {
  const t = bareTree();
  writeFileSync(join(t.gitdir, 'cowork', 'live'), `${canonRoot(t.root, realRootProbe, process.platform)}\n`);
  const clock = new GatedClock({ startMono: 1_000 });
  const m = mcpStdio(envOf(t.root, { data: mkdtempSync(join(tmpdir(), 'mcp-nodata-')) }), depsOf(clock));
  await m.rpc('initialize', INIT);
  // Arguments inside each tool's schema (a call outside it is -32602 and never reaches the down answer).
  const argsOf: Record<string, Record<string, unknown>> = {
    cowork_show: { id: 'x' }, cowork_request: { rid: 'R1', mode: 'handoff' }, cowork_respond: { rid: 'R1', verb: 'accept' }, cowork_note: { text: 'n' },
    cowork_release: { claim_id: 'all' }, cowork_resolve: { id: 'R1', mode: 'restore' },
  };
  for (const name of TOOL_NAMES) {
    const r = callResult(await m.rpc('tools/call', { name, arguments: argsOf[name] ?? {} }));
    assert.equal(r.isError, false);
    assert.deepEqual(r.structuredContent, name === 'cowork_status' || name === 'cowork_show' ? { daemon: 'down', cause: 'DAEMON_DOWN' } : { ok: false, code: 'DAEMON_DOWN' }, name);
  }
  m.eof();
  await m.done;
});

test('a ring frame is posted through Doorbell and answered with ring_result', async () => {
  const inbox = await inboxSocket('open');
  try {
    await withDaemon(async (h, clock, root, data) => {
      const d = h.daemons[0]!;
      const results: Array<[string, string]> = [];
      (d.ctx.ring as unknown as { onResult: (n: string, r: string) => void }).onResult = (n, r) => { results.push([n, r]); };
      const m = mcpStdio(envOf(root, { data, socket: inbox.path }), depsOf(realClock));
      await m.rpc('initialize', INIT);
      const key = seatKeyOfSocket(inbox.path);
      await until(() => d.ctx.seats.byKey(key)?.mcpConnected === true);
      await settle(200);
      assert.deepEqual(inbox.lines(), [], 'with no ring frame nothing is ever posted');
      const seatId = d.ctx.seats.byKey(key)!.seatId!;
      assert.equal(d.server!.sendToSeat(seatId, { t: 'ring', event_ids: ['e1'], text: 'x', nonce: 'cws-0123456789abcdef' }), true);
      await until(() => results.length === 1);
      assert.deepEqual(results, [['cws-0123456789abcdef', 'sent']]);
      assert.equal(inbox.lines().length, 2);
      assert.equal(JSON.parse(inbox.lines()[1]!).message.content, 'x');
      m.eof();
      await m.done;
    });
  } finally {
    await inbox.close();
  }
});

test('a tools/call outside the tool\'s input schema is JSON-RPC -32602 and never a frame (fix round 1, item 6)', async () => {
  const t = bareTree();
  writeFileSync(join(t.gitdir, 'cowork', 'live'), `${canonRoot(t.root, realRootProbe, process.platform)}\n`);
  const m = mcpStdio(envOf(t.root), depsOf(new GatedClock({ startMono: 1_000 })));
  await m.rpc('initialize', INIT);
  for (const [name, args] of [['cowork_note', { text: 'x'.repeat(281) }], ['cowork_note', {}], ['cowork_request', { rid: 'R1', mode: 'later' }],
    ['cowork_request', { rid: 'R1', mode: 'handoff', est_minutes: 0 }], ['cowork_resolve', { id: 'R1', mode: 'park' }]] as const) {
    const r = await m.rpc('tools/call', { name, arguments: args });
    assert.equal((r['error'] as { code?: number } | undefined)?.code, -32602, `${name} ${JSON.stringify(args)}`);
  }
  // Inside the schema: the server's own down answer, a non-error result.
  assert.deepEqual(callResult(await m.rpc('tools/call', { name: 'cowork_note', arguments: { text: 'x'.repeat(280) } })).structuredContent, { ok: false, code: 'DAEMON_DOWN' });
  m.eof();
  await m.done;
});

/** A user-only ACL port that answers at once: the full key check without the real whoami/Get-Acl runners, whose time under load can pass the
 *  pairing bound, after which the retry would sleep on a GatedClock these cells do not advance. */
const SID = 'S-1-5-21-1-2-3-1001';
const fastAcl: WinAcl = { ...realWinAcl, currentUserSid: async () => SID, readSddl: async () => `O:${SID}G:${SID}D:P(A;;FA;;;${SID})`,
  restrictToUser: async () => undefined, protectDir: async () => undefined };

test('one pairing attempt reads the key once, with the full check (fix round 1, item 11)', async () => {
  await withDaemon(async (h, clock, root, data) => {
    const keyReads: string[] = [];
    const counting = { ...realFs, lstat: async (p: string) => { if (p.endsWith('ipc.key')) keyReads.push(p); return realFs.lstat(p); } } as typeof realFs;
    const m = mcpStdio(envOf(root, { data, socket: 'mcp-onekey' }), depsOf(clock, { fs: counting, acl: fastAcl }));
    await m.rpc('initialize', INIT);
    await until(() => h.daemons[0]!.ctx.seats.byKey(seatKeyOfSocket('mcp-onekey'))?.mcpConnected === true, 8_000);
    assert.equal(keyReads.length, 1, 'one key read for the one attempt that paired');
    m.eof();
    await m.done;
  });
});

test('the live marker going non-live ends the seat with seat_end before the close (fix round 1, item 11)', async () => {
  await withDaemon(async (h, clock, root, data) => {
    let fire: (() => void) | null = null;
    const m = mcpStdio(envOf(root, { data, socket: 'mcp-nonlive' }), depsOf(clock, { acl: fastAcl, watch: (_p, cb) => { fire = cb; return () => undefined; } }));
    await m.rpc('initialize', INIT);
    const key = seatKeyOfSocket('mcp-nonlive');
    await until(() => h.daemons[0]!.ctx.seats.byKey(key)?.mcpConnected === true, 8_000);
    const marker = join(h.daemons[0]!.ctx.repo.coworkDir, 'live');
    const content = readFileSync(marker);
    try {
      writeFileSync(marker, 'not-this-repo\n');   // another root: liveState reads non-live
      fire!();
      assert.deepEqual(m.notifications(), ['notifications/tools/list_changed']);
      await until(() => h.daemons[0]!.ctx.seats.byKey(key)?.ended === true);
    } finally {
      writeFileSync(marker, content);
    }
    m.eof();
    await m.done;
  });
});
