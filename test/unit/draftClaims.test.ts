// The Algorithm CLAIM tests (Plan 4 Task 11; plan lines 2480–2490): the leaf-unit draft of a body edit,
// REG-15's unit choice (nested → named ancestor, residue, a two-method span, gap blocks, the <imports> and
// blank-only drops, a Write without a threshold), the cp949 raw-split blocks, R1-090's two deletion forms,
// T-REG-07's CLAIM half over the S7 error trees, the grant drop (T-REG-19), draft reuse (R1-092/R4-24), the
// local overlap check (T-REG-18's local half), the tier-1 view listing of a TIP-absent unit (REG-09) and
// REG-35's pins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftClaims, type DraftCtx } from '../../src/claims/draft.js';
import { hunks } from '../../src/regions/mapper.js';
import { claimView, claimViewOf, seatIsLater, type ClaimCtx } from '../../src/claims/view.js';
import { clockBudgets } from '../../src/regions/budgets.js';
import { ClaimStore } from '../../src/claims/store.js';
import { initialFoldState } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import { TableCache } from '../../src/regions/cache.js';
import type { BlobRef, Label, RegionTable, Ranges, TableOrNone } from '../../src/regions/types.js';
import { seededRandom } from '../../src/ports/random.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid } from '../../src/git/oid.js';
import type { ClaimView, Draft, ViewClaim } from '../../src/claims/types.js';
import { fixture } from '../helpers/regionFixtures.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const ANCHOR = parseOid('a'.repeat(40));
const PATH = 'src/orders.py';
const CS1 = 'cs-s1';
const CS_RE = /^[a-z2-7]{16}$/;
const PROTOCOL = genesisProtocol(12, 'rs-1');
const LABEL = (qualname: string): Label => ({ kind: 'function', qualname, simple: qualname, type: 'fn', disc: '' });

/** Rows of `n` defs, two rows each (def + return), LF-terminated: f_i occupies rows [2i+1, 2i+2]. */
const defs = (n: number): Buffer =>
  Buffer.from(`${Array.from({ length: n }, (_, i) => `def f_${i}():\n    return ${i}`).join('\n')}\n`, 'utf8');
const classTwo = (): Buffer => Buffer.from("class C:\n    def m1(self):\n        return 1\n\n    def m2(self):\n        return 2\n\nprint('x')\n", 'utf8');
const nested = (): Buffer => Buffer.from('def outer():\n    def inner():\n        return 3\n    return inner()\n\nX = 9\n', 'utf8');
const withImports = (): Buffer => Buffer.from("import os\n\nclass C:\n    def m(self):\n        return 1\n\nprint('hi')\n", 'utf8');
/** The rows of a buffer as byte slices (each keeps its LF): encoding-agnostic (cp949's 0x8E rows). */
const splitRows = (b: Buffer): readonly Buffer[] => {
  const out: Buffer[] = [];
  let start = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 0x0a) { out.push(b.subarray(start, i + 1)); start = i + 1; }
  }
  if (start < b.length) out.push(b.subarray(start));
  return out;
};
const editRow = (b: Buffer, row: number, text: string): Buffer => {
  const parts = b.toString('utf8').split('\n');
  parts[row - 1] = text;
  return Buffer.from(parts.join('\n'), 'utf8');
};
/** big_wt.py is BOM + CRLF: the rows split on \r\n. */
const editCrlf = (b: Buffer, row: number, text: string): Buffer => {
  const parts = b.toString('utf8').split('\r\n');
  parts[row - 1] = text;
  return Buffer.from(parts.join('\r\n'), 'utf8');
};
const delCrlf = (b: Buffer, rows: readonly number[]): Buffer =>
  Buffer.from(b.toString('utf8').split('\r\n').filter((_, i) => !rows.includes(i + 1)).join('\r\n'), 'utf8');
/** cp949's bytes are not valid UTF-8: the rows split on 0x0A and re-encode through latin1. */
const editLatin1 = (b: Buffer, row: number, text: string): Buffer => {
  const parts = b.toString('latin1').split('\n');
  parts[row - 1] = text;
  return Buffer.from(parts.join('\n'), 'latin1');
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
/** An active grant on `c` naming `csId` (T-REG-19's granted foreign claim). */
const grantedTo = (c: ViewClaim, csId: string): ViewClaim => ({
  ...c, grant: { req_id: 'req-1', grantee: { peer: P1, epoch: 'ep-1', seat: 'S1' }, cs_id: csId, since_height: 1 },
});

interface LastGood {
  readonly table: RegionTable;
  readonly lines: readonly Buffer[];
}
interface CtxOpts {
  readonly post: Buffer;
  readonly path?: string;
  readonly postTable?: TableOrNone;
  readonly lastGood?: LastGood | null;
  readonly view?: ClaimView | null;
  /** The bytes behind ANCHOR (the anchor / srcBlob of the cells' claims and drafts); unset: ANCHOR is unreadable. */
  readonly anchor?: Buffer;
}
/** A DraftCtx over `u`: the snapshot-backed post, the tables, last-good and view the caller pins, a fresh store; the
 *  line reader serves ANCHOR's bytes when the cell pins them (Algorithm CLAIM maps every claim and draft from its
 *  source into the post image before it compares rows — F4-33). */
async function ctxOf(u: UnitService, o: CtxOpts): Promise<{ ctx: DraftCtx; store: ClaimStore }> {
  const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('draft-test'));
  const path = o.path ?? PATH;
  const postTable = o.postTable ?? (await u.table(path, o.post)) ?? noTable();
  const anchorRows = o.anchor === undefined ? null : splitRows(o.anchor);
  const ctx: DraftCtx = {
    path, seatPeer: P1, seat: 'S1', agent: 'main', csId: CS1,
    srcBlob: u.snap(path, o.post), postTable, lastGood: o.lastGood ?? null, view: o.view ?? null,
    drafts: () => store.drafts(), newClaimId: () => store.newClaimId(),
    lines: (r: BlobRef) => (r === ANCHOR ? anchorRows : null),
  };
  return { ctx, store };
}
const run = (ctx: DraftCtx, post: Buffer, pre: Buffer): ReturnType<typeof draftClaims> =>
  draftClaims({ agent: 'main', csId: CS1 }, ctx, splitRows(post), hunks(splitRows(pre), splitRows(post)));
/** A TENTATIVE draft in the store (reuse and the local overlap check's input). */
const putDraft = (store: ClaimStore, claimId: string, peer: PeerId, seat: string, ranges: Ranges): Draft =>
  store.putDraft({
    claimId, seat: { peer, seat }, agent: 'main', csId: `${seat}/cs`, path: PATH,
    srcBlob: ANCHOR as BlobRef, srcRanges: ranges, granularity: 'symbol', label: LABEL('sibling'),
  });

test('a body edit drafts the leaf unit containing it', T, async () => {
  const u = await unitService();
  try {
    const big = fixture('big_wt.py');
    const post = editCrlf(big, 5337, '            price -= item.discount * 2');
    const { ctx } = await ctxOf(u, { post });
    const r = run(ctx, post, big);
    assert.equal(r.drafts.length, 1);
    const d = r.drafts[0]!;
    assert.equal(d.granularity, 'symbol');
    assert.deepEqual(d.srcRanges, [[5331, 5339]]);   // compute_total's VERIFIED extent (04 §3.6)
    assert.equal(d.label.qualname, 'compute_total');
    assert.deepEqual(d.srcBlob, ctx.srcBlob);   // the post-image handle
    assert.deepEqual(d.seat, { peer: P1, seat: 'S1' });
    assert.equal(d.csId, CS1);
    assert.match(d.claimId, CS_RE);
    assert.equal(d.confirmSeq, 0);   // computed, not stored (A-10: seatEffectStep writes)
    assert.deepEqual(r.localTouches, []);
  } finally { await u.close(); }
});

test('unit choice per REG-15', T, async () => {
  const u = await unitService();
  try {
    // (i) a nested function's edit → its named ancestor (inner is no unit of its own).
    const nPost = editRow(nested(), 3, '        return 33');
    const nCtx = (await ctxOf(u, { post: nPost })).ctx;
    const nR = run(nCtx, nPost, nested());
    assert.equal(nR.drafts.length, 1);
    assert.deepEqual(nR.drafts[0]!.srcRanges, [[1, 4]]);
    assert.equal(nR.drafts[0]!.label.qualname, 'outer');
    // (ii) a class-residue edit → the residue ranges only, never the class extent. (A comment row would be
    // absorbed into the next def's span — a code statement keeps the blank line a residue.)
    const b = classTwo();
    const bPost = editRow(b, 4, '    pass');
    const bCtx = (await ctxOf(u, { post: bPost })).ctx;
    const bR = run(bCtx, bPost, b);
    assert.equal(bR.drafts.length, 1);
    assert.deepEqual(bR.drafts[0]!.srcRanges, [[1, 1], [4, 4]]);
    assert.equal(bR.drafts[0]!.label.qualname, 'C');
    // (iii) an edit touching two methods (rows 3 and 6) → two drafts, never the class.
    const spanPost = editRow(editRow(b, 3, '        return 11'), 6, '        return 22');
    const spanCtx = (await ctxOf(u, { post: spanPost })).ctx;
    const spanR = run(spanCtx, spanPost, b);
    assert.equal(spanR.drafts.length, 2);
    assert.deepEqual(spanR.drafts.map((d) => d.srcRanges), [[[2, 3]], [[5, 6]]]);
    assert.deepEqual(spanR.drafts.map((d) => d.label.qualname), ['C.m1', 'C.m2']);
    // (iv) a top-level statement outside units → its gap block.
    const gapPost = editRow(b, 8, "print('y')");
    const gapCtx = (await ctxOf(u, { post: gapPost })).ctx;
    const gapR = run(gapCtx, gapPost, b);
    assert.equal(gapR.drafts.length, 1);
    assert.equal(gapR.drafts[0]!.granularity, 'block');
    assert.deepEqual(gapR.drafts[0]!.srcRanges, [[8, 8]]);
    assert.equal(gapR.drafts[0]!.label.kind, 'block');
    // (v) an <imports> edit → no draft (the table's imports range, R2-B02).
    const a = withImports();
    const impPost = editRow(a, 1, 'import os, sys');
    const impCtx = (await ctxOf(u, { post: impPost })).ctx;
    assert.deepEqual(run(impCtx, impPost, a).drafts, []);
    // (vi) a blank-row-only hunk → no draft (top level and inside a class residue alike, R4-18).
    const blankTop = Buffer.from(b.toString('utf8').replace("print('x')", '   '), 'utf8');
    const blankTopCtx = (await ctxOf(u, { post: blankTop })).ctx;
    assert.deepEqual(run(blankTopCtx, blankTop, b).drafts, []);
    const blankRes = Buffer.from(b.toString('utf8').replace('\n\n    def m2', '\n  \n    def m2'), 'utf8');
    const blankResCtx = (await ctxOf(u, { post: blankRes })).ctx;
    assert.deepEqual(run(blankResCtx, blankRes, b).drafts, []);
    // (vii) a Write rewriting the file with two changed functions → exactly those two (no threshold).
    const d6 = defs(6);
    const wPost = editRow(editRow(d6, 4, '    return 11'), 10, '    return 44');
    const wCtx = (await ctxOf(u, { post: wPost })).ctx;
    const wR = run(wCtx, wPost, d6);
    assert.deepEqual(wR.drafts.map((d) => d.srcRanges), [[[3, 4]], [[9, 10]]]);
    assert.ok(wR.drafts.every((d) => d.granularity === 'symbol'));
  } finally { await u.close(); }
});

test('an edit of the cp949 C# file over 300 rows drafts its raw-split block', T, async () => {
  const u = await unitService();
  try {
    const cs9 = fixture('special/legacy_cp949.cs');
    assert.ok(cs9.toString('latin1').split('\n').length - 1 > 300);   // 320 rows, path class 6
    // One row changed inside the third blank-line-separated block → exactly one block draft.
    const one = editLatin1(cs9, 23, '            return x * 30;');
    const oneCtx = (await ctxOf(u, { post: one, path: 'special/legacy_cp949.cs' })).ctx;
    const oneR = run(oneCtx, one, cs9);
    assert.equal(oneR.drafts.length, 1);
    assert.equal(oneR.drafts[0]!.granularity, 'block');
    assert.deepEqual(oneR.drafts[0]!.srcRanges, [[20, 24]]);   // the block's raw 0x0A-split rows
    assert.equal(oneR.drafts[0]!.label.kind, 'block');
    assert.equal(oneR.drafts[0]!.label.qualname, '');
    assert.ok(oneR.drafts.every((d) => d.granularity !== 'symbol' && d.granularity !== 'file'));
    // A hunk in a second block → a second block draft (the blank rows between them stay blank: R4-18).
    const two = editLatin1(one, 30, '            return x * 40;');
    const twoCtx = (await ctxOf(u, { post: two, path: 'special/legacy_cp949.cs' })).ctx;
    const twoR = run(twoCtx, two, cs9);
    assert.deepEqual(twoR.drafts.map((d) => d.srcRanges), [[[20, 24]], [[27, 31]]]);
    assert.ok(twoR.drafts.every((d) => d.granularity === 'block'));
  } finally { await u.close(); }
});

test('a pure deletion drafts the post-image unit at the deletion point, else the base unit (R1-090)', T, async () => {
  const u = await unitService();
  try {
    // (i) two rows deleted inside compute_total → its post-image extent (the surviving lines).
    const big = fixture('big_wt.py');
    const bigDel = delCrlf(big, [5336, 5337]);
    const bigCtx = (await ctxOf(u, { post: bigDel })).ctx;
    const bigR = run(bigCtx, bigDel, big);
    assert.equal(bigR.drafts.length, 1);
    assert.equal(bigR.drafts[0]!.label.qualname, 'compute_total');
    assert.equal(bigR.drafts[0]!.granularity, 'symbol');
    assert.deepEqual(bigR.drafts[0]!.srcRanges, [[5331, 5337]]);
    // (ii) a whole unit deleted between two others → the base unit's label with ranges at the deletion point.
    const d6 = defs(6);
    const no2 = Buffer.from(d6.toString('utf8').split('\n').filter((_, i) => !([5, 6] as number[]).includes(i + 1)).join('\n'), 'utf8');
    const d6t = await u.table(PATH, d6);
    if (d6t === null || 'kind' in d6t) throw new Error('defs(6) has no table');
    const lgCtx = (await ctxOf(u, { post: no2, lastGood: { table: d6t, lines: splitRows(d6) } })).ctx;
    const no2R = run(lgCtx, no2, d6);
    assert.equal(no2R.drafts.length, 1);
    assert.equal(no2R.drafts[0]!.label.qualname, 'f_2');
    assert.equal(no2R.drafts[0]!.granularity, 'symbol');
    assert.deepEqual(no2R.drafts[0]!.srcRanges, [[4, 4]]);   // the deletion point (after the surviving f_1)
  } finally { await u.close(); }
});

test('an edit inside an error span drafts from the last-good table, never the erroring tree (T-REG-07)', T, async () => {
  const u = await unitService();
  try {
    const variants: Array<[string, string, string, string]> = [
      ['py_triple_quote', 'py', 'order_total', '[[14,19]]'],
      ['py_paren', 'py', 'report', '[[22,28]]'],
      ['js_brace', 'js', 'render', '[[8,15]]'],
      ['cs_brace', 'cs', 'N.Pricing.Calc', '[[5,9]]'],
    ];
    for (const [v, ext, qualname, ranges] of variants) {
      const clean = fixture(`errors/S7/${v}/clean.${ext}`);
      const broken = fixture(`errors/S7/${v}/broken.${ext}`);
      const ct = await u.table(`src/clean.${ext}`, clean);
      if (ct === null || 'kind' in ct) throw new Error(`${v}: no clean table`);
      // (a) the broken post over the clean last-good table → the clean unit, mapped (the same extent).
      const ctx = (await ctxOf(u, { post: broken, path: `src/broken.${ext}`, lastGood: { table: ct, lines: splitRows(clean) } })).ctx;
      const r = run(ctx, broken, clean);
      assert.equal(r.drafts.length, 1, v);
      assert.equal(r.drafts[0]!.label.qualname, qualname, v);   // never a label read from the erroring tree
      assert.equal(r.drafts[0]!.granularity, 'symbol', v);
      assert.equal(JSON.stringify(r.drafts[0]!.srcRanges), ranges, v);
      // (b) no last-good table → the file form (T-REG-07's CLAIM half).
      const ctxF = (await ctxOf(u, { post: broken, path: `src/broken.${ext}`, lastGood: null })).ctx;
      const rF = run(ctxF, broken, clean);
      assert.equal(rF.drafts.length, 1, v);
      assert.equal(rF.drafts[0]!.granularity, 'file', v);
    }
    // (c) the clean post still drafts its real units (the routing never hides a good table): an edit inside
    // compute of the CLEAN file → its clean-table unit.
    const clean = fixture('errors/S7/py_triple_quote/clean.py');
    const edited = Buffer.from(clean.toString('utf8').split('\n').map((s, i) => (i === 9 ? '    x = 2' : s)).join('\n'), 'utf8');
    const cCtx = (await ctxOf(u, { post: edited, path: 'src/clean.py' })).ctx;
    const cR = run(cCtx, edited, clean);
    assert.equal(cR.drafts.length, 1);
    assert.equal(cR.drafts[0]!.label.qualname, 'compute');
    assert.deepEqual(cR.drafts[0]!.srcRanges, [[9, 11]]);
  } finally { await u.close(); }
});

test('a unit inside an active granted foreign claim is not drafted (T-REG-19)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(d6, 4, '    return 11');
    // The foreign claim's grant names this seat's CS → the whole unit is dropped.
    const granted = grantedTo(p2Claim('g1', 'f_1', [[3, 4]]), CS1);
    const gCtx = (await ctxOf(u, { post, view: viewOf(granted), anchor: d6 })).ctx;
    assert.deepEqual(run(gCtx, post, d6).drafts, []);
    // The same claim granted to another seat's CS → this seat still drafts.
    const other = grantedTo(p2Claim('g2', 'f_1', [[3, 4]]), 'cs-other');
    const oCtx = (await ctxOf(u, { post, view: viewOf(other), anchor: d6 })).ctx;
    const oR = run(oCtx, post, d6);
    assert.equal(oR.drafts.length, 1);
    assert.deepEqual(oR.drafts[0]!.srcRanges, [[3, 4]]);
  } finally { await u.close(); }
});

test('a draft reuses the own intersecting claim id, else takes a new one (R1-092, R4-24)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(d6, 4, '    return 11');   // f_1's rows [[3, 4]]
    // (a) an own TENTATIVE draft intersecting the rows → its claim id.
    const { ctx, store } = await ctxOf(u, { post, anchor: d6 });
    putDraft(store, 'own-1', P1, 'S1', [[3, 4]]);
    const r = run(ctx, post, d6);
    assert.equal(r.drafts.length, 1);
    assert.equal(r.drafts[0]!.claimId, 'own-1');
    // (b) an own folded HELD claim intersecting the rows → its claim id.
    const vCtx = (await ctxOf(u, { post, view: viewOf(s1Claim('fold-1', 'f_1', [[3, 4]])), anchor: d6 })).ctx;
    const vR = run(vCtx, post, d6);
    assert.equal(vR.drafts.length, 1);
    assert.equal(vR.drafts[0]!.claimId, 'fold-1');
    // (c) nothing intersecting → a new id (R4-24).
    const nCtx = (await ctxOf(u, { post, anchor: d6 })).ctx;
    const nR = run(nCtx, post, d6);
    assert.match(nR.drafts[0]!.claimId, CS_RE);
    assert.notEqual(nR.drafts[0]!.claimId, 'own-1');
  } finally { await u.close(); }
});

test('a draft overlapping an earlier sibling TENTATIVE claim is not recorded and reported as a touch (T-REG-18)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(d6, 4, '    return 11');
    const { ctx, store } = await ctxOf(u, { post, anchor: d6 });
    putDraft(store, 'p2s', P2, 'T1', [[3, 4]]);   // another seat's draft on the same unit
    const r = run(ctx, post, d6);
    assert.deepEqual(r.drafts, []);   // not recorded
    assert.equal(r.localTouches.length, 1);
    assert.deepEqual(r.localTouches[0], { claimId: 'p2s', holder: { peer: P2, seat: 'T1' }, reason: 'base-overlap' });
    // This seat's own draft on the same rows is reuse, never a touch.
    const { ctx: ownCtx, store: ownStore } = await ctxOf(u, { post, anchor: d6 });
    putDraft(ownStore, 'own-1', P1, 'S1', [[3, 4]]);
    const ownR = run(ownCtx, post, d6);
    assert.equal(ownR.drafts.length, 1);
    assert.deepEqual(ownR.localTouches, []);
  } finally { await u.close(); }
});

test('a TENTATIVE draft is listed in the claim view at tier 1 even when the TIP has no such unit (REG-09)', T, async () => {
  const u = await unitService();
  try {
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('draft-test'));
    putDraft(store, 't1', P1, 'S2', [[3, 4]]);
    putDraft(store, 'p2s', P2, 'T1', [[9, 10]]);
    const ctx: ClaimCtx = { tip: UNIT_EPOCH_BASE, state: initialFoldState(PROTOCOL), order: new Map(), store, self: P1, regionSpec: 'rs-1', lines: () => null };
    const v = claimView(ctx);
    assert.ok(v !== null);
    assert.deepEqual(v.claims.map((c) => c.claimId), ['t1', 'p2s']);   // local order (confirmSeq)
    const t1 = v.claims[0]!;
    assert.equal(t1.source.kind, 'tentative');
    assert.equal(t1.order.tier, 1);
    assert.equal(t1.holder.peer, P1);   // the TIP's absence of the unit is irrelevant to the listing
    assert.deepEqual((t1.source as { srcRanges: Ranges }).srcRanges, [[3, 4]]);
    // The reader form drops the reader's own draft (t1 is S2's — the reader is S2) and keeps the foreign one (F05).
    const ro = claimViewOf(ctx, { peer: P1, seat: 'S2' });
    assert.deepEqual(ro.map((c) => c.claimId), ['p2s']);
  } finally { await u.close(); }
});

test('a held draft pins its srcBlob in the TableCache and retains its snapshot (REG-35)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const snap = u.snapshots.register(PATH, parseOid('c'.repeat(40)), d6, 'mine');
    const t = await u.table(PATH, d6);
    if (t === null || 'kind' in t) throw new Error('defs(6) has no table');
    const cache = new TableCache(1024);   // a tiny cap: the pinned entry must survive it
    const store = new ClaimStore(u.snapshots, cache, seededRandom('draft-test'));
    cache.put(snap, PATH, t, splitRows(d6));
    store.putDraft({
      claimId: 'd1', seat: { peer: P1, seat: 'S1' }, agent: 'main', csId: CS1, path: PATH,
      srcBlob: snap, srcRanges: [[3, 4]], granularity: 'symbol', label: LABEL('f_1'),
    });
    // Over the cap the pinned entry survives while an unpinned filler is evicted.
    cache.put(parseOid('d'.repeat(40)) as BlobRef, PATH, noTable(), [Buffer.alloc(2048)]);
    assert.ok(cache.get(snap, PATH) !== undefined, 'the pinned draft table was evicted');
    // The store retains the snapshot: released by its own owner, the bytes stay readable.
    u.snapshots.release('mine');
    assert.deepEqual(u.snapshots.bytes(snap), d6);
    // Discard unpins and releases: the entry becomes evictable and the snapshot goes.
    store.discard('d1');
    cache.put(parseOid('e'.repeat(40)) as BlobRef, PATH, noTable(), [Buffer.alloc(2048)]);
    assert.ok(cache.get(snap, PATH) === undefined, 'the discarded draft table is still cached');
    assert.throws(() => u.snapshots.bytes(snap), /released/);
  } finally { await u.close(); }
});

/** Ten comment rows: prepended, they shift every def of defs(6) down by ten rows (f_1 [3, 4] → [13, 14]). */
const HEADER = Array.from({ length: 10 }, (_, i) => `# header ${i}\n`).join('');
const shifted = (b: Buffer): Buffer => Buffer.concat([Buffer.from(HEADER, 'utf8'), b]);

test('F4-33: draft reuse maps the own draft from its srcBlob into the post image — a shifted own draft is reused, an unrelated one at the same raw rows is not (R1-092)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    // (a) the own draft of f_1 at its snapshot (rows 3–4); ten rows were added above since: the edit of f_1 at post
    // rows 13–14 reuses its id.
    const post = editRow(shifted(d6), 14, '    return 11');
    const { ctx, store } = await ctxOf(u, { post, anchor: d6 });
    putDraft(store, 'own-1', P1, 'S1', [[3, 4]]);
    const r = run(ctx, post, shifted(d6));
    assert.deepEqual(r.drafts.map((d) => [d.claimId, d.srcRanges]), [['own-1', [[13, 14]]]]);
    // (b) a new function above f_0 moves f_1 to rows 5–6: an edit of f_0 (now rows 3–4) takes a new id — the own f_1
    // draft's raw rows 3–4 name another unit.
    const above = Buffer.concat([Buffer.from('def g():\n    return 9\n', 'utf8'), d6]);
    const post2 = editRow(above, 4, '    return 7');
    const b = await ctxOf(u, { post: post2, anchor: d6 });
    putDraft(b.store, 'own-1', P1, 'S1', [[3, 4]]);
    const r2 = run(b.ctx, post2, above);
    assert.equal(r2.drafts.length, 1);
    assert.equal(r2.drafts[0]!.label.qualname, 'f_0');
    assert.notEqual(r2.drafts[0]!.claimId, 'own-1', "f_0's draft never reuses the f_1 draft's id");
    assert.match(r2.drafts[0]!.claimId, CS_RE);
  } finally { await u.close(); }
});

test('F4-33: the granted-claim drop and the local overlap check map the foreign claim / sibling draft into the post image (T-REG-19, T-REG-18)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(shifted(d6), 14, '    return 11');   // f_1, ten rows down
    const granted = grantedTo(p2Claim('g1', 'f_1', [[3, 4]]), CS1);
    const gCtx = (await ctxOf(u, { post, view: viewOf(granted), anchor: d6 })).ctx;
    assert.deepEqual(run(gCtx, post, shifted(d6)).drafts, [], 'the granted foreign claim, mapped, covers the edited unit');
    const { ctx, store } = await ctxOf(u, { post, anchor: d6 });
    putDraft(store, 'sib', P1, 'S2', [[3, 4]]);   // a sibling seat's earlier draft of f_1 at its snapshot
    const r = run(ctx, post, shifted(d6));
    assert.deepEqual(r.drafts, []);
    assert.deepEqual(r.localTouches, [{ claimId: 'sib', holder: { peer: P1, seat: 'S2' }, reason: 'base-overlap' }]);
    // The control the raw rows would get wrong: the same sibling draft and an edit of f_0 — f_0 at post rows 11–12, not
    // the raw rows 3–4 that are header rows now — is no touch.
    const post0 = editRow(shifted(d6), 12, '    return 7');
    const c0 = await ctxOf(u, { post: post0, anchor: d6 });
    putDraft(c0.store, 'sib', P1, 'S2', [[3, 4]]);
    const r0 = run(c0.ctx, post0, shifted(d6));
    assert.deepEqual(r0.localTouches, []);
    assert.equal(r0.drafts.length, 1);
  } finally { await u.close(); }
});

test('F4-32: the local overlap check counts only a sibling draft EARLIER in claim order than the draft being recorded (REG-21, 04 §3.5 CLAIM step 5)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(d6, 4, '    return 11');
    const { ctx, store } = await ctxOf(u, { post, anchor: d6 });
    putDraft(store, 'own-1', P1, 'S1', [[3, 4]]);   // S1's draft of f_1 first (confirmSeq 1)
    putDraft(store, 'sib', P1, 'S2', [[3, 4]]);     // S2's later draft on the same unit (confirmSeq 2)
    const r = run(ctx, post, d6);
    assert.deepEqual(r.localTouches, [], "S2's draft is later than S1's reused claim: no local touch");
    assert.deepEqual(r.drafts.map((d) => d.claimId), ['own-1']);
  } finally { await u.close(); }
});

test('F4-37: a replacement draft with a new srcBlob pins the new snapshot and releases the old one (REG-35, R1-092)', T, async () => {
  const u = await unitService();
  try {
    const cache = new TableCache();
    const store = new ClaimStore(u.snapshots, cache, seededRandom('draft-test'));
    const s1 = u.snapshots.register(PATH, parseOid('1'.repeat(40)), defs(6), 'hook/1');
    const base = {
      claimId: 'c1', seat: { peer: P1, seat: 'S1' }, agent: 'main', csId: CS1, path: PATH,
      srcRanges: [[3, 4]] as Ranges, granularity: 'symbol' as const, label: LABEL('f_1'),
    };
    const first = store.putDraft({ ...base, srcBlob: s1 });
    u.snapshots.release('hook/1');   // the first hook's lease ends: the draft's pin keeps s1
    assert.deepEqual(u.snapshots.bytes(s1), defs(6));
    const s2 = u.snapshots.register(PATH, parseOid('2'.repeat(40)), editRow(defs(6), 4, '    return 11'), 'hook/2');
    const second = store.putDraft({ ...base, srcBlob: s2 });   // the same claim id: draft reuse (R1-092)
    assert.equal(second.confirmSeq, first.confirmSeq, 'claim order follows the first confirmation (R4-29)');
    u.snapshots.release('hook/2');   // the second hook's lease ends
    const held = store.drafts()[0]!;
    assert.deepEqual(held.srcBlob, s2);
    assert.deepEqual(u.snapshots.bytes(held.srcBlob as typeof s2), editRow(defs(6), 4, '    return 11'), 'the replacement srcBlob stays readable while the draft is held');
    assert.throws(() => u.snapshots.bytes(s1), /released/, 'the replaced srcBlob is released (no leak)');
    assert.equal(u.snapshots.size, 1, 'exactly the held draft\'s snapshot is live');
    // A replacement with the same srcBlob keeps its one pin; discard then releases it.
    store.putDraft({ ...base, srcBlob: s2, srcRanges: [[3, 4]] });
    assert.deepEqual(u.snapshots.bytes(s2), editRow(defs(6), 4, '    return 11'));
    store.discard('c1');
    assert.throws(() => u.snapshots.bytes(s2), /released/);
    assert.equal(u.snapshots.size, 0);
  } finally { await u.close(); }
});

/** A view claim as a file claim (granularity 'file'; its image is every row, 04:272-273). */
const fileOf = (c: ViewClaim): ViewClaim => ({ ...c, granularity: 'file', label: LABEL('') });

test('F4-33 round 1 (SPEC I-2 (a)): a file claim covers every row — the own TENTATIVE file draft is reused on a NO_TABLE edit (04:273)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(d6, 4, '    return 11');
    // A NO_TABLE path without a last-good table drafts the file form.
    const a = await ctxOf(u, { post, postTable: noTable(), anchor: d6 });
    a.store.putDraft({ claimId: 'own-file', seat: { peer: P1, seat: 'S1' }, agent: 'main', csId: CS1, path: PATH, srcBlob: ANCHOR as BlobRef, srcRanges: [[1, 12]], granularity: 'file', label: LABEL('') });
    assert.deepEqual(run(a.ctx, post, d6).drafts.map((d) => [d.claimId, d.granularity]), [['own-file', 'file']], 'the own file draft is reused');
  } finally { await u.close(); }
});

test('F4-33 round 1 (SPEC I-2 (b)): a file claim covers every row — the own HELD file claim of the view is reused on a NO_TABLE edit (04:273)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(d6, 4, '    return 11');
    const b = await ctxOf(u, { post, postTable: noTable(), anchor: d6, view: viewOf(fileOf(s1Claim('fold-file', '', [[1, 12]]))) });
    assert.deepEqual(run(b.ctx, post, d6).drafts.map((d) => d.claimId), ['fold-file'], 'the own HELD file claim is reused');
  } finally { await u.close(); }
});

test('F4-33 round 1 (SPEC I-2 (c)): a file claim covers every row — a unit inside a foreign file claim granted to this seat\'s CS is not drafted (04:272, T-REG-19)', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(d6, 4, '    return 11');
    const c = await ctxOf(u, { post, anchor: d6, view: viewOf(grantedTo(fileOf(p2Claim('gf', '', [[1, 12]])), CS1)) });
    assert.deepEqual(run(c.ctx, post, d6).drafts, [], 'the granted file claim covers the edited unit');
  } finally { await u.close(); }
});

test("F4-32 round 1 (SPEC I-5 (b)): draft reuse looks only at this seat's own claims — S2's later intersecting draft never lends its id to S1, and stays in the store (04:273)", T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const post = editRow(d6, 4, '    return 11');   // f_1
    const { ctx, store } = await ctxOf(u, { post, anchor: d6, view: viewOf(s1Claim('fold-1', 'f_1', [[3, 4]])) });
    putDraft(store, 'sib', P1, 'S2', [[3, 4]]);   // S2's TENTATIVE f_1, later than S1's folded claim
    const r = run(ctx, post, d6);
    assert.deepEqual(r.drafts.map((d) => d.claimId), ['fold-1'], "S1 reuses its own claim's id, never S2's");
    assert.deepEqual(r.localTouches, [], "S2's draft is later than S1's claim: no local touch");
    for (const d of r.drafts) store.putDraft(d);
    assert.deepEqual(store.drafts().map((d) => [d.claimId, d.seat.seat]).sort(), [['fold-1', 'S1'], ['sib', 'S2']], "S2's draft stays in the store");
  } finally { await u.close(); }
});

test('F4-33 round 1 (ROBUST I-3): Algorithm CLAIM maps each own and sibling draft once per call — the reads do not grow with the drafted segments', T, async () => {
  const u = await unitService();
  try {
    const d6 = defs(6);
    const readsFor = async (rows: readonly number[]): Promise<{ reads: number; drafts: number }> => {
      let post = d6;
      for (const row of rows) post = editRow(post, row, `    return ${row}00`);
      const { ctx, store } = await ctxOf(u, { post, anchor: d6 });
      putDraft(store, 'sib', P1, 'S2', [[11, 12]]);   // S2's earlier f_5: no overlap with the edits
      putDraft(store, 'own', P1, 'S1', [[9, 10]]);    // S1's own f_4: no reuse for the edits
      let reads = 0;
      const base = ctx.lines!;
      const spy: DraftCtx = { ...ctx, lines: (r) => { reads++; return base(r); } };
      const drafts = run(spy, post, d6).drafts.length;
      return { reads, drafts };
    };
    const one = await readsFor([2]);
    const four = await readsFor([2, 4, 6, 8]);
    assert.equal(one.drafts, 1);
    assert.equal(four.drafts, 4);
    assert.equal(four.reads, one.reads, `four segments read as often as one (one segment: ${one.reads} reads)`);
  } finally { await u.close(); }
});

test("F4-33 round 1 (SPEC I-2): in REG-21's rule the seat's earlier own file claim intersects every row — mapped with `into`, it is never read as \"cannot place\" (seatIsLater, 04:273)", T, async () => {
  const u = await unitService();
  try {
    const store = new ClaimStore(u.snapshots, new TableCache(), seededRandom('later-file'));
    const src = u.snap(PATH, defs(40));
    store.putDraft({ claimId: 'C', seat: { peer: P1, seat: 'S1' }, agent: 'main', csId: CS1, path: PATH, srcBlob: src, srcRanges: [[10, 20]], granularity: 'symbol', label: LABEL('u_c') });
    const state = initialFoldState(PROTOCOL);
    state.claims['B2'] = {
      path: PATH, anchor: ANCHOR, base_blob: ANCHOR, ranges: [[1, 80]], tombstones: [], granularity: 'file', label: LABEL(''),
      regionSpec: 'rs-1', cs_id: 'S2/cs', op_id: 'op-b2', holder: { peer: P1, epoch: 'ep-1', seat: 'S2', agent: 'main' }, state: 'HELD',
    };
    const ctx: ClaimCtx = { tip: UNIT_EPOCH_BASE, state, order: new Map([['B2', { height: 5, line: 0 }]]), store, self: P1, regionSpec: 'rs-1', lines: (r) => (r === ANCHOR ? splitRows(defs(40)) : null) };
    const c = claimView(ctx)!.claims.find((x) => x.claimId === 'C')!;
    const into = { to: src as BlobRef, deadline: clockBudgets(u.clock).deadline('map') };
    assert.equal(seatIsLater(ctx, { peer: P1, seat: 'S2' }, c, [[10, 20]], PATH, into), false, "S2's earlier HELD file claim intersects C: S2 is not later");
  } finally { await u.close(); }
});
