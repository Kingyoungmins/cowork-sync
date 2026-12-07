// Task 14 (Plan 4): Algorithm EMIT (computeClaims — the fill per confirmed draft and per own HELD record at
// the board commit being built, 04-regions §3.5), claimPrecheck (REG-22 at the leased tip) and saveReleaseDue
// (PRO-32 (a)–(b)). A real RegionService with inline workers; every stored-blob read is warmed into the shared
// TableCache with its real (inline-parsed) table, so no git process runs and no object is written (REG-35).
// The claim host view is the labels tests' partial assembly. Claim ids are lowercase base32 ^[a-z2-7]{16}$
// (R4-24): the spec's "k"/"k'" are spelled K1/KNEW here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PeerId } from '../../src/board/ids.js';
import { isAbsentPathForm, type ClaimLabel } from '../../src/board/ops.js';
import { initialFoldState, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { FileMode, TreeMap } from '../../src/git/repo.js';
import type { Log } from '../../src/ports/log.js';
import { randomHex, randomInt, seededRandom } from '../../src/ports/random.js';
import { clockBudgets, testBudgetInjector, type BudgetInjector } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import { lineArray } from '../../src/regions/lines.js';
import { mapRangesLines } from '../../src/regions/mapper.js';
import { RegionService } from '../../src/regions/service.js';
import { SnapshotStore } from '../../src/regions/snapshots.js';
import type { DiskSnapshotId } from '../../src/regions/types.js';
import { inlineWorkers } from '../../src/regions/worker/inline.js';
import { claimPrecheck, computeClaims, saveReleaseDue } from '../../src/claims/emit.js';
import type { ClaimHostView } from '../../src/claims/host.js';
import { ClaimStore } from '../../src/claims/store.js';
import type { Draft } from '../../src/claims/types.js';
import { blobIdOf, testRegionRuntime, testSnapshot } from '../helpers/regionRuntime.js';
import { PLAIN_ATTRS, UNIT_EPOCH_BASE } from '../helpers/regionUnitService.js';
import { VirtualClock } from '../sim/vclock.js';

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };

const P0 = '02222222222222222222222222222222' as PeerId;
const P1 = '03333333333333333333333333333333' as PeerId;
const EP = 'e'.repeat(32);
const SEAT0 = 'a2b2c2d2e2f2a2b2c2d2e2f2a2b2c2d2';
const M15_PATH = 'src/m.py';
const RS = 'rs-1';
const LABEL_B: ClaimLabel = { kind: 'function', qualname: 'b', simple: 'b', type: '', disc: '' };
const TIP = parseOid('b'.repeat(40));   // the leased tip (a board-only push's anchor)
const L1 = parseOid('a'.repeat(40));    // a record's base_blob (the anchor tree's blob)
const LIVE = parseOid('9'.repeat(40));  // the code push's anchor (C)
const A1 = parseOid('6'.repeat(40));    // a record's anchor: the live-code commit whose tree holds base_blob L1
const K1 = 'kaaaaaaaaaaaaaab';
const KP1 = 'kaaaaaaaaaaaaaaf';
const KNEW = 'kaaaaaaaaaaaaaad';

const buf = (ls: readonly string[]): Buffer => Buffer.from(ls.join('\n') + '\n', 'utf8');
/** M15 (plan doc Notes): 15 rows; unit a rows 1–2, b rows 5–7, c rows 10–15; rows 3, 4, 8, 9 blank. */
const M15 = (): Buffer => buf(['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v']);
const withRow = (b: Buffer, row: number, text: string): Buffer => {
  const parts = b.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  parts[row - 1] = text;
  return buf(parts);
};
const deleted = (b: Buffer, lo: number, hi: number): Buffer => {
  const parts = b.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return buf([...parts.slice(0, lo - 1), ...parts.slice(hi)]);
};
const inserted = (b: Buffer, at: number, rows: readonly string[]): Buffer => {
  const parts = b.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return buf([...parts.slice(0, at), ...rows, ...parts.slice(at)]);
};
const M15_B2 = (): Buffer => withRow(M15(), 6, '    y = x + 2');        // M15{6:    y = x + 2}
const M15_ERR6 = (): Buffer => withRow(M15(), 6, '    y = (x + 1');     // the unclosed-paren row (S7 shape)
const M15_UP4 = (): Buffer => inserted(M15(), 0, ['def z():', '    return 0', '', '']);   // b at rows 9–11
/** M15↓b: b moved after c — b at rows 13–15. */
const M15_MOV = (): Buffer => buf(['def a():', '    return 1', '', '', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v', 'def b(x):', '    y = x + 1', '    return y']);
const M15_MIN59 = (): Buffer => deleted(M15(), 5, 9);   // rows 5–9 gone (b and the blanks)
const M15_D = (): Buffer => buf([...M15().toString('utf8').split('\n').filter((l, i, a) => !(i === a.length - 1 && l === '')), '', '', 'def d():', '    return 4']);   // d at rows 18–19
const M15_DRIFT = (n: number): Buffer => Buffer.concat([M15(), buf(Array.from({ length: n }, (_, i) => `w = ${i}`))]);
const short250 = (): Buffer => buf(Array.from({ length: 250 }, (_, i) => `line ${i}`));
const short251 = (): Buffer => Buffer.concat([short250(), buf(['tail'])]);

/** The repo stand-in: any git call is a test failure (every stored-blob read is warmed into the cache). */
const NO_REPO = new Proxy({}, { get: (_t, prop) => { throw new Error(`emit test touched repo.${String(prop)}`); } }) as never;

/** The suite's one RegionService (inline workers over the pinned grammars, a VirtualClock: no budget expires
 *  unless a test injects the overrun). The content store is process-wide shared: a second service over the
 *  same snapshots shares the snapshots and gets a fresh TableCache. */
async function svc(inject?: BudgetInjector): Promise<{ s: RegionService; snapshots: SnapshotStore; cache: TableCache; close(): Promise<void> }> {
  const runtime = await testRegionRuntime();
  const workers = await inlineWorkers(runtime);
  const snapshots = new SnapshotStore();
  const cache = new TableCache();
  const clock = new VirtualClock();
  const log: Log = { write: () => undefined };
  const attrs = async (epochBase: Oid) => ({ epochBase, get: () => PLAIN_ATTRS });
  const s = new RegionService({
    repo: NO_REPO, workers, budgets: clockBudgets(clock, inject), cache, snapshots, regionSpec: runtime.regionSpec, log, clock,
    attrs, privateIndex: 'unused-private-index', onBudget: () => undefined,
  });
  return { s, snapshots, cache, close: async () => workers.close() };
}

test('emit suite', T10, async (t) => {
  const S = await svc();
  t.after(async () => { await S.close(); });

  /** Warms `bytes` under `oid` with its real inline-parsed table into the cache (the oid-side entry): the
   *  service's table and lines answer for the snapshot id, and the cache's for the oid, without git. */
  const warm = async (oid: Oid, path: string, bytes: Buffer): Promise<void> => {
    const id = testSnapshot(S.snapshots, path, bytes);
    const tb = await S.s.table(id, path, { epochBase: UNIT_EPOCH_BASE });
    S.cache.put(oid, path, tb, lineArray(bytes));
  };

  const newStore = (): ClaimStore => new ClaimStore(S.snapshots, S.cache, seededRandom('emit'));

  const treeMap = (entries: ReadonlyArray<readonly [string, Oid]>): TreeMap =>
    new Map(entries.map(([p, oid]) => [p, { path: p, mode: '100644' as FileMode, oid }]));

  const recFor = (id: string, o: Partial<ClaimRec> = {}): ClaimRec => ({
    path: M15_PATH, anchor: TIP, base_blob: L1, ranges: [[5, 7]], tombstones: [], granularity: 'symbol', label: LABEL_B,
    regionSpec: RS, cs_id: `${SEAT0}/1`, holder: { peer: P0, epoch: EP, seat: SEAT0, agent: 'main' }, op_id: `${P0}/${EP}/5`,
    state: 'HELD', ...o,
  });
  const recState = (o: Record<string, ClaimRec> = {}): FoldState => {
    const s = initialFoldState(genesisProtocol(12, RS));
    Object.assign(s.claims, o);
    return s;
  };
  const draftFor = (srcBlob: DiskSnapshotId, o: Partial<Draft> = {}): Omit<Draft, 'confirmSeq'> => ({
    claimId: KNEW, seat: { peer: P0, seat: SEAT0 }, agent: 'main', csId: `${SEAT0}/1`, path: M15_PATH,
    srcBlob, srcRanges: [[5, 7]], granularity: 'symbol', label: LABEL_B, ...o,
  });

  const hostOf = (store: ClaimStore, state: FoldState): ClaimHostView => ({
    repo: NO_REPO, regions: S.s, store, self: P0, epoch: EP, regionSpec: RS,
    hasClaimSlot: () => false,
    fold: () => ({ tip: TIP, state, order: new Map() }),
    view: () => null,
    scope: () => 'LIVE',
    epochBase: () => UNIT_EPOCH_BASE,
    tipMap: () => new Map(),
    localSeats: (): ReadonlySet<string> => new Set([SEAT0]),
    peerDisplay: (p: PeerId): string => String(p),
    attribution: null, suspect: null, breach: null,
    flags: { perPcForeignness: false, matchByLabel: false, skipChecks: new Set() },
    raise: () => undefined,
    trace: { emit: () => undefined }, log: { write: () => undefined },
  }) as unknown as ClaimHostView;

  const run = (host: ClaimHostView, liveTree: TreeMap, changed: readonly string[], state: FoldState, liveCode: Oid = LIVE) =>
    computeClaims({ host, liveCode, liveTree, changedPaths: new Set(changed), state });

  await t.test('EMIT on a board-only push snaps the draft\'s image to TIP\'s leaf unit, anchor = TIP', async () => {
    const store = newStore();
    const tipOid = blobIdOf(M15());
    await warm(tipOid, M15_PATH, M15());
    store.putDraft(draftFor(testSnapshot(S.snapshots, M15_PATH, M15_B2())));
    const plan = await run(hostOf(store, recState()), treeMap([[M15_PATH, tipOid]]), [], recState(), TIP);
    assert.equal(plan.fill.length, 1);
    assert.deepEqual(plan.fill[0]!.content, {
      type: 'claim', claim_id: KNEW, path: M15_PATH, anchor: TIP, base_blob: tipOid, ranges: [[5, 7]], tombstones: [],
      granularity: 'symbol', label: LABEL_B, regionSpec: RS, cs_id: `${SEAT0}/1`,
      holder: { peer: P0, seat: SEAT0, agent: 'main' },
    });
    assert.ok(!('reserved_for_req' in plan.fill[0]!.content));
    assert.deepEqual(plan.localOnly, []);
    assert.deepEqual(plan.drift, []);
  });

  await t.test('EMIT at the code push re-anchors onto C with the same claim_id', async () => {
    const store = newStore();
    const cOid = blobIdOf(M15_UP4());
    await warm(L1, M15_PATH, M15());
    await warm(cOid, M15_PATH, M15_UP4());
    const state = recState({ [K1]: recFor(K1) });
    const plan = await run(hostOf(store, state), treeMap([[M15_PATH, cOid]]), [M15_PATH], state);
    assert.equal(plan.fill.length, 1);
    const f = plan.fill[0]!.content;
    assert.equal(f.claim_id, K1, 'the same claim_id');
    assert.equal(f.anchor, LIVE);
    assert.equal(f.base_blob, cOid);
    assert.deepEqual(f.ranges, [[9, 11]]);
  });

  await t.test('the image is one direct fold-mode mapping, never composed through A[p] and never time-capped', async () => {
    const store = newStore();
    const r = seededRandom('emit-direct');
    let used = 0;
    for (let i = 0; i < 200; i++) {
      const n = 24 + randomInt(r, 12);
      const src: string[] = Array.from({ length: n }, (_, k) => `row ${k} ${randomHex(r, 2)}`);
      const cut = 4 + randomInt(r, n - 12);
      const a = [...src.slice(0, cut), ...src.slice(cut + 2 + randomInt(r, 3))];
      const tt = [`head ${randomHex(r, 2)}`, `head2 ${randomHex(r, 2)}`, ...a, `tail ${randomHex(r, 2)}`, `tail2 ${randomHex(r, 2)}`];
      const srcOid = blobIdOf(buf(src));
      const tOid = blobIdOf(buf(tt));
      await warm(srcOid, M15_PATH, buf(src));
      await warm(tOid, M15_PATH, buf(tt));
      const ranges: Array<[number, number]> = [[8, 12]];
      const state = recState({ [K1]: recFor(K1, { base_blob: srcOid, ranges, granularity: 'block' }) });
      const plan = await run(hostOf(store, state), treeMap([[M15_PATH, tOid]]), [M15_PATH], state);
      const direct = mapRangesLines(lineArray(buf(src)), lineArray(buf(tt)), ranges, 'fold');
      if (typeof direct === 'string') continue;   // never with these shapes; guard anyway
      used++;
      assert.equal(plan.fill.length, 1, `triple ${i}: one fill`);
      assert.deepEqual(plan.fill[0]!.content.ranges, direct.map(([lo, hi]) => [lo, hi] as [number, number]), `triple ${i}: the direct mapping`);
    }
    assert.ok(used >= 190, `most triples map (used ${used})`);
    // The composed chain (through an intermediate A) loses where the direct mapping succeeds: with A holding
    // 5,001 rows T never keeps, hop 1 passes D_CAP and gives up (WHOLE_FILE) while the direct mapping answers.
    let differs = 0;
    for (let i = 0; i < 5; i++) {
      const src: string[] = Array.from({ length: 3_000 }, (_, k) => `row ${k} d${i}`);
      const a = [...src.slice(0, 1_500), ...Array.from({ length: 5_001 }, (_, k) => `filler ${k} ${i}`), ...src.slice(1_500)];
      const ranges: Array<[number, number]> = [[100, 110]];
      const img1 = mapRangesLines(lineArray(buf(src)), lineArray(buf(a)), ranges, 'fold');
      if (img1 !== 'WHOLE_FILE') continue;   // the composed chain gives up in hop 1 (D > D_CAP)
      const direct = mapRangesLines(lineArray(buf(src)), lineArray(buf(src)), ranges, 'fold');
      assert.notEqual(direct, 'WHOLE_FILE', `triple ${i}: the direct mapping succeeds`);
      differs++;
    }
    assert.equal(differs, 5, 'the composed mapping differs from the direct one (it gives up; the direct mapping answers)');
    // Fold mode takes no deadline: an expired 'map' budget changes no fill (REG-22's last clause).
    const inj = testBudgetInjector();
    inj.expire('map', 1000);
    const S2 = await svc(inj);
    try {
      const store2 = new ClaimStore(S2.snapshots, S2.cache, seededRandom('emit'));
      const warm2 = async (oid: Oid, bytes: Buffer): Promise<void> => {
        const tb = await S2.s.table(testSnapshot(S2.snapshots, M15_PATH, bytes), M15_PATH, { epochBase: UNIT_EPOCH_BASE });
        S2.cache.put(oid, M15_PATH, tb, lineArray(bytes));
      };
      const cOid = blobIdOf(M15_UP4());
      await warm2(L1, M15());
      await warm2(cOid, M15_UP4());
      await warm2(cOid, M15_UP4());   // S2's cache starts fresh: warm both sides again after the budget is spent
      const state = recState({ [K1]: recFor(K1) });
      const plan = await computeClaims({ host: hostOf(store2, state), liveCode: LIVE, liveTree: treeMap([[M15_PATH, cOid]]), changedPaths: new Set([M15_PATH]), state });
      assert.deepEqual(plan.fill.map((f) => f.content.ranges), [[[9, 11]]], 'the fills are unchanged under expired map budgets');
    } finally {
      await S2.close();
    }
  });

  await t.test('a new unit stays local-only until a live code commit contains it', async () => {
    const store = newStore();
    store.putDraft(draftFor(testSnapshot(S.snapshots, M15_PATH, M15_D()), { srcRanges: [[18, 19]] }));
    const boardOnly = await run(hostOf(store, recState()), treeMap([[M15_PATH, blobIdOf(M15())]]), [], recState(), TIP);
    assert.deepEqual(boardOnly.fill, [], 'TIP lacks d: no fill');
    assert.deepEqual(boardOnly.localOnly, [KNEW]);
    const cOid = blobIdOf(M15_D());
    await warm(cOid, M15_PATH, M15_D());
    const push = await run(hostOf(store, recState()), treeMap([[M15_PATH, cOid]]), [M15_PATH], recState());
    assert.deepEqual(push.localOnly, []);
    assert.equal(push.fill.length, 1);
    assert.deepEqual(push.fill[0]!.content.ranges, [[18, 19]]);
  });

  await t.test('snapping uses the last-good table under error spans, else file', async () => {
    const store = newStore();
    const p = 'src/err6.py';   // a unique path: the shared content store's path-indexed lastGood of this suite's
    // earlier tables must not answer this test (an earlier table has no error spans and would win the lookup).
    const tOid = blobIdOf(M15_ERR6());
    await warm(tOid, p, M15_ERR6());
    store.putDraft(draftFor(testSnapshot(S.snapshots, p, M15()), { path: p }));
    const bare = await run(hostOf(store, recState({ [K1]: recFor(K1, { path: p }) })), treeMap([[p, tOid]]), [], recState(), TIP);
    assert.equal(bare.fill[0]!.content.granularity, 'file', 'no cached table: the whole file');
    assert.deepEqual(bare.fill[0]!.content.ranges, [[1, 15]]);
    // The path's last-good table (M15, error-free): warming its bytes under its own oid registers the table
    // under the path (TableCache.lastGood reads the path index), so the draft maps to [[5,7]] again.
    await warm(blobIdOf(M15()), p, M15());
    const warmed = await run(hostOf(store, recState({ [K1]: recFor(K1, { path: p }) })), treeMap([[p, tOid]]), [], recState(), TIP);
    assert.equal(warmed.fill[0]!.content.granularity, 'symbol');
    assert.deepEqual(warmed.fill[0]!.content.ranges, [[5, 7]]);
  });

  await t.test('a file claim covers [[1, lineCount(T)]]', async () => {
    const store = newStore();
    const tOid = blobIdOf(short251());
    await warm(tOid, 'docs/short.md', short251());
    store.putDraft(draftFor(testSnapshot(S.snapshots, 'docs/short.md', short250()), { path: 'docs/short.md', srcRanges: [[1, 250]], granularity: 'file' }));
    const plan = await run(hostOf(store, recState()), treeMap([['docs/short.md', tOid]]), [], recState(), TIP);
    assert.equal(plan.fill.length, 1);
    assert.deepEqual(plan.fill[0]!.content.ranges, [[1, 251]]);
    assert.equal(plan.fill[0]!.content.granularity, 'file');
  });

  await t.test('a range all of whose lines the seat deleted becomes a tombstone at its last anchor', async () => {
    const store = newStore();
    const tOid = blobIdOf(M15_MIN59());
    await warm(L1, M15_PATH, M15());
    await warm(tOid, M15_PATH, M15_MIN59());
    // The record's last anchor is its live-code commit A1 (base blob L1 = A1:src/m.py): a tombstone keeps that commit
    // (04 §3.5 "each tombstone keeping its own anchor", glossary §7 tombstones[{anchor, ranges}], C4-16), never the blob.
    const state = recState({ [K1]: recFor(K1, { anchor: A1 }) });
    const plan = await run(hostOf(store, state), treeMap([[M15_PATH, tOid]]), [M15_PATH], state);
    assert.equal(plan.fill.length, 1);
    const f = plan.fill[0]!.content;
    assert.deepEqual(f.ranges, []);
    assert.deepEqual(f.tombstones, [{ anchor: A1, ranges: [[5, 7]] }]);
    assert.equal(f.base_blob, tOid, 'base_blob non-null: the path exists');
  });

  await t.test('a move within a file fills the old-location tombstone and the new-location claim together', async () => {
    const store = newStore();
    const tOid = blobIdOf(M15_MOV());
    await warm(L1, M15_PATH, M15());
    await warm(tOid, M15_PATH, M15_MOV());
    const state = recState({ [K1]: recFor(K1, { anchor: A1 }) });
    store.putDraft(draftFor(testSnapshot(S.snapshots, M15_PATH, M15_MOV()), { srcRanges: [[13, 15]] }));
    const plan = await run(hostOf(store, state), treeMap([[M15_PATH, tOid]]), [M15_PATH], state);
    assert.equal(plan.fill.length, 2, 'one EmitPlan.fill holds both');
    const tomb = plan.fill.find((f) => f.claimId === K1)!.content;
    assert.deepEqual(tomb.ranges, []);
    assert.deepEqual(tomb.tombstones, [{ anchor: A1, ranges: [[5, 7]] }], 'the tombstone keeps the record’s anchor commit');
    const moved = plan.fill.find((f) => f.claimId === KNEW)!.content;
    assert.deepEqual(moved.ranges, [[13, 15]]);
  });

  await t.test('a whole-file move uses the absent-path form', async () => {
    const store = newStore();
    const nOid = blobIdOf(M15());
    await warm(nOid, 'src/n.py', M15());
    const state = recState({ [K1]: recFor(K1, { anchor: A1 }) });
    store.putDraft(draftFor(testSnapshot(S.snapshots, 'src/n.py', M15()), { path: 'src/n.py', srcRanges: [[5, 7]] }));
    const plan = await run(hostOf(store, state), treeMap([['src/n.py', nOid]]), [M15_PATH, 'src/n.py'], state);
    assert.equal(plan.fill.length, 2);
    const old = plan.fill.find((f) => f.claimId === K1)!.content;
    assert.equal(old.base_blob, null);
    assert.deepEqual(old.ranges, []);
    assert.deepEqual(old.tombstones, [{ anchor: A1, ranges: [[5, 7]] }], 'the absent-path tombstone keeps the record’s anchor commit');
    assert.equal(isAbsentPathForm(old), true);
    const moved = plan.fill.find((f) => f.claimId === KNEW)!.content;
    assert.equal(moved.path, 'src/n.py');
    assert.deepEqual(moved.ranges, [[5, 7]]);
  });

  await t.test('a drift re-anchor maps the image only, past D_reanchor', async () => {
    const store = newStore();
    await warm(L1, M15_PATH, M15());
    const state = recState({ [K1]: recFor(K1) });
    const far = blobIdOf(M15_DRIFT(1_001));
    await warm(far, M15_PATH, M15_DRIFT(1_001));
    const driftPlan = await run(hostOf(store, state), treeMap([[M15_PATH, far]]), [], state, TIP);
    assert.deepEqual(driftPlan.drift, [K1], '1,001 appended rows: past D_reanchor');
    assert.equal(driftPlan.fill.length, 1);
    assert.deepEqual(driftPlan.fill[0]!.content.ranges, [[5, 7]], 'the image, unsnapped at the new anchor');
    const near = blobIdOf(M15_DRIFT(1_000));
    await warm(near, M15_PATH, M15_DRIFT(1_000));
    const calm = await run(hostOf(store, state), treeMap([[M15_PATH, near]]), [], state, TIP);
    assert.deepEqual(calm.drift, [], '1,000 rows: not past D_reanchor');
    assert.deepEqual(calm.fill, []);
  });

  await t.test('no re-anchor onto a non-LIVE path', async () => {
    const store = newStore();
    const state = recState({ [K1]: recFor(K1) });
    const host = {
      ...hostOf(store, state),
      scope: (p: string): 'LIVE' | 'QUARANTINED' => (p === M15_PATH ? 'QUARANTINED' : 'LIVE'),
    } as unknown as ClaimHostView;
    const plan = await run(host, treeMap([[M15_PATH, blobIdOf(M15_UP4())]]), [M15_PATH], state);
    assert.deepEqual(plan, { fill: [], localOnly: [], drift: [] }, 'no fill, no localOnly: the record keeps its anchor');
  });

  await t.test('claimPrecheck is the fold\'s validity test at the leased tip', async () => {
    const store = newStore();
    await warm(L1, M15_PATH, M15());
    const host = hostOf(store, recState());
    const op = {
      type: 'claim' as const, claim_id: K1, path: M15_PATH, anchor: LIVE, base_blob: L1,
      ranges: [[5, 7]] as Array<[number, number]>, tombstones: [] as Array<{ anchor: string; ranges: Array<[number, number]> }>,
      granularity: 'symbol' as const, label: LABEL_B, regionSpec: RS, cs_id: `${SEAT0}/2`,
      holder: { peer: P0, seat: SEAT0, agent: 'main' },
    };
    const side = (o: Partial<{ state: ClaimRec['state']; peer: PeerId; seat: string; granularity: 'symbol' | 'block' | 'file'; path: string; ranges: Array<[number, number]> }>): ClaimRec =>
      recFor(KP1, { state: o.state ?? 'HELD', holder: { peer: o.peer ?? P1, epoch: EP, seat: o.seat ?? 't1', agent: 'x' }, granularity: o.granularity ?? 'symbol', path: o.path ?? M15_PATH, ranges: o.ranges ?? [[5, 7]] });
    const st = (rec: ClaimRec): FoldState => recState({ [KP1]: rec });
    assert.deepEqual(claimPrecheck([op], st(side({})), host).map((x) => x.overlaps), [KP1], 'p1\'s HELD [[5,7]]@L1 overlaps');
    assert.deepEqual(claimPrecheck([op], st(side({ path: 'src/other.py' })), host), [], 'a claim on another path does not');
    assert.deepEqual(claimPrecheck([op], st(side({ state: 'STALE' })), host), [], 'a STALE record never overlaps');
    assert.deepEqual(claimPrecheck([op], st(side({ peer: P0, seat: SEAT0 })), host), [], 'a claim of the same seat does not');
    assert.equal(claimPrecheck([op], st(side({ granularity: 'file' })), host).length, 1, 'a file claim overlaps whatever the ranges');
  });

  await t.test('F4-73: a precheck pair whose foreign anchor lines are not cached is undecided, not a throw', async () => {
    const store = newStore();
    const y = blobIdOf(M15_B2());
    await warm(y, M15_PATH, M15_B2());   // the op's own anchor blob is cached; the foreign record's X is not
    const x = parseOid('c'.repeat(40));
    const host = hostOf(store, recState());
    const op = {
      type: 'claim' as const, claim_id: KNEW, path: M15_PATH, anchor: LIVE, base_blob: y,
      ranges: [[5, 7]] as Array<[number, number]>, tombstones: [] as Array<{ anchor: string; ranges: Array<[number, number]> }>,
      granularity: 'symbol' as const, label: LABEL_B, regionSpec: RS, cs_id: `${SEAT0}/2`,
      holder: { peer: P0, seat: SEAT0, agent: 'main' },
    };
    const foreign = recFor(KP1, { base_blob: x, holder: { peer: P1, epoch: EP, seat: 't1', agent: 'x' }, cs_id: 't1/1' });
    const out = claimPrecheck([op], recState({ [KP1]: foreign }), host);
    assert.deepEqual(out, [], 'the undecided pair does not block here (the fold decides at landing, PRO-17)');
    // A decidable pair next to it still blocks: a second foreign record on the op's own (cached) anchor blob.
    const decidable = recFor(K1, { base_blob: y, holder: { peer: P1, epoch: EP, seat: 't2', agent: 'x' }, cs_id: 't2/1' });
    assert.deepEqual(claimPrecheck([op], recState({ [KP1]: foreign, [K1]: decidable }), host).map((f) => f.overlaps), [K1], 'only the decidable pair blocks');
  });

  await t.test('C4-16 (F4-12): claimPrecheck resolves a tombstone\'s anchor blob through anchor:path, never the commit oid', async () => {
    const store = newStore();
    await warm(L1, M15_PATH, M15());
    const host = hostOf(store, recState());
    const C = parseOid('7'.repeat(40));   // the tombstone's anchor: a live code commit whose tree holds src/m.py = L1
    const op = {
      type: 'claim' as const, claim_id: KNEW, path: M15_PATH, anchor: LIVE, base_blob: L1,
      ranges: [[5, 7]] as Array<[number, number]>, tombstones: [] as Array<{ anchor: string; ranges: Array<[number, number]> }>,
      granularity: 'symbol' as const, label: LABEL_B, regionSpec: RS, cs_id: `${SEAT0}/2`,
      holder: { peer: P0, seat: SEAT0, agent: 'main' },
    };
    // p1's record: b moved away (no ranges), its tombstone [[5,7]] at commit C — the rows the op claims again.
    const moved = recFor(KP1, { ranges: [], tombstones: [{ anchor: C, ranges: [[5, 7]] }], holder: { peer: P1, epoch: EP, seat: 't1', agent: 'x' }, cs_id: 't1/1' });
    const tombs = new Map([[`${C}:${M15_PATH}`, L1]]);
    assert.deepEqual(claimPrecheck([op], recState({ [KP1]: moved }), host, tombs).map((f) => f.overlaps), [KP1], 'the tombstone at C (blob L1) blocks the op on L1 [[5,7]]');
    assert.deepEqual(claimPrecheck([op], recState({ [KP1]: moved }), host, new Map()), [], 'an unresolved tombstone anchor is undecided: no block here');
  });

  await t.test('SPEC I-1: a tombstone whose blob differs from the op\'s is mapped from its own blob — a block, or undecided when its lines are missing, never a throw', async () => {
    const store = newStore();
    const host = hostOf(store, recState());
    const oldOid = blobIdOf(M15());              // the tombstone's blob X (b at rows 5–7)
    const newOid = blobIdOf(M15_UP4());          // the op's anchor blob Y (b at rows 9–11)
    await warm(oldOid, M15_PATH, M15());
    await warm(newOid, M15_PATH, M15_UP4());
    const C = parseOid('7'.repeat(40));          // the tombstone's anchor commit: C:src/m.py = X
    const op = {
      type: 'claim' as const, claim_id: KNEW, path: M15_PATH, anchor: LIVE, base_blob: newOid,
      ranges: [[9, 11]] as Array<[number, number]>, tombstones: [] as Array<{ anchor: string; ranges: Array<[number, number]> }>,
      granularity: 'symbol' as const, label: LABEL_B, regionSpec: RS, cs_id: `${SEAT0}/2`,
      holder: { peer: P0, seat: SEAT0, agent: 'main' },
    };
    const tombs = new Map([[`${C}:${M15_PATH}`, oldOid]]);
    // (1) A moved-away record still on the path (REG-10: base_blob = its tip's Y, no ranges, a tombstone at C).
    const moved = recFor(KP1, { base_blob: newOid, ranges: [], tombstones: [{ anchor: C, ranges: [[5, 7]] }], holder: { peer: P1, epoch: EP, seat: 't1', agent: 'x' }, cs_id: 't1/1' });
    assert.deepEqual(claimPrecheck([op], recState({ [KP1]: moved }), host, tombs).map((f) => f.overlaps), [KP1], 'X [[5,7]] maps onto Y [[9,11]]: a block');
    // (2) An absent-path record (base_blob null) blocks through its tombstone the same way.
    const absent = recFor(KP1, { base_blob: null, ranges: [], tombstones: [{ anchor: C, ranges: [[5, 7]] }], holder: { peer: P1, epoch: EP, seat: 't1', agent: 'x' }, cs_id: 't1/1' });
    assert.deepEqual(claimPrecheck([op], recState({ [KP1]: absent }), host, tombs).map((f) => f.overlaps), [KP1], 'the absent-path record blocks too');
    // (3) X's lines missing (neither cached nor loaded): undecided, no throw.
    const gone = parseOid('5'.repeat(40));
    assert.deepEqual(claimPrecheck([op], recState({ [KP1]: moved }), host, new Map([[`${C}:${M15_PATH}`, gone]])), [], 'undecided');
  });

  await t.test('saveReleaseDue implements PRO-32 (a)–(b)', () => {
    const c = recFor(K1);
    assert.equal(saveReleaseDue(c, () => true, () => false), true, 'landed and no open CS');
    assert.equal(saveReleaseDue(c, () => false, () => false), false, 'not landed');
    assert.equal(saveReleaseDue(c, () => true, () => true), false, 'landed but an open CS on the path');
  });
});
