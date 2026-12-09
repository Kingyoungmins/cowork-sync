// test/helpers/postCtx.ts — Plan 5 Task 12: a DaemonCtx double for PostToolUse and the TXN close (handleEditPost,
// handleReadPost, closeTxn, the journal). A real LeaseTable, ViewBlobs, ReadSets, ApplyJournal and TurnItems on a
// VirtualClock; a manual scheduler (tick runs the due timers); a memory Fs whose files the cells script; a DiskSnapshots
// double whose oid is the content (`oid:<bytes>`, ABSENT for a missing file) with counted references; a git double for
// hashRouteBStdin (every call recorded, its oid `h1:<bytes>`); an EngineView double; a registry double whose holdOutcome
// creates PIN records; signal, event, window and regions spies.
import { LeaseTable } from '../../src/claude/daemon/leases.js';
import { ViewBlobs, ReadSets } from '../../src/claude/daemon/post.js';
import { ApplyJournal } from '../../src/claude/daemon/attribJournal.js';
import { TurnItems } from '../../src/claude/daemon/stop.js';
import { noRegions } from '../../src/claude/daemon/regions.js';
import { plan5WakeScope, type WakeScopePort } from '../../src/claude/daemon/wakeScope.js';
import { noCoordHooks, type CoordHooksPort, type RegionsPort, type SeatEffectCopy, type ClaimViewCopy, type ViewClaimCopy } from '../../src/claude/daemon/claudeDaemon.js';
import { ABSENT, type OidOrAbsent } from '../../src/git/oid.js';
import type { DaemonCtx, HookRequest } from '../../src/claude/daemon/ctx.js';
import type { Seat } from '../../src/claude/daemon/seats.js';
import type { DiskSnapshot, DiskSnapshots, HeldRead, ShortRead } from '../../src/claude/daemon/hookRead.js';
import type { EngineView } from '../../src/claude/daemon/engineView.js';
import type { NotSharedReason, ScopeClass } from '../../src/data/scope.js';
import type { FsLstat } from '../../src/ports/fs.js';
import { localOnlyCauses, type HoldRecord } from '../../src/holds/record.js';
import type { NewRecord } from '../../src/holds/registry.js';
import type { CsSignal } from '../../src/holds/signals.js';
import type { HookFrame, ReadInfo } from '../../src/claude/wire/frames.js';
import { VirtualClock } from '../sim/vclock.js';
import { TraceRecorder } from '../sim/traceRecorder.js';

export const PEER = 'a'.repeat(32);
export const PEER_B = 'b'.repeat(32);
export const S = '1'.repeat(32);
export const ROOT = '/repo';

export function postSeat(o: { id?: string; origin?: 'human' | 'wake' | null; promptId?: string | null; flags?: string[] } = {}): Seat {
  return { seatId: o.id ?? S, seatKey: `key-${o.id ?? S}`, claudePid: 1, number: 1, ccVersion: '2.1.300', flags: new Set(o.flags ?? []),
    turn: { origin: o.origin === undefined ? 'human' : o.origin, promptId: o.promptId ?? 'p1' }, ended: false, pluginVersion: '0.6.1', hookProto: 3 } as unknown as Seat;
}

/** A PostToolUse hook request. */
export function postReq(o: { tool?: string; toolUseId?: string; path?: string | null; read?: ReadInfo | null; seat?: Seat; agent?: string | null; event?: 'PostToolUse' | 'PostToolUseFailure' | 'PermissionDenied' }): HookRequest {
  const event = o.event ?? 'PostToolUse';
  const payload = event === 'PostToolUse'
    ? { event, tool_name: o.tool ?? 'Edit', tool_use_id: o.toolUseId ?? 'tu1', path: o.path === undefined ? 'src/f.ts' : o.path, read: o.read ?? null, exit_status: 0, command: null }
    : { event, tool_name: o.tool ?? 'Bash', tool_use_id: o.toolUseId ?? 'tu1', command: null };
  const frame = { t: 'hook', event, h: { seat_key: 'k', claude_pid: 1, session_id: 's1', prompt_id: 'p1', agent_id: o.agent ?? null, agent_type: null }, payload } as unknown as HookFrame;
  return { frame, seat: o.seat ?? postSeat(), startedMono: 0, extend: () => false, turn: null, trigger: null };
}

export const folded = (claimId: string, path: string, holder: { peer: string; seat: string }, o: { simple?: string; spec?: string } = {}): ViewClaimCopy =>
  ({ claimId, path, holder: { ...holder, epoch: 'e', agent: '' }, granularity: 'region', label: { kind: 'function', qualname: o.simple ?? 'foo', simple: o.simple ?? 'foo', type: '', disc: '' },
    regionSpec: o.spec ?? '10-20', csId: `${holder.seat}/1`, source: { kind: 'folded' }, order: { tier: 0, a: 0, b: 0 }, grant: null, reservedForReq: null }) as unknown as ViewClaimCopy;

export const viewOf = (claims: ViewClaimCopy[]): ClaimViewCopy => ({ tip: 'f'.repeat(40) as never, claims });

export interface PostDouble {
  ctx: DaemonCtx; clock: VirtualClock; trace: TraceRecorder; leases: LeaseTable; items: TurnItems; journal: ApplyJournal;
  signals: CsSignal[]; events: Array<{ seat: string; code: string; params: unknown; family: string; mandatory: boolean }>;
  effects: SeatEffectCopy[]; hashes: Array<{ path: string | null; bytes: string; write: boolean }>; windows: Array<{ m: string; a: unknown[] }>;
  records: HoldRecord[]; births: Array<{ id: string; localOnly: boolean }>; writes: string[]; fileReads: string[]; refs: () => number; logs: unknown[][];
  /** Registers a snapshot made outside the double (a lease pre-image) with one reference. */
  adopt(s: DiskSnapshot): DiskSnapshot;
  /** Advances the clock by ms and runs every due timer (awaited, in due order). */
  tick(ms: number): Promise<void>;
  set: {
    file(path: string, bytes: string | null): void; scope(path: string, cls: ScopeClass): void; inA(paths: string[]): void;
    openCs(cs: string | null): void; csPaths(cs: string, paths: string[]): void; regions(r: Partial<RegionsPort>): void; wakeScope(w: WakeScopePort): void;
    coordHooks(c: Partial<CoordHooksPort>): void; heldRanges(path: string, r: ReadonlyArray<readonly [number, number]>): void; materialized(path: string, oid: OidOrAbsent | null): void;
    snapshot(e: Map<string, { oid: OidOrAbsent; stat: FsLstat | null }>): void; untracked(paths: string[]): void; signalDelayMs(ms: number): void;
    seat(s: Seat): void; filterFails(path: string): void;
    /** New-file fix round 1: EngineView.scopeOf(path, size) answers f(size) for this path. */
    scopeFn(path: string, f: (size: number | undefined) => ScopeAnswer): void;
  };
  /** Every EngineView.scopeOf call: the path and the size the caller passed (new-file fix round 1). */
  scopeAsks: Array<{ path: string; size: number | undefined }>;
}

/** An EngineView.scopeOf answer (pending: a new path whose ignore status or attributes are not known yet). */
export interface ScopeAnswer { cls: ScopeClass; reason: NotSharedReason | null; pending?: true }

/** A content oid: the bytes themselves (readable in assertions). */
export const oidOf = (b: string): string => `oid:${b}`;

export function postCtx(): PostDouble {
  const clock = new VirtualClock({ startMono: 1_000_000 });
  const trace = new TraceRecorder();
  const timers: Array<{ at: number; task: () => void | Promise<void> }> = [];
  const scheduler = { schedule: (task: () => void | Promise<void>, at: number) => { timers.push({ at, task }); }, yieldPoint: async () => undefined };
  const files = new Map<string, string>();
  let mtime = 1n;
  const stats = new Map<string, bigint>();
  const writes: string[] = [];
  const fileReads: string[] = [];
  const rel = (abs: string): string => abs.slice(ROOT.length + 1);
  const statOf = (p: string): FsLstat | null => {
    const f = files.get(p);
    if (f === undefined) return null;
    return { size: Buffer.byteLength(f), mtimeNs: stats.get(p) ?? 1n, ino: 1n, dev: 1n, mode: 0o100644, isFile: true, isDirectory: false, isSymbolicLink: false } as FsLstat;
  };
  const fs = {
    lstat: async (abs: string) => statOf(rel(abs)),
    readFile: async (abs: string) => {
      fileReads.push(rel(abs));
      const f = files.get(rel(abs));
      if (f === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return Buffer.from(f, 'utf8');
    },
    writeFile: async (abs: string) => { writes.push(rel(abs)); },
    rename: async (_a: string, b: string) => { writes.push(rel(b)); },
    unlink: async (abs: string) => { writes.push(rel(abs)); },
  };
  // DiskSnapshots double: oid = content; references counted per snapshot object.
  const live = new Map<DiskSnapshot, number>();
  const mk = (path: string, bytes: Buffer | null): DiskSnapshot => {
    const s: DiskSnapshot = { path, oid: (bytes === null ? ABSENT : oidOf(bytes.toString('utf8'))) as OidOrAbsent, bytes, spill: null, size: bytes?.length ?? 0 };
    live.set(s, 1);
    return s;
  };
  const reads = {
    hold: (path: string, r: Extract<ShortRead, { kind: 'ok' | 'unstable' }>): HeldRead => ({ path, bytes: r.bytes, stat: r.stat, unstable: r.kind === 'unstable', size: r.bytes.length }),
    unhold: () => undefined,
    settle: async (h: HeldRead) => mk(h.path, h.bytes),
    take: async (path: string, r: ShortRead) => {
      if (r.kind === 'unreadable') throw new Error('unreadable');
      return mk(path, r.kind === 'missing' ? null : r.bytes);
    },
    retain: (s: DiskSnapshot) => {
      if (!live.has(s)) throw new Error(`hookRead: cannot retain a released snapshot of ${JSON.stringify(s.path)}`);   // as DiskSnapshots.retain
      live.set(s, live.get(s)! + 1);
      return s;
    },
    release: async (s: DiskSnapshot) => { const n = (live.get(s) ?? 0) - 1; if (n <= 0) live.delete(s); else live.set(s, n); },
    bytesOf: async (s: DiskSnapshot) => s.bytes ?? Buffer.alloc(0),
    get: () => null,
  } as unknown as DiskSnapshots;
  const leases = new LeaseTable(clock, trace, reads);
  const items = new TurnItems();
  const journal = new ApplyJournal(() => clock.monoMs());
  const signals: CsSignal[] = [];
  let signalDelay = 0;
  const signalPump = {
    send: async (s: CsSignal) => { signals.push(s); },
    sendSettled: (s: CsSignal) => {
      signals.push(s);
      if (signalDelay === 0) return Promise.resolve();
      return new Promise<void>((res) => { timers.push({ at: clock.monoMs() + signalDelay, task: () => { res(); } }); });
    },
  };
  const events: PostDouble['events'] = [];
  const onceKeys = new Set<string>();
  const eventStore = {
    add: (seat: string, e: { code: string; params: unknown; family: string; mandatory: boolean }) => { events.push({ seat, ...e }); return [`ev${events.length}`]; },
    addFirst: (e: { code: string; params: unknown; family: string; mandatory: boolean }) => { events.push({ seat: '*first*', ...e }); return `ev${events.length}`; },
    markOnce: (kind: string, key: string) => { const k = `${kind}:${key}`; if (onceKeys.has(k)) return false; onceKeys.add(k); return true; },
  };
  const windows: Array<{ m: string; a: unknown[] }> = [];
  const windowsSpy = {
    onEditPost: (...a: unknown[]) => { windows.push({ m: 'onEditPost', a }); },
    attributeClosed: (...a: unknown[]) => { windows.push({ m: 'attributeClosed', a }); },
  };
  const effects: SeatEffectCopy[] = [];
  let regions: RegionsPort = { ...noRegions };
  const regionsSpy: RegionsPort = {
    ...noRegions,
    seatEffect: (e) => { effects.push(e); return regions.seatEffect(e); },
    claimView: () => regions.claimView(),
    claimViewOf: (k) => regions.claimViewOf(k),
    mapRanges: (a, b, r, m) => regions.mapRanges(a, b, r, m),
  };
  let wakeScope: WakeScopePort = plan5WakeScope;
  let coordHooks: CoordHooksPort = noCoordHooks;
  const hashes: PostDouble['hashes'] = [];
  const filterFails = new Set<string>();
  const git = {
    run: async (args: string[], o: { stdin?: Buffer }) => {
      const pathArg = args.find((a) => a.startsWith('--path='));
      const path = pathArg === undefined ? null : pathArg.slice('--path='.length);
      const bytes = (o.stdin ?? Buffer.alloc(0)).toString('utf8');
      hashes.push({ path, bytes, write: args.includes('-w') });
      if (path !== null && filterFails.has(path)) return { code: 128, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) };
      const hex = Buffer.from(`h1:${bytes}`).toString('hex').padEnd(40, '0').slice(0, 40);
      return { code: 0, stdout: Buffer.from(`${hex}\n`), stderr: Buffer.alloc(0) };
    },
    readBlob: async () => Buffer.alloc(0),
  };
  // The registry double.
  const records: HoldRecord[] = [];
  const births: Array<{ id: string; localOnly: boolean }> = [];
  const scopeOf = (p: string): ScopeClass => scopes.get(p) ?? 'LIVE';
  let seq = 0;
  const registry = {
    nonTerminal: () => records.filter((r) => !['SUBSUMED', 'GONE', 'RESOLVED_PUBLISH', 'RESOLVED_DISCARD'].includes(r.state)),
    get: (id: string) => records.find((r) => r.id === id),
    byPath: (p: string) => records.filter((r) => r.paths.includes(p)),
    holdOutcome: async (n: NewRecord) => {
      seq += 1;
      const id = `H${seq}`;
      const guards = n.guard === null ? [] : [{ name: n.guard, class: 'DECISION' as const, owner: 'x' }];
      const h1 = (n.blobs as { h1?: Record<string, unknown> }).h1;
      if (h1 !== undefined && !guards.some((g) => g.name === 'filter-failure') && n.paths.some((p) => !Object.hasOwn(h1, p))) throw new TypeError('blobs.h1 does not name every path of the record');
      const localOnly = localOnlyCauses({ paths: n.paths, guards }, scopeOf, false, () => false).length > 0;   // recomputed, as the registry does
      births.push({ id, localOnly });
      records.push({ id, rev: 1, owner: PEER, kind: n.kind, residence: n.residence, state: n.state, offer: n.offer ?? 'none', declines: 0, displaced_by: null, paths: n.paths,
        blobs: n.blobs, guards, origin: n.origin, cs_ids: n.cs_ids, peer_authors: [], local_only: localOnly,
        age_anchor: { since_rev: 1, anchor_wall_ms: 0, mono_accum_ms: 0 }, proto: 1 } as unknown as HoldRecord);
      return { id, created: true, attachedGuard: null, conflictedExisting: false };
    },
    addGuard: async (id: string, full: string) => {
      const r = records.find((x) => x.id === id)!;
      r.guards.push({ name: full, class: 'DECISION', owner: 'x' });
      r.local_only = localOnlyCauses(r, scopeOf, false, () => false).length > 0;
      return r;
    },
  };
  const scopes = new Map<string, ScopeClass>();
  // New-file fix round 1: a scripted EngineView.scopeOf answer per path (from the size the caller passed), and every call's arguments.
  const scopeFns = new Map<string, (size: number | undefined) => ScopeAnswer>();
  const scopeAsks: Array<{ path: string; size: number | undefined }> = [];
  let inA =new Set<string>(['src/f.ts', 'src/a.ts', 'src/t.ts']);
  let openCs: string | null = `${S}/1`;
  const csPathMap = new Map<string, string[]>();
  const held = new Map<string, ReadonlyArray<readonly [number, number]>>();
  const materialized = new Map<string, OidOrAbsent | null>();
  let snapshot = new Map<string, { oid: OidOrAbsent; stat: FsLstat | null }>();
  let untracked: string[] = [];
  const engine = {
    peer: () => PEER,
    displayName: (p: string) => (p === PEER_B ? 'Minji' : 'me'),
    A: () => new Map([...inA].map((p) => [p, { mode: '100644', oid: 'b'.repeat(40) }])),
    foldedHeight: () => 12,
    scopeOf: (p: string, size?: number) => {
      scopeAsks.push({ path: p, size });
      return scopeFns.get(p)?.(size) ?? { cls: scopes.get(p) ?? 'LIVE', reason: null };
    },
    openCsOf: () => openCs,
    csPaths: (cs: string) => csPathMap.get(cs) ?? [],
    registry: () => registry,
    heldRanges: (p: string) => held.get(p) ?? [],
    materializedOid: (p: string) => (materialized.has(p) ? materialized.get(p)! : null),
    snapshotEntries: () => snapshot,
    untracked: async () => untracked,
    loopPeriodMs: () => 2_500,
  } as unknown as EngineView;
  let seat: Seat = postSeat();
  const logs: unknown[][] = [];
  const ctx = {
    repo: { root: ROOT, gitdir: `${ROOT}/.git`, coworkDir: `${ROOT}/.git/cowork`, dataDir: '/data', endpointRoot: '/data' },
    ports: { clock, fs, scheduler, git, random: { bytes: (n: number) => Buffer.alloc(n, 1) } },
    log: { write: (...a: unknown[]) => { logs.push(a); } },
    trace, engine, leases, reads, views: new ViewBlobs((s) => reads.release(s)), readSets: new ReadSets(() => clock.monoMs()), journal, items,
    signals: signalPump, events: eventStore, windows: windowsSpy,
    turns: { originOf: (id: string) => (seat.seatId === id && seat.turn.origin === 'wake' ? 'wake' : 'prompt') },
    seats: { peerId: () => PEER, bySeatId: (id: string) => (seat.seatId === id ? seat : null), seats: () => [{ seat_id: seat.seatId, number: 1, activity: 'MID_TURN', wiring: 'FULL', flags: [], lastHookMono: 0 }] },
    get bindings() { return { regions: regionsSpy, wakeScope, coordHooks, slotExtra: null }; },
    prefs: () => ({}),
  } as unknown as DaemonCtx;
  return {
    ctx, clock, trace, leases, items, journal, signals, events, effects, hashes, windows, records, births, writes, fileReads, logs, scopeAsks,
    adopt: (s) => { live.set(s, 1); return s; },
    refs: () => [...live.values()].reduce((a, b) => a + b, 0),
    async tick(ms: number) {
      const flush = (): Promise<void> => new Promise((r) => { setImmediate(r); });
      await flush();
      const until = clock.monoMs() + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (next === undefined || next.at > until) break;
        timers.shift();
        if (next.at > clock.monoMs()) clock.advance(next.at - clock.monoMs());
        await next.task();
        await flush();
      }
      if (until > clock.monoMs()) clock.advance(until - clock.monoMs());
    },
    set: {
      file: (p, b) => { if (b === null) files.delete(p); else files.set(p, b); mtime += 1n; stats.set(p, mtime); },
      scope: (p, cls) => { scopes.set(p, cls); },
      scopeFn: (p, f) => { scopeFns.set(p, f); },
      inA: (paths) => { inA = new Set(paths); },
      openCs: (cs) => { openCs = cs; },
      csPaths: (cs, paths) => { csPathMap.set(cs, paths); },
      regions: (r) => { regions = { ...noRegions, ...r }; },
      wakeScope: (w) => { wakeScope = w; },
      coordHooks: (c) => { coordHooks = { ...noCoordHooks, ...c }; },
      heldRanges: (p, r) => { held.set(p, r); },
      materialized: (p, o) => { materialized.set(p, o); },
      snapshot: (e) => { snapshot = e; },
      untracked: (paths) => { untracked = paths; },
      signalDelayMs: (ms) => { signalDelay = ms; },
      seat: (s) => { seat = s; },
      filterFails: (p) => { filterFails.add(p); },
    },
  };
}

/** An INFLIGHT lease for an edit of `path` with a settled pre-image of `pre` (null = no pre-image: a new file). */
export function editLease(d: PostDouble, path: string, pre: string | null, o: { toolUseId?: string; view?: ClaimViewCopy | null; seatId?: string } = {}): void {
  const snap: DiskSnapshot | null = pre === null ? null : { path, oid: oidOf(pre) as OidOrAbsent, bytes: Buffer.from(pre, 'utf8'), spill: null, size: Buffer.byteLength(pre) };
  if (snap !== null) d.adopt(snap);
  d.leases.acquireInflight({ toolUseId: o.toolUseId ?? 'tu1', seatId: o.seatId ?? S, agentId: null, sessionId: 's1', path, foldHeight: 12, pre: snap, approximate: false,
    synthetic: false, preHeld: null, view: o.view ?? null, tentative: null });
}
