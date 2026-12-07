// The T0 binding's pure parts (Plan 4 Task 9; R4-38, R4-79; HLD-50): t0CheckNumber is F14 §4's mapping, a
// RegionHost that is not attached throws, and without ctx the port answers {incomplete: true} with no git
// call, worker job or host.raise (the t0Regions integration file exercises the real check).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RegionHost } from '../../src/claims/host.js';
import { regionT0, t0CheckNumber } from '../../src/claims/t0.js';
import type { GitRepo } from '../../src/git/repo.js';
import { parseOid } from '../../src/git/oid.js';

const T0 = { timeout: 60_000 };

test('t0CheckNumber is F14 \u00a74\u2019s mapping', () => {
  assert.equal(t0CheckNumber('error_count'), 1);
  assert.equal(t0CheckNumber('undecodable'), 1);
  assert.equal(t0CheckNumber('label_count'), 4);
  assert.equal(t0CheckNumber('caller'), 2);
  assert.equal(t0CheckNumber('orphan'), 2);
  assert.equal(t0CheckNumber('import'), 3);
  assert.equal(t0CheckNumber('removal_caller'), 3);
});

test('a RegionHost that is not attached makes the binding throw (with ctx; without ctx nothing is read)', T0, async () => {
  const repo = {} as GitRepo;
  const ctx = { a: parseOid('c'.repeat(40)), p: parseOid('d'.repeat(40)), csIds: ['p/1'] };
  await assert.rejects(
    regionT0(new RegionHost()).check(repo, parseOid('a'.repeat(40)), parseOid('b'.repeat(40)), ['p.py'], ctx),
    /not attached/u,
  );
});

test('without ctx regionT0 is incomplete, never a pass, and no git call or job runs', T0, async () => {
  const host = new RegionHost();
  const calls: string[] = [];
  const repo = new Proxy({} as GitRepo, {
    get(_target, prop) {
      if (typeof prop === 'string') calls.push(prop);
      throw new Error(`git.${String(prop)} must not be called without ctx`);
    },
  });
  const v = await regionT0(host).check(repo, parseOid('a'.repeat(40)), parseOid('b'.repeat(40)), ['pricing.py']);
  assert.deepEqual(v, { incomplete: true });
  assert.deepEqual(calls, []);
});
