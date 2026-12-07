// Task 14 (Plan 4): the claim slots of the Outbox (X-26) — placed only filled, ids kept across rebuilds
// (PRO-09), slots omitted from meta.outbox (R4-31), pendingAllowed over initiating slots (R4-35), the
// PRO-45 rows (T-PRO-23) and the record-creating withhold at the 5,000-record cap (T-PRO-33, R4-30).
// Claim ids are lowercase base32, ^[a-z2-7]{16}$ (R4-24): the spec's "k1"/"k2" are spelled K1/K2 here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimCreatesRecord, initialFoldState, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import { parseOpId } from '../../src/board/ids.js';
import { OPS_MAX_BYTES, OPS_MAX_LINES, type ClaimLabel, type ClaimOp, type Op, type OpDraft } from '../../src/board/ops.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import { Outbox, type PushState, type SeqAllocator } from '../../src/board/outbox.js';

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };

const PEER = '0123456789abcdef0123456789abcdef';
const EPOCH = 'fedcba9876543210fedcba9876543210';
const SEAT = '00112233445566778899aabbccddeeff';
const OTHER = '1'.repeat(32);
const OID = 'a'.repeat(40);
const OID2 = 'c'.repeat(40);
const ULID = '01J9ZQ3C5X0000000000000000';
const SELF = { peer: PEER, epoch: EPOCH };
const ROOM = { maxOps: OPS_MAX_LINES, maxBytes: OPS_MAX_BYTES };
const ALL: readonly PushState[] = ['ok', 'frozen', 'incident', 'config_net', 'offline', 'nonretryable', 'version_proto', 'version_board_only'];
const PROTOCOL = genesisProtocol(12, 'rs-1');
const LABEL: ClaimLabel = { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' };

const K1 = 'kbbbbbbbbbbbbbbz';
const K2 = 'kbbbbbbbbbbbbbby';
const KNEW = 'aaaaaaaaaaaaaaaa';
const KHELD = 'bbbbbbbbbbbbbbbb';
const KREL = 'cccccccccccccccc';
const KGONE = 'dddddddddddddddd';
const KP1 = 'pppppppppppppppp';

/** meta.seq_next stand-in: hands out n, n+1, … and counts calls. */
class Counter implements SeqAllocator {
  calls = 0;
  constructor(public n: number) {}
  next(): number {
    this.calls += 1;
    return this.n++;
  }
}

const seqOf = (op: Op): number => (parseOpId(op.id) as { seq: number }).seq;
const claimIdOf = (op: Op): string => (op as unknown as { claim_id: string }).claim_id;

/** EMIT's fill for the slot of `id`; `o` overrides fields (a re-fill differs in anchor and ranges). */
const fillOf = (id: string, o: Partial<ClaimOp> = {}): Omit<ClaimOp, 'id'> => ({
  type: 'claim', claim_id: id, path: 'src/m.py', anchor: OID, base_blob: OID, ranges: [[5, 7]], tombstones: [],
  granularity: 'symbol', label: LABEL, regionSpec: 'rs-1', cs_id: `${SEAT}/1`,
  holder: { peer: PEER, seat: SEAT, agent: 'main' }, ...o,
});

const releaseDraft = (id: string): OpDraft => ({ type: 'release', claim_ids: [id], reason: 'explicit' });

/** A hand-built fold state carrying one claim record of `id` (HELD, or RELEASED at `terminal`). */
const stateWith = (id: string, state: 'HELD' | 'RELEASED', terminal = 4_990): FoldState => {
  const s = initialFoldState(PROTOCOL);
  const rec: ClaimRec = {
    path: 'src/m.py', anchor: OID, base_blob: OID, ranges: [[5, 7]], tombstones: [], granularity: 'symbol', label: LABEL,
    regionSpec: 'rs-1', cs_id: `${SEAT}/1`, holder: { peer: PEER, epoch: EPOCH, seat: SEAT, agent: 'main' },
    op_id: `${PEER}/${EPOCH}/5`, state,
  };
  if (state === 'RELEASED') rec.terminal_height = terminal;
  s.claims[id] = rec;
  return s;
};
const emptyState = (): FoldState => initialFoldState(PROTOCOL);

test('a claim slot is placed only when filled and keeps its op id across rebuilds', T10, () => {
  const alloc = new Counter(10);
  const box = new Outbox();
  box.addClaimSlot(K1);
  assert.deepEqual([...box.claimSlots()], [K1]);
  assert.deepEqual(box.take(['ok'], SELF, alloc, ROOM), [], 'unfilled: nothing is placed');
  assert.equal(alloc.calls, 0, 'an unfilled slot is not allocated a seq');

  box.fillClaim(K1, fillOf(K1, { anchor: OID }));
  const intent = box.take(['ok'], SELF, alloc, ROOM);
  assert.deepEqual(intent.map((o) => o.type), ['claim']);
  assert.equal(intent[0]!.id, `${PEER}/${EPOCH}/10`);
  assert.equal(claimIdOf(intent[0]!), K1);

  // A rebuild with new EMIT content: same id, new content (OQ-12, PRO-09).
  box.clearClaimFills();
  box.fillClaim(K1, fillOf(K1, { anchor: OID2, ranges: [[9, 11]] }));
  const rebuilt = box.take(['ok'], SELF, alloc, ROOM);
  assert.equal(rebuilt[0]!.id, `${PEER}/${EPOCH}/10`);
  assert.equal((rebuilt[0]! as unknown as { anchor: string }).anchor, OID2);
  assert.equal(alloc.calls, 1, 'the kept id is not re-allocated');

  // An intent with writer seq 12 lands without K1: the slot op is renumbered above it (PRO-09).
  box.landed(new Set<string>(), 12, new Counter(13), SELF);
  const next = box.take(['ok'], SELF, alloc, ROOM);
  assert.equal(next[0]!.id, `${PEER}/${EPOCH}/13`);
});

test('allocateClaimSlot gives an unfilled slot its op id now and keeps it', T10, () => {
  const alloc = new Counter(20);
  const box = new Outbox();
  box.addClaimSlot(K2);
  const id = box.allocateClaimSlot(K2, alloc, SELF);
  assert.equal(id, `${PEER}/${EPOCH}/20`);
  assert.equal(box.allocateClaimSlot(K2, alloc, SELF), id, 'idempotent');
  assert.deepEqual(box.take(['ok'], SELF, alloc, ROOM), [], 'an allocated unfilled slot is not placed');
  assert.deepEqual(box.filledClaimIds(), []);

  box.fillClaim(K2, fillOf(K2));
  const placed = box.take(['ok'], SELF, alloc, ROOM);
  assert.deepEqual(placed.map((o) => o.id), [id], 'the fill rides the allocated id');
  assert.equal(alloc.calls, 1);

  // A landing of writer seq 21 without K2 renumbers it like any allocated slot (R4-32).
  box.landed(new Set<string>(), 21, new Counter(22), SELF);
  assert.equal(box.take(['ok'], SELF, alloc, ROOM)[0]!.id, `${PEER}/${EPOCH}/22`);

  // Not persisted (R4-31): the journaled outbox has no slot and no id for K2.
  const round = Outbox.fromJson(box.toJson());
  assert.deepEqual(round.claimSlots(), []);
  assert.deepEqual(round.take(['ok'], SELF, new Counter(1), ROOM), []);
});

test('dropClaim unfills for the current intent only; removeClaimSlot forgets the slot', T10, () => {
  const alloc = new Counter(10);
  const box = new Outbox();
  box.addClaimSlot(K1);
  box.fillClaim(K1, fillOf(K1));
  assert.deepEqual(box.take(['ok'], SELF, alloc, ROOM).map((o) => o.id), [`${PEER}/${EPOCH}/10`]);

  box.dropClaim(K1);
  assert.deepEqual([...box.claimSlots()], [K1], 'the slot is kept');
  assert.deepEqual(box.take(['ok'], SELF, alloc, ROOM), [], 'unfilled: nothing is placed');

  box.fillClaim(K1, fillOf(K1, { anchor: OID2 }));
  assert.deepEqual(box.take(['ok'], SELF, alloc, ROOM).map((o) => o.id), [`${PEER}/${EPOCH}/10`], 'the refill keeps the old id');

  box.removeClaimSlot(K1);
  assert.deepEqual(box.claimSlots(), []);
  assert.deepEqual(box.take(['ok'], SELF, alloc, ROOM), []);
  assert.throws(() => box.fillClaim(K1, fillOf(K1)), RangeError, 'no slot, no fill');
});

test('toJson omits every claim slot', T10, () => {
  const box = new Outbox();
  box.add(releaseDraft(KP1));
  box.add({ type: 'request_status', req_id: ULID, to_holder: { seat: SEAT }, status: 'asked' } as unknown as OpDraft);
  box.add({ type: 'leave' });
  box.addClaimSlot(K1);
  box.allocateClaimSlot(K1, new Counter(30), SELF);
  box.addClaimSlot(K2);

  assert.equal(box.size, 3);
  const round = Outbox.fromJson(box.toJson());
  assert.equal(round.size, 3);
  assert.deepEqual(round.claimSlots(), []);
  assert.deepEqual(box.filledClaimIds(), []);
});

test('pendingAllowed counts only initiating slots and only where claims may leave', T10, () => {
  const box = new Outbox();
  box.addClaimSlot(K1);   // initiates (default): the seatEffectStep slot of a draft on a unit present in TIP
  assert.equal(box.pendingAllowed(['ok']), true);
  assert.equal(box.pendingAllowed(['frozen']), false);
  assert.equal(box.pendingAllowed(['version_board_only']), false);

  const box2 = new Outbox();
  box2.addClaimSlot(K1, { initiates: false });   // emitStep's build-time slot never initiates a push
  for (const s of ALL) assert.equal(box2.pendingAllowed([s]), false, `${s}: a non-initiating slot alone counts for nothing`);
});

test('T-PRO-23 claim and release rows', T10, () => {
  const box = new Outbox();
  box.addClaimSlot(K1);
  box.fillClaim(K1, fillOf(K1));
  box.add(releaseDraft(KP1));
  const rows: Array<[PushState, string[]]> = [
    ['ok', ['claim', 'release']],
    ['frozen', ['release']],
    ['version_board_only', ['release']],
    ['version_proto', []],
    ['incident', []],
    ['config_net', []],
    ['offline', []],
    ['nonretryable', []],
  ];
  for (const [state, expected] of rows) {
    assert.deepEqual(box.take([state], SELF, new Counter(1), ROOM).map((o) => o.type), expected, state);
  }
});

test('T-PRO-33: at 5,000 folded records a new claim id is withheld while re-anchors, re-claims and releases leave', T10, () => {
  // The withhold predicate the engine builds at the cap (publish.ts's withholdOf, test-side here): a filled
  // claim slot whose claim_id has no folded record is record-creating (R4-30, claimCreatesRecord).
  const fold = stateWith(KHELD, 'HELD');
  fold.record_count = 5_000;
  fold.claims[KREL] = stateWith(KREL, 'RELEASED').claims[KREL]!;   // non-compacted: RELEASED recently
  assert.equal(claimCreatesRecord(fold, KNEW), true);
  const withhold = (d: OpDraft): boolean => d.type === 'claim' && claimCreatesRecord(fold, String((d as { claim_id?: unknown }).claim_id ?? ''));

  const box = new Outbox();
  box.addClaimSlot(KNEW);
  box.fillClaim(KNEW, fillOf(KNEW, { path: 'src/new.py' }));   // a new claim id: no record → withheld
  box.addClaimSlot(KHELD, { initiates: false });
  box.fillClaim(KHELD, fillOf(KHELD, { anchor: OID2, ranges: [[6, 8]] }));   // re-anchor of a HELD record → placed
  box.addClaimSlot(KREL, { initiates: false });
  box.fillClaim(KREL, fillOf(KREL, { anchor: OID2, ranges: [[9, 10]] }));   // re-claim of a non-compacted RELEASED id → placed
  box.addClaimSlot(KGONE, { initiates: false });
  box.fillClaim(KGONE, fillOf(KGONE, { path: 'src/gone.py' }));   // a compacted id (no record) → withheld
  box.add(releaseDraft(KP1));                                     // a release is never record-creating → placed

  const ops = box.take(['ok'], SELF, new Counter(10), { ...ROOM, withhold });
  assert.deepEqual(ops.map((o) => o.type), ['claim', 'claim', 'release']);
  assert.deepEqual(ops.slice(0, 2).map(claimIdOf), [KHELD, KREL]);
  assert.equal(seqOf(ops[0]!), 10);
  assert.deepEqual(box.filledClaimIds(), [KNEW, KHELD, KREL, KGONE], 'the withheld slots stay filled for the next window');

  // Without the withhold (the episode ended) the withheld slots are placed too. The BOARD_FULL episode this
  // withholding opens needs the EngineCore: it is the plan's claimStates.test.ts T-PRO-33 episode cell (plan :2766),
  // not written yet — owed by F4-74 (carried in the F4 emit report); no test asserts the episode today.
  const after = box.take(['ok'], SELF, new Counter(30), ROOM);
  const ids = after.map(claimIdOf);
  assert.ok(ids.includes(KNEW) && ids.includes(KGONE), 'the withheld claims leave once the cap no longer applies');
});
