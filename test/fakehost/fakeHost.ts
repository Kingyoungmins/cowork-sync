// test/fakehost/fakeHost.ts — Plan 5 Task 17 (A17-5, A17-6, R5-63; 11 §3.3 steps 4–5 as SE5-10 amends; glossary §13): the real-process
// FakeHost. It plays Claude Code's host side against the real bundles: every scripted hook is `node <dist>/hook.js <Event>` with the host's
// hook JSON on stdin under the glossary §13 timeouts (10 s; SessionEnd 2 s), the MCP server is the real `node <dist>/mcp.js` over stdio,
// and typed /cowork verbs fire UserPromptExpansion before the `!` line and UserPromptSubmit after it (the `!` line never goes through
// PreToolUse(Bash)). The suite is unseeded (R5-16): it asserts over its own record of calls.
//
// Host rules (measured, glossary §13, §25 F5): exit 2 → the tool call does not happen; exit 0 → it happens; exit 1, any other exit, a
// timeout (FakeHost kills the child at its timer) or a spawn failure (ENOENT: node missing) → the host fails open and the call happens.
// Edits happen on disk only when the call happens. additionalContext and systemMessage are recorded from the loader's stdout.
//
// A17-6: the host-timeout cell replaces the copy's dist/hook.js with a one-line stand-in that sleeps 30 s (standInSleeper) — a host-side
// stall the loader cannot control; there is no loader seam. R5-63: keepArtifacts(scenario, cell) writes test-results/fakehost/<scenario>/
// <cell>/ with every hook's stdin JSON, stdout, stderr, exit code and latency, the daemon log and status.json (cells rerun alone through
// `npm run test:fakehost` with the file and a --test-name-pattern; the `--scenario --cell` front end is carried to Task 18).
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { TOKEN_ENV } from '../../src/claude/client/mcp/doorbell.js';
import { childEnv, hookJson } from '../helpers/loaderRun.js';
import { HostTurns, type FiredPrompt, type InboxStub } from './inboxStub.js';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
/** glossary §13: every hook's host timeout, and SessionEnd's. */
export const HOST_TIMEOUT_MS = 10_000;
export const SESSION_END_TIMEOUT_MS = 2_000;

export type HostVerdict = 'allowed' | 'blocked' | 'fail_open';

export interface HookCall {
  event: string;
  stdin: string;
  exit: number | null;
  stdout: string;
  stderr: string;
  /** Spawn to exit (or to the kill / spawn error). */
  elapsedMs: number;
  timedOut: boolean;
  enoent: boolean;
  /** exit 2 → blocked; exit 0 → allowed; anything else → fail_open (the host goes on). */
  verdict: HostVerdict;
  additionalContext: string | null;
  systemMessage: string | null;
}

export interface FakeHostOptions {
  /** The work tree the session runs in (the hooks' and the MCP server's cwd). */
  repo: string;
  /** CLAUDE_PLUGIN_DATA, or null to withhold it (11 §3.3 step 5: some runs give it to the MCP server, some do not). */
  dataDir: string | null;
  /** Extra environment of every child (HOME/USERPROFILE of the test, COWORK_TEST_* switches). */
  env: Record<string, string>;
  /** The session inbox (CLAUDE_CODE_MESSAGING_SOCKET and the token come from it); null: a host without messaging. */
  inbox: InboxStub | null;
  /** <plugin root>/dist of the bundles under test (a buildDist or copyDist result). */
  dist: string;
  /** The node binary hooks run with (a missing path is the "node missing" fault: ENOENT, host fail-open). */
  nodePath?: string;
  sessionId?: string;
  /** The host timer of every hook but SessionEnd (default HOST_TIMEOUT_MS, glossary §13); only FakeHost's own unit test shortens it. */
  hostTimeoutMs?: number;
}

/** A one-line stand-in for dist/hook.js that sleeps 30 s (A17-6: the host-timeout cell; FakeHost kills it at its 10 s timer). */
export function standInSleeper(dist: string): void {
  writeFileSync(join(dist, 'hook.js'), 'setTimeout(() => {}, 30_000);\n');
}

let promptSeq = 0;

export class FakeHost {
  readonly opts: FakeHostOptions;
  readonly turns: HostTurns;
  readonly sessionId: string;
  /** Every UserPromptSubmit an injected doorbell fired, in order. */
  readonly fired: FiredPrompt[] = [];
  private readonly calls: HookCall[] = [];
  private mcp: ReturnType<typeof spawn> | null = null;
  private mcpBuf = '';
  private mcpId = 0;
  private readonly mcpWaiters = new Map<number, (m: Record<string, unknown>) => void>();

  constructor(opts: FakeHostOptions) {
    this.opts = opts;
    this.sessionId = opts.sessionId ?? `fh-sess-${++promptSeq}`;
    this.turns = new HostTurns(async (p) => {
      this.fired.push(p);
      await this.hookAs('UserPromptSubmit', { prompt: p.prompt }, p.prompt_id);
    }, () => `fh-prompt-${++promptSeq}`);
  }

  /** The children's environment: this process's minus CLAUDE_* / COWORK_*, plus the plugin data, the inbox and the test's own keys. */
  env(): Record<string, string | undefined> {
    const o = this.opts;
    return childEnv({
      CLAUDE_PLUGIN_ROOT: dirname(o.dist),
      ...(o.dataDir === null ? {} : { CLAUDE_PLUGIN_DATA: o.dataDir }),
      ...(o.inbox === null ? {} : { CLAUDE_CODE_MESSAGING_SOCKET: o.inbox.socketPath, [TOKEN_ENV]: o.inbox.token }),
      ...o.env,
    });
  }

  /** One hook as the host runs it: the event's JSON on stdin, the §13 timeout, the exit decides the verdict. */
  async hook(event: string, extra: Record<string, unknown> = {}): Promise<HookCall> {
    return this.hookAs(event, extra, this.turns.promptId());
  }

  private hookAs(event: string, extra: Record<string, unknown>, promptId: string | null, holdStdin?: Promise<void>): Promise<HookCall> {
    const json = hookJson(event, this.opts.repo, { session_id: this.sessionId, prompt_id: promptId, ...extra });
    const stdin = JSON.stringify(json);
    const timeoutMs = event === 'SessionEnd' ? SESSION_END_TIMEOUT_MS : (this.opts.hostTimeoutMs ?? HOST_TIMEOUT_MS);
    return new Promise<HookCall>((resolve) => {
      const t0 = performance.now();
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      let timedOut = false;
      let done = false;
      const finish = (exit: number | null, enoent: boolean): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const stdout = Buffer.concat(out).toString('utf8');
        const parsed = parseOutput(stdout);
        const verdict: HostVerdict = timedOut || enoent ? 'fail_open' : exit === 2 ? 'blocked' : exit === 0 ? 'allowed' : 'fail_open';
        const call: HookCall = { event, stdin, exit, stdout, stderr: Buffer.concat(err).toString('utf8'), elapsedMs: performance.now() - t0, timedOut, enoent, verdict, ...parsed };
        this.calls.push(call);
        resolve(call);
      };
      const child = spawn(this.opts.nodePath ?? process.execPath, [join(this.opts.dist, 'hook.js'), event], {
        cwd: this.opts.repo, env: this.env(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
      });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);
      child.stdout?.on('data', (b: Buffer) => out.push(b));
      child.stderr?.on('data', (b: Buffer) => err.push(b));
      child.stdin?.on('error', () => undefined);
      child.once('error', (e: NodeJS.ErrnoException) => finish(null, e.code === 'ENOENT'));
      child.once('close', (code) => finish(code, false));
      if (holdStdin === undefined) child.stdin?.end(stdin);
      else void holdStdin.then(() => child.stdin?.end(stdin));
    });
  }

  /** An edit-class tool call: PreToolUse, then (when the host lets it happen) the write and PostToolUse. */
  async edit(tool: 'Edit' | 'Write' | 'MultiEdit' | 'NotebookEdit', file: string, write: () => void, preExtra: Record<string, unknown> = {}): Promise<{ pre: HookCall; happened: boolean }> {
    const input = tool === 'NotebookEdit' ? { notebook_path: file, new_source: 'x' }
      : tool === 'Write' ? { file_path: file, content: 'x' }
        : tool === 'MultiEdit' ? { file_path: file, edits: [{ old_string: 'a', new_string: 'b' }] } : { file_path: file, old_string: 'a', new_string: 'b' };
    const id = `toolu_fh_${this.calls.length}`;
    this.turns.toolStart();
    const pre = await this.hook('PreToolUse', { ...preExtra, tool_name: tool, tool_use_id: id, tool_input: input });
    const happened = pre.verdict !== 'blocked';
    if (happened) {
      write();
      await this.hook('PostToolUse', { tool_name: tool, tool_use_id: id, tool_input: input, tool_response: { filePath: file } });
    }
    await this.turns.toolEnd();
    return { pre, happened };
  }

  /** A shell tool call (Bash or PowerShell): PreToolUse, then the command's effect and PostToolUse when it happens. */
  async shell(tool: 'Bash' | 'PowerShell', command: string, effect: () => void): Promise<{ pre: HookCall; happened: boolean }> {
    const id = `toolu_fh_${this.calls.length}`;
    const input = { command, run_in_background: false };
    this.turns.toolStart();
    const pre = await this.hook('PreToolUse', { tool_name: tool, tool_use_id: id, tool_input: input });
    const happened = pre.verdict !== 'blocked';
    if (happened) {
      effect();
      await this.hook('PostToolUse', { tool_name: tool, tool_use_id: id, tool_input: input, tool_response: { exit_code: 0 } });
    }
    await this.turns.toolEnd();
    return { pre, happened };
  }

  /** A typed prompt: a new turn (a new prompt_id), then UserPromptSubmit. */
  async prompt(text: string): Promise<HookCall> {
    this.turns.endTurn();
    this.turns.beginTurn(text);
    return this.hook('UserPromptSubmit', { prompt: text });
  }

  /**
   * Typed `/cowork <verb> <args>`: UserPromptExpansion (prompt_id, command_name, command_args, command_source) before the `!` line,
   * the `!` line `node "<plugin root>/dist/cli.js" <verb> <args>` (never through PreToolUse(Bash)), then UserPromptSubmit after it
   * finished. `holdExpansionMs` (R5-57's delayed-expansion variant): the expansion hook process starts, its stdin is held, the `!` line
   * starts, and the hook's stdin is written `holdExpansionMs` after the `!` line started.
   */
  async typeSlash(verb: string, args: string, o: { holdExpansionMs?: number } = {}): Promise<{ upe: HookCall; bang: { exit: number | null; stdout: string; stderr: string }; ups: HookCall }> {
    const commandArgs = args === '' ? verb : `${verb} ${args}`;
    const line = `/cowork ${commandArgs}`;
    this.turns.endTurn();
    this.turns.beginTurn(line);
    const upeArgs = { prompt: line, expansion_type: 'slash_command', command_name: 'cowork', command_args: commandArgs, command_source: 'plugin' };
    let upe: HookCall;
    let bang: { exit: number | null; stdout: string; stderr: string };
    if (o.holdExpansionMs === undefined) {
      upe = await this.hook('UserPromptExpansion', upeArgs);
      bang = await this.bangLine([verb, ...splitArgs(args)]);
    } else {
      let release: () => void = () => undefined;
      const held = new Promise<void>((r) => { release = r; });
      const upeP = this.hookAs('UserPromptExpansion', upeArgs, this.turns.promptId(), held);
      const bangP = this.bangLine([verb, ...splitArgs(args)]);
      setTimeout(release, o.holdExpansionMs);
      [upe, bang] = await Promise.all([upeP, bangP]);
    }
    const ups = await this.hook('UserPromptSubmit', { prompt: line });
    return { upe, bang, ups };
  }

  /** The `!` line of a slash command: `node <dist>/cli.js <argv>` in the session's cwd and env (no hook runs for it). */
  bangLine(argv: readonly string[]): Promise<{ exit: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [join(this.opts.dist, 'cli.js'), ...argv], { cwd: this.opts.repo, env: this.env(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      child.stdout.on('data', (b: Buffer) => out.push(b));
      child.stderr.on('data', (b: Buffer) => err.push(b));
      child.once('error', () => resolve({ exit: null, stdout: '', stderr: 'spawn error' }));
      child.once('close', (code) => resolve({ exit: code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
    });
  }

  // ---- the MCP server over stdio ----

  /** Spawns `node <dist>/mcp.js` (the session's MCP server) and runs initialize; resolves with the advertised tool names. */
  async startMcp(): Promise<string[]> {
    const child = spawn(process.execPath, [join(this.opts.dist, 'mcp.js')], { cwd: this.opts.repo, env: this.env(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.mcp = child;
    child.stdin?.on('error', () => undefined);
    child.stdout?.on('data', (d: Buffer) => {
      this.mcpBuf += d.toString('utf8');
      for (let i = this.mcpBuf.indexOf('\n'); i >= 0; i = this.mcpBuf.indexOf('\n')) {
        const line = this.mcpBuf.slice(0, i);
        this.mcpBuf = this.mcpBuf.slice(i + 1);
        let m: Record<string, unknown>;
        try { m = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
        const id = m['id'];
        if (typeof id === 'number') {
          const w = this.mcpWaiters.get(id);
          if (w !== undefined) { this.mcpWaiters.delete(id); w(m); }
        }
      }
    });
    await this.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fakehost', version: '0' } });
    this.mcpNotify('notifications/initialized');
    const list = await this.rpc('tools/list', {});
    return ((list['result'] as { tools?: Array<{ name: string }> } | undefined)?.tools ?? []).map((t) => t.name);
  }

  rpc(method: string, params?: unknown, timeoutMs = 15_000): Promise<Record<string, unknown>> {
    const child = this.mcp;
    if (child === null) return Promise.reject(new Error('FakeHost: no MCP server'));
    const id = ++this.mcpId;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.mcpWaiters.delete(id); reject(new Error(`FakeHost: MCP ${method} not answered in ${timeoutMs} ms`)); }, timeoutMs);
      this.mcpWaiters.set(id, (m) => { clearTimeout(t); resolve(m); });
      child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) })}\n`);
    });
  }

  mcpNotify(method: string, params?: unknown): void {
    this.mcp?.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) })}\n`);
  }

  /** The MCP server killed (the fault-matrix cell): no EOF, the process dies. */
  killMcp(): void {
    this.mcp?.kill('SIGKILL');
    this.mcp = null;
  }

  // ---- records ----

  history(): readonly HookCall[] { return this.calls; }
  latencies(event?: string): number[] { return this.calls.filter((c) => event === undefined || c.event === event).map((c) => c.elapsedMs); }

  /** R5-63: the cell's artifacts under test-results/fakehost/<scenario>/<cell>/ (hook stdin JSON, stdout, stderr, exit, latency; log; status). */
  keepArtifacts(scenario: string, cell: string | number, gitdir: string | null): string {
    const dir = join(REPO, 'test-results', 'fakehost', scenario, String(cell));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'calls.json'), `${JSON.stringify(this.calls.map((c) => ({ ...c, stdin: JSON.parse(c.stdin) as unknown })), null, 2)}\n`);
    writeFileSync(join(dir, 'latency.json'), `${JSON.stringify(this.latencies())}\n`);
    if (gitdir !== null) {
      const cowork = join(gitdir, 'cowork');
      if (existsSync(join(cowork, 'status.json'))) copyFileSync(join(cowork, 'status.json'), join(dir, 'status.json'));
      const logDir = join(cowork, 'log');
      if (existsSync(logDir)) for (const f of readdirSync(logDir)) copyFileSync(join(logDir, f), join(dir, `log-${f}`));
    }
    return dir;
  }

  async close(): Promise<void> {
    if (this.mcp !== null) {
      this.mcp.stdin?.end();
      const m = this.mcp;
      this.mcp = null;
      await new Promise<void>((r) => {
        const t = setTimeout(() => { m.kill('SIGKILL'); r(); }, 3_000);
        m.once('close', () => { clearTimeout(t); r(); });
      });
    }
  }
}

function parseOutput(stdout: string): { additionalContext: string | null; systemMessage: string | null } {
  if (stdout.trim() === '') return { additionalContext: null, systemMessage: null };
  try {
    const o = JSON.parse(stdout) as Record<string, unknown>;
    const spec = o['hookSpecificOutput'] as { additionalContext?: unknown } | undefined;
    return {
      additionalContext: typeof spec?.additionalContext === 'string' ? spec.additionalContext : null,
      systemMessage: typeof o['systemMessage'] === 'string' ? o['systemMessage'] : null,
    };
  } catch {
    return { additionalContext: null, systemMessage: null };
  }
}

/** The host's argument split of a slash command's args for the `!` line: whitespace, with "double quotes" kept as one argument. */
function splitArgs(args: string): string[] {
  const out: string[] = [];
  for (const m of args.matchAll(/"([^"]*)"|(\S+)/g)) out.push(m[1] ?? m[2] ?? '');
  return out;
}

/** The text of a file, or null (cells compare bytes before and after a blocked edit). */
export function bytesOf(path: string): Buffer | null {
  return existsSync(path) ? readFileSync(path) : null;
}
