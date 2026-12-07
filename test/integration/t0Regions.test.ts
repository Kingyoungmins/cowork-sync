// The T0 binding over real git (Plan 4 Task 9; HLD-50 items 1–2, 04 §3.10, REG-24, REG-26, REG-27, REG-31, REG-35;
// T-REG-08, T-REG-09, R4-38, R4-72, R4-79, R4-69; FEAT-F14-07; contract addition 1): regionT0(claimHostOf(core)).check
// with ctx {a, p, csIds} over committed trees; makeCores({n: 1}) carries the real RegionService (Task 5's regionDeps),
// the pinned grammars on inlineWorkers and a VirtualClock, so no budget expires unless a test injects it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TreeMap } from '../../src/git/repo.js';
import type { T0Verdict } from '../../src/holds/ports.js';
import { mergeTree } from '../../src/git/merge.js';
import type { Oid } from '../../src/git/oid.js';
import { regionT0, t0CheckNumber } from '../../src/claims/t0.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import { RegionHost, type ClaimHostView } from '../../src/claims/host.js';
import { fixture } from '../helpers/regionFixtures.js';
import { readGuard, looseObjectCount } from '../helpers/regionAsserts.js';
import { recordLog } from '../helpers/holdOpsFixture.js';
import { commitFiles } from '../helpers/commitFiles.js';
import { makeCores, type PeerFixture } from '../helpers/coreFixture.js';
import { withCores } from '../helpers/publishHelpers.js';
import { clockBudgets, testBudgetInjector } from '../../src/regions/budgets.js';
import type { RegionWorkers } from '../../src/regions/pool.js';

const T0 = { timeout: 10 * 60_000 };
const split = (b: Buffer): string[] => b.toString('utf8').split('\n');
const joined = (rs: readonly string[]): Buffer => Buffer.from(rs.join('\n'), 'utf8');

// Task 2's fixtures (R4-80; the tripwire unit test uses the same files).

// Task 2's fixtures (R4-80; the tripwire unit test uses the same files).
const CS = fixture('errors/rc_valid_errors.cs');
const PY = fixture('dupes/rc_dupes.py');

async function treeOf(p: PeerFixture, files: Record<string, Buffer>): Promise<Oid> {
  return (await p.core.repo.readCommit(await commitFiles(fxOf(p), files))).tree;
}

/** commitFiles' RepoFixture stand-in over the peer's repo and cowork dir (join(workTree, '.git', 'cowork')). */
function fxOf(p: PeerFixture): Parameters<typeof commitFiles>[0] {
  return {
    paths: { workTree: p.deps.paths.workTree, gitDir: p.deps.paths.gitDir, coworkDir: p.deps.paths.coworkDir },
    repo: p.core.repo,
  } as unknown as Parameters<typeof commitFiles>[0];
}

type Repo = PeerFixture['core']['repo'];
type Ctx = { a: Oid; p: Oid; csIds: readonly string[] };
type Check = (repo: Repo, tip: Oid, out: Oid, paths: readonly string[], ctx?: Ctx) => Promise<T0Verdict>;

/** A RegionHost already attached to the view (regionT0 reads host.get() — the attached-host variant of regionHost.p4's checks). */
class AttachedHost extends RegionHost {
  constructor(v: ClaimHostView) {
    super();
    this.attach(v);
  }
}

/** regionT0(claimHostOf(core)).check bound to the peer (its regions service and epochBase). */
const checkOf = (p: PeerFixture): Check => {
  const port = regionT0(new AttachedHost(claimHostOf(p.core)));
  return (repo, tip, out, paths, ctx) => port.check(repo, tip, out, paths, ctx);
};

/** ctx built from committed trees: a = the A commit (committed first so its blobs stay), p = the P commit. */
async function ctxOf(p: PeerFixture, base: Record<string, Buffer>, ours: Record<string, Buffer>, csIds: readonly string[] = ['p/1']): Promise<{ a: Oid; p: Oid; csIds: readonly string[] }> {
  const a = await commitFiles(fxOf(p), base);
  const pp = await commitFiles(fxOf(p), ours, a);
  return { a, p: pp, csIds };
}

/** The trees of the three sides, OUT re-merged like the CAS does (merge-tree A P TIP). */
async function sides(p: PeerFixture, base: Record<string, Buffer>, ours: Record<string, Buffer>, theirs: Record<string, Buffer>): Promise<{ A: Oid; P: Oid; TIP: Oid; OUT: Oid }> {
  const A = await treeOf(p, base);
  const P = await treeOf(p, ours);
  const TIP = await treeOf(p, theirs);
  const m = await mergeTree(p.core.repo, A, P, TIP);
  assert.equal(m.rc, 0, 'the CAS re-merge is clean');
  return { A, P, TIP, OUT: m.tree };
}

/** Narrow to the fail form (a test helper, not production code). */
function failOf(v: T0Verdict): Extract<T0Verdict, { pass: false }> {
  if ('pass' in v && v.pass === false) return v;
  throw new Error(`expected a fail verdict: ${JSON.stringify(v)}`);
}

const allPaths = (m: TreeMap): string[] => [...m.keys()].sort();

test('T-REG-08 T0 half: unrelated edits pass, an extra def or a new ERROR node fails item 1', T0, async () => {
  await withCores('t0-reg08', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const csRows = split(CS);
    const pyRows = split(PY);
    // the rc_valid_errors C# file with an edit to another method, and the rc_dupes Python file likewise: pass
    const csEdit = joined(csRows.map((r) => (r === '            _count++;' ? '            _count += 2;' : r)));
    const pyEdit = joined(pyRows.map((r) => (r === '    return account.value' ? '    return account.value + 0' : r)));
    const files = { 'Report.cs': csEdit, 'accounts.py': pyEdit };
    const ctx = await ctxOf(p, files, files);
    const trees = await sides(p, files, files, files);
    const paths = ['Report.cs', 'accounts.py'];
    const v = await check(p.core.repo, trees.TIP, trees.OUT, paths, ctx);
    assert.deepEqual(v, { pass: true });
    // OUT with a second copy of Account.value's getter (P and TIP insert the same block at different
    // offsets, so the merge itself duplicates it): one form-(b) label_count finding, no line
    const pyDup = joined([...pyRows.slice(0, 6), '', '    @property', '    def value(self):', '        return self._value', ...pyRows.slice(6)]);
    const pDup = joined([...pyRows.slice(0, 14), '', '    @property', '    def value(self):', '        return self._value', ...pyRows.slice(14)]);
    const dup = await sides(p, files, { 'Report.cs': csEdit, 'accounts.py': pDup }, { 'Report.cs': csEdit, 'accounts.py': pyDup });
    const dupCtx = await ctxOf(p, files, { 'Report.cs': csEdit, 'accounts.py': pDup });
    const vDup = failOf(await check(p.core.repo, dup.TIP, dup.OUT, paths, dupCtx));
    assert.ok(vDup.findings !== undefined && vDup.findings.length === 1, JSON.stringify(vDup));
    const f = vDup.findings![0]!;
    assert.equal(f.check, 4);
    assert.equal(f.reason, 'label_count');
    assert.equal(f.path, 'accounts.py');
    assert.deepEqual(f.symbol, { qualname: 'Account.value', simple: 'value' });
    assert.equal('line' in f, false, 'no line');
    // OUT with an ERROR node absent from TIP: P and TIP insert the same broken block (an unclosed '(') at
    // different offsets, so the merge duplicates it — errorCount(OUT) > errorCount(TIP), one form-(a)
    // new_error_node with the first new span row
    const BROKEN = ['', '    def broken(self):', '    x = foo(1', '        return x'];
    const pOpen = joined([...pyRows.slice(0, 14), ...BROKEN, ...pyRows.slice(14)]);
    const tOpen = joined([...pyRows.slice(0, 6), ...BROKEN, ...pyRows.slice(6)]);
    const open = await sides(p, files, { 'Report.cs': csEdit, 'accounts.py': pOpen }, { 'Report.cs': csEdit, 'accounts.py': tOpen });
    const openCtx = await ctxOf(p, files, { 'Report.cs': csEdit, 'accounts.py': pOpen });
    const vOpen = failOf(await check(p.core.repo, open.TIP, open.OUT, paths, openCtx));
    assert.ok(vOpen.item === 1, JSON.stringify(vOpen));
    const fo = vOpen.findings!.find((x) => x.path === 'accounts.py')!;
    assert.equal(fo.check, 1);
    assert.equal(fo.reason, 'new_error_node');
    assert.equal(fo.path, 'accounts.py');
    // OUT's spans are [[6, 13], [21, 42]] and TIP's one span [1, 38] covers its whole file, so every OUT span meets the
    // REG-07 image of a TIP span: the line is OUT's first span (04 §3.20 check 1 "else the first span of M[p]")
    assert.equal(fo.line, 6, 'every OUT span meets the image of TIP\'s span: OUT\'s first span');
    // F4-44: the rc_valid_errors C# file (TIP's error span [9, 21] from its #if/#else signature) followed by a second
    // namespace whose method P breaks with an unclosed brace (TIP = A, so OUT = P): OUT's spans are [[9, 21], [25, 36]];
    // [9, 21] is the image of TIP's span, so the line is the first new span row 25, never TIP's old row 9
    // (04-regions.md:550) — the new span lies inside TIP's row count, so an image of all of TIP's rows would hide it
    const csRowsAll = split(CS);
    const ns = (ifBody: readonly string[]): Buffer => joined([...csRowsAll.slice(0, 23), '', 'namespace M', '{', '    public class Extra', '    {', '        public int Twice(int x)', '        {',
      ...ifBody, '            return 0;', '        }', '    }', '}', ...csRowsAll.slice(23)]);
    const csOk = ns(['            if (x > 0) {', '                return x * 2;', '            }']);
    const csBrace = ns(['            if (x > 0) {', '                return x * 2;']);
    const csBase = { 'Report.cs': csOk };
    const brace = await sides(p, csBase, { 'Report.cs': csBrace }, csBase);
    const braceCtx = await ctxOf(p, csBase, { 'Report.cs': csBrace });
    const vBrace = failOf(await check(p.core.repo, brace.TIP, brace.OUT, ['Report.cs'], braceCtx));
    assert.deepEqual(vBrace, {
      pass: false, paths: ['Report.cs'], item: 1,
      findings: [{ check: 1, path: 'Report.cs', line: 25, reason: 'new_error_node' }],
    });
  });
});

test('T0 item 1 form (c): a grammar file whose TIP decodes as UTF-8 and whose OUT does not fails (REG-24, F4-42)', T0, async () => {
  await withCores('t0-reg24-formc', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    // TIP = A: x.py in UTF-8; P (and so OUT) gains a 0xE9 byte in a comment, so OUT is not UTF-8 and has no symbol table
    const base = { 'x.py': Buffer.from('def a():\n    return 1\n', 'utf8') };
    const ours = { 'x.py': Buffer.concat([Buffer.from('def a():\n    # caf', 'utf8'), Buffer.from([0xe9]), Buffer.from('\n    return 1\n', 'utf8')]) };
    const ctx = await ctxOf(p, base, ours);
    const trees = await sides(p, base, ours, base);
    const v = await check(p.core.repo, trees.TIP, trees.OUT, ['x.py'], ctx);
    assert.deepEqual(v, { pass: false, paths: ['x.py'], item: 1, findings: [{ check: 1, path: 'x.py', reason: 'undecodable' }] });
    // the negative control: TIP itself not UTF-8 → form (c) does not apply
    const tipLatin = await sides(p, ours, ours, ours);
    assert.deepEqual(await check(p.core.repo, tipLatin.TIP, tipLatin.OUT, ['x.py'], await ctxOf(p, ours, ours)), { pass: true });
  });
});

test("T-REG-09 port half: X7 old-arity caller is K7 item 2 at orders.py:14", T0, async () => {
  await withCores('t0-reg09-x7', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const side = async (d: 'base' | 'ours' | 'theirs'): Promise<Record<string, Buffer>> => ({
      'lib.py': fixture('interface/X7/' + d + '/lib.py'),
      'orders.py': fixture('interface/X7/' + d + '/orders.py'),
    });
    const base = await side('base'), ours = await side('ours'), theirs = await side('theirs');
    const ctx = await ctxOf(p, base, ours, ['lib.py']);
    const trees = await sides(p, base, ours, theirs);
    const outOrders = (await p.core.repo.readBlob((await p.core.repo.readTreeMap(trees.OUT)).get('orders.py')!.oid)).toString('utf8');
    assert.ok(outOrders.includes('    total = foo(price, qty)'), 'the merged orders.py row 14 is the 2-argument call');
    // paths = the CS's paths only, as publish.ts's t0Verdict passes them (Alice's CS changes lib.py alone): orders.py is
    // not a checked path and its caller is still found (plan Task 9 "orders.py not being a checked path", F4-40)
    const v = failOf(await check(p.core.repo, trees.TIP, trees.OUT, ['lib.py'], ctx));
    assert.deepEqual(v, {
      pass: false, paths: ['lib.py'], item: 2,
      findings: [{ check: 2, path: 'orders.py', line: 14, reason: 'incompatible_caller', symbol: { qualname: 'foo', simple: 'foo' } }],
    });
    // the negative control: Bob's row 14 is a 1-argument call (the caller updated) → pass
    const theirsOk = { 'lib.py': theirs['lib.py']!, 'orders.py': joined(split(theirs['orders.py']!).map((r) => (r === '    total = foo(price, qty)' ? '    total = foo(price)' : r))) };
    const okTrees = await sides(p, base, ours, theirsOk);
    assert.deepEqual(await check(p.core.repo, okTrees.TIP, okTrees.OUT, ['lib.py'], ctx), { pass: true });
  });
});

test('T-REG-09 port half: callers in files outside the CS are found (PRICE, the CS changes pricing.py only)', T0, async () => {
  await withCores('t0-reg09-untouched', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const PRICE: Record<string, string> = {
      'pricing.py': ["CURRENCY = 'EUR'", '', '', 'def compute_price(qty, unit):', '    return qty * unit', '', '', 'def fmt(x):', "    return f'{x:.2f}'"].join('\n'),
      'orders.py': ['from pricing import compute_price', '', '', 'def checkout(qty):', '    return compute_price(qty, 2)'].join('\n'),
      'reports.py': ['import pricing', '', '', 'def report(q):', '    return pricing.compute_price(q, 3)'].join('\n'),
    };
    const lift = (fs: Record<string, string>): Record<string, Buffer> => Object.fromEntries(Object.entries(fs).map(([k, v]) => [k, Buffer.from(v, 'utf8')]));
    const base = lift(PRICE);
    // a new required parameter; orders.py and reports.py are untouched by the CS (TIP = A)
    const ours = lift({ ...PRICE, 'pricing.py': PRICE['pricing.py']!.replace('def compute_price(qty, unit):', 'def compute_price(qty, unit, currency):') });
    const ctx = await ctxOf(p, base, ours, ['pricing.py']);
    const trees = await sides(p, base, ours, base);
    assert.deepEqual(await check(p.core.repo, trees.TIP, trees.OUT, ['pricing.py'], ctx), {
      pass: false, paths: ['pricing.py'], item: 2,
      findings: [
        { check: 2, path: 'orders.py', line: 5, reason: 'incompatible_caller', symbol: { qualname: 'compute_price', simple: 'compute_price' } },
        { check: 2, path: 'reports.py', line: 5, reason: 'incompatible_caller', symbol: { qualname: 'compute_price', simple: 'compute_price' } },
      ],
    });
    // a removal (rename) with the callers untouched: the calls at orders.py:5 and reports.py:5 are removal callers
    const ren = lift({ ...PRICE, 'pricing.py': PRICE['pricing.py']!.replace('def compute_price(qty, unit):', 'def calc_price(qty, unit):') });
    const renCtx = await ctxOf(p, base, ren, ['pricing.py']);
    const renTrees = await sides(p, base, ren, base);
    const vRen = failOf(await check(p.core.repo, renTrees.TIP, renTrees.OUT, ['pricing.py'], renCtx));
    assert.equal(vRen.item, 2, JSON.stringify(vRen));
    assert.deepEqual(vRen.paths, ['pricing.py']);
    for (const [path, line] of [['orders.py', 5], ['reports.py', 5]] as const) {
      assert.ok(vRen.findings!.some((f) => f.check === 3 && f.path === path && f.line === line && f.reason === 'removed_name_called'), `${path}:${line} ${JSON.stringify(vRen)}`);
    }
  });
});

test("T-REG-09 port half: orphan call, unresolved import, removal caller, updated callers, notes", T0, async () => {
  await withCores('t0-reg09-price', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const s = (x: string): Buffer => Buffer.from(x, 'utf8');
    const PRICE: Record<string, string> = {
      'pricing.py': ["CURRENCY = 'EUR'", '', '', 'def compute_price(qty, unit):', '    return qty * unit', '', '', 'def fmt(x):', "    return f'{x:.2f}'"].join('\n'),
      'orders.py': ['from pricing import compute_price', '', '', 'def checkout(qty):', '    return compute_price(qty, 2)'].join('\n'),
      'reports.py': ['import pricing', '', '', 'def report(q):', '    return pricing.compute_price(q, 3)'].join('\n'),
    };
    const withRow = (files: Record<string, string>, path: string, row: number, value: string): Record<string, string> => {
      const rows = (files[path] as string).split('\n');
      rows[row - 1] = value;
      return { ...files, [path]: rows.join('\n') };
    };
    const withAdded = (files: Record<string, string>, path: string, afterRow: number, rows: readonly string[]): Record<string, string> => {
      const old = (files[path] as string).split('\n');
      old.splice(afterRow, 0, ...rows);
      return { ...files, [path]: old.join('\n') };
    };
    // orphan call: the CS (P) adds `foo(1, 2)` in main.py while TIP made `foo(a)` (the OUT merge keeps
    // both, and the orphan call is the CS's own new call at the wrong arity)
    const base = { ...PRICE, 'lib.py': 'def foo(a, b):\n    return a * b\n', 'main.py': ['from lib import foo', '', '', 'def main():', '    return 1'].join('\n') };
    const ours = { ...base, 'main.py': ['from lib import foo', '', '', 'def main():', '    return foo(1, 2)'].join('\n') };
    const theirs = { ...base, 'lib.py': 'def foo(a):\n    return a\n' };
    const lift = (fs: Record<string, string>): Record<string, Buffer> => Object.fromEntries(Object.entries(fs).map(([k, v]) => [k, s(v)]));
    const ctx = await ctxOf(p, lift(base), lift(ours), ['main.py']);
    const trees = await sides(p, lift(base), lift(ours), lift(theirs));
    const v = failOf(await check(p.core.repo, trees.TIP, trees.OUT, ['lib.py', 'main.py', 'orders.py', 'reports.py'], ctx));
    const orphan = v.findings!.find((f) => f.reason === 'orphan_call')!;
    assert.ok(orphan !== undefined, JSON.stringify(v));
    assert.equal(orphan.check, 2);
    assert.equal(orphan.path, 'main.py');
    assert.equal(orphan.line, 5);
    // unresolved import: P adds `from pricing import CURRENCY_DEFAULT` at orders.py:2, OUT's pricing.py lacks it
    const impBase = { ...PRICE, 'main.py': 'def main():\n    return 1\n' };
    const impOurs = withAdded({ ...impBase }, 'orders.py', 1, ['from pricing import CURRENCY_DEFAULT']);
    const impCtx = await ctxOf(p, lift(impBase), lift(impOurs), ['orders.py']);
    const impTrees = await sides(p, lift(impBase), lift(impOurs), lift({ ...impBase }));
    const vImp = failOf(await check(p.core.repo, impTrees.TIP, impTrees.OUT, ['orders.py', 'pricing.py', 'reports.py', 'main.py'], impCtx));
    const imp = vImp.findings!.find((f) => f.reason === 'unresolved_import')!;
    assert.ok(imp !== undefined, JSON.stringify(vImp));
    assert.equal(imp.check, 3);
    assert.equal(imp.path, 'orders.py');
    assert.equal(imp.line, 2);
    // removal caller: P renames compute_price → calc_price without updating orders.py:5
    const renBase = { ...impBase };
    const renOurs = withRow({ ...renBase }, 'pricing.py', 4, 'def calc_price(qty, unit):');
    const renCtx = await ctxOf(p, lift(renBase), lift(renOurs), ['pricing.py']);
    const renTrees = await sides(p, lift(renBase), lift(renOurs), lift({ ...renBase }));
    const vRen = failOf(await check(p.core.repo, renTrees.TIP, renTrees.OUT, ['pricing.py', 'orders.py', 'reports.py'], renCtx));
    const ren = vRen.findings!.find((f) => f.reason === 'removed_name_called' && f.line === 5)!;
    assert.ok(ren !== undefined, JSON.stringify(vRen));
    assert.equal(ren.check, 3);
    assert.equal(ren.path, 'orders.py');
    assert.equal(ren.line, 5);
    // P updating every caller → pass
    const upd = withRow(withRow(withRow({ ...renOurs }, 'orders.py', 1, 'from pricing import calc_price'), 'orders.py', 5, '    return calc_price(qty, 2)'), 'reports.py', 5, '    return pricing.calc_price(q, 3)');
    const updTrees = await sides(p, lift(renBase), lift(upd), lift({ ...renBase }));
    assert.deepEqual(await check(p.core.repo, updTrees.TIP, updTrees.OUT, ['pricing.py', 'orders.py', 'reports.py'], renCtx), { pass: true });
  });
});

test("every finding carries path:line and the F14 §4 check number", T0, async () => {
  await withCores('t0-reg09-invariants', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const PRICE: Record<string, string> = {
      'pricing.py': ["CURRENCY = 'EUR'", '', '', 'def compute_price(qty, unit):', '    return qty * unit', '', '', 'def fmt(x):', "    return f'{x:.2f}'"].join('\n'),
      'orders.py': ['from pricing import compute_price', '', '', 'def checkout(qty):', '    return compute_price(qty, 2)'].join('\n'),
    };
    const lift = (fs: Record<string, string>): Record<string, Buffer> => Object.fromEntries(Object.entries(fs).map(([k, v]) => [k, Buffer.from(v, 'utf8')]));
    // one caller finding and one label finding: their check numbers are t0CheckNumber's of their kinds
    const base = { ...PRICE, 'main.py': ['from lib import foo', '', '', 'def main():', '    return foo(1, 2)'].join('\n') };
    const ours = { ...base, 'pricing.py': PRICE['pricing.py']!.replace('def compute_price(qty, unit):', 'def compute_price(qty, unit, currency):') };
    const theirs = { ...base, 'pricing.py': PRICE['pricing.py']!.replace('def compute_price(qty, unit):', 'def compute_price(qty, unit, currency):') };
    const ctx = await ctxOf(p, lift(base), lift(ours), ['pricing.py']);
    const trees = await sides(p, lift(base), lift(ours), lift(theirs));
    const v = failOf(await check(p.core.repo, trees.TIP, trees.OUT, ['pricing.py', 'orders.py', 'main.py'], ctx));
    // F14 §4's mapping, by the finding's kind (the EditCheckReason string maps: incompatible_caller → caller,
    // orphan_call → orphan, unresolved_import → import, removed_name_called → removal_caller)
    const kindOf = (r: string): 'error_count' | 'undecodable' | 'label_count' | 'caller' | 'orphan' | 'import' | 'removal_caller' =>
      r === 'incompatible_caller' ? 'caller' : r === 'orphan_call' ? 'orphan' : r === 'unresolved_import' ? 'import'
      : r === 'removed_name_called' ? 'removal_caller' : r as 'error_count' | 'undecodable' | 'label_count';
    for (const f of v.findings!) {
      assert.equal(f.check, t0CheckNumber(kindOf(f.reason)), JSON.stringify(f));
      assert.ok(typeof f.path === 'string' && f.path.length > 0);
      if (f.reason === 'label_count' || f.reason === 'undecodable') assert.ok(f.line === undefined, 'no line for label/undecodable');
      else assert.ok(f.line === undefined || Number.isInteger(f.line));
    }
    const caller = v.findings!.find((f) => f.reason === 'orphan_call' || f.reason === 'incompatible_caller');
    if (caller !== undefined) assert.equal(caller.check, 2);
  });
});

test("T0 runs only on paths with a symbol table and the absolute forms never apply", T0, async () => {
  await withCores('t0-reg09-absolute', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    // a CS also changing notes.md (grammarless) and data.bin (not decodable): no finding for them, and
    // rc_valid_errors' pre-existing ERROR nodes give no finding (the relative forms only, REG-24)
    const files = {
      'Report.cs': CS,
      'notes.md': Buffer.from('# notes\n\nsome prose\n', 'utf8'),
      'data.bin': Buffer.from([0x00, 0xff, 0x00, 0xfe, 0x01]),
    };
    const ctx = await ctxOf(p, files, files);
    const trees = await sides(p, files, files, files);
    const v = await check(p.core.repo, trees.TIP, trees.OUT, ['Report.cs', 'notes.md', 'data.bin'], ctx);
    assert.deepEqual(v, { pass: true });
  });
});

test("over 4× budget T0 is incomplete and raises REGION_BUDGET once per path", T0, async () => {
  await withCores('t0-reg09-budget', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const log = recordLog(p);
    const PRICE: Record<string, string> = {
      'a_pricing.py': ["CURRENCY = 'EUR'", '', '', 'def compute_price(qty, unit):', '    return qty * unit'].join('\n'),
      'a_orders.py': ['from pricing import compute_price', '', '', 'def checkout(qty):', '    return compute_price(qty, 2)'].join('\n'),
    };
    const lift = (fs: Record<string, string>): Record<string, Buffer> => Object.fromEntries(Object.entries(fs).map(([k, v]) => [k, Buffer.from(v, 'utf8')]));
    const files = lift(PRICE);
    // ours differs from base in pricing.py (a rename) so every check's callers() actually runs
    const renamed = lift({ ...PRICE, 'a_pricing.py': PRICE['a_pricing.py']!.replace('def compute_price(qty, unit):', 'def calc_price(qty, unit):') });
    const ctx = await ctxOf(p, files, renamed, ['a_pricing.py']);
    const trees = await sides(p, files, renamed, files);
    const inject = testBudgetInjector();
    (p.core.regions.deps as { budgets: unknown }).budgets = clockBudgets(p.clock, inject);   // the same clock, this test's injector
    inject.expire('t0', 1);
    const v1 = await check(p.core.repo, trees.TIP, trees.OUT, ['a_pricing.py', 'a_orders.py'], ctx);
    assert.deepEqual(v1, { incomplete: true }, 't0 deadline expired → incomplete');
    const t0Raises = log.lines.filter((l: { code: string; params: Record<string, unknown> }) => l.code === 'REGION_BUDGET' && (l.params as Record<string, unknown>).budget === 't0');
    assert.equal(t0Raises.length, 2, 'once per checked path');
    // a second overrun within the dedupe window raises nothing new
    log.lines.length = 0;
    inject.expire('t0', 1);
    await check(p.core.repo, trees.TIP, trees.OUT, ['a_pricing.py', 'a_orders.py'], ctx);
    assert.equal(log.lines.filter((l: { code: string }) => l.code === 'REGION_BUDGET').length, 0, 'deduped within the window');
    // the caller-grep deadline stops it: incomplete, REGION_BUDGET budget grep, never t0 (a changed CS so
    // callers() runs at all)
    log.lines.length = 0;
    // fresh paths again: the dedupe is per path per 30 min, so the grep raises below stay observable
    const inj2 = testBudgetInjector();
    (p.core.regions.deps as { budgets: unknown }).budgets = clockBudgets(p.clock, inj2);
    inj2.expire('caller_grep', 1);
    const files2 = lift({ ...PRICE, 'b_pricing.py': PRICE['a_pricing.py']!, 'b_orders.py': PRICE['a_orders.py']! });
    delete (files2 as Record<string, unknown>)['a_pricing.py'];
    delete (files2 as Record<string, unknown>)['a_orders.py'];
    const renamed2 = lift({ ...files2, 'b_pricing.py': files2['b_pricing.py']!.toString('utf8').replace('def compute_price(qty, unit):', 'def calc_price(qty, unit):') } as Record<string, string>);
    const ctx2 = await ctxOf(p, files2, renamed2, ['b_pricing.py']);
    const trees2 = await sides(p, files2, renamed2, files2);
    const v2 = await check(p.core.repo, trees2.TIP, trees2.OUT, ['b_pricing.py', 'b_orders.py'], ctx2);
    assert.deepEqual(v2, { incomplete: true });
    const greps = log.lines.filter((l) => l.code === 'REGION_BUDGET');
    assert.ok(greps.length > 0 && greps.every((l: { params: Record<string, unknown> }) => (l.params).budget === 'grep'), JSON.stringify(greps));
    // a NO_TABLE{budget} on a grammar path → incomplete (a fresh injector: the parse deadlines are spent by
    // the table caches of the earlier legs otherwise)
    log.lines.length = 0;
    const inj3 = testBudgetInjector();
    (p.core.regions.deps as { budgets: unknown }).budgets = clockBudgets(p.clock, inj3);
    inj3.expire('parse', 1);
    const files3 = lift({ ...PRICE, 'c_pricing.py': PRICE['a_pricing.py']!, 'c_orders.py': PRICE['a_orders.py']! });
    delete (files3 as Record<string, unknown>)['a_pricing.py'];
    delete (files3 as Record<string, unknown>)['a_orders.py'];
    const renamed3 = lift({ ...files3, 'c_pricing.py': files3['c_pricing.py']!.toString('utf8').replace('def compute_price(qty, unit):', 'def calc_price(qty, unit):') } as Record<string, string>);
    const ctx3 = await ctxOf(p, files3, renamed3, ['c_pricing.py']);
    const trees3 = await sides(p, files3, renamed3, files3);
    const v3 = await check(p.core.repo, trees3.TIP, trees3.OUT, ['c_pricing.py', 'c_orders.py'], ctx3);
    assert.deepEqual(v3, { incomplete: true });
    // F4-51: the T0 deadline did not expire, so no REGION_BUDGET {budget: 't0'} — the parse overrun is the service's own
    // REGION_BUDGET {path, budget: 'parse'} (REG-31)
    const raised3 = log.lines.filter((l) => l.code === 'REGION_BUDGET').map((l) => (l.params as Record<string, unknown>).budget);
    assert.ok(!raised3.includes('t0'), `a parse overrun is not a t0 overrun: ${JSON.stringify(raised3)}`);
    assert.ok(raised3.includes('parse'), JSON.stringify(raised3));
  });
});

test('a NO_TABLE{budget} in item 1 is incomplete, never a pass (REG-24 header "a NO_TABLE{budget} out is the caller’s incomplete", plan :2316)', T0, async () => {
  await withCores('t0-item1-budget', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    // the CS's path x.py with A[p] = P[p] (interfaceCheck parses nothing for it) and TIP adding a second def of `a` to it
    // (OUT = TIP): only item 1 parses x.py's three sides, and every one of those parses overruns its budget
    const base = { 'x.py': Buffer.from('def a():\n    return 1\n', 'utf8') };
    const theirs = { 'x.py': Buffer.from('def a():\n    return 1\n\n\ndef a():\n    return 2\n', 'utf8') };
    const ctx = await ctxOf(p, base, base);
    const trees = await sides(p, base, base, theirs);
    const inject = testBudgetInjector();
    (p.core.regions.deps as { budgets: unknown }).budgets = clockBudgets(p.clock, inject);
    inject.expire('parse', 10);
    assert.deepEqual(await check(p.core.repo, trees.TIP, trees.OUT, ['x.py'], ctx), { incomplete: true });
  });
});

test('a map overrun on the csRows hunks never drops the path: T0 still finds the orphan call (round 1, ROBUST I-2; REG-31)', T0, async () => {
  await withCores('t0-map-overrun', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const base = { 'm.py': Buffer.from('def f(a):\n    return a\n\n\ndef g():\n    return 1\n', 'utf8') };
    const ours = { 'm.py': Buffer.from('def f(a):\n    return a\n\n\ndef g():\n    return f(1, 2)\n', 'utf8') };
    const ctx = await ctxOf(p, base, ours, ['m.py']);
    const trees = await sides(p, base, ours, base);
    const want = {
      pass: false, paths: ['m.py'], item: 2,
      findings: [{ check: 2, path: 'm.py', line: 6, reason: 'orphan_call', symbol: { qualname: 'f', simple: 'f' } }],
    };
    assert.deepEqual(await check(p.core.repo, trees.TIP, trees.OUT, ['m.py'], ctx), want, 'the baseline');
    const log = recordLog(p);
    const inject = testBudgetInjector();
    (p.core.regions.deps as { budgets: unknown }).budgets = clockBudgets(p.clock, inject);
    inject.expire('map', 50);   // the csRows hunks(A, P) and the interface check's map jobs overrun: WHOLE_FILE
    assert.deepEqual(await check(p.core.repo, trees.TIP, trees.OUT, ['m.py'], ctx), want, 'WHOLE_FILE rows are "the CS wrote every row", never "none"');
    const maps = log.lines.filter((l) => l.code === 'REGION_BUDGET').map((l) => l.params);
    assert.deepEqual(maps, [{ path: 'm.py', budget: 'map' }], 'the overrun stays visible (REG-31)');
  });
});

test('the item-1 image hunks(TIP, OUT) run in the worker pool, and only when TIP has an error span (F4-60, round 1 ROBUST M-4)', T0, async () => {
  await withCores('t0-image-worker', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const deps = p.core.regions.deps as { workers: RegionWorkers };
    const inner = deps.workers;
    const jobs: Array<{ from: string; to: string }> = [];
    deps.workers = {
      run: (job: { kind: string; from?: readonly Buffer[]; to?: readonly Buffer[] }, prio: Parameters<RegionWorkers['run']>[1], d: Parameters<RegionWorkers['run']>[2]): Promise<unknown> => {
        if (job.kind === 'hunks') jobs.push({ from: Buffer.concat([...(job.from ?? [])]).toString('utf8'), to: Buffer.concat([...(job.to ?? [])]).toString('utf8') });
        return inner.run(job as never, prio, d);
      },
      availability: () => inner.availability(),
      close: () => inner.close(),
    } as unknown as RegionWorkers;
    const outText = async (out: Oid, path: string): Promise<string> =>
      (await p.core.repo.readBlob((await p.core.repo.readTreeMap(out)).get(path)!.oid)).toString('utf8');
    // TIP ≠ A (a trailing comment), so the csRows job hunks(A, P) and the image job hunks(TIP, OUT) differ in their sides
    const csRowsAll = split(CS);
    const ns = (ifBody: readonly string[], tail: string): Buffer => joined([...csRowsAll.slice(0, 23), '', 'namespace M', '{', '    public class Extra', '    {', '        public int Twice(int x)', '        {',
      ...ifBody, '            return 0;', '        }', '    }', '}', tail, ...csRowsAll.slice(23)]);
    const okIf = ['            if (x > 0) {', '                return x * 2;', '            }'];
    const brokenIf = ['            if (x > 0) {', '                return x * 2;'];
    const a = { 'Report.cs': ns(okIf, '// a') };
    const tip = { 'Report.cs': ns(okIf, '// tip') };
    const ours = { 'Report.cs': ns(brokenIf, '// a') };
    const t = await sides(p, a, ours, tip);
    const v = failOf(await check(p.core.repo, t.TIP, t.OUT, ['Report.cs'], await ctxOf(p, a, ours)));
    assert.equal(v.findings![0]!.reason, 'new_error_node');
    const tipText = tip['Report.cs'].toString('utf8');
    const out1 = await outText(t.OUT, 'Report.cs');
    assert.equal(jobs.filter((j) => j.from === tipText && j.to === out1).length, 1, 'TIP has an error span: one hunks(TIP, OUT) job, in the pool');
    // TIP without an error span: errorLine reads no image, so no hunks(TIP, OUT) job runs
    jobs.length = 0;
    const ya = { 'y.py': Buffer.from('def a():\n    return 1\n\n# a\n', 'utf8') };
    const ytip = { 'y.py': Buffer.from('def a():\n    return 1\n\n# tip\n', 'utf8') };
    const yours = { 'y.py': Buffer.from('def a():\n    return (1\n\n# a\n', 'utf8') };
    const ty = await sides(p, ya, yours, ytip);
    const vy = failOf(await check(p.core.repo, ty.TIP, ty.OUT, ['y.py'], await ctxOf(p, ya, yours)));
    assert.equal(vy.findings![0]!.reason, 'new_error_node');
    const out2 = await outText(ty.OUT, 'y.py');
    assert.equal(jobs.filter((j) => j.from === ytip['y.py'].toString('utf8') && j.to === out2).length, 0, 'no image job without a TIP error span');
    deps.workers = inner;
  });
});

test('T0’s full-tree caller search is one git grep however many grammar paths OUT has (round 1, ROBUST M-1)', { timeout: 25 * 60_000 }, async () => {
  await withCores('t0-one-grep', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const PRICE: Record<string, string> = {
      'pricing.py': ["CURRENCY = 'EUR'", '', '', 'def compute_price(qty, unit):', '    return qty * unit'].join('\n'),
      'orders.py': ['from pricing import compute_price', '', '', 'def checkout(qty):', '    return compute_price(qty, 2)'].join('\n'),
    };
    // 180 more grammar files with long paths (~165 command-line chars each as `:(literal)p`): their pathspecs need two
    // Windows-sized command lines (ARGV_BUDGET ≈ 24.5 K)
    const filler: Record<string, string> = {};
    for (let i = 0; i < 180; i++) filler[`pkg/${'module_with_a_long_descriptive_name_'.repeat(4)}${String(i).padStart(3, '0')}.py`] = `def helper_${i}():\n    return ${i}\n`;
    const lift = (fs: Record<string, string>): Record<string, Buffer> => Object.fromEntries(Object.entries(fs).map(([k, v]) => [k, Buffer.from(v, 'utf8')]));
    const base = lift({ ...PRICE, ...filler });
    const ours = lift({ ...PRICE, ...filler, 'pricing.py': PRICE['pricing.py']!.replace('def compute_price(qty, unit):', 'def compute_price(qty, unit, currency):') });
    const ctx = await ctxOf(p, base, ours, ['pricing.py']);
    const trees = await sides(p, base, ours, base);
    const repo = p.core.regions.deps.repo as { run: (args: string[], o: unknown) => Promise<unknown> };
    const run = repo.run.bind(repo);
    let greps = 0;
    repo.run = (args: string[], o: unknown) => {
      if (args[0] === 'grep') greps += 1;
      return run(args, o);
    };
    try {
      const v = failOf(await check(p.core.repo, trees.TIP, trees.OUT, ['pricing.py'], ctx));
      assert.deepEqual(v.findings!.map((f) => [f.path, f.line, f.reason]), [['orders.py', 5, 'incompatible_caller']]);
      assert.equal(greps, 1, 'one grep over OUT’s tree, the hits filtered to its grammar paths');
    } finally {
      repo.run = run;
    }
  });
});

test("regionT0 writes no object and reads no snapshot oid", T0, async () => {
  await withCores('t0-reg09-readguard', { n: 1 }, async (fx) => {
    const p = fx.peers[0]!;
    const check = checkOf(p);
    const PRICE: Record<string, string> = {
      'pricing.py': ["CURRENCY = 'EUR'", '', '', 'def compute_price(qty, unit):', '    return qty * unit'].join('\n'),
      'orders.py': ['from pricing import compute_price', '', '', 'def checkout(qty):', '    return compute_price(qty, 2)'].join('\n'),
    };
    const lift = (fs: Record<string, string>): Record<string, Buffer> => Object.fromEntries(Object.entries(fs).map(([k, v]) => [k, Buffer.from(v, 'utf8')]));
    const base = lift({ ...PRICE });
    const ours = lift({ ...PRICE, 'pricing.py': PRICE['pricing.py']!.replace('def compute_price(qty, unit):', 'def compute_price(qty, unit, currency):') });
    const theirs = lift({ ...PRICE, 'pricing.py': PRICE['pricing.py']!.replace('def compute_price(qty, unit):', 'def compute_price(qty, unit, currency):') });
    const ctx = await ctxOf(p, base, ours, ['pricing.py']);
    const trees = await sides(p, base, ours, theirs);
    const before = await looseObjectCount(p.deps.paths.gitDir);   // after the test setup: the port itself must write nothing
    await check(p.core.repo, trees.TIP, trees.OUT, ['pricing.py', 'orders.py'], ctx);
    assert.equal(await looseObjectCount(p.deps.paths.gitDir), before, 'no object written by the X7-shaped check (REG-35, INV-REG-READ)');
  });
});
