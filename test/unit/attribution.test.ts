// The CS-seat attribution (Plan 4 Task 12, plan line 2536; REG-19's S(h), 04-regions §3.7 "the gate does not block the
// holder's own hunks"; R4-05, OQ-18, 2Q-06, 2X-12). csAttributionOf reads each CS's paths from the CS table: only the
// CSs whose paths contain p author p's hunks (F4-31). The path-blind csAttribution stays the fallback for a host
// without a CS table (every group CS — a superset, so it only ever blocks more).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csAttribution, csAttributionOf } from '../../src/claims/attribution.js';
import { gate, type GateHost } from '../../src/claims/gate.js';
import { ClaimStore } from '../../src/claims/store.js';
import { initialFoldState, type FoldState } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import { seededRandom } from '../../src/ports/random.js';
import { TableCache } from '../../src/regions/cache.js';
import { isDisk, type BlobRef, type DiskSnapshotId, type Hunk } from '../../src/regions/types.js';
import { UNIT_EPOCH_BASE, unitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P1 = 'p1' as PeerId;
const S1 = 'a'.repeat(32);
const S2 = 'b'.repeat(32);
const H: Hunk = { aLo: 3, aHi: 3, bLo: 3, bHi: 3 };
const TIP = parseOid('f'.repeat(40));

/** A CS table stand-in: cs_id → its paths (null: a CS the table does not list). */
const table = (rows: Record<string, readonly string[]>) => (csId: string): readonly string[] | null => rows[csId] ?? null;

test('csAttributionOf: seat CSs give their seat, human and recovered CSs the peer\'s human, multi-CS groups every member whose paths hold p (plan 2536, F4-31)', () => {
  const at = csAttributionOf(table({ [`${S1}/3`]: ['b.py'], [`${S2}/1`]: ['a.py'], [`${P1}/human/2`]: ['a.py'], 'recovered-1': ['a.py'] }));
  assert.deepEqual(at.seatsOf([`${S1}/3`], 'b.py', H, P1), [{ peer: P1, seat: S1 }]);
  assert.deepEqual(at.seatsOf([`${P1}/human/2`], 'a.py', H, P1), [{ peer: P1, seat: 'human' }]);
  assert.deepEqual(at.seatsOf(['recovered-1'], 'a.py', H, P1), [{ peer: P1, seat: 'human' }], 'a recovered CS is the peer\'s human');
  assert.deepEqual(at.seatsOf([`${S1}/3`, `${S2}/1`], 'a.py', H, P1), [{ peer: P1, seat: S2 }], 'only S2\'s CS has a.py in its paths');
  const both = csAttributionOf(table({ [`${S1}/3`]: ['a.py'], [`${S2}/1`]: ['a.py'] }));
  assert.deepEqual(both.seatsOf([`${S1}/3`, `${S2}/1`], 'a.py', H, P1), [{ peer: P1, seat: S1 }, { peer: P1, seat: S2 }], 'both have it');
});

test('csAttributionOf fails toward more seats: a CS the table does not list keeps its seat, and a p no listed CS names keeps every group seat', () => {
  const at = csAttributionOf(table({ [`${S1}/3`]: ['b.py'] }));
  assert.deepEqual(at.seatsOf([`${S1}/3`, `${S2}/1`], 'a.py', H, P1), [{ peer: P1, seat: S2 }], 'S2\'s CS is unknown to the table: kept');
  const none = csAttributionOf(table({ [`${S1}/3`]: ['b.py'], [`${S2}/1`]: ['c.py'] }));
  assert.deepEqual(none.seatsOf([`${S1}/3`, `${S2}/1`], 'a.py', H, P1), [{ peer: P1, seat: S1 }, { peer: P1, seat: S2 }], 'no CS names a.py: the whole group');
  assert.deepEqual(csAttribution.seatsOf([`${S1}/3`, `${S2}/1`], 'a.py', H, P1), [{ peer: P1, seat: S1 }, { peer: P1, seat: S2 }], 'the path-blind fallback');
});

test("F4-31: the holder's own edit is never blocked when its publication group also carries another seat's CS on other paths (04 §3.7 Grants)", T, async () => {
  const u = await unitService();
  try {
    const defs = (n: number, big = false): Buffer =>
      Buffer.from(`${Array.from({ length: n }, (_, i) => `def f_${i}():\n    return ${big && i === 10 ? '100' : i}`).join('\n')}\n`, 'utf8');
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('attr'));
    const disk = new Map<Oid, DiskSnapshotId>();
    const add = (hex: string, path: string, b: Buffer): Oid => { const oid = parseOid(hex); disk.set(oid, u.snap(path, b)); return oid; };
    const A = add('c'.repeat(40), 'p.py', defs(60));
    const R = add('d'.repeat(40), 'p.py', defs(60, true));
    const Q = add('e'.repeat(40), 'q.py', Buffer.from('x = 1\n'));
    const Q2 = add('6'.repeat(40), 'q.py', Buffer.from('x = 2\n'));
    const state: FoldState = initialFoldState(genesisProtocol(12, 'rs-1'));
    state.claims['MINE'] = {
      path: 'p.py', anchor: parseOid('9'.repeat(40)), base_blob: A, ranges: [[21, 22]], tombstones: [], granularity: 'symbol',
      label: { kind: 'function', qualname: 'f_10', simple: 'f_10', type: 'fn', disc: '' }, regionSpec: u.s.deps.regionSpec, cs_id: 'cs-x', op_id: 'op-x',
      holder: { peer: P1, epoch: 'ep-1', seat: S1, agent: 'main' }, state: 'HELD',
    };
    const ref = (r: BlobRef): DiskSnapshotId => (isDisk(r) ? r : disk.get(r)!);
    const host = (attribution: GateHost['attribution']): GateHost => ({
      store, self: P1, regionSpec: u.s.deps.regionSpec, flags: { perPcForeignness: false, matchByLabel: false }, attribution,
      trace: { emit: () => undefined },
      fold: () => ({ tip: TIP, state, order: new Map([['MINE', { height: 10, line: 0 }]]) }),
      lines: (r) => { const b = u.snapshots.bytes(ref(r)); const parts = b.toString('utf8').split('\n'); parts.pop(); return parts.map((x) => Buffer.from(`${x}\n`)); },
      load: async () => undefined,
      table: (r, p) => u.s.table(ref(r), p, { epochBase: UNIT_EPOCH_BASE }),
      bytes: async (r) => u.snapshots.bytes(ref(r)),
      partialGrep: async (simpleName) => ({ simpleName, files: [], failed: false }),
    });
    const group = {
      paths: ['p.py', 'q.py'], csIds: [`${S1}/3`, `${S2}/1`],
      A: new Map([['p.py', { path: 'p.py', mode: '100644' as const, oid: A }], ['q.py', { path: 'q.py', mode: '100644' as const, oid: Q }]]),
      R: new Map([['p.py', { path: 'p.py', mode: '100644' as const, oid: R }], ['q.py', { path: 'q.py', mode: '100644' as const, oid: Q2 }]]),
    };
    const at = csAttributionOf(table({ [`${S1}/3`]: ['p.py'], [`${S2}/1`]: ['q.py'] }));
    const r = await gate(host(at), [group], TIP);
    assert.deepEqual(r.blocked, [], "the holder's own hunk on p.py is not foreign: S2's CS never touched p.py");
    // The control: S2's CS on p.py too → the hunk is attributed to both seats, so it is foreign to S1's claim and
    // blocks every CS it is attributed to (04 §3.6: "one touching hunk blocks every CS the hunk is attributed to").
    const both = csAttributionOf(table({ [`${S1}/3`]: ['p.py'], [`${S2}/1`]: ['p.py', 'q.py'] }));
    const r2 = await gate(host(both), [group], TIP);
    assert.deepEqual(r2.blocked.map((b) => [b.csId, b.claimId]), [[`${S1}/3`, 'MINE'], [`${S2}/1`, 'MINE']]);
  } finally {
    await u.close();
  }
});
