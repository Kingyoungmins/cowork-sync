// The label tests (Plan 4 Task 13; 04-regions §3.17 "Label verification" steps 1–5, §3.18's "Label verification" row,
// §3.19's last paragraph; REG-34, SEC-35, R4-19, R4-24, R4-52, R4-66; X-23, R1-162, F12 LIF-27): leafLabelAt over the
// plan's M15 and the label_at job, LabelVerifier's five-field comparison and its one SEC_RECORD_INVALID record per
// (claim_id, anchor), claimLabelText's display rule, regionNotes' show-only verdict data and F12's labelsOfChange.
// The host under the verifier is a real unitService RegionService (DiskSnapshotIds only; its repo stand-in throws on
// every git call, so "writes nothing" holds structurally), with a counting RegionWorkers wrapper as the job oracle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FILE_LABEL, SEC_RECORD_INVALID, claimLabelText, labelsOfChange, leafLabelAt, regionNotes, type HostLike, LabelVerifier,
} from '../../src/claims/labels.js';
import type { ClaimHostView } from '../../src/claims/host.js';
import { initialFoldState, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import { parseOid, ABSENT, type Oid } from '../../src/git/oid.js';
import type { PeerId } from '../../src/board/ids.js';
import { clockBudgets, testBudgetInjector, type BudgetInjector } from '../../src/regions/budgets.js';
import type { RegionWorkers, RegionJob, JobResult } from '../../src/regions/pool.js';
import type { DiskSnapshotId, Label, Language, TableOrNone } from '../../src/regions/types.js';
import { inlineWorkers } from '../../src/regions/worker/inline.js';
import { initParser, type ParserHost } from '../../src/regions/worker/parser.js';
import { workerInitOf } from '../../src/regions/pool.js';
import { handle as tableJob } from '../../src/regions/worker/jobs/table.js';
import { handle as labelAtJob } from '../../src/regions/worker/jobs/labelAt.js';
import { serializeFold } from '../../src/board/fold.js';
import { claimView } from '../../src/claims/view.js';
import { ClaimStore } from '../../src/claims/store.js';
import { claimsHeld } from '../../src/engine/labelStep.js';
import { touch } from '../../src/regions/touch.js';
import type { BlobRef } from '../../src/regions/types.js';
import { testRegionRuntime } from '../helpers/regionRuntime.js';
import { bigBomCrlf, bigLf, editCheckCases, fixture, fixtureBytes, formVariant } from '../helpers/regionFixtures.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';
import { randomInt, seededRandom } from '../../src/ports/random.js';

const T = { timeout: 10 * 60_000 };
const P1 = 'p1' as PeerId;
const M15_PATH = 'src/m.py';

// ---- The plan doc's M15 and its variants ---------------------------------------------------------------------------------

/** M15 (plan doc Notes): 15 rows; units a rows 1–2, b rows 5–7, c rows 10–15; rows 3, 4, 8, 9 blank. */
export const M15 = (): Buffer => Buffer.from([
  'def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '',
  'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v',
].join('\n') + '\n', 'utf8');

/** Replaces row n (1-based) of `b` with `row`. */
const replaced = (b: Buffer, n: number, row: string): Buffer => {
  const parts = b.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  parts[n - 1] = row;
  return Buffer.from(parts.join('\n') + '\n', 'utf8');
};
/** Inserts `rows` after row n (1-based). */
const inserted = (b: Buffer, n: number, rows: readonly string[]): Buffer => {
  const parts = b.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return Buffer.from([...parts.slice(0, n), ...rows, ...parts.slice(n)].join('\n') + '\n', 'utf8');
};
/** Deletes rows lo..hi (1-based, inclusive). */
const deleted = (b: Buffer, lo: number, hi: number): Buffer => {
  const parts = b.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return Buffer.from([...parts.slice(0, lo - 1), ...parts.slice(hi)].join('\n') + '\n', 'utf8');
};
/** M15{6:    y = (x + 1} — the unclosed-paren row (S7 shape): an ERROR span over row 6. */
const M15_ERR6 = (): Buffer => replaced(M15(), 6, '    y = (x + 1');
/** M15^4: four rows inserted above row 1 — b becomes rows 9–11, c rows 14–19. */
const M15_UP4 = (): Buffer => inserted(M15(), 0, ['def z():', '    return 0', '', '']);
/** M15 with 1,001 rows appended (the drift re-anchor's image; the units' rows are unchanged). */
const M15_DRIFT = (): Buffer => Buffer.concat([M15(), Buffer.from(Array.from({ length: 1_001 }, (_, i) => `w = ${i}`).join('\n') + '\n', 'utf8')]);
const M15_B_LABEL: Label = { kind: 'function', qualname: 'b', simple: 'b', type: '', disc: '' };
const C_LABEL: Label = { kind: 'function', qualname: 'c', simple: 'c', type: '', disc: '' };
const A_LABEL: Label = { kind: 'function', qualname: 'a', simple: 'a', type: '', disc: '' };
/** The lines of a buffer (each row keeps its LF; the trailing empty part is dropped). */
const rowsOf = (b: Buffer): readonly Buffer[] => {
  const parts = b.toString('utf8').split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((r) => Buffer.from(`${r}\n`, 'utf8'));
};

// ---- The counting worker wrapper and the verifier host -------------------------------------------------------------------

interface CountingWorkers extends RegionWorkers { readonly jobs: Array<{ kind: string; priority: string }>; }

/** inlineWorkers with a recording run(): the job-kind/priority oracle of this file. */
async function countingWorkers(): Promise<CountingWorkers> {
  const inner = await inlineWorkers(await testRegionRuntime());
  const jobs: Array<{ kind: string; priority: string }> = [];
  const w: CountingWorkers = {
    jobs,
    async run<J extends RegionJob>(job: J, priority: 'fg' | 'save' | 'bg', deadline: Parameters<RegionWorkers['run']>[2]): Promise<JobResult<J>> {
      jobs.push({ kind: job.kind, priority });
      return inner.run(job, priority, deadline);
    },
    availability: () => inner.availability(),
    close: () => inner.close(),
  };
  return w;
}

/** The verifier host over a unitService's real RegionService (the reads go through it; nothing else of the view is used). */
function hostOf(u: UnitService, regionSpec: string): HostLike {
  const view = { epochBase: () => UNIT_EPOCH_BASE, regionSpec, regions: u.s } as ClaimHostView;
  return { get: () => view };
}

let rtSpecCache: string | null = null;
/** The test runtime's regionSpec (`X` in the plan doc's Notes), resolved once. */
const RT_SPEC = testRegionRuntime().then((rt) => {
  rtSpecCache = rt.regionSpec;
  return rt.regionSpec;
});

interface SecLine { readonly level: string; readonly code: string; readonly params: Readonly<Record<string, unknown>>; }
const secLog = (): { lines: SecLine[]; log: { write(level: string, code: string, params?: Record<string, unknown>): void } } => {
  const lines: SecLine[] = [];
  return { lines, log: { write: (level, code, params) => lines.push({ level, code, params: params ?? {} }) } };
};

/** A folded claim record over an explicit anchor oid and a DiskSnapshotId base (the verifier reads base_blob's bytes). */
function rec(kid: string, o: { base: DiskSnapshotId | Oid; anchor?: Oid; ranges?: Array<[number, number]>; label?: ClaimLabel; granularity?: ClaimRec['granularity']; tombstones?: Array<{ anchor: Oid; ranges: Array<[number, number]> }>; path?: string; opId?: string; regionSpec?: string }): ClaimRec {
  return {
    path: o.path ?? M15_PATH, anchor: o.anchor ?? parseOid('c'.repeat(40)), base_blob: o.base as unknown as Oid, ranges: o.ranges ?? [[5, 7]],
    tombstones: o.tombstones ?? [], granularity: o.granularity ?? 'symbol', label: o.label ?? M15_B_LABEL, regionSpec: o.regionSpec ?? 'rs-1',
    cs_id: 'cs-x', op_id: o.opId ?? `op-${kid}`, holder: { peer: P1, epoch: 'ep-old', seat: 'w1', agent: 'main' }, state: 'HELD',
  };
}

// ---- leafLabelAt and the label_at job ------------------------------------------------------------------------------------

test('leafLabelAt returns the leaf unit\'s label for every row of M15 and null elsewhere (R4-19, REG-34 step 3, R2-B07)', T, async () => {
  const u = await unitService();
  try {
    const t = await u.table(M15_PATH, M15());
    assert.ok('units' in t && t.grammar !== null);
    for (let l = 1; l <= 2; l++) assert.deepEqual(leafLabelAt(t, l), A_LABEL, `row ${l}`);
    for (let l = 5; l <= 7; l++) assert.deepEqual(leafLabelAt(t, l), M15_B_LABEL, `row ${l}`);
    for (let l = 10; l <= 15; l++) assert.deepEqual(leafLabelAt(t, l), C_LABEL, `row ${l}`);
    for (const l of [0, 3, 4, 8, 9, 16]) assert.equal(leafLabelAt(t, l), null, `row ${l}`);
    // NO_TABLE (binary): null; a class-6 block table (grammar null): null at every row.
    const bin = await u.table('img.bin', Buffer.from([0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff]));
    assert.equal(leafLabelAt(bin, 1), null, 'NO_TABLE');
    const block = await u.table('docs/long.txt', Buffer.from(Array.from({ length: 320 }, (_, i) => `text ${i}`).join('\n') + '\n', 'utf8'));
    assert.ok('units' in block && block.grammar === null, 'a 320-row grammarless file is a block table');
    for (const l of [1, 160, 320]) assert.equal(leafLabelAt(block, l), null, `block row ${l}`);
  } finally {
    await u.close();
  }
});

test('label_at reads 1-based 0x0A rows: identical labels on bigBomCrlf(5_960) and its LF form (R1-162, REG-01, INV-REG-COORD)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    const bom = bigBomCrlf(5_960);
    const lf = bigLf(5_960);
    const bomRef = u.snap('big_bom.py', bom);
    const lfRef = u.snap('big_lf.py', lf);
    const r = seededRandom('label-rows');
    const rows = [...Array.from({ length: 50 }, () => randomInt(r, 5_960) + 1), 1, 5_331];
    const deadline = clockBudgets(u.clock).deadline('parse');
    for (const line of rows) {
      const jb = await workers.run({ kind: 'label_at', lang: 'python', ref: bomRef, bytes: bom, line, regionSpec: await RT_SPEC }, 'bg', deadline);
      const jl = await workers.run({ kind: 'label_at', lang: 'python', ref: lfRef, bytes: lf, line, regionSpec: await RT_SPEC }, 'bg', deadline);
      assert.ok(jb.kind === 'ok' && jl.kind === 'ok', `row ${line}: both jobs ran`);
      if (jb.kind !== 'ok' || jl.kind !== 'ok') continue;
      const lb: unknown = jb.value;
      const ll: unknown = jl.value;
      assert.deepEqual(lb, ll, `row ${line}`);
      if (line === 5_331 && lb !== null) assert.equal((lb as Label).simple, 'compute_total', 'the compute_total row names compute_total');
    }
    // No byte or character offset crosses the job's input or output: the input is the job's fixed fields, the output a
    // Label (or null) — nothing else.
    assert.ok(workers.jobs.every((j) => j.kind === 'label_at'));
  } finally {
    await u.close();
  }
});

test('an ERROR span on the asked row gives null (REG-34 step 4, REG-18)', T, async () => {
  const u = await unitService();
  try {
    const t = await u.table(M15_PATH, M15_ERR6());
    assert.ok('units' in t);
    assert.equal(leafLabelAt(t, 6), null, 'the error span covers row 6');
    assert.deepEqual(leafLabelAt(t, 1), A_LABEL);
    assert.deepEqual(leafLabelAt(t, 15), C_LABEL);
  } finally {
    await u.close();
  }
});

test('F14 line rows name the unit the label_at job finds there (R4-69, FEAT-F14-07)', T, async (t0) => {
  const kase = editCheckCases().find((k) => k.name === '2/incompatible_caller');
  if (kase === undefined || kase.line !== 14) return t0.skip('no X7 old-arity case in the corpus');
  const u = await unitService();
  try {
    const tip = fixtureBytes(kase.TIP['orders.py']!);
    const tb = await u.table('orders.py', tip);
    assert.ok('units' in tb && tb.grammar !== null);
    const label = leafLabelAt(tb, kase.line ?? 14);
    assert.ok(label !== null, 'the TIP row of the un-updated caller names a unit');
    assert.ok(label.qualname.length > 0, JSON.stringify(label));
    const crlf = formVariant(tip, { bom: false, crlf: true });
    const tc = await u.table('orders.py', crlf);
    assert.deepEqual(leafLabelAt(tc, kase.line ?? 14), label, 'the CRLF form gives the same label');
  } finally {
    await u.close();
  }
});

// ---- LabelVerifier -------------------------------------------------------------------------------------------------------

test('an honest symbol claim verifies after its job (REG-34 steps 2–3, R2-B07, R1-012)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    const base = u.snap(M15_PATH, M15());
    const { log } = secLog();
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    const k = 'kb234567abcdefgh';
    v.schedule([{ claimId: k, opId: 'op-1', rec: rec(k, { base, anchor: parseOid('c'.repeat(40)) }) }]);
    assert.equal(v.verified(k, parseOid('c'.repeat(40))), null, 'null before idle()');
    await v.idle();
    assert.deepEqual(v.verified(k, parseOid('c'.repeat(40))), M15_B_LABEL);
    assert.equal(workers.jobs.filter((j) => j.kind === 'label_at').length, 1, 'one label_at job ran');
  } finally {
    await u.close();
  }
});

test('a label differing in any one of the five fields is a mismatch — one security record per (claim_id, anchor) (REG-34 step 3, SEC-35)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    const base = u.snap(M15_PATH, M15());
    const { lines, log } = secLog();
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    const items = (['kind', 'qualname', 'simple', 'type', 'disc'] as const).map((field, i) => {
      const kid = `kc234567abcdefgh${i}`;
      const label: ClaimLabel = { ...M15_B_LABEL, [field]: field === 'kind' ? 'method' : field === 'qualname' ? 'b2' : field === 'simple' ? 'bb' : field === 'type' ? 'T' : '1' };
      return { claimId: kid, opId: `op-${i}`, rec: rec(kid, { base, label }) };
    });
    v.schedule(items);
    await v.idle();
    for (const it of items) assert.equal(v.verified(it.claimId, parseOid('c'.repeat(40))), null, it.claimId);
    assert.equal(lines.length, 5, 'five security records');
    assert.ok(lines.every((l) => l.code === SEC_RECORD_INVALID && l.level === 'security'));
    assert.equal(workers.jobs.filter((j) => j.kind === 'label_at').length, 5);
  } finally {
    await u.close();
  }
});

test('the mismatch record carries ids and paths only (R4-52, SEC-35, SEC-38, 2Q-13, 3Q-17)', T, async () => {
  const u = await unitService();
  try {
    const base = u.snap(M15_PATH, M15());
    const { lines, log } = secLog();
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    const kid = 'kd234567abcdefgh';
    const forged: ClaimLabel = { kind: 'function', qualname: 'Evil.run', simple: 'run', type: '', disc: '' };
    v.schedule([{ claimId: kid, opId: 'op-9', rec: rec(kid, { base, label: forged }) }]);
    await v.idle();
    assert.equal(v.verified(kid, parseOid('c'.repeat(40))), null);
    assert.equal(lines.length, 1);
    assert.deepEqual(Object.keys(lines[0]!.params).sort(), ['anchor', 'claim_id', 'field', 'holder_peer', 'op_id', 'path', 'validator']);
    assert.equal(lines[0]!.params['field'], 'label');
    assert.equal(lines[0]!.params['validator'], 'verifyLabel');
    assert.equal(lines[0]!.params['path'], M15_PATH);
    const serialized = JSON.stringify(lines[0]);
    assert.ok(!serialized.includes('Evil.run') && !serialized.includes('"run"'), 'no label text in the record');
  } finally {
    await u.close();
  }
});

test('one record per (claim_id, anchor): rescheduling writes none, a re-anchor writes one more (REG-34 step 5, PRO-38)', T, async () => {
  const u = await unitService();
  try {
    const base = u.snap(M15_PATH, M15());
    const anchor2 = parseOid('f'.repeat(40));
    const base2 = u.snap(M15_PATH, M15_UP4());
    const { lines, log } = secLog();
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    const kid = 'ke234567abcdefgh';
    const forged: ClaimLabel = { kind: 'function', qualname: 'Evil.run', simple: 'run', type: '', disc: '' };
    const r1 = rec(kid, { base, label: forged });
    v.schedule([{ claimId: kid, opId: 'op-1', rec: r1 }, { claimId: kid, opId: 'op-1', rec: r1 }]);
    await v.idle();
    assert.equal(lines.length, 1, 'the same key scheduled twice wrote one record');
    v.schedule([{ claimId: kid, opId: 'op-2', rec: rec(kid, { base: base2, anchor: anchor2, ranges: [[9, 11]], label: forged }) }]);
    await v.idle();
    assert.equal(lines.length, 2, 'the re-anchor is a new key');
  } finally {
    await u.close();
  }
});

test('block, file, absent-path, NO_TABLE, error-span, missing-blob and pending checks are not verified and log nothing (REG-34 step 4, R2-B07)', T, async () => {
  const inject: BudgetInjector = testBudgetInjector();
  const u = await unitService({ inject });
  try {
    const md900 = Buffer.from(Array.from({ length: 900 }, (_, i) => `para ${i}`).join('\n') + '\n', 'utf8');
    const bin = Buffer.from([0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff]);
    const conflict = Buffer.from('def a():\n    return 1\n<<<<<<< ours\n=======\n>>>>>>> theirs\n', 'utf8');
    const errBase = u.snap(M15_PATH, M15_ERR6());
    // A disk id the store never saw: the service answers MISSING for it without touching git.
    const gone = (oid: string): DiskSnapshotId => ({ kind: 'disk', path: 'gone.py', oid: parseOid(oid) });
    const mdRef = u.snap('docs/long.md', md900);
    const binRef = u.snap('img.bin', bin);
    const conflictRef = u.snap('src/x.py', conflict);
    const { lines, log } = secLog();
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    const k = (i: number): string => `kf234567abcdefgh${i}`;
    // Every parse deadline of idle() starts expired: whatever job a check reaches is skipped, so k7 (the honest
    // one) stays pending too — exactly the state a budget-starved daemon is in. The others are skipped structurally.
    inject.expire('parse', 10);
    v.schedule([
      { claimId: k(1), opId: 'op-1', rec: rec(k(1), { base: mdRef, granularity: 'block', ranges: [[1, 300]], path: 'docs/long.md' }) },
      { claimId: k(2), opId: 'op-2', rec: rec(k(2), { base: binRef, granularity: 'file', ranges: [], label: FILE_LABEL, path: 'img.bin' }) },
      { claimId: k(3), opId: 'op-3', rec: { ...rec(k(3), { base: gone('0'.repeat(40)) }), ranges: [], tombstones: [{ anchor: gone('1'.repeat(40)) as unknown as Oid, ranges: [[1, 5]] }] } },
      { claimId: k(4), opId: 'op-4', rec: rec(k(4), { base: conflictRef, ranges: [[4, 5]], path: 'src/x.py' }) },
      { claimId: k(5), opId: 'op-5', rec: rec(k(5), { base: errBase, ranges: [[6, 6]] }) },
      { claimId: k(6), opId: 'op-6', rec: rec(k(6), { base: gone('9'.repeat(40)) }) },
      { claimId: k(7), opId: 'op-7', rec: rec(k(7), { base: u.snap(M15_PATH, M15()), regionSpec: await RT_SPEC }) },
    ]);
    const anchors = [parseOid('c'.repeat(40))];
    await v.idle();
    for (let i = 1; i <= 7; i++) assert.equal(v.verified(k(i), anchors[0]!), null, `k${i}`);
    assert.equal(lines.length, 0, 'no security record for any of them');
  } finally {
    await u.close();
  }
});

test('verified() never schedules a parse (R4-66, 2X-19, A-07, FEAT-F04-06)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    const { log } = secLog();
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    for (let i = 0; i < 1_000; i++) assert.equal(v.verified(`k${'0'.repeat(12)}${i}`, parseOid('c'.repeat(40))), null);
    assert.equal(workers.jobs.length, 0, 'zero jobs');
  } finally {
    await u.close();
  }
});

test('claimLabelText renders a verified label and ? otherwise (X-23, R4-24)', () => {
  assert.equal(claimLabelText(null), '?');
  assert.equal(claimLabelText(M15_B_LABEL), 'b');
  assert.equal(claimLabelText({ kind: 'method', qualname: 'Engine.iterate', simple: 'iterate', type: 'Engine', disc: '' }), 'Engine.iterate');
  assert.equal(claimLabelText({ kind: 'file', qualname: '', simple: '', type: '', disc: '' }), '?', 'a block/file label (empty qualname)');
  assert.equal(claimLabelText({ kind: 'function', qualname: 'a b', simple: 'ab', type: '', disc: '' }), '?', 'a qualname failing validLabel');
  const long = 'a'.repeat(200);
  assert.equal(claimLabelText({ kind: 'function', qualname: long, simple: long, type: '', disc: '' }), long, 'a 200-character valid qualname is returned whole');
});

test('the cache is keyed by (claim_id, anchor): a re-anchor verifies separately, the old key keeps its answer (REG-34 step 5)', T, async () => {
  const u = await unitService();
  try {
    const l1 = parseOid('c'.repeat(40));
    const l2 = parseOid('f'.repeat(40));
    const l3 = parseOid('a'.repeat(40));
    const { log } = secLog();
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    const kid = 'kg234567abcdefgh';
    v.schedule([
      { claimId: kid, opId: 'op-1', rec: rec(kid, { base: u.snap(M15_PATH, M15()), anchor: l1 }) },
      { claimId: kid, opId: 'op-2', rec: rec(kid, { base: u.snap(M15_PATH, M15_UP4()), anchor: l2, ranges: [[9, 11]] }) },
      { claimId: kid, opId: 'op-3', rec: rec(kid, { base: u.snap(M15_PATH, M15_DRIFT()), anchor: l3, ranges: [[5, 7]] }) },
    ]);
    assert.equal(v.verified(kid, l1), null, 'nothing answered before the jobs run');
    await v.idle();
    assert.deepEqual(v.verified(kid, l1), M15_B_LABEL);
    assert.deepEqual(v.verified(kid, l2), M15_B_LABEL, 'the re-anchor (M15^4, rows 9–11) verifies as b');
    assert.deepEqual(v.verified(kid, l3), M15_B_LABEL, 'the drift re-anchor (unsnapped rows) verifies too');
  } finally {
    await u.close();
  }
});

// ---- Region notes (T-REG-16 verdict data) --------------------------------------------------------------------------------

/** A hand-built fold state with one claim of `o`, for regionNotes' fold(). */
function notesState(kid: string, rt: string, o: { regionSpec?: string; label?: ClaimLabel; path?: string } = {}): FoldState {
  const s = initialFoldState(genesisProtocol(12, 'rs-1'));
  s.claims[kid] = rec(kid, { base: parseOid('b'.repeat(40)), label: o.label, path: o.path, regionSpec: o.regionSpec ?? rt });
  return s;
}

test('regionNotes: a claim under another regionSpec gives REGION_SPEC_MISMATCH naming the holder (T-REG-16 show half, REG-04, R1-018)', T, async () => {
  const u = await unitService();
  try {
    const rt = await RT_SPEC;
    const kid = 'kh234567abcdefgh';
    // The mapping reads both sides through the lines cache (ctxOf): the claim's base blob is a plain oid the test
    // plants, `against` is a snapshot id; both are warmed so the same-spec control case maps without WHOLE_FILE.
    u.s.deps.cache.put(parseOid('b'.repeat(40)), M15_PATH, await u.table(M15_PATH, M15()), rowsOf(M15()));
    const against = u.snap(M15_PATH, M15());
    u.s.deps.cache.put(against, M15_PATH, await u.table(M15_PATH, M15()), rowsOf(M15()));
    const state = notesState(kid, rt, { regionSpec: 'rs-9' });
    const host = {
      fold: () => ({ tip: UNIT_EPOCH_BASE, state, order: new Map([[kid, { height: 3, line: 0 }]]) }),
      regionSpec: rt, epochBase: () => UNIT_EPOCH_BASE, self: P1, store: null,
      peerDisplay: (p: PeerId): string => (p === P1 ? 'Bob' : `peer-${String(p).slice(0, 6)}`),
      regions: u.s,
    } as unknown as ClaimHostView;
    const notes = await regionNotes(host, kid, against);
    assert.equal(notes.length, 2);
    assert.deepEqual(notes[0], { code: 'REGION_SPEC_MISMATCH', params: { path: M15_PATH, claim_id: kid, peer: 'Bob' } });
    assert.equal(notes[1]!.code, 'REGION_WHOLE_FILE', 'the same foreign-spec rule makes the mapping WHOLE_FILE');
    // A 100-character display caps peer at 64 characters (glossary §19).
    const longHost = { ...host, peerDisplay: (): string => 'B'.repeat(100) } as unknown as ClaimHostView;
    const capped = await regionNotes(longHost, kid, against);
    assert.equal((capped[0]!.params as { peer: string }).peer.length, 64);
    // The same claim under the host's regionSpec: no note.
    const same = await regionNotes({ ...host, fold: () => ({ tip: UNIT_EPOCH_BASE, state: notesState(kid, rt), order: new Map([[kid, { height: 3, line: 0 }]]) }) } as unknown as ClaimHostView, kid, against);
    assert.deepEqual(same, []);
    // An unknown id: [].
    assert.deepEqual(await regionNotes(host, 'unknown0000000000', against), []);
  } finally {
    await u.close();
  }
});

test('regionNotes: BLOCK_ONLY with its reason and CONFLICT_MARKERS for a class-1 blob, in order (R2-D01, 04 §3.19, R4-54)', T, async () => {
  const u = await unitService();
  try {
    const rt = await RT_SPEC;
    // The class decision reads the claim's own path (rec.path): a .md path over 300 rows is class 6, a conflict-marker
    // blob is class 1. Both claims share the planted base blob (cached lines) and map without WHOLE_FILE.
    const kid = 'ki234567abcdefgh';
    const kid2 = 'kj234567abcdefgh';
    u.s.deps.cache.put(parseOid('b'.repeat(40)), M15_PATH, await u.table(M15_PATH, M15()), rowsOf(M15()));
    const md900 = Buffer.from(Array.from({ length: 900 }, (_, i) => `para ${i}`).join('\n') + '\n', 'utf8');
    const mdRef = u.snap('docs/long.md', md900);
    u.s.deps.cache.put(mdRef, 'docs/long.md', await u.table('docs/long.md', md900), rowsOf(md900));
    const conflict = Buffer.from('def a():\n    return 1\n<<<<<<< ours\n=======\n>>>>>>> theirs\n', 'utf8');
    const conflictRef = u.snap('src/x.py', conflict);
    u.s.deps.cache.put(conflictRef, 'src/x.py', await u.table('src/x.py', conflict), rowsOf(conflict));
    const state = notesState(kid, rt, { path: 'docs/long.md' });
    state.claims[kid2] = rec(kid2, { base: parseOid('b'.repeat(40)), path: 'src/x.py', regionSpec: rt });
    const order = new Map([[kid, { height: 3, line: 0 }], [kid2, { height: 4, line: 0 }]]);
    const host = {
      fold: () => ({ tip: UNIT_EPOCH_BASE, state, order }),
      regionSpec: rt, epochBase: () => UNIT_EPOCH_BASE, self: P1, store: null, peerDisplay: (): string => 'Bob', regions: u.s,
    } as unknown as ClaimHostView;
    const block = await regionNotes(host, kid, mdRef);
    assert.deepEqual(block, [{ code: 'REGION_BLOCK_ONLY', params: { path: 'docs/long.md', reason: 'no_grammar' } }]);
    const markers = await regionNotes(host, kid2, conflictRef);
    assert.deepEqual(markers, [{ code: 'REGION_CONFLICT_MARKERS', params: { path: 'src/x.py' } }]);
  } finally {
    await u.close();
  }
});

test('regionNotes: WHOLE_FILE past D = 5,000, alone and after SPEC_MISMATCH (R2-D01, REG-07, 04 §3.19, F4-74)', T, async () => {
  const u = await unitService();
  try {
    const rt = await RT_SPEC;
    const path = 'src/big.py';
    const big = bigBomCrlf(5_960);
    // The same file with its first 5,001 rows rewritten: FoldMapper/1's D passes 5,000 (REG-07) → WHOLE_FILE.
    const rows = rowsOf(big);
    const rewritten = Buffer.concat([...Array.from({ length: 5_001 }, (_, i) => Buffer.from(`rewritten_${i} = ${i}\r\n`, 'utf8')), ...rows.slice(5_001)]);
    const baseOid = parseOid('b'.repeat(40));
    u.s.deps.cache.put(baseOid, path, await u.table(path, big), rows);
    const against = u.snap(path, rewritten);
    u.s.deps.cache.put(against, path, await u.table(path, rewritten), rowsOf(rewritten));
    const kid = 'kp234567abcdefgh';
    const kmis = 'kq234567abcdefgh';
    const state = initialFoldState(genesisProtocol(12, 'rs-1'));
    state.claims[kid] = rec(kid, { base: baseOid, path, ranges: [[5_331, 5_340]], regionSpec: rt });
    state.claims[kmis] = rec(kmis, { base: baseOid, path, ranges: [[5_331, 5_340]], regionSpec: 'rs-9' });
    const order = new Map([[kid, { height: 3, line: 0 }], [kmis, { height: 3, line: 1 }]]);
    const host = {
      fold: () => ({ tip: UNIT_EPOCH_BASE, state, order }),
      regionSpec: rt, epochBase: () => UNIT_EPOCH_BASE, self: P1, store: null, peerDisplay: (): string => 'Bob', regions: u.s,
    } as unknown as ClaimHostView;
    assert.deepEqual(await regionNotes(host, kid, against), [{ code: 'REGION_WHOLE_FILE', params: { path, claim_id: kid } }]);
    assert.deepEqual((await regionNotes(host, kmis, against)).map((n) => n.code), ['REGION_SPEC_MISMATCH', 'REGION_WHOLE_FILE'], 'a mismatching claim: SPEC_MISMATCH, then WHOLE_FILE');
  } finally {
    await u.close();
  }
});

// ---- F12 labelsOfChange --------------------------------------------------------------------------------------------------

test('labelsOfChange lists the leaf units a change touches, in first-row order (R1-164, R4-66, F-06)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    const s = u.s;
    // labelsOfChange takes a stored oid or ABSENT: the unit harness has no git, so a snapshot id rides through the
    // parameter as an opaque oid (the service reads it straight back through the snapshot store — INV-REG-READ holds).
    const asOid = (d: DiskSnapshotId): Oid => d as unknown as Oid;
    const id = (b: Buffer, name = M15_PATH): Oid => asOid(u.snap(name, b));
    // M15 → M15{6: …} with c's row 12 also changed → [b, c].
    assert.deepEqual(await labelsOfChange(s, id(M15()), id(replaced(replaced(M15(), 6, '    y = x + 2'), 12, '    v = v + 2')), M15_PATH, UNIT_EPOCH_BASE), [M15_B_LABEL, C_LABEL]);
    // M15 → M15 with a new unit d appended → [d].
    const withD = Buffer.concat([M15(), Buffer.from('\n\ndef d():\n    return 4\n', 'utf8')]);
    const dLabel: Label = { kind: 'function', qualname: 'd', simple: 'd', type: '', disc: '' };
    assert.deepEqual(await labelsOfChange(s, id(M15()), id(withD), M15_PATH, UNIT_EPOCH_BASE), [dLabel]);
    // M15 → M15-{6}: the unit at the deletion point → [b].
    assert.deepEqual(await labelsOfChange(s, id(M15()), id(deleted(M15(), 6, 6)), M15_PATH, UNIT_EPOCH_BASE), [M15_B_LABEL]);
    // A blank row inserted after row 8 (inside no unit): [].
    assert.deepEqual(await labelsOfChange(s, id(M15()), id(inserted(M15(), 8, [''])), M15_PATH, UNIT_EPOCH_BASE), []);
    // `import os` added at row 1 of a file whose <imports> is rows 1–2: [] (the imports rows are never claimed).
    const imports1 = Buffer.from('import os\nimport sys\n\ndef a():\n    return 1\n', 'utf8');
    const imports2 = Buffer.from('import os\nimport sys\nimport json\n\ndef a():\n    return 1\n', 'utf8');
    assert.deepEqual(await labelsOfChange(s, id(imports1), id(imports2), M15_PATH, UNIT_EPOCH_BASE), []);
  } finally {
    await u.close();
  }
});

test('labelsOfChange gives FILE_LABEL without a symbol table and for an absent side (R4-16, R1-164, 2X-28)', T, async () => {
  const u = await unitService();
  try {
    const s = u.s;
    const asOid = (d: DiskSnapshotId): Oid => d as unknown as Oid;
    const bin = u.snap('img.bin', Buffer.from([0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff]));
    const md250 = u.snap('docs/short.md', Buffer.from(Array.from({ length: 250 }, (_, i) => `para ${i}`).join('\n') + '\n', 'utf8'));
    const md900 = u.snap('docs/long.md', Buffer.from(Array.from({ length: 900 }, (_, i) => `para ${i}`).join('\n') + '\n', 'utf8'));
    const upper = u.snap('src/Foo.PY', M15());
    for (const [name, to] of [['img.bin', bin], ['docs/short.md', md250], ['docs/long.md', md900], ['src/Foo.PY', upper]] as const) {
      assert.deepEqual(await labelsOfChange(s, asOid(u.snap(M15_PATH, M15())), asOid(to), name, UNIT_EPOCH_BASE), [FILE_LABEL], name);
    }
    assert.deepEqual(await labelsOfChange(s, asOid(u.snap(M15_PATH, M15())), ABSENT, M15_PATH, UNIT_EPOCH_BASE), [FILE_LABEL], 'an absent to');
    assert.deepEqual(await labelsOfChange(s, ABSENT, asOid(u.snap(M15_PATH, M15())), M15_PATH, UNIT_EPOCH_BASE), [A_LABEL, M15_B_LABEL, C_LABEL], 'an absent from lists every leaf unit');
  } finally {
    await u.close();
  }
});

test('labelsOfChange runs at priority save and uses only this daemon\'s tables (R1-164, 08 §3.7.2, F-06)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    await labelsOfChange(u.s, u.snap(M15_PATH, M15()) as unknown as Oid, u.snap(M15_PATH, M15_ERR6()) as unknown as Oid, M15_PATH, UNIT_EPOCH_BASE);
    assert.ok(workers.jobs.length > 0, 'the change table job ran');
    assert.ok(workers.jobs.every((j) => j.priority === 'save'), JSON.stringify(workers.jobs));
  } finally {
    await u.close();
  }
});

// ---- F4 (a4-emit): own claims by construction, bounded verifier memory, the shared parse, the worker diff -------------

test('own current-epoch claims are verified by construction; own earlier-epoch claims are re-derived (REG-34 step 1, F4-76)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    const base = u.snap(M15_PATH, M15());
    const { lines, log } = secLog();
    // This daemon is P1 in its current epoch ep-now (labelStep's live predicate): a record of (P1, ep-now) is its own op.
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    const isOwn = (r: ClaimRec): boolean => r.holder.peer === P1 && r.holder.epoch === 'ep-now';
    const anchor = parseOid('c'.repeat(40));
    const kOwn = 'kk234567abcdefgh';
    const own = { ...rec(kOwn, { base, anchor }), holder: { peer: P1, epoch: 'ep-now', seat: 'w1', agent: 'main' } };
    v.schedule([{ claimId: kOwn, opId: 'op-own', rec: own }], isOwn);
    assert.deepEqual(v.verified(kOwn, anchor), M15_B_LABEL, 'the op label, before any job');
    assert.equal(workers.jobs.length, 0, 'zero jobs for an own current-epoch claim');
    const kOld = 'kl234567abcdefgh';
    const earlier = { ...rec(kOld, { base, anchor }), holder: { peer: P1, epoch: 'e0', seat: 'w1', agent: 'main' } };
    v.schedule([{ claimId: kOld, opId: 'op-old', rec: earlier }], isOwn);
    assert.equal(v.verified(kOld, anchor), null, 'an earlier epoch of self is not verified before its job');
    await v.idle();
    assert.deepEqual(v.verified(kOld, anchor), M15_B_LABEL, 'verified after its job');
    assert.equal(workers.jobs.filter((j) => j.kind === 'label_at').length, 1, 'one label_at job, for the earlier epoch only');
    assert.equal(lines.length, 0);
  } finally {
    await u.close();
  }
});

test('a claim no longer HELD leaves the verifier, and RELEASED or STALE records schedule no job (F4-77)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    const base = u.snap(M15_PATH, M15());
    const { log } = secLog();
    const v = new LabelVerifier(hostOf(u, await RT_SPEC), log);
    const anchor = parseOid('c'.repeat(40));
    const k = 'km234567abcdefgh';
    v.schedule([{ claimId: k, opId: 'op-1', rec: rec(k, { base, anchor }) }]);
    await v.idle();
    assert.deepEqual(v.verified(k, anchor), M15_B_LABEL);
    // The release folds: the fold state no longer holds k HELD → its keys leave seen and answers.
    const state = initialFoldState(genesisProtocol(12, 'rs-1'));
    state.claims[k] = { ...rec(k, { base, anchor }), state: 'RELEASED' };
    v.prune(state);
    assert.equal(v.verified(k, anchor), null, 'the released claim’s answer is gone');
    // Its key left `seen` too: the same HELD record scheduled again runs a new job.
    v.schedule([{ claimId: k, opId: 'op-1', rec: rec(k, { base, anchor }) }]);
    await v.idle();
    assert.equal(workers.jobs.filter((j) => j.kind === 'label_at').length, 2, 'the pruned key is a new key');
    // A RELEASED and a STALE record never schedule a label_at job.
    const jobs0 = workers.jobs.length;
    const kr = 'kn234567abcdefgh';
    const ks = 'ko234567abcdefgh';
    v.schedule([
      { claimId: kr, opId: 'op-r', rec: { ...rec(kr, { base, anchor }), state: 'RELEASED' } },
      { claimId: ks, opId: 'op-s', rec: { ...rec(ks, { base, anchor }), state: 'STALE' } },
    ]);
    await v.idle();
    assert.equal(workers.jobs.length - jobs0, 0, 'no job for RELEASED or STALE');
    assert.equal(v.verified(kr, anchor), null);
    assert.equal(v.verified(ks, anchor), null);
    // ROBUST M-4: a HELD claim re-anchored to L2 keeps only its current key — the L1 answer leaves at the next prune.
    const l2 = parseOid('f'.repeat(40));
    const held = initialFoldState(genesisProtocol(12, 'rs-1'));
    held.claims[k] = rec(k, { base, anchor: l2 });
    assert.deepEqual(v.verified(k, anchor), M15_B_LABEL, 'the L1 answer before the re-anchor folds');
    v.prune(held);
    assert.equal(v.verified(k, anchor), null, 'the older anchor’s key is pruned');
  } finally {
    await u.close();
  }
});

test('verification is display-only: the fold, the claim view, claimsHeld and touch are the same without the verifier, with its jobs stalled and after idle() (REG-34 last sentence, R2-B07; plan :2640, F4-74)', T, async () => {
  const inject: BudgetInjector = testBudgetInjector();
  const u = await unitService({ inject });
  try {
    const rt = await RT_SPEC;
    const base = u.snap(M15_PATH, M15());
    const forged: ClaimLabel = { kind: 'function', qualname: 'Evil.run', simple: 'run', type: '', disc: '' };
    // A fold with an honest HELD claim on b, a forged one on c, a RELEASED one on a, and a re-anchored b claim.
    const state = initialFoldState(genesisProtocol(12, 'rs-1'));
    const put = (kid: string, o: Parameters<typeof rec>[1], st: ClaimRec['state'] = 'HELD'): void => { state.claims[kid] = { ...rec(kid, o), state: st }; };
    put('kr234567abcdefgh', { base, ranges: [[5, 7]], regionSpec: rt });
    put('ks234567abcdefgh', { base, ranges: [[10, 15]], label: forged, regionSpec: rt });
    put('kt234567abcdefgh', { base, ranges: [[1, 2]], regionSpec: rt }, 'RELEASED');
    put('ku234567abcdefgh', { base: u.snap(M15_PATH, M15_UP4()), anchor: parseOid('f'.repeat(40)), ranges: [[9, 11]], regionSpec: rt });
    const store = new ClaimStore(u.snapshots, u.s.deps.cache, seededRandom('display-only'));
    const order = new Map(Object.keys(state.claims).map((k, i) => [k, { height: 3, line: i }]));
    const ctx = { tip: parseOid('c'.repeat(40)), state, order, store, self: P1, regionSpec: rt, lines: (r: BlobRef) => u.s.deps.cache.lines(r) ?? null };
    // touch of the hunks M15{6:…}, M15{12:…} and M15+{7: z = 1} against each claim (Task 6's touch, p0's own table).
    const post = await u.table(M15_PATH, M15());
    const hunks = [{ aLo: 6, aHi: 6, bLo: 6, bHi: 6 }, { aLo: 12, aHi: 12, bLo: 12, bHi: 12 }, { aLo: 8, aHi: 7, bLo: 8, bHi: 8 }];
    const touches = (): string => JSON.stringify(Object.values(state.claims).map((c) => hunks.map((h) =>
      touch(h as never, { granularity: c.granularity, regionSpec: c.regionSpec }, { inBase: c.ranges, inPost: c.ranges, post, groupNameHit: false } as never, rt))));
    const snapshot = (): string => JSON.stringify({
      fold: serializeFold(state).toString('utf8'), view: claimView(ctx), held: claimsHeld(state, P1), touches: touches(),
    });
    const absent = snapshot();   // no verifier at all
    const { log } = secLog();
    const v = new LabelVerifier(hostOf(u, rt), log);
    inject.stallMs('parse', 10_000);
    v.schedule(Object.entries(state.claims).map(([claimId, r]) => ({ claimId, opId: r.op_id, rec: r })));
    assert.equal(snapshot(), absent, 'identical while the jobs are scheduled and stalled');
    await v.idle();
    assert.equal(snapshot(), absent, 'identical after idle()');
    v.prune(state);
    assert.equal(snapshot(), absent, 'identical after a prune');
  } finally {
    await u.close();
  }
});

test('label_at shares the table job’s parse: one parse per blob, the table job’s key, and a DiskSnapshotId key that names its oid (F4-78)', T, async () => {
  const runtime = await testRegionRuntime();
  const inner = await initParser(workerInitOf(runtime, 'fg', 0), runtime.querySources);
  let parses = 0;
  const parser: ParserHost = {
    availability: () => inner.availability(),
    parse: (lang, bytes, key, deadline, old) => {
      parses += 1;
      return inner.parse(lang, bytes, key, deadline, old);
    },
    liveKeys: () => inner.liveKeys(),
    dispose: () => inner.dispose(),
  };
  try {
    const ctx = { parser, deadline: null };
    const oid = parseOid('d'.repeat(40));
    const bytes = M15();
    const t = await tableJob({ kind: 'table', lang: 'python', cls: 4, ref: oid, bytes, regionSpec: runtime.regionSpec, prevRef: null }, ctx);
    assert.ok(t !== 'deadline' && 'units' in t, 'the table job built a symbol table');
    assert.equal(parses, 1);
    const l = await labelAtJob({ kind: 'label_at', lang: 'python', ref: oid, bytes, line: 6, regionSpec: runtime.regionSpec }, ctx);
    assert.deepEqual(l, M15_B_LABEL, 'the label at row 6 is b’s');
    assert.equal(parses, 1, 'the label_at after a table job on the same blob parses nothing more');
    assert.deepEqual(inner.liveKeys(), [`python:${oid}`], 'one live tree, under the table job’s key (no label_at tree evicts it)');
    // A DiskSnapshotId ref: the parse key names its path and oid, never [object Object].
    const disk: DiskSnapshotId = { kind: 'disk', path: M15_PATH, oid: parseOid('e'.repeat(40)) };
    const ld = await labelAtJob({ kind: 'label_at', lang: 'python', ref: disk, bytes: M15_UP4(), line: 10, regionSpec: runtime.regionSpec }, ctx);
    assert.deepEqual(ld, M15_B_LABEL, 'b sits at rows 9–11 of M15^4');
    assert.ok(inner.liveKeys().every((k) => !k.includes('[object Object]')), JSON.stringify(inner.liveKeys()));
    assert.ok(inner.liveKeys().includes(`python:disk:${disk.oid}:${disk.path}`), JSON.stringify(inner.liveKeys()));
  } finally {
    inner.dispose();
  }
});

test('labelsOfChange takes its hunks from a save-priority worker job, never a main-thread diff (04-regions:99, F4-60)', T, async () => {
  const workers = await countingWorkers();
  const u = await unitService({ workers });
  try {
    const out = await labelsOfChange(u.s, u.snap(M15_PATH, M15()) as unknown as Oid, u.snap(M15_PATH, replaced(M15(), 6, '    y = x + 2')) as unknown as Oid, M15_PATH, UNIT_EPOCH_BASE);
    assert.deepEqual(out, [M15_B_LABEL]);
    assert.deepEqual(workers.jobs.filter((j) => j.kind === 'hunks'), [{ kind: 'hunks', priority: 'save' }], 'one hunks job, at priority save');
  } finally {
    await u.close();
  }
});

// shadowClaimId is keyed in test/unit/keying.test.ts (REG-30's keying half).
