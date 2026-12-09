// src/claude/client/mcp/server.ts — the stdio MCP server, one per Claude Code process (06 §3.16.2, CCI-47, CCI-48, R2-H1…R2-H4, R2-H16).
// No gating, and it never spawns the daemon (L-SPAWN: no process module, no spawner import in src/claude/client/mcp/**): while no daemon answers
// it retries with backoff and answers the tools itself (A14-3). Client tier only (L-HOOK-THIN): wire, ports, sec, data leaves.
import { join } from 'node:path';
import { C } from '../../wire/constants.js';
import { HOOK_PROTO, type McpHelloFrame, type SessionServerFrame, type ToolName, type WireJson } from '../../wire/frames.js';
import { seatKeyOf } from '../../wire/hookInput.js';
import { Deadline, openSession } from '../ipcClient.js';
import { Doorbell } from './doorbell.js';
import { TOOL_NAMES, toolSchemas } from './tools.js';
import { endpointRoot, findRepo, liveState, type LiveRepo, type RepoLocation } from '../../../data/canonRoot.js';
import { resolveDataDir } from '../../../data/pluginDataDir.js';
import type { Clock } from '../../../ports/clock.js';
import { realRootProbe, type Fs, type RootProbe } from '../../../ports/fs.js';
import type { Ipc } from '../../../ports/ipc.js';
import { createInbox, realInbox, type InboxPoster } from '../../../ports/inbox.js';
import { randomHex, type Random } from '../../../ports/random.js';
import type { SecureConn } from '../../../sec/handshake.js';
import type { WinAcl } from '../../../sec/winAcl.js';
import { PLUGIN_VERSION } from '../../../version.js';

export interface McpEnv { env: Readonly<Record<string, string | undefined>>; ppid: number; cwd: string; pluginRoot: string; home: string; platform: NodeJS.Platform; }
export interface McpDeps { fs: Fs; ipc: Ipc; clock: Clock; random: Random; inbox: InboxPoster;
  watch: (path: string, cb: () => void) => () => void;   // A14-1: bound in src/entry/mcp.ts to realWatch (A9-2); tests pass a scripted function
  acl: WinAcl; uid: number | null;
  /** Contract addition (A14-8): the synchronous repo probe of findRepo/liveState; realRootProbe when omitted (the hooks' own binding). */
  probe?: RootProbe; }

// esbuild's define (A4-11): false in a release build, so the M45 branch is dropped; undefined (true) when run from source.
declare const __COWORK_TEST_BUILD__: boolean | undefined;

/** R5-64 (A4-11's pattern): the poster dist/mcp.js binds — in a test build only, COWORK_TEST_MUTANT=M45 selects the message-frame poster. */
export function inboxFor(env: Readonly<Record<string, string | undefined>>): InboxPoster {
  if ((typeof __COWORK_TEST_BUILD__ === 'undefined' || __COWORK_TEST_BUILD__) && env['COWORK_TEST_MUTANT'] === 'M45') return createInbox({ frame: 'message' });
  return realInbox;
}

/** The re-check period of the live marker (06 §3.16.2 step 3: fs.watch plus a 30 s re-check). */
const LIVE_RECHECK_MS = 30_000;
/** Reconnect backoff (R2-H1 step 4): 1 s doubling to 30 s. */
const BACKOFF_FIRST_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
/** How long a tools/call waits for its tool_result before the server answers DAEMON_DOWN itself (the checkpoint's 5 s wait fits inside). */
const TOOL_WAIT_MS = 30_000;

/** Dotted numeric versions; a missing part counts 0. */
function versionLess(a: string, b: string): boolean {
  const pa = a.split('.').map((x) => Number.parseInt(x, 10));
  const pb = b.split('.').map((x) => Number.parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = Number.isFinite(pa[i]) ? pa[i]! : 0;
    const y = Number.isFinite(pb[i]) ? pb[i]! : 0;
    if (x !== y) return x < y;
  }
  return false;
}

type Rpc = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
type ToolAnswer = { text: string; structured: WireJson };

/**
 * One stdio JSON-RPC 2.0 server (newline-delimited, MCP stdio transport). A14-5: tools/call {name, arguments} → one tool{call_id, name, args}
 * frame; tool_result{text, structured} → {content: [{type: 'text', text}], structuredContent: structured, isError: false}; isError is never true
 * (CCI-48). A14-3: with no daemon answering, cowork_status and cowork_show answer {daemon: 'down', cause} (cause DAEMON_DOWN, or the key
 * refusal SEC_REFUSE_IPC_ACL) and every other tool {ok: false, code: 'DAEMON_DOWN'}. Resolves after stdin EOF, seat_end sent, within 1 s.
 */
export function runMcpServer(io: { stdin: NodeJS.ReadableStream; stdout: NodeJS.WritableStream }, env: McpEnv, d: McpDeps): Promise<void> {
  const probe = d.probe ?? realRootProbe;
  const seatId = randomHex(d.random, 16);
  const seatKey = seatKeyOf(env.env, env.ppid);
  const doorbell = new Doorbell(env.env, d.inbox);
  const dataDir = resolveDataDir(env.env, env.home, env.platform, env.pluginRoot);
  const loc: RepoLocation | null = findRepo(env.cwd, probe, env.platform);
  const dirLoc = loc !== null && loc.kind === 'dir' ? loc : null;
  const repo: LiveRepo | null = dirLoc === null ? null : {
    root: dirLoc.root, gitdir: dirLoc.gitdir, coworkDir: join(dirLoc.gitdir, 'cowork'), dataDir: dataDir ?? '',
    endpointRoot: endpointRoot(dirLoc.gitdir, probe, env.platform),
  };
  const isLive = (): boolean => dirLoc !== null && liveState(dirLoc, probe, env.platform) !== 'nonlive';

  let live = isLive();
  let ccVersion: string | null = null;
  let tooOld = false;
  let conn: SecureConn | null = null;
  let downCause = 'DAEMON_DOWN';
  let stopped = false;
  let callSeq = 0;
  const pending = new Map<string, (a: ToolAnswer | null) => void>();
  let connecting = false;

  const write = (m: unknown): void => { io.stdout.write(`${JSON.stringify(m)}\n`); };
  const reply = (id: unknown, result: unknown): void => write({ jsonrpc: '2.0', id, result });
  const rpcError = (id: unknown, code: number, message: string): void => write({ jsonrpc: '2.0', id, error: { code, message } });
  const mode = (): 'live' | 'nonlive' | 'too_old' => (tooOld ? 'too_old' : live ? 'live' : 'nonlive');

  const hello = (): McpHelloFrame => ({
    t: 'hello', seat_id: seatId, seat_key: seatKey, claude_pid: env.ppid, cc_version: ccVersion, plugin_version: PLUGIN_VERSION,
    hook_proto: HOOK_PROTO, messaging_present: doorbell.messagingPresent,
  });

  const onServerFrame = (sc: SecureConn, f: SessionServerFrame): void => {
    if (f.t === 'ring') {
      void doorbell.post(f.text).then((result) => { if (conn === sc) sc.send({ t: 'ring_result', nonce: f.nonce, result }); });
    } else if (f.t === 'tool_result') {
      const p = pending.get(f.call_id);
      if (p !== undefined) { pending.delete(f.call_id); p({ text: f.text, structured: f.structured }); }
    }
  };

  const failPending = (): void => {
    for (const [id, p] of [...pending]) { pending.delete(id); p(null); }
  };

  /** One pairing attempt bounded by MCP_PAIRING_MS with one key read: the server's first attempt runs the full check and writes the stamp
   *  (stamp 'write', the MCP server's start, A3-6), later ones use it ('use'); a key refusal names its cause SEC_REFUSE_IPC_ACL. */
  let started = false;
  const attempt = async (): Promise<SecureConn | null> => {
    if (repo === null || repo.dataDir === '') { downCause = 'DAEMON_DOWN'; return null; }
    let refused = false;
    const stamp: 'write' | 'use' = started ? 'use' : 'write';
    started = true;
    const sc = await openSession(repo, { fs: d.fs, ipc: d.ipc, random: d.random, platform: env.platform, uid: d.uid, acl: d.acl, env: env.env,
      stamp, onKeyRefused: () => { refused = true; } }, new Deadline(d.clock, d.clock.monoMs(), C.MCP_PAIRING_MS)).catch(() => null);
    downCause = refused ? 'SEC_REFUSE_IPC_ACL' : 'DAEMON_DOWN';
    return sc;
  };

  /** R2-H1 step 4: connect with backoff until paired (or not live / stopped), then hello and the heartbeat loop; a loss reconnects. */
  const connectLoop = async (): Promise<void> => {
    if (connecting) return;
    connecting = true;
    try {
      let wait = BACKOFF_FIRST_MS;
      while (!stopped && live && conn === null) {
        const sc = await attempt();
        if (stopped || !live) { sc?.close(); return; }
        if (sc === null) {
          await d.clock.sleep(wait);
          wait = Math.min(wait * 2, BACKOFF_MAX_MS);
          continue;
        }
        conn = sc;
        sc.onFrame((f) => { onServerFrame(sc, f as SessionServerFrame); });
        sc.onClose(() => {
          if (conn !== sc) return;
          conn = null;
          failPending();
          if (!stopped) void connectLoop();
        });
        sc.send(hello());
        void heartbeat(sc);
      }
    } finally {
      connecting = false;
    }
  };

  const heartbeat = async (sc: SecureConn): Promise<void> => {
    for (;;) {
      await d.clock.sleep(C.MCP_HEARTBEAT_MS);
      if (stopped || conn !== sc) return;
      sc.send({ t: 'heartbeat' });
    }
  };

  /** 06 §3.16.2 step 3: the live marker appeared or vanished → notifications/tools/list_changed and the other tool set. */
  const recheckLive = (): void => {
    if (stopped) return;
    const now = isLive();
    if (now === live) return;
    live = now;
    write({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
    if (live) void connectLoop();
    else {
      // The seat leaves coordination: seat_end first, as at stdin EOF, so the daemon ends the seat instead of seeing a dropped connection.
      const sc = conn;
      conn = null;
      failPending();
      if (sc !== null) { sc.send({ t: 'seat_end' }); sc.close(); }
    }
  };
  const unwatch = repo === null ? (): void => undefined : d.watch(join(repo.coworkDir, 'live'), recheckLive);
  void (async () => {
    while (!stopped) {
      await d.clock.sleep(LIVE_RECHECK_MS);
      recheckLive();
    }
  })();

  /** A14-3: the server's own answers when no daemon answers. */
  const downAnswer = (name: ToolName): ToolAnswer => {
    const structured: WireJson = name === 'cowork_status' || name === 'cowork_show'
      ? { daemon: 'down', cause: downCause } : { ok: false, code: 'DAEMON_DOWN' };
    return { text: JSON.stringify(structured), structured };
  };

  const callTool = async (name: ToolName, args: WireJson): Promise<ToolAnswer> => {
    if (tooOld) {
      const structured: WireJson = { ok: false, code: 'CC_TOO_OLD', params: { have: ccVersion ?? '', need: C.CC_FLOOR } };
      return { text: JSON.stringify(structured), structured };
    }
    if (!live) {
      const structured: WireJson = { ok: false, code: 'NOT_SHARED', live: false };
      return { text: JSON.stringify(structured), structured };
    }
    const sc = conn;
    if (sc === null) return downAnswer(name);
    const callId = `c${++callSeq}`;
    const answer = await new Promise<ToolAnswer | null>((resolve) => {
      pending.set(callId, resolve);
      void d.clock.sleep(TOOL_WAIT_MS).then(() => { if (pending.delete(callId)) resolve(null); });
      sc.send({ t: 'tool', call_id: callId, name, args });
    });
    return answer ?? downAnswer(name);
  };

  /** The listed tool's input schema admits args (the subset tools.ts writes: object, required, properties with type string|integer|object,
   *  enum, const, maxLength, minimum). A call outside it is a JSON-RPC -32602 (as an unknown tool is) and never a frame. */
  const admits = (schema: WireJson, args: unknown): boolean => {
    const sc = schema as { required?: string[]; properties?: Record<string, Record<string, unknown>> };
    if (typeof args !== 'object' || args === null || Array.isArray(args)) return false;
    const a = args as Record<string, unknown>;
    for (const k of sc.required ?? []) if (!Object.hasOwn(a, k)) return false;
    for (const [k, p] of Object.entries(sc.properties ?? {})) {
      if (!Object.hasOwn(a, k)) continue;
      const v = a[k];
      if (p['type'] === 'string' && typeof v !== 'string') return false;
      if (p['type'] === 'integer' && !(typeof v === 'number' && Number.isInteger(v))) return false;
      if (p['type'] === 'object' && (typeof v !== 'object' || v === null || Array.isArray(v))) return false;
      if (Array.isArray(p['enum']) && !(p['enum'] as unknown[]).includes(v)) return false;
      if (Object.hasOwn(p, 'const') && v !== p['const']) return false;
      if (typeof p['maxLength'] === 'number' && typeof v === 'string' && [...v].length > p['maxLength']) return false;
      if (typeof p['minimum'] === 'number' && typeof v === 'number' && v < p['minimum']) return false;
    }
    return true;
  };

  const handle = async (m: Rpc): Promise<void> => {
    const method = typeof m.method === 'string' ? m.method : null;
    const hasId = m.id !== undefined && m.id !== null;
    const params = (typeof m.params === 'object' && m.params !== null ? m.params : {}) as Record<string, unknown>;
    if (method === null) return;
    switch (method) {
      case 'initialize': {
        const info = params['clientInfo'] as Record<string, unknown> | undefined;
        ccVersion = typeof info?.['version'] === 'string' ? info['version'] : null;
        tooOld = ccVersion !== null && versionLess(ccVersion, C.CC_FLOOR);
        reply(m.id, {
          protocolVersion: typeof params['protocolVersion'] === 'string' ? params['protocolVersion'] : '2025-06-18',
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: 'commonhold', version: PLUGIN_VERSION },
        });
        // The daemon learns cc_version through hello (R1-104): a pairing made before initialize re-sends hello with the version.
        if (conn !== null) conn.send(hello());
        return;
      }
      case 'tools/list':
        reply(m.id, { tools: toolSchemas(mode()).map((s) => ({ name: s.name, description: s.description, inputSchema: s.inputSchema })) });
        return;
      case 'tools/call': {
        const name = params['name'];
        const listed = toolSchemas(mode());
        const schema = listed.find((s) => s.name === name);
        if (typeof name !== 'string' || !(TOOL_NAMES as readonly string[]).includes(name) || schema === undefined) {
          rpcError(m.id, -32602, 'unknown tool');
          return;
        }
        const args = (params['arguments'] ?? {}) as WireJson;
        if (!admits(schema.inputSchema, args)) {
          rpcError(m.id, -32602, 'invalid arguments');
          return;
        }
        const a = await callTool(name as ToolName, args);
        reply(m.id, { content: [{ type: 'text', text: a.text }], structuredContent: a.structured, isError: false });
        return;
      }
      case 'ping':
        reply(m.id, {});
        return;
      default:
        if (hasId) rpcError(m.id, -32601, 'method not found');
    }
  };

  if (live) void connectLoop();

  return new Promise<void>((resolve) => {
    let buf = '';
    const inflight = new Set<Promise<void>>();
    io.stdin.setEncoding?.('utf8');
    io.stdin.on('data', (chunk: Buffer | string) => {
      buf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line === '') continue;
        let m: Rpc;
        try { m = JSON.parse(line) as Rpc; } catch { rpcError(null, -32700, 'parse error'); continue; }
        const p = handle(m).catch(() => undefined);
        inflight.add(p);
        void p.finally(() => inflight.delete(p));
      }
    });
    // R2-H1 step 5: stdin EOF → seat_end, then exit within 1 s (MCP_EXIT_AFTER_EOF_MS); pending calls answer DAEMON_DOWN.
    io.stdin.on('end', () => {
      stopped = true;
      unwatch();
      const sc = conn;
      conn = null;
      failPending();
      if (sc !== null) {
        sc.send({ t: 'seat_end' });
        sc.close();
      }
      const t = setTimeout(resolve, Math.min(50, C.MCP_EXIT_AFTER_EOF_MS));
      t.unref?.();
    });
  });
}
