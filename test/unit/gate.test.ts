// The Algorithm GATE tests (Plan 4 Task 12; plan lines 2529–2532; 04-regions §3.7): gate reads Task 11's
// mapClaimInto and Task 6's touch with the CCI- attribution over a table path, a no-table path and a 0-row path
// (REG-20), a grant admits exactly the granted cs_id (PRO-19, T-REG-19), a confirmed TENTATIVE sibling blocks only
// seats later in claim order (REG-21), the M22 label branch, and the regionGate contract additions 1–3 (the tip
// check fail-closed, one `gate` event per call, the block detail with the store's overlap CS) with Table 3's
// `claim` PREDICATE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gate, regionGate, GateTipError, type GateGroup, type GateHost } from '../../src/claims/gate.js';
import { csAttribution, type HunkAttributionPort } from '../../src/claims/attribution.js';
import { ClaimStore } from '../../src/claims/store.js';
import { initialFoldState, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { GitRepo, TreeEntry, TreeMap } from '../../src/git/repo.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { seededRandom } from '../../src/ports/random.js';
import { TableCache } from '../../src/regions/cache.js';
import { isDisk, type BlobRef, type DiskSnapshotId, type Label } from '../../src/regions/types.js';
import type { HoldRecord } from '../../src/holds/record.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const NO_REPO = {} as GitRepo;
const TIP = parseOid('f'.repeat(40));
const PROTOCOL = genesisProtocol(12, 'rs-1');
const LABEL = (qualname: string): Label => ({ kind: 'function', qualname, simple: qualname, type: 'fn', disc: '' });
const HUMAN_CS = `${'1'.repeat(32)}/human/1`;
const CS_1 = `${'a'.repeat(32)}/1`;
const CS_2 = `${'b'.repeat(32)}/2`;

/** Rows of `n` defs, two rows each (def + return), LF-terminated; `big` rewrites f_10's return in place. */
const defs = (n: number, big = false): Buffer =>
  Buffer.from(`${Array.from({ length: n }, (_, i) => `def f_${i}():\n    return ${big && i === 10 ? '100' : i}`).join('\n')}\n`, 'utf8');
/** The line rows of a buffer (each row keeps its LF; the trailing empty part is dropped). */
const split = (b: Buffer): readonly Buffer[] => {
  const parts = b.toString('utf8').split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((r) => Buffer.from(`${r}\n`, 'utf8'));
};

interface Fixture {
  readonly u: UnitService;
  readonly host: GateHost;
  readonly events: TraceEvent[];
  readonly store: ClaimStore;
  readonly regionSpec: string;
  /** Sets (or clears) the fold the host answers; the tip defaults to TIP. */
  setFold(state: FoldState | null, order?: ReadonlyMap<string, { height: number; line: number }>): void;
  add(hex: string, path: string, bytes: Buffer): Oid;
  entry(path: string, oid: Oid): TreeEntry;
  group(o: { paths: readonly string[]; csIds: readonly string[]; A: TreeMap; R: TreeMap }): GateGroup;
  close(): Promise<void>;
}

/** A GateHost over a unit RegionService: every blob is registered both under a fake oid (the lines map) and as a
 *  snapshot (the tables); the fold is handed per test; the trace is captured. */
async function fixture(o: { attribution?: HunkAttributionPort; matchByLabel?: boolean } = {}): Promise<Fixture> {
  const u = await unitService();
  const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('gate'));
  const events: TraceEvent[] = [];
  const regionSpec = u.s.deps.regionSpec;
  const linesMap = new Map<Oid, readonly Buffer[]>();
  const diskMap = new Map<Oid, DiskSnapshotId>();
  const bytesMap = new Map<Oid, Buffer>();
  let fold: { tip: Oid; state: FoldState; order: ReadonlyMap<string, { height: number; line: number }> } | null = null;
  const host: GateHost = {
    store, self: P1, regionSpec,
    flags: { perPcForeignness: false, matchByLabel: o.matchByLabel === true },
    attribution: o.attribution ?? csAttribution,
    trace: { emit: (ev) => events.push(ev) },
    fold: () => fold,
    lines: (ref: BlobRef) => (isDisk(ref) ? split(u.snapshots.bytes(ref)) : linesMap.get(ref) ?? null),
    load: async () => undefined,
    table: (ref: BlobRef, path: string) => u.s.table(isDisk(ref) ? ref : diskMap.get(ref)!, path, { epochBase: UNIT_EPOCH_BASE }),
    bytes: async (ref: BlobRef) => (isDisk(ref) ? u.snapshots.bytes(ref) : bytesMap.get(ref) ?? null),
    partialGrep: async (simpleName: string) => ({ simpleName, files: [], failed: false }),
  };
  return {
    u, host, events, store, regionSpec,
    setFold: (state, order) => { fold = state === null ? null : { tip: TIP, state, order: order ?? new Map() }; },
    add: (hex, path, bytes) => {
      const oid = parseOid(hex);
      linesMap.set(oid, split(bytes));
      bytesMap.set(oid, bytes);
      diskMap.set(oid, u.snap(path, bytes));
      return oid;
    },
    entry: (path, oid) => ({ path, mode: '100644', oid }),
    group: (g) => g,
    close: () => u.close(),
  };
}

/** A HELD folded claim of another daemon's seat '2' (its anchor blob is the test's A bytes). */
const rec = (spec: string, id: string, path: string, anchor: Oid, ranges: Array<[number, number]>, o: Partial<ClaimRec> = {}): ClaimRec => ({
  path, anchor: parseOid('9'.repeat(40)), base_blob: anchor, ranges, tombstones: [], granularity: 'symbol',
  label: LABEL('f_10'), regionSpec: spec, cs_id: 'cs-x', op_id: `op-${id}`,
  holder: { peer: P2, epoch: 'ep-2', seat: '2', agent: 'main' }, state: 'HELD', ...o,
});

test('GATE reads mapClaimInto and touch with the CCI- attribution over a table path, a no-table path, a 0-row path and an unreadable anchor (04 §3.7 steps 1–4, REG-20)', T, async () => {
  const f = await fixture();
  try {
    const A1 = f.add('c'.repeat(40), 'p.py', defs(60));
    const R1 = f.add('d'.repeat(40), 'p.py', defs(60, true));
    const MD_A = f.add('e'.repeat(40), 'n.md', Buffer.from('# title\n\nhello world\n', 'utf8'));
    const MD_R = f.add('6'.repeat(40), 'n.md', Buffer.from('# title\n\nHELLO world\n', 'utf8'));
    const SAME = f.add('7'.repeat(40), 'same.txt', Buffer.from('unchanged\n', 'utf8'));
    const GONE = parseOid('0'.repeat(40));   // an anchor no blob answers: the mapping degrades (WHOLE_FILE)
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec(f.regionSpec, 'X', 'p.py', A1, [[21, 22]]);
    state.claims['M'] = rec(f.regionSpec, 'M', 'n.md', MD_A, [[3, 3]], { label: LABEL('title') });
    state.claims['W'] = rec(f.regionSpec, 'W', 'p.py', GONE, [[40, 50]]);
    f.setFold(state, new Map([['X', { height: 10, line: 0 }], ['M', { height: 11, line: 0 }], ['W', { height: 12, line: 0 }]]));
    const g = f.group({
      paths: ['p.py', 'n.md', 'same.txt'], csIds: [HUMAN_CS],
      A: new Map([['p.py', f.entry('p.py', A1)], ['n.md', f.entry('n.md', MD_A)], ['same.txt', f.entry('same.txt', SAME)]]),
      R: new Map([['p.py', f.entry('p.py', R1)], ['n.md', f.entry('n.md', MD_R)], ['same.txt', f.entry('same.txt', SAME)]]),
    });
    const r = await gate(f.host, [g], TIP);
    assert.deepEqual(r.blocked, [
      { csId: HUMAN_CS, claimId: 'X', holder: { peer: P2, seat: '2' }, path: 'p.py', reason: 'base-overlap' },
      { csId: HUMAN_CS, claimId: 'W', holder: { peer: P2, seat: '2' }, path: 'p.py', reason: 'degraded-whole-file' },
      { csId: HUMAN_CS, claimId: 'M', holder: { peer: P2, seat: '2' }, path: 'n.md', reason: 'base-overlap' },
    ]);
    assert.deepEqual(r.admitted, []);
    assert.equal(f.events.length, 0, 'gate itself emits no trace (TC-F10-14)');
  } finally {
    await f.close();
  }
});

test('A grant admits exactly the granted cs_id; an extra CS in the group is blocked (PRO-19, T-REG-19)', T, async () => {
  const grant = { req_id: 'r1', grantee: { peer: P1, epoch: 'ep-1', seat: 'human' }, cs_id: 'cs-g', since_height: 1 };
  for (const csIds of [['cs-g'], ['cs-g', 'cs-h']]) {
    const f = await fixture();
    try {
      const A1 = f.add('c'.repeat(40), 'p.py', defs(60));
      const R1 = f.add('d'.repeat(40), 'p.py', defs(60, true));
      const state = initialFoldState(PROTOCOL);
      state.claims['X'] = rec(f.regionSpec, 'X', 'p.py', A1, [[21, 22]], { grant });
      f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
      const g = f.group({ paths: ['p.py'], csIds, A: new Map([['p.py', f.entry('p.py', A1)]]), R: new Map([['p.py', f.entry('p.py', R1)]]) });
      const r = await gate(f.host, [g], TIP);
      if (csIds.length === 1) {
        assert.deepEqual(r.admitted, [{ csId: 'cs-g', claimId: 'X', path: 'p.py' }]);
        assert.deepEqual(r.blocked, []);
      } else {
        assert.deepEqual(r.admitted, []);
        assert.deepEqual(r.blocked.map((b) => [b.csId, b.claimId]), [['cs-g', 'X'], ['cs-h', 'X']]);
      }
    } finally {
      await f.close();
    }
  }
});

test('A confirmed TENTATIVE sibling blocks only seats later in claim order (REG-21): its own seat is spared, another local seat is blocked', T, async () => {
  // The attributed seats are the seat ids the group's CS ids spell (seatOfCs: `<seat_id>/<turn>` → the seat id).
  const S1 = 'a'.repeat(32);
  const S2 = 'b'.repeat(32);
  const f = await fixture({
    attribution: { seatsOf: () => [{ peer: P1, seat: S1 }, { peer: P1, seat: S2 }] },
  });
  try {
    const A1 = f.add('c'.repeat(40), 'p.py', defs(60));
    const R1 = f.add('d'.repeat(40), 'p.py', defs(60, true));
    f.setFold(initialFoldState(PROTOCOL));
    const src = f.u.snap('p.py', defs(60));
    f.store.putDraft({ claimId: 'SIB', seat: { peer: P1, seat: S1 }, agent: 'main', csId: 'cs-sib', path: 'p.py', srcBlob: src, srcRanges: [[21, 22]], granularity: 'symbol', label: LABEL('f_10') });
    const g = f.group({ paths: ['p.py'], csIds: [CS_1, CS_2], A: new Map([['p.py', f.entry('p.py', A1)]]), R: new Map([['p.py', f.entry('p.py', R1)]]) });
    const r = await gate(f.host, [g], TIP);
    assert.deepEqual(r.blocked, [{ csId: CS_2, claimId: 'SIB', holder: { peer: P1, seat: S1 }, path: 'p.py', reason: 'base-overlap' }]);
  } finally {
    await f.close();
  }
});

test('The M22 form maps the claim by label into the post table and still blocks the overlap (matchByLabel, TC-REG-05)', T, async () => {
  const f = await fixture({ matchByLabel: true });
  try {
    const A1 = f.add('c'.repeat(40), 'p.py', defs(60));
    const R1 = f.add('d'.repeat(40), 'p.py', defs(60, true));
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec(f.regionSpec, 'X', 'p.py', A1, [[21, 22]]);
    f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
    const g = f.group({ paths: ['p.py'], csIds: [HUMAN_CS], A: new Map([['p.py', f.entry('p.py', A1)]]), R: new Map([['p.py', f.entry('p.py', R1)]]) });
    const r = await gate(f.host, [g], TIP);
    assert.deepEqual(r.blocked.map((b) => [b.claimId, b.reason]), [['X', 'base-overlap']]);
  } finally {
    await f.close();
  }
});

test('regionGate (contract additions 1–3): the tip check fails closed, the one `gate` event fires per call, and a store-blocked CS joins as claim_overlap (R4-37, R4-63, R4-28)', T, async () => {
  const f = await fixture();
  try {
    const A1 = f.add('c'.repeat(40), 'p.py', defs(60));
    const R1 = f.add('d'.repeat(40), 'p.py', defs(60, true));
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec(f.regionSpec, 'X', 'p.py', A1, [[21, 22]]);
    const port = regionGate(f.host);
    // Addition 1: a tip other than the folded one — and no fold — throws GateTipError.
    f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
    await assert.rejects(port.gate(NO_REPO, parseOid('a'.repeat(40)), new Map(), new Map(), ['p.py'], [HUMAN_CS]), GateTipError);
    f.setFold(null);
    await assert.rejects(port.gate(NO_REPO, TIP, new Map(), new Map(), ['p.py'], [HUMAN_CS]), GateTipError);
    // A clean run emits exactly one event and blocks nothing.
    f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
    const SAME = f.add('7'.repeat(40), 'same.txt', Buffer.from('unchanged\n', 'utf8'));
    const clean = await port.gate(NO_REPO, TIP, new Map([['same.txt', f.entry('same.txt', SAME)]]), new Map([['same.txt', f.entry('same.txt', SAME)]]), ['same.txt'], [HUMAN_CS]);
    assert.deepEqual(clean, { block: null, detail: { blocked: [], admitted: [] } });
    assert.equal(f.events.length, 1);
    assert.equal(f.events[0]!.kind, 'gate');
    // A touching run answers the earliest claim, the full id list and the detail (X-15).
    const blocked = await port.gate(NO_REPO, TIP, new Map([['p.py', f.entry('p.py', A1)]]), new Map([['p.py', f.entry('p.py', R1)]]), ['p.py'], [HUMAN_CS]);
    if (!('block' in blocked) || blocked.block === null) throw new Error('expected a block');
    assert.equal(blocked.block.claimId, 'X');
    assert.deepEqual(blocked.block.claimIds, ['X']);
    assert.equal(blocked.block.detail?.blocked[0]!.reason, 'base-overlap');
    assert.equal(f.events.length, 2);
    // Addition 3: the store's overlap block joins even a run GATE finds clean.
    f.store.blockCs('cs-b', 'X');
    const overlap = await port.gate(NO_REPO, TIP, new Map([['same.txt', f.entry('same.txt', SAME)]]), new Map([['same.txt', f.entry('same.txt', SAME)]]), ['same.txt'], ['cs-b']);
    if (!('block' in overlap) || overlap.block === null) throw new Error('expected a block');
    assert.deepEqual(overlap.block.detail?.blocked, [{ csId: 'cs-b', claimId: 'X', holder: { peer: P2, seat: '2' }, path: 'p.py', reason: 'claim_overlap' }]);
  } finally {
    await f.close();
  }
});

test("Table 3's `claim` PREDICATE (claimStillBlocks): the touch test on hunks(H0, H1) — blocks while HELD, not when released or granted, no guard answers false, no fold fails closed (R4-37, B3-03)", T, async () => {
  const f = await fixture();
  try {
    const A1 = f.add('c'.repeat(40), 'p.py', defs(60));
    const R1 = f.add('d'.repeat(40), 'p.py', defs(60, true));
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec(f.regionSpec, 'X', 'p.py', A1, [[21, 22]]);
    f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
    const pin = (o: Partial<HoldRecord> = {}): HoldRecord => ({
      id: 'pin-1', rev: 1, owner: P1, kind: 'PIN', residence: 'ON_DISK', state: 'ACTIVE', offer: 'none',
      declines: 0, displaced_by: null, paths: ['p.py'], blobs: { h0: { 'p.py': A1 }, h1: { 'p.py': R1 } },
      guards: [{ name: 'claim:X', class: 'PREDICATE', owner: P2 }], origin: 'daemon', cs_ids: [HUMAN_CS],
      peer_authors: [], local_only: false, age_anchor: { since_rev: 1, anchor_wall_ms: 0, mono_accum_ms: 0 }, proto: 1, ...o,
    });
    const port = regionGate(f.host);
    assert.equal(await port.claimStillBlocks(pin()), true, 'a touching claim keeps the PIN blocked');
    const released = initialFoldState(PROTOCOL);
    released.claims['X'] = rec(f.regionSpec, 'X', 'p.py', A1, [[21, 22]], { state: 'RELEASED' });
    f.setFold(released, new Map());
    assert.equal(await port.claimStillBlocks(pin()), false, 'a released claim does not block');
    f.setFold(state, new Map([['X', { height: 10, line: 0 }]]));
    const grantedState = initialFoldState(PROTOCOL);
    grantedState.claims['X'] = rec(f.regionSpec, 'X', 'p.py', A1, [[21, 22]], { grant: { req_id: 'r1', grantee: { peer: P1, epoch: 'ep-1', seat: 'human' }, cs_id: HUMAN_CS, since_height: 1 } });
    f.setFold(grantedState, new Map([['X', { height: 10, line: 0 }]]));
    assert.equal(await port.claimStillBlocks(pin()), false, 'a claim granted to the record CS does not block');
    assert.equal(await port.claimStillBlocks(pin({ guards: [{ name: 'eol-bom', class: 'DECISION', owner: P1 }] })), false, 'a record without a claim guard never blocks');
    assert.equal(await port.claimStillBlocks(pin({ blobs: { h0: { 'p.py': A1 }, h1: { 'p.py': A1 } } })), false, 'an unchanged held side does not block');
    f.setFold(null);
    assert.equal(await port.claimStillBlocks(pin()), true, 'no fold: fail closed');
  } finally {
    await f.close();
  }
});
