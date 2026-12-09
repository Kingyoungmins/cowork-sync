// test/helpers/gateCtx.ts — Plan 5 Task 10: a DaemonCtx double for the edit gate and the shell gate (evaluateEdit, evaluateShell, the
// gate.edit / gate.shell steps). A real LeaseTable on a VirtualClock; an EngineView double whose rows are scripted; a RegionsPort spy over
// noRegions; a DiskSnapshots double whose hold/unhold/settle are recorded; a memory Fs whose files the cells script (short reads).
import { LeaseTable } from '../../src/claude/daemon/leases.js';
import { VersionPolicy } from '../../src/claude/daemon/versions.js';
import { ViewBlobs } from '../../src/claude/daemon/post.js';
import { noRegions } from '../../src/claude/daemon/regions.js';
import { plan5WakeScope, type WakeScopePort } from '../../src/claude/daemon/wakeScope.js';
import { readUserJson } from '../../src/claude/wire/pluginData.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import type { Seat } from '../../src/claude/daemon/seats.js';
import type { HeldRead, DiskSnapshot, DiskSnapshots, ShortRead } from '../../src/claude/daemon/hookRead.js';
import type { PredictQueryCopy, PredictResultCopy, RegionsPort } from '../../src/claude/daemon/claudeDaemon.js';
import type { EngineView } from '../../src/claude/daemon/engineView.js';
import type { ScopeClass, NotSharedReason } from '../../src/data/scope.js';
import type { PublishPause } from '../../src/engine/status.js';
import type { FreezeReason } from '../../src/engine/meta.js';
import type { FsLstat } from '../../src/ports/fs.js';
import type { OidOrAbsent } from '../../src/git/oid.js';
import type { EditGateRequest } from '../../src/claude/daemon/gate.js';
import { VirtualClock } from '../sim/vclock.js';
import { TraceRecorder } from '../sim/traceRecorder.js';
// Task 11: the region rows' inputs — the deny pre-records (a real ShadowRecorder over the memory Fs's tmp files), TurnItems, the
// coordHooks spy, the held ranges and their records, the own fetch/push anchors and freshFetch.
import { ShadowRecorder } from '../../src/claude/daemon/shadow.js';
import { TurnItems } from '../../src/claude/daemon/stop.js';
import { noCoordHooks, type CoordHooksPort } from '../../src/claude/daemon/claudeDaemon.js';
import type { HoldRecord } from '../../src/holds/record.js';
import type { Anchor } from '../../src/ports/clock.js';

export const PEER = 'a'.repeat(32);
export const SEAT = '1'.repeat(32);
export const ROOT = '/repo';
export const GITDIR = '/repo/.git';

export function gateSeat(o: { id?: string; origin?: 'human' | 'wake' | null; ccVersion?: string | null } = {}): Seat {
  return { seatId: o.id ?? SEAT, seatKey: `key-${o.id ?? SEAT}`, claudePid: 1, number: 1, ccVersion: o.ccVersion === undefined ? '2.1.300' : o.ccVersion,
    turn: { origin: o.origin === undefined ? 'human' : o.origin, promptId: null }, ended: false, pluginVersion: '0.6.1', hookProto: 3 } as unknown as Seat;
}

export function editReq(path: string, o: Partial<EditGateRequest> = {}): EditGateRequest {
  return { seat: gateSeat(), agentId: null, sessionId: 's1', toolName: 'Edit', toolUseId: `tu-${path}`, path, input: { old_string: 'a', new_string: 'b' },
    hookProto: 3, pluginVersion: '0.6.1', ...o };
}

export interface GateDouble {
  ctx: DaemonCtx;
  clock: VirtualClock;
  trace: TraceRecorder;
  leases: LeaseTable;
  calls: Array<{ m: string; a: unknown[] }>;
  predicts: PredictQueryCopy[];
  set: {
    scope(path: string, cls: ScopeClass, reason?: NotSharedReason | null): void; inA(paths: string[]): void; mode(path: string, m: string): void;
    symlinks(on: boolean): void; link(path: string): void; pathState(s: 'idle' | 'applying' | 'pending' | 'busy'): void; portability(path: string, reason: string, suggestion: string): void;
    pause(p: PublishPause | null): void; freeze(f: FreezeReason[]): void; predict(p: Partial<PredictResultCopy> | ((q: PredictQueryCopy) => Partial<PredictResultCopy>)): void;
    file(path: string, bytes: string | string[]): void; regions(r: Partial<RegionsPort>): void; wakeScope(w: WakeScopePort): void; turnEdits(m: 'allow' | 'deny'): void;
    versions(v: VersionPolicy): void; snapshot(entries: Map<string, { oid: OidOrAbsent; stat: FsLstat | null }>): void;
    /** Task 11: EngineView.heldRanges(path), the registry's records, the coordHooks port, the own anchors (default: a fetch 1 s old). */
    held(path: string, ranges: Array<readonly [number, number]>): void; records(r: HoldRecord[]): void; coordHooks(h: Partial<CoordHooksPort>): void;
    anchors(a: { lastFetch: Anchor | null; lastPush: Anchor | null; suspendGapMs: number }): void;
  };
  /** Task 11: the memory Fs's written files (the deny tmp records), keyed by the absolute path. */
  written: Map<string, { bytes: Buffer; mode: number | undefined; mtimeNs?: bigint }>;
}

const UNDECIDED: PredictResultCopy = { status: 'undecided', diskLines: [], hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false };

export function gateCtx(): GateDouble {
  const calls: Array<{ m: string; a: unknown[] }> = [];
  const rec = (m: string, ...a: unknown[]): void => { calls.push({ m, a }); };
  const predicts: PredictQueryCopy[] = [];
  const clock = new VirtualClock({ startMono: 1_000_000 });
  const trace = new TraceRecorder();
  const scopes = new Map<string, { cls: ScopeClass; reason: NotSharedReason | null }>();
  let inA = new Set<string>(['src/a.ts', 'src/f.ts', 'link']);
  const modes = new Map<string, string>();
  let symlinks = true;
  let pathState: 'idle' | 'applying' | 'pending' | 'busy' = 'idle';
  const port = new Map<string, { reason: string; suggestion: string }>();
  let pause: PublishPause | null = null;
  let freeze: FreezeReason[] = [];
  let predictOut: (q: PredictQueryCopy) => Partial<PredictResultCopy> = () => UNDECIDED;
  let snapshot = new Map<string, { oid: OidOrAbsent; stat: FsLstat | null }>();
  // The memory Fs: each file is a list of read results (a list longer than one changes the stat between reads: an unstable short read).
  const files = new Map<string, string[]>();
  const reads = new Map<string, number>();
  const stats = new Map<string, number>();
  const links = new Set<string>();   // set.link: a real symlink on disk (lstat: no regular file)
  const rel = (abs: string): string => abs.slice(ROOT.length + 1).split(/[\\/]/).join('/');
  const written = new Map<string, { bytes: Buffer; mode: number | undefined; mtimeNs?: bigint }>();
  const norm = (p: string): string => p.split(/[\\/]/).join('/');
  const fs = {
    mkdirp: async (abs: string): Promise<void> => { rec('fs.mkdirp', norm(abs)); },
    writeFileExclusive: async (abs: string, data: Buffer, mode?: number): Promise<void> => {
      const p = norm(abs);
      rec('fs.writeFileExclusive', p);
      if (written.has(p)) throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
      written.set(p, { bytes: Buffer.from(data), mode, mtimeNs: BigInt(clock.wallMs()) * 1_000_000n });
    },
    readdir: async (abs: string): Promise<string[]> => {
      const dir = `${norm(abs)}/`;
      return [...written.keys()].filter((k) => k.startsWith(dir) && !k.slice(dir.length).includes('/')).map((k) => k.slice(dir.length)).sort();
    },
    unlink: async (abs: string): Promise<void> => { written.delete(norm(abs)); },
    rename: async (from: string, to: string): Promise<void> => {
      const w = written.get(norm(from));
      if (w === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      written.delete(norm(from));
      written.set(norm(to), w);
    },
    fsyncDir: async (abs: string): Promise<void> => { rec('fs.fsyncDir', norm(abs)); },
    lstat: async (abs: string): Promise<FsLstat | null> => {
      // Fix round 2: a written file (a deny tmp record) answers its size and write time (none set: written long ago).
      const w = written.get(norm(abs));
      if (w !== undefined) return { size: w.bytes.length, mtimeNs: w.mtimeNs ?? 0n, ino: 3n, dev: 1n, mode: 0o100600, isFile: true, isDirectory: false, isSymbolicLink: false } as FsLstat;
      const p = rel(abs);
      rec('fs.lstat', p);
      if (links.has(p)) return { size: 11, mtimeNs: 1n, ino: 2n, dev: 1n, mode: 0o120777, isFile: false, isDirectory: false, isSymbolicLink: true } as FsLstat;
      const f = files.get(p);
      if (f === undefined) return null;
      const n = (stats.get(p) ?? 0) + 1;
      stats.set(p, n);
      const k = Math.min(reads.get(p) ?? 0, f.length - 1);
      const changing = f.length > 1;
      return { size: Buffer.byteLength(f[Math.max(0, k - 1)] ?? f[0]!), mtimeNs: changing ? BigInt(n) : 1n, ino: 1n, dev: 1n, mode: 0o100644, isFile: true, isDirectory: false, isSymbolicLink: false } as FsLstat;
    },
    readFile: async (abs: string): Promise<Buffer> => {
      const w = written.get(norm(abs));
      if (w !== undefined) return Buffer.from(w.bytes);
      const p = rel(abs);
      rec('fs.readFile', p);
      const f = files.get(p);
      if (f === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      const k = reads.get(p) ?? 0;
      reads.set(p, k + 1);
      return Buffer.from(f[Math.min(k, f.length - 1)]!, 'utf8');
    },
  };
  const diskSnapshots = {
    hold: (path: string, r: Extract<ShortRead, { kind: 'ok' | 'unstable' }>): HeldRead => {
      rec('reads.hold', path, r.bytes.toString('utf8'));
      return { path, bytes: r.bytes, stat: r.stat, unstable: r.kind === 'unstable', size: r.bytes.length };
    },
    unhold: (h: HeldRead): void => { rec('reads.unhold', h.path); },
    settle: async (h: HeldRead): Promise<DiskSnapshot> => {
      rec('reads.settle', h.path, h.bytes.toString('utf8'));
      return { path: h.path, oid: 'c'.repeat(40) as OidOrAbsent, bytes: h.bytes, spill: null, size: h.size };
    },
    release: async (s: DiskSnapshot): Promise<void> => { rec('reads.release', s.path); },
  } as unknown as DiskSnapshots;
  const leases = new LeaseTable(clock, trace, diskSnapshots);
  let regions: RegionsPort = { ...noRegions };
  const regionsSpy: RegionsPort = {
    predict: async (q) => { rec('regions.predict', q.path); predicts.push(q); return { ...UNDECIDED, ...predictOut(q) }; },
    seatEffect: (e) => regions.seatEffect(e),
    claimView: () => { rec('regions.claimView'); return regions.claimView(); },
    claimViewOf: (k) => { rec('regions.claimViewOf', k); return regions.claimViewOf(k); },
    mapRanges: (a, b, r, m) => regions.mapRanges(a, b, r, m),
    verifiedLabel: (c, a) => regions.verifiedLabel(c, a),
    claimNotes: (c, a) => regions.claimNotes(c, a),
    releaseClaims: (h, r, t) => regions.releaseClaims(h, r, t),
  };
  const engine = {
    peer: () => PEER,
    A: () => new Map([...inA].map((p) => [p, { mode: modes.get(p) ?? '100644', oid: 'b'.repeat(40) }])),
    foldedHeight: () => 7,
    scopeOf: (p: string) => { rec('engine.scopeOf', p); return scopes.get(p) ?? { cls: 'LIVE' as ScopeClass, reason: null }; },
    portability: (p: string) => { rec('engine.portability', p); const r = port.get(p); return r === undefined ? { ok: true as const } : { ok: false as const, ...r }; },
    modeOf: (p: string) => (inA.has(p) ? modes.get(p) ?? '100644' : null),
    symlinksEnabled: () => symlinks,
    pathState: async (p: string) => { rec('engine.pathState', p); return pathState; },
    pendingReason: (p: string) => { rec('engine.pendingReason', p); return null; },
    offline: () => ({ offline: pause === 'OFFLINE', offlineForMs: 0 }),
    publishPause: () => pause,
    freezeReasons: () => freeze,
    snapshotEntries: () => snapshot,
    openCsOf: () => null,
    heldRanges: (p: string) => { rec('engine.heldRanges', p); return held.get(p) ?? []; },
    registry: () => ({ byPath: (p: string) => records.filter((r) => r.paths.includes(p)), get: (id: string) => records.find((r) => r.id === id), nonTerminal: () => records, all: () => records }),
    displayName: (peer: string) => `name-${peer.slice(0, 4)}`,
    ownAnchors: () => anchors ?? { lastFetch: { mono: clock.monoMs() - 1_000, wall: clock.wallMs() - 1_000 }, lastPush: null, suspendGapMs: 0 },
    freshFetch: async () => { rec('engine.freshFetch'); },
  } as unknown as EngineView;
  const held = new Map<string, Array<readonly [number, number]>>();
  let records: HoldRecord[] = [];
  let anchors: { lastFetch: Anchor | null; lastPush: Anchor | null; suspendGapMs: number } | null = null;
  let coordHooks: CoordHooksPort = noCoordHooks;
  const coordSpy: CoordHooksPort = {
    onK1Deny: (i) => { rec('coordHooks.onK1Deny', i); return coordHooks.onK1Deny(i); },
    onK2: (i) => coordHooks.onK2(i),
    onUserPromptSubmit: (s, p) => coordHooks.onUserPromptSubmit(s, p),
    onLeaseLost: (s) => coordHooks.onLeaseLost(s),
    onRead: (i) => coordHooks.onRead(i),
    grantPaused: (s, c) => { rec('coordHooks.grantPaused', s, c); return coordHooks.grantPaused(s, c); },
  };
  let wakeScope: WakeScopePort = plan5WakeScope;
  let prefs = readUserJson(null);
  let versions = new VersionPolicy({ pluginVersion: '0.6.1', hookProto: 3 });
  const ctx = {
    repo: { root: ROOT, gitdir: GITDIR, coworkDir: `${GITDIR}/cowork`, dataDir: '/data', endpointRoot: '/data' },
    ports: { clock, fs, random: { bytes: (n: number) => Buffer.alloc(n, 1) } },
    log: { write: (...a: unknown[]) => { rec('log.write', ...a); } },
    trace, engine, leases, reads: diskSnapshots, views: new ViewBlobs(),
    get versions() { return versions; },
    get bindings() { return { regions: regionsSpy, wakeScope, coordHooks: coordSpy }; },
    prefs: () => prefs,
    seats: { peerId: () => PEER },
    items: new TurnItems(),
  } as unknown as DaemonCtx;
  const shadows = new ShadowRecorder(ctx);
  const shadowSpy = Object.assign(Object.create(shadows) as ShadowRecorder, {
    prerecord: (...a: Parameters<ShadowRecorder['prerecord']>) => { rec('shadows.prerecord', a[2], a[3], a[4]); return shadows.prerecord(...a); },
    convert: async (id: string) => { rec('shadows.convert', id); return 'converted' as const; },
  });
  (ctx as unknown as { shadows: ShadowRecorder }).shadows = shadowSpy;
  return {
    ctx, clock, trace, leases, calls, predicts, written,
    set: {
      scope: (p, cls, reason = null) => { scopes.set(p, { cls, reason }); },
      inA: (paths) => { inA = new Set(paths); },
      mode: (p, m) => { modes.set(p, m); },
      symlinks: (on) => { symlinks = on; },
      link: (p) => { links.add(p); },
      pathState: (s) => { pathState = s; },
      portability: (p, reason, suggestion) => { port.set(p, { reason, suggestion }); },
      pause: (p) => { pause = p; },
      freeze: (f) => { freeze = f; },
      predict: (p) => { predictOut = typeof p === 'function' ? p : () => p; },
      file: (p, bytes) => { files.set(p, Array.isArray(bytes) ? bytes : [bytes]); reads.delete(p); stats.delete(p); },
      regions: (r) => { regions = { ...noRegions, ...r }; },
      wakeScope: (w) => { wakeScope = w; },
      turnEdits: (m) => { prefs = { ...prefs, wakeTurnEdits: m }; },
      versions: (v) => { versions = v; },
      snapshot: (e) => { snapshot = e; },
      held: (p, r) => { held.set(p, r); },
      records: (r) => { records = r; },
      coordHooks: (h) => { coordHooks = { ...noCoordHooks, ...h }; },
      anchors: (a) => { anchors = a; },
    },
  };
}
