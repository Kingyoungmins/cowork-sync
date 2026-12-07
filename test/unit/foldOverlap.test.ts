// foldOverlap (04 §3.9's pair steps; R4-26, L-ONE-MAPPER): the pure per-pair overlap predicate the fold_overlap
// worker job runs — whole-file, same-anchor ranges and tombstones, cross-anchor mapping through FoldMapper/1
// in fold mode, and the empty-image / map-failure / no-lines answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foldOverlap, type OverlapClaim } from '../../src/regions/foldOverlap.js';
import type { Oid } from '../../src/git/oid.js';

const oid = (c: string): Oid => c.repeat(40) as Oid;
const A = oid('a');
const B = oid('b');
const T = oid('t');

/** A block claim: ranges on one anchor, optional tombstones on it. */
const claim = (anchor: Oid | null, ranges: Array<[number, number]>, tombstones: Array<{ anchorBlob: Oid; ranges: Array<[number, number]> }> = [], granularity: OverlapClaim['granularity'] = 'block'): OverlapClaim =>
  ({ granularity, anchorBlob: anchor, ranges, tombstones });

/** The lines map of one blob: its 1-based line array. */
const lines = (...blobs: Array<{ oid: Oid; text: string }>): Map<Oid, Buffer[]> =>
  new Map(blobs.map((b) => [b.oid, b.text.split('\n').map((l) => Buffer.from(l))]));

const LINES = lines(
  { oid: A, text: 'one\ntwo\nthree\nfour\nfive' },
  { oid: B, text: 'ONE\nTWO\nTHREE\nFOUR\nFIVE' },
);

test('either side file overlaps; both anchors null or one absent never overlap', () => {
  assert.equal(foldOverlap(claim(null, [], [], 'file'), claim(A, [[1, 2]]), LINES), true);
  assert.equal(foldOverlap(claim(A, [[1, 2]], [], 'symbol'), claim(B, [[3, 4]], [], 'file'), LINES), true);
  assert.equal(foldOverlap(claim(null, []), claim(null, []), LINES), false);
  assert.equal(foldOverlap(claim(A, [[1, 2]]), claim(null, []), LINES), false);
  assert.equal(foldOverlap(claim(null, []), claim(B, [[3, 4]]), LINES), false);
});

test('same anchor: ranges intersect or a tombstone of that anchor blocks C2', () => {
  assert.equal(foldOverlap(claim(A, [[1, 2]]), claim(A, [[3, 4]]), LINES), false, 'disjoint rows');
  assert.equal(foldOverlap(claim(A, [[1, 4]]), claim(A, [[3, 4]]), LINES), true, 'a shared line');
  assert.equal(foldOverlap(claim(A, [[1, 2]], [{ anchorBlob: A, ranges: [[4, 5]] }]), claim(A, [[4, 5]]), LINES), true, 'a tombstone blocks');
  // A tombstone on another anchor blob is never skipped: it is mapped into C2's blob (04 §3.9 step 2) — the
  // cross-anchor rows are the next test; here its anchor blob T has no line array, which is a resolver defect.
  assert.throws(() => foldOverlap(claim(A, [[1, 2]], [{ anchorBlob: T, ranges: [[4, 5]] }]), claim(A, [[4, 5]]), LINES), /no line array/);
});

/** Rows `${p}1` … `${p}n` as one blob's line array. */
const rowsOf = (p: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const X60 = rowsOf('x', 60);
const Y65 = [...rowsOf('new', 5), ...X60];       // Y = X with 5 rows inserted above row 1
const Z57 = X60.slice(3);                         // Z = X without its first 3 rows: Z row k = X row k + 3
const OX = oid('1');
const OY = oid('2');
const OZ = oid('3');
const XYZ = lines({ oid: OX, text: X60.join('\n') }, { oid: OY, text: Y65.join('\n') }, { oid: OZ, text: Z57.join('\n') });

test('step 2: C1 and each of C1\'s tombstones are mapped from their own anchor blob into C2\'s (04 §3.9; R1-135, R1-136)', () => {
  // C1 [[10, 20]] at X maps to [[15, 25]] in Y.
  assert.equal(foldOverlap(claim(OX, [[10, 20]]), claim(OY, [[26, 30]]), XYZ), false, 'adjacent to the image');
  assert.equal(foldOverlap(claim(OX, [[10, 20]]), claim(OY, [[25, 30]]), XYZ), true, 'the image\'s last row');
  // C1's tombstone at blob Z, rows [40, 50] = X rows [43, 53] = Y rows [48, 58]: it blocks its image.
  const withTomb = claim(OX, [[10, 20]], [{ anchorBlob: OZ, ranges: [[40, 50]] }]);
  assert.equal(foldOverlap(withTomb, claim(OY, [[55, 56]]), XYZ), true, 'the tombstone image intersects C2');
  assert.equal(foldOverlap(withTomb, claim(OY, [[59, 60]]), XYZ), false, 'past the tombstone image');
  // A tombstone at C2's own blob is compared directly.
  assert.equal(foldOverlap(claim(OX, [[10, 20]], [{ anchorBlob: OY, ranges: [[40, 41]] }]), claim(OY, [[41, 42]]), XYZ), true);
  // C2's own tombstones are never tested as C2 ranges.
  assert.equal(foldOverlap(claim(OX, [[10, 20]]), claim(OY, [[1, 1]], [{ anchorBlob: OY, ranges: [[15, 25]] }]), XYZ), false);
});

test('an absent-path C1 blocks through its tombstones; an absent-path C2 overlaps only a file claim (04 §3.5, §3.9)', () => {
  const absent = claim(null, [], [{ anchorBlob: OZ, ranges: [[40, 50]] }]);
  assert.equal(foldOverlap(absent, claim(OY, [[55, 56]]), XYZ), true, 'the absent-path claim\'s tombstone image blocks');
  assert.equal(foldOverlap(absent, claim(OY, [[1, 10]]), XYZ), false, 'outside its image');
  assert.equal(foldOverlap(claim(OX, [[10, 20]]), absent, XYZ), false, 'an absent-path C2 has no ranges');
  assert.equal(foldOverlap(claim(OX, [[10, 20]], [], 'file'), absent, XYZ), true, 'a file C1 overlaps it (step 1)');
});

test('cross anchor: C1 maps into C2 with FoldMapper/1 in fold mode; a missing line array is a defect (it throws)', () => {
  // five line rows renamed wholesale: the whole block maps, and [1, 2] maps into [1, 2].
  assert.equal(foldOverlap(claim(A, [[1, 5]]), claim(B, [[1, 2]]), LINES), true, 'a whole-anchor map overlaps');
  assert.equal(foldOverlap(claim(A, [[1, 2]]), claim(B, [[1, 2]]), LINES), true, 'an equal rename maps to its rows');
  assert.equal(foldOverlap(claim(A, [[1, 2]]), claim(B, [[4, 5]]), LINES), true, 'rows one/two renamed into ONE/TWO: the map is whole-block, so the image covers the target anchor');
  // A missing line array for a claimed anchor is a resolver defect, not an answer: it throws (R4-26).
  assert.throws(() => foldOverlap(claim(A, [[1, 5]]), claim(B, [[1, 5]]), new Map<Oid, Buffer[]>()), /no line array/);
  const other = lines({ oid: B, text: 'ONE\nTWO\nTHREE\nFOUR\nFIVE' });
  assert.throws(() => foldOverlap(claim(A, [[1, 5]]), claim(B, [[1, 5]]), other), /no line array/, 'C1 anchor missing');
  // An anchorless side (null) in the cross branch.
  assert.equal(foldOverlap(claim(A, [[1, 5]]), claim(null, []), LINES), false);
  // A WHOLE_FILE mapping overlaps even across anchors.
  const whole = lines(
    { oid: A, text: 'one\ntwo\nthree\nfour\nfive' },
    { oid: B, text: 'six' },
  );
  assert.equal(foldOverlap(claim(A, [[1, 5]]), claim(B, [[1, 1]]), whole), true, 'whole-file rewrite overlaps');
});

// ---- F4-20 (perf-sec#3; REG-23, 09-security §238): one fold_overlap job diffs each (from, to) blob pair once ----
import { handle as foldOverlapJob } from '../../src/regions/worker/jobs/foldOverlap.js';
import type { JobCtx } from '../../src/regions/worker/jobs.js';

/** A line map that counts the reads of each oid (a mapping reads both blobs' line arrays once per diff). */
class CountingLines extends Map<Oid, readonly Buffer[]> {
  readonly reads = new Map<string, number>();
  override get(k: Oid): readonly Buffer[] | undefined {
    this.reads.set(k, (this.reads.get(k) ?? 0) + 1);
    return super.get(k);
  }
}

test('F4-20: five identical cross-anchor pairs in one fold_overlap job diff (X, Y) once; the answers equal the per-pair answers', async () => {
  const counted = new CountingLines([...XYZ]);
  const pair = { c1: claim(OX, [[10, 20]]), c2: claim(OY, [[25, 30]]) };
  const out = await foldOverlapJob({ kind: 'fold_overlap', pairs: [pair, pair, pair, pair, pair], lines: counted }, {} as JobCtx);
  assert.deepEqual(out, [true, true, true, true, true]);
  assert.deepEqual(Object.fromEntries(counted.reads), { [OX]: 1, [OY]: 1 }, 'one diff of (X, Y) for the whole job');

  // The memo is keyed by (from, to) only: other ranges and C1's tombstones on the same blob pairs reuse it, and
  // every answer is the one foldOverlap gives for the pair alone (deterministic, no cap, REG-23).
  const mixed = [
    pair,
    { c1: claim(OX, [[10, 20]]), c2: claim(OY, [[26, 30]]) },
    { c1: claim(OX, [[1, 2]], [{ anchorBlob: OZ, ranges: [[40, 50]] }]), c2: claim(OY, [[55, 56]]) },
    { c1: claim(OZ, [[40, 50]]), c2: claim(OY, [[59, 60]]) },
    { c1: claim(OY, [[6, 8]]), c2: claim(OX, [[1, 1]]) },
    { c1: claim(OX, [[5, 6]]), c2: claim(OX, [[6, 7]]) },
  ];
  const c2 = new CountingLines([...XYZ]);
  const batch = await foldOverlapJob({ kind: 'fold_overlap', pairs: mixed, lines: c2 }, {} as JobCtx);
  assert.deepEqual(batch, mixed.map((p) => foldOverlap(p.c1, p.c2, XYZ)));
  assert.deepEqual(batch, [true, false, true, false, true, true]);
  assert.deepEqual(Object.fromEntries(c2.reads), { [OX]: 2, [OY]: 3, [OZ]: 1 }, 'distinct blob pairs (X,Y), (Z,Y), (Y,X): each diffed once');
});

import { D_CAP, foldHunks, imageOf, mapRangesLines } from '../../src/regions/mapper.js';
import { seededRandom } from '../../src/ports/random.js';

test('F4-20: foldHunks + imageOf is mapRangesLines in fold mode (the memo maps exactly as FoldMapper/1 does, D_CAP included)', () => {
  const rnd = seededRandom('fold-hunks');
  const u = (n: number): number => (rnd.bytes(2)[0]! * 256 + rnd.bytes(1)[0]!) % n;
  const blob = (n: number): Buffer[] => Array.from({ length: n }, () => Buffer.from(`r${u(12)}`));
  for (let k = 0; k < 200; k++) {
    const from = blob(1 + u(60));
    const to = u(4) === 0 ? blob(1 + u(60)) : from.map((l) => (u(5) === 0 ? Buffer.from(`c${u(12)}`) : l));
    if (u(3) === 0) to.splice(u(to.length + 1), 0, ...blob(u(6)));
    const lo = 1 + u(from.length);
    const ranges: Array<[number, number]> = [[lo, Math.min(from.length, lo + u(8))]];
    const hs = foldHunks(from, to);
    const mine = hs === null ? 'WHOLE_FILE' : imageOf(hs, ranges);
    assert.deepEqual(mine, mapRangesLines(from, to, ranges, 'fold'), `case ${k}`);
  }
  // Past the cap: a full rewrite of D_CAP + 2 rows is WHOLE_FILE in both.
  const a = Array.from({ length: D_CAP / 2 + 1 }, (_, i) => Buffer.from(`a${i}`));
  const b = Array.from({ length: D_CAP / 2 + 1 }, (_, i) => Buffer.from(`b${i}`));
  assert.equal(foldHunks(a, b), null);
  assert.equal(mapRangesLines(a, b, [[1, 1]], 'fold'), 'WHOLE_FILE');
});

import { newFoldMemo } from '../../src/regions/foldOverlap.js';

test('round 1 I-1: one fold_overlap job maps each active claim into a blob once, however many ops it is paired with', () => {
  // 20 active claims (each with a tombstone) x 50 ops on Y: one diff per distinct blob pair and one image per
  // (claim, Y) — 20, not 1,000 — and every answer equals the pair folded alone.
  const memo = newFoldMemo();
  const c1s = Array.from({ length: 20 }, (_, i) => claim(OX, [[1 + 2 * i, 2 + 2 * i]], [{ anchorBlob: OZ, ranges: [[40, 41]] }]));
  const c2s = Array.from({ length: 50 }, (_, j) => claim(OY, [[1 + j, 1 + j]]));
  const got: boolean[] = [];
  for (const c1 of c1s) for (const c2 of c2s) got.push(foldOverlap(c1, c2, XYZ, memo));
  assert.deepEqual(got, c1s.flatMap((c1) => c2s.map((c2) => foldOverlap(c1, c2, XYZ))));
  assert.deepEqual(memo.stats, { diffs: 2, images: 20 }, '(X, Y) and (Z, Y) diffed once; one image per active claim');
  assert.ok(got.includes(true) && got.includes(false));
});
