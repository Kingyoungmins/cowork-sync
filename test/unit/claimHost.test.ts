// claimHostOf's default hunk attribution (C4-20 item 1, F4-31; 04 §3.7 "the gate does not block the holder's own
// hunks"): without a test port the engine binds csAttributionOf over its CS table, so the authors of a path's hunks
// are the seats of the group CSs whose CS-table paths contain it — not every CS seat of the group (csAttribution's
// path-blind superset). The table is built once per synchronous run of the gate, not once per seatsOf call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PeerId } from '../../src/board/ids.js';
import type { EngineCore } from '../../src/engine/core.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import type { Hunk } from '../../src/regions/types.js';

const SELF = '02222222222222222222222222222222' as PeerId;
const S1 = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';
const S2 = 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2';
const H: Hunk = { aLo: 6, aHi: 6, bLo: 6, bHi: 6 } as Hunk;

/** The parts of an EngineCore claimHostOf reads when it builds the view and when attribution runs. */
function fakeCore(table: () => { cs: Array<{ cs_id: string; paths: string[] }> }): EngineCore {
  return {
    repo: {}, regions: {}, claims: {}, peerId: SELF, outbox: { claimSlots: () => [] },
    revertEpoch: () => 'e'.repeat(32), leasedFold: null, folder: { claimOrder: () => new Map() },
    cs: { table },
    deps: { regionSpec: 'rs-1', regions: {}, testMutants: new Set(), trace: { emit: () => undefined }, log: { write: () => undefined } },
  } as unknown as EngineCore;
}

test('C4-20 item 1: the default attribution reads the CS table — a path’s authors are the seats of the CSs that list it (F4-31)', () => {
  let builds = 0;
  const core = fakeCore(() => {
    builds += 1;
    return { cs: [{ cs_id: `${S1}/1`, paths: ['src/a.py'] }, { cs_id: `${S2}/1`, paths: ['src/b.py'] }] };
  });
  const port = claimHostOf(core).attribution!;
  const group = [`${S1}/1`, `${S2}/1`];
  assert.deepEqual(port.seatsOf(group, 'src/a.py', H, SELF), [{ peer: SELF, seat: S1 }], 'only the CS that lists src/a.py');
  assert.deepEqual(port.seatsOf(group, 'src/b.py', H, SELF), [{ peer: SELF, seat: S2 }]);
  // No CS of the group lists the path: the whole group's seats are kept (some CS authored the hunk; never narrower).
  assert.deepEqual(port.seatsOf(group, 'src/c.py', H, SELF).map((s) => s.seat).sort(), [S1, S2].sort());
  // A CS the table does not list keeps its seat.
  assert.deepEqual(port.seatsOf([`${S1}/1`, 'c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3/2'], 'src/b.py', H, SELF).map((s) => s.seat), ['c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3']);
  assert.equal(builds, 1, 'one CS-table build for the calls of one synchronous run');
});
