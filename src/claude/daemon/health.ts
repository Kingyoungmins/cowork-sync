// src/claude/daemon/health.ts — seat health and NO_HOOKS (CCI-33…CCI-35, SEC-28, SEC-29, R2-B8…R2-B11; 06 §3.11.4–§3.11.6).
// Task 9: SeatHealth — the DEGRADED flag (host_timeout, silence, gate_bypassed) with its 30-min deferred set, NO_HOOKS by its
// three triggers with FREEZE NOHOOKS, the policy wiring (NO_MCP, HOOK_ONLY), the hook-latency p95 and the lease-expiry rate —
// and the pipeline step `health.observe`. Memory only: nothing here survives a daemon restart except what the engine's
// meta.freeze_reasons holds, which onEngineAttached re-aligns.
import type { DaemonCtx, HookRequest } from './ctx.js';
import type { Seat, SeatRegistry, Wiring } from './seats.js';
import type { HookEvent, PolicyHit } from '../wire/frames.js';
import { C } from '../wire/constants.js';
import { gatingClass } from '../wire/hookInput.js';
import { machineMonoMs } from '../../ports/clock.js';
import { registerStep } from './pipeline.js';

/** The engine side SeatHealth drives (Engine.setFreezeReason) plus, additively, the heartbeat clock (machineMonoMs by
 *  default — the clock of status.json heartbeat_mono_ms) that the SESSION_END / SEAT_HOOK log lines carry for diedWithHost. */
export interface HealthEngine {
  setFreezeReason(r: 'NOHOOKS', on: boolean, cause: string): Promise<void>;
  heartbeatMs?: () => number;
}

/** Hooks are off for a seat with no hook evidence (trigger 3); allowManagedHooksOnly counts only while no live seat of this
 *  daemon has shown a cowork hook (Ruling: "cowork's hooks unobserved", 06 §3.11.6 item 3). */
const HOOKS_OFF = new Set(['disableAllHooks', 'enabledPlugins']);

/** Scope precedence of the settings layers (highest first): managed, local, project, user. */
const SCOPE_RANK: Readonly<Record<PolicyHit['scope'], number>> = { managed: 0, local: 1, project: 2, user: 3 };

/** At most this many unanswered PreToolUse ids per seat (a denied edit has no Post); the oldest is dropped first. */
const PRE_KEPT = 256;
/** The hook-latency window (X-64): the newest this many daemon handling times. */
const LATENCY_KEPT = 1_000;
const HOUR_MS = 3_600_000;

interface NoHooksState { trigger: 1 | 2 | 3; cause: string; sinceMono: number; prev: { wiring: Wiring; cause: string | null } }

interface SeatState {
  pre: Set<string>;
  streak: number;                    // consecutive matched pairs while DEGRADED
  unmatched: number[];               // unmatched edit-class Post instants (trigger 2's 10-min window)
  mcpCallMono: number | null;        // trigger 1: a cowork MCP tool call still waiting for a hook
  noHooks: NoHooksState | null;
  hooked: boolean;                   // any hook of the seat observed by onHook
  running: Set<string>;              // shell PreToolUse ids with no Post yet: the tool runs (a TXN may have hit its cap)
  policy: { wiring: Wiring; cause: string | null } | null;   // the wiring policyWiring itself set (so only it moves the seat back)
}

const errName = (e: unknown): string => (e instanceof Error ? e.name : 'unknown');

export class SeatHealth {
  private readonly ctx: DaemonCtx;
  private readonly engine: HealthEngine;
  private readonly st = new Map<string, SeatState>();
  private readonly staticHits = new Map<string, PolicyHit[]>();   // per reporting seat: its last SessionStart's hits (kept fields only)
  private readonly latencies: number[] = [];
  private readonly expiries: number[] = [];
  private frozen = false;
  private lastCause = '';
  private chain: Promise<void> = Promise.resolve();
  private sessionEndPending = false;   // a SESSION_END was logged and no hook of any seat followed yet

  /** The composition passes a delegating engine (the attached Engine at call time, decision 7-8). */
  constructor(ctx: DaemonCtx, engine: HealthEngine) {
    this.ctx = ctx;
    this.engine = engine;
    const leases = ctx.leases as Partial<DaemonCtx['leases']> | undefined;
    leases?.onExpired?.(() => { this.expiries.push(this.now()); this.pruneExpiries(); });
    const seats = ctx.seats as Partial<SeatRegistry> | undefined;
    seats?.onEnd?.(async (seat) => { this.onSeatEnd(seat); });
  }

  // ------------------------------------------------------------------ DEGRADED (CCI-34)

  /** An edit-class PreToolUse: its id waits for the Post; it also lifts NO_HOOKS trigger (2) (A9-5). */
  onPre(seatId: string, toolUseId: string): void {
    const s = this.state(seatId);
    s.pre.add(toolUseId);
    while (s.pre.size > PRE_KEPT) s.pre.delete(s.pre.values().next().value as string);
    if (s.noHooks?.trigger === 2) this.liftNoHooks(seatId, s);
  }

  /** An edit-class PostToolUse/PostToolUseFailure: matched → one pair toward recovery; unmatched → DEGRADED host_timeout,
   *  and ≥ 3 unmatched within 10 min → NO_HOOKS trigger (2). */
  onPost(seatId: string, toolUseId: string): void {
    const s = this.state(seatId);
    if (s.pre.delete(toolUseId)) {
      const seat = this.live(seatId);
      if (seat === null || !seat.flags.has('DEGRADED')) return;
      s.streak += 1;
      if (s.streak >= C.DEGRADED_RECOVERY_PAIRS) {
        s.streak = 0;
        this.ctx.seats.setFlag(seat, 'DEGRADED', false);   // recovery is not announced; the flag's health event only (R5-34)
      }
      return;
    }
    s.streak = 0;
    this.enterDegraded(seatId, 'host_timeout');
    const now = this.now();
    s.unmatched.push(now);
    s.unmatched = s.unmatched.filter((t) => now - t <= C.NOHOOKS_UNMATCHED_WINDOW_MS);
    if (s.unmatched.length >= C.NOHOOKS_UNMATCHED && s.noHooks === null) this.enterNoHooks(seatId, s, 2, 'unmatched_posts');
  }

  /** Additive (review fix 1): a shell PreToolUse starts a tool run. Until its Post (or PostToolUseFailure / PermissionDenied)
   *  arrives, or the turn ends, the seat is not silent: a long Bash run is "a test inside a TXN" (06 §3.11.5, CCI-34)
   *  also after the LeaseTable's TXN cap (TXN_CAP_MS) dropped its TXN. */
  onToolStart(seatId: string, toolUseId: string): void {
    const s = this.state(seatId);
    s.running.add(toolUseId);
    while (s.running.size > PRE_KEPT) s.running.delete(s.running.values().next().value as string);
  }

  /** Additive (review fix 1): the tool run's end (any Post-class hook naming its id). */
  onToolEnd(seatId: string, toolUseId: string): void {
    this.st.get(seatId)?.running.delete(toolUseId);
  }

  /** X5-26 (COO-02 K3 on a claim folded when the edit was gated; X-47: Plan 6's K3 path calls it). */
  markGateBypassed(seatId: string): void {
    this.enterDegraded(seatId, 'gate_bypassed');
  }

  /** The DEGRADED seats' read and edit sets of the last 30 min (R5-25 'degraded'): path → seat id. */
  degradedPaths(): ReadonlyMap<string, string> {
    const out = new Map<string, string>();
    for (const s of this.liveSeats()) {
      if (!s.flags.has('DEGRADED') || s.seatId === null) continue;
      for (const p of this.recentSet(s.seatId)) if (!out.has(p)) out.set(p, s.seatId);
    }
    return out;
  }

  // ------------------------------------------------------------------ NO_HOOKS (CCI-35)

  /** Trigger (1): a cowork MCP tool call; NO_HOOKS when no hook of the seat follows within 10 s. Review minor: the
   *  decision runs at the deadline itself (one scheduled tick), not at the next periodic tick after it. */
  onMcpToolCall(seatId: string): void {
    const s = this.state(seatId);
    if (s.mcpCallMono !== null) return;
    s.mcpCallMono = this.now();
    const sched = (this.ctx.ports as Partial<DaemonCtx['ports']>).scheduler;
    sched?.schedule(() => this.tickSafe(), s.mcpCallMono + C.NOHOOKS_WINDOW_MS);
  }

  /** tick() for a caller that must not wait or see a rejection (the ticker loop, the scheduled deadline): its decisions
   *  run now; the freeze transitions they queued settle on their own chain. */
  tickSafe(): void {
    this.tick().catch((e: unknown) => { this.ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where: 'health.tick', error: errName(e) }); });
  }

  /** Any hook of the seat proves hooks run (CCI-35): lifts triggers (1) and (3) for it; logs SESSION_END and the first
   *  hook after it (SEAT_HOOK) on the heartbeat clock (diedWithHost's input, CCI-51); queues the HOOK_ONLY notice once per
   *  (seat, cause). `event` is additive (the server's seat routing passes it). */
  onHook(seatId: string, event?: HookEvent): void {
    if (seatId === '') return;
    const s = this.state(seatId);
    s.hooked = true;
    s.mcpCallMono = null;
    // A turn boundary ends every tool run of the seat (a Post the host never sent must not keep silence off for ever).
    if (event === 'UserPromptSubmit' || event === 'Stop' || event === 'StopFailure' || event === 'SessionEnd') s.running.clear();
    if (s.noHooks !== null && s.noHooks.trigger !== 2) this.liftNoHooks(seatId, s);
    // §3.17.2 (review minor): the first hook of ANY seat after a SessionEnd is logged as SEAT_HOOK — another session still
    // running proves the host lives, so diedWithHost must not read the SessionEnd as the host's exit.
    if (event === 'SessionEnd') {
      this.sessionEndPending = true;
      this.ctx.log.write('info', 'SESSION_END', { seat: seatId, mono: this.hb() });
    } else if (event !== undefined && this.sessionEndPending) {
      this.sessionEndPending = false;
      this.ctx.log.write('info', 'SEAT_HOOK', { seat: seatId, mono: this.hb() });
    }
    const seat = this.live(seatId);
    if (seat !== null) this.hookOnlyNotice(seat);
  }

  /** Trigger (3) input: the hits of the seat's SessionStart replace its earlier ones; only setting, file, scope and value
   *  are kept (SEC-28). */
  onStaticHits(seatId: string, hits: readonly PolicyHit[]): void {
    this.state(seatId);
    this.staticHits.set(seatId, hits.map((h) => ({ setting: h.setting, file: h.file, scope: h.scope, value: h.value })));
    this.evaluateStatic();
  }

  /** SEC-29 / 09 §3.14 item 3: deniedMcpServers / allowManagedMcpServersOnly blocking cowork → NO_MCP (never a FREEZE);
   *  crossSessionInbound hold|refuse → HOOK_ONLY cross_session_<v>; no messaging env (`--bare`) → HOOK_ONLY no_messaging;
   *  otherwise a wiring this method set goes back to FULL (NO_MCP while no MCP connection exists). The permission mode
   *  never changes wiring. `messagingPresent` is additive (SessionStart's messaging_present; absent = present). */
  policyWiring(seat: Seat, hits: readonly PolicyHit[], messagingPresent = true): void {
    if (seat.seatId === null || seat.ended) return;
    const s = this.state(seat.seatId);
    const want = this.policyTarget(seat, hits, messagingPresent);
    if (s.noHooks !== null) {   // NO_HOOKS wins the display; the wiring to return to is the policy's
      if (want !== null) s.noHooks.prev = want;
      return;
    }
    if (want !== null) {
      // HOOK_ONLY needs a paired MCP server: a seat without one stays NO_MCP ("as HOOK_ONLY", 06 §3.11.4).
      if (want.wiring === 'HOOK_ONLY' && seat.wiring === 'NO_MCP') return;
      s.policy = want;
      if (seat.wiring !== want.wiring || seat.wiringCause !== want.cause) this.ctx.seats.setWiring(seat, want.wiring, want.cause);
      return;
    }
    if (s.policy !== null && seat.wiring === s.policy.wiring && seat.wiringCause === s.policy.cause) {
      const back: Wiring = seat.mcpConnected ? 'FULL' : 'NO_MCP';
      if (back !== seat.wiring) this.ctx.seats.setWiring(seat, back, null);
    }
    s.policy = null;
  }

  // ------------------------------------------------------------------ metrics (X-64, V-7)

  /** Additive: one daemon-side hook handling time (frame receipt → reply write), recorded by the server. */
  recordHookHandling(ms: number): void {
    this.latencies.push(ms);
    if (this.latencies.length > LATENCY_KEPT) this.latencies.splice(0, this.latencies.length - LATENCY_KEPT);
  }

  /** X-64: the nearest-rank p95 of the recent hook handling times; null before any hook. Memory only. */
  hookLatencyP95Ms(): number | null {
    if (this.latencies.length === 0) return null;
    const sorted = [...this.latencies].sort((a, b) => a - b);
    return sorted[Math.ceil(0.95 * sorted.length) - 1]!;
  }

  /** V-7 (Plan 7 X7-13): LeaseTable lease expiries (not releases) over the last 60 min of Δmono, all seats. */
  leaseExpiriesPerHour(): number {
    this.pruneExpiries();
    return this.expiries.length;
  }

  // ------------------------------------------------------------------ tick

  /** The `health` ticker: silence → DEGRADED, trigger (1)'s 10 s window, trigger (3), the HOOK_ONLY notice, ended seats;
   *  resolves after the freeze transitions it queued. */
  async tick(): Promise<void> {
    const now = this.now();
    for (const seat of this.liveSeats()) {
      const id = seat.seatId!;
      const s = this.state(id);
      if (this.silent(seat, now)) this.enterDegraded(id, 'silence');
      if (s.mcpCallMono !== null) {
        if (seat.lastHookMono !== null && seat.lastHookMono > s.mcpCallMono) s.mcpCallMono = null;
        else if (now - s.mcpCallMono >= C.NOHOOKS_WINDOW_MS) {
          s.mcpCallMono = null;
          if (s.noHooks === null) this.enterNoHooks(id, s, 1, 'mcp_without_hooks');
        }
      }
      if (s.noHooks !== null && s.noHooks.trigger !== 2 && seat.lastHookMono !== null && seat.lastHookMono > s.noHooks.sinceMono) this.liftNoHooks(id, s);
      this.hookOnlyNotice(seat);
    }
    for (const [id] of [...this.st]) if (this.live(id) === null) this.forgetSeat(id);
    this.evaluateStatic();
    this.updateFreeze();
    await this.settled();
  }

  /** Additive: resolves once every queued freeze transition ran. */
  settled(): Promise<void> {
    return this.chain;
  }

  /** Additive (C-ATTACH): a newly attached engine's meta may carry a NOHOOKS of an earlier daemon — re-aligned to this
   *  daemon's view (setFreezeReason is a no-op when nothing changes). */
  onEngineAttached(): void {
    this.enqueue(this.frozen, this.frozen ? this.lastCause : 'restart');
  }

  // ------------------------------------------------------------------ internals

  private now(): number { return this.ctx.ports.clock.monoMs(); }
  private hb(): number { return Math.round((this.engine.heartbeatMs ?? machineMonoMs)()); }

  private state(seatId: string): SeatState {
    let s = this.st.get(seatId);
    if (s === undefined) {
      s = { pre: new Set(), streak: 0, unmatched: [], mcpCallMono: null, noHooks: null, hooked: false, running: new Set(), policy: null };
      this.st.set(seatId, s);
    }
    return s;
  }

  private live(seatId: string): Seat | null {
    const seat = this.ctx.seats.bySeatId(seatId);
    return seat === null || seat.ended ? null : seat;
  }

  private liveSeats(): Seat[] {
    const out: Seat[] = [];
    for (const r of this.ctx.seats.seats()) {
      if (r.activity === 'ENDED') continue;
      const seat = this.live(r.seat_id);
      if (seat !== null) out.push(seat);
    }
    return out;
  }

  private recentSet(seatId: string): Set<string> {
    const since = this.now() - C.DEGRADED_SET_WINDOW_MS;
    return new Set([...this.ctx.readSets.fullReadSet(seatId, since), ...this.ctx.windows.editedSince(seatId, since)]);
  }

  private enterDegraded(seatId: string, cause: 'host_timeout' | 'silence' | 'gate_bypassed'): void {
    const seat = this.live(seatId);
    if (seat === null || seat.flags.has('DEGRADED')) return;
    this.state(seatId).streak = 0;
    this.ctx.seats.setFlag(seat, 'DEGRADED', true);
    // Once per entry: the Claude-facing context item with its human-facing systemMessage mirror (06 §3.11.5).
    this.ctx.events.add(seatId, { code: 'DEGRADED', params: { cause, n: this.recentSet(seatId).size }, family: 'health', mandatory: false, slot: 'both' });
  }

  /** 06 §3.11.5 silence: 60 s without hooks while MID_TURN, pid alive, the MCP heartbeat valid, no open TXN or INFLIGHT. */
  private silent(seat: Seat, now: number): boolean {
    if (seat.activity !== 'MID_TURN' || seat.flags.has('DEGRADED') || seat.lastHookMono === null) return false;
    if (now - seat.lastHookMono < C.DEGRADED_SILENCE_MS) return false;
    if (seat.lastHeartbeatMono === null || now - seat.lastHeartbeatMono > C.SEAT_HEARTBEAT_VALID_MS) return false;
    if (!this.ctx.seats.pidAlive(seat.claudePid)) return false;
    if ((this.st.get(seat.seatId!)?.running.size ?? 0) > 0) return false;   // a shell tool runs (its TXN may be capped)
    const open = this.ctx.leases.openFor(seat.seatId!);
    return open.inflight === 0 && open.txns === 0;
  }

  private enterNoHooks(seatId: string, s: SeatState, trigger: 1 | 2 | 3, cause: string): void {
    const seat = this.live(seatId);
    if (seat === null || s.noHooks !== null) return;
    s.noHooks = { trigger, cause, sinceMono: this.now(), prev: { wiring: seat.wiring, cause: seat.wiringCause } };
    this.ctx.seats.setWiring(seat, 'NO_HOOKS', cause);
    this.lastCause = cause;
    this.updateFreeze();
  }

  private liftNoHooks(seatId: string, s: SeatState): void {
    const nh = s.noHooks;
    if (nh === null) return;
    s.noHooks = null;
    const seat = this.live(seatId);
    if (seat !== null) this.ctx.seats.setWiring(seat, nh.prev.wiring, nh.prev.cause);
    this.updateFreeze();
  }

  /** Any live NO_HOOKS seat → FREEZE NOHOOKS by one transition, one NT_NOHOOKS notification and the NOHOOKS item for every
   *  live seat (context + systemMessage); none left → lifted (one unfreeze event, the engine's). */
  private updateFreeze(): void {
    let any = false;
    for (const [id, s] of this.st) if (s.noHooks !== null && this.live(id) !== null) any = true;
    if (any && !this.frozen) {
      this.frozen = true;
      const cause = this.lastCause;
      this.enqueue(true, cause);
      this.ctx.ports.notifier.raise('NT_NOHOOKS', 'NOHOOKS', { cause });
      this.ctx.events.add('all', { code: 'NOHOOKS', params: { cause }, family: 'health', mandatory: false, slot: 'both' });
    } else if (!any && this.frozen) {
      this.frozen = false;
      this.enqueue(false, this.lastCause);
    }
  }

  private enqueue(on: boolean, cause: string): void {
    this.chain = this.chain
      .then(() => this.engine.setFreezeReason('NOHOOKS', on, cause))
      .catch((e: unknown) => { this.ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where: 'health.freeze', error: errName(e) }); });
  }

  /** Trigger (3): the effective hooks-off setting of the stored hits, or null. */
  private hooksOffSetting(): string | null {
    const anyHooked = this.liveSeats().some((seat) => this.hasHookEvidence(seat));
    for (const hits of this.staticHits.values()) {
      for (const h of hits) {
        if (HOOKS_OFF.has(h.setting) && h.value === (h.setting === 'enabledPlugins' ? 'false' : 'true')) return h.setting;
        if (h.setting === 'allowManagedHooksOnly' && h.value === 'true' && !anyHooked) return h.setting;
      }
    }
    return null;
  }

  private hasHookEvidence(seat: Seat): boolean {
    return seat.lastHookMono !== null || this.st.get(seat.seatId!)?.hooked === true;
  }

  /** Trigger (3) for every live seat with no hook evidence known for ≥ 10 s; lifted when no static hit remains. */
  private evaluateStatic(): void {
    const setting = this.hooksOffSetting();
    const now = this.now();
    for (const seat of this.liveSeats()) {
      const id = seat.seatId!;
      const s = this.state(id);
      if (setting === null) {
        if (s.noHooks?.trigger === 3) this.liftNoHooks(id, s);
        continue;
      }
      if (s.noHooks === null && !this.hasHookEvidence(seat) && now - seat.createdMono >= C.NOHOOKS_WINDOW_MS) {
        this.enterNoHooks(id, s, 3, `static:${setting}`);
      }
    }
  }

  /** NO_MCP keeps cause null (the pairing mint's), so a policy block of an already minted NO_MCP seat queues no second
   *  health event for the same display (R5-34). */
  private policyTarget(seat: Seat, hits: readonly PolicyHit[], messagingPresent: boolean): { wiring: Wiring; cause: string | null } | null {
    for (const h of hits) {
      if (h.setting === 'deniedMcpServers' && namesCowork(h.value, seat.mcpConnected)) return { wiring: 'NO_MCP', cause: null };
      if (h.setting === 'allowManagedMcpServersOnly' && h.value === 'true' && !seat.mcpConnected) return { wiring: 'NO_MCP', cause: null };
    }
    const cross = hits.filter((h) => h.setting === 'crossSessionInbound').sort((a, b) => SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope])[0];
    if (cross !== undefined && (cross.value === 'hold' || cross.value === 'refuse')) return { wiring: 'HOOK_ONLY', cause: `cross_session_${cross.value}` };
    if (!messagingPresent) return { wiring: 'HOOK_ONLY', cause: 'no_messaging' };
    return null;
  }

  /** The HOOK_ONLY notice from Seat.wiringCause, once per (seat, cause) (SeatRegistry.noticeOnce). */
  private hookOnlyNotice(seat: Seat): void {
    if (seat.wiring !== 'HOOK_ONLY' || seat.wiringCause === null) return;
    (this.ctx.seats as Partial<SeatRegistry>).noticeOnce?.(seat, 'HOOK_ONLY', { cause: seat.wiringCause });
  }

  private onSeatEnd(seat: Seat): void {
    if (seat.seatId === null) return;
    this.forgetSeat(seat.seatId);
    this.updateFreeze();
  }

  private forgetSeat(seatId: string): void {
    this.st.delete(seatId);
    this.staticHits.delete(seatId);
  }

  private pruneExpiries(): void {
    const now = this.now();
    while (this.expiries.length > 0 && now - this.expiries[0]! > HOUR_MS) this.expiries.shift();
  }
}

/** deniedMcpServers' value names cowork: a JSON array with "cowork" (or {serverName: "cowork"}); 'set' (an array the
 *  static read did not spell out) counts only while the seat has no MCP connection. */
function namesCowork(value: string, mcpConnected: boolean): boolean {
  if (value === 'set') return !mcpConnected;
  try {
    const v: unknown = JSON.parse(value);
    if (!Array.isArray(v)) return false;
    return v.some((e) => e === 'cowork' || (typeof e === 'object' && e !== null && (e as { serverName?: unknown }).serverName === 'cowork'));
  } catch {
    return false;
  }
}

/** health.observe (SessionStart, PreToolUse, PostToolUse, PostToolUseFailure, PermissionDenied, Notification): SessionStart →
 *  onStaticHits and policyWiring; edit-class PreToolUse → onPre; edit-class PostToolUse/PostToolUseFailure → onPost. onHook
 *  itself runs for every event in the server's seat routing (any hook proves hooks run, CCI-35). */
function healthObserveStep(r: HookRequest, _d: unknown, ctx: DaemonCtx): Promise<void> {
  const seatId = r.seat.seatId;
  if (seatId === null) return Promise.resolve();
  const p = r.frame.payload;
  if (p.event === 'SessionStart') {
    ctx.health.onStaticHits(seatId, p.static_policy_hits);
    ctx.health.policyWiring(r.seat, p.static_policy_hits, p.messaging_present);
  } else if (p.event === 'PreToolUse') {
    if (p.gating === 'edit') ctx.health.onPre(seatId, p.tool_use_id);
    else if (p.gating === 'shell' && !p.run_in_background) ctx.health.onToolStart(seatId, p.tool_use_id);
  } else if (p.event === 'PostToolUse' || p.event === 'PostToolUseFailure') {
    ctx.health.onToolEnd(seatId, p.tool_use_id);
    if (gatingClass('PreToolUse', p.tool_name) === 'edit') ctx.health.onPost(seatId, p.tool_use_id);
  } else if (p.event === 'PermissionDenied') {
    ctx.health.onToolEnd(seatId, p.tool_use_id);
  }
  return Promise.resolve();
}

registerStep('health.observe', healthObserveStep);

export type { SeatRegistry };
