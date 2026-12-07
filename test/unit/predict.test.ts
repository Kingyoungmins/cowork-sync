// The PREDICT tests (Plan 4 Task 11; plan lines 2456–2470): the T-REG-11 unit form over Task 2's recorded hook
// payloads, normalizeForLocate's row-count property, locate's REG-28 forms, the Write rows, the gate and
// predict_wait budgets, the moved-code check, the touch sets (T-REG-19), the fallback and ownContained (T-REG-25).
// The step-owned step 0 answers (an unstable disk, the non-LIVE path classes) are pinned on the engine in
// test/integration/seatEffect.test.ts (contract addition 2); this file pins the ctx forms they feed and the
// whole-file touch through a NO_TABLE disk table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackRegion, normalizeForLocate, predict, type PredictCtx } from '../../src/claims/predict.js';
import { confirm, type ConfirmCtx } from '../../src/claims/confirm.js';
import { claimView, type ClaimCtx } from '../../src/claims/view.js';
import { ClaimStore } from '../../src/claims/store.js';
import { initialFoldState, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid } from '../../src/git/oid.js';
import { clockBudgets, testBudgetInjector, type BudgetInjector, type Deadline } from '../../src/regions/budgets.js';
import { TableCache } from '../../src/regions/cache.js';
import type { BlobRef, DiskSnapshotId, Label, Ranges, TableOrNone } from '../../src/regions/types.js';
import { seededRandom } from '../../src/ports/random.js';
import type { PredictQuery } from '../../src/claims/types.js';
import { fixture, formVariant, hookPayload } from '../helpers/regionFixtures.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const E1 = 'ep-1';
const E2 = 'ep-2';
const ANCHOR = parseOid('a'.repeat(40));
const BASE = parseOid('b'.repeat(40));
const PROTOCOL = genesisProtocol(12, 'rs-1');
const PATH = 'src/orders.py';
const LABEL = (qualname: string): Label => ({ kind: 'function', qualname, simple: qualname, type: 'fn', disc: '' });
const S1 = { peer: P1, seat: 'S1' };
const S2 = { peer: P2, seat: 'T1' };

/** Rows of `n` defs, two rows each (def + return), LF-terminated. */
const defs = (n: number, name: (i: number) => string = (i) => `f_${i}`): Buffer =>
  Buffer.from(`${Array.from({ length: n }, (_, i) => `def ${name(i)}():\n    return ${i}`).join('\n')}\n`, 'utf8');
const lfRows = (b: Buffer): string[] => {
  const s = b.toString('utf8');
  if (!s.endsWith('\n')) throw new Error('lfRows: the buffer does not end with LF');
  return s.slice(0, -1).split('\n');
};
/** The line rows of a snapshot's bytes (each row keeps its LF; the trailing empty part is dropped). */
const split = (b: Buffer): readonly Buffer[] => {
  const parts = b.toString('utf8').split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((r) => Buffer.from(`${r}\n`, 'utf8'));
};
const rec = (id: string, o: Partial<ClaimRec> = {}): ClaimRec => ({
  path: PATH, anchor: ANCHOR as unknown as string, base_blob: BASE as unknown as string, ranges: [[10, 20]], tombstones: [],
  granularity: 'symbol', label: LABEL('compute_total'), regionSpec: 'rs-1', cs_id: 'cs-x', op_id: `op-${id}`,
  holder: { peer: P2, epoch: E2, seat: 'T1', agent: 'main' }, state: 'HELD', ...o,
});
const draft = (claimId: string, seat: { peer: PeerId; seat: string }, ranges: Ranges): Omit<import('../../src/claims/types.js').Draft, 'confirmSeq'> => ({
  claimId, seat, agent: 'main', csId: `${seat.seat}/cs`, path: PATH, srcBlob: BASE, srcRanges: ranges, granularity: 'symbol', label: LABEL(qualnameOf(claimId)),
});
const qualnameOf = (claimId: string): string => `u_${claimId.toLowerCase()}`;
const noTable = (reason: 'binary' | 'special' | 'budget'): TableOrNone => ({ kind: 'NO_TABLE', reason, lineCount: null });

/** The claim view the predict reads, over a hand-built fold state and store. */
function viewOf(state: FoldState, store: ClaimStore): ReturnType<typeof claimView> {
  const base: ClaimCtx = {
    tip: UNIT_EPOCH_BASE, state, order: new Map(), store, self: P1, regionSpec: 'rs-1', lines: () => null,
  };
  return claimView(base);
}

/** A PredictCtx over `u`: the disk bytes, the tables the caller pins, the view the caller pins. */
interface CtxOpts {
  diskLines: readonly Buffer[];
  diskTable: TableOrNone;
  tableCached: boolean;
  view: ReturnType<typeof claimView>;
  viewTable?: TableOrNone | null;
  viewBlob?: BlobRef | null;
  state?: FoldState | null;
  inject?: BudgetInjector;
  suspect?: ReadonlySet<string>;
  onBudget?: (path: string, budget: 'gate' | 'predict_wait' | 'map') => void;
  /** Stored blobs the line reader serves (a claim anchored at a blob other than the base). */
  blobs?: ReadonlyMap<string, readonly Buffer[]>;
}
/** The PredictCtx over `u`. The claims and drafts of these cells anchor at BASE, the oid of the predict base (the view
 *  blob when the cell pins one, else the disk): the reader serves BASE those rows, so the REG-07 mapping into the base
 *  is the identity — the coordinates the cells' ranges are written in (F4-33: predict maps every claim from its
 *  anchor). `reparse` is step 7's V1 table: the unit service parses the predicted bytes (F4-34). */
function predictCtx(u: UnitService, o: CtxOpts): PredictCtx {
  const baseRows = o.viewBlob !== undefined && o.viewBlob !== null && typeof o.viewBlob === 'object' ? split(u.snapshots.bytes(o.viewBlob)) : o.diskLines;
  return {
    tip: UNIT_EPOCH_BASE, state: o.state ?? null, order: new Map(), store: new ClaimStore(u.snapshots, new TableCache(), seededRandom('predict-ctx')),
    self: P1, regionSpec: 'rs-1',
    lines: (r: BlobRef) => (typeof r === 'object' ? split(u.snapshots.bytes(r)) : r === BASE ? baseRows : o.blobs?.get(r) ?? null),
    diskTable: o.diskTable, tableCached: o.tableCached, diskLines: o.diskLines, viewTable: o.viewTable ?? null,
    view: o.view, onBudget: o.onBudget ?? (() => undefined), seat: S1,
    suspectOf: (id) => (o.suspect?.has(id) ?? false),
    waitDeadline: () => clockBudgets(u.clock, o.inject).deadline('predict_wait'),
    reparse: async (v1: Buffer, d: Deadline) => (d.expired() ? null : u.table(PATH, v1)),
  };
}
const qOf = (o: Partial<PredictQuery> & { input: PredictQuery['input'] }): PredictQuery => ({
  seat: 'S1', agent: 'main', tool: 'Edit', path: PATH, disk: BASE as unknown as DiskSnapshotId,
  viewBlob: null, turn: { origin: 'prompt', firstConfirmedInTurn: new Set<string>() }, ...o,
});
const gateOf = (u: UnitService, inject?: BudgetInjector) => clockBudgets(u.clock, inject).deadline('gate');

test('T-REG-11 unit form: predicted hunks equal CONFIRM hunks on the recorded payloads, with the foreign touch (T-REG-11, REG-28, R2-A03…R2-A05, 2X-13)', T, async () => {
  const u = await unitService();
  try {
    const scenarios = ['lf_old_string_on_bomcrlf', 'curly_quotes', 'replace_all_5_functions', 'old_string_two_units', 'multiedit_two_edits', 'write_whole_file'] as const;
    for (const name of scenarios) {
      const p = hookPayload(name);
      const pre = p.pre as { tool_name: string; tool_input: Record<string, unknown> };
      const before = p.before;
      const after = p.after;
      const preSnap = u.snap(`${name}.before.py`, before);
      const postSnap = u.snap(`${name}.after.py`, after);
      const preLines = split(before);
      const postLines = split(after);
      const postTable = await u.table(PATH, after);
      const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('treg11'));
      const emptyView = viewOf(initialFoldState(PROTOCOL), store)!;
      // predict's side: the base is the view blob (the recorded pre-image), the disk the recorded post-image.
      const q = qOf({ tool: pre.tool_name as PredictQuery['tool'], input: pre.tool_input as PredictQuery['input'], disk: postSnap, viewBlob: preSnap });
      const ctxOpts = { diskLines: postLines, diskTable: postTable, tableCached: true, viewTable: await u.table(PATH, before), viewBlob: preSnap as BlobRef | null };
      const r1 = await predict(q, predictCtx(u, { ...ctxOpts, view: emptyView }), gateOf(u));
      assert.equal(r1.status, 'located', name);
      // The foreign HELD claim rides one of the touched units: its ranges cover the first modifying hunk's base rows.
      const h = (r1.hunksInBase.find((x) => x.aLo <= x.aHi) ?? r1.hunksInBase[0])!;
      const state = initialFoldState(PROTOCOL);
      state.claims['X1'] = rec('X1', { ranges: [[h.aLo, Math.max(h.aHi, h.aLo)]] });
      const view = viewOf(state, store)!;
      const r = await predict(q, predictCtx(u, { ...ctxOpts, view }), gateOf(u));
      // confirm's side: the same pre/post pair through the step's ctx.
      const cctx: ConfirmCtx = {
        store, selfSeat: 'S1', seatPeer: P1, path: PATH, regionSpec: 'rs-1', viewAtOpen: view,
        postTable, lastGood: null, preLines, postLines, secondRead: true, defer: () => undefined, newClaimId: () => store.newClaimId(),
      };
      const e = { seat: 'S1', agent: 'main', csId: 'cs-1', path: PATH, pre: preSnap, post: postSnap, turn: { origin: 'prompt' as const, firstConfirmedInTurn: new Set<string>() } };
      const c = confirm(e, cctx);
      assert.deepEqual(r.hunksInBase, c.hunksInBase, `${name}: predicted hunks equal CONFIRM hunks`);
      assert.ok(r.touches.some((t) => t.claimId === 'X1'), `${name}: the foreign HELD claim on a touched unit is a touch`);
    }
    // NotebookEdit: every foreign claim on p touches (the whole-file prediction).
    const state = initialFoldState(PROTOCOL);
    state.claims['X1'] = rec('X1');
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('nb'));
    const bytes = defs(30);
    const view = viewOf(state, store)!;
    const q = qOf({ tool: 'NotebookEdit', input: {}, disk: u.snap('nb.py', bytes), viewBlob: null });
    const r = await predict(q, predictCtx(u, { diskLines: split(bytes), diskTable: noTable('special'), tableCached: false, view }), gateOf(u));
    assert.deepEqual(r.touches.map((t) => t.claimId), ['X1']);
  } finally {
    await u.close();
  }
});

test('normalizeForLocate changes no row count — 1,000 seeded strings (REG-01, R1-063, R2-A03)', T, async () => {
  const rnd = seededRandom('normalize');
  const parts = ['x', '한글', '𝄞', '\u2018a\u2019', '\u201cb\u201d', '\u2028', ' ', 'y'];
  const count0a = (s: string): number => (s.match(/\n/g) ?? []).length;
  for (let i = 0; i < 1_000; i++) {
    let s = '';
    const n = 1 + (rnd.bytes(1)[0]! % 24);
    for (let k = 0; k < n; k++) {
      s += parts[rnd.bytes(1)[0]! % parts.length]!;
      const br = rnd.bytes(1)[0]! % 3;
      if (br === 0) s += '\n';
      else if (br === 1) s += '\r\n';
    }
    if (rnd.bytes(1)[0]! % 4 === 0) s = `\ufeff${s}`;   // the BOM rides the decode's start only (L-UTF8-WRITE)
    const n1 = count0a(s);
    const out = normalizeForLocate(s);
    assert.equal(count0a(out), n1, `run ${i}: the 0x0A count is unchanged`);
    assert.ok(!out.startsWith('\ufeff'), `run ${i}: the BOM is stripped`);
    assert.ok(!out.includes('\r\n'), `run ${i}: CRLF became LF`);
    assert.ok(!out.includes('\u2018') && !out.includes('\u2019') && !out.includes('\u201c') && !out.includes('\u201d'), `run ${i}: curly quotes folded`);
  }
  assert.equal(normalizeForLocate('\ufeffa\r\nb'), 'a\nb');
  assert.equal(normalizeForLocate('‘x’ “y”'), "'x' \"y\"");
});

test('locate: replace_all lists every match, an ambiguous match every candidate, no match is locate_failed and never a whole-file claim (R2-A04, REG-28, 04 §6)', T, async () => {
  const u = await unitService();
  try {
    const bytes = Buffer.from(`${Array.from({ length: 9 }, (_, i) => (i % 2 === 0 ? 'alpha' : `v_${i}`)).join('\n')}\n`, 'utf8');
    const disk = u.snap('five.py', bytes);
    const lines = split(bytes);
    const ctx = predictCtx(u, { diskLines: lines, diskTable: noTable('budget'), tableCached: false, view: null });
    const all = await predict(qOf({ input: { old_string: 'alpha', new_string: 'X', replace_all: true }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.deepEqual(all.hunksInBase.map((h) => [h.aLo, h.aHi]), [[1, 1], [3, 3], [5, 5], [7, 7], [9, 9]], 'replace_all lists every match');
    const ambiguous = await predict(qOf({ input: { old_string: 'alpha', new_string: 'X' }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.equal(ambiguous.hunksInBase.length, 5, 'an ambiguous match reports every candidate');
    const miss = await predict(qOf({ input: { old_string: 'zzz', new_string: 'X' }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.deepEqual(miss, { status: 'locate_failed', diskLines: [[1, lines.length]], hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false }, 'no match is locate_failed and never a whole-file claim');
  } finally {
    await u.close();
  }
});

test('Write: the view becomes the normalized content; tool lines are the b-side lines and deletion points (R2-A04, R2-A05)', T, async () => {
  const u = await unitService();
  try {
    const big = fixture('big_wt.py');
    const rows = split(big);   // the base's own rows: the content is built so splitText reproduces every unchanged row byte-exactly
    const replaced = rows.map((r) => r.toString('latin1'));
    replaced.splice(5330, 10, ...Array.from({ length: 10 }, (_, i) => `    replaced_row_${i} = ${i}\n`));
    const content = replaced.join('');   // every row already carries its LF: the join reproduces the file byte-exactly outside the replaced block
    const disk = u.snap('big_wt.py', big);
    const ctx = predictCtx(u, { diskLines: split(big), diskTable: noTable('budget'), tableCached: false, view: null });
    const r = await predict(qOf({ tool: 'Write', input: { content }, disk, viewBlob: u.snap('view.py', big) }), ctx, gateOf(u));
    assert.equal(r.status, 'located');
    assert.equal(r.hunksInBase.length, 1, 'the Write replaces exactly rows 5331–5340');
    assert.deepEqual([r.hunksInBase[0]!.aLo, r.hunksInBase[0]!.aHi], [5331, 5340]);
  } finally {
    await u.close();
  }
});

test('the moved-code check: a different leaf-unit label or a TOMBSTONE image sets moved; no view blob → null (R2-A06, R1-020, glossary §25 F7)', T, async () => {
  const u = await unitService();
  try {
    const viewBytes = Buffer.from('def compute_total():\n    return 1\n    return 2\n\ndef other():\n    return 3\n', 'utf8');
    const diskBytes = Buffer.from('def compute_tax():\n    return 1\n    return 2\n\ndef other():\n    return 3\n', 'utf8');
    const viewBlob = u.snap('moved_view.py', viewBytes);
    const disk = u.snap('moved_disk.py', diskBytes);
    const ctx = predictCtx(u, {
      diskLines: split(diskBytes), diskTable: await u.table(PATH, diskBytes), tableCached: true, view: null,
      viewTable: await u.table(PATH, viewBytes), viewBlob,
    });
    const r = await predict(qOf({ input: { old_string: '    return 1', new_string: '    return 11' }, disk, viewBlob }), ctx, gateOf(u));
    const moved = r.moved as { fromLabel: Label; toLabel: Label | 'TOMBSTONE' } | null;
    assert.ok(moved !== null);
    assert.equal(moved.fromLabel.qualname, 'compute_total');
    assert.ok(moved.toLabel !== 'TOMBSTONE');
    assert.equal((moved.toLabel as Label).qualname, 'compute_tax', 'the lines now sit in compute_tax');
    // The matched rows deleted on disk → 'TOMBSTONE' (a pure deletion: the old_string ends with its rows' LF, so
    // no residue row stays; the hunk's b-side is empty — bLo > bHi in the mapper's convention).
    const goneBytes = Buffer.from('def compute_total():\n\ndef other():\n    return 3\n', 'utf8');
    const gone = await predict(qOf({ input: { old_string: '    return 1\n    return 2\n', new_string: '' }, disk, viewBlob }),
      predictCtx(u, { diskLines: split(goneBytes), diskTable: await u.table(PATH, goneBytes), tableCached: true, view: null, viewTable: await u.table(PATH, viewBytes), viewBlob }), gateOf(u));
    assert.ok(gone.moved !== null && (gone.moved as { toLabel: unknown }).toLabel === 'TOMBSTONE');
    // No view blob → moved: null.
    const bare = await predict(qOf({ input: { old_string: '    return 1', new_string: '    return 11' }, disk, viewBlob: null }),
      predictCtx(u, { diskLines: split(diskBytes), diskTable: await u.table(PATH, diskBytes), tableCached: true, view: null }), gateOf(u));
    assert.equal(bare.moved, null);
  } finally {
    await u.close();
  }
});

test('touches: foreign HELD claims and earlier sibling TENTATIVE claims; a grant never admits at predict (T-REG-19 predict half, R2-A07, REG-21)', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(30);
    const disk = u.snap('touches.py', bytes);
    const table = await u.table(PATH, bytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['F'] = rec('F');   // P2's HELD claim on rows 10–20
    state.claims['G'] = rec('G', { ranges: [[40, 45]], label: LABEL('other'), grant: { req_id: 'req-9', grantee: { peer: P1, epoch: E1, seat: 'S1' }, cs_id: 'cs-s1', since_height: 1 } });
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('touches'));
    const view = viewOf(state, store)!;
    const ctx = predictCtx(u, { diskLines: split(bytes), diskTable: table, tableCached: true, view });
    const body = await predict(qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.deepEqual(body.touches, [{ claimId: 'F', reason: 'base-overlap' }], 'a foreign HELD claim is a touch');
    const granted = await predict(qOf({ input: { old_string: '    return 20', new_string: '    return 200' }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.deepEqual(granted.touches, [{ claimId: 'G', reason: 'base-overlap' }], 'a P2 claim granted to S1\'s CS is still a touch (a grant never admits at predict)');
    // A sibling TENTATIVE claim of S2, earlier than any S1 claim on p → touched by S1.
    const state2 = initialFoldState(PROTOCOL);
    const store2 = new ClaimStore(u.snapshots, new TableCache(), seededRandom('touches2'));
    store2.putDraft(draft('SIB', S2, [[10, 20]]));
    const view2 = viewOf(state2, store2)!;
    const ctx2: PredictCtx = { ...predictCtx(u, { diskLines: split(bytes), diskTable: table, tableCached: true, view: view2 }), state: state2, store: store2 };
    const sib = await predict(qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null }), ctx2, gateOf(u));
    assert.deepEqual(sib.touches, [{ claimId: 'SIB', reason: 'base-overlap' }], 'S2\'s TENTATIVE claim (earlier than any S1 claim) is touched');
    // S2's TENTATIVE claim when S1 holds an earlier intersecting claim → not listed.
    const state3 = initialFoldState(PROTOCOL);
    state3.claims['EARLY'] = rec('EARLY', { holder: { peer: P1, epoch: E1, seat: 'S1', agent: 'main' }, ranges: [[12, 15]] });
    const store3 = new ClaimStore(u.snapshots, new TableCache(), seededRandom('touches3'));
    store3.putDraft(draft('SIB2', S2, [[10, 20]]));
    const view3 = viewOf(state3, store3)!;
    const ctx3: PredictCtx = { ...predictCtx(u, { diskLines: split(bytes), diskTable: table, tableCached: true, view: view3 }), state: state3, store: store3 };
    const notSib = await predict(qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null }), ctx3, gateOf(u));
    assert.deepEqual(notSib.touches, [], 'S1 holding an earlier intersecting claim → the sibling TENTATIVE claim is not a touch');
  } finally {
    await u.close();
  }
});

test('ownTouches lists this seat\'s own claims with suspect and granted (T-REG-19 ownTouches.granted, R2-A07, 2X-15)', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(30);
    const disk = u.snap('own.py', bytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['MINE'] = rec('MINE', { holder: { peer: P1, epoch: E1, seat: 'S1', agent: 'main' }, grant: { req_id: 'req-3', grantee: { peer: P2, epoch: E2, seat: 'T1' }, cs_id: 'cs-g', since_height: 2 } });
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('own'));
    const view = viewOf(state, store)!;
    const q = qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null });
    const granted = await predict(q, predictCtx(u, { diskLines: split(bytes), diskTable: noTable('budget'), tableCached: false, view, suspect: new Set(['MINE']) }), gateOf(u));
    assert.deepEqual(granted.ownTouches, [{ claimId: 'MINE', suspect: true, granted: true }]);
    const plain = await predict(q, predictCtx(u, { diskLines: split(bytes), diskTable: noTable('budget'), tableCached: false, view }), gateOf(u));
    assert.deepEqual(plain.ownTouches, [{ claimId: 'MINE', suspect: false, granted: true }]);
    assert.deepEqual(plain.touches, [], 'an own claim is not a foreign touch');
  } finally {
    await u.close();
  }
});

test('predict past its 15 ms gate budget is undecided and raises REGION_BUDGET {budget: gate} (R4-71, REG-31, 04 §3.11, §3.18 rows 1–2)', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(30);
    const disk = u.snap('gate.py', bytes);
    const table = await u.table(PATH, bytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['F'] = rec('F');
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('gate'));
    const view = viewOf(state, store)!;
    const q = qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null });
    const raises: Array<readonly [string, string]> = [];
    const inject = testBudgetInjector();
    inject.expire('gate', 1);
    const expired = await predict(q, predictCtx(u, {
      diskLines: split(bytes), diskTable: table, tableCached: true, view, inject,
      onBudget: (p, b) => raises.push([p, b] as const),
    }), gateOf(u, inject));
    assert.deepEqual(expired, { status: 'undecided', diskLines: [], hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false });
    assert.deepEqual(raises, [[PATH, 'gate']], 'onBudget(q.path, gate) called once (raiseRegionCode turns it into REGION_BUDGET)');
    const fine = await predict(q, predictCtx(u, { diskLines: split(bytes), diskTable: table, tableCached: true, view }), gateOf(u));
    assert.equal(fine.status, 'located');
    assert.deepEqual(fine.touches, [{ claimId: 'F', reason: 'base-overlap' }], 'without the injection the same query is located with its touch');
  } finally {
    await u.close();
  }
});

test('step 4 waits at most T_predict for the post-image table, else undecided for that hunk (R2-A07, R2-J01, REG-28, 04 §8 Q4)', T, async () => {
  const u = await unitService();
  try {
    const baseBytes = defs(30, (i) => (i === 5 ? 'compute_total' : i === 9 ? 'compute_tax' : `f_${i}`));
    // F4-34: at PreToolUse the disk still holds the PRE-edit bytes (the tool has not run); the post-image table of
    // step 7 is the re-parse of the predicted V1, never the disk's table. (The cell fed the post-edit bytes as the
    // disk, an input PreToolUse never sees — and the one that hid the missing re-parse.)
    const disk = u.snap('wait.py', baseBytes);
    const viewBlob = u.snap('wait_view.py', baseBytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['F'] = rec('F', { ranges: [[11, 12]], label: LABEL('f_5') });
    state.claims['F3'] = rec('F3', { ranges: [[59, 60]], label: LABEL('f_29') });
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('wait'));
    const view = viewOf(state, store)!;
    const diskTable = await u.table(PATH, baseBytes);
    // A boundary insertion inside f_29's unit (its own hunk decides by the re-parse; its post extent keeps the
    // extra row) and a body edit of the claimed f_5 unit (its base-overlap does not need the re-parse).
    const q = qOf({
      tool: 'MultiEdit',
      input: { edits: [{ old_string: '    return 29', new_string: '    return 29\n    extra' }, { old_string: '    return 5', new_string: '    return 55' }] },
      disk, viewBlob,
    });
    const inject = testBudgetInjector();
    inject.expire('predict_wait', 1);
    const raises: Array<readonly [string, string]> = [];
    const expired = await predict(q, predictCtx(u, {
      diskLines: split(baseBytes), diskTable, tableCached: true, view, inject, state, viewBlob,
      onBudget: (p, b) => raises.push([p, b] as const),
    }), gateOf(u));
    assert.equal(expired.status, 'undecided', 'an expired predict_wait leaves the boundary hunk undecided');
    assert.deepEqual(expired.touches, [{ claimId: 'F', reason: 'base-overlap' }], 'the body edit of the other claimed unit is still a base-overlap touch');
    assert.deepEqual(raises, [[PATH, 'predict_wait']]);
    const fine = await predict(q, predictCtx(u, { diskLines: split(baseBytes), diskTable, tableCached: true, view, state, viewBlob }), gateOf(u));
    assert.equal(fine.status, 'located');
    assert.ok(fine.touches.some((t) => t.reason === 'boundary-in-extent'), 'without the injection the boundary insertion is a boundary-in-extent touch');
  } finally {
    await u.close();
  }
});

test('path classes 1–3 and .ipynb predict the whole file: every foreign claim touches degraded-whole-file (R2-A02; the step-owned undecided rows in seatEffect.test.ts)', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(30);
    const disk = u.snap('degraded.py', bytes);
    for (const reason of ['binary', 'special'] as const) {
      const state = initialFoldState(PROTOCOL);
      state.claims['F'] = rec('F');
      const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('degraded'));
      const view = viewOf(state, store)!;
      const r = await predict(qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null }),
        predictCtx(u, { diskLines: split(bytes), diskTable: noTable(reason), tableCached: false, view }), gateOf(u));
      assert.deepEqual(r.touches, [{ claimId: 'F', reason: 'degraded-whole-file' }], `${reason}: the whole-file touch through touch step 1's WHOLE_FILE input`);
    }
  } finally {
    await u.close();
  }
});

test('the fallback region per language when the disk table is not cached; it never reaches computeClaims (R2-A08, REG-03)', T, async () => {
  const u = await unitService();
  try {
    const pyRows = ['', 'def f():', '    return 1', '', 'async def g():', '    pass', '', 'class C:', '    pass', '    return 2'];
    assert.deepEqual(fallbackRegion('python', pyRows, 3), { kind: 'fallback', range: [2, 4] }, 'the nearest preceding definition line to the line before the next (async def g cuts it)');
    assert.deepEqual(fallbackRegion('python', pyRows, 7), { kind: 'fallback', range: [5, 7] }, 'async def g() to the line before class C');
    assert.deepEqual(fallbackRegion('python', pyRows, 10), { kind: 'fallback', range: [8, 10] }, 'class C and its body to the end');
    const jsRows = ['', 'export default async function f() {', '}', '', 'const x = () => {', '};', 'let y = 1;'];
    assert.deepEqual(fallbackRegion('javascript', jsRows, 5), { kind: 'fallback', range: [5, 6] }, 'const x = to the line before the next definition (let y is one)');
    assert.deepEqual(fallbackRegion('typescript', jsRows, 3), { kind: 'fallback', range: [2, 4] }, 'the export default async function to the line before const x =');
    assert.deepEqual(fallbackRegion('c_sharp', ['', 'public class C {', '    int x;', '}', ''], 3), { kind: 'fallback', range: [2, 3] }, 'C#: member indentation at column 0');
    assert.equal(fallbackRegion('python', ['x = 1', 'y = 2'], 2), null, 'no definition line precedes → null');
    assert.equal(fallbackRegion(null, pyRows, 3), null);
    // predict sets fallbackUsed when the disk table is not cached.
    const bytes = defs(10);
    const disk = u.snap('fb.py', bytes);
    const r = await predict(qOf({ input: { old_string: '    return 3', new_string: '    return 33' }, disk, viewBlob: null }),
      predictCtx(u, { diskLines: split(bytes), diskTable: noTable('budget'), tableCached: false, view: null }), gateOf(u));
    assert.equal(r.fallbackUsed, true, 'the disk table is not cached → fallbackUsed');
    const cached = await predict(qOf({ input: { old_string: '    return 3', new_string: '    return 33' }, disk, viewBlob: null }),
      predictCtx(u, { diskLines: split(bytes), diskTable: await u.table(PATH, bytes), tableCached: true, view: null }), gateOf(u));
    assert.equal(cached.fallbackUsed, false, 'a cached disk table → no fallback');
    // Type-level pin: a FallbackRegion (kind 'fallback') never reaches a Draft's inputs (a Draft takes Ranges only)
    // or computeClaims' claim mapping (Task 14); the runtime flag is the boolean fallbackUsed.
    assert.equal(fallbackRegion('python', pyRows, 3)?.kind, 'fallback');
  } finally {
    await u.close();
  }
});

test('ownContained for a wake turn (T-REG-25, REG-33, R2-A09, R1-021, R1-110…R1-113, 2X-14)', T, async () => {
  const u = await unitService();
  try {
    const baseBytes = Buffer.from('def compute_total():\n    return 1\n    return 2\n\ndef neighbour():\n    return 3\n', 'utf8');
    const diskBytes = Buffer.from('def compute_total():\n    return 1\n    return 22\n\ndef neighbour():\n    return 3\n', 'utf8');
    const disk = u.snap('ownc.py', diskBytes);
    const baseBlob = u.snap('ownc_base.py', baseBytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['MINE'] = rec('MINE', { holder: { peer: P1, epoch: E1, seat: 'S1', agent: 'main' }, ranges: [[1, 3]], label: LABEL('compute_total') });
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('ownc'));
    const view = viewOf(state, store)!;
    const postTable = await u.table(PATH, diskBytes);
    const inside = await predict(qOf({
      input: { old_string: '    return 2', new_string: '    return 22' }, disk, viewBlob: null,
      turn: { origin: 'wake', firstConfirmedInTurn: new Set<string>() },
    }), predictCtx(u, { diskLines: split(diskBytes), diskTable: postTable, tableCached: true, view, state }), gateOf(u));
    assert.equal(inside.ownContained, true, 'a body edit inside the own claim is contained');
    const spanning = await predict(qOf({
      input: { old_string: '    return 2\n\ndef neighbour():\n    return 3', new_string: '    return 22' }, disk, viewBlob: null,
      turn: { origin: 'wake', firstConfirmedInTurn: new Set<string>() },
    }), predictCtx(u, { diskLines: split(diskBytes), diskTable: postTable, tableCached: true, view, state }), gateOf(u));
    assert.equal(spanning.ownContained, false, 'a hunk spanning the claim and its unclaimed neighbour is not contained');
    const firstConfirmed = await predict(qOf({
      input: { old_string: '    return 2', new_string: '    return 22' }, disk, viewBlob: null,
      turn: { origin: 'wake', firstConfirmedInTurn: new Set<string>(['MINE']) },
    }), predictCtx(u, { diskLines: split(diskBytes), diskTable: postTable, tableCached: true, view, state }), gateOf(u));
    assert.equal(firstConfirmed.ownContained, false, 'O minus the claim first confirmed in this wake turn → false');
    const prompt = await predict(qOf({
      input: { old_string: '    return 2', new_string: '    return 22' }, disk, viewBlob: null,
      turn: { origin: 'prompt', firstConfirmedInTurn: new Set<string>() },
    }), predictCtx(u, { diskLines: split(diskBytes), diskTable: postTable, tableCached: true, view, state }), gateOf(u));
    assert.equal(prompt.ownContained, false, 'origin prompt → false');
    const miss = await predict(qOf({
      input: { old_string: 'absent', new_string: 'x' }, disk, viewBlob: null,
      turn: { origin: 'wake', firstConfirmedInTurn: new Set<string>() },
    }), predictCtx(u, { diskLines: split(diskBytes), diskTable: postTable, tableCached: true, view, state }), gateOf(u));
    assert.equal(miss.ownContained, false, 'locate_failed → false');
    // An own file claim → true for a whole-file prediction (Write).
    const state2 = initialFoldState(PROTOCOL);
    state2.claims['MFILE'] = rec('MFILE', { holder: { peer: P1, epoch: E1, seat: 'S1', agent: 'main' }, granularity: 'file', ranges: [[1, 7]] });
    const store2 = new ClaimStore(u.snapshots, new TableCache(), seededRandom('ownc2'));
    const view2 = viewOf(state2, store2)!;
    const whole = await predict(qOf({
      tool: 'Write', input: { content: 'a\nb\nc\n' }, disk, viewBlob: null,
      turn: { origin: 'wake', firstConfirmedInTurn: new Set<string>() },
    }), predictCtx(u, { diskLines: split(diskBytes), diskTable: postTable, tableCached: true, view: view2, state: state2 }), gateOf(u));
    assert.equal(whole.ownContained, true, 'an own file claim contains a whole-file prediction');
  } finally {
    await u.close();
  }
});

test('PredictResult carries exactly 04 §3.1\'s fields (R1-046, R2-A10)', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(10);
    const disk = u.snap('fields.py', bytes);
    const ctx = predictCtx(u, { diskLines: split(bytes), diskTable: noTable('budget'), tableCached: false, view: null });
    const r = await predict(qOf({ input: { old_string: '    return 3', new_string: '    return 33' }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.deepEqual(Object.keys(r).sort(), ['diskLines', 'fallbackUsed', 'hunksInBase', 'moved', 'ownContained', 'ownTouches', 'status', 'touches']);
    const u2 = await unitService();
    try {
      const inject = testBudgetInjector();
      inject.expire('gate', 1);
      const undecided = await predict(qOf({ input: { old_string: '    return 3', new_string: '    return 33' }, disk, viewBlob: null }),
        predictCtx(u2, { diskLines: split(bytes), diskTable: noTable('budget'), tableCached: false, view: null, inject }), gateOf(u2, inject));
      assert.deepEqual(Object.keys(undecided).sort(), ['diskLines', 'fallbackUsed', 'hunksInBase', 'moved', 'ownContained', 'ownTouches', 'status', 'touches']);
    } finally {
      await u2.close();
    }
  } finally {
    await u.close();
  }
});

/** Ten comment rows: prepended, they shift every def of defs(30) down by ten rows. */
const HEADER = Array.from({ length: 10 }, (_, i) => `# header ${i}\n`).join('');
const SHIFTED_ANCHOR = parseOid('c'.repeat(40));

test('F4-33: PREDICT maps a claim from its anchor into the base — with 10 rows added above since the anchor, an edit of the claimed f_10 touches and an edit of f_5 (now at the anchor row numbers) does not (04 §3.11 step 7)', T, async () => {
  const u = await unitService();
  try {
    const anchorBytes = defs(30);
    const diskBytes = Buffer.from(HEADER + anchorBytes.toString('utf8'), 'utf8');
    const disk = u.snap('shift.py', diskBytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec('X', { base_blob: SHIFTED_ANCHOR as unknown as string, ranges: [[21, 22]], label: LABEL('f_10') });   // f_10 at the anchor
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('shift'));
    const view = viewOf(state, store)!;
    const ctx = predictCtx(u, { diskLines: split(diskBytes), diskTable: await u.table(PATH, diskBytes), tableCached: true, view, state, blobs: new Map([[SHIFTED_ANCHOR, split(anchorBytes)]]) });
    const f10 = await predict(qOf({ input: { old_string: '    return 10', new_string: '    return 1000' }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.equal(f10.status, 'located');
    assert.deepEqual(f10.touches, [{ claimId: 'X', reason: 'base-overlap' }], 'the claimed f_10, ten rows down, is touched');
    const f5 = await predict(qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.equal(f5.status, 'located');
    assert.deepEqual(f5.touches, [], 'f_5 now sits at the anchor rows 21–22: no false touch');
  } finally {
    await u.close();
  }
});

test('F4-33: PREDICT maps a sibling draft from its srcBlob and the seat\'s own claims for ownContained (REG-21, T-REG-25)', T, async () => {
  const u = await unitService();
  try {
    const anchorBytes = defs(30);
    const diskBytes = Buffer.from(HEADER + anchorBytes.toString('utf8'), 'utf8');
    const disk = u.snap('shift_sib.py', diskBytes);
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('shift-sib'));
    store.putDraft({ ...draft('SIB', S2, [[21, 22]]), srcBlob: SHIFTED_ANCHOR });   // S2's earlier TENTATIVE claim on f_10 at its snapshot
    const state = initialFoldState(PROTOCOL);
    state.claims['MINE'] = rec('MINE', { base_blob: SHIFTED_ANCHOR as unknown as string, ranges: [[11, 12]], label: LABEL('f_5'), holder: { peer: P1, epoch: E1, seat: 'S1', agent: 'main' } });
    const view = viewOf(state, store)!;
    const ctx: PredictCtx = { ...predictCtx(u, { diskLines: split(diskBytes), diskTable: await u.table(PATH, diskBytes), tableCached: true, view, state, blobs: new Map([[SHIFTED_ANCHOR, split(anchorBytes)]]) }), store };
    const sib = await predict(qOf({ input: { old_string: '    return 10', new_string: '    return 1000' }, disk, viewBlob: null }), ctx, gateOf(u));
    assert.deepEqual(sib.touches, [{ claimId: 'SIB', reason: 'base-overlap' }], 'the sibling draft maps from its srcBlob into the base');
    const wake = { origin: 'wake' as const, firstConfirmedInTurn: new Set<string>() };
    const own = await predict(qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null, turn: wake }), ctx, gateOf(u));
    assert.equal(own.ownContained, true, 'the own claim on f_5 maps ten rows down and contains the edit');
    assert.deepEqual(own.ownTouches.map((t) => t.claimId), ['MINE']);
  } finally {
    await u.close();
  }
});

test('F4-34: PREDICT step 7 re-parses V1 — a statement appended after the last line of a held function touches via step 4 with the pre-edit disk, and an expired predict_wait is undecided (04 §3.6 VERIFIED rc_touch, §3.11 step 7)', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(30);   // the pre-edit disk: the tool has not run at PreToolUse
    const disk = u.snap('append.py', bytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec('X', { ranges: [[11, 12]], label: LABEL('f_5') });
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('append'));
    const view = viewOf(state, store)!;
    const q = qOf({ input: { old_string: '    return 5\n', new_string: '    return 5\n    extra = 1\n' }, disk, viewBlob: null });
    const opts = { diskLines: split(bytes), diskTable: await u.table(PATH, bytes), tableCached: true, view, state };
    const r = await predict(q, predictCtx(u, opts), gateOf(u));
    assert.equal(r.status, 'located');
    assert.deepEqual(r.touches, [{ claimId: 'X', reason: 'boundary-in-extent' }], "V1's f_5 extent holds the appended row");
    const inject = testBudgetInjector();
    inject.expire('predict_wait', 1);
    const raises: Array<readonly [string, string]> = [];
    const late = await predict(q, predictCtx(u, { ...opts, inject, onBudget: (p, b) => raises.push([p, b] as const) }), gateOf(u));
    assert.equal(late.status, 'undecided', 'no V1 table within predict_wait: the boundary hunk is undecided, never a silent pass');
    assert.deepEqual(raises, [[PATH, 'predict_wait']]);
    // A ctx with no re-parser cannot judge the boundary: undecided too (G2 never says "no conflict").
    const { reparse: _drop, ...noReparse } = predictCtx(u, opts);
    void _drop;
    const blind = await predict(q, noReparse, gateOf(u));
    assert.equal(blind.status, 'undecided');
  } finally {
    await u.close();
  }
});

test('F4-34 round 1: only an insertion at a mapped claim boundary waits for the re-parse — inside, file-claim, far and claim-free insertions keep their verdict with no re-parser and raise nothing (04:420, 04 §3.6 steps 1–4)', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(30);   // f_i at rows 2i+1..2i+2; f_5 at rows 11–12
    const disk = u.snap('insert.py', bytes);
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('insert'));
    const opts = { diskLines: split(bytes), diskTable: await u.table(PATH, bytes), tableCached: true };
    // The production ctx shape today: predictStep binds no re-parser.
    const run = async (claims: Record<string, ClaimRec>, input: PredictQuery['input']) => {
      const state = initialFoldState(PROTOCOL);
      Object.assign(state.claims, claims);
      const raises: Array<readonly [string, string]> = [];
      const { reparse: _drop, ...ctx } = predictCtx(u, { ...opts, view: viewOf(state, store)!, state, onBudget: (p, b) => raises.push([p, b] as const) });
      void _drop;
      const r = await predict(qOf({ input, disk, viewBlob: null }), ctx, gateOf(u));
      return { r, raises };
    };
    const insideF5 = { old_string: 'def f_5():\n', new_string: 'def f_5():\n    extra = 1\n' };   // after row 11, strictly inside 11–12
    const afterF20 = { old_string: '    return 20\n', new_string: '    return 20\n    extra = 1\n' };   // after row 42
    // (a) strictly inside a foreign claim: touch step 3 decides, no table needed.
    const a = await run({ X: rec('X', { ranges: [[11, 12]], label: LABEL('f_5') }) }, insideF5);
    assert.equal(a.r.status, 'located', '(a) an insertion strictly inside a claim is located');
    assert.deepEqual(a.r.touches, [{ claimId: 'X', reason: 'insert-inside' }]);
    assert.deepEqual(a.raises, [], '(a) no REGION_BUDGET');
    // (b) a file-granularity claim: touch step 1 decides (degraded-whole-file).
    const b = await run({ F: rec('F', { granularity: 'file', ranges: [[1, 60]] }) }, afterF20);
    assert.equal(b.r.status, 'located', '(b) an insertion in a file claim is located');
    assert.deepEqual(b.r.touches, [{ claimId: 'F', reason: 'degraded-whole-file' }]);
    assert.deepEqual(b.raises, [], '(b) no REGION_BUDGET');
    // (c) far from every claim: no touch.
    const c = await run({ X: rec('X', { ranges: [[11, 12]], label: LABEL('f_5') }) }, afterF20);
    assert.equal(c.r.status, 'located', '(c) an insertion far from every claim is located');
    assert.deepEqual(c.r.touches, []);
    assert.deepEqual(c.r.hunksInBase, [{ aLo: 43, aHi: 42, bLo: 43, bHi: 43 }]);
    assert.deepEqual(c.raises, [], '(c) no REGION_BUDGET');
    // A claim-free path: located with the hunk, as at the base.
    const free = await run({}, afterF20);
    assert.equal(free.r.status, 'located', 'a claim-free path is located');
    assert.deepEqual(free.r.hunksInBase, [{ aLo: 43, aHi: 42, bLo: 43, bHi: 43 }]);
    assert.deepEqual(free.raises, [], 'no REGION_BUDGET {predict_wait} on a claim-free path');
  } finally {
    await u.close();
  }
});

test('F4-34 round 1 (ROBUST M-2): a re-parse that throws takes the no-table branch — undecided with predict_wait — and never rejects predict', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(30);
    const disk = u.snap('throw.py', bytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['X'] = rec('X', { ranges: [[11, 12]], label: LABEL('f_5') });
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('throw'));
    const raises: Array<readonly [string, string]> = [];
    const ctx: PredictCtx = {
      ...predictCtx(u, { diskLines: split(bytes), diskTable: await u.table(PATH, bytes), tableCached: true, view: viewOf(state, store)!, state, onBudget: (p, b) => raises.push([p, b] as const) }),
      reparse: async () => { throw new Error('worker crashed'); },
    };
    const q = qOf({ input: { old_string: '    return 5\n', new_string: '    return 5\n    extra = 1\n' }, disk, viewBlob: null });
    const r = await predict(q, ctx, gateOf(u));
    assert.equal(r.status, 'undecided');
    assert.deepEqual(raises, [[PATH, 'predict_wait']]);
  } finally {
    await u.close();
  }
});

/** A gate deadline whose expired() answers false for the first `n` calls, then true (an expiry mid-call). */
const expiresAfter = (n: number): Deadline => {
  let calls = 0;
  return { kind: 'gate', budgetMs: 15, expired: (): boolean => ++calls > n, remainingMs: (): number => (calls > n ? 0 : 15) };
};

test('F4-36: a gate budget that expires after the entry check is undecided (R4-71), never locate_failed, and raises REGION_BUDGET {budget: gate} once', T, async () => {
  const u = await unitService();
  try {
    const bytes = defs(30);
    const disk = u.snap('late.py', bytes);
    const state = initialFoldState(PROTOCOL);
    state.claims['F'] = rec('F');
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('late'));
    const view = viewOf(state, store)!;
    const q = qOf({ input: { old_string: '    return 5', new_string: '    return 55' }, disk, viewBlob: null });
    for (const n of [1, 2, 3]) {
      const raises: Array<readonly [string, string]> = [];
      const r = await predict(q, predictCtx(u, {
        diskLines: split(bytes), diskTable: await u.table(PATH, bytes), tableCached: true, view, state,
        onBudget: (p, b) => raises.push([p, b] as const),
      }), expiresAfter(n));
      assert.deepEqual(r, { status: 'undecided', diskLines: [], hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false }, `expiry after ${n} check(s)`);
      assert.deepEqual(raises, [[PATH, 'gate']], `expiry after ${n} check(s): one REGION_BUDGET`);
    }
  } finally {
    await u.close();
  }
});
