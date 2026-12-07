// The CONFIRM tests (Plan 4 Task 11; plan lines 2472–2478): step 1's shrink guard and the deferred store
// entry, the two-read confirm of a real emptying (T-REG-27 (b)/(c)), the EOL/BOM-only no-hunks form, K2's
// view-at-open rule and the holder on touches (R2-A13), and step 5's wake-only notOwnContained (T-REG-25,
// REG-33). The step-owned step 0 answers (an unstable post, the non-LIVE paths) are pinned on the engine in
// test/integration/seatEffect.test.ts (contract addition 2); confirm itself never sees them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirm, type ConfirmCtx } from '../../src/claims/confirm.js';
import { ClaimStore } from '../../src/claims/store.js';
import { clockBudgets, type Deadline } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import type { DiskSnapshotId, Label, TableOrNone } from '../../src/regions/types.js';
import { seededRandom } from '../../src/ports/random.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid } from '../../src/git/oid.js';
import type { ClaimView, ConfirmResult, SeatEffect, ViewClaim } from '../../src/claims/types.js';
import { fixture } from '../helpers/regionFixtures.js';
import { unitService, type UnitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const ANCHOR = parseOid('a'.repeat(40));
const PATH = 'src/orders.py';
const CS1 = 'cs-s1';
const LABEL = (qualname: string): Label => ({ kind: 'function', qualname, simple: qualname, type: 'fn', disc: '' });

/** Rows of `n` defs, two rows each (def + return), LF-terminated: f_i occupies rows [2i+1, 2i+2]. */
const defs = (n: number): Buffer =>
  Buffer.from(`${Array.from({ length: n }, (_, i) => `def f_${i}():\n    return ${i}`).join('\n')}\n`, 'utf8');
const editRow = (b: Buffer, row: number, text: string): Buffer => {
  const parts = b.toString('utf8').split('\n');
  parts[row - 1] = text;
  return Buffer.from(parts.join('\n'), 'utf8');
};
const insertAfter = (b: Buffer, row: number, text: string): Buffer => {
  const parts = b.toString('utf8').split('\n');
  parts.splice(row, 0, text);
  return Buffer.from(parts.join('\n'), 'utf8');
};
const split = (b: Buffer): readonly Buffer[] => {
  const parts = b.toString('utf8').split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((r) => Buffer.from(`${r}\n`, 'utf8'));
};
const noTable = (): TableOrNone => ({ kind: 'NO_TABLE', reason: 'budget', lineCount: null });

/** A folded HELD claim on `ranges` (the anchor doubles as the anchor blob — the fold's coordinates convention). */
const claim = (claimId: string, holder: { peer: PeerId; seat: string; epoch: string; agent: string }, qualname: string, ranges: Array<[number, number]>, csId: string): ViewClaim => ({
  claimId, path: PATH, holder, granularity: 'symbol', label: LABEL(qualname), regionSpec: 'rs-1', csId,
  source: { kind: 'folded', anchor: ANCHOR, anchorBlob: ANCHOR, ranges, tombstones: [] },
  order: { tier: 0, a: 10, b: 0 }, grant: null, reservedForReq: null,
});
const p2Claim = (claimId: string, qualname: string, ranges: Array<[number, number]>): ViewClaim =>
  claim(claimId, { peer: P2, seat: 'T1', epoch: 'ep-2', agent: 'main' }, qualname, ranges, 'cs-p2');
const s1Claim = (claimId: string, qualname: string, ranges: Array<[number, number]>): ViewClaim =>
  claim(claimId, { peer: P1, seat: 'S1', epoch: 'ep-1', agent: 'main' }, qualname, ranges, CS1);
const viewOf = (...claims: readonly ViewClaim[]): ClaimView => ({ tip: ANCHOR, claims });

interface Opts {
  readonly post: Buffer;
  readonly pre?: Buffer;
  readonly secondRead?: boolean;
  readonly viewAtOpen?: ClaimView;
  readonly postTable?: TableOrNone;
  readonly turn?: SeatEffect['turn'];
}
/** A confirm over `u`: a fresh store, the snapshot-backed post, the tables and view the caller pins. */
async function confirmOf(u: UnitService, o: Opts): Promise<{ r: ConfirmResult; store: ClaimStore; e: SeatEffect; snap: DiskSnapshotId }> {
  const pre = o.pre ?? defs(6);
  const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('confirm-test'));
  const snap = u.snap(PATH, o.post);
  const postTable = o.postTable ?? (await u.table(PATH, o.post)) ?? noTable();
  const ctx: ConfirmCtx = {
    store, selfSeat: 'S1', seatPeer: P1, path: PATH, regionSpec: 'rs-1',
    viewAtOpen: o.viewAtOpen ?? null, postTable, lastGood: null,
    preLines: split(pre), postLines: split(o.post), secondRead: o.secondRead ?? false,
    defer: (x) => store.deferConfirm(x), newClaimId: () => store.newClaimId(),
  };
  const e: SeatEffect = {
    seat: 'S1', agent: 'main', csId: CS1, path: PATH, pre: ANCHOR, post: snap,
    turn: o.turn ?? { origin: 'prompt', firstConfirmedInTurn: new Set<string>() },
    ...(o.viewAtOpen !== undefined ? { viewAtOpen: o.viewAtOpen } : {}),
  };
  return { r: confirm(e, ctx), store, e, snap };
}

test('CONFIRM step 1: an empty or > 50 %-shorter post-image without a confirming second read is deferred (T-REG-27 (b))', T, async () => {
  const u = await unitService();
  try {
    // 0 bytes, and a > 50 %-shorter image (24 bytes against 144): both defer, the effect is kept per cs_id.
    for (const post of [Buffer.alloc(0), defs(2)]) {
      const { r, store } = await confirmOf(u, { post });
      assert.equal(r.status, 'deferred');
      assert.deepEqual(r.hunksInBase, []);
      assert.deepEqual(r.touches, []);
      assert.deepEqual(r.localTouches, []);
      assert.deepEqual(r.drafts, []);
      assert.deepEqual(r.notOwnContained, []);
      assert.equal(store.deferred(CS1).length, 1);
      assert.equal(store.deferred(CS1)[0]!.path, PATH);
      assert.equal(store.deferred(CS1)[0]!.csId, CS1);
    }
    // A stable image of the same shape with a confirming second read is NOT deferred (step 1's escape).
    const kept = await confirmOf(u, { post: defs(2), secondRead: true });
    assert.equal(kept.r.status, 'confirmed');
  } finally { await u.close(); }
});

test('a Write that really empties the file confirms on two agreeing reads (T-REG-27 (c))', T, async () => {
  const u = await unitService();
  try {
    const { r } = await confirmOf(u, { post: Buffer.alloc(0), secondRead: true });
    assert.equal(r.status, 'confirmed');
    assert.equal(r.hunksInBase.length, 1);
    const h = r.hunksInBase[0]!;
    assert.deepEqual([h.aLo, h.aHi, h.bLo, h.bHi], [1, 12, 1, 0]);   // every row deleted
    assert.deepEqual(r.touches, []);
    assert.deepEqual(r.drafts, []);   // the path's content is gone: the absent-path form is EMIT's (Task 14)
    assert.deepEqual(r.localTouches, []);
  } finally { await u.close(); }
});

test('EOL/BOM-only differences give no hunks', T, async () => {
  const u = await unitService();
  try {
    const { r } = await confirmOf(u, { pre: fixture('big_lf.py'), post: fixture('big_wt.py') });
    assert.deepEqual(r.hunksInBase, []);   // the mapper's line equality (REG-15)
    assert.deepEqual(r.drafts, []);
    assert.deepEqual(r.touches, []);
    assert.deepEqual(r.localTouches, []);
    assert.deepEqual(r.notOwnContained, []);
    assert.equal(r.status, 'confirmed');
  } finally { await u.close(); }
});

test('touches use the view recorded at the Pre or TXN open: a claim folded between Pre and Post is not a CONFIRM touch', T, async () => {
  const u = await unitService();
  try {
    // The hunk edits f_2; the open's view holds this seat's own claim there (a claim folded into the CURRENT
    // view between Pre and Post would be B1's — K2: the open's view decides, and confirm sees only that one).
    const post = editRow(defs(6), 6, '    return 99');
    const { r } = await confirmOf(u, { post, viewAtOpen: viewOf(s1Claim('own-1', 'f_2', [[5, 6]])) });
    assert.equal(r.status, 'confirmed');
    assert.deepEqual(r.touches, []);
  } finally { await u.close(); }
});

test('CONFIRM touches carry the holder', T, async () => {
  const u = await unitService();
  try {
    const post = editRow(defs(6), 4, '    return 11');   // an edit inside P2's f_1 [[3, 4]]
    const { r } = await confirmOf(u, { post, viewAtOpen: viewOf(p2Claim('c-p2', 'f_1', [[3, 4]])) });
    assert.equal(r.status, 'confirmed');
    assert.equal(r.touches.length, 1);
    assert.deepEqual(r.touches[0], { claimId: 'c-p2', holder: { peer: P2, seat: 'T1', epoch: 'ep-2', agent: 'main' }, reason: 'base-overlap' });
  } finally { await u.close(); }
});

test('F4-33: CONFIRM maps each claim of the open\'s view from its anchor into the pre-image — 10 rows added above since the anchor: an f_10 edit touches, an f_5 edit does not (04 §3.11 CONFIRM step 3)', T, async () => {
  const u = await unitService();
  try {
    const HEADER = Array.from({ length: 10 }, (_, i) => `# header ${i}\n`).join('');
    const SHIFTED = parseOid('c'.repeat(40));
    const anchorBytes = defs(30);
    const preB = Buffer.from(HEADER + anchorBytes.toString('utf8'), 'utf8');
    const at = (c: ViewClaim): ViewClaim => ({ ...c, source: { kind: 'folded', anchor: SHIFTED, anchorBlob: SHIFTED, ranges: [[21, 22]], tombstones: [] } });
    for (const [row, expect] of [[32, ['X']], [22, []]] as const) {   // f_10's return row, f_5's return row, in the pre-image
      const postB = editRow(preB, row, '    return 1000');
      const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('confirm-shift'));
      const pre = u.snap(PATH, preB);
      const ctx: ConfirmCtx = {
        store, selfSeat: 'S1', seatPeer: P1, path: PATH, regionSpec: 'rs-1',
        viewAtOpen: viewOf(at(p2Claim('X', 'f_10', [[21, 22]]))), postTable: await u.table(PATH, postB), lastGood: null,
        preLines: split(preB), postLines: split(postB), secondRead: true,
        defer: (x) => store.deferConfirm(x), newClaimId: () => store.newClaimId(),
        lines: (r) => (r === SHIFTED ? split(anchorBytes) : null),
      };
      const e: SeatEffect = { seat: 'S1', agent: 'main', csId: CS1, path: PATH, pre, post: u.snap(PATH, postB), turn: { origin: 'prompt', firstConfirmedInTurn: new Set<string>() } };
      const r = confirm(e, ctx);
      assert.deepEqual(r.touches.map((t) => t.claimId), expect, `an edit of pre row ${row}`);
    }
  } finally { await u.close(); }
});

test('F4-33: a claim CONFIRM cannot map (its anchor unreadable) is a degraded-whole-file touch, never read in raw anchor rows', T, async () => {
  const u = await unitService();
  try {
    const GONE = parseOid('0'.repeat(40));
    const post = editRow(defs(6), 10, '    return 99');   // an edit of f_4, outside the claim's raw anchor rows
    const c = p2Claim('X', 'f_1', [[3, 4]]);
    const { r } = await confirmOf(u, { post, viewAtOpen: viewOf({ ...c, source: { kind: 'folded', anchor: GONE, anchorBlob: GONE, ranges: [[3, 4]], tombstones: [] } }) });
    assert.deepEqual(r.touches.map((t) => [t.claimId, t.reason]), [['X', 'degraded-whole-file']]);
  } finally { await u.close(); }
});

test('F4-33 round 1 (SPEC I-4, ROBUST I-1): CONFIRM and Algorithm CLAIM map under the map deadline (REG-07 local mode, 04:499), never PREDICT\'s gate deadline — an expired gate deadline keeps the far foreign claim untouched and the own claim reused', T, async () => {
  const u = await unitService();
  try {
    const HEADER = Array.from({ length: 10 }, (_, i) => `# header ${i}\n`).join('');
    const SHIFTED = parseOid('c'.repeat(40));
    const anchorBytes = defs(30);
    const preB = Buffer.from(HEADER + anchorBytes.toString('utf8'), 'utf8');
    const postB = editRow(preB, 32, '    return 1000');   // f_10's return row in the pre-image (anchor row 22)
    const at = (c: ViewClaim, ranges: Array<[number, number]>): ViewClaim => ({ ...c, source: { kind: 'folded', anchor: SHIFTED, anchorBlob: SHIFTED, ranges, tombstones: [] } });
    const view = viewOf(at(p2Claim('X', 'f_5', [[11, 12]]), [[11, 12]]), at(s1Claim('own-1', 'f_10', [[21, 22]]), [[21, 22]]));
    const expired: Deadline = { kind: 'gate', budgetMs: 15, expired: () => true, remainingMs: () => 0 };
    const run = async (mapDeadline?: () => Deadline): Promise<ConfirmResult> => {
      const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('confirm-map-deadline'));
      const ctx: ConfirmCtx = {
        store, selfSeat: 'S1', seatPeer: P1, path: PATH, regionSpec: 'rs-1',
        viewAtOpen: view, postTable: await u.table(PATH, postB), lastGood: null,
        preLines: split(preB), postLines: split(postB), secondRead: true,
        defer: (x) => store.deferConfirm(x), newClaimId: () => 'new-1',
        lines: (r) => (r === SHIFTED ? split(anchorBytes) : null),
        ...(mapDeadline !== undefined ? { mapDeadline } : {}),
      };
      const e: SeatEffect = { seat: 'S1', agent: 'main', csId: CS1, path: PATH, pre: u.snap(PATH, preB), post: u.snap(PATH, postB), turn: { origin: 'prompt', firstConfirmedInTurn: new Set<string>() } };
      return confirm(e, ctx);   // C4-20 item 2: confirm takes no gate deadline at all (it was never read)
    };
    // No mapDeadline (the default never expires) and a never-expiring one: confirm has no gate deadline to read.
    for (const md of [undefined, () => clockBudgets(u.clock).deadline('map')]) {
      const r = await run(md);
      assert.deepEqual(r.touches, [], 'f_5 lies far from the f_10 edit: no degraded-whole-file touch');
      assert.deepEqual(r.drafts.map((d) => d.claimId), ['own-1'], 'the own f_10 claim is reused');
    }
    // An expired map deadline is the one the mapping reads: every claim maps WHOLE_FILE.
    const late = await run(() => ({ ...expired, kind: 'map' }));
    assert.deepEqual(late.touches.map((t) => [t.claimId, t.reason]), [['X', 'degraded-whole-file']]);
  } finally { await u.close(); }
});

test('notOwnContained is computed only for a wake turn (T-REG-25)', T, async () => {
  const u = await unitService();
  try {
    const wake = { origin: 'wake' as const, firstConfirmedInTurn: new Set<string>() };
    const open = viewOf(s1Claim('own-1', 'f_2', [[5, 6]]));   // O = S1's claim on f_2
    // (i) a hunk inside O → not listed.
    const inside = await confirmOf(u, { post: editRow(defs(6), 6, '    return 99'), viewAtOpen: open, turn: wake });
    assert.equal(inside.r.status, 'confirmed');
    assert.deepEqual(inside.r.notOwnContained, []);
    // (ii) a hunk in the unclaimed neighbour f_4 → listed.
    const outside = await confirmOf(u, { post: editRow(defs(6), 10, '    return 99'), viewAtOpen: open, turn: wake });
    assert.equal(outside.r.notOwnContained.length, 1);
    assert.deepEqual([outside.r.notOwnContained[0]!.aLo, outside.r.notOwnContained[0]!.aHi], [10, 10]);
    // (iii) a boundary insertion decided only by NO_TABLE (touch step 4's image extent cannot answer) → listed.
    const boundary = await confirmOf(u, {
      post: insertAfter(defs(6), 6, '    x = 1'), viewAtOpen: open, turn: wake, postTable: noTable(),
    });
    assert.equal(boundary.r.notOwnContained.length, 1);
    assert.equal(boundary.r.notOwnContained[0]!.aHi, 6);   // a pure insertion after base row 6
    // (iv) the same shapes on a prompt turn → [] (REG-33: O is a wake-turn computation).
    const promptBody = await confirmOf(u, { post: editRow(defs(6), 10, '    return 99'), viewAtOpen: open });
    assert.deepEqual(promptBody.r.notOwnContained, []);
    const promptBoundary = await confirmOf(u, { post: insertAfter(defs(6), 6, '    x = 1'), viewAtOpen: open, postTable: noTable() });
    assert.deepEqual(promptBoundary.r.notOwnContained, []);
  } finally { await u.close(); }
});
