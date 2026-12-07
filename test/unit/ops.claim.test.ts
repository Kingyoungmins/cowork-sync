// The typed claim/release ops (Plan 4 Task 8; R4-24, R4-25): the parser rows (exact fields, validId('claim'),
// validLabel, the absent-path form, the release reasons) and the malformed lines around them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import { parseOpLine, isAbsentPathForm, CLAIM_RELEASE_REASONS, type ClaimOp, type Op } from '../../src/board/ops.js';
import { validId, validLabel } from '../../src/sec/validators.js';

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };

const PEER = '0123456789abcdef0123456789abcdef';
const EPOCH = 'fedcba9876543210fedcba9876543210';
const SEAT = '00112233445566778899aabbccddeeff';
const OID_A = 'a'.repeat(40);
const OID_B = 'b'.repeat(40);
const line = (v: Record<string, unknown>): string => canonicalJson(v as Json);

const claimObj = (o: Record<string, unknown> = {}): Record<string, Json> => ({
  id: `${PEER}/${EPOCH}/6`, type: 'claim', claim_id: 'abcdefghij234567', path: 'src/a.ts', anchor: OID_A, base_blob: OID_B,
  ranges: [[1, 4], [9, 12]], tombstones: [], granularity: 'symbol',
  label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' }, regionSpec: 'rs-1', cs_id: `${SEAT}/3`,
  holder: { peer: PEER, seat: SEAT, agent: 'main' }, ...o,
} as Record<string, Json>);

const releaseObj = (o: Record<string, unknown> = {}): Record<string, Json> => ({
  id: `${PEER}/${EPOCH}/7`, type: 'release', claim_ids: ['fedcba234567abcd'], reason: 'explicit', ...o,
} as Record<string, Json>);

const tomb = (anchor: string, r: Array<[number, number]>): { anchor: string; ranges: Array<[number, number]> } => ({ anchor, ranges: r });

test('the typed claim op parses to exactly its glossary §7 fields and re-serializes byte-identically', T10, () => {
  const obj = claimObj();
  const text = line(obj);
  const op = parseOpLine(text);
  assert.ok(op !== null, 'parses');
  assert.equal(op.type, 'claim');
  assert.deepEqual(op, obj);
  assert.equal(canonicalJson(op as unknown as Json), text);
  assert.equal((op as ClaimOp).reserved_for_req, undefined);

  // The optional reservation rides when present and is dropped when absent (R4-25).
  const reserved = parseOpLine(line(claimObj({ reserved_for_req: '01ARZ3NDEKTSV4RRFFQ69G5FAV' })));
  assert.equal((reserved as ClaimOp).reserved_for_req, '01ARZ3NDEKTSV4RRFFQ69G5FAV');

  // Unknown fields are dropped (a typed op): no field smuggling (PRO-05/INV-REG-COORD).
  const extended = parseOpLine(`${text.slice(0, -1)},"zz_future":[2,{"b":1,"a":0}],"blobs":{"x":"${OID_A}"}}`);
  assert.ok(extended !== null);
  assert.deepEqual(extended, obj, 'unknown fields dropped');
  assert.ok(!canonicalJson(extended as unknown as Json).includes('zz_future'));
});

test('validId claim / validLabel boundaries; every release reason parses; the absent-path form is exact', T10, () => {
  // The id: RFC 4648 base32, lowercase, unpadded, 16 characters (R4-24).
  for (const good of ['abcdefghij234567', 'fedcba234567abcd', 'abcdefghijklmnop', 'zzzzzzzzzzzzzzzz']) {
    assert.ok(validId('claim', good), good);
    assert.ok(parseOpLine(line(claimObj({ claim_id: good }))) !== null, good);
  }
  for (const bad of ['ABCDEFGHIJKLMNOP', '0123456789abcdef', 'abcdefghij23456', 'abcdefghij2345677', 'abcdefghij234569', 'abcdefghij23456 1', '']) {
    assert.ok(!validId('claim', bad), bad);
    assert.equal(parseOpLine(line(claimObj({ claim_id: bad }))), null, bad);
  }

  // Label: five string fields; a field failing validLabel still parses and is kept verbatim — validLabel fails only at
  // render (plan Task 8 ops.claim row `label.qualname: 'a b'` (parses); SEC-35, R4-24, REG-34). The shape is checked.
  for (const bad of ['a b', 'fn (bad)', 'x\u202e']) {
    assert.ok(!validLabel(bad), bad);
    const lbl = { kind: 'function', qualname: bad, simple: 'a', type: 'fn', disc: '' };
    const op = parseOpLine(line(claimObj({ label: lbl })));
    assert.ok(op !== null, `a label failing validLabel parses (${JSON.stringify(bad)})`);
    assert.deepEqual((op as ClaimOp).label, lbl, 'kept verbatim');
  }
  assert.equal(parseOpLine(line(claimObj({ label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn' } }))), null, 'a label without disc');
  assert.equal(parseOpLine(line(claimObj({ label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: 0 } }))), null, 'disc: 0');
  assert.ok(parseOpLine(line(claimObj({ label: { kind: '', qualname: '', simple: '', type: '', disc: '' } }))) !== null, 'all-empty label parses');

  // The six release reasons, in the set and parsing; 'superseded' is not one (R4-25/R2-L05).
  assert.deepEqual([...CLAIM_RELEASE_REASONS].sort(), ['answer', 'explicit', 'reservation_transfer', 'save', 'seat_end', 'stop']);
  for (const reason of ['explicit', 'answer', 'save', 'seat_end', 'stop', 'reservation_transfer']) {
    assert.ok(parseOpLine(line(releaseObj({ reason }))) !== null, reason);
  }
  for (const bad of ['superseded', 'EXPLICIT', '', 'stale', 'transfer']) {
    assert.equal(parseOpLine(line(releaseObj({ reason: bad }))), null, bad);
  }

  // The absent-path form: base_blob null, ranges [], ≥ 1 tombstone (R4-25, R1-089).
  const absent: ClaimOp = parseOpLine(line(claimObj({ base_blob: null, ranges: [], tombstones: [tomb(OID_A, [[1, 2]])] }))) as ClaimOp;
  assert.ok(absent !== null && isAbsentPathForm(absent));
  for (const bad of [
    claimObj({ base_blob: null, ranges: [], tombstones: [] }),
    claimObj({ base_blob: null, ranges: [[1, 2]], tombstones: [tomb(OID_A, [[1, 2]])] }),
  ]) assert.equal(parseOpLine(line(bad)), null, JSON.stringify(bad).slice(0, 80));

  // ranges: sorted, disjoint, rows within lines (≥ 1); a tombstone anchor is an oid.
  assert.equal(parseOpLine(line(claimObj({ ranges: [[9, 12], [1, 4]] }))), null, 'unsorted ranges');
  assert.equal(parseOpLine(line(claimObj({ ranges: [[1, 4], [3, 6]] }))), null, 'overlapping ranges');
  assert.ok(parseOpLine(line(claimObj({ ranges: [] }))) !== null, 'empty ranges without base_blob null are not the absent-path form but parse');
  assert.equal(parseOpLine(line(claimObj({ ranges: [[0, 2]] }))), null, 'line 0');
  assert.equal(parseOpLine(line(claimObj({ ranges: [[2, 1]] }))), null, 'an inverted row');
  assert.equal(parseOpLine(line(claimObj({ tombstones: [tomb('zz', [[1, 2]])] }))), null, 'a tombstone anchor must be an oid');

  // granularities and holder; a cs_id failing validId('cs', ·) is malformed (SEC-35).
  for (const g of ['symbol', 'block', 'file']) assert.ok(parseOpLine(line(claimObj({ granularity: g }))) !== null, g);
  for (const g of ['char', 'SYMBOL', '']) assert.equal(parseOpLine(line(claimObj({ granularity: g }))), null, g);
  assert.equal(parseOpLine(line(claimObj({ cs_id: `${SEAT}/human/x` }))), null, 'cs_id');
  assert.equal(parseOpLine(line(claimObj({ holder: { peer: PEER, seat: SEAT } }))), null, 'holder without agent');
  assert.equal(parseOpLine(line(claimObj({ reserved_for_req: 'not-a-ulid' }))), null, 'reserved_for_req');
});

test('release parses to exactly its fields; every listed claim id is a valid claim id, [] included', T10, () => {
  const obj = releaseObj();
  const text = line(obj);
  const op = parseOpLine(text);
  assert.ok(op !== null);
  assert.deepEqual(op, obj);
  assert.equal(canonicalJson(op as unknown as Json), text);

  // `claim_ids: []` parses (plan Task 8 ops.claim row; it folds as a no-op, 02 §3.3 release row).
  assert.deepEqual(parseOpLine(line(releaseObj({ claim_ids: [] }))), releaseObj({ claim_ids: [] }), 'no ids parses');
  assert.equal(parseOpLine(line(releaseObj({ claim_ids: ['abcdefghij234569'] }))), null, 'a malformed id in the list');
  assert.equal(parseOpLine(line(releaseObj({ claim_ids: 'abcdefghijklmnop' }))), null, 'ids not an array');
  const three = parseOpLine(line(releaseObj({ claim_ids: ['abcdefghij234567', 'fedcba234567abcd', 'zzzzzzzzzzzzzzzz'] })));
  assert.deepEqual((three as { claim_ids: string[] }).claim_ids, ['abcdefghij234567', 'fedcba234567abcd', 'zzzzzzzzzzzzzzzz']);
  assert.deepEqual(parseOpLine(line(releaseObj({ extra: 1 }))), obj, 'unknown fields dropped on a typed op');
});
