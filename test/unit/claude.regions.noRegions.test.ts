// Plan 5 Task 10: the Plan 4 port before Plan 4 binds (X-20, X-22, X-23; R5-01, P4X-01 stub): noRegions is Plan 4-shaped and empty, and
// foreignHeldOnPath (Plan 5-local, off the port) derives shell class (c)'s "a literal target holds a foreign HELD claim" from claimViewOf.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimLabelText, foreignHeldOnPath, noRegions, type RegionsPort } from '../../src/claude/daemon/regions.js';
import type { ViewClaimCopy, SeatEffectCopy } from '../../src/claude/daemon/claudeDaemon.js';
import type { Oid } from '../../src/git/oid.js';

const PEER = 'a'.repeat(32);
const S = '1'.repeat(32);
const T = '2'.repeat(32);
const OID = 'b'.repeat(40) as Oid;

const claim = (claimId: string, path: string, seat: string, kind: 'folded' | 'tentative', peer = PEER): ViewClaimCopy =>
  ({ claimId, path, holder: { peer, seat, epoch: 'e', agent: '' }, source: { kind } } as unknown as ViewClaimCopy);
const withView = (claims: ViewClaimCopy[]): RegionsPort => ({ ...noRegions, claimViewOf: () => claims });

test('noRegions: every value is Plan 4-shaped and empty', async () => {
  const p = await noRegions.predict({ seat: S, agent: '', tool: 'Edit', input: {}, path: 'src/a.ts', disk: 'unstable', viewBlob: null, turn: { origin: 'prompt', firstConfirmedInTurn: new Set() } });
  assert.deepEqual(p, { status: 'undecided', diskLines: [], hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false });
  const e: SeatEffectCopy = { seat: S, agent: '', csId: 'cs1', path: 'src/a.ts', pre: OID, post: { kind: 'disk', path: 'src/a.ts', oid: OID }, turn: { origin: 'prompt', firstConfirmedInTurn: new Set() } };
  const c = await noRegions.seatEffect(e);
  assert.equal(c.status, 'confirmed');
  assert.deepEqual([c.touches, c.drafts], [[], []]);
  assert.deepEqual(c.notOwnContained, c.hunksInBase, 'every hunk is not-own-contained');
  assert.deepEqual(noRegions.releaseClaims({ peer: PEER, seat: S }, 'explicit', ['C1']), { drafts: [], refused: [{ claimId: 'C1', why: 'not_own' }] });
  assert.deepEqual(noRegions.releaseClaims({ peer: PEER, seat: S }, 'seat_end', 'all'), { drafts: [], refused: [] });
  assert.equal(noRegions.claimView(), null);
  assert.deepEqual(noRegions.claimViewOf({ peer: PEER, seat: S }), []);
  const ranges = [[1, 3], [7, 9]] as const;
  assert.equal(await noRegions.mapRanges(OID, OID, ranges, 'local'), ranges);
  assert.equal(noRegions.verifiedLabel('C1', OID), null);
  assert.equal(claimLabelText(null), '?');
  assert.deepEqual(await noRegions.claimNotes('C1'), []);
  assert.equal(foreignHeldOnPath(noRegions, { peer: PEER, seat: S }, 'src/a.ts'), false);
  // Type-level: the port has exactly the X-20 members (the deleted names do not exist).
  type Members = keyof RegionsPort;
  const exact: Record<Members, true> = { predict: true, seatEffect: true, claimView: true, claimViewOf: true, mapRanges: true, verifiedLabel: true, claimNotes: true, releaseClaims: true };
  assert.deepEqual(Object.keys(noRegions).sort(), Object.keys(exact).sort());
  // @ts-expect-error X-20 deleted name
  void noRegions.recordTentative;
  // @ts-expect-error X-20 deleted name
  void noRegions.discardTentative;
  // @ts-expect-error X-20 deleted name
  void noRegions.confirm;
  // @ts-expect-error X-20 deleted name
  void noRegions.computeClaims;
});

test('foreignHeldOnPath: true only for a HELD (folded) claim on the path held by another seat key', () => {
  const reader = { peer: PEER, seat: S };
  assert.equal(foreignHeldOnPath(withView([claim('C1', 'src/a.py', T, 'folded')]), reader, 'src/a.py'), true, 'another seat of this peer is foreign');
  assert.equal(foreignHeldOnPath(withView([claim('C1', 'src/a.py', S, 'folded', 'f'.repeat(32))]), reader, 'src/a.py'), true, 'the same seat id of another peer is foreign');
  assert.equal(foreignHeldOnPath(withView([claim('C1', 'src/a.py', S, 'folded')]), reader, 'src/a.py'), false, 'the seat\'s own claim');
  assert.equal(foreignHeldOnPath(withView([claim('C1', 'src/a.py', T, 'tentative')]), reader, 'src/a.py'), false, 'a TENTATIVE claim is not HELD');
  assert.equal(foreignHeldOnPath(withView([claim('C1', 'src/b.py', T, 'folded')]), reader, 'src/a.py'), false, 'another path');
});
