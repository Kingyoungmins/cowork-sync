// The claim fold over real git (Plan 4 Task 8; plan :2245-2261; T-PRO-02, T-PRO-10 claim half, T-PRO-11, T-PRO-12,
// T-REG-14, TC-PRO-02, INV-REG-NOVALID-OVERLAP, INV-REG-FOLD; R4-26, contract additions 3, 4 and 6). Live chains from
// commitFiles or importClaimBoard (test/helpers/foldBoard.ts), Folder with the real claimInputsResolver over inline
// workers (a RegionService bound to the fixture's repo), and foldOverlapBatch (src/regions/foldBatch.ts).
// INV-REG-NOVALID-OVERLAP holds under C4-40's symmetric overlap rule (claim_overlap if foldOverlap(A, op) or
// foldOverlap(op, A) for an active claim A of another seat on the path).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import {
  applyGrant, claimFoldNeeds, foldCommit, Folder, initialFoldState, serializeFold, staleClaims,
  type ClaimFoldInputs, type ClaimInputsResolver, type ClaimRec, type FoldState, type FoldStepResult, type OwnClaimRejection,
} from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { BoardDraft, WriterId } from '../../src/board/boardCommit.js';
import { claimInputsResolver, FoldObjectMissingError } from '../../src/claims/foldInputs.js';
import { overlapPairsOf } from '../../src/claims/overlapPairs.js';
import type { Oid } from '../../src/git/oid.js';
import type { GitRepo } from '../../src/git/repo.js';
import { foldOverlapBatch } from '../../src/regions/foldBatch.js';
import { foldOverlap, newFoldMemo, type OverlapClaim } from '../../src/regions/foldOverlap.js';
import { lineArray } from '../../src/regions/lines.js';
import type { RegionJob, RegionWorkers } from '../../src/regions/pool.js';
import { inlineWorkers } from '../../src/regions/worker/inline.js';
import { seededRandom } from '../../src/ports/random.js';
import { commitFiles } from '../helpers/commitFiles.js';
import { claimDraft, foldClaimBoard, generateClaimBoard, genClaimInputs, importClaimBoard, type GenClaimBoard } from '../helpers/foldBoard.js';
import { testRegionRuntime } from '../helpers/regionRuntime.js';
import { unitService, type UnitService } from '../helpers/regionUnitService.js';
import { makeRepoFixture, type RepoFixture } from '../helpers/repoFixture.js';

const T = { timeout: 30 * 60_000 };
const PROTOCOL = genesisProtocol(12, 'rs-1');
const P1 = '1'.repeat(32), E1 = 'e1'.repeat(16), S1 = 'a1'.repeat(16), S2 = 'a2'.repeat(16);
const P2 = '2'.repeat(32), E2 = 'e2'.repeat(16), T1 = 'b1'.repeat(16);
const P3 = '3'.repeat(32), E3 = 'e3'.repeat(16), U1 = 'c1'.repeat(16);
const PATH = 'src/a.ts';
const REQ = '01HQZZZZZZZZZZZZZZZZZZZZZR';

const line = (v: Record<string, unknown>): string => canonicalJson(v as Json);
const W = (peer: string, epoch: string, seq: number): WriterId => ({ peer, epoch, seq });
const draft = (live: Oid, writer: WriterId, lines: string[]): BoardDraft =>
  ({ liveCode: live, writer, cs: [], protocol: PROTOCOL, opsLines: lines, checkpoint: null, heldIds: [] });
const joinL = (p: string, e: string, seq: number): string => line({
  id: `${p}/${e}/${seq}`, type: 'join', display: 'x', plugin_version: '0', plugin_sha: '', proto: 1, regionSpec: 'rs-1',
  config_fingerprint: { filters: {}, autocrlf: '', eol_attrs: '', git: '2' }, coauthor_optin: false,
});
const seatL = (p: string, e: string, seq: number, s: string): string => line({ id: `${p}/${e}/${seq}`, type: 'seat_start', seat_id: s, permission_mode: 'default' });
function claimL(p: string, e: string, seq: number, seat: string, cid: string, o: Record<string, unknown>): string {
  return line({
    id: `${p}/${e}/${seq}`, type: 'claim', claim_id: cid, path: PATH, tombstones: [], granularity: 'block',
    label: { kind: 'function', qualname: 'f', simple: 'f', type: '', disc: '' }, regionSpec: 'rs-1', cs_id: `${seat}/3`,
    holder: { peer: p, seat, agent: 'main' }, ...o,
  });
}
const id16 = (c: string): string => c.repeat(16);
const rejOf = (r: FoldStepResult): Array<[string | undefined, string | undefined]> =>
  (r.ownRejections.filter((x) => x.type === 'claim') as OwnClaimRejection[]).map((x) => [x.claimId, x.claimReason]);

/** rows x1..x20 (X); Y: X with a row inserted after x10; BIG: a 6,000-row rewrite (D > D_CAP: WHOLE_FILE). */
const X = Buffer.from(`${Array.from({ length: 20 }, (_, i) => `x${i + 1}`).join('\n')}\n`);
const Yrows = Array.from({ length: 20 }, (_, i) => `x${i + 1}`);
Yrows.splice(10, 0, 'inserted');
const Y = Buffer.from(`${Yrows.join('\n')}\n`);
const BIG = Buffer.from(`${Array.from({ length: 6_000 }, (_, i) => `rewritten ${i}`).join('\n')}\n`);

interface World { f: RepoFixture; svc: UnitService; repo: GitRepo; L1: Oid; L2: Oid; L3: Oid; bx: Oid; by: Oid; bb: Oid; close(): Promise<void>; }
async function world(label: string): Promise<World> {
  const f = await makeRepoFixture(label);
  const svc = await unitService({ repo: f.repo });
  const L1 = await commitFiles(f, { [PATH]: X });
  const L2 = await commitFiles(f, { [PATH]: Y }, L1);
  const L3 = await commitFiles(f, { [PATH]: BIG }, L2);
  return {
    f, svc, repo: f.repo, L1, L2, L3, bx: await f.repo.hashBytes(X, false), by: await f.repo.hashBytes(Y, false), bb: await f.repo.hashBytes(BIG, false),
    close: async () => { await svc.close(); await f.cleanup(); },
  };
}
let shared: World | null = null;
before(async () => { shared = await world('fold-claims'); });
after(async () => { await shared?.close(); });
const W0 = (): World => shared!;

/** Folder.foldTo's wiring for one commit: the real resolver, then foldCommit with its inputs. */
async function foldR(w: World, prev: FoldState, c: BoardDraft, self = P1): Promise<FoldStepResult> {
  return foldCommit(prev, c, self, await claimInputsResolver(w.repo, w.svc.s).resolve(prev, c));
}
/** P1 (S1, S2), P2 (T1) and P3 (U1) joined at L1. */
async function team(w: World): Promise<FoldState> {
  let s = initialFoldState(PROTOCOL);
  s = (await foldR(w, s, draft(w.L1, W(P1, E1, 4), [joinL(P1, E1, 1), seatL(P1, E1, 2, S1), seatL(P1, E1, 3, S2)]))).state;
  s = (await foldR(w, s, draft(w.L1, W(P2, E2, 3), [joinL(P2, E2, 1), seatL(P2, E2, 2, T1)]))).state;
  return (await foldR(w, s, draft(w.L1, W(P3, E3, 3), [joinL(P3, E3, 1), seatL(P3, E3, 2, U1)]))).state;
}

test('T-PRO-02 with real blobs (T-PRO-02, PRO-17, REG-23)', T, async () => {
  const w = W0();
  const s0 = await team(w);
  let seq = 10;
  const by = (who: 'P1' | 'P2' | 'P3', seat: string, cid: string, o: Record<string, unknown>, live: Oid = w.L1): BoardDraft => {
    const [p, e] = who === 'P1' ? [P1, E1] : who === 'P2' ? [P2, E2] : [P3, E3];
    seq += 2;
    return draft(live, W(p, e, seq + 1), [claimL(p, e, seq, seat, cid, { anchor: live, base_blob: live === w.L1 ? w.bx : live === w.L2 ? w.by : w.bb, ...o })]);
  };
  const fold = async (s: FoldState, c: BoardDraft): Promise<FoldStepResult> => foldR(w, s, c, c.writer!.peer);
  // A holds rows 5–8 at L1.
  const a = id16('a');
  const s1 = (await fold(s0, by('P1', S1, a, { ranges: [[5, 8]] }))).state;
  assert.equal(s1.claims[a]?.state, 'HELD');
  // Overlapping (rows 7–9) → the later claim is invalid; disjoint (12–14) → HELD.
  const over = await fold(s1, by('P2', T1, id16('b'), { ranges: [[7, 9]] }));
  assert.deepEqual(rejOf(over), [[id16('b'), 'claim_overlap']]);
  const disj = await fold(s1, by('P2', T1, id16('c'), { ranges: [[12, 14]] }));
  assert.equal(disj.state.claims[id16('c')]?.state, 'HELD');
  // A different anchor: P2 at L2 rows 6–6 maps onto A's rows → invalid; at L2 rows 12–13 (x11, x12 — after the insert) → HELD.
  assert.deepEqual(rejOf(await fold(s1, by('P2', T1, id16('d'), { ranges: [[6, 6]] }, w.L2))), [[id16('d'), 'claim_overlap']]);
  assert.equal((await fold(s1, by('P2', T1, id16('d'), { ranges: [[12, 13]] }, w.L2))).state.claims[id16('d')]?.state, 'HELD');
  // A re-anchor of A at L2 is validated like any claim and keeps the record.
  const re = await fold(s1, by('P1', S1, a, { ranges: [[5, 8]] }, w.L2));
  assert.deepEqual(rejOf(re), []);
  assert.equal(re.state.claims[a]?.anchor, w.L2);
  // A tombstone: A re-anchored at L2 to rows 1–2 with a tombstone on L1 rows 15–16 (x15, x16; rows 16–17 of Y): a P2
  // claim on Y rows 17–17 is invalid, on Y rows 19–20 HELD.
  const tomb = (await fold(s1, by('P1', S1, a, { ranges: [[1, 2]], tombstones: [{ anchor: w.L1, ranges: [[15, 16]] }] }, w.L2))).state;
  assert.equal(tomb.claims[a]?.tombstones.length, 1);
  assert.deepEqual(rejOf(await fold(tomb, by('P2', T1, id16('e'), { ranges: [[17, 17]] }, w.L2))), [[id16('e'), 'claim_overlap']]);
  assert.equal((await fold(tomb, by('P2', T1, id16('e'), { ranges: [[19, 20]] }, w.L2))).state.claims[id16('e')]?.state, 'HELD');
  // Whole-file: C2's anchor blob is a 6,000-row rewrite of C1's → overlap whatever the ranges.
  assert.deepEqual(rejOf(await fold(s1, by('P2', T1, id16('f'), { ranges: [[5_990, 5_999]] }, w.L3))), [[id16('f'), 'claim_overlap']]);
  // Over a STALE claim → valid.
  const stale = staleClaims(s1, P1, E1);
  assert.equal((await fold(stale, by('P2', T1, id16('g'), { ranges: [[5, 8]] }))).state.claims[id16('g')]?.state, 'HELD');
  // Over a reservation → invalid unless the same seat.
  const reserved = structuredClone(s1);
  reserved.claims[a]!.reserved_for_req = REQ;
  assert.deepEqual(rejOf(await fold(reserved, by('P3', U1, id16('h'), { ranges: [[5, 8]] }))), [[id16('h'), 'claim_overlap']]);
  const own = await fold(reserved, by('P1', S1, a, { ranges: [[5, 8]] }));
  assert.deepEqual(rejOf(own), []);
  assert.equal('reserved_for_req' in own.state.claims[a]!, false);
  // Over a granted claim → invalid for third parties.
  const granted = applyGrant(s1, [a], { req_id: REQ, grantee: { peer: P2, epoch: E2, seat: T1 }, cs_id: `${T1}/3`, since_height: 5 });
  assert.deepEqual(rejOf(await fold(granted, by('P3', U1, id16('i'), { ranges: [[6, 6]] }))), [[id16('i'), 'claim_overlap']]);
  // A same-holder re-claim of a RELEASED claim_id → HELD, the same state before and after compaction drops the old record.
  seq += 2;
  const rel = (await fold(s1, draft(w.L1, W(P1, E1, seq + 1), [line({ id: `${P1}/${E1}/${seq}`, type: 'release', claim_ids: [a], reason: 'explicit' })]))).state;
  assert.equal(rel.claims[a]?.state, 'RELEASED');
  const dropped = structuredClone(rel);
  delete dropped.claims[a];
  dropped.record_count -= 1;
  const reclaim = by('P1', S1, a, { ranges: [[5, 8]] });
  const before = await fold(rel, reclaim);
  const afterC = await fold(dropped, reclaim);
  assert.equal(before.state.claims[a]?.state, 'HELD');
  assert.equal(canonicalJson(before.state.claims[a] as unknown as Json), canonicalJson(afterC.state.claims[a] as unknown as Json), 'the same record either way');
  // The same claim_id from another holder → invalid.
  assert.deepEqual(rejOf(await fold(s1, by('P2', T1, a, { ranges: [[15, 16]] }))), [[a, 'validator']]);
});

/** A board imported into the shared repo, with its in-process fold (genClaimInputs) from genesis. */
async function imported(w: World, gen: GenClaimBoard): Promise<{ oids: Oid[]; states: FoldState[] }> {
  const { oids } = await importClaimBoard(w.repo, gen);
  return { oids, states: foldClaimBoard(gen, gen.peers[0]!) };
}

/** A resolver that awaits `factor` × the inner resolver's measured time before answering (a slow peer). */
function slowed(inner: ClaimInputsResolver, factor: number): ClaimInputsResolver {
  return {
    async resolve(prev, c) {
      const t0 = performance.now();
      const r = await inner.resolve(prev, c);
      const ms = (performance.now() - t0) * factor;
      await new Promise((res) => setTimeout(res, ms));
      return r;
    },
  };
}
/** Workers whose table jobs answer NO_TABLE (a peer whose parse tables differ); every other job goes to `inner`. */
function noTables(inner: RegionWorkers): RegionWorkers {
  return {
    run: (async (job: RegionJob, p, d) => (job.kind === 'table' ? { kind: 'ok', value: { kind: 'NO_TABLE', reason: 'budget', lineCount: null } } : inner.run(job, p, d))) as RegionWorkers['run'],
    availability: () => inner.availability(),
    close: () => inner.close(),
  };
}

test('T-REG-14: four peers fold 1,000 seeded claim ops identically whatever their speed or tables (R1-139, INV-REG-FOLD)', T, async () => {
  const w = W0();
  const gen = generateClaimBoard('treg14', 1_100, { claimOps: 1_000 });
  assert.ok(gen.claimOps >= 950, `the board carries ~1,000 claim/release ops (${gen.claimOps})`);
  const { oids, states } = await imported(w, gen);
  const tablesDiffer = await unitService({ repo: w.repo, workers: noTables(await inlineWorkers(await testRegionRuntime())) });
  try {
    const resolvers: ClaimInputsResolver[] = [
      claimInputsResolver(w.repo, w.svc.s),
      slowed(claimInputsResolver(w.repo, w.svc.s), 10),
      claimInputsResolver(w.repo, tablesDiffer.s),
      claimInputsResolver(w.repo, w.svc.s),
    ];
    const peers = gen.peers.slice(0, 4);
    const outs = await Promise.all(peers.map(async (self, i) => {
      const folder = new Folder(w.repo, self);
      folder.claimInputsResolver = resolvers[i]!;
      let from: { board: Oid; state: FoldState } | null = null;
      const at256: string[] = [];
      const own: string[] = [];
      // Folded in steps that end at every height divisible by 256 and at the tip (each foldTo folds its range in one
      // walk; the own rejections of a step are keyed by height).
      const stops = [...Array.from({ length: Math.floor((oids.length - 1) / 256) + 1 }, (_, k) => k * 256), oids.length - 1];
      for (const h of [...new Set(stops)]) {
        const out = await folder.foldTo(oids[h]!, from, 'rs-1');
        from = { board: oids[h]!, state: out.state };
        own.push(...out.ownRejections.map((x) => canonicalJson(x as unknown as Json)));
        if (h % 256 === 0) at256.push(serializeFold(out.state).toString('utf8'));
        assert.equal(serializeFold(out.state).toString('utf8'), serializeFold(states[h]!).toString('utf8'), `peer ${i}: height ${h} equals the in-process fold`);
      }
      return { at256, own };
    }));
    for (const o of outs.slice(1)) assert.deepEqual(o.at256, outs[0]!.at256, 'serializeFold at every height divisible by 256 is byte-identical');
    // Own rejections per writer: each Folder's equal the in-process fold's for that self.
    for (const [i, self] of peers.entries()) {
      const res = genClaimInputs(gen);
      let s = initialFoldState(gen.protocol);
      const want: string[] = [];
      for (let h = 0; h < gen.commits.length; h++) {
        const c = claimDraft(gen, h);
        const r = foldCommit(s, c, self, res.inputsOf(s, c));
        want.push(...r.ownRejections.map((x) => canonicalJson(x as unknown as Json)));
        s = r.state;
      }
      assert.deepEqual(outs[i]!.own, want, `own rejections of ${i}`);
    }
    // Every later claim folded invalid by overlap with an earlier one of another holder seat: test code's foldOverlap is true.
    const res = genClaimInputs(gen);
    let s = initialFoldState(gen.protocol);
    let overlaps = 0;
    for (let h = 0; h < gen.commits.length; h++) {
      const c = claimDraft(gen, h);
      const inputs = res.inputsOf(s, c);
      const needs = claimFoldNeeds(s, c);
      const r = foldCommit(s, c, c.writer?.peer ?? gen.peers[0]!, inputs);
      for (const x of r.ownRejections as OwnClaimRejection[]) {
        if (x.claimReason !== 'claim_overlap') continue;
        overlaps++;
        const asked = needs.pairs.map(([p1, p2], i) => [p1.claimId, p2.claimId, inputs.answers[i]] as const).filter(([p1, p2]) => p1 === x.overlaps && p2 === x.claimId);
        assert.ok(asked.some(([, , ans]) => ans === true), `height ${h}: foldOverlap(${x.overlaps}, ${x.claimId}) is true`);
      }
      s = r.state;
    }
    assert.ok(overlaps > 0, 'the board has overlap-invalid claims');
  } finally {
    await tablesDiffer.close();
  }
});

/** The OverlapClaim of a fold record, its tombstones resolved through the generated chain (test code, 04 §3.9 step 2). */
function sideOfRecord(gen: GenClaimBoard, r: ClaimRec): OverlapClaim {
  const at = new Map(gen.live.map((x) => [x.oid as string, x] as const));
  return {
    granularity: r.granularity, anchorBlob: r.base_blob as Oid | null, ranges: r.ranges,
    tombstones: r.tombstones.flatMap((t) => {
      const b = at.get(t.anchor)?.blobs.get(r.path);
      return b === undefined ? [] : [{ anchorBlob: b, ranges: t.ranges }];
    }),
  };
}

test('INV-REG-NOVALID-OVERLAP after every commit (T-REG-14)', T, async () => {
  const gen = generateClaimBoard('treg14', 1_100, { claimOps: 1_000 });
  const res = genClaimInputs(gen);
  const lines = new Map<Oid, readonly Buffer[]>();
  for (const x of gen.live) for (const [p, b] of x.files) lines.set(x.blobs.get(p)!, lineArray(b));
  const order = new Map<string, [number, number]>();
  // A pair of unchanged records has the same answer at every height: each (earlier, later) record pair is computed once.
  const seen = new Map<string, boolean>();
  const keyOf = (id: string, x: ClaimRec): string => `${id}|${x.op_id}|${x.anchor}|${canonicalJson(x.ranges as unknown as Json)}|${canonicalJson(x.tombstones as unknown as Json)}|${x.granularity}`;
  let s = initialFoldState(gen.protocol);
  let checked = 0;
  for (let h = 0; h < gen.commits.length; h++) {
    const c = claimDraft(gen, h);
    const r = foldCommit(s, c, gen.peers[0]!, res.inputsOf(s, c));
    // Claim order (R4-29): the op that last made the record HELD; a re-anchor keeps it.
    for (const v of r.opVerdicts) {
      if (v.type !== 'claim' || v.verdict !== 'effective') continue;
      const [id] = Object.entries(r.state.claims).find(([, x]) => x.op_id === v.opId) ?? [];
      if (id !== undefined && s.claims[id]?.state !== 'HELD') order.set(id, [h, v.line]);
    }
    s = r.state;
    const active = Object.entries(s.claims).filter(([, x]) => x.state === 'HELD').sort(([a], [b]) => {
      const [ha, la] = order.get(a) ?? [-1, 0];
      const [hb, lb] = order.get(b) ?? [-1, 0];
      return ha - hb || la - lb || (a < b ? -1 : 1);
    });
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const [ia, a] = active[i]!;
        const [ib, b] = active[j]!;
        if (a.path !== b.path || (a.holder.peer === b.holder.peer && a.holder.seat === b.holder.seat)) continue;
        checked++;
        const k = `${keyOf(ia, a)}>${keyOf(ib, b)}`;
        let v = seen.get(k);
        if (v === undefined) {
          v = foldOverlap(sideOfRecord(gen, a), sideOfRecord(gen, b), lines, newFoldMemo());
          seen.set(k, v);
        }
        assert.equal(v, false, `height ${h}: active ${ia} and ${ib} overlap`);
      }
    }
  }
  assert.ok(checked > 0, 'pairs of active claims of different seats on one path were checked');
});

test('T-PRO-10 claim half: four peers, 2,000 commits, seven checkpoints (INV-PRO-FOLD, PRO-27)', T, async () => {
  const w = W0();
  const gen = generateClaimBoard('tpro10-claims-1', 2_000);
  const { oids, states } = await imported(w, gen);
  // Four peers; one resolver slowed 10×. The fold reads no clock (02 §3.3 inputs), so the plan's VirtualClock wall
  // offsets have nothing to reach: each Folder folds with its own resolver and no clock at all.
  const outs = await Promise.all([0, 1, 2, 3].map(async (i) => {
    const folder = new Folder(w.repo, gen.peers[i]!);
    folder.claimInputsResolver = i === 1 ? slowed(claimInputsResolver(w.repo, w.svc.s), 10) : claimInputsResolver(w.repo, w.svc.s);
    let from: { board: Oid; state: FoldState } | null = null;
    for (let h = 0; h < oids.length; h++) {
      const out = await folder.foldTo(oids[h]!, from, 'rs-1');
      assert.equal(out.version.checkpointMismatch, false, `peer ${i}: no checkpoint mismatch at ${h}`);
      assert.equal(serializeFold(out.state).toString('utf8'), serializeFold(states[h]!).toString('utf8'), `peer ${i}: canonical state at ${h}`);
      from = { board: oids[h]!, state: out.state };
    }
    return serializeFold(from!.state).toString('utf8');
  }));
  for (const o of outs) assert.equal(o, outs[0]);
  // The fold from each of the seven checkpoints (256 … 1,792) equals the fold from genesis.
  for (let c = 256; c < 2_000; c += 256) {
    const tip = Math.min(c + 255, oids.length - 1);
    const folder = new Folder(w.repo, gen.peers[0]!);
    folder.claimInputsResolver = claimInputsResolver(w.repo, w.svc.s);
    const out = await folder.foldTo(oids[tip]!, null, 'rs-1');
    assert.equal(serializeFold(out.state).toString('utf8'), serializeFold(states[tip]!).toString('utf8'), `from the checkpoint at ${c}`);
  }
  // No HELD or STALE claim is ever compacted.
  for (let h = 256; h < states.length; h += 256) {
    for (const [id, x] of Object.entries(states[h - 1]!.claims)) {
      if (x.state !== 'RELEASED') assert.ok(states[h]!.claims[id] !== undefined, `${id} (${x.state}) survives compaction at ${h}`);
    }
  }
});

test('T-PRO-11: fuzzed claim lines never make the fold throw and foldCommit stays ≤ 50 ms per 1,000 ops (R4-26)', T, async () => {
  const r = seededRandom('tpro11');
  const u = (n: number): number => r.bytes(1)[0]! % n;
  const s = initialFoldState(PROTOCOL);
  const team1 = foldCommit(s, draft(W0().L1, W(P1, E1, 4), [joinL(P1, E1, 1), seatL(P1, E1, 2, S1), seatL(P1, E1, 3, S2)]), P1).state;
  const fuzz = (seq: number): string => {
    const k = u(7);
    if (k === 0) return Buffer.from(r.bytes(1 + u(200))).toString('latin1');
    if (k === 1) return claimL(P1, E1, seq, S1, id16('a'), { anchor: W0().L1, base_blob: W0().bx, ranges: [[1, 2]] }).slice(0, 1 + u(200));
    if (k === 2) return `${'['.repeat(70)}${']'.repeat(70)}`;
    if (k === 3) return claimL(P1, E1, seq, S1, id16('b'), { anchor: W0().L1, base_blob: W0().bx, ranges: [[1, 1e308]] });
    if (k === 4) return claimL(P1, E1, seq, S1, id16('c'), { anchor: W0().L1, base_blob: W0().bx, ranges: [[1, 2]], pad: 'x'.repeat(16_500) });
    if (k === 5) return line({ id: `${P1}/${E1}/${seq}`, type: 'release', claim_ids: [id16('a'), 'x'], reason: u(2) === 0 ? 'explicit' : 'superseded' });
    return claimL(P1, E1, seq, [S1, S2][u(2)]!, id16('abcdefgh'[u(8)]!), { anchor: W0().L1, base_blob: W0().bx, ranges: [[1 + u(10), 12 + u(10)]] });
  };
  const timings: number[] = [];
  for (let k = 0; k < 300; k++) {
    let seq = 10 + k * 1_100;
    const c = draft(W0().L1, W(P1, E1, seq + 1_001), Array.from({ length: 1_000 }, () => fuzz(++seq)));
    const needs = claimFoldNeeds(team1, c);
    // Inputs prefetched: every named entry is the live blob, every pair answers no overlap.
    const inputs: ClaimFoldInputs = {
      entries: new Map(needs.trees.map(([t, p]) => [`${t}:${p}`, { blob: W0().bx, mode: '100644' }])), lines: new Map(),
      anchors: new Map(needs.anchors.map((a) => [a as Oid, []])), answers: needs.pairs.map(() => false),
    };
    assert.doesNotThrow(() => foldCommit(team1, c, P1, inputs));
    if (k < 20) {
      const runs: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        foldCommit(team1, c, P1, inputs);
        runs.push(performance.now() - t0);
      }
      timings.push(runs.sort((a, b) => a - b)[2]!);
    }
  }
  const worst = Math.max(...timings);
  assert.ok(worst <= 50, `foldCommit alone takes ≤ 50 ms per 1,000-op commit (median of 5; worst ${worst.toFixed(1)} ms)`);
});

test('T-PRO-12: forged claim ops naming other peers are no-ops (INV-PRO-WRITER)', T, async () => {
  const w = W0();
  const s = await team(w);
  const E2old = 'f2'.repeat(16);
  const retired = structuredClone(s);
  retired.peers[P2]!.retired_epochs.push(E2old);
  const r = seededRandom('tpro12');
  const u = (n: number): number => r.bytes(1)[0]! % n;
  let seq = 100;
  const lines: string[] = [];
  for (let i = 0; i < 500; i++) {
    const kind = u(4);
    const cid = `${'abcdefgh'[u(8)]}${'q'.repeat(14)}${'abcdefgh'[u(8)]}`;
    const o = { anchor: w.L1, base_blob: w.bx, ranges: [[1 + u(10), 12 + u(10)]] };
    if (kind === 0) lines.push(claimL(P2, E2, ++seq, S1, cid, o).replace(`"peer":"${P2}"`, `"peer":"${[P1, P3][u(2)]}"`));   // holder.peer P1 or P3
    else if (kind === 1) lines.push(claimL(P2, E2, ++seq, [S1, U1][u(2)]!, cid, o));   // another peer's seat as the holder seat
    else if (kind === 2) lines.push(claimL(P2, E2old, ++seq, T1, cid, o));               // a retired epoch
    else lines.push(line({ ...JSON.parse(claimL(P2, E2, ++seq, T1, cid, o).replace(`"peer":"${P2}"`, `"peer":"${P3}"`)) as Record<string, unknown>, reserved_for_req: REQ }));
  }
  for (let i = 0; i < lines.length; i += 100) {
    const c = draft(w.L1, W(P2, E2, 2_000), lines.slice(i, i + 100));
    const out = await foldR(w, retired, c, P2);
    assert.deepEqual(out.state.claims, retired.claims, 'no forged op changes a claim');
    assert.ok(out.opVerdicts.every((v) => v.verdict === 'rejected'), 'every forged line is a no-op');
  }
});

test('TC-PRO-02 claim part: an op folded twice is a no-op and an invalid claim op is told only to its writer (PRO-24)', T, async () => {
  const w = W0();
  const s = await team(w);
  const k = claimL(P1, E1, 20, S1, id16('k'), { anchor: w.L1, base_blob: w.bx, ranges: [[5, 8]] });
  const s1 = (await foldR(w, s, draft(w.L1, W(P1, E1, 21), [k]))).state;
  const again = await foldR(w, s1, draft(w.L1, W(P1, E1, 23), [k]));
  assert.deepEqual(again.ownRejections.map((x) => x.reason), ['generic'], 'the same op id re-sent is a generic no-op');
  const bad = draft(w.L1, W(P2, E2, 21), [claimL(P2, E2, 20, T1, id16('m'), { anchor: w.L1, base_blob: w.bx, ranges: [[6, 6]] })]);
  const outs = await Promise.all([P1, P2, P3, '4'.repeat(32)].map((self) => foldR(w, s1, bad, self)));
  for (const o of outs) assert.equal(serializeFold(o.state).toString('utf8'), serializeFold(outs[0]!.state).toString('utf8'), 'identical states');
  assert.deepEqual(rejOf(outs[1]!), [[id16('m'), 'claim_overlap']], 'P2 is told');
  for (const i of [0, 2, 3]) assert.deepEqual(outs[i]!.ownRejections, [], 'nobody else is');
});

/** Makes every object of the repository loose (packs moved out and fed to `git unpack-objects`; test-only). */
async function explodePacks(gitDir: string): Promise<void> {
  const packDir = join(gitDir, 'objects', 'pack');
  const out = join(gitDir, 'fold-claims-packs');
  await mkdir(out, { recursive: true });
  for (const f of (await readdir(packDir)).filter((x) => x.endsWith('.pack'))) {
    const base = f.slice(0, -'.pack'.length);
    const bytes = await readFile(join(packDir, f));
    for (const name of await readdir(packDir)) if (name.startsWith(`${base}.`)) await rename(join(packDir, name), join(out, name));
    execFileSync('git', [`--git-dir=${gitDir}`, 'unpack-objects', '-q'], { input: bytes });
  }
}

test('a missing anchor blob stops the fold; a forged tombstone anchor folds invalid (04 §6, R4-26, contract additions 3–4)', T, async () => {
  const w = await world('fold-claims-missing');
  try {
    const gen = generateClaimBoard('fold-missing-blob', 120);
    const { oids } = await importClaimBoard(w.repo, gen);
    const states = foldClaimBoard(gen, gen.peers[0]!);
    // The first height whose resolver reads a blob (an asked overlap pair).
    const res = genClaimInputs(gen);
    let h = -1;
    let blob: Oid | null = null;
    for (let k = 1; k < gen.commits.length && blob === null; k++) {
      const c = claimDraft(gen, k);
      const n = claimFoldNeeds(states[k - 1]!, c);
      const kept = overlapPairsOf({ treeEntries: n.trees, anchors: n.anchors, pairs: n.pairs }, states[k - 1]!, res.inputsOf(states[k - 1]!, c).entries);
      if (kept.length > 0) {
        h = k;
        blob = kept[0]!.c2.anchorBlob ?? kept[0]!.c1.anchorBlob;
      }
    }
    assert.ok(blob !== null && h > 0, 'the board has a commit that reads a blob');
    await explodePacks(w.f.paths.gitDir);
    const loose = join(w.f.paths.gitDir, 'objects', blob.slice(0, 2), blob.slice(2));
    const bytes = await readFile(loose);
    await rm(loose);
    const folder = new Folder(w.repo, gen.peers[0]!);
    folder.claimInputsResolver = claimInputsResolver(w.repo, w.svc.s);
    const persisted = { board: oids[h - 1]!, state: (await folder.foldTo(oids[h - 1]!, null, 'rs-1')).state };
    const frozen = serializeFold(persisted.state).toString('utf8');
    await assert.rejects(folder.foldTo(oids[oids.length - 1]!, persisted, 'rs-1'), (e: unknown) => e instanceof FoldObjectMissingError && e.oid === blob);
    assert.equal(serializeFold(persisted.state).toString('utf8'), frozen, 'the persisted fold is unchanged');
    await writeFile(loose, bytes);
    const out = await folder.foldTo(oids[oids.length - 1]!, persisted, 'rs-1');
    assert.equal(serializeFold(out.state).toString('utf8'), serializeFold(states[states.length - 1]!).toString('utf8'), 'the uninterrupted result');
  } finally {
    await w.close();
  }
  // A tombstone anchor that is a random oid, not reachable from the live chain → 'validator', and the fold continues.
  const v = W0();
  const s = await team(v);
  const forged = await foldR(v, s, draft(v.L1, W(P1, E1, 31), [claimL(P1, E1, 30, S1, id16('t'), { anchor: v.L1, base_blob: v.bx, ranges: [[1, 2]], tombstones: [{ anchor: 'deadbeef'.repeat(5), ranges: [[1, 2]] }] })]));
  assert.deepEqual(rejOf(forged), [[id16('t'), 'validator']]);
  const next = await foldR(v, forged.state, draft(v.L1, W(P1, E1, 33), [claimL(P1, E1, 32, S1, id16('u'), { anchor: v.L1, base_blob: v.bx, ranges: [[1, 2]] })]));
  assert.equal(next.state.claims[id16('u')]?.state, 'HELD');
});

test('a Folder with a resolver never folds a claim op without inputs (R4-26)', T, async () => {
  const w = W0();
  for (let k = 0; k < 20; k++) {
    const gen = generateClaimBoard(`no-unfolded-${k}`, 40);
    const { oids, states } = await imported(w, gen);
    const folder = new Folder(w.repo, gen.peers[0]!);
    folder.claimInputsResolver = claimInputsResolver(w.repo, w.svc.s);
    const out = await folder.foldTo(oids[oids.length - 1]!, null, 'rs-1');
    // Equal to the fold that passed inputs on every commit; the same board without inputs folds no claim at all.
    assert.equal(serializeFold(out.state).toString('utf8'), serializeFold(states[states.length - 1]!).toString('utf8'), `seed ${k}`);
    let s = initialFoldState(gen.protocol);
    for (let h = 0; h < gen.commits.length; h++) {
      const r = foldCommit(s, claimDraft(gen, h), gen.peers[0]!, genClaimInputs(gen).inputsOf(s, claimDraft(gen, h)));
      for (const v of r.opVerdicts) if (v.type === 'claim' || v.type === 'release') assert.notEqual(v.verdict, 'unfolded', `seed ${k} height ${h}: no unfolded claim verdict with inputs`);
      s = r.state;
    }
  }
  // The test-build assertion: a resolver that answers no inputs fails the fold.
  const gen = generateClaimBoard('no-unfolded-undefined', 30);
  const { oids } = await imported(w, gen);
  const folder = new Folder(w.repo, gen.peers[0]!);
  folder.claimInputsResolver = { resolve: async () => undefined as unknown as ClaimFoldInputs };
  await assert.rejects(folder.foldTo(oids[oids.length - 1]!, null, 'rs-1'), /no claim inputs/);
});

test('the resolver makes one readBlobs and one fold_overlap job per board commit with claim ops (R4-26, REG-31)', T, async () => {
  const w = W0();
  const jobs: Array<{ kind: string; priority: string; deadline: unknown }> = [];
  const inner = await inlineWorkers(await testRegionRuntime());
  const counting: RegionWorkers = {
    run: (async (job: RegionJob, p, d) => { jobs.push({ kind: job.kind, priority: p, deadline: d }); return inner.run(job, p, d); }) as RegionWorkers['run'],
    availability: () => inner.availability(),
    close: () => inner.close(),
  };
  const svc = await unitService({ repo: w.repo, workers: counting });
  let reads = 0;
  const repo = w.repo;
  const readBlobs = repo.readBlobs.bind(repo);
  repo.readBlobs = async (oids) => { reads++; return readBlobs(oids); };
  try {
    let s = await team(w);
    const res = claimInputsResolver(repo, svc.s);
    let seq = 50;
    let claimCommits = 0;
    for (let k = 0; k < 10; k++) {
      const withClaims = k % 3 === 0 && claimCommits < 4;
      const lines = withClaims
        ? [claimL(P1, E1, ++seq, S1, id16('abcd'[claimCommits]!), { anchor: w.L1, base_blob: w.bx, ranges: [[1 + claimCommits, 1 + claimCommits]] }),
          claimL(P1, E1, ++seq, S2, id16('wxyz'[claimCommits]!), { anchor: w.L1, base_blob: w.bx, ranges: [[10 + claimCommits, 10 + claimCommits]] })]
        : [line({ id: `${P1}/${E1}/${++seq}`, type: 'note', target: null, text: 'n' })];
      if (withClaims) claimCommits++;
      const c = draft(w.L1, W(P1, E1, ++seq), lines);
      s = foldCommit(s, c, P1, await res.resolve(s, c)).state;
    }
    assert.equal(claimCommits, 4);
    assert.equal(reads, 4, 'one cat-file --batch per commit with claim ops');
    const fo = jobs.filter((j) => j.kind === 'fold_overlap');
    assert.equal(fo.length, 4, 'one fold_overlap job per commit with claim ops');
    assert.ok(fo.every((j) => j.priority === 'bg' && j.deadline === null), 'at priority bg with no deadline');
    assert.equal(jobs.length, 4, 'commits without claim ops cost none');
  } finally {
    repo.readBlobs = readBlobs;
    await svc.close();
  }
});

test('foldOverlapBatch: one fold_overlap job per batch, a missing blob is { missing }, a job that does not answer throws (R4-26, 04 §6)', T, async () => {
  const w = W0();
  const jobs: string[] = [];
  const inner = await inlineWorkers(await testRegionRuntime());
  let crash = false;
  const counting: RegionWorkers = {
    run: (async (job: RegionJob, p, d) => { jobs.push(`${job.kind}/${p}/${String(d)}`); return crash ? { kind: 'crashed' } : inner.run(job, p, d); }) as RegionWorkers['run'],
    availability: () => inner.availability(),
    close: () => inner.close(),
  };
  const svc = await unitService({ repo: w.repo, workers: counting });
  try {
    const c1: OverlapClaim = { granularity: 'block', anchorBlob: w.bx, ranges: [[5, 8]], tombstones: [] };
    const c2: OverlapClaim = { granularity: 'block', anchorBlob: w.by, ranges: [[7, 7]], tombstones: [] };
    const c3: OverlapClaim = { granularity: 'block', anchorBlob: w.by, ranges: [[19, 20]], tombstones: [] };
    assert.deepEqual(await foldOverlapBatch(svc.s, []), [], 'no pairs: no job');
    assert.deepEqual(jobs, []);
    const lines = new Map([[w.bx, lineArray(X)], [w.by, lineArray(Y)]]);
    const want = [foldOverlap(c1, c2, lines), foldOverlap(c1, c3, lines)];
    assert.deepEqual(want, [true, false]);
    assert.deepEqual(await foldOverlapBatch(svc.s, [{ c1, c2 }, { c1, c2: c3 }]), want, 'the worker answers equal foldOverlap in process');
    assert.deepEqual(jobs, ['fold_overlap/bg/null'], 'one job at bg with no deadline');
    const ghost = 'deadbeef'.repeat(5) as Oid;
    assert.deepEqual(await foldOverlapBatch(svc.s, [{ c1, c2: { ...c2, anchorBlob: ghost } }]), { missing: ghost }, 'a missing blob');
    crash = true;
    await assert.rejects(foldOverlapBatch(svc.s, [{ c1, c2 }]), /did not answer/, 'fail-closed');
  } finally {
    await svc.close();
  }
});
