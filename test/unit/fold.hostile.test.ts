// Hostile and interleaved claim lines against the pure claim fold (F4 fix wave, group fold; 02-protocol PRO-17,
// 04-regions §3.9, INV-REG-FOLD, INV-REG-NOVALID-OVERLAP, 09-security §238 "Board ops are untrusted input").
// Every cell folds hand-built drafts through foldCommit with inputs a spy builds from claimFoldNeeds(prev, c): the
// spy answers only the keys the needs list (any other read throws), so a cell also proves the fold reads nothing
// it did not name. The resolver side (real git, real blobs) is test/integration/foldInputs.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import {
  claimFoldNeeds, foldCommit, initialFoldState,
  type ClaimFoldInputs, type ClaimFoldNeeds, type ClaimRec, type FoldState, type FoldStepResult, type OwnClaimRejection,
} from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { BoardDraft, WriterId } from '../../src/board/boardCommit.js';
import type { Oid } from '../../src/git/oid.js';

const T10 = { timeout: 10 * 60_000 };

const P1 = '0123456789abcdef0123456789abcdef';
const E1 = 'fedcba9876543210fedcba9876543210';
const S1 = '00112233445566778899aabbccddeeff';
const S2 = '00112233445566778899aabbccddee00';
const P2 = '11111111111111111111111111111111';
const E2 = '22222222222222222222222222222222';
const T1 = '33333333333333333333333333333333';
const FORGED = '44444444444444444444444444444444';
const LIVE = 'a'.repeat(40);
const BLOB = 'b'.repeat(40);
const BOGUS = 'deadbeef'.repeat(5);
const PROTOCOL = genesisProtocol(12, 'rs-1');

const line = (v: Record<string, unknown>): string => canonicalJson(v as Json);
const W = (peer: string, epoch: string, seq: number): WriterId => ({ peer, epoch, seq });
const draft = (writer: WriterId, lines: string[]): BoardDraft =>
  ({ liveCode: LIVE as Oid, writer, cs: [], protocol: PROTOCOL, opsLines: lines, checkpoint: null, heldIds: [] });
const join = (p: string, e: string, seq: number): Record<string, Json> =>
  ({ id: `${p}/${e}/${seq}`, type: 'join', display: 'x', plugin_version: '0', plugin_sha: '', proto: 1, regionSpec: 'rs-1', config_fingerprint: { filters: {}, autocrlf: '', eol_attrs: '', git: '2' }, coauthor_optin: false });
const seat = (p: string, e: string, seq: number, s: string): Record<string, Json> =>
  ({ id: `${p}/${e}/${seq}`, type: 'seat_start', seat_id: s, permission_mode: 'default' });
const claim = (p: string, e: string, seq: number, s: string, cid: string, o: Record<string, unknown> = {}): Record<string, Json> => ({
  id: `${p}/${e}/${seq}`, type: 'claim', claim_id: cid, path: 'src/a.ts', anchor: LIVE, base_blob: BLOB, ranges: [[1, 5]], tombstones: [],
  granularity: 'block', label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' }, regionSpec: 'rs-1', cs_id: `${s}/3`,
  holder: { peer: p, seat: s, agent: 'main' }, ...o,
} as Record<string, Json>);
const release = (p: string, e: string, seq: number, ids: string[]): Record<string, Json> => ({ id: `${p}/${e}/${seq}`, type: 'release', claim_ids: ids, reason: 'explicit' });

/** A map that answers only the listed keys: a read of any other key is a defect of the needs (R4-26's spy). */
function listedMap<V>(listed: ReadonlySet<string>, values: ReadonlyMap<string, V>, what: string): ReadonlyMap<string, V> {
  const m = new Map(values);
  const guard = (k: string): void => {
    if (!listed.has(k)) throw new Error(`spy: the fold read ${what} ${k}, which claimFoldNeeds never named`);
  };
  return new Proxy(m, {
    get(target, prop) {
      if (prop === 'get') return (k: string) => { guard(k); return target.get(k); };
      if (prop === 'has') return (k: string) => { guard(k); return target.has(k); };
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as ReadonlyMap<string, V>;
}

/** An answers array that throws on an index outside the needs' pairs. */
function listedAnswers(answers: readonly boolean[]): readonly boolean[] {
  return new Proxy([...answers], {
    get(target, prop) {
      if (typeof prop === 'string' && /^\d+$/.test(prop) && Number(prop) >= target.length) throw new Error(`spy: answer ${prop} read past ${target.length} pairs`);
      return Reflect.get(target, prop, target) as unknown;
    },
  });
}

interface StubWorld {
  /** `<tree>:<path>` → blob, for the trees the needs may name. */
  entries?: Record<string, string>;
  /** Per tombstone anchor, the paths its tree holds. */
  anchors?: Record<string, string[]>;
  /** The overlap answer of one needs pair (default: every pair overlaps). */
  answer?: (pair: ClaimFoldNeeds['pairs'][number], index: number) => boolean;
}

/** The inputs a resolver would hand foldCommit for (prev, c) in `world`, every read guarded by the needs. */
function spyInputs(prev: FoldState, c: BoardDraft, world: StubWorld = {}): { needs: ClaimFoldNeeds; inputs: ClaimFoldInputs } {
  const needs = claimFoldNeeds(prev, c);
  const entryKeys = new Set(needs.trees.map(([t, p]) => `${t}:${p}`));
  const entries = new Map<string, { blob: Oid; mode: string }>();
  for (const k of entryKeys) {
    const b = (world.entries ?? { [`${LIVE}:src/a.ts`]: BLOB })[k];
    if (b !== undefined) entries.set(k, { blob: b as Oid, mode: '100644' });
  }
  const anchors = new Map<string, readonly string[]>();
  for (const a of needs.anchors) anchors.set(a, world.anchors?.[a] ?? []);
  const answer = world.answer ?? (() => true);
  return {
    needs,
    inputs: {
      entries: listedMap(entryKeys, entries, 'tree entry'),
      lines: new Map(),
      anchors: listedMap(new Set(needs.anchors), anchors, 'tombstone anchor') as unknown as ReadonlyMap<Oid, readonly string[]>,
      answers: listedAnswers(needs.pairs.map((p, i) => answer(p, i))),
    },
  };
}

const fold = (prev: FoldState, c: BoardDraft, self: string, world: StubWorld = {}): FoldStepResult => foldCommit(prev, c, self, spyInputs(prev, c, world).inputs);
/** An answer that overlaps exactly the pairs of claims a and b (either side order). */
const between = (a: string, b: string) => ([c1, c2]: ClaimFoldNeeds['pairs'][number]): boolean => (c1.claimId === a && c2.claimId === b) || (c1.claimId === b && c2.claimId === a);
const claimRejections = (r: FoldStepResult): OwnClaimRejection[] => r.ownRejections.filter((x) => x.type === 'claim') as OwnClaimRejection[];

/** P1 (seats S1, S2) and P2 (seat T1) joined; P2/T1 holds `aaaaaaaaaaaaaaaa` on src/a.ts [1, 5] at LIVE. */
function teamState(): FoldState {
  let s = initialFoldState(PROTOCOL);
  s = fold(s, draft(W(P1, E1, 4), [line(join(P1, E1, 1)), line(seat(P1, E1, 2, S1)), line(seat(P1, E1, 3, S2))]), P1).state;
  s = fold(s, draft(W(P2, E2, 3), [line(join(P2, E2, 1)), line(seat(P2, E2, 2, T1))]), P1).state;
  s = fold(s, draft(W(P2, E2, 5), [line(claim(P2, E2, 4, T1, 'aaaaaaaaaaaaaaaa'))]), P1).state;
  assert.equal(s.claims['aaaaaaaaaaaaaaaa']?.state, 'HELD', 'setup: P2/T1 holds aaaa…');
  return s;
}

test('F4-10 (7): an anchor other than the carrying commit\'s live code folds invalid \'anchor\', and claimFoldNeeds never names it (PRO-17 anchor row)', T10, () => {
  const s = teamState();
  const bad = draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'dddddddddddddddd', { anchor: BOGUS, ranges: [[50, 60]] }))]);
  const needs = claimFoldNeeds(s, bad);
  assert.deepEqual(needs.trees.filter(([t]) => t === BOGUS), [], 'no tree read is named for a hostile anchor');
  assert.ok(!needs.anchors.includes(BOGUS), 'nor a tombstone-anchor read');
  const r = fold(s, bad, P1);
  assert.deepEqual(claimRejections(r).map((x) => [x.claimId, x.claimReason]), [['dddddddddddddddd', 'anchor']]);
  assert.equal(r.state.claims['dddddddddddddddd'], undefined, 'no record');
  assert.equal(r.opVerdicts[0]!.verdict, 'rejected');
  // A later honest claim on the path is not poisoned by the hostile line (it was never recorded).
  const later = draft(W(P1, E1, 11), [line(claim(P1, E1, 10, S2, 'eeeeeeeeeeeeeeee', { ranges: [[50, 60]] }))]);
  const r2 = fold(r.state, later, P1, { answer: () => false });
  assert.equal(r2.state.claims['eeeeeeeeeeeeeeee']?.state, 'HELD');
});

test('F4-11: holder.peer forged to another peer on a P1 writer folds invalid \'validator\' before any other row (PRO-17, T-PRO-12)', T10, () => {
  const s = teamState();
  const forged = draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'bbbbbbbbbbbbbbbb', { holder: { peer: FORGED, seat: S1, agent: 'main' } }))]);
  const r = fold(s, forged, P1);
  assert.deepEqual(claimRejections(r).map((x) => [x.claimId, x.claimReason]), [['bbbbbbbbbbbbbbbb', 'validator']]);
  assert.equal(r.state.claims['bbbbbbbbbbbbbbbb'], undefined, 'the forged op leaves claims unchanged');
  assert.equal(r.opVerdicts[0]!.verdict, 'rejected');
  assert.deepEqual(r.landedOwnOpIds, []);
  // A teammate's commit forging P1 as the holder is a no-op too, and is told to nobody but its writer.
  const p2forged = draft(W(P2, E2, 9), [line(claim(P2, E2, 8, T1, 'cccccccccccccccc', { holder: { peer: P1, seat: T1, agent: 'main' }, ranges: [[40, 41]] }))]);
  const r2 = fold(s, p2forged, P1);
  assert.equal(r2.state.claims['cccccccccccccccc'], undefined);
  assert.deepEqual(r2.ownRejections, [], 'P1 is not that op\'s writer');
});

test('F4-16: a claim_id whose record belongs to another seat folds invalid \'validator\', never landed (PRO-17 claim_id row)', T10, () => {
  const s = teamState();
  const before = structuredClone(s.claims['aaaaaaaaaaaaaaaa']);
  const steal = draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'aaaaaaaaaaaaaaaa', { ranges: [[80, 90]] }))]);
  const r = fold(s, steal, P1, { answer: () => false });
  assert.deepEqual(claimRejections(r).map((x) => [x.claimId, x.claimReason]), [['aaaaaaaaaaaaaaaa', 'validator']]);
  assert.deepEqual(r.landedOwnOpIds, [], 'not reported as landed');
  assert.equal(r.opVerdicts[0]!.verdict, 'rejected');
  assert.deepEqual(r.state.claims['aaaaaaaaaaaaaaaa'], before, 'P2\'s record is untouched');
});

test('F4-17: ops fold against the commit as it has changed so far — an earlier release unblocks, an earlier invalid op never blocks (PRO-15, PRO-17)', T10, () => {
  // P1/S1 holds X on [1, 2]; one P1 commit releases X (S1) and claims the same lines from S2.
  let s = teamState();
  s = fold(s, draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'xxxxxxxxxxxxxxxx', { ranges: [[100, 102]] }))]), P1, { answer: () => false }).state;
  assert.equal(s.claims['xxxxxxxxxxxxxxxx']?.state, 'HELD');
  const handover = draft(W(P1, E1, 12), [line(release(P1, E1, 10, ['xxxxxxxxxxxxxxxx'])), line(claim(P1, E1, 11, S2, 'yyyyyyyyyyyyyyyy', { ranges: [[100, 102]] }))]);
  const r = fold(s, handover, P1, { answer: between('xxxxxxxxxxxxxxxx', 'yyyyyyyyyyyyyyyy') });
  assert.equal(r.state.claims['xxxxxxxxxxxxxxxx']?.state, 'RELEASED');
  assert.deepEqual(claimRejections(r), [], 'S2\'s claim is not blocked by a claim released earlier in the same commit');
  assert.equal(r.state.claims['yyyyyyyyyyyyyyyy']?.state, 'HELD');

  // An earlier op of the commit that folds invalid (a wrong base_blob) never blocks a later overlapping one.
  const s0 = teamState();
  const twice = draft(W(P1, E1, 12), [
    line(claim(P1, E1, 10, S1, 'kkkkkkkkkkkkkkkk', { base_blob: 'c'.repeat(40), ranges: [[200, 210]] })),
    line(claim(P1, E1, 11, S2, 'mmmmmmmmmmmmmmmm', { ranges: [[200, 210]] })),
  ]);
  const r2 = fold(s0, twice, P1, { answer: between('kkkkkkkkkkkkkkkk', 'mmmmmmmmmmmmmmmm') });
  assert.deepEqual(claimRejections(r2).map((x) => [x.claimId, x.claimReason]), [['kkkkkkkkkkkkkkkk', 'base_blob']]);
  assert.equal(r2.state.claims['mmmmmmmmmmmmmmmm']?.state, 'HELD');

  // Guard: an earlier valid op of another seat still blocks, and an earlier re-anchor blocks with its new lines.
  const r3 = fold(s0, draft(W(P1, E1, 12), [
    line(claim(P1, E1, 10, S1, 'kkkkkkkkkkkkkkkk', { ranges: [[200, 210]] })),
    line(claim(P1, E1, 11, S2, 'mmmmmmmmmmmmmmmm', { ranges: [[200, 210]] })),
  ]), P1, { answer: between('kkkkkkkkkkkkkkkk', 'mmmmmmmmmmmmmmmm') });
  assert.deepEqual(claimRejections(r3).map((x) => [x.claimId, x.claimReason, x.overlaps]), [['mmmmmmmmmmmmmmmm', 'claim_overlap', 'kkkkkkkkkkkkkkkk']]);
});

test('F4-13: the overlap verdict is a function of (prev, c, inputs) — another commit\'s claimFoldNeeds in between changes nothing (INV-REG-FOLD)', T10, () => {
  const s = teamState();
  const honest = draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'bbbbbbbbbbbbbbbb'))]);
  const a = spyInputs(s, honest);
  // C4-40 (foldscope fix round 1): each pair is named in both directions, (active, op) then (op, active).
  assert.equal(a.needs.pairs.length, 2, 'one pair against P2/T1\'s claim, in both directions');
  // A second resolver of the same process (another commit, another chain) computes its needs before A folds.
  claimFoldNeeds(s, draft(W(P2, E2, 9), [line(claim(P2, E2, 8, T1, 'cccccccccccccccc'))]));
  claimFoldNeeds(initialFoldState(PROTOCOL), honest);
  const r = foldCommit(s, honest, P1, a.inputs);
  assert.deepEqual(claimRejections(r).map((x) => [x.claimId, x.claimReason, x.overlaps]), [['bbbbbbbbbbbbbbbb', 'claim_overlap', 'aaaaaaaaaaaaaaaa']]);
  assert.equal(r.state.claims['bbbbbbbbbbbbbbbb'], undefined);
  // Folding the same (prev, c, inputs) twice gives the same result.
  assert.deepEqual(foldCommit(s, honest, P1, a.inputs), r);
});

test('F4-15: a re-anchor keeps op_id, holder.epoch and holder.agent; it replaces only anchor, base_blob, ranges, tombstones, cs_id and label (02 §3.3 claim row)', T10, () => {
  const s = teamState();
  const s1 = fold(s, draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'rrrrrrrrrrrrrrrr', { ranges: [[300, 301]] }))]), P1, { answer: () => false }).state;
  const first = s1.claims['rrrrrrrrrrrrrrrr'] as ClaimRec;
  const label = { kind: 'function', qualname: 'b', simple: 'b', type: 'fn', disc: '' };
  const re = draft(W(P1, E1, 11), [line(claim(P1, E1, 10, S1, 'rrrrrrrrrrrrrrrr', { ranges: [[302, 303]], cs_id: `${S1}/4`, label, holder: { peer: P1, seat: S1, agent: 'sub-1' } }))]);
  const r = fold(s1, re, P1, { answer: () => false });
  assert.deepEqual(r.ownRejections, []);
  const rec = r.state.claims['rrrrrrrrrrrrrrrr'] as ClaimRec;
  assert.equal(rec.op_id, first.op_id, 'op_id kept (claim order does not move)');
  assert.deepEqual(rec.holder, first.holder, 'holder kept, agent included');
  assert.deepEqual(rec.ranges, [[302, 303]]);
  assert.equal(rec.cs_id, `${S1}/4`);
  assert.deepEqual(rec.label, label);
});

// ---- Fix round 1 (ROBUST review I-1, M-1) ----------------------------------------------------------------------

test('round 1 I-1: claimFoldNeeds builds each record side and each op side once and shares it across its pairs', T10, () => {
  let s = teamState();
  s = fold(s, draft(W(P2, E2, 8), [line(claim(P2, E2, 6, T1, 'bbbbbbbbbbbbbbbb', { ranges: [[10, 12]] })), line(claim(P2, E2, 7, T1, 'cccccccccccccccc', { ranges: [[20, 22]] }))]), P1, { answer: () => false }).state;
  const c = draft(W(P1, E1, 12), [9, 10, 11].map((q, i) => line(claim(P1, E1, q, S1, ['xxxxxxxxxxxxxxxx', 'yyyyyyyyyyyyyyyy', 'zzzzzzzzzzzzzzzz'][i]!, { ranges: [[30 + i, 30 + i]] }))));
  const needs = claimFoldNeeds(s, c);
  // C4-40 (foldscope fix round 1): each pair is named in both directions, (record, op) then (op, record).
  assert.equal(needs.pairs.length, 18, 'three records x three ops, in both directions');
  const forward = needs.pairs.filter((p) => p[0].kind === 'record');
  assert.equal(forward.length, 9);
  assert.equal(new Set(forward.map((p) => p[0])).size, 3, 'one side object per record');
  assert.equal(new Set(forward.map((p) => p[1])).size, 3, 'one side object per op');
  assert.ok(needs.pairs.every((p, i) => i % 2 === 0 || (p[0] === needs.pairs[i - 1]![1] && p[1] === needs.pairs[i - 1]![0])), 'each reversed pair shares the two side objects');
});

test('round 1 M-1: an in-commit re-anchor is paired with the granularity its record keeps (02 §3.3 claim row; PRO-15)', T10, () => {
  // P1/S1 holds X as 'block' [1, 5]; one commit re-anchors X with granularity 'file' (the record keeps 'block'), then
  // S2 claims [20, 22]: X never becomes a file claim, so S2's claim folds HELD — as it does one commit later.
  const sides = (pair: ClaimFoldNeeds['pairs'][number]): boolean => {
    const [c1, c2] = pair;
    if (c1.granularity === 'file' || c2.granularity === 'file') return true;
    return c1.ranges.some(([a, b]) => c2.ranges.some(([x, y]) => a <= y && x <= b));
  };
  const BOTH = { [`${LIVE}:src/a.ts`]: BLOB, [`${LIVE}:src/b.ts`]: BLOB };
  let s = teamState();
  s = fold(s, draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'xxxxxxxxxxxxxxxx', { path: 'src/b.ts', ranges: [[100, 105]] }))]), P1, { answer: sides, entries: BOTH }).state;
  assert.equal(s.claims['xxxxxxxxxxxxxxxx']?.granularity, 'block');
  const c = draft(W(P1, E1, 12), [
    line(claim(P1, E1, 10, S1, 'xxxxxxxxxxxxxxxx', { path: 'src/b.ts', ranges: [[100, 105]], granularity: 'file' })),
    line(claim(P1, E1, 11, S2, 'yyyyyyyyyyyyyyyy', { path: 'src/b.ts', ranges: [[120, 122]] })),
  ]);
  const r = fold(s, c, P1, { answer: sides, entries: BOTH });
  assert.equal(r.state.claims['xxxxxxxxxxxxxxxx']?.granularity, 'block', 'the re-anchor keeps the record\'s granularity');
  assert.deepEqual(claimRejections(r), []);
  assert.equal(r.state.claims['yyyyyyyyyyyyyyyy']?.state, 'HELD');
  // Guard: a new 'file' claim earlier in the commit does block the later one.
  const r2 = fold(s, draft(W(P1, E1, 12), [
    line(claim(P1, E1, 10, S1, 'wwwwwwwwwwwwwwww', { path: 'src/b.ts', ranges: [[200, 201]], granularity: 'file' })),
    line(claim(P1, E1, 11, S2, 'yyyyyyyyyyyyyyyy', { path: 'src/b.ts', ranges: [[120, 122]] })),
  ]), P1, { answer: sides, entries: BOTH });
  assert.deepEqual(claimRejections(r2).map((x) => [x.claimId, x.claimReason, x.overlaps]), [['yyyyyyyyyyyyyyyy', 'claim_overlap', 'wwwwwwwwwwwwwwww']]);
});

// ---- Fix round 2 (re-review fold-review-round1.md N-1, N-2) ----------------------------------------------------

/** An overlap answer from the pair's own fields (same blob everywhere): step 1, else closed-interval intersection. */
const sidesOverlap = (pair: ClaimFoldNeeds['pairs'][number]): boolean => {
  const [c1, c2] = pair;
  if (c1.granularity === 'file' || c2.granularity === 'file') return true;
  return c1.ranges.some(([a, b]) => c2.ranges.some(([x, y]) => a <= y && x <= b));
};

test('round 2 N-1: claimFoldNeeds reads a record\'s tombstones once, however many ops it is paired with', T10, () => {
  // Three T1 records with tombstones x four S1 ops: each record's tombstone list is walked a bounded number of times
  // (building its one side, naming its tombstone reads), never once per pair.
  let s = teamState();
  s = fold(s, draft(W(P2, E2, 8), [line(claim(P2, E2, 6, T1, 'bbbbbbbbbbbbbbbb', { ranges: [[10, 12]] })), line(claim(P2, E2, 7, T1, 'cccccccccccccccc', { ranges: [[20, 22]] }))]), P1, { answer: () => false }).state;
  const walks = new Map<string, number>();
  const prev: FoldState = structuredClone(s);
  for (const [id, r] of Object.entries(prev.claims)) {
    const ts = [{ anchor: 'e'.repeat(40), ranges: [[1, 1]] as Array<[number, number]> }, { anchor: 'f'.repeat(40), ranges: [[2, 2]] as Array<[number, number]> }];
    r.tombstones = new Proxy(ts, {
      get(target, prop) {
        if (prop === Symbol.iterator || prop === 'map' || prop === 'forEach') walks.set(id, (walks.get(id) ?? 0) + 1);
        return Reflect.get(target, prop, target) as unknown;
      },
    });
  }
  const c = draft(W(P1, E1, 13), [9, 10, 11, 12].map((q, i) => line(claim(P1, E1, q, S1, ['wwwwwwwwwwwwwwww', 'xxxxxxxxxxxxxxxx', 'yyyyyyyyyyyyyyyy', 'zzzzzzzzzzzzzzzz'][i]!, { ranges: [[30 + i, 30 + i]] }))));
  const needs = claimFoldNeeds(prev, c);
  assert.equal(needs.pairs.length, 24, 'twelve pairs, in both directions (C4-40)');
  for (const [id, n] of walks) assert.ok(n <= 2, `record ${id}: its tombstones walked ${n} times for 4 pairs`);
});

test('round 2 N-2: the op under test is judged with the granularity it lands with — a re-anchor keeps the record\'s (02 §3.3, PRO-17)', T10, () => {
  // (a) S1's X is a 'file' claim on src/a.ts; S2's Y is 'block' [20, 22] on src/b.ts. S1 re-anchors X onto src/b.ts with
  //     op granularity 'block' [1, 2]: X would land 'file' (kept) and overlap Y, so the re-anchor is claim_overlap.
  // (b) S1's X is 'block' [1, 2] on src/b.ts; a re-anchor with op granularity 'file' lands 'block' [1, 2], which does
  //     not overlap Y: no refusal.
  const BOTH = { [`${LIVE}:src/a.ts`]: BLOB, [`${LIVE}:src/b.ts`]: BLOB };
  const world = { answer: sidesOverlap, entries: BOTH };
  const base = teamState();
  let a = fold(base, draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'xxxxxxxxxxxxxxxx', { granularity: 'file', ranges: [[100, 101]] }))]), P1, { ...world, answer: () => false }).state;
  a = fold(a, draft(W(P1, E1, 11), [line(claim(P1, E1, 10, S2, 'yyyyyyyyyyyyyyyy', { path: 'src/b.ts', ranges: [[20, 22]] }))]), P1, world).state;
  assert.equal(a.claims['xxxxxxxxxxxxxxxx']?.granularity, 'file');
  const ra = fold(a, draft(W(P1, E1, 13), [line(claim(P1, E1, 12, S1, 'xxxxxxxxxxxxxxxx', { path: 'src/b.ts', granularity: 'block', ranges: [[1, 2]] }))]), P1, world);
  assert.deepEqual(claimRejections(ra).map((x) => [x.claimId, x.claimReason, x.overlaps]), [['xxxxxxxxxxxxxxxx', 'claim_overlap', 'yyyyyyyyyyyyyyyy']]);
  assert.equal(ra.state.claims['xxxxxxxxxxxxxxxx']?.path, 'src/a.ts', 'X stays where it was');

  let b = fold(base, draft(W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'xxxxxxxxxxxxxxxx', { path: 'src/b.ts', ranges: [[1, 2]] }))]), P1, world).state;
  b = fold(b, draft(W(P1, E1, 11), [line(claim(P1, E1, 10, S2, 'yyyyyyyyyyyyyyyy', { path: 'src/b.ts', ranges: [[20, 22]] }))]), P1, world).state;
  const rb = fold(b, draft(W(P1, E1, 13), [line(claim(P1, E1, 12, S1, 'xxxxxxxxxxxxxxxx', { path: 'src/b.ts', granularity: 'file', ranges: [[1, 2]] }))]), P1, world);
  assert.deepEqual(claimRejections(rb), []);
  assert.equal(rb.state.claims['xxxxxxxxxxxxxxxx']?.granularity, 'block');
});
