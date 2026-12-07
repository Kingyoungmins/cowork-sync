// test/unit/plan4Ports.test.ts (Task 16, X-33/R4-57) — plan4Ports is the one binding of the four region ports; the
// five EngineDeps construction sites' use of it is the source scan of Plan 3's ports.test.ts. Here: the fields the
// binder supplies and the deferral to the host (the sites bind before the host attaches, R4-36).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Oid } from '../../src/git/oid.js';
import type { GitRepo } from '../../src/git/repo.js';
import type { HoldRecord } from '../../src/holds/record.js';
import type { EngineDeps } from '../../src/engine/deps.js';
import { PLAN2_REGION_SPEC } from '../../src/engine/deps.js';
import { RegionHost, type ClaimHostView } from '../../src/claims/host.js';
import { plan4Ports } from '../../src/claims/ports.js';
import { testRegionRuntime } from '../helpers/regionRuntime.js';

const TIP = 'a'.repeat(40) as Oid;

test('plan4Ports(host) returns exactly the four region bindings', () => {
  const ports = plan4Ports(new RegionHost());
  assert.deepEqual(Object.keys(ports).sort(), ['editCheck', 'gate', 'symbols', 't0Regions']);
});

test('before the attach every binding refuses through the host; regionT0 without ctx stays incomplete', async () => {
  const fresh = plan4Ports(new RegionHost());   // never attached: host.get() throws (host.ts)
  await assert.rejects(fresh.editCheck.check(undefined as unknown as GitRepo, TIP, TIP, TIP, ['x.py']), /RegionHost: not attached/);
  await assert.rejects(fresh.gate.gate(undefined as unknown as GitRepo, TIP, new Map(), new Map(), ['x.py'], []), /RegionHost: not attached/);
  // referencesHeldOnly returns false for a hold record without h0/h1 sides BEFORE any host access (symbols.ts's
  // recordSides), so the pre-attach refusal needs a record that has sides — then the view read throws.
  const sides = { blobs: { h0: new Map(), h1: new Map() } } as unknown as HoldRecord;
  assert.equal(await fresh.symbols.referencesHeldOnly(undefined as unknown as GitRepo, { blobs: {} } as unknown as HoldRecord, new Map(), new Map()), false);
  await assert.rejects(fresh.symbols.referencesHeldOnly(undefined as unknown as GitRepo, sides, new Map(), new Map()), /RegionHost: not attached/);
  assert.deepEqual(await fresh.t0Regions.check(undefined as unknown as GitRepo, TIP, TIP, ['x.py']), { incomplete: true });   // the factory's own no-ctx shape
  await assert.rejects(fresh.t0Regions.check(undefined as unknown as GitRepo, TIP, TIP, ['x.py'], { a: TIP, p: TIP, csIds: [] }), /RegionHost: not attached/);
});

test('after the attach every binding answers as the real factory — it reads the host\'s newest view', async () => {
  const host = new RegionHost();
  const ports = plan4Ports(host);
  // A view whose every member access throws a sentinel: reaching ANY member proves the call went through the
  // attached view (Plan 3's stand-ins would answer pass/incomplete without touching it).
  const view = new Proxy({} as ClaimHostView, {
    get: () => {
      throw new Error('sentinel:view');
    },
  });
  host.attach(view);
  await assert.rejects(ports.editCheck.check(undefined as unknown as GitRepo, TIP, TIP, TIP, ['x.py'], { csId: 'cs1' }), /sentinel:view/);
  await assert.rejects(ports.gate.gate(undefined as unknown as GitRepo, TIP, new Map(), new Map(), ['x.py'], ['cs1']), /sentinel:view/);   // gate reads fold() first
  await assert.rejects(
    ports.symbols.referencesHeldOnly(undefined as unknown as GitRepo, { blobs: { h0: new Map(), h1: new Map() } } as unknown as HoldRecord, new Map(), new Map()),
    /sentinel:view/,
  );
  // A second core over the same deps re-attaches and the bindings follow (host.ts): a new view's sentinel shows through.
  const again = new Proxy({} as ClaimHostView, {
    get: () => {
      throw new Error('sentinel:again');
    },
  });
  host.attach(again);
  await assert.rejects(ports.editCheck.check(undefined as unknown as GitRepo, TIP, TIP, TIP, ['x.py'], { csId: 'cs2' }), /sentinel:again/);
});

test('the runtime regionSpec differs from PLAN2_REGION_SPEC (B2-10, R4-55: the wiring swap is a real change)', async () => {
  assert.notEqual((await testRegionRuntime()).regionSpec, PLAN2_REGION_SPEC);
});

/** A type-level companion of the cell above: the binder's fields are the EngineDeps ones (a wrong name fails tsc). */
type RegionFields = Pick<EngineDeps, 'editCheck' | 't0Regions' | 'gate' | 'symbols'>;
const _shape: RegionFields = plan4Ports(new RegionHost());   // eslint-disable-line @typescript-eslint/no-unused-vars
void _shape;
