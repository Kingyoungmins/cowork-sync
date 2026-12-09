// test/sim/fakeSeats.ts — Plan 5 Task 17 (A17-5; R5-16, R5-17, BL2-16, Q-13, OQ-19 (r3); X-119: Plan 4 keeps test/sim/seats.ts): the
// in-process fake seats of the seeded `seats` SIM profile, its op kinds (seatsOp), its generator (seatsGenerator) and its one composer
// (seatsSetup).
//
// A fake seat (FakeSeatSim) is one Claude Code process on one peer: its hooks run through Task 4's runCore in process (the host's hook
// JSON parsed exactly as the loader parses it, an in-memory CoreIo, the real Ipc and the real handshake to the peer's ClaudeDaemon), and
// its MCP side is one session connection (hello, ring_result, tool frames) over the same endpoint. Identities — seat_id, the messaging
// socket value (whose sha-256 is the seat_key), the pid and the session id — and every handshake nonce the seat draws come from
// seededRandom(`${seed}/${peer}/seat`) (SeatRoster), the daemon's from seededRandom(`${seed}/${peer}/daemon`) (ClaudePeer).
//
// Timing is never a SIM decision input (R5-16): the hook's clock reads the daemon's synced virtual time frozen at the op's start (its
// 1.5 s / 7 s deadline never expires), its sleeps are short real polls, and every call races a real-time backstop that fails the op
// loudly instead of hanging (a hook or tool the daemon never answers is a bug the run must show).
//
// Ops (A17-5's catalogue; params are drawn by seatsGenerator before the op runs, nothing is drawn in run()):
//   seat_edit            Edit/Write/MultiEdit of the seat's own file seat/<peer>-s<seat>.txt: PreToolUse, the write when allowed, PostToolUse
//   seat_read_full       PostToolUse(Read) of the seat's file (or shared.txt when it has none), whole file
//   seat_read_ranged     the same with offset/limit
//   seat_bash            PreToolUse(Bash) of an append to seat/<peer>-s<seat>-sh.txt (a TXN), the append, PostToolUse(Bash)
//   seat_bash_background the same with run_in_background: PostToolUse returns first, the background writer appends after it
//   seat_formatter       PreToolUse(Bash) of a repo-wide formatter, then every seat file of the peer rewritten (one marker row each)
//   seat_deny_prone_edit an Edit of a row of another peer's band of shared.txt (the edit the gate may deny)
//   seat_stop            Stop; the turn ends (a blocked Stop is answered by a second one with stop_hook_active); with params {all:
//                        true} — seatsGenerator's step S−1 — every started seat's open turn ends
//   seat_prompt          UserPromptSubmit of a typed prompt (a new turn, a new prompt_id)
//   seat_doorbell        the nonce UserPromptSubmit of the last ring the seat's MCP side answered 'sent' (skipped when none rang)
//   seat_slash_verb      typed /cowork status: UserPromptExpansion, then UserPromptSubmit (see the Ruling on the `!` line below)
//   seat_context_reset   SessionStart with source clear | compact | resume | fork
//   seat_mcp_kill        the MCP connection drops without seat_end; the next op reconnects it (/mcp reconnect)
//   seat_claude_kill     the Claude process dies (pidAlive false, MCP gone); the next op on the seat starts a new one (new identity)
//   seat_permission_hold Notification permission_prompt (AWAITING_PERMISSION)
//   seat_drop_post       an Edit whose PostToolUse never arrives (the host dropped it)
// Ruling (Task 17): the typed verb's `!` line (`node dist/cli.js status`) is not run in SIM — the in-process CLI client would need its own
// process env — and `status` is read-only; the real `!` line runs in the FakeHost `verbs` scenario. NotebookEdit is not drawn in SIM
// (no notebook fixture); the FakeHost fault matrix covers it.
import os from 'node:os';
import { createHash } from 'node:crypto';
import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Json } from '../../src/board/canonicalJson.js';
import type { MutantId } from '../../src/engine/deps.js';
import { encodeFrame, LineReader } from '../../src/claude/wire/ndjson.js';
import { validateFrame } from '../../src/claude/wire/schema.js';
import { HOOK_PROTO, type HookEvent, type SessionServerFrame } from '../../src/claude/wire/frames.js';
import { evidenceFor, parseHookInput, seatKeyOf } from '../../src/claude/wire/hookInput.js';
import { runCore, type CoreEnv, type CoreOutcome } from '../../src/claude/client/hookCore.js';
import type { McpToolResult, ToolName } from '../../src/claude/daemon/mcpTools.js';
import { clientHandshake, type FrameCodec, type SecureConn } from '../../src/sec/handshake.js';
import { realWinAcl } from '../../src/sec/winAcl.js';
import type { Clock } from '../../src/ports/clock.js';
import { realRootProbe } from '../../src/ports/fs.js';
import { realIpc } from '../../src/ports/ipc.js';
import { randomHex, randomInt, seededRandom, type Random } from '../../src/ports/random.js';
import { PLUGIN_VERSION } from '../../src/version.js';
import type { ClaudePeer } from './claudePeer.js';
import { claudePeerOf, realEngine } from './engineAdapter.js';
import { BAND_EDIT_FIRST, BAND_EDIT_LAST, BAND_ROWS, PROFILES, SEATS_OP_KINDS, SHARED_FILE, seedFilesPlan2, type GeneratorProfile, type SeatsOpKind } from './generators.js';
import {
  advanceClocks, DEFAULT_QUIESCENCE, holdTimersSettled, retryTransientHolder,
  type EngineFactory, type OpGenerator, type SeedTuple, type SimContext, type SimOp, type SimOptions,
} from './harness.js';
import { findMarkers, MarkerModel, markerRun } from './markers.js';

type Params = Readonly<Record<string, Json>>;
export interface SeatsOpSpec { kind: SeatsOpKind; peer: number; seat: number; params?: Params; }
/** A seats op: the SimOp plus the spec it runs (the generator's draws are checkable without running them). */
export interface SeatsSimOp extends SimOp { readonly spec: SeatsOpSpec; }
/** seatsSetup's script: seat ops, an engine step of peer i, or a virtual-time advance of every clock. */
export type SeatsScriptStep = SeatsOpSpec | { iterate: number } | { advance: number };

/** One fake Claude process's identity (A17-5; R5-16). */
export interface SeatIdentity { seatId: string; socketValue: string; seatKey: string; pid: number; sessionId: string; }

const sha256hex = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

/** The `life`-th Claude process of seat `seat` on `peer`, drawn from `r` (the peer's seat stream). */
export function drawSeatIdentity(r: Random, peer: string, seat: number, life: number): SeatIdentity {
  const seatId = randomHex(r, 16);
  const socketValue = `sim-msg-${peer}-s${seat}-l${life}-${randomHex(r, 8)}`;
  const peerNum = Number.parseInt(peer.replace(/^\D+/, ''), 10) || 0;
  return { seatId, socketValue, seatKey: sha256hex(socketValue), pid: 60_000 + peerNum * 1_000 + seat * 50 + life, sessionId: `sess-${peer}-s${seat}-l${life}` };
}

/** A peer's seat stream: seededRandom(`${seed}/${peer}/seat`), shared by its seats' identities and their handshake nonces, in op order. */
export class SeatRoster {
  readonly random: Random;
  private readonly lives = new Map<number, number>();

  constructor(seed: string, readonly peer: string) {
    this.random = seededRandom(`${seed}/${peer}/seat`);
  }

  /** The next identity of `seat` (its first Claude process, or the one started after a kill). */
  identity(seat: number): SeatIdentity {
    const life = (this.lives.get(seat) ?? 0) + 1;
    this.lives.set(seat, life);
    return drawSeatIdentity(this.random, this.peer, seat, life);
  }
}

const codec: FrameCodec = { reader: () => new LineReader(), encode: encodeFrame, validate: (d, v) => validateFrame('session', d, v) };
/** A real-time backstop per hook or tool call: never a decision input, only the guard that turns a hang into a failure. */
const BACKSTOP_MS = 60_000;
const realSleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, Math.max(1, ms)).unref(); });

async function backstop<T>(p: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`FakeSeatSim: ${what} not answered within ${BACKSTOP_MS} ms of real time`)), BACKSTOP_MS); });
  try {
    return await Promise.race([p, t]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One fake seat in process (R5-16): hook(event, json) is runCore over the host JSON; tool(name, args) a tool frame on the MCP
 * connection; typeSlash is UserPromptExpansion then UserPromptSubmit; reset a SessionStart of that source; killMcp drops the MCP
 * connection (no seat_end); killClaude ends the process (pidAlive false). A17-5's signature plus the run state the ops read.
 */
export class FakeSeatSim {
  id: SeatIdentity;
  promptId: string | null = null;
  started = false;
  private mcp: SecureConn | null = null;
  private prompts = 0;
  private tools = 0;
  private readonly toolWaiters = new Map<string, (r: McpToolResult) => void>();
  /** Ring frames answered 'sent', oldest first (the doorbell op delivers the last). */
  readonly rings: Array<{ nonce: string; text: string }> = [];

  constructor(private readonly cp: ClaudePeer, private readonly roster: SeatRoster, readonly seat: number) {
    this.id = roster.identity(seat);
  }

  /** The hook clock: the daemon's synced time frozen at the call's start (the deadline never expires); sleeps poll in real time. */
  private hookClock(): Clock {
    const mono = this.cp.clock.monoMs();
    const wall = this.cp.clock.wallMs();
    return { monoMs: () => mono, wallMs: () => wall, sleep: (ms: number) => realSleep(Math.min(ms, 3_000)) };
  }

  async hook(event: HookEvent, json: Record<string, unknown>): Promise<CoreOutcome & { stdout: string; stderr: string }> {
    const daemon = this.cp.daemon;
    if (daemon === null) throw new Error(`FakeSeatSim: ${this.cp.peer.name} has no daemon`);
    const raw: Record<string, unknown> = {
      transcript_path: null, permission_mode: 'default', ...json,
      hook_event_name: event, session_id: this.id.sessionId, cwd: daemon.ctx.repo.root, prompt_id: this.promptId,
    };
    const parsed = parseHookInput(event, raw);
    const clock = this.hookClock();
    const startNs = BigInt(Math.floor(clock.monoMs())) * 1_000_000n;
    const env: CoreEnv = {
      env: { CLAUDE_CODE_MESSAGING_SOCKET: this.id.socketValue }, ppid: this.id.pid, pluginRoot: '', startNs,
      platform: process.platform, home: os.homedir(), osLocale: 'en',
    };
    const evidence = evidenceFor(parsed, seatKeyOf(env.env, this.id.pid), startNs);
    const out: string[] = [];
    const err: string[] = [];
    const outcome = await backstop(runCore(event, parsed, daemon.ctx.repo, evidence, env, {
      stdout: (s) => { if (s !== '') out.push(s); },
      stderr: (s) => { if (s !== '') err.push(s); },
      flush: async () => undefined,
    }, {
      fs: daemon.ctx.ports.fs, ipc: realIpc, clock, random: this.roster.random,
      spawner: { spawn: () => undefined }, acl: realWinAcl, uid: process.getuid?.() ?? null, probe: realRootProbe,
    }), `${event} of ${this.cp.peer.name}/s${this.seat}`);
    return { ...outcome, stdout: out.join(''), stderr: err.join('') };
  }

  /** The MCP side's connection and hello (connects when none is open); waits until the daemon registered the seat. */
  async hello(): Promise<void> {
    const daemon = this.cp.daemon;
    const repo = this.cp.repo;
    if (daemon === null || repo === null) throw new Error(`FakeSeatSim: ${this.cp.peer.name} has no daemon`);
    if (this.mcp === null) {
      const c = await backstop(realIpc.connect(repo.endpoint!, 2_000), 'MCP connect');
      const conn = await backstop(clientHandshake(c, repo.key!, repo.endpoint!, this.roster.random, 3_000, codec, { clock: this.hookClock() }), 'MCP handshake');
      this.mcp = conn;
      conn.onFrame((f) => this.onFrame(conn, f as SessionServerFrame));
    }
    this.mcp.send({ t: 'hello', seat_id: this.id.seatId, seat_key: this.id.seatKey, claude_pid: this.id.pid, cc_version: null, plugin_version: PLUGIN_VERSION, hook_proto: HOOK_PROTO, messaging_present: true });
    for (let i = 0; i < 2_000 && daemon.ctx.seats.byKey(this.id.seatKey) === null; i++) await realSleep(1);
  }

  private onFrame(conn: SecureConn, f: SessionServerFrame): void {
    if (f.t === 'tool_result') {
      const w = this.toolWaiters.get(f.call_id);
      if (w !== undefined) {
        this.toolWaiters.delete(f.call_id);
        w({ text: f.text, structured: f.structured as Json });
      }
    } else if (f.t === 'ring') {
      const text = (f as { text?: unknown }).text;
      this.rings.push({ nonce: f.nonce, text: typeof text === 'string' ? text : `ref ${f.nonce}` });
      conn.send({ t: 'ring_result', nonce: f.nonce, result: 'sent' });
    }
  }

  async tool(name: ToolName, args: Json): Promise<McpToolResult> {
    if (this.mcp === null) await this.hello();
    const callId = `t${++this.tools}`;
    const r = new Promise<McpToolResult>((resolve) => { this.toolWaiters.set(callId, resolve); });
    this.mcp!.send({ t: 'tool', call_id: callId, name, args: args as never });
    return backstop(r, `tool ${name}`);
  }

  /**
   * The seat's Claude process is up: the MCP hello, then SessionStart(startup), on its first op (and after a kill); a dropped MCP
   * reconnects. The hello goes first: the daemon's SessionStart waits for the pairing hello (SeatRegistry.awaitBound, up to 3 s of the
   * daemon clock), and in SIM that clock does not move during an op, so a SessionStart before the hello would never be answered
   * (the seats-start-0 smoke run's hang). The host starts both at once; SIM picks the order in which the wait has nothing to wait for.
   */
  async ensure(): Promise<void> {
    if (!this.started) {
      this.cp.alive.add(this.id.pid);
      await this.hello();
      await this.hook('SessionStart', { source: 'startup' });
      this.started = true;
      return;
    }
    if (this.mcp === null) await this.hello();
  }

  /** A typed prompt: a new turn with a new prompt_id. */
  async prompt(text: string): Promise<CoreOutcome> {
    this.promptId = `pr-${this.cp.peer.name}-s${this.seat}-l${this.id.pid % 50}-${++this.prompts}`;
    return this.hook('UserPromptSubmit', { prompt: text });
  }

  async typeSlash(verb: string, args: string): Promise<void> {
    const line = `/cowork ${verb}${args === '' ? '' : ` ${args}`}`;
    this.promptId = `pr-${this.cp.peer.name}-s${this.seat}-l${this.id.pid % 50}-${++this.prompts}`;
    await this.hook('UserPromptExpansion', {
      expansion_type: 'slash_command', command_name: 'cowork', command_args: args === '' ? verb : `${verb} ${args}`, command_source: 'plugin', prompt: line,
    });
    await this.hook('UserPromptSubmit', { prompt: line });
  }

  async reset(why: 'clear' | 'compact' | 'resume' | 'fork'): Promise<void> {
    this.promptId = null;
    await this.hook('SessionStart', { source: why });
  }

  killMcp(): void {
    this.mcp?.close();
    this.mcp = null;
  }

  killClaude(): void {
    this.cp.alive.delete(this.id.pid);
    this.killMcp();
    this.started = false;
    this.promptId = null;
    this.id = this.roster.identity(this.seat);
  }
}

// ---- per-run state ---------------------------------------------------------------------------------------------------------------------

interface SeatsRunState { rosters: Map<string, SeatRoster>; seats: Map<string, FakeSeatSim>; }
const runStates = new WeakMap<SimContext, SeatsRunState>();

function runStateOf(ctx: SimContext): SeatsRunState {
  let s = runStates.get(ctx);
  if (s === undefined) {
    s = { rosters: new Map(), seats: new Map() };
    runStates.set(ctx, s);
  }
  return s;
}

/** The fake seat `seat` of peer `i` in this run (created at its first op; a new daemon process keeps it: the Claude process outlives it). */
export function fakeSeatOf(ctx: SimContext, i: number, seat: number): FakeSeatSim | null {
  const sim = ctx.engines[i];
  if (sim === undefined) return null;
  const cp = claudePeerOf(sim);
  if (cp === null || cp.daemon === null) return null;
  const s = runStateOf(ctx);
  const name = sim.peer.name;
  let roster = s.rosters.get(name);
  if (roster === undefined) {
    roster = new SeatRoster(ctx.seed, name);
    s.rosters.set(name, roster);
  }
  const key = `${name}/s${seat}`;
  let f = s.seats.get(key);
  if (f === undefined) {
    f = new FakeSeatSim(cp, roster, seat);
    s.seats.set(key, f);
  }
  return f;
}

// ---- ops --------------------------------------------------------------------------------------------------------------------------------

const seatFile = (peer: string, seat: number, suffix = ''): string => `seat/${peer}-s${seat}${suffix}.txt`;
const absOf = (root: string, path: string): string => join(root, ...path.split('/'));

async function readOrNull(abs: string): Promise<Buffer | null> {
  return retryTransientHolder(() => readFile(abs)).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
}

/** Writes `bytes` and sets the file's (and, for a creation, its directory's) mtime to the peer's virtual wall clock. */
async function writeAt(ctx: SimContext, peer: string, abs: string, bytes: Buffer, created: boolean): Promise<void> {
  await retryTransientHolder(() => mkdir(dirname(abs), { recursive: true }));
  await retryTransientHolder(() => writeFile(abs, bytes));
  const t = (ctx.clocks.get(peer)?.wallMs() ?? 0) / 1_000;
  await retryTransientHolder(() => utimes(abs, t, t));
  if (created) await retryTransientHolder(() => utimes(dirname(abs), t, t));
}

const str = (p: Params, k: string): string | undefined => (typeof p[k] === 'string' ? (p[k] as string) : undefined);
const num = (p: Params, k: string): number | undefined => (typeof p[k] === 'number' ? (p[k] as number) : undefined);

interface OpEnv { ctx: SimContext; markers: MarkerModel; f: FakeSeatSim; root: string; peer: string; eol: string; spec: SeatsOpSpec; params: Params; }

/** One appended marker row to `path` (created with a header row when absent): the before/after bytes and the marker. */
async function appendMarker(o: OpEnv, path: string): Promise<{ before: Buffer | null; after: Buffer; marker: string }> {
  const abs = absOf(o.root, path);
  const before = await readOrNull(abs);
  const marker = o.markers.mint(o.peer);
  const head = before === null ? `${o.peer} seat ${o.spec.seat} file${o.eol}` : before.toString('utf8');
  const after = Buffer.from(`${head}${marker}${o.eol}`, 'utf8');
  return { before, after, marker };
}

async function noteWrite(o: OpEnv, path: string, before: Buffer | null, after: Buffer): Promise<void> {
  const added = findMarkers(after).filter((m) => before === null || !findMarkers(before).includes(m));
  const removed = before === null ? [] : findMarkers(before).filter((m) => !findMarkers(after).includes(m));
  o.markers.noteEdit(o.peer, path, added, removed, true, () => true);
}

async function ensureTurn(f: FakeSeatSim): Promise<void> {
  if (f.promptId === null) await f.prompt('please work on the task');
}

/** The deny text a PreToolUse wrote to stderr, for the op-log line (one line, quoted, at most 300 characters). The SIM seats smoke of
 *  2026-12-09 denied every Write of a new file and the op-log said only "denied", so the cause (a G4 fail-closed) had to be inferred
 *  from the missing `hook` trace rows; the text now rides the line. */
const denyText = (stderr: string): string => JSON.stringify(stderr.replace(/\s+/g, ' ').trim().slice(0, 300));

/** An edit-class tool call on `path` with `next` as the new bytes: PreToolUse, the write when allowed, PostToolUse unless dropped. */
async function editCall(o: OpEnv, tool: string, path: string, before: Buffer | null, after: Buffer, oldRow: string | null, newRow: string, post: boolean): Promise<string> {
  const abs = absOf(o.root, path);
  const toolUseId = `tu-${o.peer}-s${o.spec.seat}-${o.ctx.opLog.length}`;
  const effective = before === null && tool !== 'Write' ? 'Write' : tool;
  const input: Record<string, unknown> = effective === 'Write' ? { file_path: abs, content: after.toString('utf8') }
    : effective === 'MultiEdit' ? { file_path: abs, edits: [{ old_string: oldRow ?? '', new_string: newRow }] }
      : { file_path: abs, old_string: oldRow ?? '', new_string: newRow };
  const pre = await o.f.hook('PreToolUse', { tool_name: effective, tool_use_id: toolUseId, tool_input: input });
  if (pre.exit === 2) return `${effective} ${path} denied ${denyText(pre.stderr)}`;
  await writeAt(o.ctx, o.peer, abs, after, before === null);
  await noteWrite(o, path, before, after);
  if (post) await o.f.hook('PostToolUse', { tool_name: effective, tool_use_id: toolUseId, tool_input: input, tool_response: { filePath: abs } });
  return `${effective} ${path} ${post ? 'written' : 'written post_dropped'}`;
}

async function shellCall(o: OpEnv, command: string, background: boolean, write: () => Promise<void>): Promise<string> {
  const toolUseId = `tu-${o.peer}-s${o.spec.seat}-${o.ctx.opLog.length}`;
  const input = { command, run_in_background: background };
  const pre = await o.f.hook('PreToolUse', { tool_name: 'Bash', tool_use_id: toolUseId, tool_input: input });
  if (pre.exit === 2) return `Bash denied ${denyText(pre.stderr)}`;
  if (!background) await write();
  await o.f.hook('PostToolUse', { tool_name: 'Bash', tool_use_id: toolUseId, tool_input: input, tool_response: { exit_code: 0 } });
  if (background) await write();   // the background writer runs after the tool call returned
  return background ? 'Bash background written' : 'Bash written';
}

/** Stop of the seat's open turn as the host does it: a blocked Stop (the Stop block) continues the turn, whose next Stop carries
 *  stop_hook_active true and ends it. */
async function stopTurn(f: FakeSeatSim): Promise<string> {
  if (f.promptId === null) return 'skipped (no turn)';
  const stop = (active: boolean): Promise<CoreOutcome & { stdout: string }> =>
    f.hook('Stop', { stop_hook_active: active, background_tasks_running: 0, last_assistant_message: 'done' });
  const blocked = (r: CoreOutcome & { stdout: string }): boolean => r.exit === 2 || /"decision"\s*:\s*"block"/.test(r.stdout);
  let r = await stop(false);
  let detail = `Stop exit=${r.exit}`;
  if (blocked(r)) {
    r = await stop(true);
    detail += ` blocked, again exit=${r.exit}`;
  }
  f.promptId = null;
  return detail;
}

/** The S−1 cleanup (seatsGenerator): every started seat's open turn ends, in peer and seat order, each at a sync point of its peer. */
async function stopAll(ctx: SimContext): Promise<string> {
  const s = runStateOf(ctx);
  const out: string[] = [];
  for (const key of [...s.seats.keys()].sort()) {
    const f = s.seats.get(key)!;
    if (!f.started || f.promptId === null) continue;
    const [peerName] = key.split('/');
    const i = ctx.peers.findIndex((p) => p.name === peerName);
    const cp = i < 0 ? null : claudePeerOf(ctx.engines[i]!);
    if (cp === null || cp.daemon === null) {
      out.push(`${key} skipped (no daemon)`);
      continue;
    }
    await cp.sync();
    out.push(`${key} ${await stopTurn(f)}`);
  }
  return out.length === 0 ? 'no open turn' : out.join('; ');
}

async function runSeatOp(o: OpEnv): Promise<string> {
  const { f, spec, params, peer } = o;
  switch (spec.kind) {
    case 'seat_edit':
    case 'seat_drop_post': {
      await ensureTurn(f);
      const path = seatFile(peer, spec.seat);
      const { before, after, marker } = await appendMarker(o, path);
      const lastRow = before === null ? null : before.toString('utf8').split(/\r?\n/).filter((r) => r !== '').pop() ?? null;
      const tool = spec.kind === 'seat_drop_post' ? 'Edit' : (str(params, 'tool') ?? 'Edit');
      return `${await editCall(o, tool, path, before, after, lastRow, lastRow === null ? marker : `${lastRow}${o.eol}${marker}`, spec.kind === 'seat_edit')} ${marker}`;
    }
    case 'seat_deny_prone_edit': {
      await ensureTurn(f);
      const band = num(params, 'band') ?? 0;
      const row = band * BAND_ROWS + (num(params, 'row') ?? BAND_EDIT_FIRST);
      const abs = absOf(o.root, SHARED_FILE);
      const before = await readOrNull(abs);
      if (before === null) return `skipped (no ${SHARED_FILE})`;
      const rows = before.toString('utf8').split(/(?<=\n)/);
      const old = rows[row];
      if (old === undefined) return `skipped (no row ${row})`;
      const marker = o.markers.mint(peer);
      const body = old.replace(/\r?\n$/, '');
      rows[row] = `${body} ${marker}${old.slice(body.length)}`;
      const after = Buffer.from(rows.join(''), 'utf8');
      return `${await editCall(o, 'Edit', SHARED_FILE, before, after, body, `${body} ${marker}`, true)} row=${row} ${marker}`;
    }
    case 'seat_read_full':
    case 'seat_read_ranged': {
      await ensureTurn(f);
      const own = seatFile(peer, spec.seat);
      const path = (await readOrNull(absOf(o.root, own))) === null ? SHARED_FILE : own;
      const abs = absOf(o.root, path);
      const bytes = await readOrNull(abs);
      const lines = bytes === null ? 0 : bytes.toString('utf8').split('\n').length - 1;
      const ranged = spec.kind === 'seat_read_ranged';
      const input: Record<string, unknown> = ranged ? { file_path: abs, offset: num(params, 'offset') ?? 0, limit: num(params, 'limit') ?? 5 } : { file_path: abs };
      const r = await f.hook('PostToolUse', { tool_name: 'Read', tool_use_id: `tu-${peer}-s${spec.seat}-${o.ctx.opLog.length}`, tool_input: input,
        tool_response: bytes === null ? { enoent: true } : { file: { numLines: lines } } });
      return `Read ${path} ${ranged ? 'ranged' : 'full'} exit=${r.exit}`;
    }
    case 'seat_bash':
    case 'seat_bash_background': {
      await ensureTurn(f);
      const path = seatFile(peer, spec.seat, '-sh');
      const { before, after, marker } = await appendMarker(o, path);
      const bg = spec.kind === 'seat_bash_background';
      const detail = await shellCall(o, `printf '%s\\n' ${marker} >> ${path}`, bg, async () => {
        await writeAt(o.ctx, peer, absOf(o.root, path), after, before === null);
        await noteWrite(o, path, before, after);
      });
      return `${detail} ${path} ${marker}`;
    }
    case 'seat_formatter': {
      await ensureTurn(f);
      const paths = [0, 1, 2].flatMap((s) => [seatFile(peer, s), seatFile(peer, s, '-sh')]);
      const written: string[] = [];
      const detail = await shellCall(o, 'npx prettier --write seat', false, async () => {
        for (const path of paths) {
          const abs = absOf(o.root, path);
          if ((await readOrNull(abs)) === null) continue;
          const { before, after } = await appendMarker(o, path);
          await writeAt(o.ctx, peer, abs, after, false);
          await noteWrite(o, path, before, after);
          written.push(path);
        }
      });
      return `${detail} files=${written.length}`;
    }
    case 'seat_stop':
      return stopTurn(f);
    case 'seat_prompt': {
      const r = await f.prompt('next task please');
      return `UserPromptSubmit exit=${r.exit}`;
    }
    case 'seat_doorbell': {
      const ring = f.rings.shift();
      if (ring === undefined) return 'skipped (no ring)';
      f.promptId = `pr-${peer}-s${spec.seat}-ring-${ring.nonce}`;
      const r = await f.hook('UserPromptSubmit', { prompt: ring.text });
      return `UserPromptSubmit nonce exit=${r.exit}`;
    }
    case 'seat_slash_verb':
      await f.typeSlash('status', '');
      return 'typed /cowork status';
    case 'seat_context_reset': {
      const why = (str(params, 'why') ?? 'clear') as 'clear' | 'compact' | 'resume' | 'fork';
      await f.reset(why);
      return `SessionStart ${why}`;
    }
    case 'seat_mcp_kill':
      f.killMcp();
      return 'mcp dropped';
    case 'seat_claude_kill':
      f.killClaude();
      return 'claude killed';
    case 'seat_permission_hold': {
      const r = await f.hook('Notification', { notification_type: 'permission_prompt' });
      return `Notification permission_prompt exit=${r.exit}`;
    }
  }
}

/** One seats op with fixed parameters (seatsGenerator draws the same ops). */
export function seatsOp(spec: SeatsOpSpec, markers: MarkerModel): SeatsSimOp {
  if (!(SEATS_OP_KINDS as readonly string[]).includes(spec.kind)) throw new Error(`seatsOp: unknown kind ${String(spec.kind)}`);
  if (spec.kind === 'seat_stop' && spec.params?.['all'] === true) return { peer: '*', kind: spec.kind, spec, run: (ctx) => stopAll(ctx) };
  return {
    peer: `p${spec.peer}`, kind: spec.kind, spec,
    run: async (ctx: SimContext): Promise<string> => {
      const f = fakeSeatOf(ctx, spec.peer, spec.seat);
      if (f === null) return `s${spec.seat} skipped (no daemon)`;
      const cp = claudePeerOf(ctx.engines[spec.peer]!)!;
      await cp.sync();   // the daemon's due timers run at the op's start (a SIM sync point)
      // seat_claude_kill and seat_mcp_kill act on a running process only; every other op starts the seat's process first.
      if (spec.kind === 'seat_claude_kill' || spec.kind === 'seat_mcp_kill') {
        if (!f.started) return `s${spec.seat} skipped (not started)`;
      } else {
        await f.ensure();
      }
      const peer = ctx.engines[spec.peer]!.peer;
      const o: OpEnv = { ctx, markers, f, root: cp.daemon!.ctx.repo.root, peer: peer.name, eol: peer.opts.autocrlf ? '\r\n' : '\n', spec, params: spec.params ?? {} };
      return `s${spec.seat} ${await runSeatOp(o)}`;
    },
  };
}

// ---- the generator ------------------------------------------------------------------------------------------------------------------------

export interface SeatsGenerator extends OpGenerator {
  /** The seats per peer of this run (drawn at the first next(); seatsPerPeer fixes them). */
  seatCounts(ctx: SimContext): readonly number[];
}

const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit'] as const;
const RESETS = ['clear', 'compact', 'resume', 'fork'] as const;

/**
 * The `seats` generator (A17-5). next(ctx, step) is synchronous and draws only from ctx.random. At the first call it draws every peer's
 * seat count (0–3, peer 0 at least 1; o.seatsPerPeer fixes them). Then the weighted draw: engineWeight = an engine step (null), else a
 * kind, a peer among those with seats, a seat below its count and the kind's parameters (seat_edit's tool, seat_read_ranged's offset and
 * limit, seat_context_reset's source, seat_deny_prone_edit's band of another peer and its row).
 */
export function seatsGenerator(profile: GeneratorProfile, markers: MarkerModel, o?: { seatsPerPeer?: number }): SeatsGenerator {
  const counts = new WeakMap<SimContext, number[]>();
  const countsOf = (ctx: SimContext): number[] => {
    let c = counts.get(ctx);
    if (c === undefined) {
      const r = ctx.random;
      c = ctx.peers.map((_, i) => (o?.seatsPerPeer !== undefined ? o.seatsPerPeer : i === 0 ? 1 + randomInt(r, 3) : randomInt(r, 4)));
      counts.set(ctx, c);
    }
    return c;
  };
  const kinds = SEATS_OP_KINDS.filter((k) => (profile.weights[k] ?? 0) > 0);
  const S = profile.steps ?? PROFILES.seats.steps;
  return {
    seatCounts: (ctx) => [...countsOf(ctx)],
    next(ctx: SimContext, step: number): SimOp | null {
      const c = countsOf(ctx);
      // Forced cleanup (holdsGenerator's pattern): step S−1 ends every open turn, so quiescence starts with every seat's change set at
      // a boundary — an open turn keeps its shell writes uncaptured, and no SIM op would ever end it (the seats-smoke-0 INV-CONVERGE).
      if (step === S - 1) return seatsOp({ kind: 'seat_stop', peer: 0, seat: 0, params: { all: true } }, markers);
      const r = ctx.random;
      const total = kinds.reduce((sum, k) => sum + (profile.weights[k] ?? 0), profile.engineWeight);
      if (total === 0) return null;
      let x = randomInt(r, total);
      if (x < profile.engineWeight) return null;
      x -= profile.engineWeight;
      let kind: SeatsOpKind | null = null;
      for (const k of kinds) {
        const w = profile.weights[k] ?? 0;
        if (x < w) {
          kind = k;
          break;
        }
        x -= w;
      }
      if (kind === null) throw new Error('seatsGenerator: weighted draw out of range');
      const withSeats = c.map((n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0);
      if (withSeats.length === 0) return null;
      const peer = withSeats[randomInt(r, withSeats.length)] as number;
      const seat = randomInt(r, c[peer] as number);
      const n = ctx.peers.length;
      let params: Params | undefined;
      switch (kind) {
        case 'seat_edit': params = { tool: EDIT_TOOLS[randomInt(r, EDIT_TOOLS.length)] as string }; break;
        case 'seat_read_ranged': params = { offset: randomInt(r, 4), limit: 1 + randomInt(r, 8) }; break;
        case 'seat_context_reset': params = { why: RESETS[randomInt(r, RESETS.length)] as string }; break;
        case 'seat_deny_prone_edit': params = {
          band: n > 1 ? (peer + 1 + randomInt(r, n - 1)) % n : peer,
          row: BAND_EDIT_FIRST + randomInt(r, BAND_EDIT_LAST - BAND_EDIT_FIRST + 1),
        }; break;
        default: params = undefined;
      }
      return seatsOp(params === undefined ? { kind, peer, seat } : { kind, peer, seat, params }, markers);
    },
  };
}

/** A generator that plays `steps` (one per harness step, then null = an engine step of a random peer). */
function seatsScript(steps: readonly SeatsScriptStep[], markers: MarkerModel): OpGenerator {
  return {
    next(ctx: SimContext, step: number): SimOp | null {
      const s = steps[step];
      if (s === undefined) return null;
      if ('iterate' in s) {
        const i = s.iterate;
        return { peer: `p${i}`, kind: 'iterate', run: async (c) => { await c.engines[i]!.step(c); return 'step'; } };
      }
      if ('advance' in s) return { peer: '*', kind: 'advance', run: async (c) => { advanceClocks(c, s.advance); return `ms=${s.advance}`; } };
      return seatsOp(s, markers);
    },
  };
}

// ---- composition ---------------------------------------------------------------------------------------------------------------------------

export interface SeatsSetup { tuple: SeedTuple; factory: EngineFactory; options: SimOptions; markers: MarkerModel; }

/**
 * The only composer of the `seats` profile (run-seeds, run-shard and every seats SIM test call it; holdsSetup's pattern): 3 peers (p1
 * core.autocrlf=true), PROFILES.seats.steps (60) steps, seedFilesPlan2, realEngine({claude: {profile: 'seats'}}) — each peer's in-process
 * ClaudeDaemon (A17-1) —, the R-32 quiescence, a crash rate of 0.02 per step (0 for a script), settled = holdTimersSettled and one
 * MarkerModel for the run. Ruling (Task 17): no peer emulates win32 (holds' p2) — the daemon and the hook core read process.platform, so
 * an emulated platform would split the peer's engine from its own daemon. After runSim, closeClaudePeers() closes the daemons.
 * R5-63's rerun print and kept artifacts: Task 18 (carry).
 */
export function seatsSetup(seed: string, o: {
  mutants?: ReadonlySet<MutantId>; peers?: number; seatsPerPeer?: number; steps?: number; crashRate?: number; script?: readonly SeatsScriptStep[];
} = {}): SeatsSetup {
  const markers = new MarkerModel(markerRun(seed));
  const steps = o.steps ?? PROFILES.seats.steps;
  const generator = o.script !== undefined
    ? seatsScript(o.script, markers)
    : seatsGenerator({ ...PROFILES.seats, steps }, markers, o.seatsPerPeer === undefined ? undefined : { seatsPerPeer: o.seatsPerPeer });
  return {
    tuple: { seed, peers: o.peers ?? 3, ops: steps },
    factory: realEngine({ claude: { profile: 'seats' }, ...(o.mutants === undefined ? {} : { mutants: o.mutants }) }),
    markers,
    options: {
      generator,
      quiescence: DEFAULT_QUIESCENCE,
      seedFiles: seedFilesPlan2(seededRandom(`${seed}/files`)),
      peerProfile: (i: number) => ({ autocrlf: i % 2 === 1, withFilter: false }),
      crash: { rate: o.crashRate ?? (o.script !== undefined ? 0 : 0.02) },
      settled: holdTimersSettled,
    },
  };
}
