import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = new URL('../../', import.meta.url);

/** tools/test/shard.mjs (plain JS for the launcher; imported by a computed specifier, so tsc reads it as `any` and this type says what it is). */
interface Shard {
  parseShard(spec: string): { i: number; n: number } | null;
  shardFiles<T>(files: readonly T[], i: number, n: number): T[];
}
async function shard(): Promise<Shard> {
  return (await import(new URL('tools/test/shard.mjs', REPO).href)) as Shard;
}

test('shardFiles: for every n the shards 1..n are pairwise disjoint, their union is the whole list and each keeps the list order (round-robin)', async () => {
  const s = await shard();
  for (const len of [0, 1, 5, 8, 9, 692]) {
    const files = Array.from({ length: len }, (_, k) => `test/f${String(k).padStart(4, '0')}.test.ts`);
    for (const n of [1, 2, 3, 6, 8, 13]) {
      const parts = Array.from({ length: n }, (_, k) => s.shardFiles(files, k + 1, n));
      const seen = new Set<string>();
      for (const part of parts) {
        for (const f of part) {
          assert.ok(!seen.has(f), `${f} is in one shard only (len ${len}, n ${n})`);
          seen.add(f);
        }
        assert.deepEqual(part, files.filter((f) => part.includes(f)), `a shard keeps the list order (len ${len}, n ${n})`);
      }
      assert.equal(seen.size, files.length, `the union is the whole list (len ${len}, n ${n})`);
      // Round-robin: file k goes to shard (k mod n) + 1, so sizes differ by at most one and heavy neighbours split up.
      parts.forEach((part, k) => assert.deepEqual(part, files.filter((_, j) => j % n === k)));
    }
  }
});

test('parseShard takes <i>/<n> with integers 1 <= i <= n and refuses anything else', async () => {
  const s = await shard();
  assert.deepEqual(s.parseShard('1/8'), { i: 1, n: 8 });
  assert.deepEqual(s.parseShard('8/8'), { i: 8, n: 8 });
  assert.deepEqual(s.parseShard('1/1'), { i: 1, n: 1 });
  for (const bad of ['', '0/8', '9/8', '1/0', '-1/8', '1.5/8', '1/8.0', 'a/8', '1/', '/8', '1-8', '1/8/2', ' 1/8', '01/8x']) {
    assert.equal(s.parseShard(bad), null, `refused: '${bad}'`);
  }
});

test('run-tests --shard: the launcher takes --shard <i>/<n> or --shard=<i>/<n> anywhere after the directories and refuses a bad one with exit 2 and a usage line', () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [fileURLToPath(new URL('tools/test/run-tests.mjs', REPO)), ...args], { cwd: fileURLToPath(REPO), encoding: 'utf8' });
  for (const args of [['test/unit', '--shard', '9/8'], ['--shard=0/8', 'test/unit'], ['test/unit', '--shard'], ['test/unit', '--shard', 'x']]) {
    const r = run(...args);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /^usage: node tools\/test\/run-tests\.mjs \[--sim-full\] <dir> \[<dir>\.\.\.\] \[--shard <i>\/<n>\]$/m);
  }
  // A shard with no files ends at once with exit 0 and its shard line: test/fakehost holds one test file, so shard 2 of 2 is empty.
  const empty = run('test/fakehost', '--shard', '2/2');
  assert.equal(empty.status, 0, empty.stdout + empty.stderr);
  assert.match(empty.stdout, /^run-tests: shard 2\/2: 0 of 1 files$/m);
});
