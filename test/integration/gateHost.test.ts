// The B1 gate through the production claimGateHost adapter over a real RegionService (F4 wave; 04-regions §3.7,
// REG-20, INV-FENCE glossary §21; Table 3's `claim` PREDICATE, 05-holds HLD-45). The unit gate tests hand-build a
// GateHost; these cells run the engine's adapter itself, so a read the adapter cannot serve (a path whose table is
// never cached — .ipynb, a filter or -text attribute — or a parse-budget overrun) is caught here: every such read
// must fail closed (a WHOLE_FILE touch), never read as "no hunks" (F4-30).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimGateHost, gate, regionGate, type GateHost } from '../../src/claims/gate.js';
import { csAttribution } from '../../src/claims/attribution.js';
import type { ClaimHostView } from '../../src/claims/host.js';
import { ClaimStore } from '../../src/claims/store.js';
import { initialFoldState, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { PeerId } from '../../src/board/ids.js';
import type { AttrSnapshot, PathAttrs } from '../../src/data/attrs.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { GitRepo, TreeEntry } from '../../src/git/repo.js';
import type { HoldRecord } from '../../src/holds/record.js';
import type { Log } from '../../src/ports/log.js';
import { seededRandom } from '../../src/ports/random.js';
import { clockBudgets, testBudgetInjector, type BudgetInjector } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import type { RegionWorkers } from '../../src/regions/pool.js';
import { RegionService } from '../../src/regions/service.js';
import { SnapshotStore } from '../../src/regions/snapshots.js';
import type { DiskSnapshotId, Label } from '../../src/regions/types.js';
import { inlineWorkers } from '../../src/regions/worker/inline.js';
import { VirtualClock } from '../sim/vclock.js';
import { testRegionRuntime, testSnapshot } from '../helpers/regionRuntime.js';
import { PLAIN_ATTRS, UNIT_EPOCH_BASE } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const TIP = parseOid('f'.repeat(40));
const PROTOCOL = genesisProtocol(12, 'rs-1');
const HUMAN_CS = `${'1'.repeat(32)}/human/1`;
const LABEL = (qualname: string): Label => ({ kind: 'function', qualname, simple: qualname, type: 'fn', disc: '' });

/** Rows of `n` defs, two rows each (def + return), LF-terminated; `big` rewrites f_10's return (row 22) in place. */
const defs = (n: number, big = false): Buffer =>
  Buffer.from(`${Array.from({ length: n }, (_, i) => `def f_${i}():\n    return ${big && i === 10 ? '100' : i}`).join('\n')}\n`, 'utf8');

/** One path's attributes for the attribute stand-in (PLAIN_ATTRS elsewhere). */
type AttrsOf = (path: string) => PathAttrs;

interface Host {
  readonly s: RegionService;
  readonly snapshots: SnapshotStore;
  readonly store: ClaimStore;
  readonly host: GateHost;
  /** Counts of worker jobs by kind (the F4-60 spy). */
  readonly jobs: Map<string, number>;
  /** The service's onBudget calls, [path, budget]. */
  readonly raised: ReadonlyArray<readonly [string, string]>;
  readonly regionSpec: string;
  /** A stored blob the repo stand-in serves under `hex`. */
  add(hex: string, bytes: Buffer): Oid;
  snap(path: string, bytes: Buffer, owner?: string): DiskSnapshotId;
  setFold(state: FoldState | null, order?: ReadonlyMap<string, { height: number; line: number }>): void;
  close(): Promise<void>;
}

/** A RegionService over inline workers (a counting wrapper), a VirtualClock (nothing expires unless injected), a
 *  repo stand-in serving the test's stored blobs, and per-path attributes; the GateHost is claimGateHost itself. */
async function mk(o: { inject?: BudgetInjector; attrs?: AttrsOf; queuedHunksExpire?: boolean } = {}): Promise<Host> {
  const runtime = await testRegionRuntime();
  const inner = await inlineWorkers(runtime);
  const jobs = new Map<string, number>();
  const raised: Array<readonly [string, string]> = [];
  const workers: RegionWorkers = {
    run: (job, priority, deadline) => {
      jobs.set(job.kind, (jobs.get(job.kind) ?? 0) + 1);
      // queuedHunksExpire: a loaded pool — a timed 'hunks' job's deadline runs out while it waits in the queue.
      if (o.queuedHunksExpire === true && job.kind === 'hunks' && deadline !== null) return Promise.resolve({ kind: 'deadline' });
      return inner.run(job, priority, deadline);
    },
    availability: () => inner.availability(),
    close: () => inner.close(),
  };
  const blobs = new Map<string, Buffer>();
  const repo = {
    readBlobs: async (oids: readonly string[]) => oids.map((x) => {
      const b = blobs.get(x);
      if (b === undefined) throw new Error(`missing ${x}`);
      return b;
    }),
    hasObject: async (x: string) => blobs.has(x),
  } as unknown as GitRepo;
  const snapshots = new SnapshotStore();
  const clock = new VirtualClock();
  const log: Log = { write: () => undefined };
  const attrsOf: AttrsOf = o.attrs ?? (() => PLAIN_ATTRS);
  const attrs = async (epochBase: Oid): Promise<AttrSnapshot> => ({ epochBase, get: (p: string) => attrsOf(p) });
  const s = new RegionService({
    repo, workers, budgets: clockBudgets(clock, o.inject), cache: new TableCache(), snapshots, regionSpec: runtime.regionSpec, log, clock,
    attrs, privateIndex: 'unused-private-index', onBudget: (path, budget) => { raised.push([path, budget] as const); },
  });
  const store = new ClaimStore(snapshots, s.deps.cache, seededRandom('gate-host'));
  let fold: { tip: Oid; state: FoldState; order: ReadonlyMap<string, { height: number; line: number }> } | null = null;
  const view = {
    repo, regions: s, store, self: P1, epoch: 'ep-1', regionSpec: runtime.regionSpec,
    fold: () => fold, view: () => null,
    epochBase: () => UNIT_EPOCH_BASE,
    attribution: csAttribution,
    flags: { perPcForeignness: false, matchByLabel: false, skipChecks: new Set<1 | 2 | 3 | 4>() },
    trace: { emit: () => undefined }, log,
  } as unknown as ClaimHostView;
  return {
    s, snapshots, store, host: claimGateHost(view), jobs, raised, regionSpec: runtime.regionSpec,
    add: (hex, bytes) => {
      const oid = parseOid(hex);
      blobs.set(oid, bytes);
      return oid;
    },
    snap: (path, bytes, owner = 'test') => testSnapshot(snapshots, path, bytes, owner),
    setFold: (state, order = new Map()) => { fold = state === null ? null : { tip: TIP, state, order }; },
    close: () => workers.close(),
  };
}

/** A HELD folded claim of another daemon's seat on f_10 (rows 21–22 of `anchor`). */
const rec = (spec: string, path: string, anchor: Oid, o: Partial<ClaimRec> = {}): ClaimRec => ({
  path, anchor: parseOid('9'.repeat(40)), base_blob: anchor, ranges: [[21, 22]], tombstones: [], granularity: 'symbol',
  label: LABEL('f_10'), regionSpec: spec, cs_id: 'cs-x', op_id: 'op-x',
  holder: { peer: P2, epoch: 'ep-2', seat: '2', agent: 'main' }, state: 'HELD', ...o,
});
const entry = (path: string, oid: Oid): TreeEntry => ({ path, mode: '100644', oid });
/** A claim PIN over `path` (K3/K6 shape: H0 = A, H1 = R) guarded by `claim:X`. */
const pin = (path: string, h0: Record<string, Oid>, h1: Record<string, Oid>, csIds: readonly string[] = [HUMAN_CS]): HoldRecord => ({
  id: 'pin-1', rev: 1, owner: P1, kind: 'PIN', residence: 'ON_DISK', state: 'ACTIVE', offer: 'none', declines: 0, displaced_by: null,
  paths: [path], blobs: { h0, h1 }, guards: [{ name: 'claim:X', class: 'PREDICATE', owner: P2 }], origin: 'daemon', cs_ids: [...csIds],
  peer_authors: [], local_only: false, age_anchor: { since_rev: 1, anchor_wall_ms: 0, mono_accum_ms: 0 }, proto: 1,
} as HoldRecord);

const FILTERED: PathAttrs = { ...PLAIN_ATTRS, filter: 'lfs' };
const NOT_TEXT: PathAttrs = { ...PLAIN_ATTRS, text: 'unset' };
const ENCODED: PathAttrs = { ...PLAIN_ATTRS, workingTreeEncoding: 'UTF-16' };

/** The F4-30 path kinds: a table that is never cached (.ipynb; a filter, -text or working-tree-encoding attribute) and
 *  a parse overrun. */
const KINDS: ReadonlyArray<{ readonly name: string; readonly path: string; readonly attrs?: AttrsOf; readonly overrun?: boolean }> = [
  { name: '.ipynb (no table is ever cached)', path: 'nb.ipynb' },
  { name: 'a filter= path', path: 'big.py', attrs: (p) => (p === 'big.py' ? FILTERED : PLAIN_ATTRS) },
  { name: 'a -text path', path: 'raw.py', attrs: (p) => (p === 'raw.py' ? NOT_TEXT : PLAIN_ATTRS) },
  { name: 'a working-tree-encoding path', path: 'enc.py', attrs: (p) => (p === 'enc.py' ? ENCODED : PLAIN_ATTRS) },
  { name: 'a parse-budget overrun', path: 'p.py', overrun: true },
];

/** The host of one KINDS row with a HELD foreign claim X on f_10 of k.path; A/R are defs(60) and its f_10 edit. */
async function kindFixture(k: (typeof KINDS)[number]): Promise<{ f: Host; A: Oid; R: Oid }> {
  let inject: BudgetInjector | undefined;
  if (k.overrun === true) {
    inject = testBudgetInjector();
    inject.expire('parse', 1000);
  }
  const f = await mk({ ...(inject !== undefined ? { inject } : {}), ...(k.attrs !== undefined ? { attrs: k.attrs } : {}) });
  const A = f.add('c'.repeat(40), defs(60));
  const R = f.add('d'.repeat(40), defs(60, true));
  const state = initialFoldState(PROTOCOL);
  state.claims['X'] = rec(f.regionSpec, k.path, A);
  f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
  return { f, A, R };
}

for (const k of KINDS) {
  test(`F4-30: B1 through claimGateHost blocks a foreign-claim overlap on ${k.name} (INV-FENCE, REG-20)`, T, async () => {
    const { f, A, R } = await kindFixture(k);
    try {
      const r = await gate(f.host, [{ paths: [k.path], csIds: [HUMAN_CS], A: new Map([[k.path, entry(k.path, A)]]), R: new Map([[k.path, entry(k.path, R)]]) }], TIP);
      assert.deepEqual(r.blocked.map((b) => [b.csId, b.claimId]), [[HUMAN_CS, 'X']], `${k.name}: the edit of f_10 inside the foreign claim is blocked`);
    } finally {
      await f.close();
    }
  });

  test(`F4-30: claimStillBlocks through claimGateHost keeps the claim PIN on ${k.name} (Table 3 \`claim\`, HLD-45)`, T, async () => {
    const { f, A, R } = await kindFixture(k);
    try {
      const still = await regionGate(f.host).claimStillBlocks(pin(k.path, { [k.path]: A }, { [k.path]: R }));
      assert.equal(still, true, `${k.name}: the PIN B1 made stays blocked while the claim still touches`);
    } finally {
      await f.close();
    }
  });
}

test('F4-30: an unreadable A or R side is a WHOLE_FILE touch, never "no hunks"', T, async () => {
  const f = await mk();
  try {
    const A = f.add('c'.repeat(40), defs(60));
    const GONE = parseOid('0'.repeat(40));   // R names no object the store can serve
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec(f.regionSpec, 'p.py', A);
    f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
    const r = await gate(f.host, [{ paths: ['p.py'], csIds: [HUMAN_CS], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', GONE)]]) }], TIP);
    assert.deepEqual(r.blocked.map((b) => [b.claimId, b.reason]), [['X', 'degraded-whole-file']], 'an unreadable R blocks whole-file');
    const r2 = await gate(f.host, [{ paths: ['p.py'], csIds: [HUMAN_CS], A: new Map([['p.py', entry('p.py', GONE)]]), R: new Map([['p.py', entry('p.py', A)]]) }], TIP);
    assert.deepEqual(r2.blocked.map((b) => [b.claimId, b.reason]), [['X', 'degraded-whole-file']], 'an unreadable A blocks whole-file');
  } finally {
    await f.close();
  }
});

/** A host with P2's HELD claim X on f_10 of p.py; A/R are defs(60) and its f_10 edit. */
async function stillFixture(): Promise<{ f: Host; A: Oid; R: Oid }> {
  const f = await mk();
  const A = f.add('c'.repeat(40), defs(60));
  const R = f.add('d'.repeat(40), defs(60, true));
  const state = initialFoldState(PROTOCOL);
  state.claims['X'] = rec(f.regionSpec, 'p.py', A);
  f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
  return { f, A, R };
}

test('F4-35: claimStillBlocks makes B1\'s decision on a deletion PIN: B1 blocks the deletion, so the PIN stays (HLD-45)', T, async () => {
  const { f, A } = await stillFixture();
  try {
    const g = await gate(f.host, [{ paths: ['p.py'], csIds: [HUMAN_CS], A: new Map([['p.py', entry('p.py', A)]]), R: new Map() }], TIP);
    assert.deepEqual(g.blocked.map((b) => b.claimId), ['X'], 'B1 blocks the deletion');
    assert.equal(await regionGate(f.host).claimStillBlocks(pin('p.py', { 'p.py': A }, {})), true, 'a deletion PIN stays blocked');
  } finally {
    await f.close();
  }
});

test('F4-35: claimStillBlocks makes B1\'s decision on a new-file PIN: a new file degrades every claim on it (touch step 1)', T, async () => {
  const { f, R } = await stillFixture();
  try {
    const g = await gate(f.host, [{ paths: ['p.py'], csIds: [HUMAN_CS], A: new Map(), R: new Map([['p.py', entry('p.py', R)]]) }], TIP);
    assert.deepEqual(g.blocked.map((b) => [b.claimId, b.reason]), [['X', 'degraded-whole-file']], 'B1 blocks the new file');
    assert.equal(await regionGate(f.host).claimStillBlocks(pin('p.py', {}, { 'p.py': R })), true, 'a new-file PIN stays blocked');
  } finally {
    await f.close();
  }
});

test('F4-35: claimStillBlocks makes B1\'s decision on a granted CS bundled with another CS; the edit PIN control (PRO-19, HLD-45)', T, async () => {
  const { f, A, R } = await stillFixture();
  try {
    const port = regionGate(f.host);
    assert.equal(await port.claimStillBlocks(pin('p.py', { 'p.py': A }, { 'p.py': R })), true, 'the edit PIN control');
    const granted = initialFoldState(PROTOCOL);
    granted.claims['X'] = rec(f.regionSpec, 'p.py', A, { grant: { req_id: 'r1', grantee: { peer: P1, epoch: 'ep-1', seat: 'human' }, cs_id: 'cs-g', since_height: 1 } });
    f.setFold(granted, new Map([['X', { height: 10, line: 0 }]]));
    const g2 = await gate(f.host, [{ paths: ['p.py'], csIds: ['cs-g', 'cs-h'], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', R)]]) }], TIP);
    assert.deepEqual(g2.blocked.map((b) => b.csId), ['cs-g', 'cs-h'], 'B1 blocks a granted CS bundled with another CS');
    assert.equal(await port.claimStillBlocks(pin('p.py', { 'p.py': A }, { 'p.py': R }, ['cs-g', 'cs-h'])), true, 'the predicate agrees with B1');
    assert.equal(await port.claimStillBlocks(pin('p.py', { 'p.py': A }, { 'p.py': R }, ['cs-g'])), false, 'the granted CS alone is admitted, as at B1');
  } finally {
    await f.close();
  }
});

test('F4-37: a TENTATIVE draft whose snapshot is gone makes the gate answer whole-file (fail closed), never throw', T, async () => {
  const f = await mk();
  try {
    const S1 = 'a'.repeat(32);
    const S2 = 'b'.repeat(32);
    const A = f.add('c'.repeat(40), defs(60));
    const R = f.add('d'.repeat(40), defs(60, true));
    f.setFold(initialFoldState(PROTOCOL));
    const src = f.snap('p.py', defs(60), 'hook/1');
    f.store.putDraft({ claimId: 'SIB', seat: { peer: P1, seat: S1 }, agent: 'main', csId: `${S1}/3`, path: 'p.py', srcBlob: src, srcRanges: [[21, 22]], granularity: 'symbol', label: LABEL('f_10') });
    f.snapshots.release('hook/1');
    f.snapshots.release('claim/SIB');   // the snapshot behind the held draft is gone
    assert.throws(() => f.snapshots.bytes(src), /released/);
    const r = await gate(f.host, [{ paths: ['p.py'], csIds: [`${S2}/1`], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', R)]]) }], TIP);
    assert.deepEqual(r.blocked.map((b) => [b.csId, b.claimId, b.reason]), [[`${S2}/1`, 'SIB', 'degraded-whole-file']]);
  } finally {
    await f.close();
  }
});

test('F4-32 REG-21: an earlier sibling TENTATIVE claim blocks the later seat even when that seat holds an unrelated later draft whose raw srcRanges numbers collide', T, async () => {
  const f = await mk();
  try {
    const S1 = 'a'.repeat(32);
    const S2 = 'b'.repeat(32);
    const NEWFN = Array.from({ length: 22 }, (_, i) => (i === 0 ? 'def new_fn():\n' : `    x${i} = ${i}\n`)).join('');
    const withNew = (b: Buffer): Buffer => Buffer.concat([Buffer.from(NEWFN, 'utf8'), b]);
    const A = f.add('c'.repeat(40), defs(60));
    const R = f.add('d'.repeat(40), withNew(defs(60, true)));
    f.setFold(initialFoldState(PROTOCOL));
    // S1 drafted f_10 first (rows 21–22 of its snapshot, which is A's bytes).
    f.store.putDraft({ claimId: 'SIB', seat: { peer: P1, seat: S1 }, agent: 'main', csId: `${S1}/3`, path: 'p.py', srcBlob: f.snap('p.py', defs(60)), srcRanges: [[21, 22]], granularity: 'symbol', label: LABEL('f_10') });
    // S2 later drafted its new function new_fn at rows 1–22 of ITS snapshot: no overlap with SIB in A[p].
    f.store.putDraft({ claimId: 'NEW', seat: { peer: P1, seat: S2 }, agent: 'main', csId: `${S2}/1`, path: 'p.py', srcBlob: f.snap('p.py', withNew(defs(60))), srcRanges: [[1, 22]], granularity: 'symbol', label: LABEL('new_fn') });
    // Only S2 edits (its CS alone): it added new_fn and rewrote f_10's body.
    const r = await gate(f.host, [{ paths: ['p.py'], csIds: [`${S2}/1`], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', R)]]) }], TIP);
    assert.deepEqual(r.blocked.map((b) => [b.csId, b.claimId]), [[`${S2}/1`, 'SIB']], "S2's edit of f_10 lands in S1's earlier TENTATIVE claim");
  } finally {
    await f.close();
  }
});

test('F4-60: the gate reads, parses and diffs nothing for a changed path without a claim; a claimed path diffs in the worker pool', T, async () => {
  const f = await mk();
  try {
    const A = f.add('c'.repeat(40), defs(60));
    const R = f.add('d'.repeat(40), defs(60, true));
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec(f.regionSpec, 'claimed.py', A);
    f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
    const free = await gate(f.host, [{ paths: ['free.py'], csIds: [HUMAN_CS], A: new Map([['free.py', entry('free.py', A)]]), R: new Map([['free.py', entry('free.py', R)]]) }], TIP);
    assert.deepEqual(free.blocked, []);
    assert.deepEqual([...f.jobs], [], 'no worker job (no parse, no diff) for a path no claim names');
    assert.equal(f.s.deps.cache.lines(A), undefined, 'no blob of the claim-free path was read');
    const claimed = await gate(f.host, [{ paths: ['claimed.py'], csIds: [HUMAN_CS], A: new Map([['claimed.py', entry('claimed.py', A)]]), R: new Map([['claimed.py', entry('claimed.py', R)]]) }], TIP);
    assert.deepEqual(claimed.blocked.map((b) => b.claimId), ['X']);
    assert.equal(f.jobs.get('hunks'), 1, "the claimed path's full-D diff ran in the worker pool, off the engine thread");
  } finally {
    await f.close();
  }
});

test("F4-61: the gate's local-mode claim mapping runs under deadline('map'); an expired one maps WHOLE_FILE and blocks (REG-07, 04-regions:499)", T, async () => {
  const f = await mk();
  try {
    const d = (f.host as { mapDeadline?: () => { kind: string; budgetMs: number } }).mapDeadline?.();
    assert.equal(d?.kind, 'map', 'claimGateHost hands the mapping the map budget');
    assert.equal(d?.budgetMs, 200);
    const A = f.add('c'.repeat(40), defs(60));
    const R = f.add('d'.repeat(40), defs(60, true));
    const state = initialFoldState(PROTOCOL);
    state.claims['Y'] = rec(f.regionSpec, 'p.py', A, { ranges: [[61, 62]], label: LABEL('f_30') });   // f_30: the edit of f_10 does not touch it
    f.setFold(state, new Map([['Y', { height: 10, line: 0 }]]));
    const group = { paths: ['p.py'], csIds: [HUMAN_CS], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', R)]]) };
    assert.deepEqual((await gate(f.host, [group], TIP)).blocked, [], 'within budget the mapping is exact: no touch');
    const expired = { kind: 'map' as const, budgetMs: 200, expired: (): boolean => true, remainingMs: (): number => 0 };
    const slow = { ...f.host, mapDeadline: () => expired } as GateHost;
    const r = await gate(slow, [group], TIP);
    assert.deepEqual(r.blocked.map((b) => [b.claimId, b.reason]), [['Y', 'degraded-whole-file']], 'past 200 ms the mapping is WHOLE_FILE: it blocks more, never less');
  } finally {
    await f.close();
  }
});

/** defs(60) with f_`i`'s return row (row 2i+2) rewritten: an edit outside f_10. */
const editOf = (i: number): Buffer => Buffer.from(defs(60).toString('utf8').replace(`    return ${i}\n`, `    return ${i}00\n`), 'utf8');

test("F4-35 round 1 (SPEC I-3): claimStillBlocks takes regionGate's store.blockedBy leg — a CS blocked against X keeps the claim:X PIN with hunks outside X, and releases after unblockWhere (R4-28, HLD-45)", T, async () => {
  const { f, A } = await stillFixture();
  try {
    const R = f.add('e'.repeat(40), editOf(30));   // f_30's edit: no hunk touches X on f_10
    const port = regionGate(f.host);
    const rec = pin('p.py', { 'p.py': A }, { 'p.py': R });
    assert.equal(await port.claimStillBlocks(rec), false, 'no touch and no block: the PIN releases');
    f.store.blockCs(HUMAN_CS, 'X');
    const g = await port.gate(f.host as never, TIP, new Map([['p.py', entry('p.py', A)]]), new Map([['p.py', entry('p.py', R)]]), ['p.py'], [HUMAN_CS]);
    assert.deepEqual(g.block?.detail?.blocked.map((b) => [b.csId, b.claimId, b.reason]), [[HUMAN_CS, 'X', 'claim_overlap']], 'B1 blocks the CS through blockedBy');
    assert.equal(await port.claimStillBlocks(rec), true, 'the predicate agrees with B1: the PIN stays');
    f.store.unblockWhere((o) => o === 'X');
    assert.equal(await port.claimStillBlocks(rec), false, 'after unblockWhere the PIN releases');
    // R2 (N-2): an overlap list names several claim ids (emitStep's `overlaps.split(',')`): a guard among them blocks.
    f.store.blockCs(HUMAN_CS, 'Z,X');
    assert.equal(await port.claimStillBlocks(rec), true, 'X among the overlaps Z,X keeps the PIN');
    f.store.unblockWhere((o) => o.includes('X'));
    assert.equal(await port.claimStillBlocks(rec), false, 'after unblockWhere the PIN releases');
  } finally {
    await f.close();
  }
});

test("F4-60 round 1 (ROBUST I-4): B1's worker diff has no time budget (R4-71) — a queued diff never expires into a whole-file block, and no REGION_BUDGET with an empty path", T, async () => {
  const f = await mk({ queuedHunksExpire: true });
  try {
    const A = f.add('c'.repeat(40), defs(60));
    const R = f.add('d'.repeat(40), defs(60, true));
    const state = initialFoldState(PROTOCOL);
    state.claims['Y'] = rec(f.regionSpec, 'p.py', A, { ranges: [[61, 62]], label: LABEL('f_30') });   // far from the f_10 edit
    f.setFold(state, new Map([['Y', { height: 10, line: 0 }]]));
    const r = await gate(f.host, [{ paths: ['p.py'], csIds: [HUMAN_CS], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', R)]]) }], TIP);
    assert.equal(f.jobs.get('hunks'), 1, 'the diff ran in the worker pool');
    assert.deepEqual(r.blocked, [], 'the f_10 edit is far from Y: no block on a queue expiry');
    assert.deepEqual(f.raised.filter(([p]) => p === ''), [], 'no REGION_BUDGET with an empty path');
  } finally {
    await f.close();
  }
});

test('F4-32 round 1 (SPEC I-5 (a)): an EARLIER draft of the later seat whose raw rows collide with the sibling claim but whose mapped rows do not leaves that seat blocked (REG-21 into A[p])', T, async () => {
  const f = await mk();
  try {
    const S1 = 'a'.repeat(32);
    const S2 = 'b'.repeat(32);
    const HEADER = Array.from({ length: 10 }, (_, i) => `# header ${i}\n`).join('');
    const A = f.add('c'.repeat(40), defs(60));
    const R = f.add('d'.repeat(40), defs(60, true));
    f.setFold(initialFoldState(PROTOCOL));
    // S2 first drafted f_5 at rows 21–22 of ITS snapshot (ten header rows above): f_5 is rows 11–12 of A[p].
    f.store.putDraft({ claimId: 'EARLY', seat: { peer: P1, seat: S2 }, agent: 'main', csId: `${S2}/1`, path: 'p.py', srcBlob: f.snap('p.py', Buffer.concat([Buffer.from(HEADER, 'utf8'), defs(60)])), srcRanges: [[21, 22]], granularity: 'symbol', label: LABEL('f_5') });
    // S1 then drafted f_10 (rows 21–22 of A's bytes).
    f.store.putDraft({ claimId: 'SIB', seat: { peer: P1, seat: S1 }, agent: 'main', csId: `${S1}/3`, path: 'p.py', srcBlob: f.snap('p.py', defs(60)), srcRanges: [[21, 22]], granularity: 'symbol', label: LABEL('f_10') });
    const r = await gate(f.host, [{ paths: ['p.py'], csIds: [`${S2}/1`], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', R)]]) }], TIP);
    assert.deepEqual(r.blocked.map((b) => [b.csId, b.claimId]), [[`${S2}/1`, 'SIB']], "S2's earlier f_5 draft does not intersect SIB in A[p]: S2 stays later and blocked");
  } finally {
    await f.close();
  }
});

test('F4-60 round 1 (ROBUST I-3): one gate() call maps each claim once per target — the reads do not grow with the hunk count (memoized mapping, REG-21 test hoisted out of the hunk loop)', T, async () => {
  const f = await mk();
  try {
    const S1 = 'a'.repeat(32);
    const S2 = 'b'.repeat(32);
    const A = f.add('c'.repeat(40), defs(60));
    f.setFold(initialFoldState(PROTOCOL));
    // S2's three earlier drafts (f_50..f_52, no intersection), then S1's sibling draft over f_0..f_19 (rows 1–40).
    for (const i of [50, 51, 52]) f.store.putDraft({ claimId: `E${i}`, seat: { peer: P1, seat: S2 }, agent: 'main', csId: `${S2}/1`, path: 'p.py', srcBlob: f.snap('p.py', defs(60), `s${i}`), srcRanges: [[2 * i + 1, 2 * i + 2]], granularity: 'symbol', label: LABEL(`f_${i}`) });
    f.store.putDraft({ claimId: 'SIB', seat: { peer: P1, seat: S1 }, agent: 'main', csId: `${S1}/3`, path: 'p.py', srcBlob: f.snap('p.py', defs(60), 'sib'), srcRanges: [[1, 40]], granularity: 'block', label: LABEL('top') });
    const readsFor = async (edits: number, hex: string): Promise<{ reads: number; blocked: number }> => {
      let text = defs(60).toString('utf8');
      for (let i = 0; i < edits; i++) text = text.replace(`    return ${i}\n`, `    return ${i}00\n`);
      const R = f.add(hex, Buffer.from(text, 'utf8'));
      let reads = 0;
      const spy: GateHost = { ...f.host, lines: (ref) => { reads++; return f.host.lines(ref); } };
      const r = await gate(spy, [{ paths: ['p.py'], csIds: [`${S2}/1`], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', R)]]) }], TIP);
      return { reads, blocked: r.blocked.length };
    };
    const one = await readsFor(1, 'd'.repeat(40));
    const ten = await readsFor(10, 'e'.repeat(40));
    assert.equal(one.blocked, 1);
    assert.equal(ten.blocked, 1);
    assert.equal(ten.reads, one.reads, `10 hunks read as often as 1 (1 hunk: ${one.reads} reads)`);
  } finally {
    await f.close();
  }
});

test("F4-60 round 2 (N-1): B1's worker diff keeps REG-07's D cap — D > 5,000 maps every claim on the path WHOLE_FILE, never a full uncapped diff, with no REGION_BUDGET (04:578, 04:259 step 5)", T, async () => {
  const f = await mk({ queuedHunksExpire: true });   // a timed diff would expire in the queue: the cap must not ride a deadline
  try {
    const base = defs(3000);   // 6,000 rows; f_i at rows 2i+1..2i+2
    let text = base.toString('utf8');
    for (let i = 0; i < 2700; i++) text = text.replace(`    return ${i}\n`, `    return ${i}x\n`);   // 2,700 rows rewritten: D = 5,400
    const A = f.add('c'.repeat(40), base);
    const R = f.add('d'.repeat(40), Buffer.from(text, 'utf8'));
    const state = initialFoldState(PROTOCOL);
    state.claims['Y'] = rec(f.regionSpec, 'p.py', A, { ranges: [[5999, 6000]], label: LABEL('f_2999') });   // no edit reaches f_2999
    f.setFold(state, new Map([['Y', { height: 10, line: 0 }]]));
    const r = await gate(f.host, [{ paths: ['p.py'], csIds: [HUMAN_CS], A: new Map([['p.py', entry('p.py', A)]]), R: new Map([['p.py', entry('p.py', R)]]) }], TIP);
    assert.equal(f.jobs.get('hunks'), 1, 'the diff ran in the worker pool');
    assert.deepEqual(r.blocked.map((b) => [b.claimId, b.reason]), [['Y', 'degraded-whole-file']], 'D > 5,000: the diff degrades WHOLE_FILE, so every claim on p touches');
    assert.deepEqual(f.raised, [], 'a capped diff raises no REGION_BUDGET');
  } finally {
    await f.close();
  }
});
