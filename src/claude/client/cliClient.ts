// src/claude/client/cliClient.ts — the CLI's side of the daemon requests (SEC-25 step 3, 09 §3.11 rev 2.5, R5-13, R5-57, R5-58, X-56, A15-4…A15-7;
// Task 15; Task 16 adds sinceQuery/sinceRan). The caller fields of an acting request (mode, tty, ancestry_has_claude, verb, args_sha256), the one
// generic CLI → daemon call cliRequest, the per-kind wrappers and the done/resolve command runner src/entry/cli.ts dispatches to. A15-6: the output
// mode is computed by src/entry/cli.ts with 8a's outputMode and passed in — this module imports nothing from src/viz/**.
import { join } from 'node:path';
import { endpointRoot, findRepo, type LiveRepo } from '../../data/canonRoot.js';
import { resolveDataDir, type Env } from '../../data/pluginDataDir.js';
import { registerCatalog, render, type CatalogEntry, type Params } from '../../i18n/render.js';
import type { Clock } from '../../ports/clock.js';
import type { Fs, RootProbe } from '../../ports/fs.js';
import type { Ipc } from '../../ports/ipc.js';
import type { Random } from '../../ports/random.js';
import type { WinAcl } from '../../sec/winAcl.js';
import { C } from '../wire/constants.js';
import type { ActingVerb, CliCaller, CliMode, FlowResultFrame, FlowSelector, SessionClientFrame, SessionServerFrame, WireJson, WrapResultFrame } from '../wire/frames.js';
import { normArgs, seatKeyOf } from '../wire/hookInput.js';
import { Deadline, openSession, request } from './ipcClient.js';

/** /proc walk on linux; win32/darwin: always false until Plan 7 (R5-13, X5-35). */
export interface ProcWalker { claudeAncestor(pid: number, maxLevels: number): Promise<boolean>; }

/** The Claude Code entry point in a node process's argv (a `node …/@anthropic-ai/claude-code/cli.js` ancestor). */
const CLAUDE_ENTRY_RE = /@anthropic-ai[\\/]claude-code[\\/]/;

async function isClaudeProcess(fs: Fs, pid: number, stat: string | null): Promise<boolean> {
  if (stat !== null && /\((claude)\)/.test(stat)) return true;
  const cmd = await fs.readFile(`/proc/${pid}/cmdline`).then((b) => b.toString('utf8'), () => null);
  if (cmd === null) return false;
  const args = cmd.split('\0').filter((a) => a !== '');
  const base = (args[0] ?? '').split(/[\\/]/).pop() ?? '';
  return base === 'claude' || args.some((a) => CLAUDE_ENTRY_RE.test(a));
}

/** A15-5: reads /proc/<pid>/stat (parent pid) and /proc/<pid>/cmdline through the Fs port, ≤ maxLevels ancestors (level 1 = the parent). */
export function linuxProcWalker(fs: Fs): ProcWalker {
  return {
    async claudeAncestor(pid: number, maxLevels: number): Promise<boolean> {
      let cur = pid;
      for (let level = 1; level <= maxLevels; level++) {
        const stat = await fs.readFile(`/proc/${cur}/stat`).then((b) => b.toString('utf8'), () => null);
        if (stat === null) return false;
        const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');   // state ppid …, after "pid (comm) "
        const ppid = Number(fields[1]);
        if (!Number.isSafeInteger(ppid) || ppid <= 0) return false;
        cur = ppid;
        const parentStat = await fs.readFile(`/proc/${cur}/stat`).then((b) => b.toString('utf8'), () => null);
        if (await isClaudeProcess(fs, cur, parentStat)) return true;
      }
      return false;
    },
  };
}

/** A15-5: claudeAncestor → false; the win32/darwin binding until Plan 7 (X5-35). */
export const noProcWalker: ProcWalker = Object.freeze({ claudeAncestor: async (): Promise<boolean> => false });

/** args_sha256 over the arguments after the verb in normArgs form (A15-4, X-60); tty = isTTYin && mode === 'tty' (A15-6); ancestry = env
 *  CLAUDECODE present or a claude ancestor within C.ANCESTRY_MAX_LEVELS (R5-13). */
export async function cliCaller(mode: CliMode, isTTYin: boolean, env: Readonly<Record<string, string | undefined>>, procs: ProcWalker, argv: readonly string[]): Promise<CliCaller> {
  const { verb, argsSha256 } = normArgs(argv);
  const ancestry = env['CLAUDECODE'] !== undefined || await procs.claudeAncestor(process.pid, C.ANCESTRY_MAX_LEVELS);
  return { mode, tty: isTTYin && mode === 'tty', ancestry_has_claude: ancestry, verb, args_sha256: argsSha256 };
}

const row = (code: string, tail = '', params?: Record<string, 'id' | 'cmd' | 'label' | 'path'>): CatalogEntry =>
  (params === undefined ? { text: `[commonhold] ${code}${tail}` } : { text: `[commonhold] ${code}${tail}`, params });
const hidRow = (code: string): CatalogEntry => row(code, ' hid={hid}', { hid: 'id' });

/** A15-7: plain code-line en rows for exactly the codes runActing can print — the four CLI codes, CS_DONE (the done ruling), Plan 3's
 *  Engine.resolve done codes (resolve.ts header), its refusals (ResolveRefusal, FETCH_OWED) and LOCKED. Ruling: SEC_REFUSE_NOT_HUMAN's
 *  {cmd} is typed 'cmd', not 'text': render sanitizes a 'text' value, which strips the leading "/cowork" command token the row must show;
 *  the value is built by the daemon from a fixed verb and a ULID-checked id (acting.ts retypeCommand). Plan 7 Task 2 moves these rows (X-72). */
export const CLI_EN_ROWS: Readonly<Record<string, CatalogEntry>> = Object.freeze({
  SEC_REFUSE_NOT_HUMAN: row('SEC_REFUSE_NOT_HUMAN', ' cmd={cmd}', { cmd: 'cmd' }),
  RF_UNKNOWN_VERB: row('RF_UNKNOWN_VERB', ' verb={verb}', { verb: 'label' }),
  DAEMON_DOWN: row('DAEMON_DOWN'),
  SEC_REFUSE_IPC_ACL: row('SEC_REFUSE_IPC_ACL'),
  CS_DONE: row('CS_DONE'),
  RESOLVED_PUBLISH: hidRow('RESOLVED_PUBLISH'), RESOLVED_DISCARD: hidRow('RESOLVED_DISCARD'), HOLD_PARKED: hidRow('HOLD_PARKED'),
  HOLD_RESTORED: hidRow('HOLD_RESTORED'), RESTORE_MARKERS: hidRow('RESTORE_MARKERS'), HOLD_SUBSUMED: hidRow('HOLD_SUBSUMED'),
  HOLD_ANSWERED: hidRow('HOLD_ANSWERED'), HOLD_OFFERED: hidRow('HOLD_OFFERED'), HOLD_ALREADY_RESOLVED: hidRow('HOLD_ALREADY_RESOLVED'),
  HOLD_NOT_OWNER: hidRow('HOLD_NOT_OWNER'), HOLD_GUARDS_REMAIN: hidRow('HOLD_GUARDS_REMAIN'), HOLD_NOT_OFFERABLE: hidRow('HOLD_NOT_OFFERABLE'),
  HOLD_NOT_PARKABLE: hidRow('HOLD_NOT_PARKABLE'), HOLD_RESTORE_CONFLICT: hidRow('HOLD_RESTORE_CONFLICT'), HOLD_DISK_CHANGED: hidRow('HOLD_DISK_CHANGED'),
  HOLD_FROZEN: hidRow('HOLD_FROZEN'), FETCH_OWED: hidRow('FETCH_OWED'),
  LOCKED: row('LOCKED', ' hid={hid} paths={paths}', { hid: 'id', paths: 'path' }),
});

export interface CliDeps { fs: Fs; ipc: Ipc; clock: Clock; random: Random; platform: NodeJS.Platform; uid: number | null; acl: WinAcl;
  /** Additive (A15-11): the environment openSession's POSIX socket directory reads; {} when absent. */
  env?: Readonly<Record<string, string | undefined>>; }

/** The kinds the daemon answers with no frame (R5-58, FEAT-F04-18). */
const ONE_WAY: ReadonlySet<string> = new Set(['since_ran', 'slash_shown']);
/** The connect + handshake bound (a down daemon is reported within it), then the reply bound: the 3 s evidence wait plus Engine.resolve's
 *  fresh fetch (45 s watchdog) and its writes. */
const CONNECT_MS = 3_000;
const REPLY_MS = 150_000;

async function requestFrame(kind: string, body: WireJson, repo: LiveRepo, d: CliDeps): Promise<SessionServerFrame | { refused: string } | null> {
  let acl = false;
  const sc = await openSession(repo, { ...d, env: d.env ?? {}, onKeyRefused: () => { acl = true; } }, new Deadline(d.clock, d.clock.monoMs(), CONNECT_MS));
  if (sc === null) return { refused: acl ? 'SEC_REFUSE_IPC_ACL' : 'DAEMON_DOWN' };
  const f = { ...(body as Record<string, unknown>), t: kind } as unknown as SessionClientFrame;
  try {
    if (ONE_WAY.has(kind)) {
      sc.send(f);
      return null;
    }
    const r = await request(sc, f, new Deadline(d.clock, d.clock.monoMs(), REPLY_MS));
    if (r === 'timeout') return { refused: 'DAEMON_DOWN' };
    if (r.t === 'refused') return { refused: r.code };
    return r;
  } finally {
    sc.close();
  }
}

/** X-56: the one generic CLI → daemon call: verified key, endpoint, handshake (openSession), one frame {t: kind, ...body}, the first reply-kind
 *  frame or {refused: code}; a one-way kind resolves null once its frame is written. */
export async function cliRequest(kind: string, body: WireJson, repo: LiveRepo, d: CliDeps): Promise<WireJson | { refused: string }> {
  return (await requestFrame(kind, body, repo, d)) as WireJson | { refused: string };
}

/** Sends `acting`; the daemon waits ≤ 3 s for evidence and runs the verb or refuses SEC_REFUSE_NOT_HUMAN (with the command to retype). X-58: data
 *  passes through unchanged. */
export async function runActing(verb: ActingVerb, params: WireJson, caller: CliCaller, repo: LiveRepo, d: CliDeps): Promise<{ ok: boolean; code: string; params: Params; data?: WireJson }> {
  const r = await requestFrame('acting', { params, mode: caller.mode, tty: caller.tty, ancestry_has_claude: caller.ancestry_has_claude, verb, args_sha256: caller.args_sha256 }, repo, d);
  if (r === null || 'refused' in r) return { ok: false, code: r === null ? 'DAEMON_DOWN' : r.refused, params: {} };
  if (r.t !== 'acting_result') return { ok: false, code: 'DAEMON_DOWN', params: {} };
  return r.data === undefined ? { ok: r.ok, code: r.code, params: r.params } : { ok: r.ok, code: r.code, params: r.params, data: r.data };
}

/** X-01: no caller fields — the daemon does not test who asked for flow or wrap. */
export async function queryFlow(selector: FlowSelector, repo: LiveRepo, d: CliDeps): Promise<FlowResultFrame | { refused: string }> {
  const r = await requestFrame('flow', { selector } as unknown as WireJson, repo, d);
  if (r === null) return { refused: 'DAEMON_DOWN' };
  if ('refused' in r) return r;
  return r.t === 'flow_result' ? r : { refused: 'DAEMON_DOWN' };
}

export async function queryWrap(repo: LiveRepo, d: CliDeps): Promise<WrapResultFrame | { refused: string }> {
  const r = await requestFrame('wrap', {}, repo, d);
  if (r === null) return { refused: 'DAEMON_DOWN' };
  if ('refused' in r) return r;
  return r.t === 'wrap_result' ? r : { refused: 'DAEMON_DOWN' };
}

/** R5-58: one-way slash_shown{seat_key, chars} after a slash-mode output is printed; never refused (a down daemon is ignored). */
export async function reportSlashShown(chars: number, seatKey: string, repo: LiveRepo, d: CliDeps): Promise<void> {
  await requestFrame('slash_shown', { seat_key: seatKey, chars }, repo, d);
}

// ---- the done/resolve command (src/entry/cli.ts's two dispatch lines) ------------------------------------------------------------------------

/** `done` and `resolve <id> --publish|--discard|--park|--restore`; any other shape is not an acting command line (null). */
export function parseActingArgv(argv: readonly string[]): { verb: 'done' | 'resolve'; params: WireJson } | null {
  if (argv.length === 1 && argv[0] === 'done') return { verb: 'done', params: {} };
  if (argv.length === 3 && argv[0] === 'resolve') {
    const m = /^--(publish|discard|park|restore)$/.exec(argv[2]!);
    if (m !== null && argv[1]!.length > 0 && !argv[1]!.startsWith('-')) return { verb: 'resolve', params: { id: argv[1]!, verb: m[1]! } };
  }
  return null;
}

export interface ActingCliEnv {
  argv: readonly string[]; mode: CliMode; isTTYin: boolean; env: Env; cwd: string; home: string; ppid: number; pluginRoot?: string;
  probe: RootProbe; procs: ProcWalker; deps: CliDeps; out(s: string): void; err(s: string): void;
}

/** The done/resolve dispatch: registers CLI_EN_ROWS (A15-7), resolves the repo and the data directory with src/data/pluginDataDir.ts's
 *  resolveDataDir (X-61), sends the acting request, prints render(code, params, 'terminal', 'en') (stdout on ok, stderr otherwise), reports
 *  slash_shown in slash mode (R5-58) and answers the exit code (0 on ok, 1 otherwise). */
export async function runActingCli(e: ActingCliEnv): Promise<number> {
  const cmd = parseActingArgv(e.argv);
  if (cmd === null) throw new Error('runActingCli: not an acting command line');
  registerCatalog('en', CLI_EN_ROWS);
  const deps: CliDeps = { ...e.deps, env: e.deps.env ?? e.env };
  const loc = findRepo(e.cwd, e.probe, deps.platform);
  let repo: LiveRepo | null = null;
  let res: { ok: boolean; code: string; params: Params } = { ok: false, code: 'DAEMON_DOWN', params: {} };
  if (loc !== null && loc.kind === 'dir') {
    const dataDir = resolveDataDir(e.env, e.home, deps.platform, e.pluginRoot);
    repo = { root: loc.root, gitdir: loc.gitdir, coworkDir: join(loc.gitdir, 'cowork'), dataDir: dataDir ?? '', endpointRoot: endpointRoot(loc.gitdir, e.probe, deps.platform) };
    const caller = await cliCaller(e.mode, e.isTTYin, e.env, e.procs, e.argv);
    res = await runActing(cmd.verb, cmd.params, caller, repo, deps);
  }
  const line = `${render(res.code, res.params, 'terminal', 'en')}\n`;
  if (res.ok) e.out(line);
  else e.err(line);
  if (e.mode === 'slash' && repo !== null) await reportSlashShown(line.length, seatKeyOf(e.env, e.ppid), repo, deps);
  return res.ok ? 0 : 1;
}
