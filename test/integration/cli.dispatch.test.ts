// Plan 5 Task 15: the bundled dist/cli.js done/resolve dispatch lines (R5-13, R5-56, R5-58, A15-7, X-61, BL2-13) as a child process against a
// seatHarness daemon in this process (its 3 s evidence wait runs on the harness clock, advanced while the child runs). `npm run build` first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI_EN_ROWS, cliCaller, noProcWalker } from '../../src/claude/client/cliClient.js';
import { normArgs } from '../../src/claude/wire/hookInput.js';
import { resolveDataDir } from '../../src/data/pluginDataDir.js';
import { registerCatalog, render } from '../../src/i18n/render.js';
import * as vizDataDir from '../../src/viz/cli/dataDir.js';
import { hookJson, loaderRepo, runLoader } from '../helpers/loaderRun.js';
import { seatHarness, type SeatHarness } from '../helpers/seatHarness.js';
import { makeTempRoot } from '../helpers/tmp.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = join(ROOT, 'dist', 'cli.js');
const HOOK = join(ROOT, 'dist', 'hook.js');
const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

/** Runs dist/cli.js with a non-TTY stdio; the harness clock moves 50 ms per real millisecond-ish step while it runs. */
async function runCli(h: SeatHarness | null, args: string[], o: { cwd: string; env: Record<string, string | undefined> }): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries({ SystemRoot: process.env['SystemRoot'], PATH: process.env['PATH'], ...o.env })) if (v !== undefined) env[k] = v;
  const child = spawn(process.execPath, [CLI, ...args], { cwd: o.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (b: Buffer) => { stdout += b.toString('utf8'); });
  child.stderr.on('data', (b: Buffer) => { stderr += b.toString('utf8'); });
  let code: number | null | undefined;
  child.on('close', (c) => { code = c; });
  while (code === undefined) {
    if (h !== null) await h.advance(50);
    else await new Promise<void>((r) => { setTimeout(r, 20); });
  }
  return { code, stdout, stderr };
}

test('done and resolve dispatch to acting frames and print the result code line', { skip: !existsSync(CLI) && 'npm run build first' }, async () => {
  const h = await seatHarness({ humanLeaseMin: 0 });
  try {
    const d = h.daemons[0]!;
    const env = { CLAUDE_PLUGIN_DATA: d.ctx.repo.dataDir };
    let done = 0;
    (h.engines.peers[0]!.engine as unknown as { done: () => void }).done = () => { done += 1; };
    // Pipe mode, no evidence: refused with the command to retype, exit 1.
    const r1 = await runCli(h, ['done'], { cwd: d.ctx.repo.root, env });
    assert.deepEqual([r1.code, r1.stderr, r1.stdout], [1, '[commonhold] SEC_REFUSE_NOT_HUMAN cmd=/cowork done\n', '']);
    // Slash mode (CLAUDECODE, non-TTY stdout) with a minted record: exit 0, Engine.done once, one slash_shown charged to seat_key(env, ppid).
    const socket = `cli-dispatch-${process.pid}`;
    const seat = h.fakeSeat(0, { socketValue: socket, mode: 'direct' });
    await seat.hello();
    const daemonSeat = d.ctx.seats.byKey(sha256(socket))!;
    const ns = (BigInt(h.engines.peers[0]!.deps.ports.clock.monoMs()) * 1_000_000n).toString();   // the heartbeat (machine) clock, as the loader stamps it
    assert.equal(d.ctx.evidence.mint(daemonSeat, { seat_key: sha256(socket), prompt_id: 'p1', verb: 'done', args_sha256: normArgs('done').argsSha256, mono_ns: ns, used: false }), 'minted');
    const before = d.ctx.meter.usage(daemonSeat.seatId!).slashShown;
    const r2 = await runCli(h, ['done'], { cwd: d.ctx.repo.root, env: { ...env, CLAUDECODE: '1', CLAUDE_CODE_MESSAGING_SOCKET: socket } });
    assert.deepEqual([r2.code, r2.stdout, done], [0, '[commonhold] CS_DONE\n', 1]);
    for (let i = 0; i < 20 && d.ctx.meter.usage(daemonSeat.seatId!).slashShown === before; i++) await h.advance(50);
    assert.equal(d.ctx.meter.usage(daemonSeat.seatId!).slashShown - before, r2.stdout.length);
  } finally {
    await h.cleanup();
  }
});

test('every code runActing can print renders without UI_INTERNAL_ERROR', () => {
  registerCatalog('en', CLI_EN_ROWS);
  const params = { cmd: '/cowork done', verb: 'save', hid: '01ARZ3NDEKTSV4RRFFQ69G5FAV', paths: 'src/a.ts' };
  for (const code of Object.keys(CLI_EN_ROWS)) {
    const out = render(code, params, 'terminal', 'en');
    assert.ok(out.startsWith(`[commonhold] ${code}`) && !out.includes('?'), `${code}: ${out}`);
  }
  assert.deepEqual(Object.keys(CLI_EN_ROWS).sort(), [
    'SEC_REFUSE_NOT_HUMAN', 'RF_UNKNOWN_VERB', 'DAEMON_DOWN', 'SEC_REFUSE_IPC_ACL', 'CS_DONE',
    // Engine.resolve's done codes (src/engine/resolve.ts header)
    'RESOLVED_PUBLISH', 'RESOLVED_DISCARD', 'HOLD_PARKED', 'HOLD_RESTORED', 'RESTORE_MARKERS', 'HOLD_SUBSUMED', 'HOLD_ANSWERED', 'HOLD_OFFERED', 'HOLD_ALREADY_RESOLVED',
    // its refusals (ResolveRefusal, FETCH_OWED) and the lock
    'HOLD_NOT_OWNER', 'HOLD_GUARDS_REMAIN', 'HOLD_NOT_OFFERABLE', 'HOLD_NOT_PARKABLE', 'HOLD_RESTORE_CONFLICT', 'HOLD_DISK_CHANGED', 'HOLD_FROZEN', 'FETCH_OWED', 'LOCKED',
  ].sort());
  assert.equal(render('SEC_REFUSE_NOT_HUMAN', { cmd: '/cowork resolve 01ARZ3NDEKTSV4RRFFQ69G5FAV --publish' }, 'terminal', 'en'),
    '[commonhold] SEC_REFUSE_NOT_HUMAN cmd=/cowork resolve 01ARZ3NDEKTSV4RRFFQ69G5FAV --publish');
});

test('cli.js view and the Plan 5 CLI resolve one data directory', { skip: !existsSync(CLI) && 'npm run build first' }, async () => {
  assert.equal(vizDataDir.resolveDataDir, resolveDataDir);
  const sources = [join(ROOT, 'src', 'entry', 'cli.ts'), join(ROOT, 'src', 'claude', 'client', 'cliClient.ts'),
    ...readdirSync(join(ROOT, 'src', 'viz', 'cli')).filter((f) => f.endsWith('.ts')).map((f) => join(ROOT, 'src', 'viz', 'cli', f))];
  for (const f of sources) assert.equal(/CLAUDE_PLUGIN_DATA|claudeConfigDir\(|pluginDataDir\(/.test(readFileSync(f, 'utf8')), false, f);
  // The bundled CLI reads the key from the resolved directory, or refuses when it is null.
  const h = await seatHarness({ humanLeaseMin: 0 });
  try {
    const d = h.daemons[0]!;
    const tty = await runCli(h, ['done'], { cwd: d.ctx.repo.root, env: { CLAUDE_PLUGIN_DATA: d.ctx.repo.dataDir } });
    assert.match(tty.stderr, /SEC_REFUSE_NOT_HUMAN/);   // the daemon answered: the key came from that directory
    const tmp = (await makeTempRoot('cli-dispatch')).root;
    for (const env of [{ CLAUDE_PLUGIN_DATA: 'relative/data' }, {}, { CLAUDE_PLUGIN_ROOT: join(tmp, 'not-a-cache-shape') }]) {
      const r = await runCli(h, ['done'], { cwd: d.ctx.repo.root, env: { ...env, HOME: tmp, USERPROFILE: tmp } });
      assert.deepEqual([r.code, r.stderr], [1, '[commonhold] DAEMON_DOWN\n'], JSON.stringify(env));
    }
  } finally {
    await h.cleanup();
  }
});

test('--version, the no-argument no-op, view and since dispatch lines are unchanged', { skip: !existsSync(CLI) && 'npm run build first' }, async () => {
  const tmp = (await makeTempRoot('cli-dispatch-plain')).root;
  const v = await runCli(null, ['--version'], { cwd: tmp, env: {} });
  assert.match(v.stdout, /^commonhold cli \S+\n$/);
  const none = await runCli(null, [], { cwd: tmp, env: {} });
  assert.deepEqual([none.code, none.stdout, none.stderr], [0, '', '']);
  const src = readFileSync(join(ROOT, 'src', 'entry', 'cli.ts'), 'utf8');
  assert.match(src, /argv\[0\] === 'view'\) \{\n {2}process\.exitCode = await runView\(argv\.slice\(1\), realCliEnv\(\)\);/);
  assert.match(src, /argv\[0\] === 'since'\) \{\n {2}process\.exitCode = await runSince\(argv\.slice\(1\), realCliEnv\(\)\);/);
  // `done x` and a malformed resolve are not acting command lines: they keep the preview verbs' handling.
  const odd = await runCli(null, ['resolve', 'x'], { cwd: tmp, env: {} });
  assert.equal(odd.stderr.includes('[commonhold] DAEMON_DOWN'), false);
});

test("the bundled loader's evidence line carries the verb and args_sha256 the CLI computes from its argv (hook.ts's own hash path, X-60)", { skip: !existsSync(HOOK) && 'npm run build first' }, async () => {
  // Review fix 5: src/entry/hook.ts may import only node:* (L-LOADER), so it keeps its own copy of the hash; this runs that copy.
  const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const cases: Array<[string, string[]]> = [
    ['save "x"', ['save', 'x']], [`resolve ${id} --publish`, ['resolve', id, '--publish']], ['done', ['done']],
    ['save "two   words"  tail', ['save', 'two   words', 'tail']],
  ];
  const repo = await loaderRepo({ label: 'cli-hash', live: false });
  try {
    const file = join(repo.gitdir, 'cowork', 'tmp', 'evidence.jsonl');
    for (const [i, [args, argv]] of cases.entries()) {
      const json = hookJson('UserPromptExpansion', repo.dir, { prompt: `/cowork ${args}`, command_args: args, prompt_id: `p${i}` });
      await runLoader('UserPromptExpansion', json, { dist: join(ROOT, 'dist'), cwd: repo.dir, env: repo.env });
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      const line = JSON.parse(lines[lines.length - 1]!) as { prompt_id: string; verb: string; args_sha256: string };
      const cli = await cliCaller('slash', false, {}, noProcWalker, argv);
      assert.deepEqual([line.prompt_id, line.verb, line.args_sha256], [`p${i}`, cli.verb, cli.args_sha256], args);
    }
    // The comparison can fail: another argument is another hash.
    const last = JSON.parse(readFileSync(file, 'utf8').trim().split('\n').pop()!) as { args_sha256: string };
    assert.notEqual(last.args_sha256, (await cliCaller('slash', false, {}, noProcWalker, ['save', 'two words tail'])).args_sha256);
  } finally {
    await repo.cleanup();
  }
});