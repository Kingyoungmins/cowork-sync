// Plan 5 Task 17, FakeHost `nonlive` leg (06 #3, TC-CCI-12, INV-CCI-NONLIVE): in a repo without a live marker, FakeHost's real hook
// processes never connect, never print, and stay fast; an acting-verb UserPromptExpansion writes only its evidence line; the real MCP
// server advertises exactly cowork_status. The p95 gate runs on windows-latest only (CI); other legs and local runs record the numbers.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeDaemon, type FakeDaemon } from '../helpers/fakeDaemon.js';
import { buildDist, EVENTS, GATING_TOOLS, hookJson, loaderRepo, preToolJson, type LoaderRepo } from '../helpers/loaderRun.js';
import { FakeHost } from './fakeHost.js';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const ON_WINDOWS_CI = process.platform === 'win32' && process.env['CI'] === 'true';

let repo: LoaderRepo;
let daemon: FakeDaemon;
let dist = '';
before(async () => {
  repo = await loaderRepo({ label: 'fakehost-nonlive' });
  daemon = await fakeDaemon(repo.endpoint as string, repo.key as Buffer);
  dist = buildDist(join(repo.base, 'build'));
});
after(async () => {
  await daemon?.close();
  await repo?.cleanup();
});

/** Every file under dir with its bytes (forward-slash relative paths). */
function snapshot(dir: string, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) for (const [k, v] of snapshot(p, `${prefix}${name}/`)) out.set(k, v);
    else out.set(`${prefix}${name}`, readFileSync(p).toString('base64'));
  }
  return out;
}

const p95 = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] ?? 0;
};

/** Windows Defender's real-time protection state (TC-CCI-12 records it beside the numbers); 'n/a' off Windows. */
function defenderState(): string {
  if (process.platform !== 'win32') return 'n/a';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', '(Get-MpComputerStatus).RealTimeProtectionEnabled'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? `RealTimeProtectionEnabled=${r.stdout.trim()}` : 'unknown';
}

test('non-live: 200 invocations of every event → zero IPC connections, zero output bytes, p95 ≤ 80 ms on windows-latest with the Defender state recorded; an acting-verb UserPromptExpansion writes only its evidence line', { timeout: 40 * 60_000 }, async () => {
  const h = new FakeHost({ repo: repo.dir, dataDir: repo.dataDir, env: repo.env, inbox: null, dist });
  const cowork = join(repo.gitdir, 'cowork');
  const before = snapshot(cowork);
  const perEvent = new Map<string, number[]>();
  for (let i = 0; i < 200; i++) {
    for (const event of EVENTS) {
      const extra = event === 'PreToolUse' ? preToolJson(GATING_TOOLS[i % GATING_TOOLS.length]!, repo.dir)
        : event === 'UserPromptExpansion' ? hookJson(event, repo.dir, { prompt: '/cowork status', command_args: 'status' })   // a read-only verb: no evidence
          : {};
      const c = await h.hook(event, extra);
      assert.equal(c.exit, 0, `${event} #${i}: ${c.stderr}`);
      assert.equal(c.stdout, '', `${event} #${i} printed`);
      assert.equal(c.stderr, '', `${event} #${i} wrote stderr`);
      perEvent.set(event, [...(perEvent.get(event) ?? []), c.elapsedMs]);
    }
  }
  assert.equal(daemon.connections(), 0, 'no hook connected');
  assert.deepEqual(snapshot(cowork), before, 'nothing written under <gitdir>/cowork');
  // An acting verb: its evidence line only (<gitdir>/cowork/tmp/evidence.jsonl), still no connection and no output.
  const done = await h.hook('UserPromptExpansion', { prompt: '/cowork done', command_args: 'done', prompt_id: 'p-done' });
  assert.equal(done.exit, 0);
  assert.equal(done.stdout, '');
  const afterDone = snapshot(cowork);
  const added = [...afterDone.keys()].filter((k) => !before.has(k));
  assert.deepEqual(added, ['tmp/evidence.jsonl']);
  assert.equal(Buffer.from(afterDone.get('tmp/evidence.jsonl')!, 'base64').toString('utf8').trim().split('\n').length, 1);
  assert.equal(daemon.connections(), 0);
  const all = [...perEvent.values()].flat();
  const numbers = { p95_ms: Math.round(p95(all)), per_event_p95_ms: Object.fromEntries([...perEvent].map(([e, xs]) => [e, Math.round(p95(xs))])), defender: defenderState(), calls: all.length };
  const out = join(REPO, 'test-results', 'fakehost', 'nonlive');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'latency.json'), `${JSON.stringify(numbers, null, 2)}\n`);
  if (ON_WINDOWS_CI) assert.ok(numbers.p95_ms <= 80, `non-live p95 ${numbers.p95_ms} ms > 80 ms (${numbers.defender})`);
});

test('the MCP server in a non-live repo advertises exactly cowork_status', { timeout: 120_000 }, async () => {
  const h = new FakeHost({ repo: repo.dir, dataDir: repo.dataDir, env: repo.env, inbox: null, dist });
  try {
    assert.deepEqual(await h.startMcp(), ['cowork_status']);
    assert.equal(daemon.connections(), 0, 'the MCP server does not connect in a non-live repo');
  } finally {
    await h.close();
  }
});
