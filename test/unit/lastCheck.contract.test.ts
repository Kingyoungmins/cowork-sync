// test/unit/lastCheck.contract.test.ts — Plan 5 Task 13: Plan 5's view of Plan 3's memory-only last_check store (X-05,
// X-06; glossary §29.8). The store's own behaviour tests are Plan 3 Task 10's (test/unit/lastCheck.test.ts); this file pins
// only what Plan 5 relies on and stops the task when it differs. The makeEngines form of "one instance reused across
// iterations, absent from the cs cache and the state commit" is the pre-release gate; here a bare ChangeSets stands in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LastCheckStore, type LastCheck, type LastCheckKind, type SkipReason } from '../../src/holds/lastCheck.js';
import type { SkipReason as Plan5SkipReason } from '../../src/claude/daemon/editCheckpoints.js';
import { ChangeSets, serializeCsTable } from '../../src/holds/changesets.js';
import { VirtualClock } from '../sim/vclock.js';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const is = <T extends true>(_: T): void => undefined;

test('Plan 3\'s store has the X-05 shape and one instance per ChangeSets', () => {
  is<Equal<LastCheckKind, 'fail' | 'conflict' | 'incomplete' | 'stale' | 'skipped'>>(true);
  is<Equal<SkipReason, 'shrink' | 'slow_read' | 'base_moved' | 'batch'>>(true);
  is<Equal<Plan5SkipReason, SkipReason>>(true);
  is<Equal<keyof LastCheck, 'edit_n' | 'kind' | 'check' | 'path' | 'line' | 'skip' | 'more'>>(true);
  const members = Object.getOwnPropertyNames(LastCheckStore.prototype).filter((m) => m !== 'constructor').sort();
  assert.deepEqual(members, ['clearCs', 'get', 'noteCandidate', 'pass', 'passedFor', 'record', 'recordFor', 'sharedFor']);
  const cs = new ChangeSets('0123456789abcdef0123456789abcdef', new VirtualClock());
  const store = cs.lastCheck;
  store.record('s1/4', { edit_n: 1, kind: 'fail', check: 1, more: 0 });
  cs.signal({ kind: 'effect', seat: '1'.repeat(32), agent: null, toolUseId: 'toolu_1', paths: ['src/a.py'], turnOrigin: 'prompt' });
  assert.equal(cs.lastCheck, store, 'one instance, reused');
  const table = serializeCsTable(cs.table()).toString('utf8');
  assert.ok(!table.includes('last_check') && !table.includes('edit_n'), 'absent from CsTable');
  assert.equal(JSON.stringify(store), '{}', 'nothing of it serializes');
});

test('noteCandidate and recordFor map cand_seq to edit_n for Plan 5\'s skips', () => {
  const store = new LastCheckStore();
  store.noteCandidate('s1/4', 7, 5);
  store.recordFor('s1/4', 7, { kind: 'skipped', skip: 'slow_read', more: 0 });
  assert.deepEqual(store.get('s1/4'), { edit_n: 5, kind: 'skipped', skip: 'slow_read', more: 0 });
  store.recordFor('s1/4', 99, { kind: 'skipped', skip: 'base_moved', more: 0 });
  assert.deepEqual(store.get('s1/4'), { edit_n: 5, kind: 'skipped', skip: 'slow_read', more: 0 }, 'a cand_seq never noted changes nothing');
});
