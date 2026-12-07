// The claim-fold pairing (04 §3.9 step 2; R4-26, R4-27, X-92; contract additions 3 and 8): overlapPairsOf is pure
// and synchronous, imports types only, asks every pair at its own needs index, never asks a pair whose op side folds
// invalid before the overlap row (a base_blob that is not its own-path entry, an ABSENT tombstone), and resolves every
// tombstone to the blob of `tombstone.anchor:path` (a record's ABSENT tombstone blocks nothing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlapPairsOf, type ClaimNeed, type ClaimSide } from '../../src/claims/overlapPairs.js';

const LIVE = 'a'.repeat(40);
const OLD = 'c'.repeat(40);
const GONE = 'd'.repeat(40);
const B1 = '1'.repeat(40);
const B2 = '2'.repeat(40);
const BT = '3'.repeat(40);
const entries = new Map<string, { blob: string; mode: string }>([
  [`${LIVE}:src/a.ts`, { blob: B2, mode: '100644' }],
  [`${OLD}:src/a.ts`, { blob: BT, mode: '100644' }],
]);

const side = (claimId: string, kind: ClaimSide['kind'], o: Partial<ClaimSide> = {}): ClaimSide =>
  ({ claimId, kind, anchorTree: kind === 'op' ? LIVE : OLD, path: 'src/a.ts', granularity: 'block', anchorBlob: kind === 'op' ? B2 : B1, ranges: [[1, 2]], tombstones: [], ...o });
const need = (pairs: Array<[ClaimSide, ClaimSide]>): ClaimNeed => ({ pairs, treeEntries: [], anchors: [] });

test('every pair is asked at its own needs index; pairs of the same claim ids are never collapsed (F4-17)', () => {
  const rec = side('x', 'record');
  const reanchor = side('x', 'op', { ranges: [[10, 12]] });
  const op = side('y', 'op', { ranges: [[10, 12]] });
  const out = overlapPairsOf(need([[rec, op], [reanchor, op], [rec, op]]), null, entries);
  assert.deepEqual(out.map((p) => p.index), [0, 1, 2], 'three questions, three answers');
  assert.deepEqual(out[1]!.c1.ranges, [[10, 12]], 'the re-anchor\'s own coordinates');
  assert.deepEqual(overlapPairsOf(need([]), null, entries), [], 'an empty pairs list');
});

test('an op side that folds invalid before the overlap row is never asked: its blobs are never read (F4-10, PRO-17)', () => {
  const rec = side('x', 'record');
  const ok = side('y', 'op');
  assert.deepEqual(overlapPairsOf(need([[rec, ok]]), null, entries).map((p) => p.index), [0]);
  const wrongBase = side('y', 'op', { anchorBlob: 'f'.repeat(40) });
  const absentPath = side('y', 'op', { path: 'src/gone.ts', anchorBlob: null, ranges: [], tombstones: [{ anchor: OLD, ranges: [[1, 1]] }] });
  const notAbsentForm = side('y', 'op', { path: 'src/gone.ts', anchorBlob: B2 });
  const absentTomb = side('y', 'op', { tombstones: [{ anchor: GONE, ranges: [[1, 1]] }] });
  const earlierBad = side('k', 'op', { anchorBlob: 'f'.repeat(40) });
  const out = overlapPairsOf(need([[rec, wrongBase], [rec, notAbsentForm], [rec, absentTomb], [earlierBad, ok], [rec, ok]]), null, entries);
  assert.deepEqual(out.map((p) => p.index), [4], 'only the pair whose op sides are valid');
  // The absent-path form on a path absent from the live tree is valid (its tombstone at OLD is not: OLD lacks src/gone.ts).
  assert.deepEqual(overlapPairsOf(need([[rec, absentPath]]), null, entries), [], 'ABSENT tombstone on src/gone.ts');
  const absentOk = side('y', 'op', { path: 'src/gone.ts', anchorBlob: null, ranges: [], tombstones: [{ anchor: OLD, ranges: [[1, 1]] }] });
  const withOld = new Map([...entries, [`${OLD}:src/gone.ts`, { blob: BT, mode: '100644' }]]);
  assert.deepEqual(overlapPairsOf(need([[side('x', 'record', { path: 'src/gone.ts' }), absentOk]]), null, withOld).map((p) => p.c2), [
    { granularity: 'block', anchorBlob: null, ranges: [], tombstones: [{ anchorBlob: BT, ranges: [[1, 1]] }] },
  ]);
});

test('each tombstone is resolved to the blob of tombstone.anchor:path; a record\'s ABSENT tombstone blocks nothing (04 §3.9 step 2, contract addition 3)', () => {
  const rec = side('x', 'record', { tombstones: [{ anchor: OLD, ranges: [[5, 7]] }, { anchor: GONE, ranges: [[8, 9]] }] });
  const out = overlapPairsOf(need([[rec, side('y', 'op')]]), null, entries);
  assert.deepEqual(out.map((p) => p.c1), [{ granularity: 'block', anchorBlob: B1, ranges: [[1, 2]], tombstones: [{ anchorBlob: BT, ranges: [[5, 7]] }] }]);
  assert.deepEqual(out.map((p) => p.c2), [{ granularity: 'block', anchorBlob: B2, ranges: [[1, 2]], tombstones: [] }]);
});

test('overlapPairsOf is pure and imports types only (8a Task 20 bundles it)', () => {
  const src = readFileSync(new URL('../../src/claims/overlapPairs.ts', import.meta.url), 'utf8');
  const imports = src.split('\n').filter((l) => /^\s*import\b/.test(l));
  assert.ok(imports.length > 0);
  for (const l of imports) assert.match(l, /^import type \{[^}]*\} from '\.\.\/(board\/fold|regions\/foldOverlap)\.js';$/, l);
  assert.doesNotMatch(src, /\bPromise\b|\bawait\b|Date\.now|performance\.now|node:fs/);
});

test('round 1 I-1: a side shared by several pairs is resolved once and shared by them (the worker message shares it too)', () => {
  const rec = side('x', 'record', { tombstones: [{ anchor: OLD, ranges: [[5, 7]] }] });
  const ops = [side('y', 'op'), side('z', 'op', { ranges: [[3, 4]] })];
  const out = overlapPairsOf(need([[rec, ops[0]!], [rec, ops[1]!]]), null, entries);
  assert.equal(out.length, 2);
  assert.equal(out[0]!.c1, out[1]!.c1, 'one resolved object for the record');
});

import { blobsOfPairs } from '../../src/claims/foldInputs.js';

test('round 2 N-1: the resolver\'s blob list walks each shared side\'s tombstones once, not once per pair', () => {
  // One record with 200 tombstones shared by 100 pairs: the blob list is built from the distinct sides.
  let walks = 0;
  const ts = Array.from({ length: 200 }, (_, i) => ({ anchorBlob: `${(i % 16).toString(16)}${'9'.repeat(39)}`, ranges: [[1, 1]] as Array<[number, number]> }));
  const tombstones = new Proxy(ts, {
    get(target, prop) {
      if (prop === Symbol.iterator || prop === 'map' || prop === 'forEach') walks += 1;
      return Reflect.get(target, prop, target) as unknown;
    },
  });
  const c1 = { granularity: 'block' as const, anchorBlob: B1, ranges: [[1, 2]] as Array<[number, number]>, tombstones };
  const kept = Array.from({ length: 100 }, (_, i) => ({ c1, c2: { granularity: 'block' as const, anchorBlob: B2, ranges: [[i + 1, i + 1]] as Array<[number, number]>, tombstones: [] }, index: i }));
  const blobs = blobsOfPairs(kept as never);
  assert.deepEqual([...blobs].sort(), [B1, B2, ...new Set(ts.map((t) => t.anchorBlob))].sort());
  assert.ok(walks <= 1, `the shared side's tombstones were walked ${walks} times`);
});
