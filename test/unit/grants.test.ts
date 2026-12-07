// The pure PRO-19 fold helpers Plan 6 calls (Plan 4 Task 8; plan :2226-2235; R4-06, X-25; 02-protocol §3.5,
// §3.6 "Grants and reservations", PRO-19, PRO-30, PRO-36). Hand-built fold states; no git.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import {
  applyGrant, endGrant, endGrants, foldCommit, initialFoldState, releaseClaimsByAnswer, releaseStaleClaims, reservationValid, staleClaims,
  type ClaimFoldInputs, type ClaimGrant, type ClaimRec, type FoldState, type OwnClaimRejection,
} from '../../src/board/fold.js';
import type { ClaimOp } from '../../src/board/ops.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { BoardDraft, WriterId } from '../../src/board/boardCommit.js';
import type { Oid } from '../../src/git/oid.js';

const P1 = '1'.repeat(32), E1 = 'e1'.repeat(16), S1 = 'a1'.repeat(16), S2 = 'a2'.repeat(16);
const P2 = '2'.repeat(32), E2 = 'e2'.repeat(16), T1 = 'b1'.repeat(16);
const P3 = '3'.repeat(32), E3 = 'e3'.repeat(16), U1 = 'c1'.repeat(16);
const LIVE = 'a'.repeat(40), BLOB = 'b'.repeat(40);
const R = '01HQZZZZZZZZZZZZZZZZZZZZZR', R1 = '01HQZZZZZZZZZZZZZZZZZZZZZ1', R2 = '01HQZZZZZZZZZZZZZZZZZZZZZ2';
const X = 'xxxxxxxxxxxxxxxx', Y = 'yyyyyyyyyyyyyyyy', Z = 'zzzzzzzzzzzzzzzz', W = 'wwwwwwwwwwwwwwww', V = 'vvvvvvvvvvvvvvvv';
const PROTOCOL = genesisProtocol(12, 'rs-1');
const CS = `${T1}/3`;

const grantTo = (reqId: string, peer = P2, epoch = E2, seat = T1, csId = CS, since = 70): ClaimGrant =>
  ({ req_id: reqId, grantee: { peer, epoch, seat }, cs_id: csId, since_height: since });

/** A claim record of (peer, epoch, seat) in `state`, on src/a.ts rows `ranges`. */
function rec(peer: string, epoch: string, seat: string, state: ClaimRec['state'] = 'HELD', o: Partial<ClaimRec> = {}): ClaimRec {
  const r: ClaimRec = {
    path: 'src/a.ts', anchor: LIVE, base_blob: BLOB, ranges: [[1, 4]], tombstones: [], granularity: 'block',
    label: { kind: 'function', qualname: 'f', simple: 'f', type: '', disc: '' }, regionSpec: 'rs-1', cs_id: `${seat}/1`,
    holder: { peer, epoch, seat, agent: 'main' }, op_id: `${peer}/${epoch}/7`, state, ...o,
  };
  if (state === 'RELEASED' && r.terminal_height === undefined) r.terminal_height = 40;
  return r;
}

/** Three active peers with live seats S1, S2 (P1), T1 (P2), U1 (P3) at height 79, holding `claims`. */
function stateWith(claims: Record<string, ClaimRec>, extra: Partial<FoldState> = {}): FoldState {
  const s = initialFoldState(PROTOCOL);
  s.height = 79;
  const peer = (epoch: string): FoldState['peers'][string] => ({
    epoch, status: 'active', retired_epochs: [], display: 'x', plugin_version: '0', plugin_sha: '', regionSpec: 'rs-1',
    config_fingerprint: { filters: {}, autocrlf: '', eol_attrs: '', git: '2' }, coauthor_optin: false, last_seq: 10, last_height: 60,
  });
  s.peers = { [P1]: peer(E1), [P2]: peer(E2), [P3]: peer(E3) };
  for (const k of [`${P1}/${E1}/${S1}`, `${P1}/${E1}/${S2}`, `${P2}/${E2}/${T1}`, `${P3}/${E3}/${U1}`]) s.seats[k] = { status: 'live', permission_mode: 'default' };
  s.claims = claims;
  Object.assign(s, extra);
  s.record_count = Object.keys(s.claims).length;
  return s;
}

const deep = (v: unknown): string => canonicalJson(v as Json);

test('applyGrant sets the fold shape on every listed claim (R1-033, R2-L10, 2X-16)', () => {
  const s = stateWith({ [X]: rec(P1, E1, S1), [Y]: rec(P1, E1, S2) });
  const before = deep(s);
  const g = grantTo(R);
  const t = applyGrant(s, [X, Y], g);
  assert.deepEqual(t.claims[X]!.grant, g);
  assert.deepEqual(t.claims[Y]!.grant, g);
  assert.deepEqual(Object.keys(t.claims[X]!.grant!).sort(), ['cs_id', 'grantee', 'req_id', 'since_height']);
  assert.equal(t.claims[X]!.state, 'HELD');
  assert.equal(deep(s), before, 's is not mutated');
});

test('endGrants ends a grant at each of (a)–(d) and never touches a claim state (T-PRO-03, PRO-19, R2-L10)', () => {
  const s = stateWith({
    [X]: rec(P1, E1, S1, 'HELD', { grant: grantTo(R1) }),
    [Y]: rec(P1, E1, S2, 'HELD', { grant: grantTo(R2, P3, E3, U1, `${U1}/2`) }),
  });
  // (a) landed by the grantee's peer with the grant's cs_id; a landing by P3 with that cs_id does not.
  const a = endGrants(s, { kind: 'landed', peer: P2, csId: CS });
  assert.equal(a.claims[X]!.grant, undefined);
  assert.deepEqual(a.claims[Y]!.grant, s.claims[Y]!.grant);
  assert.equal(endGrants(s, { kind: 'landed', peer: P3, csId: CS }), s, 'a landing by P3 ends nothing');
  // (b) returned: only grants with that req_id.
  const b = endGrants(s, { kind: 'returned', reqId: R2 });
  assert.deepEqual(b.claims[X]!.grant, s.claims[X]!.grant);
  assert.equal(b.claims[Y]!.grant, undefined);
  // (c) the grantee seat ends, or its epoch ends.
  const c1 = endGrants(s, { kind: 'seat_end', peer: P2, epoch: E2, seat: T1 });
  assert.equal(c1.claims[X]!.grant, undefined);
  assert.deepEqual(c1.claims[Y]!.grant, s.claims[Y]!.grant);
  const c2 = endGrants(s, { kind: 'epoch_end', peer: P2, epoch: E2 });
  assert.equal(c2.claims[X]!.grant, undefined);
  assert.deepEqual(c2.claims[Y]!.grant, s.claims[Y]!.grant);
  // (d) the claim is released: X's grant only.
  const d = endGrants(s, { kind: 'released', claimId: X });
  assert.equal(d.claims[X]!.grant, undefined);
  assert.deepEqual(d.claims[Y]!.grant, s.claims[Y]!.grant);
  for (const t of [a, b, c1, c2, d]) for (const id of [X, Y]) assert.equal(t.claims[id]!.state, 'HELD', 'no cause touches a claim state');
});

/** A hand-built request q under key "R|T1": from P3/U1 (live), to_holder P2/T1. */
function withRequest(s: FoldState, o: { fromSeat?: string } = {}): FoldState {
  s.requests = {
    [`${R}|${T1}`]: {
      req_id: R, kind: 'go_first', ckind: 'claim_visible', from: { peer: P3, epoch: E3, seat: o.fromSeat ?? U1, agent: 'main' },
      to_holder: { peer: P2, epoch: E2, seat: T1 }, claim_ids: [X], path: 'src/a.ts', cs_id: `${U1}/2`, attempt: 1, origin: 'prompt',
      last_request_op: `${P3}/${E3}/9`, status: 'pending',
    } as Json,
  };
  s.record_count += 1;
  return s;
}
const reservationOp = (holder: { peer: string; seat: string }, reqId = R): ClaimOp => ({
  id: `${P2}/${E2}/12`, type: 'claim', claim_id: V, path: 'src/a.ts', anchor: LIVE, base_blob: BLOB, ranges: [[1, 4]], tombstones: [],
  granularity: 'block', label: { kind: 'function', qualname: 'f', simple: 'f', type: '', disc: '' }, regionSpec: 'rs-1', cs_id: `${holder.seat}/2`,
  holder: { ...holder, agent: 'main' }, reserved_for_req: reqId,
});
const W2: WriterId = { peer: P2, epoch: E2, seq: 20 };

test('reservationValid follows 02 §3.6 (R2-L11, PRO-19, T-PRO-03 reservation rows)', () => {
  const s = withRequest(stateWith({}));
  const answered = [{ reqId: R, kind: 'release' as const, writerPeer: P2 }];
  assert.equal(reservationValid(s, reservationOp({ peer: P3, seat: U1 }), W2, answered), true, 'valid: answer earlier in the commit, writer = to_holder peer, holder = from seat');
  assert.equal(reservationValid(s, reservationOp({ peer: P3, seat: U1 }), W2, []), false, 'the answer is missing');
  assert.equal(reservationValid(s, reservationOp({ peer: P3, seat: U1 }), W2, [{ reqId: R, kind: 'release', writerPeer: P3 }]), false, 'the answer was written by P3');
  assert.equal(reservationValid(s, reservationOp({ peer: P3, seat: U1 }), { peer: P1, epoch: E1, seq: 20 }, [{ reqId: R, kind: 'release', writerPeer: P1 }]), false,
    'the writer is not q\'s to_holder peer');
  assert.equal(reservationValid(s, reservationOp({ peer: P1, seat: S1 }), W2, answered), false, 'the holder is not q\'s from seat');
  const ended = withRequest(stateWith({}));
  ended.seats[`${P3}/${E3}/${U1}`] = { status: 'ended', permission_mode: 'default', ended_height: 70 };
  assert.equal(reservationValid(ended, reservationOp({ peer: P3, seat: U1 }), W2, answered), false, 'the from seat has ended');
  assert.equal(reservationValid(s, { ...reservationOp({ peer: P3, seat: U1 }), reserved_for_req: R1 }, W2, [{ reqId: R1, kind: 'release', writerPeer: P2 }]), false,
    'no request carries that req_id');
});

/** Inputs that list exactly the commit's own-path entry and answer no pair. */
const inputsOf = (path = 'src/a.ts'): ClaimFoldInputs => ({
  entries: new Map([[`${LIVE}:${path}`, { blob: BLOB as Oid, mode: '100644' }]]), lines: new Map(), anchors: new Map(), answers: [],
});
const draft = (writer: WriterId, lines: string[]): BoardDraft =>
  ({ liveCode: LIVE as Oid, writer, cs: [], protocol: PROTOCOL, opsLines: lines, checkpoint: null, heldIds: [] });
const lineOf = (v: Record<string, unknown>): string => canonicalJson(v as Json);

test('before Plan 6 every reservation-shaped claim op folds invalid (R4-06, OQ-21, 3Q-06, 2Q-04)', () => {
  const s = withRequest(stateWith({}));
  const answer = lineOf({ id: `${P2}/${E2}/11`, type: 'answer', req_id: R, to_seat: T1, verb: 'release', by: 'claude', reason_code: 'TEST_REASON' });
  const op = reservationOp({ peer: P3, seat: U1 });
  // The answer line comes first: Plan 6 gives `answer` its effect; until then it is an opaque no-op and the list
  // foldCommit hands reservationValid stays empty.
  const r = foldCommit(s, draft(W2, [answer, lineOf(op as unknown as Record<string, unknown>)]), P2, inputsOf());
  const own = r.ownRejections.find((x) => x.opId === op.id) as OwnClaimRejection | undefined;
  assert.ok(own !== undefined, 'the reservation op is an own rejection');
  assert.equal(own.claimReason, 'reservation');
  assert.equal(own.claimId, V);
  assert.equal(r.state.claims[V], undefined, 'no record');
  // T-PRO-03's "a reservation line before the answer line is invalid" holds for the same reason.
  const r2 = foldCommit(s, draft(W2, [lineOf({ ...(op as unknown as Record<string, unknown>), id: `${P2}/${E2}/11` }), lineOf({ id: `${P2}/${E2}/12`, type: 'answer', req_id: R, to_seat: T1, verb: 'release', by: 'claude', reason_code: 'TEST_REASON' })]), P2, inputsOf());
  assert.equal((r2.ownRejections.find((x) => x.opId === `${P2}/${E2}/11`) as OwnClaimRejection | undefined)?.claimReason, 'reservation');
});

test('staleClaims turns the (peer, epoch)\'s HELD claims STALE and ends grants to it (PRO-36 shape, R2-L07)', () => {
  const s = stateWith({
    [X]: rec(P2, E2, T1), [Y]: rec(P2, E2, T1, 'HELD', { ranges: [[10, 12]] }),
    [Z]: rec(P1, E1, S1, 'HELD', { path: 'src/z.ts', grant: grantTo(R1) }),
  });
  const t = staleClaims(s, P2, E2);
  for (const id of [X, Y]) {
    assert.equal(t.claims[id]!.state, 'STALE');
    assert.equal('terminal_height' in t.claims[id]!, false, 'terminal_height stays absent');
  }
  assert.equal(t.claims[Z]!.state, 'HELD');
  assert.equal(t.claims[Z]!.grant, undefined, 'the P1 claim granted to T1 loses its grant');
  // STALE never blocks: an overlapping P3 claim afterwards folds HELD (the stub answers overlap for any pair it is
  // asked, so a STALE record paired with the op would make it invalid; Z sits on another path).
  const c = { id: `${P3}/${E3}/12`, type: 'claim', claim_id: W, path: 'src/a.ts', anchor: LIVE, base_blob: BLOB, ranges: [[1, 4]], tombstones: [],
    granularity: 'block', label: { kind: 'function', qualname: 'f', simple: 'f', type: '', disc: '' }, regionSpec: 'rs-1', cs_id: `${U1}/2`,
    holder: { peer: P3, seat: U1, agent: 'main' } };
  const inputs: ClaimFoldInputs = { ...inputsOf(), answers: new Array(8).fill(true) as boolean[] };
  const r = foldCommit(t, draft({ peer: P3, epoch: E3, seq: 20 }, [lineOf(c)]), P3, inputs);
  assert.equal(r.state.claims[W]?.state, 'HELD', 'STALE claims never block');
});

test('endGrant ends exactly one grant by req_id (X-25)', () => {
  const s = stateWith({
    [X]: rec(P1, E1, S1, 'HELD', { grant: grantTo(R1) }),
    [Y]: rec(P1, E1, S2, 'HELD', { ranges: [[10, 12]], grant: grantTo(R1) }),
    [Z]: rec(P1, E1, S1, 'HELD', { ranges: [[20, 22]], grant: grantTo(R2) }),
  });
  const before = deep(s);
  const t = endGrant(s, R1, { kind: 'returned', reqId: R1 }, 80);
  assert.equal(t.claims[X]!.grant, undefined);
  assert.equal(t.claims[Y]!.grant, undefined);
  assert.deepEqual(t.claims[Z]!.grant, s.claims[Z]!.grant, 'Z keeps its grant');
  for (const id of [X, Y, Z]) assert.equal(t.claims[id]!.state, 'HELD');
  assert.equal(endGrant(s, '01HQZZZZZZZZZZZZZZZZZZZZZ9', { kind: 'returned', reqId: '01HQZZZZZZZZZZZZZZZZZZZZZ9' }, 80), s, 'an unknown req id changes nothing');
  assert.equal(deep(s), before, 's is not mutated');
});

test('releaseClaimsByAnswer releases the listed claims of the answering holder seat (02 §3.6 answer{release}, X-25)', () => {
  const s = stateWith({
    [X]: rec(P1, E1, S1, 'HELD', { grant: grantTo(R1) }), [Y]: rec(P1, E1, S1, 'STALE', { ranges: [[10, 12]] }),
    [W]: rec(P2, E2, T1, 'HELD', { ranges: [[20, 22]] }),
  });
  const t = releaseClaimsByAnswer(s, [X, Y, W], { peer: P1, epoch: E1, seat: S1 }, 90);
  for (const id of [X, Y]) {
    assert.equal(t.claims[id]!.state, 'RELEASED');
    assert.equal(t.claims[id]!.release_reason, 'answer');
    assert.equal(t.claims[id]!.terminal_height, 90);
    assert.equal(t.claims[id]!.grant, undefined, 'the grant ends (d)');
  }
  assert.deepEqual(t.claims[W], s.claims[W], 'W untouched');
  // The same as folding a release{answer} by P1 at height 90.
  const s89 = stateWith(structuredClone(s.claims));
  s89.height = 89;
  const r = foldCommit(s89, draft({ peer: P1, epoch: E1, seq: 30 }, [lineOf({ id: `${P1}/${E1}/20`, type: 'release', claim_ids: [X, Y, W], reason: 'answer' })]), P1, inputsOf());
  assert.equal(deep(r.state.claims), deep(t.claims));
});

test('releaseStaleClaims releases a (peer, epoch)\'s STALE claims (X-25, PRO-27)', () => {
  const OLD = 'e9'.repeat(16);
  const s = stateWith({
    [X]: rec(P2, E2, T1), [Y]: rec(P2, E2, T1, 'HELD', { ranges: [[10, 12]] }),
    [Z]: rec(P2, OLD, T1, 'HELD', { ranges: [[20, 22]] }), [W]: rec(P3, E3, U1, 'STALE', { ranges: [[30, 32]] }),
  });
  const stale = staleClaims(s, P2, E2);
  const t = releaseStaleClaims(stale, P2, E2, 95);
  for (const id of [X, Y]) {
    assert.equal(t.claims[id]!.state, 'RELEASED');
    assert.equal('release_reason' in t.claims[id]!, false, 'no release_reason, as a rejoin of an absent epoch');
    assert.equal(t.claims[id]!.terminal_height, 95);
  }
  assert.deepEqual(t.claims[Z], s.claims[Z], 'P2\'s HELD claim of another epoch untouched');
  assert.deepEqual(t.claims[W], s.claims[W], 'another peer\'s STALE claim untouched');
  // A later compaction treats them like any RELEASED claim: dropped at 512 heights after terminal_height 95 → at 768.
  const at = (h: number, st: FoldState): FoldState => {
    const p = structuredClone(st);
    p.height = h - 1;
    return foldCommit(p, draft({ peer: P1, epoch: E1, seq: 40 }, []), P1, inputsOf()).state;
  };
  const kept = at(512, t);
  assert.ok(kept.claims[X] !== undefined, 'kept at 512 (95 > 0)');
  const dropped = at(768, t);
  assert.equal(dropped.claims[X], undefined, 'dropped at 768 (95 ≤ 256)');
  assert.equal(dropped.claims[Y], undefined);
  assert.ok(dropped.claims[Z] !== undefined && dropped.claims[W] !== undefined, 'non-terminal records are never dropped');
});

test('the Plan 6 helpers are pure (X-25, R4-06; verify pass V-10, Plan 6\'s O-9)', () => {
  const s = stateWith({
    [X]: rec(P1, E1, S1, 'HELD', { grant: grantTo(R1) }), [Y]: rec(P2, E2, T1, 'HELD', { ranges: [[10, 12]] }),
    [Z]: rec(P2, E2, T1, 'STALE', { ranges: [[20, 22]] }),
  });
  const calls: Array<[string, (st: FoldState) => FoldState, (st: FoldState) => FoldState]> = [
    ['applyGrant', (st) => applyGrant(st, [Y], grantTo(R2, P3, E3, U1, `${U1}/2`)), (st) => applyGrant(st, [V], grantTo(R2))],
    ['endGrants', (st) => endGrants(st, { kind: 'released', claimId: X }), (st) => endGrants(st, { kind: 'released', claimId: Y })],
    ['endGrant', (st) => endGrant(st, R1, { kind: 'returned', reqId: R1 }, 80), (st) => endGrant(st, R2, { kind: 'returned', reqId: R2 }, 80)],
    ['staleClaims', (st) => staleClaims(st, P2, E2), (st) => staleClaims(st, P3, E3)],
    ['releaseClaimsByAnswer', (st) => releaseClaimsByAnswer(st, [X], { peer: P1, epoch: E1, seat: S1 }, 90), (st) => releaseClaimsByAnswer(st, [Y], { peer: P1, epoch: E1, seat: S1 }, 90)],
    ['releaseStaleClaims', (st) => releaseStaleClaims(st, P2, E2, 95), (st) => releaseStaleClaims(st, P3, E3, 95)],
  ];
  for (const [name, change, noop] of calls) {
    const copy = deep(s);
    const a = change(s);
    const b = change(s);
    assert.equal(deep(s), copy, `${name}: the input is unchanged`);
    assert.equal(deep(a), deep(b), `${name}: the same call twice gives deep-equal results`);
    assert.notEqual(a, s, `${name}: a new state`);
    for (const k of Object.keys(s) as Array<keyof FoldState>) {
      if (k !== 'claims') assert.equal(a[k], s[k], `${name}: ${k} is the same reference`);
    }
    assert.equal(noop(s), s, `${name}: a call that changes nothing returns the input itself`);
  }
});
