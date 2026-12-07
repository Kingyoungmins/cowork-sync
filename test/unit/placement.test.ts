// The placement check tests (Plan 4 Task 15; 04-regions §3.8; REG-24 (a)/(b), ENG-29; R1-131, R1-132, R1-130,
// R4-07, R4-48): sub-check (a) the identity of every hunk's post-image unit label across the merge — the premerge
// same-tail misplacement (Task 2's fixture), the TOMBSTONE and WHOLE_FILE images, the symbol-table-only and
// both-sides scope; sub-check (b) the fence over a foreign claim with the window's B1 admitted exemption; the
// base-move form (fence: null) runs (a) only. inlineWorkers through the unit RegionService (the emit tests'
// pattern); the four trees are hand-built TreeViews over registered blobs — the real merge-tree form is the
// integration tests' (T-REG-06); placementCheck takes any four trees (R1-130), so the unit form is legitimate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { placementCheck, type PlacementInput, type PlacementIo } from '../../src/claims/placement.js';
import { hunks } from '../../src/regions/mapper.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { TreeView, BlobRef, DiskSnapshotId } from '../../src/regions/types.js';
import type { GateResult, SeatKey, ClaimView, ViewClaim } from '../../src/claims/types.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import type { PeerId } from '../../src/board/ids.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';
import { bigLf } from '../helpers/regionFixtures.js';

const T = { timeout: 5 * 60_000 };
const P0 = 'p0' as PeerId;
const P1 = 'p1' as PeerId;
const PATH = 'src/m.py';
const RS = 'rs-1';
const K1 = 'kaaaaaaaaaaaaaab';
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
const insertAfter = (b: Buffer, row: number, lines: readonly string[]): Buffer => {
  const parts = b.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  parts.splice(row, 0, ...lines);
  return buf(parts);
};
/** The premerge fixture (Task 2's; the checked-in files). */
const FIX_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'regions', 'premerge');
const premerge = (name: string): Buffer => readFileSync(join(FIX_DIR, `${name}.py`));

const split = (b: Buffer): readonly Buffer[] => {
  const parts = b.toString('utf8').split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((r) => Buffer.from(`${r}\n`, 'utf8'));
};

/** Unique valid-hex oids for the fixture's registered blobs (parseOid refuses non-hex letters). */
let hexCounter = 0;
const nextHex = (): string => (hexCounter++).toString(16).padStart(40, '0');

/** A TreeView over a per-path map (oid or null for ABSENT; an absent key is ABSENT too). */
const tv = (m: ReadonlyMap<string, Oid | null>): TreeView => ({
  tree: null, overlay: new Map(),
  entry: async (p) => {
    const oid = m.get(p);
    return oid === undefined || oid === null ? 'ABSENT' : { blob: oid, mode: '100644' as const };
  },
});

interface Fixture {
  readonly u: UnitService;
  readonly io: PlacementIo;
  add(hex: string, path: string, bytes: Buffer): Oid;
  close(): Promise<void>;
}

async function fixture(): Promise<Fixture> {
  const u = await unitService();
  const linesMap = new Map<Oid, readonly Buffer[]>();
  const diskMap = new Map<Oid, DiskSnapshotId>();
  const io: PlacementIo = {
    regionSpec: u.s.deps.regionSpec,
    lines: (ref: BlobRef) => linesMap.get(ref as Oid) ?? null,
    load: async () => undefined,
    table: (ref: BlobRef, path: string) => u.s.table(diskMap.get(ref as Oid)!, path, { epochBase: UNIT_EPOCH_BASE }),
  };
  return {
    u, io,
    add: (hex, path, bytes) => {
      const oid = parseOid(hex);
      linesMap.set(oid, split(bytes));
      diskMap.set(oid, u.snap(path, bytes));
      return oid;
    },
    close: () => u.close(),
  };
}

/** A folded HELD claim of another daemon's seat on the given anchor blob (rows as stored). */
const claim = (id: string, peer: PeerId, seat: string, anchor: Oid, ranges: Array<[number, number]>, label: ClaimLabel = LABEL_B): ViewClaim => ({
  claimId: id, path: PATH, holder: { peer, seat, epoch: 'e-1', agent: 'main' }, granularity: 'symbol',
  label, regionSpec: RS, csId: 'cs-x',
  source: { kind: 'folded', anchor: parseOid('9'.repeat(40)), anchorBlob: anchor, ranges, tombstones: [] },
  order: { tier: 0, a: 10, b: 0 }, grant: null, reservedForReq: null,
});

const input = (o: { base: ReadonlyMap<string, Oid | null>; ours: ReadonlyMap<string, Oid | null>; theirs: ReadonlyMap<string, Oid | null>; out: ReadonlyMap<string, Oid | null>; paths: readonly string[]; fence?: PlacementInput['fence'] }): PlacementInput => ({
  base: tv(o.base), ours: tv(o.ours), theirs: tv(o.theirs), out: tv(o.out), paths: o.paths, fence: o.fence ?? null,
});
const one = (oid: Oid | null): ReadonlyMap<string, Oid | null> => new Map([[PATH, oid]]);

test('identity passes when each hunk post-image unit is the unit at its image in out (REG-24 (a), R1-131, R1-051)', T, async () => {
  const f = await fixture();
  try {
    const B = f.add('b'.repeat(40), PATH, M15());
    const O = f.add(nextHex(), PATH, withRow(M15(), 7, '    z = 1'));
    // theirs inserts 4 rows inside b (after row 6): b becomes rows 5–11 in theirs and in their merge.
    const T4 = f.add(nextHex(), PATH, insertAfter(M15(), 6, ['    w = 1', '    w = 2', '    w = 3', '    w = 4']));
    const OUT = f.add(nextHex(), PATH, withRow(insertAfter(M15(), 6, ['    w = 1', '    w = 2', '    w = 3', '    w = 4']), 11, '    z = 1'));
    const fails = await placementCheck(input({ base: one(B), ours: one(O), theirs: one(T4), out: one(OUT), paths: [PATH] }), f.io);
    assert.deepEqual(fails, []);
  } finally { await f.close(); }
});

test('identity fails the premerge same-tail path (T-REG-06, R1-131)', T, async () => {
  const f = await fixture();
  try {
    // Task 2's fixture: ours (the checked-in premerge/ours.py) appends audit("order", total) after
    // compute_total's `    return round(total, 2)` — a line compute_tax ends with too. A peer's clean insert of a
    // new neighbour unit between them (compute_vat, the same identical tail) slides ours' append into that
    // neighbour: the merge output attaches the insertion after the neighbour's identical return row (the
    // same-tail slide; the real merge-tree bytes are the integration T-REG-06's business — this unit form pins
    // the mapper's deterministic verdict for the slide).
    const base = premerge('base');
    const ours = premerge('ours');
    const bLines = base.toString('utf8').replace(/\n$/, '').split('\n');
    const vatAt = bLines.findIndex((l) => l === 'def compute_tax(total, rate):');
    const theirs = buf([...bLines.slice(0, vatAt), 'def compute_vat(total):', '    total = total * 0.2', '    return round(total, 2)', ...bLines.slice(vatAt)]);
    const vatReturn = theirs.toString('utf8').split('\n').findIndex((l) => l === '    return round(total, 2)' && theirs.toString('utf8').split('\n').indexOf(l) === vatAt + 2);
    void vatReturn;
    const tLines = theirs.toString('utf8').replace(/\n$/, '').split('\n');
    const slideAt = vatAt + 3;   // right after compute_vat's `    return round(total, 2)` (the identical tail row)
    tLines.splice(slideAt, 0, '    audit("order", total)');
    const slid = buf(tLines);
    const B = f.add(nextHex(), PATH, base);
    const O = f.add(nextHex(), PATH, ours);
    const TT = f.add(nextHex(), PATH, theirs);
    const OUT = f.add(nextHex(), PATH, slid);
    const fails = await placementCheck(input({ base: one(B), ours: one(O), theirs: one(TT), out: one(OUT), paths: [PATH] }), f.io);
    // Under the one mapper's leftmost-minimal alignment the slid pure insertion has no b-side in out (the slide
    // re-inserts it in the neighbour: delete ours' row, insert it after the neighbour's identical tail), so the
    // post image is TOMBSTONE — the same (a) failure routing the path to D8; the verifier's tooling reported the
    // slide as symbol_in_SNAP=compute_total vs symbol_in_OUT=compute_tax (label_mismatch), and the real
    // merge-tree bytes are pinned by the integration T-REG-06 cell at its first green run (R4-21).
    assert.deepEqual(fails, [{ path: PATH, sub: 'a', reason: 'tombstone', claimId: null }]);
  } finally { await f.close(); }
});

test('identity fails on a TOMBSTONE or WHOLE_FILE image (R1-131)', T, async () => {
  const f = await fixture();
  try {
    const B = f.add('b'.repeat(40), PATH, M15());
    // ours inserts a unique row inside c; out = theirs, which does not carry it → the image is TOMBSTONE.
    const O = f.add(nextHex(), PATH, insertAfter(M15(), 11, ['    audit("x")']));
    const TT = f.add(nextHex(), PATH, withRow(M15(), 2, '    return 2'));
    const fails = await placementCheck(input({ base: one(B), ours: one(O), theirs: one(TT), out: one(TT), paths: [PATH] }), f.io);
    assert.deepEqual(fails, [{ path: PATH, sub: 'a', reason: 'tombstone', claimId: null }]);
  } finally { await f.close(); }
});

test('identity fails whole_file when the image cannot be placed within the map distance (R1-131)', T, async () => {
  const f = await fixture();
  try {
    // bigBomCrlf(5_960) without the BOM, every row LF: 5,960 rows, 432 leaf units.
    const base = bigLf(5_960);
    const B = f.add('b'.repeat(40), PATH, base);
    // ours edits the first row of the first real leaf unit (its unit's own row — the image has a unit to sit in).
    const table = await f.io.table(B, PATH);
    if (!('units' in table)) throw new Error('the base file parsed to no table');
    const unit = table.units.find((u) => u.leaf && !u.residue && u.kind !== 'block' && u.ranges.length > 0);
    if (unit === undefined) throw new Error('no leaf unit in the base file');
    const row = unit.ranges[0]![0];
    const O = f.add(nextHex(), PATH, withRow(base, row, `${base.toString('utf8').replace(/\n$/, '').split('\n')[row - 1]!} # touched`));
    // theirs rewrites 5,001 rows: the diff ours→out exceeds D_CAP → the image is WHOLE_FILE (the mapping returns it
    // before any image lookup — R1-131's whole_file).
    const tLines = base.toString('utf8').replace(/\n$/, '').split('\n');
    for (let i = 99; i < 5_100; i++) tLines[i] = `${tLines[i]!} # churn`;
    const TT = f.add(nextHex(), PATH, buf(tLines));
    const fails = await placementCheck(input({ base: one(B), ours: one(O), theirs: one(TT), out: one(TT), paths: [PATH] }), f.io);
    assert.deepEqual(fails, [{ path: PATH, sub: 'a', reason: 'whole_file', claimId: null }]);
  } finally { await f.close(); }
});

test('identity checks only symbol-table paths both sides changed (R1-131)', T, async () => {
  const f = await fixture();
  try {
    const B = f.add('b'.repeat(40), PATH, M15());
    const O = f.add(nextHex(), PATH, withRow(M15(), 7, '    z = 1'));
    const TT = f.add(nextHex(), PATH, M15());   // theirs did not change src/m.py
    const LONG = 'docs/long.md';
    const LB = f.add('1'.repeat(40), LONG, Buffer.from(`${Array.from({ length: 900 }, (_, i) => `line ${i + 1}`).join('\n')}\n`, 'utf8'));
    const LO = f.add('2'.repeat(40), LONG, Buffer.from(`${Array.from({ length: 900 }, (_, i) => `line ${i + 1} (ours)`).join('\n')}\n`, 'utf8'));
    const LT = f.add('3'.repeat(40), LONG, Buffer.from(`${Array.from({ length: 900 }, (_, i) => `line ${i + 1} (theirs)`).join('\n')}\n`, 'utf8'));
    const fails = await placementCheck(
      input({ base: new Map([[PATH, B], [LONG, LB]]), ours: new Map([[PATH, O], [LONG, LO]]), theirs: new Map([[PATH, TT], [LONG, LT]]), out: new Map([[PATH, O], [LONG, LO]]), paths: [PATH, LONG] }),
      f.io,
    );
    assert.deepEqual(fails, []);
  } finally { await f.close(); }
});

test('fence fails a path whose out changes a line inside a foreign claim not admitted, and the admitted entry exempts it (REG-24 (b), R1-132)', T, async () => {
  const f = await fixture();
  try {
    const B = f.add('b'.repeat(40), PATH, M15());
    const TT = f.add(nextHex(), PATH, withRow(M15(), 10, '    v = 30'));   // theirs edits c
    const OUT = f.add(nextHex(), PATH, withRow(withRow(M15(), 10, '    v = 30'), 6, '    y = x + 5'));   // out edits b too
    const view: ClaimView = { tip: parseOid('f'.repeat(40)), claims: [claim(K1, P1, '2', TT, [[5, 7]])] };
    const seats = new Map<string, readonly SeatKey[]>([[PATH, [{ peer: P0, seat: '1' }]]]);
    const gate0: GateResult = { blocked: [], admitted: [] };
    const fails = await placementCheck(input({ base: one(B), ours: one(TT), theirs: one(TT), out: one(OUT), paths: [PATH], fence: { gate: gate0, view, publishingSeats: seats, self: P0 } }), f.io);
    assert.deepEqual(fails, [{ path: PATH, sub: 'b', reason: 'fence', claimId: K1 }]);
    const gate1: GateResult = { blocked: [], admitted: [{ csId: 'cs-1', claimId: K1, path: PATH }] };
    const ok = await placementCheck(input({ base: one(B), ours: one(TT), theirs: one(TT), out: one(OUT), paths: [PATH], fence: { gate: gate1, view, publishingSeats: seats, self: P0 } }), f.io);
    assert.deepEqual(ok, []);
  } finally { await f.close(); }
});

test('placementCheck runs on any four trees: the base-move form is (a) only (R1-130, R4-07, B-9)', T, async () => {
  const f = await fixture();
  try {
    const B = f.add('b'.repeat(40), PATH, M15());
    const TIP = f.add(nextHex(), PATH, withRow(M15(), 2, '    return 2'));
    const HR = f.add(nextHex(), PATH, M15());
    // newtree misplaced the local row-11 edit into c's neighbour... the image lands outside every unit of TIP:
    // ours = M15 with a unique row inside c, newtree = TIP (the row is gone) → TOMBSTONE under (a).
    const O = f.add(nextHex(), PATH, insertAfter(M15(), 11, ['    audit("x")']));
    const NEW = TIP;   // newtree lost the local edit: the out side is theirs' content (the same registered blob)
    const fails = await placementCheck(input({ base: one(B), ours: one(O), theirs: one(TIP), out: one(NEW), paths: [PATH] }), f.io);
    assert.deepEqual(fails, [{ path: PATH, sub: 'a', reason: 'tombstone', claimId: null }]);
    void HR;
  } finally { await f.close(); }
});

// F4-85 / F4-60 (perf-sec#2, #1): sub-check (a) diffs ours→out once per path — through the io's worker seam when it
// offers one — and images every hunk through that one hunk list (never one full diff per hunk on this thread).
test('identity: 300 hunks make one ours→out diff, through the io seam (F4-85, F4-60)', T, async () => {
  const f = await fixture();
  try {
    const defs = (tag: (i: number) => string): string[] => Array.from({ length: 300 }, (_, i) => [`def f${i}():`, `    return ${i}${tag(i)}`, '']).flat();
    const B = f.add(nextHex(), PATH, buf(defs(() => '')));
    const O = f.add(nextHex(), PATH, buf(defs(() => ' + 1')));                 // ours edits every return row: 300 hunks
    const TT = f.add(nextHex(), PATH, buf([...defs(() => ''), 'def tail():', '    return 0']));
    const OUT = f.add(nextHex(), PATH, buf([...defs(() => ' + 1'), 'def tail():', '    return 0']));
    const calls: string[] = [];
    const lines = f.io.lines;
    const io: PlacementIo = {
      ...f.io,
      hunks: async (from, to) => {
        calls.push(`${from as string}>${to as string}`);
        return hunks(lines(from as BlobRef)!, lines(to as BlobRef)!);
      },
    };
    const fails = await placementCheck(input({ base: one(B), ours: one(O), theirs: one(TT), out: one(OUT), paths: [PATH] }), io);
    assert.deepEqual(fails, [], 'every hunk keeps its unit');
    assert.equal(calls.filter((c) => c === `${O}>${OUT}`).length, 1, `one ours→out diff for 300 hunks: ${JSON.stringify(calls)}`);
  } finally { await f.close(); }
});

// F4-82 (t15-t16#1): the fence preloads each claim's source blobs; a claim anchored at a blob the cache has not read
// yet maps from it after a load, so an unclaimed local edit is not displaced.
test('fence on a cold cache: a claim on c does not fence a local edit in b once its anchor is loaded (F4-82)', T, async () => {
  const f = await fixture();
  try {
    const B = f.add('b'.repeat(40), PATH, M15());
    const TT = f.add(nextHex(), PATH, withRow(M15(), 10, '    v = 30'));
    const OUT = f.add(nextHex(), PATH, withRow(withRow(M15(), 10, '    v = 30'), 6, '    y = x + 5'));   // the local edit in b
    const ANCHOR = parseOid(nextHex());   // the claim's anchor blob (TIP's bytes): only the store has its rows
    const warm = new Map<Oid, readonly Buffer[]>();
    const store = new Map<Oid, readonly Buffer[]>([[ANCHOR, split(withRow(M15(), 10, '    v = 30'))]]);
    const io: PlacementIo = {
      ...f.io,
      lines: (ref: BlobRef) => warm.get(ref as Oid) ?? null,
      load: async (ref: BlobRef) => {
        const l = store.get(ref as Oid) ?? f.io.lines(ref);
        if (l !== null && l !== undefined) warm.set(ref as Oid, l);
      },
    };
    const view: ClaimView = { tip: parseOid('f'.repeat(40)), claims: [{ ...claim(K1, P1, '2', ANCHOR, [[10, 15]], { kind: 'function', qualname: 'c', simple: 'c', type: '', disc: '' }), regionSpec: f.io.regionSpec }] };
    const seats = new Map<string, readonly SeatKey[]>([[PATH, [{ peer: P0, seat: '1' }]]]);
    const fails = await placementCheck(input({ base: one(B), ours: one(TT), theirs: one(TT), out: one(OUT), paths: [PATH], fence: { gate: { blocked: [], admitted: [] }, view, publishingSeats: seats, self: P0 } }), io);
    assert.deepEqual(fails, [], 'the claim on c maps to rows 10–15: the edit in b is not fenced');
  } finally { await f.close(); }
});

// F4-61 (perf-sec#7): the fence's local-mode mapping reads the io's deadline('map'); an expired one maps the claim
// WHOLE_FILE (REG-07, 04-regions:499) and the fence fails the path (R-F4-8: a degrade only blocks more).
test('fence: an expired map deadline maps a foreign claim WHOLE_FILE and fences any change of the path (F4-61)', T, async () => {
  const f = await fixture();
  try {
    const B = f.add('b'.repeat(40), PATH, M15());
    const TT = f.add(nextHex(), PATH, withRow(M15(), 10, '    v = 30'));
    const OUT = f.add(nextHex(), PATH, withRow(withRow(M15(), 10, '    v = 30'), 2, '    return 5'));   // outside the claim (b)
    const view: ClaimView = { tip: parseOid('f'.repeat(40)), claims: [{ ...claim(K1, P1, '2', TT, [[5, 7]]), regionSpec: f.io.regionSpec }] };
    const seats = new Map<string, readonly SeatKey[]>([[PATH, [{ peer: P0, seat: '1' }]]]);
    // ours = base: sub-check (a) has no hunk to place (it would degrade WHOLE_FILE under the same expired deadline too).
    const inp = input({ base: one(B), ours: one(B), theirs: one(TT), out: one(OUT), paths: [PATH], fence: { gate: { blocked: [], admitted: [] }, view, publishingSeats: seats, self: P0 } });
    const deadline = (expired: boolean): PlacementIo => ({ ...f.io, mapDeadline: () => ({ kind: 'map', budgetMs: 200, expired: () => expired, remainingMs: () => (expired ? 0 : 200) }) });
    assert.deepEqual(await placementCheck(inp, deadline(false)), [], 'mapped exactly: row 2 lies outside b');
    assert.deepEqual(await placementCheck(inp, deadline(true)), [{ path: PATH, sub: 'b', reason: 'fence', claimId: K1 }], 'expired: WHOLE_FILE fences the path');
  } finally { await f.close(); }
});

// F4-58 (b) (t17-sim#6): the fence's REG-19 exception is per path — a path whose groups' seats are all the holder
// seat is not fenced, while a path carried by another seat's group is, in the same delta.
test('fence: publishingSeats is per path — the holder seat\'s own path passes, another seat\'s path is fenced (F4-58 b)', T, async () => {
  const f = await fixture();
  try {
    const Q = 'src/q.py';
    const B = f.add('b'.repeat(40), PATH, M15());
    const TT = f.add(nextHex(), PATH, withRow(M15(), 10, '    v = 30'));
    const OUT = f.add(nextHex(), PATH, withRow(withRow(M15(), 10, '    v = 30'), 6, '    y = x + 5'));   // edits b (claimed)
    const QB = f.add(nextHex(), Q, M15());
    const QT = f.add(nextHex(), Q, withRow(M15(), 10, '    v = 31'));
    const QOUT = f.add(nextHex(), Q, withRow(withRow(M15(), 10, '    v = 31'), 6, '    y = x + 6'));
    const onQ: ViewClaim = { ...claim('kaaaaaaaaaaaaaac', P0, '2', QT, [[5, 7]]), path: Q, regionSpec: f.io.regionSpec };
    const view: ClaimView = { tip: parseOid('f'.repeat(40)), claims: [{ ...claim(K1, P0, '2', TT, [[5, 7]]), regionSpec: f.io.regionSpec }, onQ] };
    // PATH is carried only by the holder seat 2's group; Q by seat 1's group.
    const seats = new Map<string, readonly SeatKey[]>([[PATH, [{ peer: P0, seat: '2' }]], [Q, [{ peer: P0, seat: '1' }]]]);
    const fails = await placementCheck(input({
      base: new Map([[PATH, B], [Q, QB]]), ours: new Map([[PATH, TT], [Q, QT]]), theirs: new Map([[PATH, TT], [Q, QT]]), out: new Map([[PATH, OUT], [Q, QOUT]]),
      paths: [PATH, Q], fence: { gate: { blocked: [], admitted: [] }, view, publishingSeats: seats, self: P0 },
    }), f.io);
    assert.deepEqual(fails, [{ path: Q, sub: 'b', reason: 'fence', claimId: 'kaaaaaaaaaaaaaac' }], 'only the path another seat carries is fenced');
  } finally { await f.close(); }
});
