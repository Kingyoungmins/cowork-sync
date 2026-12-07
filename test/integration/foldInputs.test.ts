// The claim-fold inputs resolver over real git (F4 fix wave, group fold; 02-protocol PRO-17, 04-regions §3.5 and §3.9,
// Task 8 contract addition 3, 09-security §238 "Board ops are untrusted input"): hostile anchors and base blobs never
// halt the fold, the overlap pair is (active claim, op) with every tombstone mapped from its own anchor blob, an
// absent-path claim blocks through its tombstones, in-commit pairs are never collapsed, and fold inputs read only the
// (tree, path) entries they need. Real blobs, real commits, the real claimInputsResolver over inline workers.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import { foldCommit, initialFoldState, type FoldState, type FoldStepResult, type OwnClaimRejection } from '../../src/board/fold.js';
import { parseOpLine, type ClaimOp } from '../../src/board/ops.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { BoardDraft, WriterId } from '../../src/board/boardCommit.js';
import { claimPrecheck } from '../../src/claims/emit.js';
import { claimInputsResolver } from '../../src/claims/foldInputs.js';
import type { ClaimHostView } from '../../src/claims/host.js';
import type { Oid } from '../../src/git/oid.js';
import type { GitRepo } from '../../src/git/repo.js';
import { lineArray } from '../../src/regions/lines.js';
import { buildGitInvocation } from '../../src/git/flags.js';
import { commitFiles } from '../helpers/commitFiles.js';
import { unitService, type UnitService } from '../helpers/regionUnitService.js';
import { makeRepoFixture, type RepoFixture } from '../helpers/repoFixture.js';

const T10 = { timeout: 10 * 60_000 };

const P1 = '0123456789abcdef0123456789abcdef';
const E1 = 'fedcba9876543210fedcba9876543210';
const S1 = '00112233445566778899aabbccddeeff';
const S2 = '00112233445566778899aabbccddee00';
const P2 = '11111111111111111111111111111111';
const E2 = '22222222222222222222222222222222';
const T1 = '33333333333333333333333333333333';
const BOGUS = 'deadbeef'.repeat(5);
const PATH = 'src/a.ts';
const PROTOCOL = genesisProtocol(12, 'rs-1');

const line = (v: Record<string, unknown>): string => canonicalJson(v as Json);
const W = (peer: string, epoch: string, seq: number): WriterId => ({ peer, epoch, seq });
const join = (p: string, e: string, seq: number): Record<string, Json> =>
  ({ id: `${p}/${e}/${seq}`, type: 'join', display: 'x', plugin_version: '0', plugin_sha: '', proto: 1, regionSpec: 'rs-1', config_fingerprint: { filters: {}, autocrlf: '', eol_attrs: '', git: '2' }, coauthor_optin: false });
const seat = (p: string, e: string, seq: number, s: string): Record<string, Json> =>
  ({ id: `${p}/${e}/${seq}`, type: 'seat_start', seat_id: s, permission_mode: 'default' });
const claim = (p: string, e: string, seq: number, s: string, cid: string, o: Record<string, unknown>): Record<string, Json> => ({
  id: `${p}/${e}/${seq}`, type: 'claim', claim_id: cid, path: PATH, tombstones: [], granularity: 'block',
  label: { kind: 'function', qualname: 'a', simple: 'a', type: 'fn', disc: '' }, regionSpec: 'rs-1', cs_id: `${s}/3`,
  holder: { peer: p, seat: s, agent: 'main' }, ...o,
} as Record<string, Json>);

/** X: rows x1..x20; Y: X with one row inserted after x10; Y2: Y with one row appended. */
const X = Buffer.from(`${Array.from({ length: 20 }, (_, i) => `x${i + 1}`).join('\n')}\n`);
const Yrows = Array.from({ length: 20 }, (_, i) => `x${i + 1}`);
Yrows.splice(10, 0, 'inserted');
const Y = Buffer.from(`${Yrows.join('\n')}\n`);
const Y2 = Buffer.from(`${Yrows.join('\n')}\ntail\n`);

interface World {
  f: RepoFixture; svc: UnitService; repo: GitRepo;
  /** L1 (a.ts = X) ← L2 (Y) ← L2b (Y2) ← L3 (a.ts deleted) ← L4 (Y again); U: a parentless commit with a.ts = X. */
  L1: Oid; L2: Oid; L2b: Oid; L3: Oid; L4: Oid; U: Oid;
  bx: Oid; by: Oid; by2: Oid;
  close(): Promise<void>;
}

async function world(label: string): Promise<World> {
  const f = await makeRepoFixture(label);
  const svc = await unitService({ repo: f.repo });
  const L1 = await commitFiles(f, { [PATH]: X });
  const L2 = await commitFiles(f, { [PATH]: Y }, L1);
  const L2b = await commitFiles(f, { [PATH]: Y2 }, L2);
  const L3 = await commitFiles(f, { 'src/other.ts': 'o\n' }, L2b);
  const L4 = await commitFiles(f, { [PATH]: Y, 'src/other.ts': 'o\n' }, L3);
  const U = await commitFiles(f, { [PATH]: X, 'u.txt': 'u\n' });
  const bx = await f.repo.hashBytes(X, false);
  const by = await f.repo.hashBytes(Y, false);
  const by2 = await f.repo.hashBytes(Y2, false);
  return { f, svc, repo: f.repo, L1, L2, L2b, L3, L4, U, bx, by, by2, close: async () => { await svc.close(); await f.cleanup(); } };
}

const draft = (live: Oid, writer: WriterId, lines: string[]): BoardDraft =>
  ({ liveCode: live, writer, cs: [], protocol: PROTOCOL, opsLines: lines, checkpoint: null, heldIds: [] });

/** Folder.foldTo's wiring for one commit: the real resolver, then foldCommit with its inputs (self = P1). */
async function foldR(w: World, prev: FoldState, c: BoardDraft, repo: GitRepo = w.repo): Promise<FoldStepResult> {
  const inputs = await claimInputsResolver(repo, w.svc.s).resolve(prev, c);
  return foldCommit(prev, c, P1, inputs);
}

/** P1 (seats S1, S2) and P2 (seat T1) joined. */
async function team(w: World): Promise<FoldState> {
  let s = initialFoldState(PROTOCOL);
  s = (await foldR(w, s, draft(w.L1, W(P1, E1, 4), [line(join(P1, E1, 1)), line(seat(P1, E1, 2, S1)), line(seat(P1, E1, 3, S2))]))).state;
  return (await foldR(w, s, draft(w.L1, W(P2, E2, 3), [line(join(P2, E2, 1)), line(seat(P2, E2, 2, T1))]))).state;
}

/** One repo and region service for the file (the cells only read it); built once, closed after the last cell. */
let shared: World | null = null;
before(async () => { shared = await world('fold-inputs'); });
after(async () => { await shared?.close(); });
const W0 = (): World => shared!;

const rejections = (r: FoldStepResult): Array<[string | undefined, string | undefined, string | undefined]> =>
  (r.ownRejections.filter((x) => x.type === 'claim') as OwnClaimRejection[]).map((x) => [x.claimId, x.claimReason, x.overlaps]);

test('F4-10 (7): a random anchor with the correct base_blob folds \'anchor\' and the resolver reads nothing of it (PRO-17 anchor row)', T10, async () => {
  const w = W0();
  {
    const s = await team(w);
    const bad = draft(w.L1, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'dddddddddddddddd', { anchor: BOGUS, base_blob: w.bx, ranges: [[1, 2]] }))]);
    const r = await foldR(w, s, bad);
    assert.deepEqual(rejections(r), [['dddddddddddddddd', 'anchor', undefined]]);
    assert.equal(r.state.claims['dddddddddddddddd'], undefined);
  }
});

test('F4-10 (7b): a tombstone anchor that is a random oid, or a present commit that is no ancestor of the live code, folds \'validator\' and the fold continues (contract addition 3)', T10, async () => {
  const w = W0();
  {
    const s = await team(w);
    const random = draft(w.L2, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'eeeeeeeeeeeeeeee', { anchor: w.L2, base_blob: w.by, ranges: [[1, 2]], tombstones: [{ anchor: BOGUS, ranges: [[1, 2]] }] }))]);
    const r = await foldR(w, s, random);
    assert.deepEqual(rejections(r), [['eeeeeeeeeeeeeeee', 'validator', undefined]]);
    const stranger = draft(w.L2, W(P1, E1, 11), [line(claim(P1, E1, 10, S1, 'ffffffffffffffff', { anchor: w.L2, base_blob: w.by, ranges: [[1, 2]], tombstones: [{ anchor: w.U, ranges: [[1, 2]] }] }))]);
    const r2 = await foldR(w, r.state, stranger);
    assert.deepEqual(rejections(r2), [['ffffffffffffffff', 'validator', undefined]], 'U holds the path but is not an ancestor of L2: ABSENT');
    // The fold continues: an honest claim with an ancestor tombstone lands.
    const honest = draft(w.L2, W(P1, E1, 13), [line(claim(P1, E1, 12, S1, 'gggggggggggggggg', { anchor: w.L2, base_blob: w.by, ranges: [[1, 2]], tombstones: [{ anchor: w.L1, ranges: [[3, 4]] }] }))]);
    const r3 = await foldR(w, r2.state, honest);
    assert.deepEqual(rejections(r3), []);
    assert.equal(r3.state.claims['gggggggggggggggg']?.state, 'HELD');
  }
});

test('F4-10 (8): a random base_blob on a path another seat holds folds \'base_blob\'; the resolver never sends a pair whose blob it cannot read', T10, async () => {
  const w = W0();
  {
    let s = await team(w);
    s = (await foldR(w, s, draft(w.L1, W(P2, E2, 5), [line(claim(P2, E2, 4, T1, 'aaaaaaaaaaaaaaaa', { anchor: w.L1, base_blob: w.bx, ranges: [[1, 5]] }))]))).state;
    assert.equal(s.claims['aaaaaaaaaaaaaaaa']?.state, 'HELD');
    const bad = draft(w.L1, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'bbbbbbbbbbbbbbbb', { anchor: w.L1, base_blob: 'c'.repeat(40), ranges: [[1, 5]] }))]);
    const r = await foldR(w, s, bad);
    assert.deepEqual(rejections(r), [['bbbbbbbbbbbbbbbb', 'base_blob', undefined]]);
  }
});

test('F4-12 (5): C1 is the active claim and C2 the op — an insertion at C1\'s boundary blocks the later claim, and the daemon precheck agrees (04 §3.9)', T10, async () => {
  const w = W0();
  {
    let s = await team(w);
    s = (await foldR(w, s, draft(w.L1, W(P2, E2, 5), [line(claim(P2, E2, 4, T1, 'aaaaaaaaaaaaaaaa', { anchor: w.L1, base_blob: w.bx, ranges: [[10, 12]] }))]))).state;
    const later = claim(P1, E1, 8, S1, 'bbbbbbbbbbbbbbbb', { anchor: w.L2, base_blob: w.by, ranges: [[11, 11]] });
    const r = await foldR(w, s, draft(w.L2, W(P1, E1, 9), [line(later)]));
    assert.deepEqual(rejections(r), [['bbbbbbbbbbbbbbbb', 'claim_overlap', 'aaaaaaaaaaaaaaaa']]);
    // claimPrecheck (read-only, the daemon's pre-push check) over the same state and op says the same.
    const lines = new Map<string, readonly Buffer[]>([[w.bx, lineArray(X)], [w.by, lineArray(Y)]]);
    const host = { store: { cache: { lines: (o: string) => lines.get(o) } } } as unknown as ClaimHostView;
    const { id: _id, ...fill } = parseOpLine(line(later)) as ClaimOp;
    void _id;
    assert.deepEqual(claimPrecheck([fill], s, host).map((x) => x.overlaps), ['aaaaaaaaaaaaaaaa'], 'precheck and fold agree');
  }
});

test('F4-12 (6): an active claim\'s tombstone at another anchor is mapped from that anchor\'s blob and blocks its image (04 §3.9 step 2)', T10, async () => {
  const w = W0();
  {
    let s = await team(w);
    s = (await foldR(w, s, draft(w.L2, W(P2, E2, 5), [line(claim(P2, E2, 4, T1, 'aaaaaaaaaaaaaaaa', { anchor: w.L2, base_blob: w.by, ranges: [[1, 1]], tombstones: [{ anchor: w.L1, ranges: [[5, 7]] }] }))]))).state;
    assert.equal(s.claims['aaaaaaaaaaaaaaaa']?.state, 'HELD');
    const r = await foldR(w, s, draft(w.L2, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'bbbbbbbbbbbbbbbb', { anchor: w.L2, base_blob: w.by, ranges: [[5, 7]] }))]));
    assert.deepEqual(rejections(r), [['bbbbbbbbbbbbbbbb', 'claim_overlap', 'aaaaaaaaaaaaaaaa']]);
    // Disjoint from both the ranges and the tombstone's image: HELD.
    const r2 = await foldR(w, s, draft(w.L2, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'bbbbbbbbbbbbbbbb', { anchor: w.L2, base_blob: w.by, ranges: [[15, 16]] }))]));
    assert.deepEqual(rejections(r2), []);
  }
});

test('F4-12 (6b): an absent-path claim keeps blocking through its tombstones (04 §3.5 absent-path form, REG-10)', T10, async () => {
  const w = W0();
  {
    let s = await team(w);
    s = (await foldR(w, s, draft(w.L3, W(P2, E2, 5), [line(claim(P2, E2, 4, T1, 'aaaaaaaaaaaaaaaa', { anchor: w.L3, base_blob: null, ranges: [], tombstones: [{ anchor: w.L1, ranges: [[5, 7]] }] }))]))).state;
    assert.equal(s.claims['aaaaaaaaaaaaaaaa']?.state, 'HELD', 'the absent-path form folds HELD');
    const r = await foldR(w, s, draft(w.L4, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'bbbbbbbbbbbbbbbb', { anchor: w.L4, base_blob: w.by, ranges: [[5, 7]] }))]));
    assert.deepEqual(rejections(r), [['bbbbbbbbbbbbbbbb', 'claim_overlap', 'aaaaaaaaaaaaaaaa']]);
  }
});

test('F4-17: an in-commit re-anchor and a later claim of another seat on its new lines are paired, never collapsed with the record\'s old pair', T10, async () => {
  const w = W0();
  {
    let s = await team(w);
    s = (await foldR(w, s, draft(w.L1, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'xxxxxxxxxxxxxxxx', { anchor: w.L1, base_blob: w.bx, ranges: [[1, 2]] }))]))).state;
    assert.equal(s.claims['xxxxxxxxxxxxxxxx']?.state, 'HELD');
    const r = await foldR(w, s, draft(w.L1, W(P1, E1, 12), [
      line(claim(P1, E1, 10, S1, 'xxxxxxxxxxxxxxxx', { anchor: w.L1, base_blob: w.bx, ranges: [[10, 12]] })),
      line(claim(P1, E1, 11, S2, 'yyyyyyyyyyyyyyyy', { anchor: w.L1, base_blob: w.bx, ranges: [[10, 12]] })),
    ]));
    assert.deepEqual(rejections(r), [['yyyyyyyyyyyyyyyy', 'claim_overlap', 'xxxxxxxxxxxxxxxx']]);
    assert.deepEqual(r.state.claims['xxxxxxxxxxxxxxxx']?.ranges, [[10, 12]]);
  }
});

test('F4-21: three tombstone anchors of one path each are read entry by entry — no full-tree listing', T10, async () => {
  const w = W0();
  const s = await team(w);
  const trees: string[] = [];
  const lsr: string[][] = [];
  // A spy over the repo: every readTreeMap (a full-tree map) and every `ls-tree -r` the resolver asks for.
  const spy = new Proxy(w.repo, {
    get(target, prop) {
      if (prop === 'readTreeMap') return async (t: Oid) => { trees.push(t); return target.readTreeMap(t); };
      if (prop === 'run') return async (a: string[], o?: Parameters<GitRepo['run']>[1]) => {
        if (a[0] === 'ls-tree' && a.includes('-r')) lsr.push(a);
        return target.run(a, o);
      };
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(target) : v;
    },
  });
  const c = draft(w.L4, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'tttttttttttttttt', {
    anchor: w.L4, base_blob: w.by, ranges: [[20, 21]],
    tombstones: [{ anchor: w.L1, ranges: [[1, 1]] }, { anchor: w.L2, ranges: [[2, 2]] }, { anchor: w.L2b, ranges: [[3, 3]] }],
  }))]);
  const r = await foldR(w, s, c, spy);
  assert.deepEqual(rejections(r), []);
  assert.equal(r.state.claims['tttttttttttttttt']?.state, 'HELD', 'the three tombstones are valid (each anchor holds the path)');
  const anchors = new Set<string>([w.L1, w.L2, w.L2b]);
  assert.deepEqual(trees.filter((t) => anchors.has(t)), [], 'no readTreeMap of a tombstone anchor');
  assert.deepEqual(lsr.filter((a) => a.some((x) => anchors.has(x))), [], 'no ls-tree -r of a tombstone anchor');
  assert.deepEqual(trees, [], 'nor of the live code: only the named entries are read');
});
// ---- Fix round 1 (ROBUST review C-1, M-3) ----------------------------------------------------------------------

test('round 1 C-1: claim paths that Windows quoting doubles never push a tree read past the command-line limit (F4-10 class)', T10, async () => {
  // The reviewer's shape (probe p5): n claim ops whose paths are distinct runs of '"' (validPathSyntax admits '"'),
  // ~16,000 raw characters in all — one argv chunk under a raw-length budget, ~32,800 characters once win32 quotes
  // each '"' as '\"'. Every op is the absent-path case (the paths are not in the tree): each folds 'base_blob' and
  // the resolver answers instead of failing the spawn.
  const w = W0();
  const s = await team(w);
  const n = 60;
  const total = 16_001 - n;
  const base = Math.floor((total - (n * (n - 1)) / 2) / n);
  const A32 = 'abcdefghijklmnopqrstuvwxyz234567';
  const lines = Array.from({ length: n }, (_, i) => {
    const len = base + i + (i === n - 1 ? total - (n * base + (n * (n - 1)) / 2) : 0);
    return line(claim(P1, E1, 10 + i, S1, `qqqqqqqqqqqqqq${A32[Math.floor(i / 32)]!}${A32[i % 32]!}`, { anchor: w.L1, base_blob: w.bx, ranges: [[1, 1]], path: '"'.repeat(len), label: { kind: '', qualname: '', simple: '', type: '', disc: '' } }));
  });
  // Every git call the resolver makes, measured as the win32 command line the runner would build for it (probe p5:
  // buildGitInvocation for win32 with a realistic repo root, each argument quoted as libuv does) — a spawn past
  // 32,767 characters fails with ENAMETOOLONG on Windows only, and every retry folds the same commit.
  const calls: string[][] = [];
  const spy = new Proxy(w.repo, {
    get(target, prop) {
      if (prop === 'run') return async (a: string[], o?: Parameters<GitRepo['run']>[1]) => { calls.push(a); return target.run(a, o); };
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(target) : v;
    },
  });
  const r = await foldR(w, s, draft(w.L1, W(P1, E1, 10 + n), lines), spy);
  assert.equal(rejections(r).length, n);
  assert.ok(rejections(r).every(([, why]) => why === 'base_blob'), JSON.stringify(rejections(r).slice(0, 3)));
  const quote = (a: string): string => (/[ \t"]/.test(a) || a === '' ? `"${a.replace(/"/g, '\\"')}"` : a);
  // Round 2 N-3: the runner also forwards the EPOCH_BASE filter drivers as `-c filter.<d>.required=true`; filters.ts
  // caps them at 8,192 raw bytes, and a name may be all '"' (the re-review's probe c1: 54 names of 126-127 '"' and a
  // letter pass that cap and add ~15,200 quoted characters). With those and a 460-character repository root the
  // paths part must still leave the line under the limit.
  const hostileDrivers = Array.from({ length: 54 }, (_, i) => '"'.repeat(i < 38 ? 127 : 126) + 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ01'[i]);
  for (const [root, drivers] of [['C:/Users/someone/Desktop/work/a-longer-repository-name', [] as string[]], [`C:/${'r'.repeat(457)}`, hostileDrivers]] as const) {
    const longest = Math.max(...calls.map((a) => {
      const inv = buildGitInvocation(a, { class: 'local', cwd: root, gitDir: `${root}/.git`, filterDrivers: [...drivers], attrTree: 'b'.repeat(40), literalPathspecs: true } as never,
        { hooksPath: `${root}/.git/cowork/nohooks`, platform: 'win32', daemonEnv: {}, testBuild: false } as never);
      return ['"C:/Program Files/Git/cmd/git.exe"', ...inv.argv.map(quote)].join(' ').length;
    }));
    assert.ok(longest < 32_767, `root ${root.length}, ${drivers.length} drivers: the longest win32 git command line is ${longest} characters`);
  }
});

test('round 1 C-1: a path with a line feed is read exactly too (no batch line can be split)', T10, async () => {
  const w = W0();
  const s = await team(w);
  const blob = await w.repo.hashBytes(Buffer.from('lf\n'), true);
  const sub = await w.repo.mktree([{ mode: '100644', type: 'blob', oid: blob, name: 'a\nb.ts' }, { mode: '100644', type: 'blob', oid: blob, name: 'c.ts' }]);
  const root = await w.repo.mktree([{ mode: '040000', type: 'tree', oid: sub, name: 'src' }]);
  const live = await w.repo.commitTree({ tree: root, parents: [w.L1], subject: 'lf path', trailers: [] });
  const c = draft(live, W(P1, E1, 12), [
    line(claim(P1, E1, 10, S1, 'llllllllllllllll', { anchor: live, base_blob: blob, ranges: [[1, 1]], path: 'src/a\nb.ts' })),
    line(claim(P1, E1, 11, S1, 'kkkkkkkkkkkkkkkk', { anchor: live, base_blob: blob, ranges: [[1, 1]], path: 'src/a' })),
  ]);
  const r = await foldR(w, s, c);
  assert.deepEqual(rejections(r), [['kkkkkkkkkkkkkkkk', 'base_blob', undefined]], 'src/a is no entry; src/a\nb.ts is');
  assert.equal(r.state.claims['llllllllllllllll']?.state, 'HELD');
});

test('round 1 M-3: a commit anchor\'s ancestry is checked only for commits and once per (anchor, live code) across commits', T10, async () => {
  const w = W0();
  const s = await team(w);
  const runs: string[][] = [];
  const spy = new Proxy(w.repo, {
    get(target, prop) {
      if (prop === 'run') return async (a: string[], o?: Parameters<GitRepo['run']>[1]) => { runs.push(a); return target.run(a, o); };
      if (prop === 'hasObject') return async (o: Oid, t: 'commit' | 'tree' | 'blob') => { runs.push(['hasObject', o]); return target.hasObject(o, t); };
      if (prop === 'isAncestor') return async (a: Oid, b: Oid) => { runs.push(['isAncestor', a]); return target.isAncestor(a, b); };
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(target) : v;
    },
  });
  const randoms = Array.from({ length: 20 }, (_, i) => `${(i + 1).toString(16).padStart(2, '0')}${'e'.repeat(38)}`);
  const tombs = [...randoms.map((a) => ({ anchor: a, ranges: [[1, 1]] })), { anchor: w.L1, ranges: [[2, 2]] }];
  const c = draft(w.L2, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'mmmmmmmmmmmmmmmm', { anchor: w.L2, base_blob: w.by, ranges: [[1, 1]], tombstones: tombs }))]);
  const resolver = claimInputsResolver(spy, w.svc.s);
  const r = foldCommit(s, c, P1, await resolver.resolve(s, c));
  assert.deepEqual(rejections(r), [['mmmmmmmmmmmmmmmm', 'validator', undefined]], 'the random anchors are ABSENT');
  assert.deepEqual(runs.filter((a) => a[0] === 'isAncestor').map((a) => a[1]), [w.L1], 'ancestry only for the commit anchor');
  runs.length = 0;
  await resolver.resolve(s, c);
  assert.deepEqual(runs.filter((a) => a[0] === 'isAncestor'), [], 'the (anchor, live code) answer is kept across commits');
});

test('round 2 N-3: with the largest filter-driver set filters.ts admits and a long repository root, a full path chunk stays under the limit', T10, async () => {
  // The re-review's probe c1: two paths that fill one chunk tightly (4,096 '"' and 3,896 '"' + '/' + '"'), 54 driver
  // names of 126-127 '"' plus a letter (they pass filters.ts' 8,192-byte cap), roots of 440 and 460 characters.
  const w = W0();
  const s = await team(w);
  const calls: string[][] = [];
  const spy = new Proxy(w.repo, {
    get(target, prop) {
      if (prop === 'run') return async (a: string[], o?: Parameters<GitRepo['run']>[1]) => { calls.push(a); return target.run(a, o); };
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(target) : v;
    },
  });
  const paths = ['"'.repeat(4096), `${'"'.repeat(3896)}/"`];
  const lines = paths.map((p, i) => line(claim(P1, E1, 10 + i, S1, `nnnnnnnnnnnnnnn${'ab'[i]!}`, { anchor: w.L1, base_blob: w.bx, ranges: [[1, 1]], path: p, label: { kind: '', qualname: '', simple: '', type: '', disc: '' } })));
  const r = await foldR(w, s, draft(w.L1, W(P1, E1, 12), lines), spy);
  assert.equal(rejections(r).length, 2);
  const quote = (a: string): string => (/[ \t"]/.test(a) || a === '' ? `"${a.replace(/"/g, '\\"')}"` : a);
  const drivers = Array.from({ length: 54 }, (_, i) => '"'.repeat(i < 38 ? 127 : 126) + 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ01'[i]);
  for (const n of [440, 460]) {
    const root = `C:/${'r'.repeat(n - 3)}`;
    const longest = Math.max(...calls.map((a) => {
      const inv = buildGitInvocation(a, { class: 'local', cwd: root, gitDir: `${root}/.git`, filterDrivers: drivers, attrTree: 'b'.repeat(64), literalPathspecs: true } as never,
        { hooksPath: `${root}/.git/cowork/nohooks`, platform: 'win32', daemonEnv: {}, testBuild: false } as never);
      return ['"C:/Program Files/Git/cmd/git.exe"', ...inv.argv.map(quote)].join(' ').length;
    }));
    assert.ok(longest < 32_767, `root ${n}: the longest win32 git command line is ${longest} characters`);
  }
});

// C4-33 / C4-35 (fold ROBUST M-3, round 2 N-6): the anchors' object types are read in one stdin batch per commit
// (`cat-file --batch-check`, no argv bound), never one `cat-file -t` per distinct anchor.
test('C4-33: the tombstone anchors\' types come from one batch-check; GitRepo.objectTypes names each type or missing', T10, async () => {
  const w = W0();
  const s = await team(w);
  const runs: string[][] = [];
  const spy = new Proxy(w.repo, {
    get(target, prop) {
      if (prop === 'hasObject') return async (o: Oid, t: 'commit' | 'tree' | 'blob') => { runs.push(['hasObject', o]); return target.hasObject(o, t); };
      if (prop === 'objectTypes') return async (names: readonly Oid[]) => { runs.push(['objectTypes', String(names.length)]); return target.objectTypes(names); };
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(target) : v;
    },
  });
  const randoms = Array.from({ length: 20 }, (_, i) => `${(i + 1).toString(16).padStart(2, '0')}${'d'.repeat(38)}`);
  const tombs = [...randoms.map((a) => ({ anchor: a, ranges: [[1, 1]] })), { anchor: w.L1, ranges: [[2, 2]] }];
  const c = draft(w.L2, W(P1, E1, 9), [line(claim(P1, E1, 8, S1, 'nnnnnnnnnnnnnnnn', { anchor: w.L2, base_blob: w.by, ranges: [[1, 1]], tombstones: tombs }))]);
  const r = foldCommit(s, c, P1, await claimInputsResolver(spy, w.svc.s).resolve(s, c));
  assert.deepEqual(rejections(r), [['nnnnnnnnnnnnnnnn', 'validator', undefined]], 'the random anchors are ABSENT (same verdict as one probe each)');
  assert.deepEqual(runs.filter((a) => a[0] === 'hasObject'), [], 'no per-anchor cat-file -t');
  assert.deepEqual(runs.filter((a) => a[0] === 'objectTypes'), [['objectTypes', '21']], 'one batch for the 21 distinct anchors');
  const tree = (await w.repo.readCommit(w.L1)).tree;
  const types = await w.repo.objectTypes([w.L1, tree, w.bx, randoms[0]! as Oid]);
  assert.deepEqual([...types], [[w.L1, 'commit'], [tree, 'tree'], [w.bx, 'blob'], [randoms[0], 'missing']]);
});
