// Plan 5 Task 17 (A17-5, A17-6; glossary §13, §25 F5; F-PEER-7): FakeHost's host rules over stand-in bundles (no daemon): exit 2 blocks the
// tool call, exit 0 lets it happen, exit 1 / a host timeout / ENOENT fail open; typed /cowork runs UserPromptExpansion, then the `!` line
// (never through PreToolUse(Bash)), then UserPromptSubmit; an injected doorbell fires UserPromptSubmit after the current tool result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempRoot } from '../helpers/tmp.js';
import { createInbox } from '../../src/ports/inbox.js';
import { FakeHost, standInSleeper } from '../fakehost/fakeHost.js';
import { InboxStub } from '../fakehost/inboxStub.js';

/** A plugin root whose hook.js logs `hook <Event> <prompt_id>` and exits with the input's fh_exit; cli.js logs `cli <argv>`. */
function standInDist(root: string, log: string): string {
  const dist = join(root, 'plugin', 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(root, 'plugin', 'package.json'), '{"type":"module"}\n');
  writeFileSync(join(dist, 'hook.js'), [
    "import { appendFileSync } from 'node:fs';",
    'let s = "";',
    'process.stdin.on("data", (d) => { s += d; });',
    'process.stdin.on("end", () => {',
    '  const j = JSON.parse(s);',
    `  appendFileSync(${JSON.stringify(log)}, \`hook \${process.argv[2]} \${j.prompt_id}\\n\`);`,
    '  if (j.fh_context) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: process.argv[2], additionalContext: j.fh_context } }));',
    '  process.exitCode = Number(j.fh_exit ?? 0);',
    '});',
    '',
  ].join('\n'));
  writeFileSync(join(dist, 'cli.js'), `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(log)}, \`cli \${process.argv.slice(2).join('|')}\\n\`);\n`);
  return dist;
}

test('FakeHost: exit 2 blocks the edit, exit 0 lets it happen, exit 1, a host timeout and ENOENT fail open; additionalContext is recorded', { timeout: 120_000 }, async () => {
  const tmp = await makeTempRoot('fakehost-unit');
  try {
    const log = join(tmp.root, 'calls.log');
    const dist = standInDist(tmp.root, log);
    const repo = join(tmp.root, 'repo');
    mkdirSync(repo, { recursive: true });
    const file = join(repo, 'a.txt');
    const write = (): void => writeFileSync(file, `${readFileSync(file, 'utf8')}x`);
    writeFileSync(file, '');
    const h = new FakeHost({ repo, dataDir: null, env: {}, inbox: null, dist, hostTimeoutMs: 1_000 });
    const blocked = await h.edit('Edit', file, write, { fh_exit: 2 });
    assert.equal(blocked.pre.verdict, 'blocked');
    assert.equal(blocked.happened, false);
    assert.equal(readFileSync(file, 'utf8'), '', 'a blocked edit never reaches the disk');
    const allowed = await h.edit('Write', file, write, { fh_exit: 0, fh_context: 'ctx line' });
    assert.equal(allowed.pre.verdict, 'allowed');
    assert.equal(allowed.pre.additionalContext, 'ctx line');
    const one = await h.edit('MultiEdit', file, write, { fh_exit: 1 });
    assert.equal(one.pre.verdict, 'fail_open');
    assert.equal(readFileSync(file, 'utf8'), 'xx', 'exit 0 and exit 1 both let the edit happen');
    // ENOENT: node missing.
    const missing = new FakeHost({ repo, dataDir: null, env: {}, inbox: null, dist, nodePath: join(tmp.root, 'no-such-node.exe') });
    const e = await missing.edit('Edit', file, write);
    assert.equal(e.pre.enoent, true);
    assert.equal(e.pre.verdict, 'fail_open');
    // A17-6: the sleeping stand-in is killed at the host timer; the host fails open.
    standInSleeper(dist);
    const t0 = Date.now();
    const slow = await h.edit('Edit', file, write);
    assert.equal(slow.pre.timedOut, true);
    assert.equal(slow.pre.verdict, 'fail_open');
    assert.ok(Date.now() - t0 < 10_000, 'killed at the host timer, not after the 30 s sleep');
    assert.equal(readFileSync(file, 'utf8'), 'xxxx');
  } finally {
    await tmp.cleanup();
  }
});

test('FakeHost: typed /cowork runs UserPromptExpansion, the `!` line, then UserPromptSubmit in one turn; a doorbell fires after the current tool result', { timeout: 120_000 }, async () => {
  const tmp = await makeTempRoot('fakehost-unit-verbs');
  const inbox = new InboxStub({ mode: 'accept', deliver: (t) => h.turns.inject(t) });
  const h: FakeHost = new FakeHost({ repo: tmp.root, dataDir: null, env: {}, inbox, dist: standInDist(tmp.root, join(tmp.root, 'calls.log')) });
  await inbox.ready;
  try {
    const log = join(tmp.root, 'calls.log');
    const r = await h.typeSlash('save', '"fix  the bug"');
    assert.equal(r.bang.exit, 0);
    const lines = readFileSync(log, 'utf8').trim().split('\n');
    const pid = /^hook UserPromptExpansion (\S+)$/.exec(lines[0]!)?.[1];
    assert.ok(pid !== undefined && pid !== 'null', lines.join(' / '));
    assert.deepEqual(lines, [`hook UserPromptExpansion ${pid}`, 'cli save|fix  the bug', `hook UserPromptSubmit ${pid}`]);
    assert.ok(!lines.some((l) => l.startsWith('hook PreToolUse')), 'the `!` line never goes through PreToolUse(Bash)');
    // A doorbell posted during a tool call fires its UserPromptSubmit after the call's PostToolUse, in the same turn.
    writeFileSync(log, '');
    const poster = createInbox({ frame: 'user' });
    let posted: Promise<string> | null = null;
    await h.shell('Bash', 'ls', () => { posted = poster.post(inbox.socketPath, inbox.token, 'ring ref cws-0123456789abcdef'); });
    assert.equal(await posted, 'sent');
    for (let k = 0; k < 100 && h.fired.length === 0; k++) await new Promise((res) => { setTimeout(res, 20); });
    assert.equal(h.fired.length, 1);
    assert.equal(h.fired[0]!.prompt_id, pid, 'mid-turn: the same prompt_id');
    // The shell's PostToolUse ran before the doorbell's prompt (the delivery waited for toolEnd).
    const after = readFileSync(log, 'utf8').trim().split('\n');
    assert.deepEqual(after.map((l) => l.split(' ')[1]), ['PreToolUse', 'PostToolUse', 'UserPromptSubmit']);
    assert.ok(existsSync(log));
  } finally {
    await h.close();
    await inbox.close();
    await tmp.cleanup();
  }
});
