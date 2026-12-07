// The conflict function's grammar hooks (Plan 4 Task 9; I-DAT-05, I-DAT-17, P-DAT-02, F-DAT-03, DAT-42;
// R2-B04, B2-07, OQ-22, 2Q-08, 2X-18; R4-47): Plan 2's conflict() over a test-local hook binding of the shape
// Task 15's regionConflictHooks takes — hasGrammar = languageOf(p) !== null and that language 'ok' in
// availability(); need from RegionService.table(s2); tripwire = regionTripwire(table(s3), table(s2),
// table(out), decodes) with out registered in the SnapshotStore under hashRouteC(repo, out, false) and a
// deadline('parse') per parse; ctx.ref answers null unless a test says otherwise (Plan 2's canon keeps the
// block's bytes). L-REGION-WRITE: hashRouteC(…, false) writes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { conflict, concatMarkerSize, type ConflictCtx, type ConflictVerdict, type Stage } from '../../src/data/conflict.js';
import { conflictMarkerRows, rows, stripEnding, hasBom } from '../../src/data/rows.js';
import { ABSENT, parseOid, type Oid } from '../../src/git/oid.js';
import { languageOf } from '../../src/regions/runtime.js';
import { testBudgetInjector, type BudgetInjector } from '../../src/regions/budgets.js';
import { regionTripwire } from '../../src/regions/tripwire.js';
import type { TableOrNone } from '../../src/regions/types.js';
import { testSnapshot } from '../helpers/regionRuntime.js';
import { unitService, type UnitService } from '../helpers/regionUnitService.js';
import { makeRepoFixture, type RepoFixture } from '../helpers/repoFixture.js';

const T0 = { timeout: 10 * 60_000 };
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const UNIT_EPOCH_BASE = parseOid('e'.repeat(40));

async function blob(f: RepoFixture, content: string | Buffer): Promise<Oid> {
  return f.repo.hashBytes(typeof content === 'string' ? Buffer.from(content, 'utf8') : content, true);
}

const decodes = (b: Buffer): boolean => {
  try {
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b);
    return true;
  } catch {
    return false;
  }
};

/** Row contents, endings ignored, row 1's BOM removed. */
function rowKeys(b: Buffer): string[] {
  return rows(b).map((r, i) => {
    const x = i === 0 && hasBom(r) ? r.subarray(3) : r;
    return stripEnding(x).toString('latin1');
  });
}

interface GrammarHooks {
  hasGrammar(p: string): boolean;
  need(p: string, s2: Stage, firstNonBlankRow: number): Promise<0 | 1 | 2>;
  tripwire(p: string, s3: Stage, s2: Stage, out: Buffer): Promise<boolean>;
  tieBreak(p: string, s1: Stage, s2: Stage, s3: Stage): Promise<'k4' | 'breach'>;
}

/** Calls counted per hook (the tieBreak count and need's arguments are asserted). */
interface HookSpy {
  calls: { tieBreak: Array<[string, Stage, Stage, Stage]>; need: Array<[string, Stage, number]> };
  hooks: GrammarHooks;
}

/**
 * The grammar-hook binding over a unitService (a DiskSnapshotId per side, no object written; the repo is
 * never called for a table). injector = the test's (a parse overrun makes every parse deadline expire).
 */
async function grammarCtx(
  f: RepoFixture,
  refs: Record<string, Buffer | null>,
  o: { glob?: (p: string) => boolean; injector?: BudgetInjector; needOverride?: GrammarHooks['need']; tripwireOverride?: GrammarHooks['tripwire']; service?: UnitService } = {},
): Promise<ConflictCtx & { spy: HookSpy }> {
  // `service`: a unit service the caller owns and closes (a property run shares one across its cases)
  const u: UnitService = o.service ?? await unitService({ inject: o.injector });
  if (o.service === undefined) SERVICES.set(uSKey(ctxKey(f)), u);
  const tableOfBytes = async (bytes: Buffer | null): Promise<TableOrNone | null> => {
    if (bytes === null) return null;
    return u.s.table(u.snap('x.py', bytes), 'x.py', { epochBase: UNIT_EPOCH_BASE });
  };
  const hasGrammar = (p: string): boolean => {
    const lang = languageOf(p);
    return lang !== null && u.s.availability().get(lang) === 'ok';
  };
  // D9 step 3's need from RegionService.table(s2) (the binding of plan :2319): 2 for a top-level Python
  // def/class, 1 for a nested Python definition or a C#/JS/TS definition, 0 otherwise.
  const need: GrammarHooks['need'] = o.needOverride ?? (async (_p, s2, firstNonBlankRow) => {
    const b2 = await bytesOf(s2);
    const t = await tableOfBytes(b2);
    if (t === null || 'kind' in t) return 0;
    const unit = t.units.find((x) => x.leaf && !x.residue && x.ranges.some(([lo, hi]) => lo <= firstNonBlankRow && firstNonBlankRow <= hi));
    if (unit === undefined) return 0;
    const k = unit.kind;
    if (t.grammar === 'python') return k === 'function' || k === 'class' ? 2 : k === 'method' ? 1 : 0;
    return ['function', 'class', 'method', 'ctor', 'dtor', 'property', 'indexer', 'event', 'field', 'operator', 'type'].includes(k) ? 1 : 0;
  });
  const bytesOf = async (st: Stage): Promise<Buffer | null> => (st === ABSENT ? null : f.repo.readBlob(st));
  const tripwire: GrammarHooks['tripwire'] = o.tripwireOverride ?? (async (_p, s3, s2, out) => {
    const [b3, b2] = await Promise.all([bytesOf(s3), bytesOf(s2)]);
    const [t3, t2, to] = await Promise.all([tableOfBytes(b3), tableOfBytes(b2), tableOfBytes(out)]);
    if (to === null) return true;                  // no out side at all → nothing to violate
    if ('kind' in to) return false;                // the parse did not complete (NO_TABLE, a budget overrun included) → the tripwire fails
    return regionTripwire(t3, t2, to, { theirs: b3 !== null && decodes(b3), out: decodes(out) }).length === 0;
  });
  const spy: HookSpy = { calls: { tieBreak: [], need: [] }, hooks: { hasGrammar, need, tripwire, tieBreak: async () => 'k4' } };
  const spyHooks: GrammarHooks = {
    ...spy.hooks,
    need: async (p, s2, row) => {
      spy.calls.need.push([p, s2, row]);
      return need(p, s2, row);
    },
    tieBreak: async (p, s1, s2, s3) => {
      spy.calls.tieBreak.push([p, s1, s2, s3]);
      return spy.hooks.tieBreak(p, s1, s2, s3);
    },
  };
  const ctx: ConflictCtx = {
    repo: f.repo,
    isText: () => true,
    insertionMerge: o.glob ?? (() => false),
    concatAllowed: true,
    localOnly: () => false,
    ref: async (p) => refs[p] ?? null,
    write: true,
    ...spyHooks,
  };
  return { ...ctx, spy } as ConflictCtx & { spy: HookSpy };
}

/** The unit services of grammarCtx, to close at a test's end (keyed by the fixture root). */
const SERVICES = new Map<string, UnitService>();
function ctxKey(f: RepoFixture): string {
  return f.root;
}
function uSKey(k: string): string {
  return k;
}
async function closeServices(f: RepoFixture): Promise<void> {
  const u = SERVICES.get(ctxKey(f));
  if (u !== undefined) {
    SERVICES.delete(ctxKey(f));
    await u.close();
  }
}

function takeTip(entry: Stage, s1: Stage, s2: Stage, s3: Stage): ConflictVerdict {
  return { kind: 'TAKE_TIP', entry, stages: { s1, s2, s3 } };
}

async function concatBytes(f: RepoFixture, v: ConflictVerdict): Promise<Buffer> {
  assert.equal(v.kind, 'CONCAT', `expected CONCAT, got ${JSON.stringify(v)}`);
  return f.repo.readBlob((v as { kind: 'CONCAT'; blob: Oid }).blob);
}

/** D9 tripwire legs (i) and (iii) re-checked by the test itself (P-DAT-02's own side check). */
function assertLegs(out: Buffer, stages: Buffer[]): void {
  if (stages.every(decodes)) assert.ok(decodes(out), 'leg (i): the output decodes as UTF-8');
  const known = new Set(stages.flatMap(rowKeys));
  for (const k of rowKeys(out)) {
    if (/^[\t\n\v\f\r ]*$/u.test(k)) continue;
    assert.ok(known.has(k), `leg (iii): output row ${JSON.stringify(k)} occurs in s1, s2 or s3`);
  }
}

/** The base of the I-DAT-05 EOF-append race. */
const EOF_BASE = 'def a():\n    pass\n';
const TIP_APPEND = 'def tip_helper():\n    return 1\n';
const LOCAL_APPEND = 'def local_helper():\n    return 2\n';

// ---- I-DAT-05 --------------------------------------------------------------------------------------------------------------

test('I-DAT-05 grammar half: an EOF-append race concats with the definition separator', T0, async () => {
  const f = await makeRepoFixture('cg-eof');
  try {
    const A = await blob(f, EOF_BASE);
    const s2 = await blob(f, EOF_BASE + LOCAL_APPEND);
    const s3 = await blob(f, EOF_BASE + TIP_APPEND);
    const ctx = await grammarCtx(f, { 'p.py': Buffer.from(EOF_BASE) });
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    const out = await concatBytes(f, v);
    assert.equal(out.toString('utf8'), `${EOF_BASE}${TIP_APPEND}\n\n${LOCAL_APPEND}`, 'T first, then need = 2 blank rows, then L');
    assertLegs(out, [Buffer.from(EOF_BASE), Buffer.from(EOF_BASE + LOCAL_APPEND), Buffer.from(EOF_BASE + TIP_APPEND)]);
    assert.equal(conflictMarkerRows(out).size, 0);
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('I-DAT-05 grammar half: an import-block race concats with no separator', T0, async () => {
  const f = await makeRepoFixture('cg-import');
  try {
    const base = 'import os\nimport sys\n\n\ndef a():\n    pass\n';
    const A = await blob(f, base);
    const s2 = await blob(f, 'import os\nimport sys\nimport re\n\n\ndef a():\n    pass\n');
    const s3 = await blob(f, 'import os\nimport sys\nimport json\n\n\ndef a():\n    pass\n');
    const ctx = await grammarCtx(f, { 'p.py': Buffer.from(base) });
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    const out = await concatBytes(f, v);
    assert.equal(out.toString('utf8'), 'import os\nimport sys\nimport json\nimport re\n\n\ndef a():\n    pass\n', 'need = 0 for import rows');
    assertLegs(out, [Buffer.from(base), Buffer.from('import os\nimport sys\nimport re\n\n\ndef a():\n    pass\n'), Buffer.from('import os\nimport sys\nimport json\n\n\ndef a():\n    pass\n')]);
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('I-DAT-05 grammar half: two different helper definitions fall through to TAKE_TIP', T0, async () => {
  const f = await makeRepoFixture('cg-fall');
  try {
    const A = await blob(f, EOF_BASE);
    const s2 = await blob(f, EOF_BASE + 'def helper(x):\n    return x\n');
    const s3 = await blob(f, EOF_BASE + 'def helper(y):\n    return -y\n');
    const ctx = await grammarCtx(f, { 'p.py': Buffer.from(EOF_BASE) });
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    // leg (ii) reports helper at 2 > max(1, 1) → TAKE_TIP, no fused blob written.
    assert.deepEqual(v, takeTip(s3, A, s2, s3));
    const fused = await f.repo.hashBytes(Buffer.from(`${EOF_BASE}def helper(y):\n    return -y\ndef helper(x):\n    return x\n`), false);
    assert.equal(await f.repo.hasObject(fused, 'blob'), false);
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

// ---- D9 (b) and step 3 -----------------------------------------------------------------------------------------------------

test('D9 (b): a grammar path qualifies without an insertionMerge glob, a grammarless one only with it', T0, async () => {
  const f = await makeRepoFixture('cg-b');
  try {
    const A = await blob(f, EOF_BASE);
    const s2 = await blob(f, EOF_BASE + LOCAL_APPEND);
    const s3 = await blob(f, EOF_BASE + TIP_APPEND);
    // With hasGrammar bound, the .py race concats with merge.insertionMerge empty.
    const ctxG = await grammarCtx(f, { 'p.py': Buffer.from(EOF_BASE) }, { glob: () => false });
    assert.equal((await conflict(ctxG, 'p.py', A, s2, s3, 'content')).kind, 'CONCAT', 'grammar path without a glob');
    // A grammarless path concats only when it matches the glob.
    const ctxM = await grammarCtx(f, { 'notes.md': Buffer.from(EOF_BASE) }, { glob: (p) => p === 'notes.md' });
    assert.equal((await conflict(ctxM, 'notes.md', A, s2, s3, 'content')).kind, 'CONCAT', 'grammarless path with the glob');
    const ctxNo = await grammarCtx(f, { 'notes.md': Buffer.from(EOF_BASE) }, { glob: () => false });
    assert.deepEqual(await conflict(ctxNo, 'notes.md', A, s2, s3, 'content'), takeTip(s3, A, s2, s3), 'grammarless path without the glob');
    // With no hook bound at all the .py race is TAKE_TIP as in Plan 2.
    const ctxPlan2: ConflictCtx = {
      repo: f.repo, isText: () => true, insertionMerge: () => false, concatAllowed: true, localOnly: () => false,
      ref: async (p) => (p === 'p.py' ? Buffer.from(EOF_BASE) : null), write: true,
    };
    assert.deepEqual(await conflict(ctxPlan2, 'p.py', A, s2, s3, 'content'), takeTip(s3, A, s2, s3), 'no hooks: Plan 2 behaviour');
    await closeServices(f);
    await closeServices(f);   // idempotent
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('D9 step 3 need per 03: 2, 1 or 0; firstNonBlankRow is L\u2019s first non-blank row\u2019s row in s2', T0, async () => {
  const f = await makeRepoFixture('cg-need');
  try {
    const firstRow = rows(Buffer.from(EOF_BASE)).length + 1;   // def local_helper stands at s2 row 3
    for (const want of [0, 1, 2] as const) {
      const A = await blob(f, EOF_BASE);
      const s2 = await blob(f, EOF_BASE + LOCAL_APPEND);
      const s3 = await blob(f, EOF_BASE + TIP_APPEND);
      const ctx = await grammarCtx(f, { 'p.py': Buffer.from(EOF_BASE) }, {
        needOverride: async (_p, _s2, row) => {
          assert.equal(row, firstRow, `firstNonBlankRow points at def local_helper\u2019s row in s2 (${row} vs ${firstRow})`);
          return want;
        },
      });
      const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
      assert.equal(v.kind, 'CONCAT', `scripted need ${want}`);
      const out = await concatBytes(f, v);
      assert.equal(out.toString('utf8'), `${EOF_BASE}${TIP_APPEND}${'\n'.repeat(want)}${LOCAL_APPEND}`, `need ${want} gives ${want} separator rows`);
      assert.equal(ctx.spy.calls.need.length, 1, 'need called once per concat');
    }
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('D9 step 3 need per region: an import-block insert and an EOF def append each get their own separator (F4-49)', T0, async () => {
  const f = await makeRepoFixture('cg-need-per-region');
  try {
    // Two regions in one unit: TIP and LOCAL each add an import after `import sys` (region 1, L = `import re`, need 0)
    // and each append a different top-level def at EOF (region 2, L = `def local_helper`, need 2).
    const base = 'import os\nimport sys\n\n\ndef a():\n    pass\n';
    const local = 'import os\nimport sys\nimport re\n\n\ndef a():\n    pass\n' + LOCAL_APPEND;
    const tip = 'import os\nimport sys\nimport json\n\n\ndef a():\n    pass\n' + TIP_APPEND;
    const A = await blob(f, base);
    const s2 = await blob(f, local);
    const s3 = await blob(f, tip);
    const ctx = await grammarCtx(f, { 'p.py': Buffer.from(base) });
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    const out = await concatBytes(f, v);
    assert.equal(out.toString('utf8'), `import os\nimport sys\nimport json\nimport re\n\n\ndef a():\n    pass\n${TIP_APPEND}\n\n${LOCAL_APPEND}`,
      'region 1 gets 0 blank rows (an import), region 2 gets 2 (a top-level def)');
    // need is asked once per region, each with its own L block's first non-blank row in s2 (row 3 `import re`, row 8 `def local_helper`)
    assert.deepEqual(ctx.spy.calls.need.map((c) => c[2]), [3, 8]);
    assertLegs(out, [Buffer.from(base), Buffer.from(local), Buffer.from(tip)]);
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

// ---- the conflict.ts:234 fix -----------------------------------------------------------------------------------------------

test('the D9 step-3 blank rows take the base row’s ending, LF when none (conflict.ts:234)', T0, async () => {
  const f = await makeRepoFixture('cg-234');
  try {
    // Vector 1 (base LF): the row before the region is the base row '    pass' with LF → the two
    // separator rows are LF.
    const base = Buffer.from(EOF_BASE, 'latin1');
    const A = await blob(f, base);
    const s2 = await blob(f, Buffer.from(EOF_BASE + LOCAL_APPEND, 'latin1'));
    const s3 = await blob(f, Buffer.from(EOF_BASE + TIP_APPEND, 'latin1'));
    const ctx = await grammarCtx(f, { 'p.py': base }, { glob: () => true });
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    assert.equal(v.kind, 'CONCAT', 'vector 1 concats');
    const outBytes = await f.repo.hashBytes(Buffer.from(`${EOF_BASE}${TIP_APPEND}

${LOCAL_APPEND}`, 'latin1'), true);
    assert.equal((v as { kind: 'CONCAT'; blob: Oid }).blob, outBytes, 'the separator rows are the two 0A blank rows');

    // Vector 2 (a CRLF base, no preceding row at the region): both sides insert a different top-level def
    // before row 1 → no base row precedes the region, so the blank rows' ending is the canon(ref) form here;
    // the raw concatBlock fallback is asserted by vector 1 (LF) and the unit test.
    const crlfBase = 'def a():\r\n    pass\r\n';
    const base2 = Buffer.from(crlfBase, 'latin1');
    const local2 = Buffer.from(LOCAL_APPEND + crlfBase, 'latin1');
    const tip2 = Buffer.from(TIP_APPEND + crlfBase, 'latin1');
    const A2 = await blob(f, base2);
    const s22 = await blob(f, local2);
    const s32 = await blob(f, tip2);
    const ctx2 = await grammarCtx(f, { 'p.py': base2 }, { glob: () => true });
    const v2 = await conflict(ctx2, 'p.py', A2, s22, s32, 'content');
    assert.equal(v2.kind, 'CONCAT', 'vector 2 concats');
    const out2Bytes = await f.repo.hashBytes(
      Buffer.from(TIP_APPEND.replace(/\n/gu, '\r\n') + '\r\n\r\n' + LOCAL_APPEND.replace(/\n/gu, '\r\n') + crlfBase, 'latin1'), true);
    assert.equal((v2 as { kind: 'CONCAT'; blob: Oid }).blob, out2Bytes, 'canon(ref CRLF): every row ends CRLF, the two blank rows included');
    // Vector 2 raw (round 1, SPEC M-2; plan :2325 "Plan 2 fell back to CRLF from the base form"): the same race with
    // ctx.ref = null, so canon keeps the bytes — no base row precedes the region, so the two blank rows are 0A, never the
    // CRLF of the base's file form
    const ctx2raw = await grammarCtx(f, {}, { glob: () => true });
    const v2raw = await conflict(ctx2raw, 'p.py', A2, s22, s32, 'content');
    const out2raw = await concatBytes(f, v2raw);
    assert.equal(out2raw.toString('latin1'), `${TIP_APPEND}\n\n${LOCAL_APPEND}${crlfBase}`, 'the separator rows are 0A 0A with no base row before the region');

  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

// ---- D9 step 5 leg (ii) and I-DAT-17 ----------------------------------------------------------------------------------------

test('D9 step 5 leg (ii) fails when a parse misses the 400 ms budget', T0, async () => {
  const f = await makeRepoFixture('cg-budget');
  try {
    const A = await blob(f, EOF_BASE);
    const s2 = await blob(f, EOF_BASE + LOCAL_APPEND);
    const s3 = await blob(f, EOF_BASE + TIP_APPEND);
    // The s3, s2 and out parses (3) start expired → the hook answers false → TAKE_TIP.
    const injector = testBudgetInjector();
    injector.expire('parse', 3);
    const ctx = await grammarCtx(f, { 'p.py': Buffer.from(EOF_BASE) }, { injector });
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    assert.deepEqual(v, takeTip(s3, A, s2, s3), 'an expired parse budget fails the tripwire, never CONCAT');
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});
test('I-DAT-17 with grammars: D8 step 0a accepts the merged output only when leg (ii) passes', T0, async () => {
  const f = await makeRepoFixture('cg-i17');
  try {
    const s1 = await blob(f, EOF_BASE);
    const s2 = await blob(f, EOF_BASE + LOCAL_APPEND);
    const s3 = await blob(f, EOF_BASE + TIP_APPEND + LOCAL_APPEND);
    const ctx = await grammarCtx(f, { 'src/mod.py': Buffer.from(EOF_BASE) }, { glob: () => false });
    const v = await conflict(ctx, 'src/mod.py', s1, s2, s3, 'content');
    assert.deepEqual(v, { kind: 'CONCAT', blob: s3 }, 'step 0a: TIP’s entry, no record');
    // LOCAL appends local_helper AND tip_helper (tip's row inside) — LOCAL is a superset: the merge is
    // clean (rc 0), so no conflict() call happens; the dup-label leg below is the leg-(ii) failure.
    // A post-capture edit that adds a second def tip_helper → leg (ii) fails → TAKE_TIP with a record.
    const s2d = await blob(f, EOF_BASE + 'def tip_helper():\n    return 2\n' + LOCAL_APPEND);
    const s3d = await blob(f, EOF_BASE + TIP_APPEND + LOCAL_APPEND);
    const vd = await conflict(ctx, 'src/mod.py', s1, s2d, s3d, 'content');
    assert.deepEqual(vd, takeTip(s3d, s1, s2d, s3d), 'leg (ii) fails on the duplicated label');
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('D8 step 4: tieBreak is called once per TAKE_TIP verdict and only then (contract addition 3, R4-47)', T0, async () => {
  const f = await makeRepoFixture('cg-tiebreak');
  try {
    const A = await blob(f, EOF_BASE);
    const s2 = await blob(f, EOF_BASE + 'def helper(x):\n    return x\n');
    const s3 = await blob(f, EOF_BASE + 'def helper(y):\n    return -y\n');
    const ctx = await grammarCtx(f, { 'p.py': Buffer.from(EOF_BASE) });
    // a scripted hook answering 'breach': the content TAKE_TIP (leg (ii) refuses the helper(x)/helper(y) concat) carries breach: true
    ctx.spy.hooks.tieBreak = async () => 'breach';
    assert.deepEqual(await conflict(ctx, 'p.py', A, s2, s3, 'content'), { kind: 'TAKE_TIP', entry: s3, stages: { s1: A, s2, s3 }, breach: true });
    assert.deepEqual(ctx.spy.calls.tieBreak, [['p.py', A, s2, s3]], 'called once with (path, s1, s2, s3)');
    // 'k4': no breach key
    ctx.spy.hooks.tieBreak = async () => 'k4';
    const k4 = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    assert.deepEqual(k4, takeTip(s3, A, s2, s3));
    assert.equal('breach' in k4, false);
    assert.equal(ctx.spy.calls.tieBreak.length, 2);
    // a binary unit and a modify/delete unit are TAKE_TIP verdicts too: one call each, with their stages
    assert.deepEqual(await conflict(ctx, 'img.bin', A, s2, s3, 'other'), takeTip(s3, A, s2, s3));
    assert.deepEqual(await conflict(ctx, 'p.py', A, ABSENT, s3, 'other'), takeTip(s3, A, ABSENT, s3));
    assert.deepEqual(ctx.spy.calls.tieBreak.slice(2), [['img.bin', A, s2, s3], ['p.py', A, ABSENT, s3]]);
    // never for CONCAT (the EOF-append race) or DEFER (a local_only path)
    const e2 = await blob(f, EOF_BASE + LOCAL_APPEND);
    const e3 = await blob(f, EOF_BASE + TIP_APPEND);
    assert.equal((await conflict(ctx, 'p.py', A, e2, e3, 'content')).kind, 'CONCAT');
    assert.deepEqual(await conflict({ ...ctx, localOnly: () => true }, 'p.py', A, s2, s3, 'content'), { kind: 'DEFER', reason: 'local_only_conflict' });
    assert.equal(ctx.spy.calls.tieBreak.length, 4, 'no call for CONCAT or DEFER');
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('no hooks: an absent tieBreak gives exactly Plan 2’s verdict object (no breach key)', T0, async () => {
  const f = await makeRepoFixture('cg-nohooks');
  try {
    const A = await blob(f, EOF_BASE);
    const s2 = await blob(f, EOF_BASE + 'def helper(x):\n    return x\n');
    const s3 = await blob(f, EOF_BASE + 'def helper(y):\n    return -y\n');
    const ctx: ConflictCtx = {
      repo: f.repo, isText: () => true, insertionMerge: () => false, concatAllowed: true, localOnly: () => false,
      ref: async (p) => (p === 'p.py' ? Buffer.from(EOF_BASE) : null), write: true,
      hasGrammar: () => true, need: async () => 0, tripwire: async () => false,
    };
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    assert.deepEqual(v, takeTip(s3, A, s2, s3));
    assert.equal('breach' in v, false, 'no breach key without the tieBreak hook');
  } finally {
    await f.cleanup();
  }
});

/**
 * P-DAT-02's generator and test-side check over one shared 8-name def vocabulary (F4-45): TIP and LOCAL draw their def
 * names from the same list, so a generated pair can define the same name with different header and body rows (no row
 * shared, so D9 step 2 qualifies and only leg (ii) can refuse the fused output). `tripwireOverride` replaces the hook
 * (F-DAT-03 disables leg (ii) through it); the property throws on the first output its test-side check refuses.
 */
async function pdat02(f: RepoFixture, o: { tripwireOverride?: GrammarHooks['tripwire']; numRuns: number; endOnFailure?: boolean }): Promise<{ CONCAT: number; TAKE_TIP: number; collisions: number }> {
  const names = ['alpha', 'beta', 'gamma', 'delta', 'eps', 'zeta', 'eta', 'theta'];
  // side-specific header and body rows: `def alpha(t):` / `    return t * 3` for TIP, `(l)` / `l * 3` for LOCAL
  const defRow = (n: string, side: 't' | 'l', i: number): string => `def ${n}(${side}):\n    return ${side} * ${i}\n`;
  const kinds = { CONCAT: 0, TAKE_TIP: 0, collisions: 0 };
  const hookService = await unitService();
  const recheck = await unitService();
  const ctx = await grammarCtx(f, {}, { service: hookService, ...(o.tripwireOverride === undefined ? {} : { tripwireOverride: o.tripwireOverride }) });
  const check = async (base: Buffer, local: Buffer, tip: Buffer, collides: boolean): Promise<void> => {
    if (collides) kinds.collisions++;
    const A = await blob(f, base);
    const s2 = await blob(f, local);
    const s3 = await blob(f, tip);
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    if (v.kind === 'TAKE_TIP') {
      kinds.TAKE_TIP++;
      assert.deepEqual(v, takeTip(s3, A, s2, s3), 'TAKE_TIP keeps TIP and records LOCAL as s2 = ours');
      return;
    }
    assert.equal(v.kind, 'CONCAT', JSON.stringify(v));
    kinds.CONCAT++;
    const out = await f.repo.readBlob((v as { kind: 'CONCAT'; blob: Oid }).blob);
    assertLegs(out, [base, local, tip]);
    const sides = new Set([...conflictMarkerRows(local), ...conflictMarkerRows(tip)]);
    for (const mk of conflictMarkerRows(out)) assert.ok(sides.has(mk), `no marker row absent from all inputs: ${JSON.stringify(mk)}`);
    // The test-side leg (ii) re-check through regionTripwire directly (not through the hook): every CONCAT output parses
    // and passes the relative forms against s3 and s2.
    const u = recheck;
    const t3 = await u.s.table(u.snap('x.py', tip), 'x.py', { epochBase: UNIT_EPOCH_BASE });
    const t2 = await u.s.table(u.snap('x.py', local), 'x.py', { epochBase: UNIT_EPOCH_BASE });
    const to = await u.s.table(u.snap('x.py', out), 'x.py', { epochBase: UNIT_EPOCH_BASE });
    assert.deepEqual(regionTripwire(t3, t2, to, { theirs: decodes(tip), out: decodes(out) }), [], 'leg (ii) re-check passes on the CONCAT output');
  };
  try {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          base: fc.constantFrom(EOF_BASE, 'import os\nimport sys\n\n\ndef a():\n    pass\n'),
          tipNames: fc.uniqueArray(fc.constantFrom(...names), { minLength: 1, maxLength: 2 }),
          localNames: fc.uniqueArray(fc.constantFrom(...names), { minLength: 1, maxLength: 2 }),
          variant: fc.constantFrom('eof', 'import', 'def'),
          crlf: fc.boolean(), bom: fc.boolean(),
        }),
        async ({ base, tipNames, localNames, variant, crlf, bom }) => {
          const wrap = (s: string): Buffer => {
            const body = crlf ? Buffer.from(s.split('\n').join('\r\n'), 'latin1') : Buffer.from(s, 'utf8');
            return bom ? Buffer.concat([BOM, body]) : body;
          };
          const block = (ns: readonly string[], side: 't' | 'l'): string =>
            ns.map((n, k) => (variant === 'import' ? `import ${n}_${side}\n` : defRow(n, side, k + 2))).join(variant === 'import' ? '' : '\n\n');
          const tipBlock = block(tipNames, 't');
          const localBlock = block(localNames, 'l');
          const tip = variant === 'def' ? `${tipBlock}\n\n${base}` : base + tipBlock;
          const local = variant === 'def' ? `${localBlock}\n\n${base}` : base + localBlock;
          await check(wrap(base), wrap(local), wrap(tip), variant !== 'import' && tipNames.some((n) => localNames.includes(n)));
        },
      ),
      { numRuns: o.numRuns, seed: 20260509, endOnFailure: o.endOnFailure === true },
    );
  } finally {
    await hookService.close();
    await recheck.close();
  }
  return kinds;
}

test('P-DAT-02 with leg (ii), one shared def vocabulary: every output is a fully checked concat or TAKE_TIP with s2 = ours', { timeout: 30 * 60_000 }, async () => {
  const f = await makeRepoFixture('cg-pdat02-shared');
  try {
    const kinds = await pdat02(f, { numRuns: 1_000 });
    assert.ok(kinds.CONCAT > 10 && kinds.TAKE_TIP > 10, `both outcomes reached: ${JSON.stringify(kinds)}`);
    assert.ok(kinds.collisions > 10, `the shared vocabulary generates same-name defs on both sides: ${JSON.stringify(kinds)}`);
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('P-DAT-02 with leg (ii): every output is a fully checked concat or TAKE_TIP with s2 = ours', T0, async () => {
  const f = await makeRepoFixture('cg-pdat02');
  try {
    const names = ['alpha', 'beta', 'gamma', 'delta', 'eps', 'zeta', 'eta', 'theta'];
    const defRow = (n: string, i: number): string => `def ${n}_${i}():
    return ${i}
`;
    const kinds = { CONCAT: 0, TAKE_TIP: 0 };
    // one hook service and one re-check service for the whole run (F4-45: a unit service per case made the 1,000 runs
    // overrun the 10-minute test timeout under load; the cases and every assertion are unchanged)
    const hookService = await unitService();
    const recheck = await unitService();
    const ctx = await grammarCtx(f, {}, { service: hookService });
    const check = async (base: Buffer, local: Buffer, tip: Buffer): Promise<void> => {
      const A = await blob(f, base);
      const s2 = await blob(f, local);
      const s3 = await blob(f, tip);
      const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
      if (v.kind === 'TAKE_TIP') {
        kinds.TAKE_TIP++;
        assert.deepEqual(v, takeTip(s3, A, s2, s3), 'TAKE_TIP keeps TIP and records LOCAL as s2 = ours');
        return;
      }
      kinds.CONCAT++;
      const out = await f.repo.readBlob((v as { kind: 'CONCAT'; blob: Oid }).blob);
      assertLegs(out, [base, local, tip]);
      const sides = new Set([...conflictMarkerRows(local), ...conflictMarkerRows(tip)]);
      for (const mk of conflictMarkerRows(out)) assert.ok(sides.has(mk), `no marker row absent from all inputs: ${JSON.stringify(mk)}`);
      // The test-side leg (ii) re-check through regionTripwire directly (not through the hook).
      const u: UnitService = recheck;
      const t3 = await u.s.table(u.snap('x.py', tip), 'x.py', { epochBase: UNIT_EPOCH_BASE });
      const t2 = await u.s.table(u.snap('x.py', local), 'x.py', { epochBase: UNIT_EPOCH_BASE });
      const to = await u.s.table(u.snap('x.py', out), 'x.py', { epochBase: UNIT_EPOCH_BASE });
      if (to !== null && !('kind' in to)) {
        assert.equal(regionTripwire(t3, t2, to, { theirs: decodes(tip), out: decodes(out) }).length, 0, 'leg (ii) re-check passes on the CONCAT output');
      }
    };
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          base: fc.constantFrom(EOF_BASE, 'import os\nimport sys\n\n\ndef a():\n    pass\n'),
          nTip: fc.nat({ max: 2 }), nLocal: fc.nat({ max: 2 }),
          variant: fc.constantFrom('eof', 'import', 'def'),
          crlf: fc.boolean(), bom: fc.boolean(),
        }),
        async ({ base, nTip, nLocal, variant, crlf, bom }) => {
          const wrap = (s: string): Buffer => {
            const body = crlf ? Buffer.from(s.split('\n').join('\r\n'), 'latin1') : Buffer.from(s, 'utf8');
            return bom ? Buffer.concat([BOM, body]) : body;
          };
          const tipRows: string[] = [];
          const localRows: string[] = [];
          for (let k = 0; k < nTip; k++) {
            const n = names[k % names.length] as string;
            tipRows.push(variant === 'import' ? `import ${n}_tip
` : defRow(n === names[0] ? 'tip_helper' : `tip_${n}`, k));
            if (variant === 'import') tipRows.push('');
          }
          for (let k = 0; k < nLocal; k++) {
            const n = names[(k + 3) % names.length] as string;
            localRows.push(variant === 'import' ? `import ${n}_loc
` : defRow(n === names[0] ? 'local_helper' : `loc_${n}`, k));
            if (variant === 'import') localRows.push('');
          }
          const tip = variant === 'def' ? `${defRow('tip_helper', 0)}${base}` : base + tipRows.join('');
          const local = variant === 'def' ? `${defRow('local_helper', 0)}${base}` : base + localRows.join('');
          await check(wrap(base), wrap(local), wrap(tip));
        },
      ),
      { numRuns: 1_000, seed: 20260509 },
    );
    assert.ok(kinds.CONCAT > 10 && kinds.TAKE_TIP > 10, `both outcomes reached: ${JSON.stringify(kinds)}`);
    await hookService.close();
    await recheck.close();
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('F-DAT-03 through the property: with leg (ii) disabled the shared-vocabulary P-DAT-02 fails', T0, async () => {
  const f = await makeRepoFixture('cg-fdat03-prop');
  try {
    // the hook replaced by async () => true (plan Task 9 F-DAT-03): a same-name def pair concats and P-DAT-02's own
    // test-side leg (ii) re-check refuses the output, so the property run fails
    await assert.rejects(
      pdat02(f, { tripwireOverride: async () => true, numRuns: 200, endOnFailure: true }),
      (e: unknown) => /leg \(ii\) re-check passes on the CONCAT output/u.test(String((e as Error).message)),
    );
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('I-DAT-17 with grammars: D8 step 0a with a post-capture LOCAL edit — the edit is kept, and a duplicated def is refused by leg (ii)', T0, async () => {
  const f = await makeRepoFixture('cg-i17-0a');
  try {
    const s1 = await blob(f, EOF_BASE);
    const s3 = await blob(f, EOF_BASE + TIP_APPEND + LOCAL_APPEND);
    const ctx = await grammarCtx(f, { 'src/mod.py': Buffer.from(EOF_BASE) }, { glob: () => false });
    // plan :2327: LOCAL also edited `def a()` after the capture (row 1, merged cleanly) → CONCAT of the merge-file output
    // with the region replaced by T: the edit is kept, so the blob is not s3
    const edited = 'def a(x=1):\n    pass\n';
    const s2e = await blob(f, edited + LOCAL_APPEND);
    const ve = await conflict(ctx, 'src/mod.py', s1, s2e, s3, 'content');
    const oute = await concatBytes(f, ve);
    assert.equal(oute.toString('utf8'), edited + TIP_APPEND + LOCAL_APPEND, 'step 0a keeps LOCAL’s post-capture edit outside the region');
    // the same shape whose post-capture edit adds a second `def tip_helper` (above `def a`, merged cleanly): step 0a's
    // output differs from s3 and repeats tip_helper's label (2 > max(1, 1)), so leg (ii) refuses it → TAKE_TIP
    const s2d = await blob(f, 'def tip_helper(z):\n    return z\n\n\n' + EOF_BASE + LOCAL_APPEND);
    const vd = await conflict(ctx, 'src/mod.py', s1, s2d, s3, 'content');
    assert.deepEqual(vd, takeTip(s3, s1, s2d, s3), 'leg (ii) fails on the duplicated label at step 0a');
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});

test('F-DAT-03: disabling leg (ii) is caught by P-DAT-02; Plan 2’s legs (i) and (iii) still fail it', T0, async () => {
  const f = await makeRepoFixture('cg-fdat03');
  try {
    const A = await blob(f, EOF_BASE);
    const s2 = await blob(f, EOF_BASE + 'def helper(x):\n    return x\n');
    const s3 = await blob(f, EOF_BASE + 'def helper(y):\n    return -y\n');
    // The hook replaced by async () => true: the helper(x)/helper(y) case concats and the test-side check fails on it.
    const ctx = await grammarCtx(f, { 'p.py': Buffer.from(EOF_BASE) }, { tripwireOverride: async () => true });
    const v = await conflict(ctx, 'p.py', A, s2, s3, 'content');
    assert.equal(v.kind, 'CONCAT', 'leg (ii) disabled: the fused blob is returned');
    const out = await concatBytes(f, v);
    // The test-side leg (ii) catches it: helper’s label count goes 1 → 2.
    const u: UnitService = await unitService();
    try {
      const to = await u.s.table(u.snap('x.py', out), 'x.py', { epochBase: UNIT_EPOCH_BASE });
      const t3 = await u.s.table(u.snap('x.py', Buffer.from(EOF_BASE + 'def helper(y):\n    return -y\n')), 'x.py', { epochBase: UNIT_EPOCH_BASE });
      const t2 = await u.s.table(u.snap('x.py', Buffer.from(EOF_BASE + 'def helper(x):\n    return x\n')), 'x.py', { epochBase: UNIT_EPOCH_BASE });
      assert.ok(to !== null && !('kind' in to) && t3 !== null && !('kind' in t3) && t2 !== null && !('kind' in t2), 'all three parse');
      assert.ok(regionTripwire(t3, t2, to, { theirs: true, out: true }).length > 0, 'the disabled leg (ii) is caught: the helper label duplicated');
    } finally {
      await u.close();
    }
  } finally {
    await closeServices(f);
    await f.cleanup();
  }
});
