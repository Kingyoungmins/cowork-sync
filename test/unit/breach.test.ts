// The breach tests (Plan 4 Task 15; 04-regions §3.16; REG-25, T-REG-22; R1-054): hand-built BreachCommits over
// committed blobs (the walk itself is the integration tests'), the claim k0 of p0's seat s1 on b (rows 5–7 of M15).
// The path-level attribution questions (04 §3.16's two exceptions and the unambiguous holder-seat case) and the
// touch mapping run here; holdId stays null — breachStep fills it (X-28).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breach, type BreachCommit, type BreachHost } from '../../src/claims/breach.js';
import { hunks } from '../../src/regions/mapper.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { BlobRef, DiskSnapshotId } from '../../src/regions/types.js';
import type { BreachHit, ViewClaim } from '../../src/claims/types.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import type { PeerId } from '../../src/board/ids.js';
import { UNIT_EPOCH_BASE, unitService, type UnitService } from '../helpers/regionUnitService.js';

const T = { timeout: 5 * 60_000 };
const P0 = 'p0' as PeerId;
const P1 = 'p1' as PeerId;
const PATH = 'src/m.py';
const RS = 'rs-1';
const K0 = 'kaaaaaaaaaaaaaab';
const S1_SEAT = 's1';
const T1 = '1'.repeat(32);   // the other seat's seat id (its cs ids are `<t1>/<n>`)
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

/** The holder's folded HELD claim k0 (seat s1 of p0) on b; the anchor blob is the test's base bytes. */
const k0 = (anchor: Oid, o: Partial<ViewClaim> = {}): ViewClaim => ({
  claimId: K0, path: PATH, holder: { peer: P0, seat: S1_SEAT, epoch: 'e-1', agent: 'main' }, granularity: 'symbol',
  label: LABEL_B, regionSpec: RS, csId: 'cs-x',
  source: { kind: 'folded', anchor: parseOid('9'.repeat(40)), anchorBlob: anchor, ranges: [[5, 7]], tombstones: [] },
  order: { tier: 0, a: 10, b: 0 }, grant: null, reservedForReq: null, ...o,
});

const host = (f: Fixture): BreachHost => ({
  self: P0, regionSpec: RS,
  lines: (ref: BlobRef) => f.linesMap.get(ref as Oid) ?? null,
  load: async () => undefined,
  table: (ref: BlobRef, path: string) => f.u.s.table(f.diskMap.get(ref as Oid)!, path, { epochBase: UNIT_EPOCH_BASE }),
});

/** One live commit's BreachCommit over the given per-path entries. */
const commit = (o: { commit: string; baseMove?: boolean; writerPeer: PeerId | null; seats: readonly string[]; csTrailers?: BreachCommit['csTrailers']; parent: Oid | null; blob: Oid | null; csIds?: readonly string[] }): BreachCommit => ({
  commit: parseOid(o.commit),
  baseMove: o.baseMove ?? false,
  writerPeer: o.writerPeer,
  seats: o.seats,
  csTrailers: o.csTrailers ?? [],
  paths: new Map([[PATH, { parentBlob: o.parent, blob: o.blob, csIds: o.csIds ?? [] }]]),
});

test('T-REG-22: another seat\'s commit inside the claim is a hit (T-REG-22, REG-25, R1-054)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const C1 = f.add('2'.repeat(40), PATH, withRow(M15(), 6, '    y = x + 8'));   // row 6, inside b (rows 5–7)
    const bc = commit({ commit: 'c'.repeat(40), writerPeer: P1, seats: [T1], csTrailers: [{ csId: `${T1}/1`, state: 'closed' }], parent: S1, blob: C1, csIds: [`${T1}/1`] });
    const hits: BreachHit[] = await breach(host(f), [bc], [k0(S1)]);
    assert.deepEqual(hits, [{ claimId: K0, holder: { peer: P0, seat: S1_SEAT }, commit: parseOid('c'.repeat(40)), path: PATH, baseMove: false, holdId: null }]);
  } finally { await f.close(); }
});

test('the holder seat\'s commits, the holder peer\'s human commits and a granted cs_id\'s landing yield none (T-REG-22, REG-25, R2-B05)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const C1 = f.add('2'.repeat(40), PATH, withRow(M15(), 6, '    y = x + 8'));
    // The holder seat's own commit (its Cowork-Seat is the holder seat; no CS of another seat names the path —
    // the plan cell "Cowork-Seat: s1 → []").
    const own = commit({ commit: 'a'.repeat(40), writerPeer: P0, seats: [S1_SEAT], parent: S1, blob: C1, csIds: [] });
    assert.deepEqual(await breach(host(f), [own], [k0(S1)]), []);
    // The holder peer's human work (the writer peer is the holder peer, the only seat is `human`).
    const human = commit({ commit: 'b'.repeat(40), writerPeer: P0, seats: ['human'], parent: S1, blob: C1, csIds: [] });
    assert.deepEqual(await breach(host(f), [human], [k0(S1)]), []);
    // The grant landing: a closed Cowork-CS for the claim's grant cs_id.
    const granted = k0(S1, { grant: { req_id: 'r1', grantee: { peer: P1, epoch: 'e-1', seat: T1 }, cs_id: `${T1}/2`, since_height: 11 } });
    const landing = commit({ commit: 'd'.repeat(40), writerPeer: P1, seats: [T1], csTrailers: [{ csId: `${T1}/2`, state: 'closed' }], parent: S1, blob: C1, csIds: [`${T1}/2`] });
    assert.deepEqual(await breach(host(f), [landing], [granted]), []);
  } finally { await f.close(); }
});

test('mixed attribution reports; a hunk outside the claim does not (REG-25)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const C1 = f.add('2'.repeat(40), PATH, withRow(M15(), 6, '    y = x + 8'));
    // Both the holder seat's and another seat's CS name the path: unambiguous neither way → report.
    const mixed = commit({ commit: 'c'.repeat(40), writerPeer: P1, seats: [T1], parent: S1, blob: C1, csIds: [`${S1_SEAT}/2`, `${T1}/1`] });
    const hits = await breach(host(f), [mixed], [k0(S1)]);
    assert.equal(hits.length, 1);
    assert.equal(hits[0]!.claimId, K0);
    // A commit changing only row 12 (inside c, outside the claim's rows 5–7) reports nothing.
    const C2 = f.add('3'.repeat(40), PATH, withRow(M15(), 12, '    v = 30'));
    const outside = commit({ commit: 'd'.repeat(40), writerPeer: P1, seats: [T1], csTrailers: [{ csId: `${T1}/1`, state: 'closed' }], parent: S1, blob: C2, csIds: [`${T1}/1`] });
    assert.deepEqual(await breach(host(f), [outside], [k0(S1)]), []);
  } finally { await f.close(); }
});

test('a Cowork-Base commit reports baseMove: true (T-REG-22, R4-07)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const C1 = f.add('2'.repeat(40), PATH, withRow(M15(), 6, '    y = x + 8'));
    const bc = commit({ commit: 'e'.repeat(40), baseMove: true, writerPeer: P1, seats: [T1], csTrailers: [{ csId: `${T1}/1`, state: 'closed' }], parent: S1, blob: C1, csIds: [`${T1}/1`] });
    const hits = await breach(host(f), [bc], [k0(S1)]);
    assert.equal(hits.length, 1);
    assert.equal(hits[0]!.baseMove, true);
  } finally { await f.close(); }
});

// F4-60 / F4-61 (perf-sec#1, #7): breach diffs each (parent, blob) pair once — through the host's worker seam when it
// offers one — and maps the claim under the host's deadline('map'): an expired one maps WHOLE_FILE (REG-07), so a
// commit outside the claim still reports (R-F4-8: a degrade only reports more).
test('breach: one worker diff per (parent, blob) pair; an expired map deadline maps WHOLE_FILE (F4-60, F4-61)', T, async () => {
  const f = await fixture();
  try {
    const S1 = f.add('1'.repeat(40), PATH, M15());
    const C1 = f.add('2'.repeat(40), PATH, withRow(M15(), 12, '    v = 30'));   // row 12, outside b
    // Two commits with the same (parent, blob) pair (a revert in between is not walked here).
    const bcs = ['c', 'd'].map((x) => commit({ commit: x.repeat(40), writerPeer: P1, seats: [T1], parent: S1, blob: C1, csIds: [`${T1}/1`] }));
    const calls: string[] = [];
    const seam = (expired: boolean): BreachHost => ({
      ...host(f),
      hunks: async (from, to) => {
        calls.push(`${from as string}>${to as string}`);
        return hunks(f.linesMap.get(from as Oid)!, f.linesMap.get(to as Oid)!);
      },
      mapDeadline: () => ({ kind: 'map', budgetMs: 200, expired: () => expired, remainingMs: () => (expired ? 0 : 200) }),
    });
    assert.deepEqual(await breach(seam(false), bcs, [k0(S1)]), [], 'row 12 lies outside b');
    assert.deepEqual(calls, [`${S1}>${C1}`], 'one worker diff for the repeated pair, none on this thread');
    const hits = await breach(seam(true), bcs, [k0(S1)]);
    assert.deepEqual(hits.map((h) => h.commit), [parseOid('c'.repeat(40)), parseOid('d'.repeat(40))], 'an expired map deadline maps k0 WHOLE_FILE: both commits report');
  } finally { await f.close(); }
});
