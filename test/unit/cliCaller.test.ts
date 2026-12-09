// Plan 5 Task 15: the CLI's caller fields (SEC-25 step 3, 10 §2, R5-13, A15-4, A15-5, A15-6, X-60) — cliCaller, linuxProcWalker over a
// fake /proc tree (a Map-backed Fs), noProcWalker, and the normArgs form of verb and args_sha256.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cliCaller, linuxProcWalker, noProcWalker, type ProcWalker } from '../../src/claude/client/cliClient.js';
import type { Fs } from '../../src/ports/fs.js';
import { outputMode } from '../../src/viz/cli/view.js';

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const fixed = (v: boolean): ProcWalker => ({ claudeAncestor: async () => v });

test('tty, mode and ancestry', async () => {
  assert.deepEqual(await cliCaller('tty', true, {}, noProcWalker, ['done']),
    { mode: 'tty', tty: true, ancestry_has_claude: false, verb: 'done', args_sha256: sha256('') });
  assert.equal((await cliCaller('tty', true, { CLAUDECODE: '1' }, noProcWalker, ['done'])).ancestry_has_claude, true);
  assert.equal((await cliCaller('tty', true, {}, fixed(true), ['done'])).ancestry_has_claude, true);
  const slash = await cliCaller('slash', false, { CLAUDECODE: '1' }, noProcWalker, ['done']);
  assert.deepEqual([slash.mode, slash.tty], ['slash', false]);
  const pipe = await cliCaller('pipe', false, {}, noProcWalker, ['done']);
  assert.deepEqual([pipe.mode, pipe.tty], ['pipe', false]);
  assert.equal((await cliCaller('pipe', true, {}, noProcWalker, ['done'])).tty, false);   // tty = isTTYin && mode === 'tty'
  // src/entry/cli.ts computes the mode with 8a's outputMode(process.stdout.isTTY, env) (A15-6).
  assert.equal(outputMode(false, { CLAUDECODE: '1' }), 'slash');
  assert.equal(outputMode(false, {}), 'pipe');
  const cliTs = readFileSync(new URL('../../src/entry/cli.ts', import.meta.url), 'utf8');
  assert.match(cliTs, /outputMode\(process\.stdout\.isTTY === true, process\.env\)/);
  const src = readFileSync(new URL('../../src/claude/client/cliClient.ts', import.meta.url), 'utf8');
  assert.equal(/from '[^']*\/viz\//.test(src), false, 'cliClient.ts imports nothing from src/viz (8a L-VIZ-IMPORT)');
});

/** A /proc tree: pid → [comm, ppid, cmdline words]. */
function procFs(tree: ReadonlyMap<number, [string, number, string[]]>): Fs {
  const files = new Map<string, string>();
  for (const [pid, [comm, ppid, argv]] of tree) {
    files.set(`/proc/${pid}/stat`, `${pid} (${comm}) S ${ppid} ${pid} ${pid} 0 -1 4194560`);
    files.set(`/proc/${pid}/cmdline`, argv.join('\0') + '\0');
  }
  return {
    readFile: async (p: string) => {
      const v = files.get(p);
      if (v === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return Buffer.from(v, 'utf8');
    },
  } as unknown as Fs;
}

/** A chain from pid 1000 upward: depth k is pid 1000 − k; `at` places a claude process at that depth. */
function chain(at: number, claude: [string, string[]]): Map<number, [string, number, string[]]> {
  const m = new Map<number, [string, number, string[]]>();
  for (let k = 0; k <= 20; k++) {
    const pid = 1000 - k;
    m.set(pid, k === at ? [claude[0], pid - 1, claude[1]] : ['bash', pid - 1, ['/bin/bash']]);
  }
  return m;
}

test('linuxProcWalker finds a claude ancestor within 16 levels', async () => {
  assert.equal(await linuxProcWalker(procFs(chain(3, ['claude', ['claude']]))).claudeAncestor(1000, 16), true);
  assert.equal(await linuxProcWalker(procFs(chain(16, ['claude', ['claude']]))).claudeAncestor(1000, 16), true);
  assert.equal(await linuxProcWalker(procFs(chain(17, ['claude', ['claude']]))).claudeAncestor(1000, 16), false);
  const node: [string, string[]] = ['node', ['node', '/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js', '--resume']];
  assert.equal(await linuxProcWalker(procFs(chain(5, node))).claudeAncestor(1000, 16), true);
  assert.equal(await linuxProcWalker(procFs(chain(5, ['node', ['node', '/srv/app.js']]))).claudeAncestor(1000, 16), false);
  // win32/darwin: the walker is () => false and only the env test runs (X5-35).
  assert.equal(await noProcWalker.claudeAncestor(1000, 16), false);
});

test('verb and args_sha256 come from argv in normArgs form', async () => {
  const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const r = await cliCaller('tty', true, {}, noProcWalker, ['resolve', id, '--publish']);
  assert.deepEqual([r.verb, r.args_sha256], ['resolve', sha256(`"${id}" "--publish"`)]);
  assert.equal((await cliCaller('tty', true, {}, noProcWalker, ['status', '--flow'])).args_sha256, sha256('"--flow"'));
  assert.equal((await cliCaller('tty', true, {}, noProcWalker, ['done'])).args_sha256, sha256(''));
  // `/cowork save "x"`: the CLI's argv ['save', 'x'] hashes to the loader's form of command_args `save "x"`, sha256('"x"') (X-60); the
  // bundled loader's own hash path (src/entry/hook.ts) is compared in test/integration/cli.dispatch.test.ts.
  assert.equal((await cliCaller('slash', false, {}, noProcWalker, ['save', 'x'])).args_sha256, sha256('"x"'));
});
