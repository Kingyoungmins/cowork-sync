// The D8 step-4 tie-break tests (Plan 4 Task 15; DAT-44, R4-47; B2-06): 'breach' iff the earliest LOCAL claim
// touching the conflict rows — the base rows covered by both sides' hunks, decided per claim through REG's touch
// test (D8 step 4) — isEarlier than every TIP-side claim touching them; 'k4' otherwise. The claim view is
// hand-built (Task 11's shape over committed blobs); the lines and tables come from the unit RegionService (the
// gate tests' pattern, no git process, no object written).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimTieBreak, type TieBreakHost } from '../../src/claims/tieBreak.js';
import { hunks } from '../../src/regions/mapper.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { BlobRef, DiskSnapshotId } from '../../src/regions/types.js';
import type { ClaimView, ViewClaim } from '../../src/claims/types.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import type { PeerId } from '../../src/board/ids.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P0 = 'p0' as PeerId;
const P1 = 'p1' as PeerId;
const PATH = 'src/m.py';
const RS = 'rs-1';
const K0 = 'kaaaaaaaaaaaaaab';
const LABEL_B: ClaimLabel = { kind: 'function', qualname: 'b', simple: 'b', type: '', disc: '' };

const buf = (ls: readonly string[]): Buffer => Buffer.from(ls.join('\n') + '\n', 'utf8');
/** M15 (plan doc Notes): 15 rows; unit a rows 1–2, b rows 5–7, c rows 10–15; rows 3, 4, 8, 9 blank. */
const M15 = (): Buffer => buf(['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v']);
const withRow = (b: Buffer, row: number, text: string): Buffer => {
  const parts = b.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  parts[row - 1] = text;
  return buf(parts);
};

const split = (b: Buffer): readonly Buffer[] => {
  const parts = b.toString('utf8').split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((r) => Buffer.from(`${r}\n`, 'utf8'));
};

interface Fixture {
  readonly u: UnitService;
  readonly linesMap: Map<Oid, readonly Buffer[]>;
  readonly diskMap: Map<Oid, DiskSnapshotId>;
  add(hex: string, path: string, bytes: Buffer): Oid;
  close(): Promise<void>;
}

async function fixture(): Promise<Fixture> {
  const u = await unitService();
  const linesMap = new Map<Oid, readonly Buffer[]>();
  const diskMap = new Map<Oid, DiskSnapshotId>();
  return {
    u, linesMap, diskMap,
    add: (hex, path, bytes) => {
      const oid = parseOid(hex);
      linesMap.set(oid, split(bytes));
      diskMap.set(oid, u.snap(path, bytes));
      return oid;
    },
    close: () => u.close(),
  };
}

/** A folded HELD claim (its anchor blob is the test's base bytes — REG-07 maps from there). */
const folded = (id: string, peer: PeerId, height: number, anchor: Oid, ranges: Array<[number, number]>): ViewClaim => ({
  claimId: id, path: PATH, holder: { peer, seat: peer === P0 ? '1' : '2', epoch: 'e-1', agent: 'main' }, granularity: 'symbol',
  label: LABEL_B, regionSpec: RS, csId: 'cs-x',
  source: { kind: 'folded', anchor: parseOid('9'.repeat(40)), anchorBlob: anchor, ranges, tombstones: [] },
  order: { tier: 0, a: height, b: 0 }, grant: null, reservedForReq: null,
});

const host = (f: Fixture, view: ClaimView | null): TieBreakHost => ({
  self: P0, regionSpec: RS, view,
  lines: (ref: BlobRef) => f.linesMap.get(ref as Oid) ?? null,
  load: async () => undefined,
  table: (ref: BlobRef, path: string) => f.u.s.table(f.diskMap.get(ref as Oid)!, path, { epochBase: UNIT_EPOCH_BASE }),
});

const view = (tip: Oid, claims: readonly ViewClaim[]): ClaimView => ({ tip, claims });

test('claimTieBreak decides breach by claim order on the conflict rows (DAT-44, R4-47, B2-06)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const S2 = f.add('2'.repeat(40), PATH, withRow(M15(), 6, '    y = x + 9'));   // LOCAL edits row 6 (inside b rows 5–7)
    const S3 = f.add('3'.repeat(40), PATH, withRow(M15(), 6, '    y = x + 8'));   // TIP edits row 6
    const k0 = folded(K0, P0, 10, S1, [[5, 7]]);
    // no TIP-side claim on the rows → 'breach' (taking TIP displaces the earlier local claim's hold).
    assert.equal(await claimTieBreak(host(f, view(S1, [k0])), PATH, S1, S2, S3), 'breach');
    // p1's claim on b at height 8 — earlier than k0's 10 → the causer is the later claim's side: 'k4'.
    const early = folded('kaaaaaaaaaaaaaac', P1, 8, S1, [[5, 7]]);
    assert.equal(await claimTieBreak(host(f, view(S1, [k0, early])), PATH, S1, S2, S3), 'k4');
    // at height 12 — later than k0 → 'breach'.
    const late = folded('kaaaaaaaaaaaaaad', P1, 12, S1, [[5, 7]]);
    assert.equal(await claimTieBreak(host(f, view(S1, [k0, late])), PATH, S1, S2, S3), 'breach');
    // no local claim → the causer is the local side with no published claim: 'k4'.
    assert.equal(await claimTieBreak(host(f, view(S1, [early])), PATH, S1, S2, S3), 'k4');
    // conflict rows 12–13 (outside k0's rows 5–7): no local claim touches them → 'k4'.
    const S2c = f.add('4'.repeat(40), PATH, withRow(M15(), 12, '    v = 30'));
    const S3c = f.add('5'.repeat(40), PATH, withRow(M15(), 13, '    v = 31'));
    assert.equal(await claimTieBreak(host(f, view(S1, [k0])), PATH, S1, S2c, S3c), 'k4');
  } finally { await f.close(); }
});

// F4-81 (t15-t16#0): the conflict rows are the base rows BOTH sides' hunks cover (D8 step 4) — a side's hunk
// elsewhere in the file decides nothing.
test('claimTieBreak: a local edit inside k0 plus a conflict outside k0 (conflict row 12) is k4 (F4-81)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    // LOCAL edits row 6 (inside k0, b rows 5–7) AND row 12; TIP edits only row 12 → the conflict rows are row 12 only.
    const S2 = f.add('2'.repeat(40), PATH, withRow(withRow(M15(), 6, '    y = x + 9'), 12, '    v = 30'));
    const S3 = f.add('3'.repeat(40), PATH, withRow(M15(), 12, '    v = 31'));
    const k0 = folded(K0, P0, 10, S1, [[5, 7]]);
    assert.equal(await claimTieBreak(host(f, view(S1, [k0])), PATH, S1, S2, S3), 'k4', 'conflict row 12 lies outside k0');
  } finally { await f.close(); }
});

test('claimTieBreak: an earlier TIP-side claim on rows TIP edits outside the conflict rows does not hide the breach (F4-81)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const S2 = f.add('2'.repeat(40), PATH, withRow(M15(), 6, '    y = x + 9'));   // LOCAL row 6 (inside k0)
    // TIP edits row 6 (the conflict) AND row 12 (inside p1's earlier claim on c rows 10–15).
    const S3 = f.add('3'.repeat(40), PATH, withRow(withRow(M15(), 6, '    y = x + 8'), 12, '    v = 31'));
    const k0 = folded(K0, P0, 10, S1, [[5, 7]]);
    const cEarly = folded('kaaaaaaaaaaaaaac', P1, 8, S1, [[10, 15]]);
    assert.equal(await claimTieBreak(host(f, view(S1, [k0, cEarly])), PATH, S1, S2, S3), 'breach', 'p1\'s claim on c does not touch the conflict row 6');
  } finally { await f.close(); }
});

/** A host over a cold line cache: `lines` answers only what `load` read (the engine's cache-backed reader). */
const coldHost = (f: Fixture, v: ClaimView, store: ReadonlyMap<Oid, readonly Buffer[]>): TieBreakHost & { readonly loads: Oid[] } => {
  const warm = new Map<Oid, readonly Buffer[]>();
  const loads: Oid[] = [];
  return {
    self: P0, regionSpec: RS, view: v, loads,
    lines: (ref: BlobRef) => warm.get(ref as Oid) ?? null,
    load: async (ref: BlobRef) => {
      loads.push(ref as Oid);
      const l = store.get(ref as Oid) ?? f.linesMap.get(ref as Oid);
      if (l !== undefined) warm.set(ref as Oid, l);
    },
    table: (ref: BlobRef, path: string) => f.u.s.table(f.diskMap.get(ref as Oid)!, path, { epochBase: UNIT_EPOCH_BASE }),
  };
};

// F4-82 (t15-t16#1): the tie-break preloads every claim's anchor blob before mapping it; a cold cache must not turn
// a local claim into WHOLE_FILE.
test('claimTieBreak: a local claim whose anchor blob is not cached yet maps from it after a load (F4-82)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const ANCHOR = parseOid('6'.repeat(40));   // k0's anchor blob (same rows as S1): only the store holds its lines
    const S2c = f.add('4'.repeat(40), PATH, withRow(M15(), 12, '    v = 30'));
    const S3c = f.add('5'.repeat(40), PATH, withRow(M15(), 12, '    v = 31'));
    const k0 = folded(K0, P0, 10, ANCHOR, [[5, 7]]);
    const h = coldHost(f, view(S1, [k0]), new Map([[ANCHOR, split(M15())]]));
    assert.equal(await claimTieBreak(h, PATH, S1, S2c, S3c), 'k4', 'a cold anchor must not turn a row-12 conflict into a breach');
    assert.ok(h.loads.includes(ANCHOR), 'the anchor blob was loaded');
  } finally { await f.close(); }
});

// F4-60 / F4-61 (perf-sec#1, #7): the diff runs through the host's worker seam, once per side; the local-mode
// mapping reads the host's deadline('map') — an expired one maps WHOLE_FILE (REG-07, 04-regions:499).
test('claimTieBreak: hunks through the host seam once per side; an expired map deadline maps WHOLE_FILE (F4-60, F4-61)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const S2c = f.add('4'.repeat(40), PATH, withRow(M15(), 12, '    v = 30'));
    const S3c = f.add('5'.repeat(40), PATH, withRow(M15(), 13, '    v = 31'));
    const k0 = folded(K0, P0, 10, S1, [[5, 7]]);
    const k1 = folded('kaaaaaaaaaaaaaae', P0, 11, S1, [[1, 2]]);
    const calls: string[] = [];
    const seam = (expired: boolean): TieBreakHost => ({
      ...host(f, view(S1, [k0, k1])),
      hunks: async (from, to) => {
        calls.push(`${from as string}>${to as string}`);
        return hunks(f.linesMap.get(from as Oid)!, f.linesMap.get(to as Oid)!);
      },
      mapDeadline: () => ({ kind: 'map', budgetMs: 200, expired: () => expired, remainingMs: () => (expired ? 0 : 200) }),
    });
    assert.equal(await claimTieBreak(seam(false), PATH, S1, S2c, S3c), 'k4', 'rows 12–13 lie outside both local claims');
    assert.deepEqual([...calls].sort(), [`${S1}>${S2c}`, `${S1}>${S3c}`], 'one worker diff per side, none on this thread');
    assert.equal(await claimTieBreak(seam(true), PATH, S1, S2c, S3c), 'breach', 'an expired map deadline maps k0 WHOLE_FILE: it touches every row');
  } finally { await f.close(); }
});
