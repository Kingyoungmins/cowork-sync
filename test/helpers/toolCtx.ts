// test/helpers/toolCtx.ts — Plan 5 Task 14: a DaemonCtx double for handleTool / outboxCoord / undoView cells. Every engine member an MCP tool
// may reach is a recorded spy (SEC-27 cells read `calls`); the registry, fold, claim view, freeze reasons and publish pause are scripted.
import type { HoldRecord } from '../../src/holds/record.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import type { Seat } from '../../src/claude/daemon/seats.js';
import type { CoordToolsPort, NoteScanPort, PredictResultCopy, RegionsPort, ViewClaimCopy, RevertViewPort } from '../../src/claude/daemon/claudeDaemon.js';
import type { WakeScopePort } from '../../src/claude/daemon/wakeScope.js';
import { plan5Bindings } from '../../src/claude/daemon/claudeDaemon.js';
import { outboxCoord } from '../../src/claude/daemon/mcpTools.js';
import { readUserJson } from '../../src/claude/wire/pluginData.js';
import type { ResolveResult } from '../../src/engine/resolve.js';
import type { FreezeReason } from '../../src/engine/meta.js';
import type { PublishPause } from '../../src/engine/status.js';
import { VirtualClock } from '../sim/vclock.js';

export const PEER = 'a'.repeat(32);
export const SEAT = '1'.repeat(32);
export const OTHER = '2'.repeat(32);

export function record(id: string, o: Partial<HoldRecord> = {}): HoldRecord {
  return {
    id, rev: 1, owner: PEER, kind: 'PATCH', residence: 'OFF_DISK', state: 'PARKED', offer: 'none', declines: 0, displaced_by: null,
    paths: ['src/a.ts'], blobs: { h0: {}, h1: { 'src/a.ts': 'b'.repeat(40) } }, guards: [], origin: SEAT, cs_ids: [], peer_authors: [], local_only: false,
    age_anchor: { since_rev: 1, anchor_wall_ms: 0, mono_accum_ms: 0 }, proto: 1, ...o,
  } as HoldRecord;
}

export function seatOf(id: string = SEAT, origin: 'human' | 'wake' | null = null): Seat {
  return { seatId: id, seatKey: `key-${id}`, claudePid: 1, number: 1, turn: { origin, promptId: null }, ended: false } as unknown as Seat;
}

export function viewClaim(claimId: string, path: string, seat: string, peer: string = PEER): ViewClaimCopy {
  return { claimId, path, holder: { peer, seat, epoch: 'e', agent: '' } } as unknown as ViewClaimCopy;
}

export interface ToolCtxDouble {
  ctx: DaemonCtx;
  calls: Array<{ m: string; a: unknown[] }>;
  drafts: Array<Record<string, unknown>>;
  clock: VirtualClock;
  set: {
    records(r: HoldRecord[]): void; fold(ids: string[]): void; claims(c: ViewClaimCopy[]): void; freeze(f: FreezeReason[]): void; pause(p: PublishPause | null): void;
    restore(r: ResolveResult): void; predict(p: Partial<PredictResultCopy>): void; origin(o: 'prompt' | 'wake'): void; openCs(cs: string | null, paths?: string[]): void;
    awaitCapture(v: true | 'late'): void; notShared(paths: string[]): void; release(r: ReturnType<RegionsPort['releaseClaims']>): void;
    /** The fold's requests (02 §3.3: keyed `<req_id>|…`) and events (keyed by cid). */
    requests(r: Record<string, Record<string, unknown>>): void; events(e: Record<string, Record<string, unknown>>): void;
    /** The clone's files (repo-relative path → bytes) and the bytes the scripted restore writes. */
    disk(files: Record<string, string>): void; restoreWrites(files: Record<string, string>): void;
  };
}

export function toolCtx(o: { noteScan?: NoteScanPort; coordTools?: CoordToolsPort; revertView?: RevertViewPort; wakeScope?: WakeScopePort } = {}): ToolCtxDouble {
  const calls: Array<{ m: string; a: unknown[] }> = [];
  const drafts: Array<Record<string, unknown>> = [];
  const rec = (m: string, ...a: unknown[]): void => { calls.push({ m, a }); };
  const clock = new VirtualClock({ startMono: 1_000_000 });
  let records: HoldRecord[] = [];
  let foldIds: string[] = [];
  let claims: ViewClaimCopy[] = [];
  let freeze: FreezeReason[] = [];
  let pause: PublishPause | null = null;
  let restoreResult: ResolveResult = { kind: 'done', code: 'HOLD_RESTORED', id: '', created: null };
  let predict: PredictResultCopy = { status: 'undecided', diskLines: [], hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false } as unknown as PredictResultCopy;
  let origin: 'prompt' | 'wake' = 'prompt';
  let openCs: string | null = null;
  let csPaths: string[] = [];
  let capture: true | 'late' = true;
  let notShared: string[] = [];
  let releaseOut: ReturnType<RegionsPort['releaseClaims']> = { drafts: [], refused: [] };
  let requests: Record<string, Record<string, unknown>> = {};
  let events: Record<string, Record<string, unknown>> = {};
  const disk = new Map<string, Buffer>();
  let writes: Record<string, string> = {};
  let mtime = 1n;
  const ROOT = '/nonexistent-root';
  const rel = (abs: string): string => abs.slice(ROOT.length + 1).split(/[\\/]/).join('/');
  const fs = {
    lstat: async (abs: string) => {
      const b = disk.get(rel(abs));
      return b === undefined ? null : { size: b.length, mtimeNs: mtime, ino: 1n, dev: 1n, mode: 0o100644, isFile: true, isDirectory: false, isSymbolicLink: false };
    },
    readFile: async (abs: string) => {
      const b = disk.get(rel(abs));
      if (b === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return b;
    },
  };
  const regions: RegionsPort = {
    predict: async (q: unknown) => { rec('regions.predict', q); return predict; },
    seatEffect: async () => { throw new Error('not reached'); },
    claimView: () => (claims.length === 0 ? null : { tip: 'f'.repeat(40), claims }),
    claimViewOf: () => claims,
    mapRanges: async (_f: unknown, _t: unknown, r: unknown) => r,
    verifiedLabel: () => null,
    claimNotes: async () => [],
    releaseClaims: (holder: unknown, reason: unknown, target: unknown) => { rec('regions.releaseClaims', holder, reason, target); return releaseOut; },
  } as unknown as RegionsPort;
  const engine = {
    peer: () => PEER, displayName: () => 'peer', teamLanguage: () => null,
    registry: () => ({
      all: () => records, nonTerminal: () => records.filter((r) => !['SUBSUMED', 'GONE', 'RESOLVED_PUBLISH', 'RESOLVED_DISCARD'].includes(r.state)),
      get: (id: string) => records.find((r) => r.id === id),
    }),
    fold: () => ({ holds: Object.fromEntries(foldIds.map((h) => [h, { owner: 'b'.repeat(32), state: 'PARKED' }])), peers: {}, requests, events }),
    freezeReasons: () => freeze, publishPause: () => pause,
    openCsOf: () => openCs, csPaths: () => csPaths,
    addOps: (d: Array<Record<string, unknown>>) => { rec('engine.addOps', d); drafts.push(...d); },
    restore: async (id: string, actor: unknown) => {
      rec('engine.restore', id, actor);
      for (const [p, t] of Object.entries(writes)) disk.set(p, Buffer.from(t));
      mtime += 1n;
      return restoreResult;
    },
    A: () => new Map(notShared.map((p) => [p, {}])), untracked: async () => [], scopeOf: (p: string) => ({ cls: notShared.includes(p) ? 'UNMANAGED' : 'LIVE', reason: null }),
    tipHeight: () => 1, foldedHeight: () => 1, materializedOid: () => null,
  };
  const ctx = {
    repo: { root: ROOT, gitdir: '', coworkDir: '', dataDir: '', endpointRoot: '' },
    ports: { clock, fs },
    prefs: () => readUserJson(null), osLocale: 'en', engine,
    seats: { seatWiring: () => ({ wiring: 'FULL', flags: [], display: 'FULL' }), byKey: () => seatOf() },
    turns: { originOf: () => origin },
    health: { onMcpToolCall: (s: string) => rec('health.onMcpToolCall', s) },
    meter: { usage: () => ({ injected: 0, reminders: 0, reminderChars: 0, claimAhead: 0, doorbells: 0, slashShown: 0, pullMode: false, windowLeftMs: 0 }) },
    signals: { nextCandSeq: () => 7, send: async (s: unknown) => { rec('signals.send', s); } },
    checkpoints: { awaitCapture: async (cs: string, seq: number, ms: number) => { rec('checkpoints.awaitCapture', cs, seq, ms); return capture; } },
    leases: {
      acquireInflight: (l: Record<string, unknown>) => { rec('leases.acquire', l); return { ...l, kind: 'INFLIGHT', acquiredMono: 0 }; },
      release: (id: string, why: string) => { rec('leases.release', id, why); return null; },
    },
    reads: {
      take: async (path: string, read: { kind: string; bytes?: Buffer }) => {
        if (read.kind !== 'ok' && read.kind !== 'unstable') return { path, oid: 'ABSENT', bytes: null, spill: null, size: 0 };
        const b = read.bytes!;
        return { path, oid: (await import('node:crypto')).createHash('sha1').update(b).digest('hex'), bytes: b, spill: null, size: b.length };
      },
      release: async () => undefined,
    },
  } as unknown as DaemonCtx;
  const base = plan5Bindings({ testBuild: true });
  (ctx as unknown as { bindings: unknown }).bindings = {
    ...base, regions, noteScan: o.noteScan ?? base.noteScan,
    wakeScope: o.wakeScope ?? base.wakeScope,
    revertView: o.revertView ?? { view: async () => ({ kind: 'unknown', summary: {}, paths: [], kept: [] }) },
  };
  (ctx as unknown as { bindings: { coordTools: CoordToolsPort } }).bindings.coordTools = o.coordTools ?? outboxCoord(ctx);
  return {
    ctx, calls, drafts, clock,
    set: {
      records: (r) => { records = r; }, fold: (ids) => { foldIds = ids; }, claims: (c) => { claims = c; }, freeze: (f) => { freeze = f; }, pause: (p) => { pause = p; },
      restore: (r) => { restoreResult = r; }, predict: (p) => { predict = { ...predict, ...p } as PredictResultCopy; }, origin: (x) => { origin = x; },
      openCs: (cs, paths = []) => { openCs = cs; csPaths = paths; }, awaitCapture: (v) => { capture = v; }, notShared: (p) => { notShared = p; },
      release: (r) => { releaseOut = r; },
      requests: (r) => { requests = r; }, events: (e) => { events = e; },
      disk: (f) => { disk.clear(); for (const [p, t] of Object.entries(f)) disk.set(p, Buffer.from(t)); }, restoreWrites: (f) => { writes = f; },
    },
  };
}
