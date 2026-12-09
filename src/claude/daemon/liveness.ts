// src/claude/daemon/liveness.ts — daemon liveness and removal (CCI-50…CCI-53, SEC-23, LIF-36, R5-18, R5-51; 06 §3.17.2,
// §3.17.4). Task 9: Liveness (the 30 s plugin / ipc.key / runtime check), pluginEnabledFromSettings (A9-1), keyHashOf,
// MarkerBackstop (the `live` marker this daemon owns is re-created when something else removes it; CCI-53), the LIF-36
// removal stopgap (A9-3, X-69: Plan 7 replaces its body) and diedWithHost (CCI-51) with its log reader.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Fs } from '../../ports/fs.js';
import type { StatusJson } from '../../engine/status.js';
import type { Engine } from '../../engine/loop.js';
import type { OpDraft } from '../../board/ops.js';
import type { DaemonCtx } from './ctx.js';
import type { SeatLeasePort } from './seatLease.js';
import { C } from '../wire/constants.js';
import { pluginKeyOf } from '../../data/pluginDataDir.js';

/** The `live` marker of a repo's cowork directory (glossary §6). */
export const liveMarkerPath = (coworkDir: string): string => join(coworkDir, 'live');
/** Its content: the main-worktree root in canonical form and a newline (R5-17, R5-18). */
export const liveMarkerContent = (root: string): Buffer => Buffer.from(`${root}\n`, 'utf8');
/** How long removalShutdown keeps trying for its one drain push (the "within 30 s" of 09 test 23). */
export const REMOVAL_PUSH_BUDGET_MS = 30_000;
const realWait = (ms: number): Promise<void> => new Promise<void>((r) => { setTimeout(r, ms).unref(); });
const errName = (e: unknown): string => {
  if (!(e instanceof Error)) return 'unknown';
  const code: unknown = (e as Error & { code?: unknown }).code;
  return typeof code === 'string' ? code : e.name;
};
/** One DAEMON_INTERNAL_ERROR line (the error's code or name only, never its message: it may carry a path). */
function internalError(ctx: DaemonCtx, where: string, e: unknown): void {
  try { ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where, error: errName(e) }); } catch { /* the log itself failed: nothing left to tell */ }
}

export class Liveness {
  private readonly d: { pluginEnabled: () => Promise<boolean>; keyHash: () => Promise<string | null>; runtimeExists: () => Promise<boolean>; shutdown: () => Promise<void> };
  /** The ipc.key hash of the first check (the daemon's start); undefined until then. */
  private startHash: string | null | undefined = undefined;
  private down = false;

  /** Every 30 s: commonhold enabled in enabledPlugins across the settings layers, ipc.key present with the start-time
   *  hash, the runtime copy present; any failure → shutdown (LIF-36). It reads nothing else (SEC-23): no token, no key
   *  bytes beyond their hash, no environment value. */
  private readonly ctx: DaemonCtx;

  constructor(ctx: DaemonCtx, d: { pluginEnabled: () => Promise<boolean>; keyHash: () => Promise<string | null>; runtimeExists: () => Promise<boolean>; shutdown: () => Promise<void> }) {
    this.ctx = ctx;
    this.d = d;
  }

  /** 'shutdown' once any check failed (the shutdown runs once; every later check answers 'shutdown'). Never rejects
   *  (review fix 2: the 30 s timer has nothing to catch with): a provider that throws (EPERM, EBUSY) decides nothing
   *  this round and is logged; a throwing shutdown is logged and the answer stays 'shutdown'. */
  async check(): Promise<'ok' | 'shutdown'> {
    if (this.down) return 'shutdown';
    let enabled: boolean; let hash: string | null; let runtime: boolean;
    try {
      enabled = await this.d.pluginEnabled();
      hash = await this.d.keyHash();
      if (this.startHash === undefined && hash !== null) this.startHash = hash;
      runtime = await this.d.runtimeExists();
    } catch (e) {
      internalError(this.ctx, 'liveness.check', e);
      return this.down ? 'shutdown' : 'ok';
    }
    if (this.down) return 'shutdown';
    if (enabled && hash !== null && hash === this.startHash && runtime) return 'ok';
    this.down = true;
    try {
      await this.d.shutdown();
    } catch (e) {
      internalError(this.ctx, 'liveness.shutdown', e);
    }
    return 'shutdown';
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The plugin's name (its manifest's, and the settings key's part before `@`). */
export const PLUGIN_NAME = 'commonhold';

/** The plugin id the production pluginEnabled binding passes: the settings key of the installed plugin root (pluginKeyOf), else the bare plugin
 *  name (any marketplace) when the daemon has no plugin root of the cache shape. */
export function livenessPluginId(pluginRoot: string | null): string {
  return (pluginRoot !== null ? pluginKeyOf(pluginRoot) : null) ?? PLUGIN_NAME;
}

/** A9-1, the production pluginEnabled binding: the highest-precedence of managed, local, project and user settings that
 *  names pluginId in enabledPlugins decides (`files` in that order, highest first); unnamed → enabled; reads only the
 *  enabledPlugins key of those files (SEC-23 capability limits). A bare plugin name (no `@`) names it in any marketplace;
 *  a missing, unreadable or non-JSON file is no answer. */
export async function pluginEnabledFromSettings(fs: Fs, files: readonly string[], pluginId: string): Promise<boolean> {
  const names = (id: string): boolean => id === pluginId || (!pluginId.includes('@') && id.startsWith(`${pluginId}@`));
  for (const f of files) {
    let ep: unknown;
    try {
      const o: unknown = JSON.parse((await fs.readFile(f)).toString('utf8').replace(/^\u{FEFF}/u, ''));
      ep = isRecord(o) ? o['enabledPlugins'] : undefined;
    } catch {
      continue;
    }
    if (!isRecord(ep)) continue;
    const vals = Object.entries(ep).filter(([id, v]) => names(id) && typeof v === 'boolean').map(([, v]) => v as boolean);
    if (vals.length > 0) return vals.every((v) => v);
  }
  return true;
}

/** The production keyHash binding: the SHA-256 hex of the key file's bytes, or null when it cannot be read. Nothing but
 *  the hash leaves this function (SEC-23). */
export async function keyHashOf(fs: Fs, file: string): Promise<string | null> {
  try {
    return createHash('sha256').update(await fs.readFile(file)).digest('hex');
  } catch {
    return null;
  }
}

export class MarkerBackstop {
  private readonly ctx: DaemonCtx;
  private readonly watchFn: (p: string, cb: () => void) => () => void;
  private readonly shutdown: () => Promise<void>;
  private readonly marker: string;
  private content: Buffer;
  private unwatch: (() => void) | null = null;
  private expecting = false;
  private stopped = false;
  private busy: Promise<'ok' | 'restored' | 'shutdown'> | null = null;

  /** Production watch = realWatch (A9-2); a watch that throws leaves only the 30 s check. */
  constructor(ctx: DaemonCtx, watch: (p: string, cb: () => void) => () => void, shutdown: () => Promise<void>) {
    this.ctx = ctx;
    this.watchFn = watch;
    this.shutdown = shutdown;
    this.marker = liveMarkerPath(ctx.repo.coworkDir);
    this.content = liveMarkerContent(ctx.repo.root);
  }

  /** Watches <gitdir>/cowork/ for the marker's removal (the marker's own bytes are kept as the re-creation content). */
  start(): void {
    if (this.unwatch !== null || this.stopped) return;
    void this.ctx.ports.fs.readFile(this.marker).then((b) => { if (b.length > 0) this.content = b; }, () => undefined);
    try {
      this.unwatch = this.watchFn(this.ctx.repo.coworkDir, () => { void this.check(); });
    } catch {
      this.unwatch = null;
    }
  }

  stop(): void {
    this.stopped = true;
    this.unwatch?.();
    this.unwatch = null;
  }

  /** Set by the drain stopgap (R5-18: the SIGTERM stop of `daemon.js run`) and by Plan 7's stop/uninstall (X5-32): a removal
   *  while it is on restores nothing. */
  expectRemoval(on: boolean): void {
    this.expecting = on;
  }

  /** Additive (the watch callback and the 30 s check): a `live` marker this daemon owns gone while no stop or shutdown runs →
   *  re-created at once with the same content, one security event, one health event LIVE_MARKER_RESTORED and one
   *  NT_LIVE_MARKER_RESTORED notification; <gitdir>/cowork/ itself gone → the shutdown instead. */
  check(): Promise<'ok' | 'restored' | 'shutdown'> {
    if (this.expecting || this.stopped) return Promise.resolve('ok');
    if (this.busy !== null) return this.busy;
    // Never rejects (review fix 2): an lstat or writeFile failing (EPERM, EBUSY) is logged and the next check retries.
    const run = this.checkNow().catch((e: unknown): 'ok' => { internalError(this.ctx, 'live_marker.check', e); return 'ok'; }).finally(() => { this.busy = null; });
    this.busy = run;
    return run;
  }

  private async checkNow(): Promise<'ok' | 'restored' | 'shutdown'> {
    const fs = this.ctx.ports.fs;
    if ((await fs.lstat(this.ctx.repo.coworkDir)) === null) {
      this.stop();
      try {
        await this.shutdown();
      } catch (e) {
        internalError(this.ctx, 'live_marker.shutdown', e);
      }
      return 'shutdown';
    }
    if ((await fs.lstat(this.marker)) !== null || this.expecting || this.stopped) return 'ok';
    await fs.writeFile(this.marker, this.content);
    this.ctx.security.event('LIVE_MARKER_RESTORED', {});
    this.ctx.engine.addOps([{ type: 'event', cid: '', kind: 'health', refs: [], reason_code: 'LIVE_MARKER_RESTORED' }]);
    this.ctx.ports.notifier.raise('NT_LIVE_MARKER_RESTORED', 'LIVE_MARKER_RESTORED', { repo: this.ctx.repo.root });
    return 'restored';
  }
}

/** LIF-36 stopgap (R5-51; X-69: Plan 7 owns LIF-36, its Task 11 replaces this body). In order: this daemon's `live` marker
 *  removed first (surviving hooks exit 0 instead of G4); the seat lease forced idle, so no snapshot, apply or working-tree
 *  write happens from here (SeatLeasePort.forceIdle); per live seat the release{reason: stop} drafts of
 *  RegionsPort.releaseClaims (none with noRegions) and its seat_end; one leave op; engine iterations until one push is
 *  attempted with the captured ready trees and those ops through every gate (board-only when frozen; nothing when offline),
 *  nothing is pending any more, or REMOVAL_PUSH_BUDGET_MS has passed: the push governor's window (PRO-40) may be closed at
 *  the first iteration, and the next try waits the iteration's nextDueMs through `wait`; DAEMON_REMOVED logged and one
 *  NT_PLUGIN_REMOVED notification. The caller (run.ts) stops the backstop before and exits after. meta.stop_mode is not
 *  written (A9-3). */
export async function removalShutdown(engine: Engine, ctx: DaemonCtx, wait: (ms: number) => Promise<void> = realWait): Promise<void> {
  await ctx.ports.fs.unlink(liveMarkerPath(ctx.repo.coworkDir)).catch(() => undefined);
  // Review fix 2: every step is guarded — a failing one is logged and the rest of the shutdown still runs, so the
  // DAEMON_REMOVED line, the notification and the caller's stop (the drain and the down status) always follow.
  const step = async (where: string, f: () => unknown): Promise<void> => {
    try { await f(); } catch (e) { internalError(ctx, where, e); }
  };
  try {
    await step('removal.forceIdle', () => (ctx.seatLease as Partial<SeatLeasePort>).forceIdle?.());
    const peer = ctx.seats.peerId();
    const live = ctx.seats.seats().filter((s) => s.activity !== 'ENDED');
    await step('removal.release', () => {
      const drafts: OpDraft[] = [];
      for (const s of live) drafts.push(...(ctx.bindings.regions.releaseClaims({ peer, seat: s.seat_id }, 'stop', 'all').drafts as unknown as readonly OpDraft[]));
      if (drafts.length > 0) ctx.engine.addOps(drafts);
    });
    for (const s of live) {
      await step('removal.seatEnd', async () => {
        const seat = ctx.seats.bySeatId(s.seat_id);
        if (seat !== null) await ctx.seats.end(seat, 'removed');
      });
    }
    await step('removal.leave', () => ctx.engine.addOps([{ type: 'leave' }]));
    await step('removal.iterate', async () => {
      const clock = ctx.ports.clock;
      const until = clock.monoMs() + REMOVAL_PUSH_BUDGET_MS;
      for (;;) {
        const r = await engine.iterate();
        // Done once a push landed, nothing is pending, or an incident; a rejected push (a board that moved) tries again.
        if (r.landed || !r.active || r.incident) break;
        const left = until - clock.monoMs();
        if (left <= 0) break;
        await wait(Math.min(Math.max(r.nextDueMs, 1), left));
      }
    });
  } catch (e) {
    internalError(ctx, 'removal', e);
  } finally {
    await step('removal.log', () => ctx.log.write('warn', 'DAEMON_REMOVED', {}));
    await step('removal.notify', () => ctx.ports.notifier.raise('NT_PLUGIN_REMOVED', 'DAEMON_REMOVED', {}));
  }
}

/** CCI-51: the previous daemon ended without its final status write and its last heartbeat lies ≤ 5 s after the last
 *  SessionEnd its log recorded, with no seat hook logged after that SessionEnd (its own monotonic clock) →
 *  DAEMON_DIED_WITH_HOST (status once; doctor WARN in Plan 7). */
export function diedWithHost(prevLog: ReadonlyArray<{ code: string; mono: number }>, prevStatus: StatusJson | null): boolean {
  if (prevStatus === null || prevStatus.state === 'down') return false;
  let at = -1;
  for (const [i, l] of prevLog.entries()) if (l.code === 'SESSION_END') at = i;   // the log is append-only: the last one is the newest
  if (at < 0) return false;
  const endMono = prevLog[at]!.mono;
  if (prevLog.some((l, i) => l.code === 'SEAT_HOOK' && (i > at || l.mono > endMono))) return false;
  const hb = prevStatus.heartbeat_mono_ms;
  return hb >= endMono && hb - endMono <= C.DIED_WITH_HOST_WINDOW_MS;
}

/** The SESSION_END and SEAT_HOOK lines the last daemon of a daemon log wrote (`{t, level, code, params: {seat, mono}}` JSON
 *  lines; every DAEMON_START line starts a new daemon's part), in file order; a line that does not parse or carries no
 *  numeric mono is skipped. Read before this daemon logs its own DAEMON_START. */
export function readPrevDaemonLog(bytes: Buffer): Array<{ code: string; mono: number }> {
  let out: Array<{ code: string; mono: number }> = [];
  for (const line of bytes.toString('utf8').split('\n')) {
    if (line.trim() === '') continue;
    try {
      const o: unknown = JSON.parse(line);
      if (isRecord(o) && o['code'] === 'DAEMON_START') { out = []; continue; }
      if (!isRecord(o) || (o['code'] !== 'SESSION_END' && o['code'] !== 'SEAT_HOOK')) continue;
      const mono = isRecord(o['params']) ? o['params']['mono'] : undefined;
      if (typeof mono === 'number' && Number.isFinite(mono)) out.push({ code: o['code'], mono });
    } catch {
      continue;
    }
  }
  return out;
}
