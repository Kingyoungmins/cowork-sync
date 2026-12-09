// test/unit/claude.gate.regionRows.test.ts — Plan 5 Task 11: rows 10 MOVED, 11 HELDREG, 12 (claude.suspect.test.ts), 13 FOREIGN
// CLAIM (K1) and 13b GRANT PAUSE through evaluateEdit, over a scripted RegionsPort, a ViewBlobs double and a held-range source; each
// outcome asserted as {g, code, params, form, record}. The doctor's gate canary (V-7, X7-21) and the turn's first-confirmed set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEdit, canaryArm, canaryDisarm, noteConfirmedInTurn, type GateOutcome } from '../../src/claude/daemon/gate.js';
import { requestDisplayId } from '../../src/claude/daemon/mcpTools.js';
import { claimLabelText } from '../../src/claude/daemon/regions.js';
import { renderClaude } from '../../src/i18n/claude.js';
import { sanitize } from '../../src/text/sanitize.js';
import { C } from '../../src/claude/wire/constants.js';
import { seededRandom } from '../../src/ports/random.js';
import { gateCtx, gateSeat, editReq, SEAT, PEER, type GateDouble } from '../helpers/gateCtx.js';
import type { ClaimViewCopy, PredictResultCopy, ViewClaimCopy } from '../../src/claude/daemon/claudeDaemon.js';
import type { HoldRecord } from '../../src/holds/record.js';
import type { EditInput } from '../../src/claude/wire/frames.js';

const noExtend = (): boolean => false;
const T_SEAT = '2'.repeat(32);
const FOREIGN = 'f'.repeat(32);
const LBL = (simple: string) => ({ kind: 'function', qualname: simple, simple, type: '', disc: '' });

const claim = (claimId: string, o: Partial<ViewClaimCopy> & { seat?: string; peer?: string } = {}): ViewClaimCopy => ({
  claimId, path: o.path ?? 'src/f.ts', holder: { peer: o.peer ?? FOREIGN, seat: o.seat ?? '9'.repeat(32), epoch: 'e1', agent: '' }, granularity: 'symbol',
  label: LBL(claimId), regionSpec: claimId, csId: 'cs1',
  source: o.source ?? { kind: 'folded', anchor: 'd'.repeat(40), anchorBlob: null, ranges: [[1, 3]], tombstones: [] },
  order: o.order ?? { tier: 0, a: 1, b: 1 }, grant: o.grant ?? null, reservedForReq: null,
});
const viewOf = (claims: ViewClaimCopy[]): ClaimViewCopy => ({ tip: 'e'.repeat(40) as ClaimViewCopy['tip'], claims });

function rig(o: { view?: ViewClaimCopy[]; predict?: Partial<PredictResultCopy>; file?: string } = {}): GateDouble {
  const d = gateCtx();
  (d.ctx.ports as { random: unknown }).random = seededRandom('t11');
  d.set.file('src/f.ts', o.file ?? 'function foo() {\n  return 1;\n}\n');
  d.set.file('src/g.ts', 'function foo() {\n  return 1;\n}\n');
  const view = viewOf(o.view ?? []);
  d.set.regions({ claimView: () => view, verifiedLabel: (id) => LBL(`v-${id}`) });
  d.set.predict({ status: 'located', diskLines: [[2, 2]], ...o.predict });
  return d;
}
const shape = (o: GateOutcome): unknown => (o.g === 'G1' ? { g: o.g, code: o.code, params: o.params, form: o.form, record: o.record } : { g: o.g });
const edit = (path = 'src/f.ts', input: EditInput = { old_string: 'return 1;', new_string: 'return 2;' }) => editReq(path, { input, toolUseId: `tu-${Math.random()}` });

test('HELDREG before FOREIGN CLAIM before GRANT PAUSE; a sibling seat\'s confirmed TENTATIVE claim earlier in local order denies like HELD; STALE and <imports> never deny', async () => {
  const H1: HoldRecord = { id: 'H1', kind: 'PATCH', residence: 'ON_DISK', state: 'ACTIVE', paths: ['src/f.ts'], guards: [{ name: 'revert', class: 'DECISION', owner: 'HLD' }],
    origin: '<S2>', peer_authors: ['P2'] } as unknown as HoldRecord;
  const own = claim('cOwn', { peer: PEER, seat: SEAT, grant: { req_id: 'REQ1', grantee: { peer: FOREIGN, epoch: 'e2', seat: T_SEAT }, cs_id: 'cs9', since_height: 3 } });
  const all = { touches: [{ claimId: 'c1', reason: 'overlap' }], ownTouches: [{ claimId: 'cOwn', suspect: false, granted: true }] };
  // A held-range hit, a foreign touch and an own granted touch → HELDREG.
  {
    const d = rig({ view: [claim('c1'), own], predict: all });
    d.set.held('src/f.ts', [[2, 2]]);
    d.set.records([H1]);
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.ok(o.g === 'G1' && o.code === 'HELDREG');
    assert.equal(d.calls.filter((c) => c.m === 'shadows.prerecord').length, 0, 'HELDREG records nothing');
  }
  // Without the held hit → CLAIM_HELD_DENY.
  {
    const d = rig({ view: [claim('c1'), own], predict: all });
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.ok(o.g === 'G1' && o.code === 'CLAIM_HELD_DENY');
    assert.equal(o.form, 'T1');
    assert.ok(o.record !== null);
  }
  // With only the granted own touch → GRANT_PAUSE {label, requester, rid} and no record; requester/rid from the view's ViewClaim.grant.
  {
    const d = rig({ view: [own], predict: { ownTouches: all.ownTouches } });
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.deepEqual(shape(o), { g: 'G1', code: 'GRANT_PAUSE', params: { label: claimLabelText(LBL('v-cOwn')), requester: `name-${FOREIGN.slice(0, 4)}`, rid: requestDisplayId('REQ1') }, form: 'other', record: null });
    assert.equal(d.calls.filter((c) => c.m === 'shadows.prerecord').length, 0);
  }
  // coordHooks.grantPaused can add a pause on an own touch the prediction does not mark granted.
  {
    const d = rig({ view: [own], predict: { ownTouches: [{ claimId: 'cOwn', suspect: false, granted: false }] } });
    d.set.coordHooks({ grantPaused: (_s, c) => c === 'cOwn' });
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.ok(o.g === 'G1' && o.code === 'GRANT_PAUSE');
  }
  // A touch on seat T's confirmed TENTATIVE claim (T on this daemon, earlier in local order) → CLAIM_HELD_DENY like a HELD claim.
  {
    const t = claim('t9', { peer: PEER, seat: T_SEAT, source: { kind: 'tentative', srcBlob: 'a'.repeat(40), srcRanges: [[1, 3]] }, order: { tier: 1, a: 4, b: 0 } });
    const d = rig({ view: [t], predict: { touches: [{ claimId: 't9', reason: 'overlap' }] } });
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.ok(o.g === 'G1' && o.code === 'CLAIM_HELD_DENY');
    assert.equal(o.params['cid'], 't9');
  }
  // A touch whose claim is STALE (absent from the claim view, or marked stale by the double) or whose reason is <imports> → G2.
  for (const [name, view, touches] of [
    ['absent from the view', [], [{ claimId: 'c1', reason: 'overlap' }]],
    ['marked STALE', [{ ...claim('c1'), stale: true } as unknown as ViewClaimCopy], [{ claimId: 'c1', reason: 'overlap' }]],
    ['<imports>', [claim('c1')], [{ claimId: 'c1', reason: '<imports>' }]],
  ] as const) {
    const d = rig({ view: [...view], predict: { touches: [...touches] } });
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.equal(o.g, 'G2', name);
  }
  // The PredictQuery names the requesting seat (the agent only in q.agent); the deny's label is claimLabelText(verifiedLabel(cid, anchor)).
  {
    const d = rig({ view: [claim('c1')], predict: { touches: [{ claimId: 'c1', reason: 'overlap' }] } });
    const o = await evaluateEdit(editReq('src/f.ts', { agentId: 'a1', input: { old_string: 'return 1;', new_string: 'x' } }), d.ctx, noExtend);
    assert.deepEqual([d.predicts[0]!.seat, d.predicts[0]!.agent], [SEAT, 'a1']);
    assert.ok(o.g === 'G1');
    assert.equal(o.params['label'], 'v-c1');
  }
});

test('MOVED: no view blob → check skipped; same region → pass; the moved.py replay → G1 MOVED', async () => {
  const moved = { fromLabel: LBL('parse'), toLabel: LBL('parseAll') };
  // No view blob → predict receives viewBlob null and no MOVED is possible (even when the double reports one).
  {
    const d = rig({ predict: { moved } });
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.equal(d.predicts[0]!.viewBlob, null);
    assert.equal(o.g, 'G2');
  }
  const withView = (d: GateDouble): void => {
    (d.ctx as unknown as { views: unknown }).views = { get: () => ({ path: 'src/f.ts', oid: '7'.repeat(40), bytes: null, spill: null, size: 0 }) };
  };
  {
    const d = rig({ predict: { moved: null } });
    withView(d);
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.ok(d.predicts[0]!.viewBlob !== null);
    assert.equal(o.g, 'G2', 'same region: continues');
  }
  for (const toLabel of [LBL('parseAll'), 'TOMBSTONE' as const]) {
    const d = rig({ predict: { moved: { fromLabel: LBL('parse'), toLabel } } });
    withView(d);
    const o = await evaluateEdit(edit(), d.ctx, noExtend);
    assert.deepEqual(shape(o), { g: 'G1', code: 'MOVED', params: { path: 'src/f.ts', label: 'parse' }, form: 'other', record: null });
  }
});

test('±1 line of an ACTIVE PATCH → HELDREG naming display id, origin, author, reason', async () => {
  const H1 = { id: 'H1', kind: 'PATCH', residence: 'ON_DISK', state: 'ACTIVE', paths: ['src/t.ts'], guards: [{ name: 'revert', class: 'DECISION', owner: 'HLD' }],
    origin: '<S2>', peer_authors: ['P2'] } as unknown as HoldRecord;
  const want = { path: 'src/t.ts', rid: requestDisplayId('H1'), origin: '<S2>', author: 'name-P2', reason: 'revert' };
  const run = async (diskLines: Array<readonly [number, number]>, o: { record?: HoldRecord; held?: Array<readonly [number, number]> } = {}): Promise<GateOutcome> => {
    const d = rig({ predict: { diskLines } });
    d.set.file('src/t.ts', 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n');
    d.set.held('src/t.ts', o.held ?? [[5, 7]]);
    d.set.records([o.record ?? H1]);
    return evaluateEdit(edit('src/t.ts', { old_string: 'h', new_string: 'H' }), d.ctx, noExtend);
  };
  assert.deepEqual(shape(await run([[8, 8]])), { g: 'G1', code: 'HELDREG', params: want, form: 'other', record: null });
  assert.deepEqual(shape(await run([[3, 4]])), { g: 'G1', code: 'HELDREG', params: want, form: 'other', record: null });
  assert.equal((await run([[9, 9]])).g, 'G2');
  assert.equal((await run([[2, 3]])).g, 'G2');
  // A PATCH with no guards or an OFF_DISK one → no held range (EngineView answers none), continue.
  assert.equal((await run([[6, 6]], { held: [], record: { ...H1, guards: [] } as HoldRecord })).g, 'G2');
  assert.equal((await run([[6, 6]], { held: [], record: { ...H1, residence: 'OFF_DISK' } as HoldRecord })).g, 'G2');
  // The held ranges are whatever EngineView.heldRanges answers.
  const d = rig({ predict: { diskLines: [[6, 6]] } });
  d.set.file('src/t.ts', 'x\n');
  d.set.records([H1]);
  await evaluateEdit(edit('src/t.ts', { old_string: 'x', new_string: 'y' }), d.ctx, noExtend);
  assert.ok(d.calls.some((c) => c.m === 'engine.heldRanges' && c.a[0] === 'src/t.ts'));
});

test('locate failure skips to row 13 with no prediction and answers G2', async () => {
  const H1 = { id: 'H1', kind: 'PATCH', residence: 'ON_DISK', state: 'ACTIVE', paths: ['src/f.ts'], guards: [{ name: 'revert', class: 'DECISION', owner: 'HLD' }], origin: 'o', peer_authors: [] } as unknown as HoldRecord;
  const d = rig({ view: [claim('c1')], predict: { status: 'locate_failed', diskLines: [[2, 2]], touches: [{ claimId: 'c1', reason: 'overlap' }], moved: { fromLabel: LBL('a'), toLabel: LBL('b') } } });
  (d.ctx as unknown as { views: unknown }).views = { get: () => ({ path: 'src/f.ts', oid: '7'.repeat(40), bytes: null, spill: null, size: 0 }) };
  d.set.held('src/f.ts', [[2, 2]]);
  d.set.records([H1]);
  const o = await evaluateEdit(edit(), d.ctx, noExtend);
  assert.equal(o.g, 'G2', 'no MOVED, HELDREG or K1');
  assert.equal(d.calls.filter((c) => c.m === 'shadows.prerecord').length, 0);
  // One PredictQuery per request: seat, agent, tool, input, path, disk = the target's bytes as a DiskSnapshotId, viewBlob, turn.
  assert.equal(d.predicts.length, 1);
  const q = d.predicts[0]!;
  assert.deepEqual(Object.keys(q).sort(), ['agent', 'disk', 'input', 'path', 'seat', 'tool', 'turn', 'viewBlob']);
  assert.ok(q.disk !== 'unstable' && q.disk.kind === 'disk' && q.disk.path === 'src/f.ts');
});

test('K1: T1 on the first deny per cid in the turn, T1R after, the escalation clause from the 3rd deny on the shadow key', async () => {
  const d = rig({ view: [claim('c1'), claim('c1', { path: 'src/g.ts' })], predict: { touches: [{ claimId: 'c1', reason: 'overlap' }] } });
  const seat = gateSeat();
  (seat.turn as { promptId: string | null }).promptId = 'p1';
  const deny = async (path: string, input: EditInput): Promise<GateOutcome> => evaluateEdit(editReq(path, { seat, input, toolUseId: `tu-${Math.random()}` }), d.ctx, noExtend);
  const outs: GateOutcome[] = [];
  outs.push(await deny('src/f.ts', { old_string: 'return 1;', new_string: 'return 2;' }));
  outs.push(await deny('src/f.ts', { old_string: 'return 2;', new_string: 'return 3;' }));
  outs.push(await deny('src/f.ts', { old_string: 'return 3;', new_string: 'return 4;' }));
  const g1s = outs.map((o) => { assert.ok(o.g === 'G1'); return o; });
  assert.deepEqual(g1s.map((o) => o.form), ['T1', 'T1R', 'T1R']);
  assert.deepEqual(g1s.map((o) => [o.params['repeat'], o.params['escalate']]), [[1, 0], [2, 0], [3, 1]]);
  const rid = g1s[0]!.params['rid'];
  for (const o of g1s) {
    assert.equal(o.code, 'CLAIM_HELD_DENY');
    assert.deepEqual(Object.keys(o.params).sort(), ['cid', 'escalate', 'holder', 'label', 'repeat', 'rid']);
    assert.equal(o.params['cid'], 'c1');
    assert.equal(o.params['rid'], rid, 'one record per key: the rid stays');
    assert.equal(o.params['rid'], requestDisplayId(o.record!));
    assert.equal(o.params['holder'], `name-${FOREIGN.slice(0, 4)}`);
  }
  // A fourth on another path of c1 → T1R (same cid) with repeat 1 for its new key.
  const o4 = await deny('src/g.ts', { old_string: 'return 1;', new_string: 'return 2;' });
  assert.ok(o4.g === 'G1');
  assert.equal(o4.form, 'T1R');
  assert.equal(o4.params['repeat'], 1);
  assert.notEqual(o4.params['rid'], rid);
  // A new turn 'p2' → T1 again.
  (seat.turn as { promptId: string | null }).promptId = 'p2';
  const o5 = await deny('src/f.ts', { old_string: 'return 4;', new_string: 'return 5;' });
  assert.ok(o5.g === 'G1');
  assert.equal(o5.form, 'T1');
  assert.equal(o5.params['repeat'], 1);
  // TurnItems lists each SHADOW id once as denied (repeats update the same record); onK1Deny saw each pre-record (newRecord only on a key's
  // first deny).
  assert.deepEqual(d.ctx.items.forTurn(SEAT).map((e) => [e.kind, e.id]), [['denied', g1s[0]!.record], ['denied', o4.record]]);
  const hooks = d.calls.filter((c) => c.m === 'coordHooks.onK1Deny').map((c) => c.a[0] as { newRecord: boolean; claimId: string; path: string });
  assert.deepEqual(hooks.map((h) => h.newRecord), [true, false, false, true, false]);
  // Each rendered T1 ≤ 1,050 and T1R ≤ 300 (worst-case params).
  const worst = { cid: 'c'.repeat(16), rid: 'R'.repeat(9), holder: 'h'.repeat(64), label: 'l'.repeat(200), repeat: 99, escalate: 1 };
  assert.ok(sanitize(renderClaude('CLAIM_HELD_DENY', worst, 'en'), 'deny').length <= C.CAPS.T1);
  assert.ok(sanitize(renderClaude('CLAIM_HELD_DENY', { ...worst, label: 'l'.repeat(80) }, 'en'), 'deny').length <= C.CAPS.T1R);
});

test('a deny on a key whose SHADOW has ended (terminal) starts a new record, never re-uses the ended id', async () => {
  const d = rig({ view: [claim('c1')], predict: { touches: [{ claimId: 'c1', reason: 'overlap' }] } });
  const o1 = await evaluateEdit(edit(), d.ctx, noExtend);
  assert.ok(o1.g === 'G1' && o1.record !== null);
  d.set.records([{ id: o1.record, kind: 'PATCH', state: 'GONE', residence: null, paths: ['src/f.ts'], guards: [], origin: SEAT, peer_authors: [] } as unknown as HoldRecord]);
  const o2 = await evaluateEdit(edit(), d.ctx, noExtend);
  assert.ok(o2.g === 'G1' && o2.record !== null);
  assert.notEqual(o2.record, o1.record, 'a new record id');
  const hooks = d.calls.filter((c) => c.m === 'coordHooks.onK1Deny').map((c) => (c.a[0] as { newRecord: boolean }).newRecord);
  assert.deepEqual(hooks, [true, true]);
});

test('the shadow key\'s claim is the earliest intersected foreign claim; every intersected claim is listed', async () => {
  const t9 = claim('t9', { peer: PEER, seat: T_SEAT, source: { kind: 'tentative', srcBlob: 'a'.repeat(40), srcRanges: [[1, 3]] }, order: { tier: 1, a: 1, b: 0 } });
  const d = rig({ view: [claim('c3', { order: { tier: 0, a: 7, b: 0 } }), claim('c1', { order: { tier: 0, a: 2, b: 0 } }), t9],
    predict: { touches: [{ claimId: 'c3', reason: 'overlap' }, { claimId: 't9', reason: 'overlap' }, { claimId: 'c1', reason: 'overlap' }] } });
  const o = await evaluateEdit(edit(), d.ctx, noExtend);
  assert.ok(o.g === 'G1');
  assert.equal(o.params['cid'], 'c1');
  const pre = d.calls.find((c) => c.m === 'shadows.prerecord')!;
  assert.deepEqual([pre.a[1], pre.a[2]], ['c1', ['c1', 'c3', 't9']], 'board then local order');
  const hook = d.calls.find((c) => c.m === 'coordHooks.onK1Deny')!.a[0] as { holders: Array<{ claimId: string; sibling: boolean }> };
  assert.deepEqual(hook.holders.map((h) => [h.claimId, h.sibling]), [['c1', false], ['c3', false], ['t9', true]]);
});

test('no deny ever carries raw tool_input', async () => {
  const secret = 'SECRET_EDIT_TEXT';
  const d = rig({ view: [claim('c1')], predict: { touches: [{ claimId: 'c1', reason: 'overlap' }] } });
  const o = await evaluateEdit(edit('src/f.ts', { old_string: 'return 1;', new_string: `return '${secret}';` }), d.ctx, noExtend);
  assert.ok(o.g === 'G1');
  const banned = /old_string|new_string|"content"|"edits"/;
  assert.ok(!banned.test(JSON.stringify(o.params)) && !JSON.stringify(o.params).includes(secret));
  assert.ok(!JSON.stringify(d.trace.events).includes(secret));
  const files = [...d.written.entries()].filter(([k]) => /\/tmp\/deny-[0-9A-Z]{26}-1\.bin$/.test(k));
  assert.equal(files.length, 1);
  const bytes = files[0]![1].bytes;
  const meta = bytes.subarray(0, bytes.indexOf(0x0a)).toString('utf8');
  assert.ok(!banned.test(meta) && !meta.includes(secret), 'the meta line carries no tool input');
  assert.deepEqual(Object.keys(JSON.parse(meta)).sort(), ['agent_id', 'base_len', 'claim_id', 'claim_ids', 'id', 'path', 'post_len', 'seat_id', 'seq', 'v']);
  assert.equal(files[0]![1].mode, 0o600);
});

test('an armed canary path is denied with row 13\'s G1 text, no K1 record, no SHADOW, before predict is asked; disarm reports hit; an unarmed, expired (30 s) or twice-disarmed nonce reports {hit: false}', async () => {
  const d = rig();
  canaryArm(d.ctx, 'n1');
  const path = '.cowork-doctor-canary/n1.py';
  const o = await evaluateEdit(editReq(path, { toolName: 'Write', input: { content: 'x' } }), d.ctx, noExtend);
  assert.ok(o.g === 'G1');
  assert.equal(o.code, 'CLAIM_HELD_DENY');
  assert.equal(o.record, null, 'no K1 record');
  assert.equal(d.predicts.length, 0, 'before predict is asked');
  assert.equal(d.calls.filter((c) => c.m === 'shadows.prerecord').length, 0, 'no SHADOW');
  assert.deepEqual(d.ctx.items.forTurn(SEAT), [], 'no TurnItems entry');
  assert.deepEqual(canaryDisarm(d.ctx, 'n1'), { hit: true });
  assert.deepEqual(canaryDisarm(d.ctx, 'n1'), { hit: false }, 'twice-disarmed');
  assert.deepEqual(canaryDisarm(d.ctx, 'never'), { hit: false }, 'unarmed');
  // Armed and not hit → {hit: false}.
  canaryArm(d.ctx, 'n2');
  assert.deepEqual(canaryDisarm(d.ctx, 'n2'), { hit: false });
  // Expired 30 s after arming: the path is not denied by the canary and disarm reports {hit: false}.
  canaryArm(d.ctx, 'n3');
  d.clock.advance(30_001);
  const late = await evaluateEdit(editReq('.cowork-doctor-canary/n3.py', { toolName: 'Write', input: { content: 'x' } }), d.ctx, noExtend);
  assert.notEqual(late.g === 'G1' ? late.code : late.g, 'CLAIM_HELD_DENY');
  assert.deepEqual(canaryDisarm(d.ctx, 'n3'), { hit: false });
});

test('PredictQuery.turn.firstConfirmedInTurn carries the claims first confirmed in this turn (CCI-38 input, Task 12 notes them)', async () => {
  const d = rig();
  const seat = gateSeat();
  (seat.turn as { promptId: string | null }).promptId = 'p1';
  noteConfirmedInTurn(d.ctx, seat, ['k1', 'k2']);
  await evaluateEdit(editReq('src/f.ts', { seat, toolUseId: 'a' }), d.ctx, noExtend);
  assert.deepEqual([...d.predicts[0]!.turn.firstConfirmedInTurn].sort(), ['k1', 'k2']);
  (seat.turn as { promptId: string | null }).promptId = 'p2';
  await evaluateEdit(editReq('src/f.ts', { seat, toolUseId: 'b' }), d.ctx, noExtend);
  assert.deepEqual([...d.predicts[1]!.turn.firstConfirmedInTurn], [], 'a new turn starts empty');
});

test('fix round 2 (item 3): the SHADOW ends while onK1Deny is awaited → the reply\'s {rid} and the TurnItems entry name the new record id', async () => {
  const d = rig({ view: [claim('c1')], predict: { touches: [{ claimId: 'c1', reason: 'overlap' }] } });
  const o1 = await evaluateEdit(edit(), d.ctx, noExtend);
  assert.ok(o1.g === 'G1' && o1.record !== null);
  const X = o1.record;
  const rec = (state: string): HoldRecord => ({ id: X, kind: 'PATCH', state, residence: 'OFF_DISK', paths: ['src/f.ts'], guards: [{ name: 'claim:c1', class: 'DECISION', owner: 'HLD' }],
    origin: SEAT, peer_authors: [] } as unknown as HoldRecord);
  d.set.records([rec('PARKED')]);                                          // the first deny's SHADOW exists
  d.set.coordHooks({ onK1Deny: async () => { d.set.records([rec('GONE')]); return null; } });   // a fold ends it during the await
  const o2 = await evaluateEdit(edit(), d.ctx, noExtend);
  assert.ok(o2.g === 'G1' && o2.code === 'CLAIM_HELD_DENY');
  assert.equal(o2.record, X, 'the deny files of this prerecord still carry the pre-recorded id');
  const denied = d.ctx.items.forTurn(SEAT).filter((x) => x.kind === 'denied').map((x) => x.id);
  assert.equal(denied.length, 1, 'one entry (INV-ONE-EVENT)');
  assert.notEqual(denied[0], X, 'the entry names the new record id');
  assert.equal(o2.params['rid'], requestDisplayId(denied[0]!), 'the reply names the new record id');
  assert.equal(d.ctx.shadows.currentId(X), denied[0], 'the conversion will create the record under the same new id');
});
