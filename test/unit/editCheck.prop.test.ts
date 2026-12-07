// The edit check properties (Plan 4 Task 10; ≥ 1,000 runs per property): the pure contract that must hold for every
// generated input — sortEntries' one order (R4-08/R4-42), pathChecks' size classification and its mode/skip gating,
// the check-1 existence law (a new error span iff M outnumbers TIP) and interfaceEntries' routing (R4-70) — plus the
// TC-REG-10 behaviours over real parses on a unit service: (a) form invariance (LF vs BOM+CRLF; the cp949 and UTF-16LE
// pins are the corpus forms fixtures), (b) cold/warm-cache and cross-instance determinism, (d) R = A passes,
// (e) monotonic in callers, (f) merge awareness. Every property runs ≥ 1,000 cases (TC-REG-10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import fc from 'fast-check';
import { Language, Parser } from 'web-tree-sitter';
import type { Oid } from '../../src/git/oid.js';
import type { TreeEntry } from '../../src/git/repo.js';
import { realFs } from '../../src/ports/fs.js';
import { interfaceEntries, pathChecks, sortEntries, type EditCheckEntry, type EditCheckResult, type MergedPath } from '../../src/regions/editCheck.js';
import { editCheck } from '../../src/regions/editCheckService.js';
import type { Finding, InterfaceResult } from '../../src/regions/interface.js';
import type { BlobRef, RegionTable, Ranges, TableOrNone, TreeView } from '../../src/regions/types.js';
import { testRegionRuntime } from '../helpers/regionRuntime.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';
import { makeRepoFixture } from '../helpers/repoFixture.js';
import { editCheckCases, fixtureBytes, type FixtureBytes } from '../helpers/regionFixtures.js';

const SKIP = new Set<1 | 2 | 3 | 4>();
const TP = { timeout: 12 * 60_000 };          // the parse-backed properties
const TRE = { timeout: 15 * 60_000 };         // the repo-backed ones (e, f: real trees and greps)

/** The generated modules: the edited def sits above two untouched defs (the shrink margin), nPre defs sit before it. */
const pyModule = (editedBody: string, nPre: number, tail: boolean): { text: string; tail: string } => {
  const rows: string[] = [];
  for (let i = 0; i < nPre; i++) rows.push(`def pre_${i}():`, `    return ${i}`, '');
  rows.push('def edited():', editedBody, '', 'def g_0():', '    return 0', '', 'def g_1():', '    return 1', '');
  const tailRows = ['def tail_0():', '    return 9', ''];
  return { text: `${(tail ? [...rows, ...tailRows] : rows).join('\n')}\n`, tail: `${tailRows.join('\n')}\n` };
};
const tsModule = (editedBody: string, nPre: number, tail: boolean): { text: string; tail: string } => {
  const rows: string[] = [];
  for (let i = 0; i < nPre; i++) rows.push(`export function pre_${i}(): number {`, `  return ${i};`, '}', '');
  rows.push('export function edited(): number {', editedBody, '}', '', 'export function g(): number {', '  return 0;', '}', '');
  const tailRows = ['export function tail(): void {', '  return;', '}', ''];
  return { text: `${(tail ? [...rows, ...tailRows] : rows).join('\n')}\n`, tail: `${tailRows.join('\n')}\n` };
};
const PY_BODIES: ReadonlyArray<readonly [string, string]> = [['    return 1', '    return (1'], ['    return x', '    return (x'], ['    return 22', '    return (22']];
const TS_BODIES: ReadonlyArray<readonly [string, string]> = [['  return 1;', '  return (1;'], ['  return x;', '  return (x;'], ['  return 22;', '  return (22;']];
const formBytes = (text: string, bomCrlf: boolean): Buffer => Buffer.from(bomCrlf ? `\ufeff${text.split('\n').join('\r\n')}` : text, 'utf8');
const fakeTable = (labelCounts: Record<string, number>, errorCount = 0, errorSpans: Ranges = []): RegionTable =>
  ({ grammar: 'python', regionSpec: 'test', decodable: true, lineCount: 0, units: [], imports: null, errorSpans, errorCount, labelCounts }) as unknown as RegionTable;
const noTable = (reason: 'conflict_markers' | 'binary'): TableOrNone => ({ kind: 'NO_TABLE', reason, lineCount: null });

// ---- sortEntries: the one order (R4-08/R4-42) --------------------------------------------------------------------------------------

const ARB_ENTRY = fc.record({
  check: fc.option(fc.constantFrom(1, 2, 3, 4) as fc.Arbitrary<1 | 2 | 3 | 4>, { nil: undefined }),
  path: fc.constantFrom('a.py', 'B.py', 'c.ts', 'd/i.py', 'e'),
  line: fc.option(fc.nat({ max: 30 }), { nil: undefined }),
  reason: fc.constantFrom('new_error_node', 'label_count', 'merge_conflict', 'no_snapshot'),
});
const ARB_ENTRIES = fc.array(ARB_ENTRY, { maxLength: 7 }) as fc.Arbitrary<Array<{ check?: 1 | 2 | 3 | 4; path: string; line?: number; reason: string }>>;
const keyOf = (e: { check?: 1 | 2 | 3 | 4; path: string; line?: number; reason: string }): readonly (number | string)[] =>
  [e.check ?? 9, e.path, e.line ?? 0, e.reason];

test('prop ≥1,000: sortEntries is exactly the key (check ?? 9, path, line ?? 0, reason) and is a stable, idempotent permutation', () => {
  fc.assert(fc.property(ARB_ENTRIES, fc.nat({ max: 4 }), (es, seed) => {
    const shuffled = [...es].sort(() => (seed % 2 === 0 ? 0.5 - (seed % 3) / 10 : (seed % 5) / 10 - 0.5));
    const once = sortEntries(shuffled as EditCheckEntry[]);
    assert.equal(once.length, es.length);                                       // a permutation: nothing dropped
    assert.deepEqual(once.map(keyOf), [...es].map(keyOf).sort(compareKey));     // exactly the R4-08 key
    assert.deepEqual(sortEntries(once), once);                                  // idempotent
    assert.deepEqual(once.map(keyOf), shuffled.map(keyOf).sort(compareKey));    // order depends on the key only
  }), { numRuns: 1_000, seed: 10_230 });
});

function compareKey(a: readonly (number | string)[], b: readonly (number | string)[]): number {
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

// ---- pathChecks: the check-4 size law ---------------------------------------------------------------------------------------------

test('prop ≥1,000: the size part fires exactly per (mode, tip size, M size) — deleted/emptied/shrink, capped at 50 %', () => {
  const ARB = fc.tuple(
    fc.nat({ max: 2_000 }).filter((n) => n > 0),
    fc.option(fc.nat({ max: 4_000 }), { nil: undefined }),
    fc.constantFrom<'checkpoint' | 'predict'>('checkpoint', 'predict'),
    fc.boolean(),
    fc.boolean(),
  );
  fc.assert(fc.property(ARB, ([tip, mOpt, mode, skip4, skip1]) => {
    const m: number | null = mOpt ?? null;
    const skip = new Set<1 | 2 | 3 | 4>([...(skip4 ? [4 as const] : []), ...(skip1 ? [1 as const] : [])]);
    const out = pathChecks('p.py', { tip: fakeTable({}), r: null, m: fakeTable({}) }, { tip, m }, { tip: true, m: true }, 'WHOLE_FILE', mode, skip);
    const size = out.filter((e) => e.check === 4 && (e.reason === 'deleted' || e.reason === 'emptied' || e.reason === 'shrink'));
    const want: readonly string[] = skip4 || mode === 'predict' ? []
      : m === null ? ['deleted'] : m === 0 ? ['emptied'] : m * 2 < tip ? ['shrink'] : [];
    assert.deepEqual(size.map((e) => e.reason), want);
    if (want.length > 0) assert.deepEqual(size[0], { check: 4, path: 'p.py', reason: want[0] });
    // the label part never fires on these empty-count tables
    assert.deepEqual(out.filter((e) => e.reason === 'label_count'), []);
  }), { numRuns: 1_000, seed: 10_231 });
});

// ---- pathChecks: the check-1 existence law -----------------------------------------------------------------------------------------

test('prop ≥1,000: check 1 exists iff M has more error spans than TIP; the line is the first span outside the image, else the first span', () => {
  const ARB = fc.tuple(fc.nat({ max: 3 }), fc.nat({ max: 3 }), fc.nat({ max: 9 }), fc.boolean());
  fc.assert(fc.property(ARB, ([tipN, mN, base, imageAll]) => {
    const spansOf = (n: number, from: number): Ranges => Array.from({ length: n }, (_, i) => [from + i, from + i] as const);
    const tip = fakeTable({}, tipN, spansOf(tipN, 1));
    const m = fakeTable({}, mN, spansOf(mN, 10));
    const image: Ranges | 'WHOLE_FILE' = imageAll ? spansOf(tipN, 10) : 'WHOLE_FILE';
    for (const skip of [SKIP, new Set([1] as const)]) {
      const out = pathChecks('a.py', { tip, r: null, m }, { tip: 10, m: 8 }, { tip: true, m: true }, image, 'checkpoint', skip);
      const ones = out.filter((e) => e.check === 1);
      if (skip.has(1)) { assert.deepEqual(ones, []); continue; }
      assert.equal(ones.length, mN > tipN ? 1 : 0);
      if (ones.length === 1) {
        const spans = spansOf(mN, 10);
        const first = image === 'WHOLE_FILE' ? spans[0]! : (spans.find(([lo, hi]) => !image.some(([ilo, ihi]) => lo <= ihi && ilo <= hi)) ?? spans[0]!);
        assert.deepEqual(ones[0], { check: 1, path: 'a.py', reason: 'new_error_node', line: first[0] });
      }
    }
    void base;
  }), { numRuns: 1_000, seed: 10_232 });
});

// ---- pathChecks: the label law -----------------------------------------------------------------------------------------------------

test('prop ≥1,000: a label entry exists per over-budget label, capped by max(TIP, R); skip 4 drops them all', () => {
  const ARB = fc.tuple(fc.nat({ max: 3 }), fc.nat({ max: 3 }), fc.nat({ max: 3 }), fc.boolean());
  fc.assert(fc.property(ARB, ([tipN, rN, mN, skip4]) => {
    const kind = 'function';
    const label = (n: number): Record<string, number> => ({ [`${kind}\u{0}a.py\u{0}f`]: n });
    const out = pathChecks('a.py', { tip: fakeTable(label(tipN)), r: fakeTable(label(rN)), m: fakeTable(label(mN)) },
      { tip: 10, m: 8 }, { tip: true, m: true }, 'WHOLE_FILE', 'checkpoint', skip4 ? new Set([4] as const) : SKIP);
    const labels = out.filter((e) => e.reason === 'label_count');
    assert.equal(labels.length, skip4 || mN <= Math.max(tipN, rN) ? 0 : 1);
    if (labels.length === 1) assert.deepEqual(labels[0], { check: 4, path: 'a.py', reason: 'label_count' });
  }), { numRuns: 1_000, seed: 10_233 });
});

// ---- interfaceEntries: the routing law (R4-70) --------------------------------------------------------------------------------------

const result = (over: Partial<InterfaceResult> = {}): InterfaceResult => ({
  breaking: [], incompatibleCallers: [], orphanCalls: [], unresolvedImports: [], notes: [], incomplete: false,
  incompleteBudget: null, symbolDelta: { added: [], signatureChanged: [] }, referencedNames: { identifiers: [], imports: [] }, ...over,
});
const finding = (path: string, removal: boolean): Finding => ({ path, line: 3, name: 'f', removal });

test('prop ≥1,000: findings route exactly — non-removal calls and orphan calls to 2, removal callers and imports to 3; skip drops a whole check', () => {
  const ARB = fc.record({
    incompat: fc.array(fc.tuple(fc.constantFrom('a.py', 'b.py'), fc.boolean()), { maxLength: 4 }),
    orphan: fc.array(fc.constant('c.py'), { maxLength: 4 }),
    imports: fc.array(fc.constant('d.py'), { maxLength: 4 }),
    skip2: fc.boolean(), skip3: fc.boolean(),
  });
  fc.assert(fc.property(ARB, ({ incompat, orphan, imports, skip2, skip3 }) => {
    const skip = new Set<1 | 2 | 3 | 4>([...(skip2 ? [2 as const] : []), ...(skip3 ? [3 as const] : [])]);
    const r = result({
      incompatibleCallers: incompat.map(([p, removal]) => finding(p, removal)),
      orphanCalls: orphan.map((p) => finding(p, false)),
      unresolvedImports: imports.map((p) => finding(p, true)),
    });
    const got = interfaceEntries(r, skip);
    const want: EditCheckEntry[] = [
      ...(skip2 ? [] : incompat.filter((x) => !x[1]).map(([p]) => ({ check: 2 as const, path: p, reason: 'incompatible_caller' as const, line: 3 }))),
      ...(skip2 ? [] : orphan.map((p) => ({ check: 2 as const, path: p, reason: 'orphan_call' as const, line: 3 }))),
      ...(skip3 ? [] : incompat.filter((x) => x[1]).map(([p]) => ({ check: 3 as const, path: p, reason: 'removed_name_called' as const, line: 3 }))),
      ...(skip3 ? [] : imports.map((p) => ({ check: 3 as const, path: p, reason: 'unresolved_import' as const, line: 3 }))),
    ];
    assert.deepEqual(sortEntries(got), sortEntries(want));   // the routing law; the emit order follows the loops
    // every routed entry keeps its Finding's line (F14 display data)
    for (const e of got) assert.equal(e.line, 3);
  }), { numRuns: 1_000, seed: 10_234 });
});

// ---- the reason/check invariants ----------------------------------------------------------------------------------------------------

test('prop ≥1,000: pathChecks never emits a reason without a check number, and never a line on check 4', () => {
  const ARB = fc.tuple(fc.nat({ max: 3 }), fc.nat({ max: 3 }), fc.option(fc.nat({ max: 100 }), { nil: undefined }), fc.constantFrom<'checkpoint' | 'predict'>('checkpoint', 'predict'), fc.subarray([1, 2, 3, 4] as const));
  fc.assert(fc.property(ARB, ([tipN, mN, mOpt, mode, skips]) => {
    const spansOf = (n: number): Ranges => Array.from({ length: n }, (_, i) => [i + 1, i + 1] as const);
    const m: number | null = mOpt ?? null;
    const out = pathChecks('a.py', { tip: fakeTable({}, tipN, spansOf(tipN)), r: null, m: m === null ? noTable('conflict_markers') : fakeTable({}, mN, spansOf(mN)) },
      { tip: 10, m }, { tip: true, m: true }, 'WHOLE_FILE', mode, new Set(skips));
    for (const e of out) {
      assert.notEqual(e.check, undefined);
      assert.ok(e.reason !== 'merge_conflict' && e.reason !== 'no_merge' && e.reason !== 'no_snapshot');
      if (e.check === 4) assert.equal(e.line, undefined);
      if (e.reason === 'undecodable') assert.equal(e.line, undefined);
      if (e.reason === 'conflict_markers') assert.equal(e.line, undefined);
    }
  }), { numRuns: 1_000, seed: 10_235 });
});

// ---- TC-REG-10 (a), (b), (d): real parses over a unit service (no repo, inline workers, snapshot views) ------------------------------

interface Gen { lang: 'py' | 'ts'; body: 0 | 1 | 2; nPre: number; tail: boolean; mode: 'checkpoint' | 'predict'; skipOne: ReadonlyArray<1 | 2 | 3 | 4>; }
const ARB_GEN: fc.Arbitrary<Gen> = fc.record({
  lang: fc.constantFrom('py', 'ts'),
  body: fc.constantFrom(0, 1, 2),
  nPre: fc.nat({ max: 3 }),
  tail: fc.boolean(),
  mode: fc.constantFrom<'checkpoint' | 'predict'>('checkpoint', 'predict'),
  skipOne: fc.subarray([1, 2, 3, 4] as const, { maxLength: 1 }),
});

const viewOf = (u: UnitService, files: Record<string, Buffer>): TreeView => {
  const overlay = new Map<string, BlobRef | 'ABSENT'>();
  for (const [p, b] of Object.entries(files)) overlay.set(p, u.snap(p, b));
  return u.s.view(null, overlay);
};
const refInView = (v: TreeView, p: string): BlobRef => v.overlay.get(p) as BlobRef;

const genFiles = (g: Gen, form: 'lf' | 'bomcrlf'): { path: string; a: Buffer; r: Buffer; tip: Buffer } => {
  const mk = g.lang === 'py' ? pyModule : tsModule;
  const bodies = (g.lang === 'py' ? PY_BODIES : TS_BODIES)[g.body] as readonly [string, string];
  const a = mk(bodies[0], g.nPre, g.tail);
  const r = mk(bodies[1], g.nPre, g.tail);
  const path = g.lang === 'py' ? 'a.py' : 'a.ts';
  const enc = (t: string): Buffer => formBytes(t, form === 'bomcrlf');
  return { path, a: enc(a.text), r: enc(r.text), tip: enc(`${a.text}${a.tail}`) };
};
const genVerdict = async (svc: UnitService, g: Gen, form: 'lf' | 'bomcrlf'): Promise<EditCheckResult> => {
  const f = genFiles(g, form);
  const A = viewOf(svc, { [f.path]: f.a });
  const R = viewOf(svc, { [f.path]: f.r });
  const TIP = viewOf(svc, { [f.path]: f.tip });
  const ref = refInView(R, f.path);
  return editCheck(svc.s, {
    A, R, TIP,
    cs: { csId: 'g', paths: [f.path], merged: new Map<string, MergedPath>([[f.path, { kind: 'blob', ref } as MergedPath]]), candidate: new Map([[f.path, ref]]) },
    mode: g.mode, epochBase: UNIT_EPOCH_BASE, skipChecks: new Set<1 | 2 | 3 | 4>([...g.skipOne]),
  });
};

test('prop ≥1,000: TC-REG-10 (a) form invariance — LF and BOM+CRLF of the same triple give the same verdict', TP, async () => {
  const u = await unitService();
  try {
    await fc.assert(fc.asyncProperty(ARB_GEN, async (g) => {
      const lf = await genVerdict(u, g, 'lf');
      const crlf = await genVerdict(u, g, 'bomcrlf');
      assert.deepEqual(crlf, lf);
    }), { numRuns: 1_000, seed: 10_236 });
  } finally {
    await u.close();
  }
});

test('prop ≥1,000: TC-REG-10 (b) determinism — the same triple through a warm cache and through a second service', TP, async () => {
  const u = await unitService();
  const u2 = await unitService();
  try {
    await fc.assert(fc.asyncProperty(ARB_GEN, async (g) => {
      const first = await genVerdict(u, g, 'lf');
      const warm = await genVerdict(u, g, 'lf');
      const other = await genVerdict(u2, g, 'lf');
      assert.deepEqual(warm, first);
      assert.deepEqual(other, first);
    }), { numRuns: 1_000, seed: 10_237 });
  } finally {
    await u.close();
    await u2.close();
  }
});

test('prop ≥1,000: TC-REG-10 (d) R = A passes whatever TIP is', TP, async () => {
  const u = await unitService();
  try {
    await fc.assert(fc.asyncProperty(ARB_GEN, async (g) => {
      const f = genFiles(g, 'lf');
      const A = viewOf(u, { [f.path]: f.a });
      const TIP = viewOf(u, { [f.path]: f.tip });
      const res = await editCheck(u.s, {
        A, R: A, TIP,
        cs: { csId: 'g', paths: [f.path], merged: new Map<string, MergedPath>(), candidate: new Map() },
        mode: g.mode, epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
      });
      assert.deepEqual(res, { pass: true, failed: [], incomplete: false, elapsedMs: res.elapsedMs });
    }), { numRuns: 1_000, seed: 10_238 });
  } finally {
    await u.close();
  }
});

// ---- TC-REG-10 (e), (f): the caller laws over a real repo (the caller grep runs over M') ---------------------------------------------

interface RepoHarness { f: ReturnType<typeof makeRepoFixture> extends Promise<infer T> ? T : never; u: UnitService; treeOf(key: string, files: Record<string, string>): Promise<Oid>; close(): Promise<void>; }
async function repoHarness(label: string): Promise<RepoHarness> {
  const f = await makeRepoFixture(label);
  await realFs.mkdirp(join(f.paths.coworkDir, 'tmp'));
  const u = await unitService({ repo: f.repo });
  const trees = new Map<string, Promise<Oid>>();
  return {
    f, u,
    treeOf(key: string, files: Record<string, string>): Promise<Oid> {
      const hit = trees.get(key);
      if (hit !== undefined) return hit;
      const made = (async (): Promise<Oid> => {
        const entries = new Map<string, TreeEntry>();
        for (const [path, text] of Object.entries(files)) entries.set(path, { path, mode: '100644', oid: await f.repo.hashBytes(Buffer.from(text, 'utf8'), true) });
        return f.repo.writeTreeMap(entries, join(f.paths.coworkDir, 'tmp', label));
      })();
      trees.set(key, made);
      return made;
    },
    async close(): Promise<void> {
      await u.close();
      await f.cleanup();
    },
  };
}
const treeEntryOf = async (v: TreeView, p: string): Promise<MergedPath> => {
  const e = await v.entry(p);
  return e === 'ABSENT' ? ({ kind: 'deleted' } as MergedPath) : ({ kind: 'blob', ref: e.blob } as MergedPath);
};

test('prop ≥1,000: TC-REG-10 (e) monotonic in callers — every update added passes, one dropped fails with exactly that caller', TRE, async () => {
  const h = await repoHarness('ec-prop-e');
  try {
    const pad = (n: number): string => Array.from({ length: n }, (_, i) => `def pad_${i}():\n    return ${i}\n\n`).join('');
    const lib = (arity2: boolean): string => `def compute(x${arity2 ? ', y' : ''}):\n    return x\n`;
    const orders = (updated: boolean): string => `from lib import compute\n\ndef checkout(q):\n    return compute(q${updated ? ', 1' : ''})\n`;
    const reports = (updated: boolean): string => `import lib\n\ndef report(q):\n    return lib.compute(q${updated ? ', 1' : ''})\n`;
    await fc.assert(fc.asyncProperty(
      fc.nat({ max: 3 }), fc.subarray([1, 2, 3] as const, { minLength: 2 }),   // variants 1–3: both updated / orders only / reports only — variant 0 is 1∧2's union, dropped to keep the property inside its budget
      async (nPre, variants) => {
        const cfg = `e${nPre}`;
        const base = { 'lib.py': lib(false), 'orders.py': `${orders(false)}${pad(nPre)}`, 'reports.py': `${reports(false)}${pad(nPre)}` };
        const A = h.u.s.view(await h.treeOf(`${cfg}|a`, base));
        const TIP = h.u.s.view(await h.treeOf(`${cfg}|tip`, base));   // TIP = A ⇒ M = R
        for (const v of variants) {
          const uO = (v & 1) === 1;       // orders.py updated in the CS
          const uR = (v & 2) === 2;       // reports.py updated in the CS
          const R = h.u.s.view(await h.treeOf(`${cfg}|r${v}`, { 'lib.py': lib(true), 'orders.py': `${orders(uO)}${pad(nPre)}`, 'reports.py': `${reports(uR)}${pad(nPre)}` }));
          const merged = new Map<string, MergedPath>([
            ['lib.py', await treeEntryOf(R, 'lib.py')], ['orders.py', await treeEntryOf(R, 'orders.py')], ['reports.py', await treeEntryOf(R, 'reports.py')],
          ]);
          const res = await editCheck(h.u.s, {
            A, R, TIP,
            cs: { csId: `g${v}`, paths: ['lib.py', 'orders.py', 'reports.py'], merged, candidate: new Map() },
            mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
          });
          const want = [
            ...(uO ? [] : [{ check: 2, path: 'orders.py', reason: 'incompatible_caller', line: 4 }]),
            ...(uR ? [] : [{ check: 2, path: 'reports.py', reason: 'incompatible_caller', line: 4 }]),
          ];
          assert.equal(res.incomplete, false, `variant ${v}: ${JSON.stringify(res)}`);
          assert.deepEqual(res.failed, want, `variant ${v} (nPre ${nPre})`);
          assert.equal(res.pass, want.length === 0);
        }
      },
    ), { numRuns: 1_000, seed: 10_239 });
  } finally {
    await h.close();
  }
});

test('prop ≥1,000: TC-REG-10 (f) merge awareness — a call to a name TIP removed fails 3 at the import row; the same R with TIP = A passes', TRE, async () => {
  const h = await repoHarness('ec-prop-f');
  try {
    const libWith = (name: string, present: boolean): string => `def other():\n    return 0\n\n${present ? `def ${name}(x):\n    return x\n\n` : ''}def extra():\n    return 1\n`;
    const orders = (name: string, args: number): string => `from lib import ${name}\n\ndef checkout(q):\n    return ${name}(q${args > 1 ? ', 1' : ''})\n`;
    const stub = 'def stub():\n    return 0\n';
    await fc.assert(fc.asyncProperty(
      fc.constantFrom('compute', 'fetch_all'),
      async (name) => {
        const A = h.u.s.view(await h.treeOf(`f|a|${name}`, { 'lib.py': libWith(name, true), 'orders.py': stub }));
        const R = h.u.s.view(await h.treeOf(`f|r|${name}`, { 'lib.py': libWith(name, true), 'orders.py': orders(name, 1) }));
        const merged = new Map<string, MergedPath>([['orders.py', await treeEntryOf(R, 'orders.py')]]);
        const cs = { csId: 'g', paths: ['orders.py'], merged, candidate: new Map() };
        // TIP removed the name: M' takes TIP's lib.py, so the import no longer resolves → check 3 at the import row.
        const removed = h.u.s.view(await h.treeOf(`f|t0|${name}`, { 'lib.py': libWith(name, false), 'orders.py': stub }));
        const fail = await editCheck(h.u.s, { A, R, TIP: removed, cs, mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
        assert.equal(fail.incomplete, false, JSON.stringify(fail));
        assert.deepEqual(fail.failed, [{ check: 3, path: 'orders.py', reason: 'unresolved_import', line: 1 }]);
        // TIP = A: M' keeps the definition → pass.
        const ok = await editCheck(h.u.s, { A, R, TIP: A, cs, mode: 'checkpoint', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP });
        assert.deepEqual(ok, { pass: true, failed: [], incomplete: false, elapsedMs: ok.elapsedMs });
      },
    ), { numRuns: 1_000, seed: 10_240 });
  } finally {
    await h.close();
  }
});

// ---- TC-REG-10 (a)'s cp949 and UTF-16LE cases (plan Task 10 :2385, F4-41, F4-46) -----------------------------------------------------

test('TC-REG-10 (a) pins: cp949 vs cp949 CRLF and UTF-16LE vs UTF-16LE BOM give the same verdict; cp949 is grammarless and UTF-16LE binary (checks 1–3 pass, a 60 % shrink fails 4)', TP, async () => {
  const u = await unitService();
  try {
    // the corpus forms fixtures (test/fixtures/regions/editcheck/forms): each case's A file, the R edit and the path
    const forms = new Map(editCheckCases().filter((c) => c.name.startsWith('forms/')).map((c) => [c.name.slice('forms/'.length), c] as const));
    const fileOf = (name: string, side: 'A' | 'R'): { path: string; bytes: Buffer } => {
      const c = forms.get(name);
      assert.ok(c !== undefined, name);
      const [path, v] = Object.entries(c[side])[0] as [string, FixtureBytes];
      return { path, bytes: fixtureBytes(v) };
    };
    const verdict = async (path: string, a: Buffer | null, r: Buffer | null, mode: 'checkpoint' | 'predict' = 'checkpoint'): Promise<unknown> => {
      const A = viewOf(u, a === null ? {} : { [path]: a });
      const R = viewOf(u, r === null ? {} : { [path]: r });
      const m: MergedPath = r === null ? { kind: 'deleted' } : { kind: 'blob', ref: refInView(R, path) };
      const res = await editCheck(u.s, {
        A, R, TIP: A,
        cs: { csId: 'pin', paths: [path], merged: new Map([[path, m]]), candidate: new Map(r === null ? [] : [[path, refInView(R, path)]]) },
        mode, epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
      });
      return { pass: res.pass, failed: res.failed, incomplete: res.incomplete };
    };
    const pass = { pass: true, failed: [], incomplete: false };
    for (const [x, y] of [['cp949_lf', 'cp949_crlf'], ['utf16le', 'utf16le_bom']] as const) {
      const fx = fileOf(x, 'A'), rx = fileOf(x, 'R');
      const fy = fileOf(y, 'A'), ry = fileOf(y, 'R');
      const vx = await verdict(fx.path, fx.bytes, rx.bytes);
      assert.deepEqual(await verdict(fy.path, fy.bytes, ry.bytes), vx, `${x} vs ${y}: the same verdict`);
      assert.deepEqual(vx, pass, `${x}: checks 1–4 pass on an edit`);
      // a 60 % shrink (40 % of the stored bytes kept, an even count so UTF-16LE keeps whole code units): checks 1–3 pass, 4 fails
      const keep = fx.bytes.subarray(0, Math.floor((fx.bytes.length * 0.4) / 2) * 2);
      assert.deepEqual(await verdict(fx.path, fx.bytes, Buffer.from(keep)), { pass: false, failed: [{ check: 4, path: fx.path, reason: 'shrink' }], incomplete: false }, `${x}: a 60 % shrink`);
      assert.deepEqual(await verdict(fx.path, fx.bytes, Buffer.from(keep), 'predict'), pass, `${x}: predict drops the size part`);
      // F4-41: the same file new in the CS (TIP[p] absent) passes checks 1–3 — no form (c) without a decodable TIP[p]
      assert.deepEqual(await verdict(fx.path, null, rx.bytes), pass, `${x}: a new file`);
    }
    // cp949 has no symbol table (grammarless: not UTF-8) and UTF-16LE is NO_TABLE{binary} (its NUL bytes)
    const cp = await u.table(fileOf('cp949_lf', 'A').path, fileOf('cp949_lf', 'A').bytes);
    assert.ok('kind' in cp ? cp.reason !== 'budget' : cp.grammar === null, JSON.stringify(cp));
    const u16 = await u.table(fileOf('utf16le', 'A').path, fileOf('utf16le', 'A').bytes);
    assert.deepEqual('kind' in u16 ? [u16.kind, u16.reason] : null, ['NO_TABLE', 'binary']);
  } finally {
    await u.close();
  }
});

// ---- TC-REG-10 (c): soundness against an independent parse (plan Task 10 :2387, F4-46) ----------------------------------------------

const VOCAB = ['alpha', 'beta', 'gamma', 'delta', 'eps', 'zeta', 'eta', 'theta'] as const;
type Edit =
  | { kind: 'remove'; n: number } | { kind: 'arity'; n: number; up: boolean } | { kind: 'addImport'; n: number } | { kind: 'dropImport'; n: number }
  | { kind: 'addCall'; n: number; args: number } | { kind: 'break' } | { kind: 'dup'; n: number };
const ARB_EDIT: fc.Arbitrary<Edit> = fc.oneof(
  fc.record({ kind: fc.constant('remove' as const), n: fc.nat({ max: 7 }) }),
  fc.record({ kind: fc.constant('arity' as const), n: fc.nat({ max: 7 }), up: fc.boolean() }),
  fc.record({ kind: fc.constant('addImport' as const), n: fc.nat({ max: 7 }) }),
  fc.record({ kind: fc.constant('dropImport' as const), n: fc.nat({ max: 7 }) }),
  fc.record({ kind: fc.constant('addCall' as const), n: fc.nat({ max: 7 }), args: fc.integer({ min: 0, max: 3 }) }),
  fc.record({ kind: fc.constant('break' as const) }),
  fc.record({ kind: fc.constant('dup' as const), n: fc.nat({ max: 7 }) }),
);

/** The generated project: name i is defined in m{i % 2}.py with arity[i] params; main.py imports the used names and calls each. */
interface Proj { arity: number[]; defined: boolean[]; dup: boolean[]; imported: boolean[]; calls: Array<{ n: number; args: number }>; broken: boolean; }
const projFiles = (pr: Proj): Record<string, string> => {
  const files: Record<string, string> = {};
  for (const m of [0, 1]) {
    const defs: string[] = [];
    for (let i = m; i < VOCAB.length; i += 2) {
      if (pr.defined[i] !== true) continue;
      const params = Array.from({ length: pr.arity[i] as number }, (_, k) => `p${k}`);
      const def = `def ${VOCAB[i]}(${params.join(', ')}):\n    return ${params[0] ?? 0}\n`;
      defs.push(def);
      if (pr.dup[i] === true) defs.push(def);
    }
    files[`m${m}.py`] = `${defs.join('\n\n')}\n\nCONST_${m} = ${m}\n`;
  }
  const imports = VOCAB.flatMap((n, i) => (pr.imported[i] === true ? [`from m${i % 2} import ${n}`] : []));
  const calls = pr.calls.map((c) => `    x += ${VOCAB[c.n]}(${Array.from({ length: c.args }, (_, k) => String(k + 1)).join(', ')})`);
  files['main.py'] = `${imports.join('\n')}\n\n\ndef run():\n    x = 0\n${calls.join('\n')}\n    return x${pr.broken ? ' + (1' : ''}\n`;
  return files;
};

/** The test-side oracle over web-tree-sitter directly (never the region module's tables or interface check). */
async function oracle(): Promise<(files: Record<string, string>, tip: Record<string, string>) => string | null> {
  const runtime = await testRegionRuntime();
  const lang = await Language.load(new Uint8Array(runtime.grammars.get('python') as Buffer));
  const parser = new Parser();
  parser.setLanguage(lang);
  const errors = (text: string): number => {
    const tree = parser.parse(text);
    if (tree === null) return Number.POSITIVE_INFINITY;
    let n = 0;
    const stack = [tree.rootNode];
    while (stack.length > 0) {
      const x = stack.pop()!;
      if (x.isError || x.isMissing) n += 1;
      for (const ch of x.children) if (ch !== null) stack.push(ch);
    }
    tree.delete();
    return n;
  };
  /** Module-level defs of a module: name → [required, total] params, one entry per def. */
  const defsOf = (text: string): Map<string, Array<[number, number]>> => {
    const tree = parser.parse(text);
    const out = new Map<string, Array<[number, number]>>();
    for (const d of tree?.rootNode.namedChildren ?? []) {
      if (d === null || d.type !== 'function_definition') continue;
      const name = d.childForFieldName('name')?.text ?? '';
      const params = (d.childForFieldName('parameters')?.namedChildren ?? []).filter((p) => p !== null);
      const req = params.filter((p) => p!.type === 'identifier').length;
      out.set(name, [...(out.get(name) ?? []), [req, params.length]]);
    }
    tree?.delete();
    return out;
  };
  return (files, tip) => {
    for (const [p, text] of Object.entries(files)) {
      if (errors(text) > errors(tip[p] ?? '')) return `${p}: more ERROR/MISSING nodes than TIP`;
    }
    const tree = parser.parse(files['main.py'] ?? '');
    const imported = new Map<string, string>();
    const calls: Array<[string, number]> = [];
    const stack = tree === null ? [] : [tree.rootNode];
    while (stack.length > 0) {
      const x = stack.pop()!;
      if (x.type === 'import_from_statement') {
        const mod = x.childForFieldName('module_name')?.text ?? '';
        for (const nm of x.namedChildren) if (nm !== null && nm.type === 'dotted_name' && nm.text !== mod) imported.set(nm.text, `${mod}.py`);
      }
      if (x.type === 'call' && x.childForFieldName('function')?.type === 'identifier') {
        calls.push([x.childForFieldName('function')!.text, (x.childForFieldName('arguments')?.namedChildren ?? []).length]);
      }
      for (const ch of x.children) if (ch !== null) stack.push(ch);
    }
    tree?.delete();
    for (const [name, mod] of imported) {
      const defs = defsOf(files[mod] ?? '').get(name);
      if (defs === undefined) return `${name} imported from ${mod} is not defined there`;
      for (const [callee, n] of calls) {
        if (callee === name && !defs.every(([req, total]) => req <= n && n <= total)) return `${name}(${n} args) does not fit ${JSON.stringify(defs)}`;
      }
    }
    return null;
  };
}

test('prop ≥1,000: TC-REG-10 (c) soundness — every passing verdict has no new ERROR/MISSING and every imported name defined with a compatible arity (an independent web-tree-sitter parse)', TP, async () => {
  const u = await unitService();
  try {
    const check = await oracle();
    const seen = { pass: 0, fail: 0 };
    await fc.assert(fc.asyncProperty(
      fc.array(fc.integer({ min: 1, max: 2 }), { minLength: 8, maxLength: 8 }),
      fc.subarray([0, 1, 2, 3, 4, 5, 6, 7], { minLength: 1 }),
      fc.array(ARB_EDIT, { minLength: 1, maxLength: 2 }),
      async (arity, used, edits) => {
        const a: Proj = { arity, defined: VOCAB.map(() => true), dup: VOCAB.map(() => false), imported: VOCAB.map((_, i) => used.includes(i)), calls: used.map((n) => ({ n, args: arity[n] as number })), broken: false };
        const r: Proj = { arity: [...a.arity], defined: [...a.defined], dup: [...a.dup], imported: [...a.imported], calls: [...a.calls], broken: false };
        for (const e of edits) {
          if (e.kind === 'remove') r.defined[e.n] = false;
          else if (e.kind === 'arity') r.arity[e.n] = Math.max(0, (r.arity[e.n] as number) + (e.up ? 1 : -1));
          else if (e.kind === 'addImport') r.imported[e.n] = true;
          else if (e.kind === 'dropImport') { r.imported[e.n] = false; r.calls = r.calls.filter((c) => c.n !== e.n); }
          else if (e.kind === 'addCall') { r.imported[e.n] = true; r.calls.push({ n: e.n, args: e.args }); }
          else if (e.kind === 'break') r.broken = true;
          else r.dup[e.n] = true;
        }
        const aFiles = projFiles(a);
        const rFiles = projFiles(r);
        const toBuf = (fs: Record<string, string>): Record<string, Buffer> => Object.fromEntries(Object.entries(fs).map(([k, v]) => [k, Buffer.from(v, 'utf8')]));
        const A = viewOf(u, toBuf(aFiles));
        const R = viewOf(u, toBuf(rFiles));
        const changed = Object.keys(rFiles).filter((p) => rFiles[p] !== aFiles[p]).sort();
        // TIP = A ⇒ M = R on the checked paths; M' = TIP elsewhere, all of it in memory (the in-memory caller search, part (ii))
        const res = await editCheck(u.s, {
          A, R, TIP: A,
          cs: { csId: 'c', paths: changed, merged: new Map(changed.map((p) => [p, { kind: 'blob', ref: refInView(R, p) } as MergedPath])), candidate: new Map(changed.map((p) => [p, refInView(R, p)])) },
          mode: 'predict', epochBase: UNIT_EPOCH_BASE, skipChecks: SKIP,
        });
        assert.equal(res.incomplete, false, JSON.stringify(res));
        if (!res.pass) {
          seen.fail += 1;
          return;
        }
        seen.pass += 1;
        const why = check(rFiles, aFiles);
        assert.equal(why, null, `a passing verdict the independent parse refutes: ${why} — edits ${JSON.stringify(edits)}`);
      },
    ), { numRuns: 1_000, seed: 10_241 });
    assert.ok(seen.pass > 50 && seen.fail > 50, `both verdicts reached: ${JSON.stringify(seen)}`);
  } finally {
    await u.close();
  }
});
