// test/unit/changesets.editCandidates.test.ts — Plan 5 Task 13 fix round 1: the ChangeSets side of edit checkpoints (X-18, additive).
// Skip 5 is an apply (HLD-41) on a candidate path between the trigger and the check, counted by the per-path apply generation
// (noteApplied, applyGens); a CS's own publish is no base move. A candidate cleared by its CS's closing capture is reported
// (takeCleared → ('dropped', null)); every green or tool signal before one capture is answered (takeCaptures). A ChangeSets on a
// VirtualClock; the captures use a real clone (git is never mocked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { EngineCore } from '../../src/engine/core.js';
import { queueSignal } from '../../src/engine/csStep.js';
import type { Oid, OidOrAbsent } from '../../src/git/oid.js';
import type { TreeEntry } from '../../src/git/repo.js';
import { ChangeSets, type RebaseChange } from '../../src/holds/changesets.js';
import type { CsSignal } from '../../src/holds/signals.js';
import { makeRepoFixture } from '../helpers/repoFixture.js';
import { VirtualClock } from '../sim/vclock.js';

const T10 = { timeout: 10 * 60_000 };
const PEER = '0123456789abcdef0123456789abcdef';
const S = 'a'.repeat(32);
const CS = `${S}/1`;
const te = (path: string, oid: string): TreeEntry => ({ path, mode: '100644', oid: oid as Oid });
const applied = (path: string): RebaseChange => ({ path, aOld: te(path, '1'.repeat(40)), aNew: te(path, '2'.repeat(40)), written: 'clean', sDiskBefore: null, writtenEntry: null });
let tool = 0;
const effect = (paths: readonly string[]): CsSignal => ({ kind: 'effect', seat: S, agent: null, toolUseId: `toolu_${++tool}`, paths, turnOrigin: 'prompt' });
const edit = (n: number, paths: readonly string[], o: { expect?: Record<string, OidOrAbsent>; aGen?: Record<string, number> } = {}): CsSignal =>
  ({ kind: 'checkpoint', seat: S, source: 'edit', candSeq: n, paths, ...o });
const NONE = new Map<string, TreeEntry>();

test('queueSignal records the apply generation at the signal; an apply on a candidate path makes the candidate base_moved', () => {
  const cs = new ChangeSets(PEER, new VirtualClock());
  const core = { cs } as unknown as EngineCore;
  queueSignal(core, effect(['src/a.py', 'src/b.py']));
  queueSignal(core, edit(1, ['src/a.py', 'src/b.py']));
  cs.noteApplied([applied('src/other.py')]);
  assert.equal(cs.verifyCandidate(CS, 1, NONE, NONE), 'ok', 'an apply off the candidate paths is no base move');
  cs.noteApplied([applied('src/b.py')]);
  assert.equal(cs.verifyCandidate(CS, 1, NONE, NONE), 'base_moved');
  assert.deepEqual(cs.pendingCandidates(), [], 'the stale candidate is dropped');
});

test('a change of A that is no apply (this CS\'s own publish) never makes a candidate base_moved', () => {
  const cs = new ChangeSets(PEER, new VirtualClock());
  const core = { cs } as unknown as EngineCore;
  queueSignal(core, effect(['src/a.py']));
  queueSignal(core, edit(1, ['src/a.py']));
  const aAfterOwnPublish = new Map([['src/a.py', te('src/a.py', '9'.repeat(40))]]);
  assert.equal(cs.verifyCandidate(CS, 1, NONE, aAfterOwnPublish), 'ok');
});

test('the generation the trigger took (aGen) wins: an apply between the trigger and the signal is base_moved', () => {
  const cs = new ChangeSets(PEER, new VirtualClock());
  cs.signal(effect(['src/a.py']));
  const atTrigger = cs.applyGens(['src/a.py']);
  cs.noteApplied([applied('src/a.py')]);
  cs.signal(edit(1, ['src/a.py'], { aGen: atTrigger }));
  assert.equal(cs.verifyCandidate(CS, 1, NONE, NONE), 'base_moved');
  cs.signal(edit(2, ['src/a.py'], { aGen: cs.applyGens(['src/a.py']) }));
  assert.equal(cs.verifyCandidate(CS, 2, NONE, NONE), 'ok');
});

async function fixture(label: string) {
  const f = await makeRepoFixture(label);
  const dir = join(f.paths.coworkDir, 'tmp');
  await mkdir(dir, { recursive: true });
  const disk = new Map<string, TreeEntry>([['src/a.py', { path: 'src/a.py', mode: '100644', oid: await f.repo.hashBytes(Buffer.from('a = 1\n', 'utf8'), true) }]]);
  return { f, scratch: join(dir, 'cs.index'), disk };
}

test('a pending edit candidate cleared by its CS\'s closing capture is reported (takeCleared, the engine\'s (dropped, null))', T10, async () => {
  const r = await fixture('cs-edit-cleared');
  const cs = new ChangeSets(PEER, new VirtualClock());
  cs.signal(effect(['src/a.py']));
  cs.signal(edit(1, ['src/a.py']));
  cs.signal({ kind: 'stop', seat: S });
  const cap = await cs.capture(r.f.repo, r.disk, new Map(), r.scratch, new Set(), []);
  assert.ok(cap !== null);
  assert.deepEqual(cs.takeCleared(), [{ csId: CS, candSeq: 1 }]);
  assert.deepEqual(cs.takeCleared(), [], 'reported once');
});

test('every green or tool signal before one capture is answered by it, each against its own expect', T10, async () => {
  const r = await fixture('cs-edit-sigs');
  const cs = new ChangeSets(PEER, new VirtualClock());
  const oid = r.disk.get('src/a.py')!.oid;
  cs.signal(effect(['src/a.py']));
  cs.signal({ kind: 'checkpoint', seat: S, source: 'green', candSeq: 1, paths: ['src/a.py'], expect: { 'src/a.py': oid } });
  cs.signal({ kind: 'checkpoint', seat: S, source: 'tool', candSeq: 2, paths: ['src/a.py'], expect: { 'src/a.py': '3'.repeat(40) as OidOrAbsent } });
  await cs.capture(r.f.repo, r.disk, new Map(), r.scratch, new Set(), []);
  assert.deepEqual(cs.takeCaptures(), [{ csId: CS, candSeq: 1, late: false, expected: true }, { csId: CS, candSeq: 2, late: true, expected: true }]);
});
