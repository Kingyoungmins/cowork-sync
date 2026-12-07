// The keying tests (Plan 4 Task 13; 04-regions §3.17 keying and the display paragraph, REG-30, REG-12, R2-B06;
// glossary §24 default 10, INV-REG-NOLABEL): shadowClaimId's earliest-in-claim-order pick, newestHeldClaim's board
// position, resolveClaimArg's ids-and-all resolution (never a label or a symbol name), and the display clause —
// mapClaimInto selects the mapped lines by oid and writes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialFoldState, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import type { PeerId } from '../../src/board/ids.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import { newestHeldClaim, resolveClaimArg, shadowClaimId } from '../../src/claims/labels.js';
import { mapClaimInto, type ClaimCtx } from '../../src/claims/view.js';
import type { ViewClaim } from '../../src/claims/types.js';
import { ClaimStore } from '../../src/claims/store.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import { clockBudgets } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import { isDisk, type DiskSnapshotId, type BlobRef } from '../../src/regions/types.js';
import { seededRandom } from '../../src/ports/random.js';
import { UNIT_EPOCH_BASE, unitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const E1 = 'ep-1';
const E2 = 'ep-2';
const PROTOCOL = genesisProtocol(12, 'rs-1');
const S1 = 'a'.repeat(32);   // a seat id of p1 (32-hex)
const S2 = 'd'.repeat(32);
const ANCHOR = parseOid('c'.repeat(40));
const FOLDED = 'kbcdefghij234567';    // a folded claim id (^[a-z2-7]{16}$)
const UNFOLDED = 'zzzdefghij234567';  // an id-shaped string that never folded

const LABEL = (qualname: string): ClaimLabel => ({ kind: 'function', qualname, simple: qualname, type: 'fn', disc: '' });
const ITERATE: ClaimLabel = { kind: 'method', qualname: 'Engine.iterate', simple: 'iterate', type: 'Engine', disc: '' };

/** A folded ViewClaim over an explicit stored-oid anchor (the shape view.ts's foldedView builds). */
const vc = (claimId: string, order: { tier: 0 | 1; a: number; b: number }, label: ClaimLabel = LABEL('compute_total')): ViewClaim => ({
  claimId, path: 'src/m.py', holder: { peer: P2, epoch: E2, seat: 'T1', agent: 'main' }, granularity: 'symbol',
  label, regionSpec: 'rs-1', csId: 'cs-x',
  source: { kind: 'folded', anchor: ANCHOR, anchorBlob: ANCHOR, ranges: [[5, 7]], tombstones: [] },
  order, grant: null, reservedForReq: null,
});

/** A ClaimRec for a hand-built fold state. */
const rec = (id: string, o: Partial<ClaimRec> = {}): ClaimRec => ({
  path: 'src/m.py', anchor: ANCHOR, base_blob: parseOid('b'.repeat(40)), ranges: [[5, 7]], tombstones: [],
  granularity: 'symbol', label: LABEL('compute_total'), regionSpec: 'rs-1', cs_id: 'cs-x', op_id: `op-${id}`,
  holder: { peer: P1, epoch: E1, seat: S1, agent: 'main' }, state: 'HELD', ...o,
});

/** s1's three HELD claims at their board positions, one RELEASED, plus another holder's folded claim. */
function keyedState(): { state: FoldState; order: Map<string, { height: number; line: number }> } {
  const state = initialFoldState(PROTOCOL);
  const order = new Map<string, { height: number; line: number }>();
  const put = (id: string, h: number, l: number, o: Partial<ClaimRec> = {}): void => {
    state.claims[id] = rec(id, o);
    order.set(id, { height: h, line: l });
  };
  put('ka', 10, 1);
  put('kb', 12, 3, { label: ITERATE });
  put('kc', 12, 1);
  put('kd', 20, 1, { state: 'RELEASED' });
  state.claims[FOLDED] = rec(FOLDED, { holder: { peer: P2, epoch: E2, seat: 'T1', agent: 'main' } });
  order.set(FOLDED, { height: 38, line: 0 });
  return { state, order };
}

// Plan doc's Notes, M15: 15 rows, unit b at rows 5–7.
const M15 = (): Buffer => Buffer.from([
  'def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '',
  'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v',
].join('\n') + '\n', 'utf8');

/** M15 with the two rows `# x` / `# y` inserted above row 5 (the display clause's view blob). */
const M15Above5 = (): Buffer => {
  const parts = M15().toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return Buffer.from([...parts.slice(0, 4), '# x', '# y', ...parts.slice(4)].join('\n') + '\n', 'utf8');
};

/** The line rows of a snapshot's bytes (each row keeps its LF; the trailing empty part is dropped). */
const rowsOf = (b: Buffer): readonly Buffer[] => {
  const parts = b.toString('utf8').split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((r) => Buffer.from(`${r}\n`, 'utf8'));
};

test('shadowClaimId picks the earliest foreign claim in claim order (REG-30, R2-B06, HLD-47 key)', () => {
  const k1 = vc('k1', { tier: 0, a: 40, b: 2 });
  const k2 = vc('k2', { tier: 0, a: 38, b: 7 });
  const k3 = vc('k3', { tier: 1, a: 1, b: 0 });   // a TENTATIVE draft's tier-1 order entry
  assert.equal(shadowClaimId([k1, k2, k3]), 'k2');
  assert.equal(shadowClaimId([]), null, 'nothing intersected: no shadow');
  assert.equal(shadowClaimId([k1, { ...k2, label: LABEL('b2') }, k3]), 'k2', 'a rename does not change the pick');
});

test('newestHeldClaim picks the seat\'s newest HELD claim by board position (glossary §24 default 10, R2-B06)', () => {
  const { state, order } = keyedState();
  const seat1 = { peer: P1, epoch: E1, seat: S1 };
  assert.equal(newestHeldClaim(state, order, seat1), 'kb', 'the (12, 3) claim beats (12, 1), (10, 1) and the RELEASED (20, 1)');
  assert.equal(newestHeldClaim(state, order, { peer: P1, epoch: E1, seat: S2 }), null, 'a seat with none');
});

test('resolveClaimArg resolves claim ids and all, never names (REG-12, REG-30, R2-B06, INV-REG-NOLABEL)', () => {
  const { state, order } = keyedState();
  const seat1 = { peer: P1, epoch: E1, seat: S1 };
  assert.deepEqual(resolveClaimArg(state, order, seat1, 'all'), ['ka', 'kc', 'kb'], 's1\'s three HELD ids in claim order');
  assert.deepEqual(resolveClaimArg(state, order, { peer: P1, epoch: E1, seat: S2 }, FOLDED), [FOLDED], 'a folded id of any holder');
  assert.equal(resolveClaimArg(state, order, seat1, 'compute_total'), 'NOT_FOUND', 'a symbol name');
  assert.equal(resolveClaimArg(state, order, seat1, 'b'), 'NOT_FOUND', 'a unit name');
  assert.equal(resolveClaimArg(state, order, seat1, 'iterate'), 'NOT_FOUND', 'the simple of a held claim\'s label');
  assert.equal(resolveClaimArg(state, order, seat1, UNFOLDED), 'NOT_FOUND', 'an id-shaped string that never folded');
});

test('displays select mapped lines by oid and write nothing (REG-30 display clause)', T, async () => {
  const u = await unitService();
  try {
    // The claim's anchor is a stored oid the fake reader serves; the view blob is a DiskSnapshotId of M15 plus
    // `# x` / `# y` above row 5. The unit harness reads no git object at all (its repo stand-in throws on every
    // call), so the display clause's "writes nothing" — no loose object, no daemon-log line, no security.jsonl
    // line — is structural: mapClaimInto performs no I/O beyond the ctx.lines reader.
    const anchor = ANCHOR;
    const fake = new Map<Oid, readonly Buffer[]>([[anchor, rowsOf(M15())]]);
    const lines = (r: BlobRef): readonly Buffer[] | null => (isDisk(r) ? rowsOf(u.snapshots.bytes(r)) : fake.get(r) ?? null);
    const view: DiskSnapshotId = u.snap('view.py', M15Above5());
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('keying'));
    const ctx: ClaimCtx = { tip: UNIT_EPOCH_BASE, state: null, order: new Map(), store, self: P1, regionSpec: 'rs-1', lines };
    const dl = clockBudgets(u.clock).deadline('map');
    const claim = vc(FOLDED, { tier: 0, a: 5, b: 0 });
    for (let i = 0; i < 100; i++) assert.deepEqual(mapClaimInto(ctx, claim, view, dl), [[7, 9]], `call ${i}`);
  } finally {
    await u.close();
  }
});
