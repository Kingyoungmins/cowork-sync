// test/unit/claude.readSets.test.ts — Plan 5 Task 12: ReadSets (CCI-21, CCI-43 item 1), ViewBlobs (06 §2) and the
// late-slot queue (F05-08).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReadSets, ViewBlobs, LateSlotQueue, withLateQueue } from '../../src/claude/daemon/post.js';
import type { DiskSnapshot } from '../../src/claude/daemon/hookRead.js';
import type { CarrierItem } from '../../src/claude/daemon/carriers.js';

test('ReadSets: full reads by instant, ranged reads with ± 20 lines of slack, the apply instant into a read set', () => {
  let now = 10;
  const rs = new ReadSets(() => now);
  rs.recordFull('s', 'a.ts');
  now = 20;
  rs.recordFull('s', 'b.ts');
  assert.deepEqual([...rs.fullReadSet('s')].sort(), ['a.ts', 'b.ts']);
  assert.deepEqual([...rs.fullReadSet('s', 15)], ['b.ts']);
  rs.recordRange('s', 'c.ts', [100, 149]);
  assert.equal(rs.overlaps('s', 'c.ts', [169, 175]), true);
  assert.equal(rs.overlaps('s', 'c.ts', [170, 175]), false);
  assert.equal(rs.overlaps('s', 'c.ts', [60, 80]), true);
  assert.equal(rs.overlaps('s', 'c.ts', [60, 79]), false);
  assert.equal(rs.overlaps('s', 'a.ts', [5_000, 5_001]), true, 'a full read overlaps every row');
  assert.equal(rs.overlaps('t', 'c.ts', [100, 100]), false, 'per seat');
  assert.equal(rs.lastApplyInto('s'), null);
  now = 30;
  rs.noteApplied(['z.ts']);
  assert.equal(rs.lastApplyInto('s'), null);
  rs.noteApplied(['c.ts']);
  assert.equal(rs.lastApplyInto('s'), 30);
  rs.clearSeat('s');
  assert.equal(rs.fullReadSet('s').size, 0);
  assert.equal(rs.overlaps('s', 'c.ts', [100, 100]), false);
});

test('ViewBlobs: one reference per (seat, path); a replaced, cleared or seat-cleared view returns its reference', () => {
  const dropped: string[] = [];
  const v = new ViewBlobs((s) => { dropped.push(s.oid as string); });
  const snap = (oid: string): DiskSnapshot => ({ path: 'p', oid: oid as never, bytes: null, spill: null, size: 0 });
  v.set('s', 'p', snap('o1'));
  v.set('s', 'p', snap('o2'));
  assert.deepEqual(dropped, ['o1']);
  assert.equal(v.get('s', 'p')!.oid, 'o2');
  v.clear('s', 'p');
  assert.equal(v.get('s', 'p'), null);
  v.set('s', 'q', snap('o3'));
  v.set('t', 'q', snap('o4'));
  v.clearSeat('s');
  assert.deepEqual(dropped, ['o1', 'o2', 'o3']);
  assert.equal(v.get('t', 'q')!.oid, 'o4');
});

test('PostToolUse(Read) late slot items ride the next PostToolUse of the same turn; still undelivered at that turn\'s Stop → dropped', () => {
  let turn = 'p1';
  const q = new LateSlotQueue(() => turn);
  const item: CarrierItem = { code: 'CLAIM_AHEAD', params: { n: 1, file: 'a.ts' }, eventId: null, family: 'note', mandatory: false, slot: 'attribution', tier: 0 };
  const port = withLateQueue({ postExtra: () => null }, q);
  assert.equal(port.postExtra('s', null, 600, []), null);
  q.push('s', null, item);                                   // the item arrived 300 ms late
  assert.equal(port.postExtra('s', 'a1', 600, []), null, 'another agent of the seat does not take it');
  assert.equal(port.postExtra('s', null, 600, []), item, 'the next PostToolUse of the same turn carries it');
  assert.equal(port.postExtra('s', null, 600, []), null, 'once');
  q.push('s', null, item);
  turn = 'p2';                                               // the turn's Stop passed
  assert.equal(port.postExtra('s', null, 600, []), null, 'dropped');
  q.push('s', null, item);
  q.dropTurn('s');
  assert.equal(port.postExtra('s', null, 600, []), null);
  const own = withLateQueue({ postExtra: () => item }, new LateSlotQueue());
  assert.equal(own.postExtra('s', null, 600, []), item, "the port's own answer when nothing is queued");
});
