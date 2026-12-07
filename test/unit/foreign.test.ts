// The gate's foreignness tests (Plan 4 Task 12; plan lines 2529–2532; 04-regions §3.7 REG-19): the three
// foreignness bullets — every attributed seat is the holder's seat (agents of one seat are one seat, CCI-30),
// another seat on the same PC is foreign, hunks attributed only to this peer's `human` never make a claim of this
// daemon foreign — and M21's per-PC form replacing the rule wholesale (11-testing §3.9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isForeign } from '../../src/claims/gate.js';
import type { SeatKey, ViewClaim } from '../../src/claims/types.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid } from '../../src/git/oid.js';
import type { Label } from '../../src/regions/types.js';

const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const LABEL: Label = { kind: 'function', qualname: 'compute_total', simple: 'compute_total', type: 'fn', disc: '' };

const vc = (holder: SeatKey): ViewClaim => ({
  claimId: 'x', path: 'p.py', holder: { ...holder, epoch: 'ep-2', agent: 'main' }, granularity: 'symbol',
  label: LABEL, regionSpec: 'rs-1', csId: 'cs-x',
  source: { kind: 'folded', anchor: parseOid('a'.repeat(40)), anchorBlob: null, ranges: [[10, 20]], tombstones: [] },
  order: { tier: 0, a: 1, b: 0 }, grant: null, reservedForReq: null,
});
const host = (self: PeerId, perPc = false): { readonly self: PeerId; readonly flags: { readonly perPcForeignness: boolean } } =>
  ({ self, flags: { perPcForeignness: perPc } });

test('REG-19 bullet 1: a claim is not foreign when every attributed seat is its holder seat (agents of one seat are one seat, CCI-30)', () => {
  const c = vc({ peer: P2, seat: '2' });
  assert.equal(isForeign(c, [{ peer: P2, seat: '2' }], host(P1)), false);
  assert.equal(isForeign(c, [{ peer: P2, seat: '2' }, { peer: P2, seat: '2' }], host(P1)), false, 'duplicate agents of one seat');
  assert.equal(isForeign(c, [{ peer: P2, seat: '3' }], host(P1)), true, 'another seat of the holder peer is foreign');
});

test('REG-19 bullet 2: another seat on the same PC is foreign, and no attribution is foreign (the human pseudo-seat of another daemon)', () => {
  const c = vc({ peer: P2, seat: '2' });
  assert.equal(isForeign(c, [{ peer: P2, seat: '2' }, { peer: P2, seat: '3' }], host(P1)), true, 'one foreign seat makes the hunk foreign');
  assert.equal(isForeign(vc({ peer: P1, seat: '1' }), [], host(P1)), true, 'no attribution is the human pseudo-seat of another daemon');
});

test("REG-19 bullet 3: hunks attributed only to this peer's `human` never make a claim of this daemon foreign; they do not excuse another daemon's claim", () => {
  const own = vc({ peer: P1, seat: '1' });
  assert.equal(isForeign(own, [{ peer: P1, seat: 'human' }], host(P1)), false);
  assert.equal(isForeign(own, [{ peer: P1, seat: 'human' }, { peer: P1, seat: '1' }], host(P1)), true, 'the exception needs only-human hunks');
  const other = vc({ peer: P2, seat: '2' });
  assert.equal(isForeign(other, [{ peer: P1, seat: 'human' }], host(P1)), true, "another daemon's claim stays foreign");
});

test('M21 (perPcForeignness): foreignness is tested per peer instead of per seat, replacing the human exception wholesale (11 §3.9)', () => {
  const c = vc({ peer: P2, seat: '2' });
  assert.equal(isForeign(c, [{ peer: P2, seat: '9' }], host(P1, true)), false, 'same peer, different seat: not foreign under M21');
  assert.equal(isForeign(c, [{ peer: P2, seat: '9' }], host(P1)), true, 'the per-seat form keeps it foreign');
  const otherHuman = vc({ peer: P2, seat: '2' });
  assert.equal(isForeign(otherHuman, [{ peer: P2, seat: 'human' }], host(P1, true)), false, "M21 admits another PC's human edit into its own claim");
  assert.equal(isForeign(otherHuman, [{ peer: P2, seat: 'human' }], host(P1)), true, 'the per-seat form blocks it (the exception needs self)');
});
