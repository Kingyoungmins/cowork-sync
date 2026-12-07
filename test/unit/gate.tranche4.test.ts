// F4-58 (a): Plan 4 Task 17 tranche 4 (6747777e) widened REG-19's human exception in isForeign from "exactly one
// attributed seat, this peer's human" to "every attributed seat is this peer's human". 04-regions §3.7 (REG-19):
// "for hunks attributed only to this peer's `human`, claims held by any seat of this same daemon are not foreign" —
// "only", not "one": a hunk attributed to this peer's human through several entries (two human CSs of one
// publication group, e.g. the daemon's own delta beside a mid-turn capture, under an attribution that lists each CS's
// seat) is still a human-only hunk. This cell pins the widened form; reverting the change fails it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isForeign } from '../../src/claims/gate.js';
import type { SeatKey, ViewClaim } from '../../src/claims/types.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid } from '../../src/git/oid.js';

const P1 = 'p1' as PeerId;
const P2 = 'p2' as PeerId;
const S1 = 'a'.repeat(32);

const vc = (holder: SeatKey): ViewClaim => ({
  claimId: 'x', path: 'p.py', holder: { ...holder, epoch: 'ep-1', agent: 'main' }, granularity: 'symbol',
  label: { kind: 'function', qualname: 'f', simple: 'f', type: 'fn', disc: '' }, regionSpec: 'rs-1', csId: 'cs-x',
  source: { kind: 'folded', anchor: parseOid('a'.repeat(40)), anchorBlob: null, ranges: [[10, 20]], tombstones: [] },
  order: { tier: 0, a: 1, b: 0 }, grant: null, reservedForReq: null,
});
const host = { self: P1, flags: { perPcForeignness: false } };

test("F4-58 (a) REG-19: a hunk attributed only to this peer's human — through two entries — never makes a claim of this daemon foreign", () => {
  const own = vc({ peer: P1, seat: S1 });
  const human: SeatKey = { peer: P1, seat: 'human' };
  assert.equal(isForeign(own, [human], host), false, 'one entry (the pre-tranche-4 form)');
  assert.equal(isForeign(own, [human, human], host), false, 'two human entries of one group: still human-only');
  // The exception stays narrow: a non-human entry, another peer's human or another daemon's claim stay foreign.
  assert.equal(isForeign(own, [human, { peer: P1, seat: 'b'.repeat(32) }], host), true, 'a sibling seat entry makes it foreign');
  assert.equal(isForeign(own, [human, { peer: P2, seat: 'human' }], host), true, "another peer's human is not this peer's human");
  assert.equal(isForeign(vc({ peer: P2, seat: '2' }), [human, human], host), true, "another daemon's claim stays foreign");
  assert.equal(isForeign(own, [human, human], { self: P1, flags: { perPcForeignness: true } }), false, 'M21: same peer, not foreign either way');
});
