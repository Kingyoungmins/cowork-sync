// The claim fold of src/board/fold.ts (Plan 4 Task 8; 02-protocol §3.3 steps 3–4 and 7, §3.4, §3.5, §3.6, §3.9;
// R4-24…R4-29): the spy-resolver form, the claim state machine rows, the seat-history merges, the lazy deletion,
// the boundary caps and R4-28.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import { claimFoldNeeds, foldCommit, initialFoldState, parseFold, serializeFold, type ClaimFoldInputs, type ClaimInputsResolver, type ClaimRec, type FoldState, type FoldStepResult } from '../../src/board/fold.js';
import { seededRandom } from '../../src/ports/random.js';
import type { PeerId } from '../../src/board/ids.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { BoardDraft, WriterId } from '../../src/board/boardCommit.js';
import type { Oid } from '../../src/git/oid.js';

const T10 = { timeout: 10 * 60_000 };

const P1 = '0123456789abcdef0123456789abcdef';
const E1 = 'fedcba9876543210fedcba9876543210';
const SEAT = '00112233445566778899aabbccddeeff';
const P2 = '11111111111111111111111111111111';
const E2 = '22222222222222222222222222222222';
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const PROTOCOL = genesisProtocol(12, 'rs-1');

/** WriterId of (peer, epoch) at a seq. */
const W = (peer: string, epoch: string, seq: number): WriterId => ({ peer, epoch, seq });
/** The ops.jsonl line of `v`, canonical bytes. */
const line = (v: Record<string, unknown>): string => canonicalJson(v as Json);
/** A BoardDraft with `lines` and the protocol's live code. */
const draft = (writer: WriterId | null, lines: string[] = []): BoardDraft =>
  ({ liveCode: A as Oid, writer, cs: [], protocol: PROTOCOL, opsLines: lines, checkpoint: null, heldIds: [] });
/** The initial fold state of the protocol. */
const s0 = (): FoldState => initialFoldState(PROTOCOL);

/** A claim op object of (holder, seat, ranges) at seq. */
/** A claim op object of (holder, seat, ranges) at seq. Claim ids are lowercase base32 (R4-24): the seq is
 *  spelled in the base32 alphabet (digits 8 and 9 are not in `[a-z2-7]`, review round 1). */
const b32 = (n: number): string => (n === 8 ? 'q' : n === 9 ? 'r' : n === 0 ? 'z' : n === 1 ? 'y' : String.fromCharCode(96 + n));

function claimObj(seq: number, o: Record<string, unknown> = {}, holder: { peer: string; seat: string; epoch?: string } = { peer: P1, seat: SEAT }): Record<string, Json> {
  return {
    id: `${holder.peer}/${holder.epoch ?? E1}/${seq}`, type: 'claim', claim_id: `c${String(seq).padStart(15, 'b').replace(/8/g, b32(8)).replace(/9/g, b32(9))}`, path: 'src/a.ts', anchor: A, base_blob: B,
    ranges: [[1, 2]], tombstones: [], granularity: 'block', label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' },
    regionSpec: 'rs-1', cs_id: `${holder.seat}/3`, holder: { peer: holder.peer, seat: holder.seat, agent: 'main' }, ...o,
  } as Record<string, Json>;
}
/** The release of one claim id at seq. */
const releaseObj = (seq: number, claimId: string, reason = 'explicit'): Record<string, Json> =>
  ({ id: `${P1}/${E1}/${seq}`, type: 'release', claim_ids: [claimId], reason }) as Record<string, Json>;
/** The join of a peer at seq. */
const joinObj = (peer: string, epoch: string, seq: number): Record<string, Json> =>
  ({ id: `${peer}/${epoch}/${seq}`, type: 'join', display: 'Ada', plugin_version: '0', plugin_sha: '', proto: 1, regionSpec: 'rs-1', config_fingerprint: { filters: {}, autocrlf: '', eol_attrs: '', git: '2' }, coauthor_optin: false }) as Record<string, Json>;
/** The seat_start of a seat at seq. */
const seatStartObj = (peer: string, epoch: string, seq: number, seat = SEAT): Record<string, Json> =>
  ({ id: `${peer}/${epoch}/${seq}`, type: 'seat_start', seat_id: seat, permission_mode: 'default' }) as Record<string, Json>;
/** The seat_end of a seat at seq. */
const seatEndObj = (peer: string, epoch: string, seq: number, seat = SEAT): Record<string, Json> =>
  ({ id: `${peer}/${epoch}/${seq}`, type: 'seat_end', seat_id: seat, permission_mode: 'default' }) as Record<string, Json>;

/** A map that answers only the listed keys: a read of any other key is a defect of the needs (plan :2221's spy). */
function listedMap<V>(listed: ReadonlySet<string>, values: ReadonlyMap<string, V>, what: string): ReadonlyMap<string, V> {
  const guard = (k: string): void => {
    if (!listed.has(k)) throw new Error(`spy: foldCommit read ${what} ${k}, which claimFoldNeeds(prev, c) never named`);
  };
  const m = new Map(values);
  return new Proxy(m, {
    get(target, prop) {
      if (prop === 'get') return (k: string) => { guard(k); return target.get(k); };
      if (prop === 'has') return (k: string) => { guard(k); return target.has(k); };
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as ReadonlyMap<string, V>;
}

/** An answers array that throws on an index outside claimFoldNeeds(prev, c).pairs. */
function listedAnswers(answers: readonly boolean[]): readonly boolean[] {
  return new Proxy([...answers], {
    get(target, prop) {
      if (typeof prop === 'string' && /^\d+$/.test(prop) && Number(prop) >= target.length) throw new Error(`spy: answer ${prop} read past ${target.length} pairs`);
      return Reflect.get(target, prop, target) as unknown;
    },
  });
}

/**
 * The spy resolver of R4-26 (plan :2221): its inputs answer exactly the keys claimFoldNeeds(prev, c) names — any
 * other tree entry, tombstone anchor or pair index foldCommit reads throws. `entries` are the (tree, path) pairs
 * whose blob is B; `anchors` the tombstone anchors' path lists; `answer` the overlap answer per needs pair.
 */
function spyResolver(
  entries: Array<[string, string]> = [[A, 'src/a.ts']],
  o: { anchors?: Record<string, string[]>; answer?: (index: number) => boolean } = {},
): ClaimInputsResolver & { calls: Array<[string, number]> } {
  const calls: Array<[string, number]> = [];
  const world = new Map(entries.map(([t, p]) => [`${t}:${p}`, { blob: B as Oid, mode: '100644' }]));
  return {
    calls,
    async resolve(prev: FoldState, c: BoardDraft): Promise<ClaimFoldInputs> {
      calls.push([c.opsLines.join('|'), c.writer?.seq ?? -1]);
      const needs = claimFoldNeeds(prev, c);
      const keys = new Set(needs.trees.map(([t, p]) => `${t}:${p}`));
      const listed = new Map([...world].filter(([k]) => keys.has(k)));
      const anchors = new Map(needs.anchors.map((a) => [a, o.anchors?.[a] ?? []] as [string, string[]]));
      return {
        entries: listedMap(keys, listed, 'tree entry'),
        lines: new Map(),
        anchors: listedMap(new Set(needs.anchors), anchors, 'tombstone anchor') as unknown as ReadonlyMap<Oid, readonly string[]>,
        answers: listedAnswers(needs.pairs.map((_, i) => o.answer?.(i) ?? false)),
      };
    },
  };
}

/** Genesis: P1 joins (writer seq 2) and starts SEAT (writer seq 3); folded with `resolver`'s inputs. */
async function genesis(resolver: ClaimInputsResolver | null): Promise<FoldState> {
  const s1 = (await foldC(s0(), draft(W(P1, E1, 2), [line(joinObj(P1, E1, 1))]), P1, resolver)).state;
  return (await foldC(s1, draft(W(P1, E1, 4), [line(seatStartObj(P1, E1, 3))]), P1, resolver)).state;
}

/** foldCommit preceded by the resolver call: the R4-26 wiring Folder.foldTo performs. */
async function foldC(prev: FoldState, c: BoardDraft, self: PeerId, resolver: ClaimInputsResolver | null): Promise<FoldStepResult> {
  const inputs = resolver === null ? null : await resolver.resolve(prev, c);
  return foldCommit(prev, c, self, inputs);
}

test('a commit whose claim op lands: the claim record is added with its row, and the verdicts are effective', T10, async () => {
  const res = spyResolver();
  const s = await genesis(res);
  assert.equal(Object.keys(s.claims).length, 0);
  const r = (await foldC(s, draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res));
  assert.deepEqual(r.ownRejections, []);
  assert.deepEqual(r.landedOwnOpIds, [`${P1}/${E1}/7`]);
  assert.equal(r.opVerdicts.find((v) => v.type === 'claim')!.verdict, 'effective');
  assert.equal(Object.keys(r.state.claims).length, 1, 'one record');
  const rec = Object.values(r.state.claims)[0]!;
  assert.equal(rec.path, 'src/a.ts');
  assert.deepEqual(rec.holder, { peer: P1, epoch: E1, seat: SEAT, agent: 'main' });
});

test('without inputs every claim effect is skipped exactly as in Plan 2: claim and release fold unfolded (R4-26, R4-27, plan :2219-2220)', T10, async () => {
  const s = await genesis(null);
  const r = (await foldC(s, draft(W(P1, E1, 8), [line(claimObj(7))]), P1, null));
  assert.deepEqual(r.ownRejections, []);
  // A Plan 2 no-op type of the writer's own commit is landed (Plan 2's rule for unfolded ops, R4-58); its verdict is
  // 'unfolded' — never 'effective' — because no claim row ran (plan V-01: "the same commit without inputs → unfolded").
  assert.deepEqual(r.landedOwnOpIds, [`${P1}/${E1}/7`]);
  assert.equal(r.opVerdicts.find((v) => v.type === 'claim')!.verdict, 'unfolded');
  assert.deepEqual(r.state.claims, {});
  // A release folded without inputs leaves claims untouched (claims deep-equals prev.claims), with no own rejection.
  const res = spyResolver();
  const held = (await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res)).state;
  const cid = (claimObj(7) as { claim_id: string }).claim_id;
  assert.equal(held.claims[cid]?.state, 'HELD');
  const r2 = (await foldC(held, draft(W(P1, E1, 11), [line(releaseObj(9, cid)), line(claimObj(10, { claim_id: cid, ranges: [[5, 6]] }))]), P1, null));
  assert.deepEqual(r2.state.claims, held.claims, 'no claim effect without inputs');
  assert.deepEqual(r2.ownRejections, []);
  assert.deepEqual(r2.opVerdicts.map((v) => [v.type, v.verdict]), [['release', 'unfolded'], ['claim', 'unfolded']]);
  // With inputs the same lines are effective (the verdict is the fold's, V-01).
  const r3 = (await foldC(held, draft(W(P1, E1, 11), [line(releaseObj(9, cid)), line(claimObj(10, { claim_id: cid, ranges: [[5, 6]] }))]), P1, res));
  assert.deepEqual(r3.opVerdicts.map((v) => [v.type, v.verdict]), [['release', 'effective'], ['claim', 'effective']]);
});

test('a release of the held claim removes the record; a release of a never-seen id is a no-op for the writer', T10, async () => {
  const res = spyResolver();
  const s = await genesis(res);
  const cid = (claimObj(7) as { claim_id: string }).claim_id;
  const s1 = (await foldC(s, draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res)).state;
  const r = (await foldC(s1, draft(W(P1, E1, 10), [line(releaseObj(9, cid))]), P1, res));
  assert.deepEqual(r.ownRejections, []);
  const rec = r.state.claims[cid] as ClaimRec;
  assert.equal(rec.state, 'RELEASED', 'the record releases (PRO-06: the record stays, terminal)');
  assert.equal(rec.release_reason, 'explicit');
  assert.equal(rec.terminal_height, r.state.height);
  // 02 §3.3 release row: "if none qualify, the op is a no-op" — a deterministic no-op of its writer's (an own-op
  // rejection 'type', verdict rejected), plan row "R([P2's HELD], 'explicit') by P1 → no-op and P1's own rejection 'type'".
  const r2 = (await foldC(r.state, draft(W(P1, E1, 12), [line(releaseObj(11, 'zzzzzzzzzzzzzzzz'))]), P1, res));
  assert.deepEqual(r2.ownRejections.map((x) => [x.type, x.reason]), [['release', 'type']], 'no listed id qualifies: a no-op');
  assert.deepEqual(r2.opVerdicts.map((v) => [v.verdict, v.reason]), [['rejected', 'type']]);
  assert.deepEqual(r2.landedOwnOpIds, []);
  assert.equal((r2.state.claims[cid] as ClaimRec).state, 'RELEASED', 'a never-seen id releases nothing');
  // A RELEASED record does not qualify either; `claim_ids: []` parses and folds the same no-op.
  const r3 = (await foldC(r.state, draft(W(P1, E1, 12), [line(releaseObj(11, cid))]), P1, res));
  assert.deepEqual(r3.ownRejections.map((x) => [x.type, x.reason]), [['release', 'type']]);
  const r4 = (await foldC(r.state, draft(W(P1, E1, 12), [line({ ...releaseObj(11, cid), claim_ids: [] })]), P1, res));
  assert.deepEqual(r4.ownRejections.map((x) => [x.type, x.reason]), [['release', 'type']]);
  // One qualifying id among others is enough: the op is effective and the others are skipped individually.
  const s5 = (await foldC(r.state, draft(W(P1, E1, 24), [line(claimObj(23))]), P1, res)).state;
  const held = (claimObj(23) as { claim_id: string }).claim_id;
  const r5 = (await foldC(s5, draft(W(P1, E1, 26), [line({ ...releaseObj(25, held), claim_ids: ['zzzzzzzzzzzzzzzz', held, cid] })]), P1, res));
  assert.deepEqual(r5.ownRejections, []);
  assert.equal(r5.opVerdicts[0]!.verdict, 'effective');
  assert.equal((r5.state.claims[held] as ClaimRec).state, 'RELEASED');
});

test('a re-claim of the same claim_id and holder seat re-lands the record (R4-25)', T10, async () => {
  const res = spyResolver();
  const s1 = (await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res)).state;
  const cid = (claimObj(7) as { claim_id: string }).claim_id;
  // A re-claim is of a RELEASED (or STALE) record (02 §3.3 claim row); the same op on a HELD record is a re-anchor,
  // which keeps op_id (02-protocol.md:212; F4-15, the re-anchor cell below and test/unit/fold.hostile.test.ts).
  const s2 = (await foldC(s1, draft(W(P1, E1, 10), [line(releaseObj(9, cid))]), P1, res)).state;
  assert.equal((s2.claims[cid] as ClaimRec).state, 'RELEASED');
  const r = (await foldC(s2, draft(W(P1, E1, 12), [line(claimObj(11, { claim_id: cid }))]), P1, res));
  assert.deepEqual(r.ownRejections, []);
  assert.equal(Object.keys(r.state.claims).length, 1, 'still one record');
  assert.equal((r.state.claims[cid] as ClaimRec).state, 'HELD');
  assert.equal((r.state.claims[cid] as ClaimRec).op_id, `${P1}/${E1}/11`, 'the re-claim re-lands');
  const rel = r.state.claims[cid] as ClaimRec;
  assert.equal(rel.release_reason, undefined);
  assert.equal(rel.terminal_height, undefined);
});

test('a claim op whose holder seat is ended (a seat_end of this commit) is rejected with validator (R4-29)', T10, async () => {
  const res = spyResolver();
  const s = await genesis(res);
  const r = (await foldC(s, draft(W(P1, E1, 10), [line(seatEndObj(P1, E1, 6)), line(claimObj(9))]), P1, res));
  assert.equal(r.ownRejections.length, 1);
  assert.equal(r.ownRejections[0]!.reason, 'type');
  assert.equal((r.ownRejections[0] as { claimReason?: string }).claimReason, 'validator', 'the claimReason names the PRO-17 row');
});

test('a claim op on a seat that was never started is rejected with validator', T10, async () => {
  const res = spyResolver();
  const s = await genesis(res);
  const r = (await foldC(s, draft(W(P1, E1, 6), [line(claimObj(5, {}, { peer: P1, seat: 'ff'.repeat(16) }))]), P1, res));
  assert.equal(r.ownRejections.length, 1);
  assert.equal(r.ownRejections[0]!.reason, 'type');
  assert.equal((r.ownRejections[0] as { claimReason?: string }).claimReason, 'validator', 'the claimReason names the PRO-17 row');
});

test('a teammate claim of the same claim_id is a no-op for its writer and never re-adds (PRO-06, R2-L18)', T10, async () => {
  const res = spyResolver();
  const s1 = (await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res)).state;
  const cid = (claimObj(7) as { claim_id: string }).claim_id;
  const r = (await foldC(s1, draft(W(P2, E2, 6), [line(joinObj(P2, E2, 1)), line(seatStartObj(P2, E2, 4, SEAT)), line(claimObj(5, { claim_id: cid }, { peer: P2, seat: SEAT, epoch: E2 }))]), P2, res));
  // The no-op is told to its writer (plan PRO-17 row "a claim_id whose record belongs to P2/T1 → 'validator'"; F4-16):
  // P2 folding its own commit sees the claim_invalid rejection, never a landed op.
  assert.deepEqual(r.ownRejections.map((x) => [x.type, (x as { claimId?: string }).claimId, (x as { claimReason?: string }).claimReason]), [['claim', cid, 'validator']]);
  assert.ok(!r.landedOwnOpIds.includes(`${P2}/${E2}/5`), 'not landed');
  const rec = Object.values(r.state.claims)[0]!;
  assert.deepEqual(rec.holder, { peer: P1, epoch: E1, seat: SEAT, agent: 'main' }, 'the first holder keeps the record');
});

test('the spy property: over 300 seeded commits foldCommit reads only keys claimFoldNeeds(prev, c) names (R4-26, plan :2221)', T10, async () => {
  // The spy throws on any tree entry, tombstone anchor or pair answer outside the needs; its answers are seeded.
  const rnd = seededRandom('fold-claim-spy');
  const u = (n: number): number => rnd.bytes(1)[0]! % n;
  const T2 = '33333333333333333333333333333333';
  const seats: Array<{ peer: string; epoch: string; seat: string }> = [
    { peer: P1, epoch: E1, seat: SEAT }, { peer: P1, epoch: E1, seat: 'ff'.repeat(16) }, { peer: P2, epoch: E2, seat: T2 },
  ];
  const paths = ['src/a.ts', 'src/b.ts'];
  const anchors = [A, 'd'.repeat(40), 'e'.repeat(40)];
  const ids = ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc', 'dddddddddddddddd', 'eeeeeeeeeeeeeeee'];
  const res = spyResolver([[A, 'src/a.ts'], ['d'.repeat(40), 'src/a.ts'], ['d'.repeat(40), 'src/b.ts']], {
    anchors: { ['d'.repeat(40)]: ['src/a.ts', 'src/b.ts'], ['e'.repeat(40)]: [] },
    answer: () => u(2) === 0,
  });
  let s = (await foldC(s0(), draft(W(P1, E1, 4), [line(joinObj(P1, E1, 1)), line(seatStartObj(P1, E1, 2)), line(seatStartObj(P1, E1, 3, 'ff'.repeat(16)))]), P1, res)).state;
  s = (await foldC(s, draft(W(P2, E2, 3), [line(joinObj(P2, E2, 1)), line(seatStartObj(P2, E2, 2, T2))]), P1, res)).state;
  const seq = new Map<string, number>([[P1, 4], [P2, 3]]);
  let folded = 0;
  for (let k = 0; k < 300; k++) {
    const writer = u(3) === 0 ? P2 : P1;
    const epoch = writer === P1 ? E1 : E2;
    let n = seq.get(writer)!;
    const lines: string[] = [];
    for (let j = 0, m = 1 + u(4); j < m; j++) {
      n += 1;
      const h = seats[u(3)]!;
      if (u(4) === 0) {
        lines.push(line({ id: `${writer}/${epoch}/${n}`, type: 'release', claim_ids: [ids[u(5)]!], reason: 'explicit' }));
        continue;
      }
      const lo = 1 + u(20);
      const absent = u(6) === 0;
      const tombs = Array.from({ length: absent ? 1 + u(2) : u(2) }, () => ({ anchor: anchors[u(3)]!, ranges: [[1 + u(5), 6 + u(5)]] }));
      lines.push(line(claimObj(n, {
        id: `${writer}/${epoch}/${n}`, claim_id: ids[u(5)]!, path: paths[u(2)]!, anchor: u(5) === 0 ? anchors[1 + u(2)]! : A,
        base_blob: absent ? null : u(5) === 0 ? 'c'.repeat(40) : B, ranges: absent ? [] : [[lo, lo + u(10)]], tombstones: tombs,
        granularity: u(8) === 0 ? 'file' : 'block', cs_id: `${h.seat}/3`,
      }, { peer: u(8) === 0 ? h.peer : writer, seat: h.seat, epoch })));
    }
    seq.set(writer, n + 1);
    const before = res.calls.length;
    const r = await foldC(s, draft(W(writer, epoch, n + 1), lines), P1, res);
    assert.equal(res.calls.length, before + 1, 'one resolve per commit');
    s = r.state;
    folded += Object.values(s.claims).filter((c) => c.state === 'HELD').length > 0 ? 1 : 0;
  }
  assert.ok(folded > 0, 'some claims landed (the walk exercised the claim rows)');
});

test('a re-anchor (same id, same holder seat, HELD) replaces the op fields and keeps the record (R2-L04, T-PRO-02)', T10, async () => {
  const res = spyResolver();
  const s1 = (await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res)).state;
  const cid = (claimObj(7) as { claim_id: string }).claim_id;
  const r = (await foldC(s1, draft(W(P1, E1, 10), [line(claimObj(9, { claim_id: cid, ranges: [[3, 4]] }))]), P1, res));
  assert.deepEqual(r.ownRejections, [], 'the re-anchor folds valid');
  const rec = r.state.claims[cid] as ClaimRec;
  assert.equal(rec.state, 'HELD');
  assert.equal(rec.path, 'src/a.ts');
  assert.deepEqual(rec.ranges, [[3, 4]], 'the op fields are replaced');
});

// ---- review round 1: the new PRO-17 validity rows, the slot lifecycle and the epoch-drift release skip ------------

test('PRO-17 base_blob row: a path present in the anchor tree with a wrong base_blob is base_blob-invalid (R1-089)', T10, async () => {
  const res = spyResolver();
  const s = await genesis(res);
  const r = (await foldC(s, draft(W(P1, E1, 8), [line(claimObj(7, { base_blob: 'c'.repeat(40) }))]), P1, res));
  assert.equal(r.ownRejections.length, 1);
  assert.equal((r.ownRejections[0] as { claimReason?: string }).claimReason, 'base_blob', 'the claimReason names the base_blob row');
  assert.deepEqual(r.state.claims, {}, 'the state is unchanged');
});

test('PRO-17 absent-path row: a non-null base_blob whose path is absent from the anchor tree is base_blob-invalid (R1-089)', T10, async () => {
  const res = spyResolver([]);
  const s = await genesis(res);
  const r = (await foldC(s, draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res));
  assert.equal(r.ownRejections.length, 1);
  assert.equal((r.ownRejections[0] as { claimReason?: string }).claimReason, 'base_blob', 'the path is absent and the op is not the absent-path form');
  assert.deepEqual(r.state.claims, {}, 'the state is unchanged');
});

test('PRO-17 base_blob row: a valid op keeps its non-null base_blob equal to the tree blob (R1-089)', T10, async () => {
  const res = spyResolver();
  const s = await genesis(res);
  const r = (await foldC(s, draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res));
  assert.deepEqual(r.ownRejections, [], 'base_blob equals the tree blob (the spy entries map B)');
  const rec = Object.values(r.state.claims)[0] as ClaimRec;
  assert.equal(rec.state, 'HELD');
});

test('PRO-17 tombstone-anchor row: a tombstone whose anchor tree lacks the op path is validator-invalid (R1-089)', T10, async () => {
  const res = spyResolver();
  const s = await genesis(res);
  const tomb = { anchor: 'c'.repeat(40), ranges: [[10, 20]] as Array<[number, number]> };
  const r = (await foldC(s, draft(W(P1, E1, 8), [line(claimObj(7, { tombstones: [tomb] }))]), P1, res));
  assert.equal(r.ownRejections.length, 1);
  assert.equal((r.ownRejections[0] as { claimReason?: string }).claimReason, 'validator', 'the tombstone anchor tree was not prefetched with the path');
  assert.deepEqual(r.state.claims, {}, 'the state is unchanged');
});

test('interleaved folds: a resolver for another commit running between resolve and foldCommit never changes the verdict (INV-REG-FOLD, F4-13)', T10, async () => {
  // P2/T2 holds a claim on src/a.ts; P1's overlapping claim (answer: overlap) must fold claim_overlap whatever
  // other resolver ran in between (a second Folder, the SIM oracle's Folder, another peer of the same process).
  const T2 = '33333333333333333333333333333333';
  const overlapAll = spyResolver([[A, 'src/a.ts']], { answer: () => true });
  let s = await genesis(overlapAll);
  s = (await foldC(s, draft(W(P2, E2, 3), [line(joinObj(P2, E2, 1)), line(seatStartObj(P2, E2, 2, T2))]), P1, overlapAll)).state;
  s = (await foldC(s, draft(W(P2, E2, 5), [line(claimObj(4, {}, { peer: P2, seat: T2, epoch: E2 }))]), P1, overlapAll)).state;
  const mine = draft(W(P1, E1, 8), [line(claimObj(7))]);
  const inputs = await overlapAll.resolve(s, mine);
  // Another resolver (other state, other commit) runs before this fold.
  await spyResolver().resolve(initialFoldState(PROTOCOL), draft(W(P2, E2, 9), [line(claimObj(8, {}, { peer: P2, seat: T2, epoch: E2 }))]));
  await spyResolver().resolve(s, draft(W(P2, E2, 9), [line(claimObj(8, { ranges: [[40, 41]] }, { peer: P2, seat: T2, epoch: E2 }))]));
  const r = foldCommit(s, mine, P1, inputs);
  assert.deepEqual(r.ownRejections.map((x) => (x as { claimReason?: string }).claimReason), ['claim_overlap']);
  assert.deepEqual(foldCommit(s, mine, P1, inputs), r, 'the same (prev, c, inputs) folds the same');
});

test('release epoch drift: a release written by an older epoch of the holder peer skips the record (PRO-30)', T10, async () => {
  const res = spyResolver();
  const s1 = (await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res)).state;
  const cid = (claimObj(7) as { claim_id: string }).claim_id;
  const E0 = '0fedcba9876543210fedcba987654321';
  // A join that makes E0 a retired epoch of P1, then a release written with (P1, E0).
  const s2 = (await foldC(s1, draft(W(P1, E1, 10), [line(joinObj(P1, E1, 9))]), P1, res)).state;
  const r = (await foldC(s2, draft({ peer: P1, epoch: E0, seq: 12 }, [line(releaseObj(11, cid))]), P1, res));
  assert.equal((r.state.claims[cid] as ClaimRec).state, 'HELD', 'the older-epoch release is skipped');
});

test('release forged holder: a teammate writer releasing P1 claim ids is a per-id no-op (PRO-06, PRO-30)', T10, async () => {
  const res = spyResolver();
  const s1 = (await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res)).state;
  const cid = (claimObj(7) as { claim_id: string }).claim_id;
  const s2 = (await foldC(s1, draft(W(P2, E2, 6), [line(joinObj(P2, E2, 1))]), P1, res)).state;
  const r = (await foldC(s2, draft(W(P2, E2, 8), [line(releaseObj(7, cid))]), P1, res));
  assert.equal((r.state.claims[cid] as ClaimRec).state, 'HELD', 'P2 never releases P1 claims');
});

test('release terminal: a RELEASED record is never re-released (its terminal_height stays the first one)', T10, async () => {
  const res = spyResolver();
  const s1 = (await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7))]), P1, res)).state;
  const cid = (claimObj(7) as { claim_id: string }).claim_id;
  const s2 = (await foldC(s1, draft(W(P1, E1, 10), [line(releaseObj(9, cid))]), P1, res)).state;
  assert.equal((s2.claims[cid] as ClaimRec).terminal_height, 3, 'released at the second fold height');
  const r = (await foldC(s2, draft(W(P1, E1, 12), [line(releaseObj(11, cid))]), P1, res));
  assert.equal((r.state.claims[cid] as ClaimRec).terminal_height, 3, 'the later release is a no-op on the record');
});
test('parseFold reads typed claims and refuses a malformed claim entry (plan parseFold row; F4-19)', T10, async () => {
  const res = spyResolver();
  const s1 = (await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7)), line(claimObj(6, { claim_id: 'cbbbbbbbbbbbbbb6', ranges: [[5, 6]] }))].reverse()), P1, res)).state;
  const ids = Object.keys(s1.claims).sort();
  assert.equal(ids.length, 2);
  const s: FoldState = structuredClone(s1);
  const [h, r] = [s.claims[ids[0]!]!, s.claims[ids[1]!]!];
  h.grant = { req_id: '01ARZ3NDEKTSV4RRFFQ69G5FAV', grantee: { peer: P2, epoch: E2, seat: SEAT }, cs_id: `${SEAT}/3`, since_height: 2 };
  h.reserved_for_req = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
  r.state = 'RELEASED';
  r.release_reason = 'explicit';
  r.terminal_height = 2;
  const stale = structuredClone(h);
  delete stale.grant;
  delete stale.reserved_for_req;
  stale.state = 'STALE';
  s.claims['dddddddddddddddd'] = stale;
  s.record_count = 3;
  assert.notEqual(parseFold(serializeFold(s)), null, 'the unedited state parses (each refusal below is the edit\'s)');

  const bad = (edit: (c: Record<string, unknown>) => void, which = ids[0]!): FoldState | null => {
    const v = JSON.parse(serializeFold(s).toString('utf8')) as { claims: Record<string, Record<string, unknown>> };
    edit(v.claims[which]!);
    return parseFold(Buffer.from(JSON.stringify(v), 'utf8'));
  };
  assert.equal(bad((c) => { c['state'] = 'TENTATIVE'; }), null, 'state TENTATIVE');
  assert.equal(bad((c) => { c['text'] = 'x'; }), null, 'an extra key');
  assert.equal(bad((c) => { c['terminal_height'] = 2.5; }, ids[1]!), null, 'a non-integer terminal_height');
  assert.equal(bad((c) => { c['terminal_height'] = 2; }), null, 'terminal_height on a HELD record');
  assert.equal(bad((c) => { delete (c['holder'] as Record<string, unknown>)['epoch']; }), null, 'a holder without epoch');
  assert.equal(bad((c) => { (c['holder'] as Record<string, unknown>)['x'] = 'y'; }), null, 'a holder with an extra key');
  assert.equal(bad((c) => { (c['label'] as Record<string, unknown>)['qualname'] = 7; }), null, 'a non-string label field');
  assert.equal(bad((c) => { delete (c['label'] as Record<string, unknown>)['disc']; }), null, 'a label without disc');
  assert.equal(bad((c) => { (c['label'] as Record<string, unknown>)['blob'] = 'x'; }), null, 'a label with an extra key');
  assert.equal(bad((c) => { c['tombstones'] = [{ anchor: A, ranges: [[1, 2]], text: 'x' }]; }), null, 'a tombstone with an extra key');
  assert.equal(bad((c) => { (c['grant'] as Record<string, unknown>)['note'] = 'x'; }), null, 'a grant with an extra key');
  assert.equal(bad((c) => { c['reserved_for_req'] = 'r1'; }), null, 'a reserved_for_req that is no ULID');
  assert.deepEqual(parseFold(serializeFold(s)), s, 'HELD (granted, reserved), STALE and RELEASED round-trip');
  // A rejoin of an absent epoch releases its STALE claims with no release_reason (plan Notes): that shape too.
  const s4: FoldState = structuredClone(s);
  const quiet = structuredClone(r);
  delete quiet.release_reason;
  s4.claims['eeeeeeeeeeeeeeee'] = quiet;
  s4.record_count = 4;
  assert.deepEqual(parseFold(serializeFold(s4)), s4, 'a RELEASED record without release_reason round-trips');
  // Fix round 1 (SPEC I-4, C4-22 carry m4): release_reason is one of the six op reasons or the fold-derived 'superseded'.
  assert.equal(bad((c) => { c['release_reason'] = 'bogus'; }, ids[1]!), null, "release_reason 'bogus' is refused");
  const sup: FoldState = structuredClone(s);
  sup.claims[ids[1]!]!.release_reason = 'superseded';
  assert.deepEqual(parseFold(serializeFold(sup)), sup, "release_reason 'superseded' is accepted");
});

test('round 1 M-2: every state the fold produces round-trips through parseFold — a claim with regionSpec \'\' included', T10, async () => {
  // parseOpLine admits any string regionSpec (the fold never reads it, REG-04); the checkpoint reader must take back
  // every record the fold can write, or every later checkpoint is refused while the record lives (joiners refold
  // from genesis).
  const res = spyResolver();
  const r = await foldC(await genesis(res), draft(W(P1, E1, 8), [line(claimObj(7, { regionSpec: '' }))]), P1, res);
  assert.deepEqual(r.ownRejections, []);
  const rec = Object.values(r.state.claims)[0]!;
  assert.equal(rec.regionSpec, '');
  assert.deepEqual(parseFold(serializeFold(r.state)), r.state);
});

// ---- Task 8's gap, completed by Task 11 (plan lines 2222–2223): Folder.takeClaimRejections and Folder.claimOrder.
// Folder reads a real board chain, so these run on the foldBoard generator's imports (the file's other tests are
// pure foldCommit forms — the comment above stays right for them). ----
import { Folder } from '../../src/board/fold.js';
import { GitRepo } from '../../src/git/repo.js';
import { generateBoard, importBoard, foldAll, honestCheckpoints, genDraft } from '../helpers/foldBoard.js';
import { unitService } from '../helpers/regionUnitService.js';
import { fixtureContext, makeRepoFixture } from '../helpers/repoFixture.js';
import { claimInputsResolver } from '../../src/claims/foldInputs.js';
import type { GitRunner } from '../../src/git/runner.js';

const T11 = { timeout: 10 * 60_000 };

/** A claim op line of P1/SEAT at seq with a fresh claim id (R4-24's base32 shape, distinct per n). */
function claimLine(p: { id: string; epoch: string }, seq: number, n: number, csId = `${SEAT}/1`): string {
  const cid = `c${n.toString(36).padStart(2, '0')}${'b'.repeat(13)}q`;
  return line({
    id: `${p.id}/${p.epoch}/${seq}`, type: 'claim', claim_id: cid, path: 'src/a.ts', anchor: A, base_blob: B,
    ranges: [[1, 2]], tombstones: [], granularity: 'block',
    label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' },
    regionSpec: 'rs-1', cs_id: csId, holder: { peer: p.id, seat: SEAT, agent: 'main' },
  });
}

/** The generator's genesis keeps height 0; this board's heights 1..3 become one peer's join/seat_start and its
 *  two base_blob-invalid claims (the live tree's entry blob is B, the ops say C), and height 12..20 ride the
 *  same peer's epoch so the claim rows land (importBoard's live tree is A: the resolver resolves (A, src/a.ts) → B). */
/** The generator's height-0 genesis stays; heights 1..2 become one peer's join + seat_start; heights 12, 15 and
 *  20 carry that peer's claim, re-anchor and release+re-claim. Every other op line of the same (peer, epoch) is
 *  removed (step 3b refuses an op whose id seq is at or below the recorded last_seq, so the generator's own ops
 *  of that epoch at the intervening heights would make the spliced rows 'generic'), and its emptied commits
 *  become writerless. The real claimInputsResolver (a unitService RegionService over the fixture's repo) answers
 *  the overlap pairs. */
async function spliceClaimBoard(gen: ReturnType<typeof generateBoard>, cid: string, seq: { join: number; claim: number; reanchor: number; release: number; reclaim: number }, o: { wrongBase?: boolean; path: string; blob: string; anchor?: string } = { path: 'src/a.ts', blob: B }): Promise<{ p: { id: string; epoch: string } }> {
  const wrongBase = o.wrongBase === true;
  const claimPath = o.path;
  const claimBlob = o.blob;
  const h12 = gen.commits[12]!.writer!;
  const p = { id: h12.peer, epoch: h12.epoch };
  const claimAt = (sq: number): string => line({
    id: `${p.id}/${p.epoch}/${sq}`, type: 'claim', claim_id: cid, path: claimPath, anchor: o.anchor ?? A, base_blob: wrongBase ? 'c'.repeat(40) : claimBlob,
    ranges: [[1, 2]], tombstones: [], granularity: 'block',
    label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' },
    regionSpec: 'rs-1', cs_id: `${SEAT}/1`, holder: { peer: p.id, seat: SEAT, agent: 'main' },
  });
  const keep = new Set([2, 12, 15, 20]);
  for (const [h, c] of gen.commits.entries()) {
    if (keep.has(h)) continue;
    const w = c.writer;
    c.lines = c.lines.filter((l) => {
      if (w === null || w.peer !== p.id || !l.startsWith('{')) return true;
      let o: { id?: string };
      try { o = JSON.parse(l) as { id?: string }; } catch { return true; }
      return !(typeof o.id === 'string' && o.id.startsWith(`${p.id}/${p.epoch}/`));
    });
    if (c.lines.length === 0) c.writer = null;
  }
  gen.commits[2]!.lines = [
    line(joinObj(p.id, p.epoch, seq.join)),
    line(seatStartObj(p.id, p.epoch, seq.join + 2)),
  ];
  gen.commits[2]!.writer = { peer: p.id, epoch: p.epoch, seq: seq.join + 3 };
  gen.commits[12]!.lines = [claimAt(seq.claim)];
  gen.commits[12]!.writer = { peer: p.id, epoch: p.epoch, seq: seq.claim + 2 };
  gen.commits[15]!.lines = [claimAt(seq.reanchor)];
  gen.commits[15]!.writer = { peer: p.id, epoch: p.epoch, seq: seq.reanchor + 2 };
  gen.commits[20]!.lines = [line({ id: `${p.id}/${p.epoch}/${seq.release}`, type: 'release', claim_ids: [cid], reason: 'explicit' }), claimAt(seq.reclaim)];
  gen.commits[20]!.writer = { peer: p.id, epoch: p.epoch, seq: seq.reclaim + 2 };
  return { p };
}

test('Folder.takeClaimRejections drains own claim rejections oldest first; FoldOutcome.ownRejections keeps them too (R4-28, A-04, B2-04)', T11, async () => {
  const f = await makeRepoFixture('fold-claim-rejections');
  try {
    const gen = generateBoard('fold-claim-rejections', 24);
    // Two distinct claim ids, both base_blob-invalid (REG-08's row: the live tree's entry blob is B, the ops
    // say C) at heights 12 and 15: two claim_invalid rejections with no pair answer needed.
    await spliceClaimBoard(gen, 'cbbbbbbbbbbbbbbq', { join: 1, claim: 5, reanchor: 8, release: 11, reclaim: 12 }, { wrongBase: true, path: 'README.md', blob: B });
    await spliceClaimBoard(gen, 'crrrrrrrrrrrrrrq', { join: 1, claim: 5, reanchor: 8, release: 11, reclaim: 12 }, { wrongBase: true, path: 'README.md', blob: B });
    const repo = new GitRepo(f.runner, f.paths, fixtureContext);
    const states = foldAll(gen, gen.commits[12]!.writer!.peer, A as Oid);
    const { oids } = await importBoard(repo, 'refs/cowork-test/fcr', gen, honestCheckpoints(states));
    const folder = new Folder(repo, gen.commits[12]!.writer!.peer);
    const out = await folder.foldTo(oids[oids.length - 1]!, null, 'rs-1');
    const rejections = out.ownRejections.filter((r) => r.type === 'claim');
    assert.ok(rejections.length >= 2, `two own claim rejections folded (got ${rejections.length}: ${JSON.stringify(out.ownRejections)})`);
    const drained = folder.takeClaimRejections();
    assert.deepEqual(drained.map((r) => r.opId), rejections.map((r) => r.opId), 'oldest first, in fold order');
    assert.deepEqual(folder.takeClaimRejections(), [], 'then []');
    // Non-claim rejections are untouched by the claim drain: takeHoldRejections still serves its own queue.
    await folder.foldTo(oids[oids.length - 1]!, { board: oids[oids.length - 1]!, state: out.state }, 'rs-1');
  } finally {
    await f.cleanup();
  }
});

/** One peer's rows spliced into a generated board: `rows[h]` (the op lines of height h, from that peer's epoch, each
 *  given its seq) replaces commit h, every other op of that (peer, epoch) is removed and an emptied commit becomes
 *  writerless (the spliceClaimBoard rule above). Returns the peer. */
function spliceRows(gen: ReturnType<typeof generateBoard>, at: number, rows: ReadonlyMap<number, (p: { id: string; epoch: string }) => { lines: string[]; writerSeq: number }>): { id: string; epoch: string } {
  const w = gen.commits[at]!.writer!;
  const p = { id: w.peer, epoch: w.epoch };
  for (const [h, c] of gen.commits.entries()) {
    if (rows.has(h)) continue;
    const cw = c.writer;
    c.lines = c.lines.filter((l) => {
      if (cw === null || cw.peer !== p.id || !l.startsWith('{')) return true;
      let o: { id?: string };
      try { o = JSON.parse(l) as { id?: string }; } catch { return true; }
      return !(typeof o.id === 'string' && o.id.startsWith(`${p.id}/${p.epoch}/`));
    });
    if (c.lines.length === 0) c.writer = null;
  }
  for (const [h, f] of rows) {
    const r = f(p);
    gen.commits[h]!.lines = r.lines;
    gen.commits[h]!.writer = { peer: p.id, epoch: p.epoch, seq: r.writerSeq };
  }
  return p;
}

/** The fold from genesis with resolver inputs the spy builds: (live, README.md) → blob, every pair answering no overlap. */
function foldAllWithClaims(gen: ReturnType<typeof generateBoard>, self: string, live: Oid, blob: Oid): FoldState[] {
  const states: FoldState[] = [];
  let s = initialFoldState(gen.protocol);
  for (const c of gen.commits) {
    const d = genDraft(gen, c, live);
    const needs = claimFoldNeeds(s, d);
    const entries = new Map(needs.trees.filter(([t, p]) => t === live && p === 'README.md').map(([t, p]) => [`${t}:${p}`, { blob, mode: '100644' }]));
    s = foldCommit(s, d, self, { entries, lines: new Map(), anchors: new Map(), answers: needs.pairs.map(() => false) }).state;
    states.push(s);
  }
  return states;
}

test('claimOrder: the op that last made the record HELD; a re-anchor keeps it (R4-29, contract addition 5, plan :2223)', T11, async () => {
  const f = await makeRepoFixture('fold-claim-order');
  const repo = new GitRepo(f.runner, f.paths, fixtureContext);
  const svc = await unitService({ repo });
  try {
    const blob = await repo.hashBytes(Buffer.from('# board fixture\n', 'utf8'), false);   // importBoard's live README.md
    const cid = 'cbbbbbbbbbbbbbbq';
    // The live commit L0 is the carrying commits' live code: probe it with a throwaway import of the same board.
    const probeGen = generateBoard('fold-claim-order', 24);
    const probe = await importBoard(repo, 'refs/cowork-test/fco-probe', probeGen, honestCheckpoints(foldAll(probeGen, probeGen.peers[0]!, A as Oid)));
    const live = probe.L0;
    const claimAt = (p: { id: string; epoch: string }, sq: number, ranges: Array<[number, number]>, csN: number): string => line({
      id: `${p.id}/${p.epoch}/${sq}`, type: 'claim', claim_id: cid, path: 'README.md', anchor: live, base_blob: blob,
      ranges, tombstones: [], granularity: 'block', label: { kind: 'block', qualname: '', simple: '', type: '', disc: '' },
      regionSpec: 'rs-1', cs_id: `${SEAT}/${csN}`, holder: { peer: p.id, seat: SEAT, agent: 'main' },
    });
    const note = (p: { id: string; epoch: string }, sq: number): string => line({ id: `${p.id}/${p.epoch}/${sq}`, type: 'note', target: null, text: 'n' });
    const gen = generateBoard('fold-claim-order', 24);
    const p = spliceRows(gen, 12, new Map([
      [2, (q) => ({ lines: [line(joinObj(q.id, q.epoch, 1)), line(seatStartObj(q.id, q.epoch, 3))], writerSeq: 4 })],
      // A new claim at height 12, line 3 (three of the writer's notes before it).
      [12, (q) => ({ lines: [note(q, 5), note(q, 6), note(q, 7), claimAt(q, 8, [[1, 1]], 1)], writerSeq: 9 })],
      // Its re-anchor at (15, 0).
      [15, (q) => ({ lines: [claimAt(q, 10, [[1, 1]], 2)], writerSeq: 11 })],
      // A release, then a re-claim at (20, 1).
      [20, (q) => ({ lines: [line({ id: `${q.id}/${q.epoch}/12`, type: 'release', claim_ids: [cid], reason: 'explicit' }), claimAt(q, 13, [[1, 1]], 3)], writerSeq: 14 })],
    ]));
    const { oids } = await importBoard(repo, 'refs/cowork-test/fco', gen, honestCheckpoints(foldAll(gen, p.id, live)));
    const orderAt = async (h: number): Promise<ReturnType<Folder['claimOrder']>> => {
      const folder = new Folder(repo, p.id);
      folder.claimInputsResolver = claimInputsResolver(repo, svc.s);
      const out = await folder.foldTo(oids[h]!, null, 'rs-1');
      assert.deepEqual(out.ownRejections.filter((x) => x.type === 'claim'), [], `no claim rejection up to ${h}`);
      assert.equal(out.state.claims[cid]?.state, 'HELD', `HELD at ${h}`);
      return folder.claimOrder();
    };
    assert.deepEqual(await orderAt(12), new Map([[cid, { height: 12, line: 3 }]]), 'the new claim: (12, 3)');
    assert.deepEqual(await orderAt(15), new Map([[cid, { height: 12, line: 3 }]]), 'the re-anchor at (15, 0) keeps (12, 3)');
    assert.deepEqual(await orderAt(20), new Map([[cid, { height: 20, line: 1 }]]), 'a release then a re-claim at (20, 1)');

    // A Folder starting from the checkpoint at height 256 that holds bbbb… and aaaa…: (256, 0) for aaaa…, (256, 1) for bbbb….
    const big = generateBoard('fold-claim-order-256', 260);
    const two = (q: { id: string; epoch: string }, sq: number, id: string): string => line({
      id: `${q.id}/${q.epoch}/${sq}`, type: 'claim', claim_id: id, path: 'README.md', anchor: live, base_blob: blob,
      ranges: [[1, 1]], tombstones: [], granularity: 'block', label: { kind: 'block', qualname: '', simple: '', type: '', disc: '' },
      regionSpec: 'rs-1', cs_id: `${SEAT}/1`, holder: { peer: q.id, seat: SEAT, agent: 'main' },
    });
    const q = spliceRows(big, 12, new Map([
      [2, (r) => ({ lines: [line(joinObj(r.id, r.epoch, 1)), line(seatStartObj(r.id, r.epoch, 3))], writerSeq: 4 })],
      [12, (r) => ({ lines: [two(r, 5, 'bbbbbbbbbbbbbbbb'), two(r, 6, 'aaaaaaaaaaaaaaaa')], writerSeq: 7 })],
    ]));
    const states = foldAllWithClaims(big, q.id, live, blob);
    assert.deepEqual(Object.keys(states[256]!.claims).sort(), ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb'], 'the checkpoint at 256 holds both');
    const imported = await importBoard(repo, 'refs/cowork-test/fco256', big, honestCheckpoints(states));
    const seeded = new Folder(repo, q.id);
    seeded.claimInputsResolver = claimInputsResolver(repo, svc.s);
    await seeded.foldTo(imported.oids[259]!, null, 'rs-1');
    assert.deepEqual(seeded.claimOrder(), new Map([['aaaaaaaaaaaaaaaa', { height: 256, line: 0 }], ['bbbbbbbbbbbbbbbb', { height: 256, line: 1 }]]));
  } finally {
    await svc.close();
    await f.cleanup();
  }
});

// ---- F4 foldscope (F4-22, F4-23; plan :2209-2221): compaction, the record cap, the seat/epoch/save claim effects,
// fold step 4, the lifecycle table, blocking, and claimFoldNeeds' fixed example and generateClaimBoard property ----
import { applyGrant, claimCreatesRecord, staleClaims } from '../../src/board/fold.js';
import { claimDraft, generateClaimBoard, genClaimInputs } from '../helpers/foldBoard.js';

const P3 = '44444444444444444444444444444444';
const E3 = '55555555555555555555555555555555';
const S2 = 'ff'.repeat(16);
const T1 = '66666666666666666666666666666666';
const U1 = '77777777777777777777777777777777';
const REQ = '01HQZZZZZZZZZZZZZZZZZZZZZR';

/** A claim record of (peer, epoch, seat) on src/a.ts rows `ranges` (the shape applyClaimRow writes). */
function recOf(peer: string, epoch: string, seat: string, state: ClaimRec['state'], o: Partial<ClaimRec> = {}): ClaimRec {
  const r: ClaimRec = {
    path: 'src/a.ts', anchor: A, base_blob: B, ranges: [[1, 2]], tombstones: [], granularity: 'block',
    label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' }, regionSpec: 'rs-1', cs_id: `${seat}/3`,
    holder: { peer, epoch, seat, agent: 'main' }, op_id: `${peer}/${epoch}/2`, state, ...o,
  };
  if (state === 'RELEASED' && r.terminal_height === undefined) r.terminal_height = 40;
  return r;
}

/** P1 (E1: SEAT, S2), P2 (E2: T1) and P3 (E3: U1) active with live seats, at `height`, holding `claims`. */
function stateAt(height: number, claims: Record<string, ClaimRec> = {}): FoldState {
  const s = s0();
  s.height = height;
  const peer = (epoch: string): FoldState['peers'][string] => ({
    epoch, status: 'active', retired_epochs: [], display: 'x', plugin_version: '0', plugin_sha: '', regionSpec: 'rs-1',
    config_fingerprint: { filters: {}, autocrlf: '', eol_attrs: '', git: '2' }, coauthor_optin: false, last_seq: 10, last_height: height - 1,
  });
  s.peers = { [P1]: peer(E1), [P2]: peer(E2), [P3]: peer(E3) };
  for (const k of [`${P1}/${E1}/${SEAT}`, `${P1}/${E1}/${S2}`, `${P2}/${E2}/${T1}`, `${P3}/${E3}/${U1}`]) s.seats[k] = { status: 'live', permission_mode: 'default' };
  s.claims = claims;
  return recount(s);
}
function recount(s: FoldState): FoldState {
  let ended = 0;
  for (const x of Object.values(s.seats)) if (x.status === 'ended') ended++;
  s.record_count = Object.keys(s.claims).length + Object.keys(s.requests).length + Object.keys(s.holds).length + Object.keys(s.events).length + Object.keys(s.notes).length + ended;
  return s;
}
/** An empty commit of P1 at prev.height + 1 (folded with inputs). */
const tick = async (prev: FoldState, seq = 50): Promise<FoldState> => (await foldC(prev, draft(W(P1, E1, seq), []), P1, spyResolver())).state;
/** The fold of prev at height h (prev moved to h − 1). */
async function foldAt(h: number, prev: FoldState): Promise<FoldState> {
  const p = structuredClone(prev);
  p.height = h - 1;
  return tick(p);
}
const id16 = (c: string): string => c.repeat(16);

test('compaction drops RELEASED claims older than two checkpoints and never a HELD or STALE one (R2-L19, PRO-27, B2-03; F4-22)', T10, async () => {
  const K = '88'.repeat(16);   // P2's ended seat, still the holder of a STALE claim
  const s = stateAt(1_023, {
    [id16('a')]: recOf(P1, E1, SEAT, 'RELEASED', { terminal_height: 500 }),
    [id16('b')]: recOf(P1, E1, SEAT, 'RELEASED', { terminal_height: 513, ranges: [[5, 6]] }),
    [id16('c')]: recOf(P1, E1, SEAT, 'HELD', { ranges: [[9, 9]], op_id: `${P1}/${E1}/10` }),
    [id16('d')]: recOf(P2, E2, K, 'STALE', { ranges: [[12, 13]] }),
  });
  s.seats[`${P2}/${E2}/${K}`] = { status: 'ended', permission_mode: 'default', ended_height: 100 };
  recount(s);
  assert.equal(s.record_count, 5);
  const s1024 = await foldAt(1_024, s);
  assert.equal(s1024.claims[id16('a')], undefined, 'RELEASED at 500 is dropped at 1,024 (500 ≤ 512)');
  assert.ok(s1024.claims[id16('b')] !== undefined, 'RELEASED at 513 is kept at 1,024');
  assert.equal(s1024.claims[id16('c')]?.state, 'HELD', 'HELD kept');
  assert.equal(s1024.claims[id16('d')]?.state, 'STALE', 'STALE kept');
  assert.ok(s1024.seats[`${P2}/${E2}/${K}`] !== undefined, 'the ended seat a STALE claim references is kept at 1,024');
  assert.equal(s1024.record_count, 4, 'record_count falls by the dropped count');
  const s1280 = await foldAt(1_280, s1024);
  assert.equal(s1280.claims[id16('b')], undefined, 'RELEASED at 513 is dropped at 1,280 (513 ≤ 768)');
  assert.equal(s1280.claims[id16('c')]?.state, 'HELD');
  assert.equal(s1280.claims[id16('d')]?.state, 'STALE');
  assert.ok(s1280.seats[`${P2}/${E2}/${K}`] !== undefined, 'still referenced at 1,280');
  assert.equal(s1280.record_count, 3);
  // The STALE claim is RELEASED (as the rejoin of its absent epoch does, at 1,300): no non-terminal claim references the
  // seat any more, so the first checkpoint after the release drops it (02-protocol.md:229 "once no non-terminal claim or
  // request references them"); the RELEASED claim itself stays until 1,300 ≤ h − 512 (at 2,048).
  const released = structuredClone(s1280);
  released.claims[id16('d')] = recOf(P2, E2, K, 'RELEASED', { ranges: [[12, 13]], terminal_height: 1_300 });
  delete released.claims[id16('d')]!.release_reason;
  const s1536 = await foldAt(1_536, released);
  assert.equal(s1536.seats[`${P2}/${E2}/${K}`], undefined, 'dropped at the first checkpoint after the claim is RELEASED');
  assert.ok(s1536.claims[id16('d')] !== undefined, 'the RELEASED claim is kept at 1,536');
  const s2048 = await foldAt(2_048, s1536);
  assert.equal(s2048.claims[id16('d')], undefined, 'and compacted at 2,048');
  assert.equal(s2048.claims[id16('c')]?.state, 'HELD', 'a HELD claim is never compacted');
});

test('compaction keeps an ended seat that a HELD claim or a grant still references (PRO-27, 02-protocol.md:229; F4-22)', T10, async () => {
  const J = '99'.repeat(16), G = 'aa'.repeat(16);
  const s = stateAt(1_023, {
    [id16('e')]: recOf(P2, E2, J, 'HELD'),
    [id16('f')]: recOf(P1, E1, SEAT, 'HELD', { ranges: [[30, 31]], grant: { req_id: REQ, grantee: { peer: P3, epoch: E3, seat: G }, cs_id: `${G}/2`, since_height: 900 } }),
  });
  s.seats[`${P2}/${E2}/${J}`] = { status: 'ended', permission_mode: 'default', ended_height: 100 };
  s.seats[`${P3}/${E3}/${G}`] = { status: 'ended', permission_mode: 'default', ended_height: 100 };
  s.seats[`${P1}/${E1}/${'bb'.repeat(16)}`] = { status: 'ended', permission_mode: 'default', ended_height: 100 };
  recount(s);
  const t = await foldAt(1_024, s);
  assert.ok(t.seats[`${P2}/${E2}/${J}`] !== undefined, 'the holder seat of a HELD claim survives compaction');
  assert.ok(t.seats[`${P3}/${E3}/${G}`] !== undefined, 'the grantee seat of a live grant survives compaction');
  assert.equal(t.seats[`${P1}/${E1}/${'bb'.repeat(16)}`], undefined, 'an unreferenced ended seat is dropped');
});

test('claim records count toward the 5,000-record cap (PRO-06, R2-L18, contract addition 2; F4-22)', T10, async () => {
  const res = spyResolver();
  const r0 = id16('r');
  const base = stateAt(999, { [r0]: recOf(P1, E1, SEAT, 'RELEASED', { terminal_height: 900 }) });
  for (let i = 0; i < 4_998; i++) base.events[`EV${String(i).padStart(6, '0')}`] = { kind: 'health', refs: [], reason_code: 'TEST_REASON', op_id: `${P1}/${E1}/1`, height: 990 };
  recount(base);
  assert.equal(base.record_count, 4_999);
  // Explicit claim ids: claimObj's seq-derived id is base32 only for seqs without the digits 0, 1, 8 and 9.
  const k1 = id16('k');
  const s1 = await foldC(base, draft(W(P1, E1, 12), [line(claimObj(11, { claim_id: k1 }))]), P1, res);
  assert.deepEqual(s1.ownRejections, []);
  assert.equal(s1.state.record_count, 5_000, '4,999 records + a new claim');
  const s2 = await foldC(s1.state, draft(W(P1, E1, 14), [line(claimObj(13, { claim_id: id16('m'), ranges: [[20, 21]] }))]), P1, res);
  assert.deepEqual(s2.ownRejections.map((x) => [x.reason, (x as { claimReason?: string }).claimReason]), [['type', 'validator']], 'a further new claim is invalid');
  const s3 = await foldC(s1.state, draft(W(P1, E1, 17), [line(claimObj(15, { claim_id: k1, ranges: [[3, 4]] })), line(claimObj(16, { claim_id: r0, ranges: [[30, 31]] }))]), P1, res);
  assert.deepEqual(s3.ownRejections, [], 'a re-anchor and a re-claim of a non-compacted RELEASED id at 5,000 are valid');
  assert.equal(s3.state.claims[r0]?.state, 'HELD');
  assert.equal(s3.state.record_count, 5_000);
  const held = s1.state;
  const stale = structuredClone(held);
  stale.claims[id16('s')] = recOf(P2, E2, T1, 'STALE');
  assert.equal(claimCreatesRecord(held, id16('n')), true, 'a never-seen id creates a record');
  assert.equal(claimCreatesRecord(held, k1), false, 'HELD');
  assert.equal(claimCreatesRecord(stale, id16('s')), false, 'STALE');
  assert.equal(claimCreatesRecord(held, r0), false, 'a non-compacted RELEASED id');
  // At the cap, a RELEASED record old enough is compacted at the next checkpoint and a new claim lands after it.
  const full = structuredClone(held);
  full.height = 1_023;
  full.claims[r0] = recOf(P1, E1, SEAT, 'RELEASED', { terminal_height: 100 });
  recount(full);
  assert.equal(full.record_count, 5_000);
  const c1024 = await foldC(full, draft(W(P1, E1, 18), [line(claimObj(17, { claim_id: id16('p'), ranges: [[40, 41]] }))]), P1, res);
  assert.deepEqual(c1024.ownRejections.map((x) => (x as { claimReason?: string }).claimReason), ['validator'], 'at 1,024 the cap is reached when the op folds');
  assert.equal(c1024.state.claims[r0], undefined, 'the RELEASED record is compacted at 1,024');
  assert.equal(c1024.state.record_count, 4_999);
  assert.equal(claimCreatesRecord(c1024.state, r0), true, 'a compacted id creates a record again');
  const c1025 = await foldC(c1024.state, draft(W(P1, E1, 20), [line(claimObj(19, { claim_id: id16('p'), ranges: [[40, 41]] }))]), P1, res);
  assert.deepEqual(c1025.ownRejections, [], 'after compaction a new claim is accepted');
  assert.equal(c1025.state.record_count, 5_000);
});

const GRANT = (o: Partial<{ peer: string; epoch: string; seat: string; cs: string }> = {}): NonNullable<ClaimRec['grant']> =>
  ({ req_id: REQ, grantee: { peer: o.peer ?? P2, epoch: o.epoch ?? E2, seat: o.seat ?? T1 }, cs_id: o.cs ?? `${T1}/3`, since_height: 30 });

test('release releases each listed HELD or STALE claim of the writer\'s (peer, epoch) and skips the others (R2-L05, PRO-30; F4-23)', T10, async () => {
  const res = spyResolver();
  const own = id16('a'), ownStale = id16('b'), theirs = id16('c'), unknown = id16('d');
  const s = stateAt(49, {
    [own]: recOf(P1, E1, SEAT, 'HELD', { grant: GRANT() }),
    [ownStale]: recOf(P1, E1, S2, 'STALE', { ranges: [[5, 6]], grant: GRANT({ seat: T1, cs: `${T1}/4` }) }),
    [theirs]: recOf(P2, E2, T1, 'HELD', { ranges: [[9, 9]] }),
  });
  const r = await foldC(s, draft(W(P1, E1, 12), [line({ id: `${P1}/${E1}/11`, type: 'release', claim_ids: [own, ownStale, theirs, unknown], reason: 'explicit' })]), P1, res);
  assert.equal(r.state.height, 50);
  for (const id of [own, ownStale]) {
    assert.equal(r.state.claims[id]!.state, 'RELEASED');
    assert.equal(r.state.claims[id]!.release_reason, 'explicit');
    assert.equal(r.state.claims[id]!.terminal_height, 50);
    assert.equal(r.state.claims[id]!.grant, undefined, 'its grant is deleted (end (d))');
  }
  assert.deepEqual(r.state.claims[theirs], s.claims[theirs], 'P2\'s claim untouched');
  const r2 = await foldC(s, draft(W(P1, E1, 12), [line({ id: `${P1}/${E1}/11`, type: 'release', claim_ids: [theirs], reason: 'explicit' })]), P1, res);
  assert.deepEqual(r2.ownRejections.map((x) => [x.type, x.reason]), [['release', 'type']], 'R([P2\'s HELD]) by P1: a no-op and P1\'s own rejection');
  assert.deepEqual(r2.state.claims, s.claims);
});

test('T-PRO-04: join, leave, seat_end and save claim effects (PRO-20, PRO-23, R2-L06, B2-03; F4-23)', T10, async () => {
  const res = spyResolver();
  const E2b = 'cd'.repeat(16);
  const h1 = id16('a'), h2 = id16('b'), st = id16('c'), p1g = id16('d'), p1t = id16('e');
  const base = (): FoldState => stateAt(59, {
    [h1]: recOf(P2, E2, T1, 'HELD'),
    [h2]: recOf(P2, E2, T1, 'HELD', { ranges: [[5, 6]] }),
    [st]: recOf(P2, E2, T1, 'STALE', { ranges: [[9, 9]] }),
    // P1's claims, granted to P2's seat T1 (old epoch E2) and to P3's U1.
    [p1g]: recOf(P1, E1, SEAT, 'HELD', { ranges: [[20, 21]], grant: GRANT() }),
    [p1t]: recOf(P1, E1, S2, 'HELD', { ranges: [[30, 31]], grant: GRANT({ peer: P3, epoch: E3, seat: U1, cs: `${U1}/2` }) }),
  });
  // P2's join of a new epoch at height 60: every HELD and STALE claim of the old epoch RELEASED superseded, grants to an
  // old-epoch seat end.
  const j = (await foldC(base(), draft(W(P2, E2b, 2), [line(joinObj(P2, E2b, 1))]), P2, res)).state;
  assert.equal(j.height, 60);
  for (const id of [h1, h2, st]) {
    assert.equal(j.claims[id]!.state, 'RELEASED');
    assert.equal(j.claims[id]!.release_reason, 'superseded');
    assert.equal(j.claims[id]!.terminal_height, 60);
  }
  assert.equal(j.claims[p1g]!.grant, undefined, 'the grant to an old-epoch seat ends');
  assert.equal(j.claims[p1g]!.state, 'HELD');
  assert.ok(j.claims[p1t]!.grant !== undefined, 'the grant to P3 stays');
  // A rejoin of P2's absent epoch: its STALE claims RELEASED with no release_reason, its HELD ones unchanged.
  const absent = base();
  absent.peers[P2]!.status = 'absent';
  const rj = (await foldC(absent, draft(W(P2, E2, 12), [line(joinObj(P2, E2, 11))]), P2, res)).state;
  assert.equal(rj.claims[st]!.state, 'RELEASED');
  assert.equal('release_reason' in rj.claims[st]!, false, 'no release_reason');
  assert.equal(rj.claims[st]!.terminal_height, 60);
  assert.equal(rj.claims[h1]!.state, 'HELD');
  assert.equal(rj.claims[h2]!.state, 'HELD');
  // P2's leave: its claims RELEASED stop, grants to its seats end.
  const lv = (await foldC(base(), draft(W(P2, E2, 12), [line({ id: `${P2}/${E2}/11`, type: 'leave' })]), P2, res)).state;
  for (const id of [h1, h2, st]) {
    assert.equal(lv.claims[id]!.state, 'RELEASED');
    assert.equal(lv.claims[id]!.release_reason, 'stop');
  }
  assert.equal(lv.claims[p1g]!.grant, undefined, 'a grant to a seat of the leaving peer ends');
  assert.ok(lv.claims[p1t]!.grant !== undefined);
  // seat_end(T1): T1's claims RELEASED seat_end, grants to T1 end.
  const se = (await foldC(base(), draft(W(P2, E2, 12), [line(seatEndObj(P2, E2, 11, T1))]), P2, res)).state;
  for (const id of [h1, h2]) {
    assert.equal(se.claims[id]!.state, 'RELEASED');
    assert.equal(se.claims[id]!.release_reason, 'seat_end');
    assert.equal(se.claims[id]!.terminal_height, 60);
  }
  assert.equal(se.claims[p1g]!.grant, undefined, 'the grant to T1 ends');
  assert.ok(se.claims[p1t]!.grant !== undefined);
  // P1's save with released_claim_ids [own SEAT HELD, P2's HELD, unknown] → only the first RELEASED save.
  const sv = (await foldC(base(), draft(W(P1, E1, 12), [line({
    id: `${P1}/${E1}/11`, type: 'save', save_commit: 'c'.repeat(40), saved_live: A, chain_base: A, released_claim_ids: [p1g, h1, id16('z')],
  })]), P1, res)).state;
  assert.equal(sv.claims[p1g]!.state, 'RELEASED');
  assert.equal(sv.claims[p1g]!.release_reason, 'save');
  assert.equal(sv.claims[p1g]!.terminal_height, 60);
  assert.equal(sv.claims[p1g]!.grant, undefined, 'a released claim\'s grant ends (d)');
  assert.equal(sv.claims[h1]!.state, 'HELD', 'P2\'s claim is not the saver\'s');
  assert.equal(sv.claims[id16('z')], undefined);
});

test('fold step 4: a closed Cowork-CS trailer by the grantee\'s peer ends the grant (PRO-19 end (a), B2-03; F4-23)', T10, async () => {
  const res = spyResolver();
  const X = id16('x');
  const s = stateAt(80, { [X]: recOf(P1, E1, SEAT, 'HELD', { grant: { req_id: REQ, grantee: { peer: P2, epoch: E2, seat: T1 }, cs_id: `${T1}/3`, since_height: 70 } }) });
  const trailer = (csId: string, state: 'closed' | 'checkpoint'): BoardDraft['cs'][number] => ({ csId, state, seq: 1, origin: 'prompt', checks: 'pass', paths: 1 });
  const by = (peer: string, epoch: string, cs: BoardDraft['cs']): BoardDraft => ({ ...draft(W(peer, epoch, 30), []), cs });
  const landed = (await foldC(s, by(P2, E2, [trailer(`${T1}/3`, 'closed')]), P1, res)).state;
  assert.equal(landed.claims[X]!.grant, undefined, 'the grant ends');
  assert.equal(landed.claims[X]!.state, 'HELD', 'X still HELD');
  for (const [peer, epoch, t] of [[P3, E3, trailer(`${T1}/3`, 'closed')], [P2, E2, trailer(`${T1}/3`, 'checkpoint')], [P2, E2, trailer(`${T1}/4`, 'closed')]] as const) {
    const kept = (await foldC(s, by(peer, epoch, [t]), P1, res)).state;
    assert.deepEqual(kept.claims[X]!.grant, s.claims[X]!.grant, `grant kept (${peer === P3 ? 'P3' : 'P2'}, ${t.state}, ${t.csId})`);
  }
});

test('without inputs the join, leave, seat_end, save and step-4 claim effects are skipped too (R4-26, R4-27, plan :2219; F4-23)', T10, async () => {
  const E2b = 'cd'.repeat(16);
  const s = stateAt(59, {
    [id16('a')]: recOf(P2, E2, T1, 'HELD'),
    [id16('b')]: recOf(P1, E1, SEAT, 'HELD', { ranges: [[20, 21]], grant: GRANT() }),
  });
  const commits: BoardDraft[] = [
    draft(W(P2, E2b, 2), [line(joinObj(P2, E2b, 1))]),
    draft(W(P2, E2, 12), [line({ id: `${P2}/${E2}/11`, type: 'leave' })]),
    draft(W(P2, E2, 12), [line(seatEndObj(P2, E2, 11, T1))]),
    draft(W(P1, E1, 12), [line({ id: `${P1}/${E1}/11`, type: 'save', save_commit: 'c'.repeat(40), saved_live: A, chain_base: A, released_claim_ids: [id16('b')] })]),
    { ...draft(W(P2, E2, 12), []), cs: [{ csId: `${T1}/3`, state: 'closed', seq: 1, origin: 'prompt', checks: 'pass', paths: 1 }] },
  ];
  for (const c of commits) {
    const without = foldCommit(s, c, P1);
    const withIn = await foldC(s, c, P1, spyResolver());
    assert.deepEqual(without.state.claims, s.claims, 'claims deep-equal prev.claims without inputs');
    assert.notDeepEqual(withIn.state.claims, s.claims, 'the same commit changes claims with inputs');
    const strip = (x: FoldState): Record<string, unknown> => ({ ...x, claims: null, record_count: null });
    assert.deepEqual(strip(without.state), strip(withIn.state), 'every non-claim field equals the fold with inputs');
  }
});

test('STALE claims never block; reservations block every seat but their holder; grants do not change blocking (T-PRO-02, R1-099, PRO-17; F4-23)', T10, async () => {
  const overlap = spyResolver([[A, 'src/a.ts']], { answer: () => true });
  const P3claim = (seq: number, id: string): string => line(claimObj(seq, { claim_id: id }, { peer: P3, seat: U1, epoch: E3 }));
  // A P3 claim over P2's STALE claim → HELD.
  const st = stateAt(70, { [id16('s')]: recOf(P2, E2, T1, 'STALE') });
  const r1 = await foldC(st, draft(W(P3, E3, 12), [P3claim(11, id16('n'))]), P3, overlap);
  assert.equal(r1.state.claims[id16('n')]?.state, 'HELD', 'STALE never blocks');
  // Over a reservation HELD by P2/T1 → invalid for P3; T1's own op re-anchors it and clears reserved_for_req.
  const rs = stateAt(70, { [id16('r')]: recOf(P2, E2, T1, 'HELD', { reserved_for_req: REQ }) });
  const r2 = await foldC(rs, draft(W(P3, E3, 12), [P3claim(11, id16('n'))]), P3, overlap);
  assert.deepEqual(r2.ownRejections.map((x) => (x as { claimReason?: string }).claimReason), ['claim_overlap'], 'a reservation blocks P3');
  const r3 = await foldC(rs, draft(W(P2, E2, 12), [line(claimObj(11, { claim_id: id16('r'), ranges: [[3, 4]] }, { peer: P2, seat: T1, epoch: E2 }))]), P2, overlap);
  assert.deepEqual(r3.ownRejections, [], 'its holder re-anchors it');
  assert.equal('reserved_for_req' in r3.state.claims[id16('r')]!, false, 'the re-anchor clears reserved_for_req');
  // Over a P1 claim granted to P2/T1 → invalid for P3 and for P2.
  const gr = stateAt(70, { [id16('g')]: recOf(P1, E1, SEAT, 'HELD', { grant: GRANT() }) });
  const r4 = await foldC(gr, draft(W(P3, E3, 12), [P3claim(11, id16('n'))]), P3, overlap);
  assert.deepEqual(r4.ownRejections.map((x) => (x as { claimReason?: string }).claimReason), ['claim_overlap'], 'a granted claim blocks P3');
  const r5 = await foldC(gr, draft(W(P2, E2, 12), [line(claimObj(11, { claim_id: id16('n') }, { peer: P2, seat: T1, epoch: E2 }))]), P2, overlap);
  assert.deepEqual(r5.ownRejections.map((x) => (x as { claimReason?: string }).claimReason), ['claim_overlap'], 'and the grantee too');
});

test('PRO-30 lifecycle table: every fold row of 02 §3.5 (R2-L07, PRO-30; F4-23)', T10, async () => {
  const res = spyResolver();
  const X = id16('x');
  const held = (o: Partial<ClaimRec> = {}): FoldState => stateAt(40, { [X]: recOf(P1, E1, SEAT, 'HELD', o) });
  // HELD → RELEASED by release (each of the six reasons).
  for (const reason of ['explicit', 'answer', 'save', 'seat_end', 'stop', 'reservation_transfer']) {
    const t = (await foldC(held(), draft(W(P1, E1, 12), [line({ id: `${P1}/${E1}/11`, type: 'release', claim_ids: [X], reason })]), P1, res)).state;
    assert.deepEqual([t.claims[X]!.state, t.claims[X]!.release_reason], ['RELEASED', reason]);
  }
  // HELD → RELEASED by seat_end, leave and a superseding join; STALE → RELEASED by a same-epoch rejoin, leave and a superseding join.
  const bySeatEnd = (await foldC(held(), draft(W(P1, E1, 12), [line(seatEndObj(P1, E1, 11))]), P1, res)).state;
  assert.deepEqual([bySeatEnd.claims[X]!.state, bySeatEnd.claims[X]!.release_reason], ['RELEASED', 'seat_end']);
  const byLeave = (await foldC(held(), draft(W(P1, E1, 12), [line({ id: `${P1}/${E1}/11`, type: 'leave' })]), P1, res)).state;
  assert.deepEqual([byLeave.claims[X]!.state, byLeave.claims[X]!.release_reason], ['RELEASED', 'stop']);
  const Enew = 'cd'.repeat(16);
  const byJoin = (await foldC(held(), draft(W(P1, Enew, 2), [line(joinObj(P1, Enew, 1))]), P1, res)).state;
  assert.deepEqual([byJoin.claims[X]!.state, byJoin.claims[X]!.release_reason], ['RELEASED', 'superseded']);
  // HELD → STALE by staleClaims.
  const stale = staleClaims(held(), P1, E1);
  assert.equal(stale.claims[X]!.state, 'STALE');
  const absent = structuredClone(stale);
  absent.peers[P1]!.status = 'absent';
  const byRejoin = (await foldC(absent, draft(W(P1, E1, 12), [line(joinObj(P1, E1, 11))]), P1, res)).state;
  assert.deepEqual([byRejoin.claims[X]!.state, byRejoin.claims[X]!.release_reason], ['RELEASED', undefined]);
  const staleLeave = (await foldC(stale, draft(W(P1, E1, 12), [line({ id: `${P1}/${E1}/11`, type: 'leave' })]), P1, res)).state;
  assert.deepEqual([staleLeave.claims[X]!.state, staleLeave.claims[X]!.release_reason], ['RELEASED', 'stop']);
  const staleJoin = (await foldC(stale, draft(W(P1, Enew, 2), [line(joinObj(P1, Enew, 1))]), P1, res)).state;
  assert.deepEqual([staleJoin.claims[X]!.state, staleJoin.claims[X]!.release_reason], ['RELEASED', 'superseded']);
  // HELD → HELD + grant (applyGrant) → HELD (any grant end).
  const granted = applyGrant(held(), [X], GRANT());
  assert.deepEqual([granted.claims[X]!.state, granted.claims[X]!.grant], ['HELD', GRANT()]);
  const ended = (await foldC(granted, draft(W(P2, E2, 12), [line(seatEndObj(P2, E2, 11, T1))]), P1, res)).state;
  assert.deepEqual([ended.claims[X]!.state, ended.claims[X]!.grant], ['HELD', undefined], 'the grant ends (its grantee seat ended): HELD');
  // A reservation HELD → RELEASED by release{reservation_transfer}; → HELD (ordinary) by its holder's re-claim.
  const reserved = held({ reserved_for_req: REQ });
  const transfer = (await foldC(reserved, draft(W(P1, E1, 12), [line({ id: `${P1}/${E1}/11`, type: 'release', claim_ids: [X], reason: 'reservation_transfer' })]), P1, res)).state;
  assert.deepEqual([transfer.claims[X]!.state, transfer.claims[X]!.release_reason], ['RELEASED', 'reservation_transfer']);
  const ordinary = (await foldC(reserved, draft(W(P1, E1, 12), [line(claimObj(11, { claim_id: X, ranges: [[3, 4]] }))]), P1, res)).state;
  assert.equal(ordinary.claims[X]!.state, 'HELD');
  assert.equal('reserved_for_req' in ordinary.claims[X]!, false, 'HELD (ordinary)');
  // RELEASED / STALE (not compacted) → HELD by a same-holder re-claim.
  for (const from of [transfer, stale]) {
    const back = (await foldC(from, draft(W(P1, E1, 14), [line(claimObj(13, { claim_id: X }))]), P1, res)).state;
    assert.equal(back.claims[X]!.state, 'HELD');
  }
  // No other transition is reachable from a 200-op random sequence (no TTL, renewal, dormancy or automatic grant).
  const allowed = new Set(['none>HELD', 'HELD>HELD', 'HELD>RELEASED', 'HELD>STALE', 'STALE>RELEASED', 'STALE>HELD', 'RELEASED>HELD']);
  const rnd = seededRandom('pro30-lifecycle');
  const u = (n: number): number => rnd.bytes(1)[0]! % n;
  let s = stateAt(10);
  let seq = 20;
  const ids = [id16('k'), id16('l'), id16('m')];
  const seen = new Set<string>();
  const check = (before: FoldState['claims'], after: FoldState['claims']): void => {
    for (const k of ids) {
      const a = before[k]?.state ?? 'none';
      const b = after[k]?.state ?? 'none';
      if (a === b && a !== 'HELD') continue;
      const t = `${a}>${b}`;
      seen.add(t);
      assert.ok(allowed.has(t), `transition ${t} is a row of 02 §3.5`);
    }
  };
  for (let i = 0; i < 200; i++) {
    const before = structuredClone(s.claims);
    if (u(20) === 0) {
      s = staleClaims(s, P1, E1);
      check(before, s.claims);
      continue;
    }
    const n = ++seq;
    const id = ids[u(3)]!;
    const roll = u(10);
    const op = roll < 4 ? claimObj(n, { claim_id: id, ranges: [[1 + u(5), 6 + u(5)]] }, { peer: P1, seat: [SEAT, S2][u(2)]! })
      : roll < 6 ? { id: `${P1}/${E1}/${n}`, type: 'release', claim_ids: [id], reason: 'explicit' }
        : roll < 7 ? seatEndObj(P1, E1, n, [SEAT, S2][u(2)]!)
          : roll < 8 ? seatStartObj(P1, E1, n, [SEAT, S2][u(2)]!)
            : roll < 9 ? { id: `${P1}/${E1}/${n}`, type: 'note', target: null, text: 'n' }
              : { id: `${P1}/${E1}/${n}`, type: 'save', save_commit: 'c'.repeat(40), saved_live: A, chain_base: A, released_claim_ids: [id] };
    s = (await foldC(s, draft(W(P1, E1, ++seq), [line(op as Record<string, unknown>)]), P1, res)).state;
    check(before, s.claims);
  }
  assert.ok(seen.has('none>HELD') && seen.has('HELD>RELEASED'), 'the walk exercised the claim rows');
});

test('claimFoldNeeds lists a superset of every tree entry and overlap pair foldCommit asks (R4-26, OQ-11, 2Q-05, A-11, 2X-09; plan :2221)', T10, async () => {
  // The fixed example. B's holder is P1/S2 (the plan names P2/T1, which in a P1-written commit is a forged holder that
  // F4-10 keeps out of the needs: it can never fold valid); the trees are named once each (F4-21).
  const L3 = 'd'.repeat(40);
  const [cX, cY, cZ, cA, cB, cC] = [id16('x'), id16('y'), id16('z'), id16('a'), id16('b'), id16('c')];
  const prev = stateAt(90, {
    [cX]: recOf(P3, E3, U1, 'HELD', { path: 'p.py' }), [cY]: recOf(P2, E2, T1, 'STALE', { path: 'p.py' }), [cZ]: recOf(P1, E1, SEAT, 'HELD', { path: 'p.py' }),
  });
  const c = draft(W(P1, E1, 30), [
    line(claimObj(21, { claim_id: cA, path: 'p.py' }, { peer: P1, seat: SEAT })),
    line(claimObj(22, { claim_id: cB, path: 'p.py' }, { peer: P1, seat: S2 })),
    line({ id: `${P1}/${E1}/23`, type: 'release', claim_ids: [cX], reason: 'explicit' }),
    line(claimObj(24, { claim_id: cC, path: 'q.py', tombstones: [{ anchor: L3, ranges: [[1, 2]] }] }, { peer: P1, seat: S2 })),
  ]);
  const needs = claimFoldNeeds(prev, c);
  assert.deepEqual(needs.trees.map(([t, p]) => `${t}:${p}`).sort(), [`${A}:p.py`, `${A}:q.py`, `${L3}:q.py`].sort());
  const pairs = needs.pairs.map(([x, y]) => `${x.claimId}>${y.claimId}`);
  for (const want of [`${cX}>${cA}`, `${cX}>${cB}`, `${cZ}>${cB}`, `${cA}>${cB}`]) assert.ok(pairs.includes(want), `pairs include ${want}`);
  assert.ok(!pairs.some((p) => p.startsWith(`${cY}>`)), 'Y (STALE) is never paired');
  assert.ok(!pairs.includes(`${cZ}>${cA}`), '(Z, A): the same holder seat');
});

test('the spy property: over 500 random commits from generateClaimBoard foldCommit reads only keys claimFoldNeeds(prev, c) names (R4-26, plan :2221)', T10, async () => {
  const gen = generateClaimBoard('fold-claim-spy-500', 500);
  const honest = genClaimInputs(gen);
  let s = s0();
  let held = 0;
  let invalid = 0;
  for (let h = 0; h < gen.commits.length; h++) {
    const c = claimDraft(gen, h);
    const needs = claimFoldNeeds(s, c);
    const inputs = honest.inputsOf(s, c);
    const keys = new Set(needs.trees.map(([t, p]) => `${t}:${p}`));
    const spy: ClaimFoldInputs = {
      entries: listedMap(keys, inputs.entries, 'tree entry'),
      lines: inputs.lines,
      anchors: listedMap(new Set(needs.anchors), inputs.anchors as ReadonlyMap<string, readonly string[]>, 'tombstone anchor') as unknown as ReadonlyMap<Oid, readonly string[]>,
      answers: listedAnswers(inputs.answers),
    };
    const r = foldCommit(s, c, gen.peers[0]!, spy);
    assert.equal(canonicalJson(r.state as unknown as Json), canonicalJson(foldCommit(s, c, gen.peers[0]!, inputs).state as unknown as Json), `height ${h}: the spy changes nothing`);
    for (const v of r.opVerdicts) if (v.type === 'claim' && v.verdict === 'rejected') invalid++;
    s = r.state;
    held = Math.max(held, Object.values(s.claims).filter((x) => x.state === 'HELD').length);
  }
  assert.ok(gen.claimOps >= 400, `the board carries claim ops (${gen.claimOps})`);
  assert.ok(held > 0 && invalid > 0, `claims folded HELD (${held}) and invalid (${invalid})`);
});

// ---- F4 foldscope fix round 1 (ROBUST I-2, M-4) ----

test('fold step 4 scans the claims once per commit, not once per closed Cowork-CS trailer (ROBUST I-2; PRO-19 end (a))', T10, async () => {
  // 200 HELD claims (one granted) and 300 closed trailers of the grantee's peer: the claims are walked a bounded number
  // of times whatever the trailer count. Counted deterministically: Object.keys/values/entries over the claims map
  // (recognised by a sentinel key) while foldCommit runs.
  const claims: Record<string, ClaimRec> = {};
  for (let i = 0; i < 200; i++) claims[`s${String(i).padStart(3, 'a').replace(/[0189]/g, 'q')}${'z'.repeat(12)}`] = recOf(P1, E1, SEAT, 'HELD', { ranges: [[i + 1, i + 1]] });
  const sentinel = id16('g');
  claims[sentinel] = recOf(P1, E1, S2, 'HELD', { ranges: [[500, 501]], grant: GRANT() });
  const s = stateAt(80, claims);
  const trailers = (n: number): BoardDraft['cs'] => Array.from({ length: n }, (_, i) => ({ csId: `${T1}/${i + 1}`, state: 'closed' as const, seq: 1, origin: 'prompt' as const, checks: 'pass' as const, paths: 1 }));
  const walks = async (n: number): Promise<{ walks: number; state: FoldState }> => {
    const inputs = await spyResolver().resolve(s, draft(W(P2, E2, 30), []));
    const c = { ...draft(W(P2, E2, 30), []), cs: trailers(n) };
    let count = 0;
    const orig = { keys: Object.keys, values: Object.values, entries: Object.entries };
    const wrap = <F extends (o: object) => unknown>(f: F): F => ((o: object) => {
      if (o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, sentinel)) count++;
      return f(o);
    }) as F;
    Object.keys = wrap(orig.keys);
    Object.values = wrap(orig.values) as typeof Object.values;
    Object.entries = wrap(orig.entries) as typeof Object.entries;
    try {
      const r = foldCommit(s, c, P1, inputs);
      return { walks: count, state: r.state };
    } finally {
      Object.keys = orig.keys;
      Object.values = orig.values;
      Object.entries = orig.entries;
    }
  };
  const none = await walks(0);
  const many = await walks(300);
  assert.equal(many.state.claims[sentinel]!.grant, undefined, "the closed trailer of the grant's cs_id ends it");
  assert.ok(many.walks - none.walks <= 1, `300 closed trailers add at most one walk over the claims (${none.walks} → ${many.walks})`);
});

test("parseFold refuses a claim dated above the state's height (ROBUST M-4; the datedAbove rule)", T10, async () => {
  const s = stateAt(100, {
    [id16('a')]: recOf(P1, E1, SEAT, 'RELEASED', { terminal_height: 90 }),
    [id16('b')]: recOf(P1, E1, S2, 'HELD', { ranges: [[5, 6]], grant: { ...GRANT(), since_height: 95 } }),
  });
  assert.deepEqual(parseFold(serializeFold(s)), s, "heights at or below the state's own parse");
  const future = structuredClone(s);
  future.claims[id16('a')]!.terminal_height = 101;
  assert.equal(parseFold(serializeFold(future)), null, "a terminal_height above the state's height");
  const grant = structuredClone(s);
  grant.claims[id16('b')]!.grant!.since_height = 101;
  assert.equal(parseFold(serializeFold(grant)), null, "a grant since_height above the state's height");
});
