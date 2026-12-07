// The claim view tests (Plan 4 Task 11; plan lines 2446–2454): the HELD non-STALE folded claims in claim order
// (tier 0) and the confirmed TENTATIVE drafts in local order (tier 1), the reader form, REG-07 local mapping,
// the M22 label branch, the no-label property and REG-21's seatIsLater (contract addition 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimView, claimViewOf, isEarlier, mapByLabel, mapClaimInto, seatIsLater, type ClaimCtx } from '../../src/claims/view.js';
import { ClaimStore } from '../../src/claims/store.js';
import { initialFoldState, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import { clockBudgets, testBudgetInjector } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import { isDisk, type BlobRef, type DiskSnapshotId, type Label, type Ranges } from '../../src/regions/types.js';
import { seededRandom } from '../../src/ports/random.js';
import type { Draft, ViewClaim } from '../../src/claims/types.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const E1 = 'ep-1';
const E2 = 'ep-2';
const ANCHOR = parseOid('a'.repeat(40));
const BASE = parseOid('b'.repeat(40));
const PROTOCOL = genesisProtocol(12, 'rs-1');
const LABEL = (qualname: string): Label => ({ kind: 'function', qualname, simple: qualname, type: 'fn', disc: '' });

/** Rows of `n` defs, two rows each (def + return), LF-terminated. */
const defs = (n: number): Buffer =>
  Buffer.from(`${Array.from({ length: n }, (_, i) => `def f_${i}():\n    return ${i}`).join('\n')}\n`, 'utf8');
const rows = (n: number, f: (i: number) => string): Buffer =>
  Buffer.from(`${Array.from({ length: n }, (_, i) => f(i)).join('\n')}\n`, 'utf8');
/** The line rows of a snapshot's bytes (each row keeps its LF; the trailing empty part is dropped). */
const split = (b: Buffer): readonly Buffer[] => {
  const parts = b.toString('utf8').split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((r) => Buffer.from(`${r}\n`, 'utf8'));
};
const draft = (claimId: string, seat: { peer: PeerId; seat: string }, path: string, srcBlob: BlobRef, ranges: Ranges, label = LABEL(`u_${claimId.toLowerCase()}`)): Omit<Draft, 'confirmSeq'> => ({
  claimId, seat, agent: 'main', csId: `${seat.seat}/cs`, path, srcBlob, srcRanges: ranges, granularity: 'symbol', label,
});
const rec = (id: string, o: Partial<ClaimRec> = {}): ClaimRec => ({
  path: 'p.py', anchor: ANCHOR, base_blob: BASE, ranges: [[10, 20]], tombstones: [], granularity: 'symbol',
  label: LABEL('compute_total'), regionSpec: 'rs-1', cs_id: 'cs-x', op_id: `op-${id}`,
  holder: { peer: P2, epoch: E2, seat: 'T1', agent: 'main' }, state: 'HELD', ...o,
});
/** A claim source's anchor is a stored oid: the fake serves the line rows the tests pin to it (mapClaimInto's reader). */
const fakeBlobs = (u: UnitService): { add(id: string, bytes: Buffer): Oid; lines(r: BlobRef): readonly Buffer[] | null } => {
  const map = new Map<string, readonly Buffer[]>();
  return {
    add: (id, bytes) => { const oid = parseOid(id); map.set(oid, split(bytes)); return oid; },
    lines: (r) => (isDisk(r) ? split(u.snapshots.bytes(r)) : map.get(r) ?? null),
  };
};
const ctxOf = (u: UnitService, state: FoldState | null, order: ReadonlyMap<string, { height: number; line: number }>, store: ClaimStore, lines: ClaimCtx['lines'], regionSpec = 'rs-1'): ClaimCtx => ({
  tip: UNIT_EPOCH_BASE, state, order, store, self: P1, regionSpec, lines,
});
/** A folded ViewClaim over explicit stored-oid anchors (ClaimSource.anchorBlob is Oid | null). */
const viewFolded = (anchorBlob: Oid | null, ranges: Ranges, tombstones: ReadonlyArray<{ anchorBlob: Oid; ranges: Ranges }> = [], label = LABEL('compute_total')): ViewClaim => ({
  claimId: 'x', path: 'p.py', holder: { peer: P2, epoch: E2, seat: 'T1', agent: 'main' }, granularity: 'symbol',
  label, regionSpec: 'rs-1', csId: 'cs-x',
  source: { kind: 'folded', anchor: ANCHOR, anchorBlob, ranges, tombstones: tombstones.map((t) => ({ anchor: ANCHOR, anchorBlob: t.anchorBlob, ranges: t.ranges })) },
  order: { tier: 0, a: 1, b: 0 }, grant: null, reservedForReq: null,
});
const siblingOf = (store: ClaimStore, seat: { peer: PeerId; seat: string }, srcBlob: BlobRef, ranges: Ranges): ViewClaim => {
  const d = store.putDraft(draft('S', seat, 'p.py', srcBlob, ranges));
  return { ...viewFolded(null, ranges), claimId: d.claimId, source: { kind: 'tentative', srcBlob: d.srcBlob, srcRanges: d.srcRanges } };
};

test('claimView is the HELD non-STALE folded claims, then this daemon\'s confirmed TENTATIVE drafts in local order, with grants on the records (R1-039, REG-21, R4-29, A-07)', T, async () => {
  const u = await unitService();
  try {
    const state = initialFoldState(PROTOCOL);
    state.claims['A'] = rec('A');
    state.claims['B'] = rec('B', { state: 'STALE' });
    state.claims['C'] = rec('C', { state: 'RELEASED' });
    state.claims['D'] = rec('D', {
      holder: { peer: P1, epoch: E1, seat: 'S1', agent: 'main' },
      grant: { req_id: 'req-1', grantee: { peer: P2, epoch: E2, seat: 'T1' }, cs_id: 'cs-g', since_height: 3 },
    });
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('view-order'));
    const src = u.snap('p.py', Buffer.from('x\n'));
    store.putDraft(draft('E', { peer: P1, seat: 'S1' }, 'p.py', src, [[10, 20]]));
    store.putDraft(draft('F', { peer: P1, seat: 'S2' }, 'p.py', src, [[30, 40]]));
    const v = claimView(ctxOf(u, state, new Map([['A', { height: 10, line: 0 }], ['D', { height: 12, line: 3 }]]), store, fakeBlobs(u).lines));
    assert.ok(v !== null);
    assert.deepEqual(v.claims.map((c) => c.claimId), ['A', 'D', 'E', 'F']);
    assert.deepEqual(v.claims.map((c) => c.order), [
      { tier: 0, a: 10, b: 0 }, { tier: 0, a: 12, b: 3 }, { tier: 1, a: 1, b: 0 }, { tier: 1, a: 2, b: 0 },
    ]);
    assert.deepEqual(v.claims[1]!.grant, { req_id: 'req-1', grantee: { peer: P2, epoch: E2, seat: 'T1' }, cs_id: 'cs-g', since_height: 3 });
    assert.equal(v.claims[2]!.source.kind, 'tentative');
    assert.deepEqual((v.claims[2]!.source as { srcBlob: BlobRef }).srcBlob, src);
    assert.equal(v.claims[3]!.source.kind, 'tentative');
  } finally {
    await u.close();
  }
});

test('isEarlier orders tier 0 before tier 1, tier 0 by (height, line), tier 1 by confirmSeq; a re-confirmed draft keeps its seq (R4-29, contract addition 3)', T, async () => {
  assert.ok(isEarlier({ tier: 0, a: 10, b: 0 }, { tier: 0, a: 10, b: 1 }));
  assert.ok(isEarlier({ tier: 0, a: 10, b: 1 }, { tier: 0, a: 11, b: 0 }));
  assert.ok(isEarlier({ tier: 0, a: 11, b: 0 }, { tier: 1, a: 1, b: 0 }));
  assert.ok(isEarlier({ tier: 1, a: 1, b: 0 }, { tier: 1, a: 2, b: 0 }));
  assert.ok(!isEarlier({ tier: 1, a: 2, b: 0 }, { tier: 0, a: 0, b: 0 }));
  const u = await unitService();
  try {
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('seq'));
    const src = u.snap('p.py', Buffer.from('x\n'));
    const d1 = store.putDraft(draft('k1', { peer: P1, seat: 'S1' }, 'p.py', src, [[1, 2]]));
    store.putDraft(draft('k2', { peer: P1, seat: 'S1' }, 'p.py', src, [[5, 6]]));
    const d1b = store.putDraft(draft('k1', { peer: P1, seat: 'S1' }, 'p.py', src, [[1, 3]]));
    assert.equal(d1b.confirmSeq, d1.confirmSeq, 'a replaced draft keeps its confirmSeq');
    assert.deepEqual(store.drafts().map((d) => [d.claimId, d.confirmSeq]), [['k1', 1], ['k2', 2]]);
    assert.ok(isEarlier({ tier: 1, a: d1.confirmSeq, b: 0 }, { tier: 1, a: 2, b: 0 }));
  } finally {
    await u.close();
  }
});

test('claimViewOf excludes the reader\'s own claims, STALE claims and claims the reader holds an active grant on, and keeps sibling drafts with their srcBlob (FEAT-F05-01, R1-160, R2-O05, 2X-20)', T, async () => {
  const u = await unitService();
  try {
    const state = initialFoldState(PROTOCOL);
    state.claims['A'] = rec('A');
    state.claims['B'] = rec('B', { state: 'STALE' });
    state.claims['D'] = rec('D', { holder: { peer: P1, epoch: E1, seat: 'S1', agent: 'main' } });
    state.claims['G'] = rec('G', { grant: { req_id: 'req-2', grantee: { peer: P1, epoch: E1, seat: 'S2' }, cs_id: 'cs-g', since_height: 1 } });
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('reader'));
    const src = u.snap('p.py', Buffer.from('x\n'));
    store.putDraft(draft('E', { peer: P1, seat: 'S1' }, 'p.py', src, [[10, 20]]));
    const ctx = ctxOf(u, state, new Map([['A', { height: 10, line: 0 }], ['D', { height: 12, line: 3 }], ['G', { height: 11, line: 0 }]]), store, fakeBlobs(u).lines);
    const out = claimViewOf(ctx, { peer: P1, seat: 'S2' });
    assert.deepEqual(out.map((c) => c.claimId), ['A', 'D', 'E']);
    const e = out[2]!;
    assert.equal(e.source.kind, 'tentative');
    assert.deepEqual((e.source as { srcBlob: BlobRef }).srcBlob, src);
  } finally {
    await u.close();
  }
});

test('mapClaimInto maps ranges and tombstones by REG-07 local mode, a sibling draft from its srcBlob (R1-005, R1-098, REG-12, REG-04)', T, async () => {
  const u = await unitService();
  try {
    const fake = fakeBlobs(u);
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('map'));
    const anchor = fake.add('c'.repeat(40), defs(60));   // 120 rows: f_0..f_59
    const above5: DiskSnapshotId = u.snap('above.py', Buffer.concat([rows(5, (i) => `pre_${i} = ${i}`), defs(60)]));
    // f_39..f_44 (anchor rows 79–90) deleted from the copy: the tombstone's image is TOMBSTONE there.
    const droppedId: DiskSnapshotId = u.snap('dropped.py',
      Buffer.concat([defs(39), Buffer.from(`${Array.from({ length: 15 }, (_, i) => `def f_${45 + i}():\n    return ${45 + i}`).join('\n')}\n`, 'utf8')]));
    const ctx = ctxOf(u, null, new Map(), store, fake.lines);
    const dl = clockBudgets(u.clock).deadline('map');
    assert.deepEqual(mapClaimInto(ctx, viewFolded(anchor, [[10, 20]]), above5, dl), [[15, 25]]);
    const withTomb = viewFolded(anchor, [[10, 20]], [{ anchorBlob: anchor, ranges: [[79, 90]] }]);
    assert.deepEqual(mapClaimInto(ctx, withTomb, droppedId, dl), [[10, 20]], 'the tombstone whose image is TOMBSTONE drops out');
    const sib = siblingOf(store, { peer: P2, seat: 'T1' }, above5 ? u.snap('sib.py', defs(60)) : above5, [[10, 20]]);
    assert.deepEqual(mapClaimInto(ctx, sib, above5, dl), [[15, 25]], 'a sibling draft maps from its srcBlob');
    const bigOther: DiskSnapshotId = u.snap('big2.py', rows(6_000, (i) => `w = ${i}`));
    assert.equal(mapClaimInto(ctx, viewFolded(anchor, [[10, 20]]), bigOther, dl), 'WHOLE_FILE', 'D > 5,000 is WHOLE_FILE');
    assert.equal(mapClaimInto(ctx, { ...viewFolded(anchor, [[10, 20]]), regionSpec: 'rs-2' }, above5, dl), 'WHOLE_FILE', 'a foreign regionSpec is WHOLE_FILE');
    assert.equal(mapClaimInto(ctx, { ...viewFolded(anchor, [[10, 20]]), granularity: 'file' }, above5, dl), 'WHOLE_FILE', 'a file claim is WHOLE_FILE');
  } finally {
    await u.close();
  }
});

test('RegionService.mapRanges local mode onto a DiskSnapshotId view blob (F05 prerequisite, R1-160, R2-O05)', T, async () => {
  const u = await unitService();
  try {
    const anchor = u.snap('anchor.py', defs(6_000));
    const above3 = u.snap('view.py', Buffer.concat([rows(3, (i) => `pre_${i} = ${i}`), defs(6_000)]));
    assert.deepEqual(await u.s.mapRanges(anchor, above3, [[10, 20]], 'local'), [[13, 23]]);
    // f_5..f_10 (anchor rows 11–22) deleted: every claimed row gone.
    const gone = u.snap('gone.py', Buffer.concat([defs(5), Buffer.from(`${Array.from({ length: 5_990 }, (_, i) => `def f_${11 + i}():\n    return ${11 + i}`).join('\n')}\n`, 'utf8')]));
    assert.equal(await u.s.mapRanges(anchor, gone, [[11, 20]], 'local'), 'TOMBSTONE', 'every claimed row deleted is TOMBSTONE');
    const rewritten = u.snap('rew.py', rows(6_000, (i) => `w = ${i}`));
    assert.equal(await u.s.mapRanges(anchor, rewritten, [[10, 20]], 'local'), 'WHOLE_FILE', 'a 6,000-row rewrite is WHOLE_FILE');
  } finally {
    await u.close();
  }
  const injector = testBudgetInjector();
  injector.expire('map', 1);
  const u3 = await unitService({ inject: injector });
  try {
    const anchor = u3.snap('anchor.py', defs(6_000));
    const above3 = u3.snap('view.py', Buffer.concat([rows(3, (i) => `pre_${i} = ${i}`), defs(6_000)]));
    assert.equal(await u3.s.mapRanges(anchor, above3, [[10, 20]], 'local'), 'WHOLE_FILE', 'the 200 ms local cap expired → WHOLE_FILE');
  } finally {
    await u3.close();
  }
});

test('M22 site: with matchByLabel a renamed held body is matched by label instead of by lines (R4-62, REG-12, INV-REG-NOLABEL)', T, async () => {
  const u = await unitService();
  try {
    const fake = fakeBlobs(u);
    const anchor = fake.add('d'.repeat(40), Buffer.from('def compute_total():\n    return 1\n\ndef other():\n    return 2\n', 'utf8'));
    const base: DiskSnapshotId = u.snap('base.py', Buffer.from('def compute_sum():\n    return 1\n\ndef other():\n    return 2\n', 'utf8'));
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('m22'));
    const ctx = ctxOf(u, null, new Map(), store, fake.lines);
    const dl = clockBudgets(u.clock).deadline('map');
    const view = viewFolded(anchor, [[1, 2]], [], LABEL('compute_total'));
    assert.deepEqual(mapClaimInto(ctx, view, base, dl), [[1, 2]], 'by lines the renamed body still maps');
    const baseUnits = [
      { label: LABEL('compute_sum'), ranges: [[1, 2]] as Ranges, leaf: true, residue: false },
      { label: LABEL('other'), ranges: [[4, 5]] as Ranges, leaf: true, residue: false },
    ];
    assert.deepEqual(mapByLabel(view.label, baseUnits), [], 'with matchByLabel no unit carries the claim\'s label → [] (a mutant gate would miss it)');
    assert.deepEqual(mapByLabel(view.label, [{ label: LABEL('compute_total'), ranges: [[7, 9]] as Ranges, leaf: true, residue: false }]), [[7, 9]], 'a present label maps its unit');
  } finally {
    await u.close();
  }
});

test('no claim reader finds a claim by label — 200 seeded runs (REG-12, R1-098, INV-REG-NOLABEL)', T, async () => {
  const u = await unitService();
  try {
    const fake = fakeBlobs(u);
    const anchor = fake.add('e'.repeat(40), defs(80));
    const to: DiskSnapshotId = u.snap('to.py', defs(80));
    const src: DiskSnapshotId = u.snap('src.py', defs(80));
    const dl = clockBudgets(u.clock).deadline('map');
    const build = (seed: string): { ctx: ClaimCtx; folded: readonly string[] } => {
      const rnd = seededRandom(seed);
      const word = (): string => ['a', 'b', 'c', 'd', 'e', 'f', 'g'][rnd.bytes(1)[0]! % 7]! + String(rnd.bytes(1)[0]!);
      const label = (): Label => ({ kind: word(), qualname: word(), simple: word(), type: word(), disc: word() });
      const state = initialFoldState(PROTOCOL);
      state.claims['A'] = rec('A', { label: label() });
      state.claims['D'] = rec('D', { holder: { peer: P1, epoch: E1, seat: 'S1', agent: 'main' }, label: label() });
      const store = new ClaimStore(u.snapshots, new TableCache(), rnd);
      store.putDraft({ ...draft('E', { peer: P1, seat: 'S1' }, 'p.py', src, [[10, 20]]), label: label() });
      const ctx = ctxOf(u, state, new Map([['A', { height: 10, line: 0 }], ['D', { height: 12, line: 3 }]]), store, fake.lines);
      return { ctx, folded: ['A', 'D'] };
    };
    const sample = (ctx: ClaimCtx, folded: readonly string[]): unknown => ({
      view: claimView(ctx)!.claims.map((c) => [c.claimId, c.path, c.source.kind, c.source.kind === 'folded' ? c.source.ranges : c.source.srcRanges]),
      of: claimViewOf(ctx, { peer: P1, seat: 'S2' }).map((c) => c.claimId),
      maps: folded.map((id) => mapClaimInto(ctx, claimView(ctx)!.claims.find((c) => c.claimId === id)!, to, dl)),
    });
    const base = build('nolabel-base');
    const baseline = sample(base.ctx, base.folded);
    for (let i = 0; i < 200; i++) {
      const run = build(`nolabel-${i}`);
      assert.deepEqual(sample(run.ctx, run.folded), baseline, `run ${i}`);
    }
  } finally {
    await u.close();
  }
});

test('seatIsLater: a TENTATIVE sibling claim is later only than seats without an earlier intersecting claim (contract addition 1, REG-21)', T, async () => {
  const u = await unitService();
  try {
    const state = initialFoldState(PROTOCOL);
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('later'));
    const src = u.snap('p.py', defs(40));
    store.putDraft(draft('C', { peer: P1, seat: 'S1' }, 'p.py', src, [[10, 20]]));
    const ctx0 = ctxOf(u, state, new Map(), store, fakeBlobs(u).lines);
    const c = claimView(ctx0)!.claims[0]!;
    assert.deepEqual(c.order, { tier: 1, a: 1, b: 0 });
    assert.equal(seatIsLater(ctx0, { peer: P1, seat: 'S2' }, c, [[10, 20]], 'p.py'), true, 'S2 with no claim on p → later');
    state.claims['B2'] = rec('B2', { holder: { peer: P1, epoch: E1, seat: 'S2', agent: 'main' }, ranges: [[12, 15]] });
    const ctx1 = ctxOf(u, state, new Map([['B2', { height: 5, line: 0 }]]), store, fakeBlobs(u).lines);
    assert.equal(seatIsLater(ctx1, { peer: P1, seat: 'S2' }, c, [[10, 20]], 'p.py'), false, 'S2 holding an earlier intersecting HELD claim → not later');
    state.claims['B2'] = rec('B2', { holder: { peer: P1, epoch: E1, seat: 'S2', agent: 'main' }, ranges: [[100, 110]] });
    assert.equal(seatIsLater(ctx1, { peer: P1, seat: 'S2' }, c, [[10, 20]], 'p.py'), true, 'S2 holding an earlier claim on another unit of p → later');
  } finally {
    await u.close();
  }
});
