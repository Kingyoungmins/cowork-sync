// The edit check unit tests (Plan 4 Task 10; 04-regions §3.20): the pure parts — sortEntries (R4-08), pathChecks
// (checks 1 and 4) and interfaceEntries (checks 2–3 from an InterfaceResult) — and editCheck's orchestration over a
// unit RegionService (regionUnitService: inlineWorkers, SnapshotStore only, a VirtualClock, the repo never called;
// TST-03). The properties live in editCheck.prop.test.ts; the checked-in corpus (Task 2's T-REG-28 fixtures, engine
// merges included) in test/integration/editCheck.corpus.test.ts over the real port binding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Oid } from '../../src/git/oid.js';
import type { TreeEntry } from '../../src/git/repo.js';
import { realFs } from '../../src/ports/fs.js';
import { clockBudgets, testBudgetInjector } from '../../src/regions/budgets.js';
import type { RegionWorkers } from '../../src/regions/pool.js';
import { inlineWorkers } from '../../src/regions/worker/inline.js';
import { testRegionRuntime } from '../helpers/regionRuntime.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';
import { makeRepoFixture, type RepoFixture } from '../helpers/repoFixture.js';
import { editCheck } from '../../src/regions/editCheckService.js';
import { interfaceEntries, pathChecks, sortEntries, type EditCheckEntry, type EditCheckInput, type EditCheckReason, type MergedPath } from '../../src/regions/editCheck.js';
import type { Finding, InterfaceResult } from '../../src/regions/interface.js';
import type { BlobRef, RegionTable, Ranges, TableOrNone, TreeView } from '../../src/regions/types.js';

const T = { timeout: 5 * 60_000 };
const SKIP = new Set<1 | 2 | 3 | 4>();

const view = (u: UnitService, files: Record<string, Buffer>): TreeView => {
  const overlay = new Map<string, BlobRef | 'ABSENT'>();
  for (const [p, b] of Object.entries(files)) overlay.set(p, u.snap(p, b));
  return u.s.view(null, overlay);
};
const firstRef = (v: TreeView): BlobRef => [...v.overlay.values()][0] as BlobRef;
const refOf = (v: TreeView, p: string): BlobRef => v.overlay.get(p) as BlobRef;

// ---- sortEntries (R4-08/R4-42) ----------------------------------------------------------------------------------------------------

test('sortEntries orders by (check ?? 9, path, line ?? 0, reason) and keeps every entry', () => {
  const e = (check: 1 | 2 | 3 | 4 | undefined, path: string, line?: number, reason: EditCheckReason = 'new_error_node'): EditCheckEntry =>
    (check === undefined ? { path, reason } : { check, path, reason, ...(line === undefined ? {} : { line }) });
  const out = sortEntries([e(2, 'a'), e(undefined, 'z'), e(1, 'b', 5), e(3, 'a'), e(1, 'B', 1), e(1, 'b', undefined, 'undecodable'), e(1, 'b', 3)]);
  assert.deepEqual(out, [e(1, 'B', 1), e(1, 'b', undefined, 'undecodable'), e(1, 'b', 3), e(1, 'b', 5), e(2, 'a'), e(3, 'a'), e(undefined, 'z')]);
});

// ---- pathChecks (checks 1 and 4) --------------------------------------------------------------------------------------------------

/** A minimal class-4 table standing in for a real one (pathChecks reads errorSpans, errorCount and labelCounts only). */
const fakeTable = (labelCounts: Record<string, number>, errorCount = 0, errorSpans: Ranges = []): RegionTable =>
  ({ grammar: 'python', regionSpec: 'test', decodable: true, lineCount: 0, units: [], imports: null, errorSpans, errorCount, labelCounts }) as unknown as RegionTable;
const noTable = (reason: 'conflict_markers' | 'binary'): TableOrNone => ({ kind: 'NO_TABLE', reason, lineCount: null });

test('pathChecks check 1: a new error span outside the TIP image carries the first such row', () => {
  const m = fakeTable({}, 2, [[5, 5], [7, 7]]);
  assert.deepEqual(
    pathChecks('a.py', { tip: fakeTable({}, 1, [[3, 3]]), r: null, m }, { tip: 10, m: 6 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [{ check: 1, path: 'a.py', reason: 'new_error_node', line: 5 }],
  );
  // A span inside TIP's image is excluded; the first one outside is the line (M has one more span than TIP).
  assert.deepEqual(
    pathChecks('a.py', { tip: fakeTable({}, 1, [[5, 5]]), r: null, m }, { tip: 10, m: 6 }, { tip: true, m: true }, [[5, 5]], 'checkpoint', SKIP),
    [{ check: 1, path: 'a.py', reason: 'new_error_node', line: 7 }],
  );
  // No new error when the counts are equal, and skip 1 drops the check.
  assert.deepEqual(pathChecks('a.py', { tip: fakeTable({}, 2), r: null, m: fakeTable({}, 2) }, { tip: 10, m: 6 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP), []);
  assert.deepEqual(pathChecks('a.py', { tip: fakeTable({}, 1), r: null, m }, { tip: 10, m: 6 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', new Set([1] as const)), []);
});

test('pathChecks check 1: conflict-marker and undecodable M report the reason without a line', () => {
  assert.deepEqual(
    pathChecks('a.py', { tip: fakeTable({}), r: null, m: noTable('conflict_markers') }, { tip: 10, m: 8 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [{ check: 1, path: 'a.py', reason: 'conflict_markers' }],
  );
  assert.deepEqual(
    pathChecks('a.py', { tip: fakeTable({}), r: null, m: noTable('binary') }, { tip: 10, m: 8 }, { tip: true, m: false }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [{ check: 1, path: 'a.py', reason: 'undecodable' }],
  );
  // TIP[p] itself undecodable: no undecodable entry (form (c) needs TIP decodable).
  assert.deepEqual(
    pathChecks('a.py', { tip: fakeTable({}), r: null, m: noTable('binary') }, { tip: 10, m: 8 }, { tip: false, m: false }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [],
  );
  // F4-41 (04-regions.md:541, REG-36): form (c) is "a grammar path whose TIP[p] decodes as UTF-8 and whose M[p] does
  // not" — a path absent from TIP (tip null) and a grammarless path never fail it, whatever the decode flags say.
  assert.deepEqual(
    pathChecks('a.py', { tip: null, r: noTable('binary'), m: noTable('binary') }, { tip: 0, m: 8 }, { tip: true, m: false }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [],
  );
  assert.deepEqual(
    pathChecks('notes.md', { tip: noTable('binary'), r: null, m: noTable('binary') }, { tip: 10, m: 8 }, { tip: true, m: false }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [],
  );
});

test('editCheck check 1 form (c): new binary or non-UTF-8 files and grammarless paths pass checks 1–3 (F4-41, REG-36)', T, async () => {
  const u = await unitService();
  try {
    const cp949 = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x0a, 0xb0, 0xa1, 0x0a]);                       // "한글\n가\n" in cp949
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);  // a PNG header (NUL bytes: binary)
    const notesTip = Buffer.from('# notes\n\nsome prose\n', 'utf8');
    const notesM = Buffer.concat([Buffer.from('# notes\n\nsome prose ', 'utf8'), Buffer.from([0xff]), Buffer.from('\n', 'utf8')]);
    const run = async (p: string, tip: Buffer | null, m: Buffer): Promise<unknown> => {
      const A = view(u, tip === null ? {} : { [p]: tip });
      const R = view(u, { [p]: m });
      const ref = refOf(R, p);
      const res = await editCheck(u.s, {
        A, R, TIP: A,
        cs: { csId: 'c', paths: [p], merged: new Map<string, MergedPath>([[p, { kind: 'blob', ref }]]), candidate: new Map([[p, ref]]) },
        mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
      });
      return { pass: res.pass, failed: res.failed, incomplete: res.incomplete };
    };
    const ok = { pass: true, failed: [], incomplete: false };
    assert.deepEqual(await run('img.png', null, png), ok, 'a new binary file');
    assert.deepEqual(await run('ko.txt', null, cp949), ok, 'a new cp949 text file');
    assert.deepEqual(await run('ko.py', null, cp949), ok, 'a new cp949 file on a grammar path (TIP[p] absent: nothing decoded before)');
    assert.deepEqual(await run('notes.md', notesTip, notesM), ok, 'a UTF-8 grammarless file gaining 0xFF');
    // the grammar-path form (c) still fails: TIP[p] UTF-8, M[p] not
    const pyTip = Buffer.from('def a():\n    return 1\n', 'utf8');
    const pyM = Buffer.concat([Buffer.from('def a():\n    # caf', 'utf8'), Buffer.from([0xe9]), Buffer.from('\n    return 1\n', 'utf8')]);
    assert.deepEqual(await run('x.py', pyTip, pyM), { pass: false, failed: [{ check: 1, path: 'x.py', reason: 'undecodable' }], incomplete: false });
  } finally {
    await u.close();
  }
});

test('pathChecks check 4: a label over max(TIP, R) fails, the size part only in checkpoint mode', () => {
  const label = (kind: string, n: number): Record<string, number> => ({ [`${kind}\u{0}a.py\u{0}f`]: n });
  assert.deepEqual(
    pathChecks('a.py', { tip: fakeTable(label('function', 1)), r: fakeTable(label('function', 0)), m: fakeTable(label('function', 2)) }, { tip: 10, m: 12 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [{ check: 4, path: 'a.py', reason: 'label_count' }],
  );
  // F4-50: two label keys over their caps in one file are ONE label_count entry for the path (an entry names the path
  // and the reason only, so a second identical entry says nothing more).
  const two = { [`function\u{0}a.py\u{0}f`]: 2, [`function\u{0}a.py\u{0}g`]: 2 };
  assert.deepEqual(
    pathChecks('a.py', { tip: fakeTable({}), r: fakeTable({}), m: fakeTable(two) }, { tip: 10, m: 12 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [{ check: 4, path: 'a.py', reason: 'label_count' }],
  );
  // Capped by TIP's or R's count: no entry.
  assert.deepEqual(
    pathChecks('a.py', { tip: fakeTable(label('function', 2)), r: fakeTable(label('function', 0)), m: fakeTable(label('function', 2)) }, { tip: 10, m: 12 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP),
    [],
  );
  // The size part: TIP non-empty in checkpoint mode; deleted / emptied / under 50 % / exactly 50 % and over.
  const clean = { tip: fakeTable({}), r: null, m: fakeTable({}) };
  assert.deepEqual(pathChecks('p.py', { tip: null, r: null, m: null }, { tip: 1_000, m: null }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP), [{ check: 4, path: 'p.py', reason: 'deleted' }]);
  assert.deepEqual(pathChecks('p.py', clean, { tip: 1_000, m: 0 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP), [{ check: 4, path: 'p.py', reason: 'emptied' }]);
  assert.deepEqual(pathChecks('p.py', clean, { tip: 1_000, m: 499 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP), [{ check: 4, path: 'p.py', reason: 'shrink' }]);
  assert.deepEqual(pathChecks('p.py', clean, { tip: 1_000, m: 500 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP), []);
  // predict mode and a TIP size of 0 never fail on size.
  assert.deepEqual(pathChecks('p.py', clean, { tip: 1_000, m: 0 }, { tip: true, m: true }, 'WHOLE_FILE', 'predict', SKIP), []);
  assert.deepEqual(pathChecks('p.py', clean, { tip: 0, m: 0 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', SKIP), []);
});

// ---- interfaceEntries (checks 2 and 3, R4-70) --------------------------------------------------------------------------------------

const result = (over: Partial<InterfaceResult> = {}): InterfaceResult => ({
  breaking: [], incompatibleCallers: [], orphanCalls: [], unresolvedImports: [], notes: [], incomplete: false,
  incompleteBudget: null, symbolDelta: { added: [], signatureChanged: [] }, referencedNames: { identifiers: [], imports: [] }, ...over,
});
const finding = (path: string, name = 'f', removal = false, line = 3): Finding => ({ path, line, name, removal });

test('interfaceEntries routes findings: non-removal calls and orphan calls to 2, removal callers and imports to 3', () => {
  const r = result({
    incompatibleCallers: [finding('a.py', 'foo', false), finding('b.py', 'bar', true)],
    orphanCalls: [finding('c.py', 'baz')],
    unresolvedImports: [finding('d.py', 'qux', true)],
  });
  const got = interfaceEntries(r, SKIP);
  // the emit order follows the InterfaceResult's loops; the contract is the entries themselves (editCheck re-sorts)
  assert.deepEqual(sortEntries(got), [
    { check: 2, path: 'a.py', reason: 'incompatible_caller', line: 3 },
    { check: 2, path: 'c.py', reason: 'orphan_call', line: 3 },
    { check: 3, path: 'b.py', reason: 'removed_name_called', line: 3 },
    { check: 3, path: 'd.py', reason: 'unresolved_import', line: 3 },
  ]);
  assert.deepEqual(interfaceEntries(r, new Set([2] as const)).map((e) => e.check), [3, 3]);
  assert.deepEqual(interfaceEntries(r, new Set([3] as const)).map((e) => e.check), [2, 2]);
});

// ---- the orchestration over a unit RegionService -----------------------------------------------------------------------------------

test('editCheck: an empty CS passes', T, async () => {
  const u = await unitService();
  try {
    assert.deepEqual(
      await editCheck(u.s, { A: view(u, {}), R: view(u, {}), TIP: view(u, {}), cs: { csId: 'c', paths: [], merged: new Map(), candidate: new Map() }, mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP }),
      { pass: true, failed: [], incomplete: false, elapsedMs: 0 },
    );
  } finally {
    await u.close();
  }
});

test('editCheck classifies no_snapshot / no_merge / merge_conflict without a check number, sorted first (R4-08)', T, async () => {
  const u = await unitService();
  try {
    const A = view(u, { 'a.py': Buffer.from('def f():\n    return 1\n') });
    const R = view(u, { 'a.py': Buffer.from('def f():\n    return 2\n'), 'b.py': Buffer.from('x = 1\n'), 'c.py': Buffer.from('y = 2\n') });
    const cs = {
      csId: 'c', paths: ['a.py', 'b.py', 'c.py'],
      merged: new Map<string, MergedPath>([['a.py', { kind: 'conflicted' } as MergedPath], ['b.py', { kind: 'blob', ref: refOf(R, 'b.py') } as MergedPath], ['c.py', { kind: 'not_supplied' } as MergedPath]]),
      candidate: new Map<string, BlobRef | 'ABSENT' | 'unavailable'>([['a.py', 'unavailable'], ['b.py', refOf(R, 'b.py')]]),
    };
    const res = await editCheck(u.s, { A, R, TIP: A, cs, mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
    // a.py unavailable → no_snapshot; c.py not supplied → no_merge; b.py ready (M = R) and clean → no entry.
    assert.deepEqual(res.failed, [{ path: 'a.py', reason: 'no_snapshot' }, { path: 'c.py', reason: 'no_merge' }]);
  } finally {
    await u.close();
  }
});

test('editCheck: M = R with TIP = A runs the checks; the size part follows the mode, computeLine false drops lines (D1)', T, async () => {
  const u = await unitService();
  try {
    const aBytes = 'def f():\n    return 1\n\ndef g():\n    return 2\n';
    const A = view(u, { 'a.py': Buffer.from(aBytes) });
    const R = view(u, { 'a.py': Buffer.from('def f():\n    return 1\n') });   // halves the file: check 4 shrink
    const rRef = firstRef(R);
    const base = { A, R, TIP: A, mode: 'checkpoint' as const, epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP };
    const cs = (m: MergedPath): { csId: string; paths: string[]; merged: Map<string, MergedPath>; candidate: Map<string, BlobRef | 'ABSENT'> } =>
      ({ csId: 'c', paths: ['a.py'], merged: new Map([['a.py', m]]), candidate: new Map([['a.py', rRef]]) });
    const shrink = await editCheck(u.s, { ...base, cs: cs({ kind: 'blob', ref: rRef }) });
    assert.deepEqual(shrink.failed.map((e) => [e.check, e.reason]), [[4, 'shrink']]);
    assert.equal(shrink.incomplete, false);
    // predict mode: no size part.
    assert.deepEqual((await editCheck(u.s, { ...base, mode: 'predict', cs: cs({ kind: 'blob', ref: rRef }) })).failed, []);
    // D1: computeLine false leaves the same verdict shape with no line anywhere (display data only).
    // The broken file is also under 50 % of TIP's stored size, so check 4 shrink rides along — both entries expected.
    const broken = view(u, { 'a.py': Buffer.from('def f(:\n') });
    const withLine = await editCheck(u.s, { ...base, R: broken, cs: cs({ kind: 'blob', ref: firstRef(broken) }) });
    const noLine = await editCheck(u.s, { ...base, R: broken, cs: cs({ kind: 'blob', ref: firstRef(broken) }), computeLine: false });
    assert.deepEqual(withLine.failed.map((e) => [e.check, e.reason]), [[1, 'new_error_node'], [4, 'shrink']]);
    assert.notEqual(withLine.failed[0]?.line, undefined);
    assert.deepEqual(noLine.failed.map((e) => [e.check, e.path, e.reason, e.line === undefined ? 'no-line' : 'line']),
      withLine.failed.map((e) => [e.check, e.path, e.reason, 'no-line']));
    // A growth passes outright.
    const R2 = view(u, { 'a.py': Buffer.from(`${aBytes}# tail\n`) });
    const pass = await editCheck(u.s, {
      ...base, R: R2, cs: { csId: 'c', paths: ['a.py'], merged: new Map([['a.py', { kind: 'blob', ref: firstRef(R2) }]]), candidate: new Map([['a.py', firstRef(R2)]]) },
    });
    assert.deepEqual(pass, { pass: true, failed: [], incomplete: false, elapsedMs: pass.elapsedMs });
  } finally {
    await u.close();
  }
});

test('editCheck: the conflict-marker M reports check 1 with the first marker row (ENG-41 e, REG-01 helper)', T, async () => {
  const u = await unitService();
  try {
    const A = view(u, { 'a.py': Buffer.from('def f():\n    return 1\n') });
    const M = Buffer.from('def f():\n<<<<<<< HEAD\n    return 2\n=======\n    return 3\n>>>>>>> other\n');
    const R = view(u, { 'a.py': M });
    const res = await editCheck(u.s, {
      A, R, TIP: A,
      cs: { csId: 'c', paths: ['a.py'], merged: new Map<string, MergedPath>([['a.py', { kind: 'blob', ref: firstRef(R) }]]), candidate: new Map([['a.py', firstRef(R)]]) },
      mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
    });
    assert.deepEqual(res.failed, [{ check: 1, path: 'a.py', reason: 'conflict_markers', line: 2 }]);
  } finally {
    await u.close();
  }
});

test('editCheck: an injected edit_check expiry abandons the job (no entries, incomplete); MISMATCH abandons with entries dropped', T, async () => {
  const inject = testBudgetInjector();
  inject.expire('edit_check', 1);
  const u = await unitService({ inject });
  try {
    const A = view(u, { 'a.py': Buffer.from('def f():\n    return 1\n') });
    const R = view(u, { 'a.py': Buffer.from('def f():\n    return 2\n') });
    const res = await editCheck(u.s, {
      A, R, TIP: A,
      cs: { csId: 'c', paths: ['a.py'], merged: new Map<string, MergedPath>([['a.py', { kind: 'blob', ref: firstRef(R) }]]), candidate: new Map([['a.py', firstRef(R)]]) },
      mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
    });
    // F4-47: the abandoned job is the one overrun (X-30's EDIT_CHECK_OVERRUN is written for it alone)
    assert.deepEqual(res, { pass: false, failed: [], incomplete: true, elapsedMs: res.elapsedMs, overrun: true });
  } finally {
    await u.close();
  }
  // R4-41's EDIT_CHECK_INPUT_MISMATCH (round 1, SPEC M-1): the job is abandoned with its entries dropped, but it is not the
  // 1× deadline stop, so no `overrun` (the port writes no EDIT_CHECK_OVERRUN for it)
  const u2 = await unitService();
  try {
    const A = view(u2, { 'a.py': Buffer.from('def f():\n    return 1\n'), 'b.py': Buffer.from('x = 1\n') });
    const R = view(u2, { 'a.py': Buffer.from('def f():\n    return 2\n'), 'b.py': Buffer.from('x = 2\n') });
    const other = u2.snap('a.py', Buffer.from('def f():\n    return 3\n'));   // not R[p]: TIP = A ⇒ M = R is contradicted
    const res = await editCheck(u2.s, {
      A, R, TIP: A,
      cs: {
        csId: 'c', paths: ['a.py', 'b.py'],
        merged: new Map<string, MergedPath>([['a.py', { kind: 'blob', ref: other }], ['b.py', { kind: 'blob', ref: refOf(R, 'b.py') }]]),
        candidate: new Map([['a.py', refOf(R, 'a.py')], ['b.py', refOf(R, 'b.py')]]),
      },
      mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
    });
    assert.deepEqual(res, { pass: false, failed: [], incomplete: true, elapsedMs: res.elapsedMs });
  } finally {
    await u2.close();
  }
});

/** The orphan-call module of round 1 (the ROBUST probe's P1/P2 input): R's g() calls f(1, 2) where f takes one parameter. */
const ORPHAN_A = 'def f(a):\n    return a\n\n\ndef g():\n    return 1\n';
const ORPHAN_R = 'def f(a):\n    return a\n\n\ndef g():\n    return f(1, 2)\n';
async function orphanRun(u: UnitService): Promise<Awaited<ReturnType<typeof editCheck>>> {
  const A = view(u, { 'm.py': Buffer.from(ORPHAN_A) });
  const R = view(u, { 'm.py': Buffer.from(ORPHAN_R) });
  const ref = refOf(R, 'm.py');
  return editCheck(u.s, {
    A, R, TIP: A,
    cs: { csId: 'c', paths: ['m.py'], merged: new Map<string, MergedPath>([['m.py', { kind: 'blob', ref }]]), candidate: new Map([['m.py', ref]]) },
    mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
  });
}

test('a map overrun on the csRows hunks never drops the path: the orphan call still fails check 2 (round 1, ROBUST I-2; REG-31 "never no conflict")', T, async () => {
  const plain = await unitService();
  try {
    assert.deepEqual((await orphanRun(plain)).failed, [{ check: 2, path: 'm.py', reason: 'orphan_call', line: 6 }], 'the baseline fails check 2');
  } finally {
    await plain.close();
  }
  const inject = testBudgetInjector();
  inject.expire('map', 50);   // every hunks/map job of the call overruns: the csRows rows and the image degrade to WHOLE_FILE
  const u = await unitService({ inject });
  try {
    const res = await orphanRun(u);
    assert.equal(res.incomplete, false, JSON.stringify(res));
    assert.deepEqual(res.failed, [{ check: 2, path: 'm.py', reason: 'orphan_call', line: 6 }], 'WHOLE_FILE rows are "the CS wrote every row", never "none"');
  } finally {
    await u.close();
  }
});

test('the edit check’s own 1× deadline expiring inside the interface check is the overrun: failed [], overrun true (round 1, ROBUST I-1; X-30)', T, async () => {
  const runtime = await testRegionRuntime();
  const inner = await inlineWorkers(runtime);
  let clock: UnitService['clock'] | null = null;
  let armed = true;
  const workers = {
    run: (job: { kind: string }, prio: Parameters<RegionWorkers['run']>[1], d: Parameters<RegionWorkers['run']>[2]): Promise<unknown> => {
      // the first 'sites' job of the interface check (step 4) takes 600 ms of the edit check's 500 ms budget
      if (armed && job.kind === 'sites' && clock !== null) { clock.advance(600); armed = false; }
      return inner.run(job as never, prio, d);
    },
    availability: () => inner.availability(),
    close: async () => undefined,
  } as unknown as RegionWorkers;
  const u = await unitService({ workers });
  clock = u.clock;
  try {
    const res = await orphanRun(u);
    assert.equal(armed, false, 'the sites job ran');
    assert.deepEqual(res, { pass: false, failed: [], incomplete: true, elapsedMs: res.elapsedMs, overrun: true });
  } finally {
    await u.close();
    await inner.close();
  }
});

test('NO_TABLE{budget} or a missing object on a grammar path makes the result incomplete; neither raises REGION_BUDGET (F4-43, REG-31 exception, REG-36)', T, async () => {
  // plan Task 10 :2373 with a recording onBudget (in production onBudget is raiseRegionCode('REGION_BUDGET'))
  const inject = testBudgetInjector();
  const f = await makeRepoFixture('ec-budget');
  const u = await unitService({ inject, repo: f.repo });
  const budgetCalls: Array<[string, string]> = [];
  (u.s.deps as { onBudget: (p: string, b: string) => void }).onBudget = (p, b) => { budgetCalls.push([p, b]); };
  try {
    const pricingA = Buffer.from("CURRENCY = 'EUR'\n\n\ndef compute_price(qty, unit):\n    return qty * unit\n", 'utf8');
    const pricingR = Buffer.from("CURRENCY = 'EUR'\n\n\ndef compute_price(qty, unit):\n    return qty * unit * 1\n", 'utf8');
    const cs = (ref: BlobRef): { csId: string; paths: string[]; merged: Map<string, MergedPath>; candidate: Map<string, BlobRef> } =>
      ({ csId: 'c', paths: ['pricing.py'], merged: new Map<string, MergedPath>([['pricing.py', { kind: 'blob', ref }]]), candidate: new Map([['pricing.py', ref]]) });
    // a parse overrun on pricing.py: every parse deadline of this call starts expired
    inject.expire('parse', 10);
    const A = view(u, { 'pricing.py': pricingA });
    const R = view(u, { 'pricing.py': pricingR });
    const parsed = await editCheck(u.s, { A, R, TIP: A, cs: cs(refOf(R, 'pricing.py')), mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
    assert.equal(parsed.incomplete, true, JSON.stringify(parsed));
    assert.equal(parsed.pass, false);
    assert.deepEqual(budgetCalls, [], 'a parse overrun inside the edit check raises no REGION_BUDGET');
    // a map overrun (the csRows hunks) degrades to WHOLE_FILE and raises nothing either (a fresh injector: the parse
    // expiries above are not all spent)
    const injMap = testBudgetInjector();
    (u.s.deps as { budgets: unknown }).budgets = clockBudgets(u.clock, injMap);
    injMap.expire('map', 10);
    const Am = view(u, { 'pricing.py': Buffer.from(`${pricingA.toString('utf8')}\n\ndef fmt(x):\n    return x\n`, 'utf8') });
    const Rm = view(u, { 'pricing.py': Buffer.from(`${pricingR.toString('utf8')}\n\ndef fmt(x):\n    return x\n`, 'utf8') });
    const mapped = await editCheck(u.s, { A: Am, R: Rm, TIP: Am, cs: cs(refOf(Rm, 'pricing.py')), mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
    assert.deepEqual({ pass: mapped.pass, failed: mapped.failed, incomplete: mapped.incomplete }, { pass: true, failed: [], incomplete: false });
    assert.deepEqual(budgetCalls, [], 'a map overrun inside the edit check raises no REGION_BUDGET');
    (u.s.deps as { budgets: unknown }).budgets = clockBudgets(u.clock, testBudgetInjector());
    // a TIP blob removed from the object store (TIP ≠ A, so M is the test's): incomplete, no REGION_BUDGET
    const aOid = await f.repo.hashBytes(pricingA, true);
    const rOid = await f.repo.hashBytes(pricingR, true);
    const ghost = await f.repo.hashBytes(Buffer.from(`${pricingA.toString('utf8')}# tip\n`, 'utf8'), true);
    await realFs.rmrf(join(f.paths.gitDir, 'objects', ghost.slice(0, 2), ghost.slice(2)));
    const ov = (oid: Oid): TreeView => u.s.view(null, new Map<string, BlobRef | 'ABSENT'>([['pricing.py', oid]]));
    const missing = await editCheck(u.s, { A: ov(aOid), R: ov(rOid), TIP: ov(ghost), cs: cs(rOid), mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
    assert.equal(missing.incomplete, true, JSON.stringify(missing));
    assert.equal(missing.pass, false);
    assert.deepEqual(budgetCalls, [], 'a missing object raises no REGION_BUDGET');
  } finally {
    await u.close();
    await f.cleanup();
  }
});

test('checked paths are the CS’s LIVE paths with R[p] ≠ A[p]: only they get tables and entries (a counting RegionWorkers, R2-E03)', T, async () => {
  const runtime = await testRegionRuntime();
  const inner = await inlineWorkers(runtime);
  const tableJobs: string[] = [];
  const counting = {
    run: (job: { kind: string; bytes?: Buffer }, prio: Parameters<RegionWorkers['run']>[1], d: Parameters<RegionWorkers['run']>[2]): Promise<unknown> => {
      if (job.kind === 'table' && job.bytes !== undefined) tableJobs.push(job.bytes.toString('utf8'));
      return inner.run(job as never, prio, d);
    },
    availability: () => inner.availability(),
    close: async () => undefined,
  } as unknown as RegionWorkers;
  const u = await unitService({ workers: counting });
  try {
    const pricingA = "CURRENCY = 'EUR'\n\n\ndef compute_price(qty, unit):\n    return qty * unit\n";
    const pricingR = "CURRENCY = 'EUR'\n\n\ndef compute_price(qty, unit):\n    return qty * unit * 1\n";
    const orders = 'from pricing import compute_price\n\n\ndef checkout(qty):\n    return compute_price(qty, 2)\n';
    // pricing.py changed; orders.py is in cs.paths with R = A; .gitignore is excluded by the caller (not LIVE), so it is not in cs.paths
    const A = view(u, { 'pricing.py': Buffer.from(pricingA), 'orders.py': Buffer.from(orders), '.gitignore': Buffer.from('dist/\n') });
    const R = u.s.view(null, new Map<string, BlobRef | 'ABSENT'>([
      ['pricing.py', u.snap('pricing.py', Buffer.from(pricingR))], ['orders.py', refOf(A, 'orders.py')], ['.gitignore', u.snap('.gitignore', Buffer.from('x\n'))],
    ]));
    const rRef = refOf(R, 'pricing.py');
    const res = await editCheck(u.s, {
      A, R, TIP: A,
      cs: { csId: 'c', paths: ['orders.py', 'pricing.py'], merged: new Map<string, MergedPath>([['pricing.py', { kind: 'blob', ref: rRef }], ['orders.py', { kind: 'blob', ref: refOf(A, 'orders.py') }]]), candidate: new Map([['pricing.py', rRef]]) },
      mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
    });
    assert.deepEqual(res, { pass: true, failed: [], incomplete: false, elapsedMs: res.elapsedMs });
    assert.ok(tableJobs.length > 0, 'pricing.py was parsed');
    assert.ok(tableJobs.every((b) => b === pricingA || b === pricingR), `only pricing.py's sides were parsed: ${JSON.stringify(tableJobs)}`);
  } finally {
    await u.close();
    await inner.close();
  }
});

/** The multi-entry CS of plan Task 10 :2375 over a stored A and TIP; R's overlay, cs.merged and cs.candidate are stored oids
 *  ('stored') or DiskSnapshotIds of the same bytes ('memory', the in-memory M' of 04 §8 Q9). */
async function multiEntry(f: RepoFixture, u: UnitService, overlay: 'stored' | 'memory'): Promise<{ A: TreeView; R: TreeView; TIP: TreeView; cs: EditCheckInput['cs'] }> {
  const py = (rows: readonly string[]): Buffer => Buffer.from(`${rows.join('\n')}\n`);
  // PRICE (plan Task 7 Notes): pricing.py is 107 bytes; deleting rows 4–5 leaves 55 (four blank rows stay) — above half, so no shrink.
  const pricingA = py(["CURRENCY = 'EUR'", '', '', 'def compute_price(qty, unit):', '    return qty * unit', '', '', 'def fmt(x):', "    return f'{x:.2f}'"]);
  const pricingR = py(["CURRENCY = 'EUR'", '', '', '', '', 'def fmt(x):', "    return f'{x:.2f}'"]);
  assert.equal(pricingA.length, 107);
  assert.equal(pricingR.length, 55);
  const orders = py(['from pricing import compute_price', '', '', 'def checkout(qty):', '    return compute_price(qty, 2)']);
  const reports = py(['import pricing', '', '', 'def report(q):', '    return pricing.compute_price(q, 3)']);
  const dA = py(['a = 1', '', '', 'd = 9']);
  const dR = py(['a = 1', '', '', '<<<<<<< a', 'd = 8', '=======', 'd = 9', '>>>>>>> b']);   // M = R, markers from row 4
  const cA = Buffer.from(`${Array.from({ length: 100 }, (_, i) => `x${String(i).padStart(2, '0')} = ${String(i).padStart(3, '0')}`).join('\n')}\n`);
  const cR = Buffer.from(cA.subarray(0, 400));
  assert.equal(cA.length, 1_000);
  assert.equal(cR.length, 400);
  const eA = py(['def a():', '    return 1', '', '', 'def z():', '    return 26']);
  const eTip = py(['def go():', '    return 1', '', '', 'def a():', '    return 1', '', '', 'def z():', '    return 26']);
  const eR = Buffer.from(`${eA.toString('utf8')}\n\ndef go():\n    return 2\n`);
  const eM = Buffer.from(`${eTip.toString('utf8')}\n\ndef go():\n    return 2\n`);              // the clean merge: go twice
  const fA = py(['f = 1']);
  const fR = py(['f = 2']);
  const scratch = join(f.paths.coworkDir, 'tmp', 'ec-multi');
  const oid = async (bytes: Buffer): Promise<Oid> => f.repo.hashBytes(bytes, true);
  const treeOf = async (files: Record<string, Buffer>): Promise<Oid> => {
    const entries = new Map<string, TreeEntry>();
    for (const [path, bytes] of Object.entries(files)) entries.set(path, { path, mode: '100644', oid: await oid(bytes) });
    return f.repo.writeTreeMap(entries, scratch);
  };
  const ATree = await treeOf({ 'pricing.py': pricingA, 'orders.py': orders, 'reports.py': reports, 'd.py': dA, 'c.py': cA, 'e.py': eA, 'f.py': fA });
  const tipTree = await treeOf({ 'pricing.py': pricingA, 'orders.py': orders, 'reports.py': reports, 'd.py': dA, 'c.py': cA, 'e.py': eTip, 'f.py': fA });
  const A = u.s.view(ATree);
  const ref = async (p: string, bytes: Buffer): Promise<BlobRef> => (overlay === 'stored' ? oid(bytes) : u.snap(p, bytes));
  const R = u.s.view(ATree, new Map<string, BlobRef | 'ABSENT'>([
    ['d.py', await ref('d.py', dR)], ['pricing.py', await ref('pricing.py', pricingR)], ['c.py', await ref('c.py', cR)], ['e.py', await ref('e.py', eR)], ['f.py', await ref('f.py', fR)],
  ]));
  const TIP = u.s.view(tipTree);
  const cs = {
    csId: 'm', paths: ['c.py', 'd.py', 'e.py', 'f.py', 'pricing.py'],
    merged: new Map<string, MergedPath>([
      ['c.py', { kind: 'blob', ref: await ref('c.py', cR) } as MergedPath],
      ['d.py', { kind: 'blob', ref: await ref('d.py', dR) } as MergedPath],
      ['e.py', { kind: 'blob', ref: await ref('e.py', eM) } as MergedPath],
      ['f.py', { kind: 'conflicted' } as MergedPath],
      ['pricing.py', { kind: 'blob', ref: await ref('pricing.py', pricingR) } as MergedPath],
    ]),
    candidate: new Map<string, BlobRef | 'ABSENT' | 'unavailable'>([
      ['c.py', await ref('c.py', cR)], ['d.py', await ref('d.py', dR)], ['e.py', await ref('e.py', eR)], ['f.py', await ref('f.py', fR)], ['pricing.py', await ref('pricing.py', pricingR)],
    ]),
  };
  return { A, R, TIP, cs };
}

test('editCheck: the sorted failed list of a multi-entry failure is exact, and predict drops only the size part (R4-08/R4-42, D2)', T, async () => {
  const f = await makeRepoFixture('ec-multi');
  await realFs.mkdirp(join(f.paths.coworkDir, 'tmp'));   // writeTreeMap's index lock needs the directory
  const u = await unitService({ repo: f.repo });
  try {
    const { A, R, TIP, cs } = await multiEntry(f, u, 'stored');
    const expected = [
      { check: 1, path: 'd.py', reason: 'conflict_markers', line: 4 },
      { check: 3, path: 'orders.py', reason: 'unresolved_import', line: 1 },
      { check: 3, path: 'orders.py', reason: 'removed_name_called', line: 5 },
      { check: 3, path: 'reports.py', reason: 'removed_name_called', line: 5 },
      { check: 4, path: 'c.py', reason: 'shrink' },
      { check: 4, path: 'e.py', reason: 'label_count' },
      { path: 'f.py', reason: 'merge_conflict' },
    ];
    const res = await editCheck(u.s, { A, R, TIP, cs, mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
    assert.equal(res.incomplete, false, JSON.stringify(res));
    assert.deepEqual(res.failed, expected);
    assert.equal(res.pass, false);
    // predict keeps the label part, drops only the size part (D2).
    const resP = await editCheck(u.s, { A, R, TIP, cs, mode: 'predict', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
    assert.equal(resP.incomplete, false);
    assert.deepEqual(resP.failed, expected.filter((e) => e.reason !== 'shrink'));
    void u.s;
  } finally {
    await u.close();
    await f.cleanup();
  }
});

test('an in-memory M’ gives the same verdict as the same content stored (F-03 edit-check half, R2-E15, 04 §8 Q9)', { timeout: 20 * 60_000 }, async () => {
  const f = await makeRepoFixture('ec-memory');
  await realFs.mkdirp(join(f.paths.coworkDir, 'tmp'));
  const u = await unitService({ repo: f.repo });
  try {
    const stored = await multiEntry(f, u, 'stored');
    const memory = await multiEntry(f, u, 'memory');
    assert.ok([...memory.R.overlay.values()].every((r) => typeof r === 'object'), 'every R overlay entry is a DiskSnapshotId');
    for (const mode of ['checkpoint'] as const) {   // the overlay kind is the variable; predict changes only the size part
      const a = await editCheck(u.s, { ...stored, mode, epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
      const b = await editCheck(u.s, { ...memory, mode, epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
      assert.equal(a.incomplete, false, JSON.stringify(a));
      assert.deepEqual({ pass: b.pass, failed: b.failed, incomplete: b.incomplete }, { pass: a.pass, failed: a.failed, incomplete: a.incomplete }, mode);
    }
  } finally {
    await u.close();
    await f.cleanup();
  }
});
