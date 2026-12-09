// test/sim/claudePeer.ts — Plan 5 Task 17 (A17-1, A17-2, R5-16, R5-17): one peer's in-process ClaudeDaemon in the `seats` SIM profile.
//
// realEngine({claude: {profile: 'seats'}}) gives each peer a ClaudePeer: after every successful Engine.start the peer's daemon is created
// (a killed process lost it) over setupLiveRepo's plugin data directory, IPC key and live marker (made once per peer, kept across
// restarts), attached to the engine, listening on its real endpoint (the real Ipc and handshake), and granted the human lease for
// 480 min (A17-2: so a seatless peer never stops syncing at 120 s and oracleConverge's quiescence holds). Its engineDeps (the
// SeatLeasePort, hookAttribution and the DeferSet, A5-5) are bound into the peer's EngineDeps through lazy delegates that answer the
// neutral values while no daemon runs (before the first start, between a kill and the restart).
//
// Determinism (R5-16: timing is never a SIM decision input). The daemon reads a SyncedClock — the peer's virtual time captured at sync
// points (the start of the peer's engine step and of every fake-seat op), frozen in between — whose sleep never moves time and resolves
// only when a sync reaches its deadline (Ruling P5-T3-1's gated semantics, so a handshake deadline never fires early). Its Scheduler is a
// DueScheduler: tasks run only at those sync points, in (atMono, insertion) order, so the 1 s ticker loop and every daemon timer run at
// the same SIM instants in every run of a seed. The daemon's Random is seededRandom(`${seed}/${peer}/daemon`), kept across restarts.
// A sleep or hook that no sync can release would hang an op: FakeSeatSim races each call against a real-time backstop and fails loudly.
import { join } from 'node:path';
import type { Engine } from '../../src/engine/loop.js';
import type { AppliedPath, AttributionPort, ClaudeEnginePort, EngineDeps } from '../../src/engine/deps.js';
import { humanOnlyAttribution } from '../../src/engine/deps.js';
import type { DeferReason } from '../../src/holds/groups.js';
import type { Clock } from '../../src/ports/clock.js';
import type { Fs } from '../../src/ports/fs.js';
import { realIpc } from '../../src/ports/ipc.js';
import type { LeasePort } from '../../src/ports/lease.js';
import { nullLog } from '../../src/ports/log.js';
import type { Notifier } from '../../src/ports/notifier.js';
import { seededRandom, type Random } from '../../src/ports/random.js';
import type { Scheduler, Task } from '../../src/ports/scheduler.js';
import type { Trace } from '../../src/ports/trace.js';
import type { SecurityLog } from '../../src/sec/securityLog.js';
import { createClaudeDaemon, plan5Bindings, type ClaudeBindings, type ClaudeDaemon } from '../../src/claude/daemon/claudeDaemon.js';
import { scriptedRing } from '../../src/claude/daemon/ring.js';
import { setupLiveRepo } from '../helpers/liveRepo.js';
import type { LiveRepo } from '../../src/data/canonRoot.js';
import { PLUGIN_VERSION } from '../../src/version.js';
import type { SimContext } from './harness.js';
import type { PeerClone } from './peers.js';

/** A17-2: the human lease every `seats` daemon is granted when it starts (minutes, R5-62's default). */
export const SEATS_HUMAN_LEASE_MIN = 480;
/** A runaway guard: one sync runs at most this many due tasks (the ticker re-arms 1 s ahead, so a sync normally runs a handful). */
const MAX_TASKS_PER_SYNC = 10_000;

/** The peer's virtual time as of the last sync, frozen in between; sleep resolves only when a sync reaches its deadline (or on abort). */
export class SyncedClock implements Clock {
  private mono: number;
  private wall: number;
  private waiters: Array<{ at: number; resolve: () => void }> = [];

  constructor(private readonly src: Clock) {
    this.mono = src.monoMs();
    this.wall = src.wallMs();
  }

  monoMs(): number { return this.mono; }
  wallMs(): number { return this.wall; }

  sleep(ms: number, signal?: AbortSignal): Promise<void> {
    const at = this.mono + Math.max(0, ms);
    if (at <= this.mono || signal?.aborted === true) return Promise.resolve();
    return new Promise((resolve) => {
      const w = { at, resolve };
      this.waiters.push(w);
      signal?.addEventListener('abort', () => {
        this.waiters = this.waiters.filter((x) => x !== w);
        resolve();
      }, { once: true });
    });
  }

  /** Catches up with the source clock (never backwards) and releases every sleep that is due, earliest first. */
  sync(): void {
    this.mono = Math.max(this.mono, this.src.monoMs());
    this.wall = this.src.wallMs();
    const due = this.waiters.filter((w) => w.at <= this.mono).sort((a, b) => a.at - b.at);
    this.waiters = this.waiters.filter((w) => w.at > this.mono);
    for (const w of due) w.resolve();
  }

  pending(): number { return this.waiters.length; }
}

/** A Scheduler whose tasks run only when runDue() is called (at sync points), due ones in (atMono, insertion) order. */
export class DueScheduler implements Scheduler {
  private queue: Array<{ task: Task; atMono: number; seq: number }> = [];
  private seq = 0;
  private stopped = false;

  constructor(private readonly clock: Clock) {}

  schedule(task: Task, atMono: number): void {
    if (this.stopped) return;
    this.queue.push({ task, atMono, seq: this.seq++ });
  }

  async yieldPoint(): Promise<void> { /* no interleaving point in the seats SIM: a yield is a no-op */ }

  async runDue(): Promise<number> {
    let n = 0;
    for (;;) {
      const now = this.clock.monoMs();
      let best = -1;
      for (let i = 0; i < this.queue.length; i++) {
        const e = this.queue[i]!;
        if (e.atMono > now) continue;
        const b = best < 0 ? null : this.queue[best]!;
        if (b === null || e.atMono < b.atMono || (e.atMono === b.atMono && e.seq < b.seq)) best = i;
      }
      if (best < 0) return n;
      const [e] = this.queue.splice(best, 1);
      if (++n > MAX_TASKS_PER_SYNC) throw new Error(`DueScheduler: more than ${MAX_TASKS_PER_SYNC} due tasks in one sync (a task re-arms itself at or before now)`);
      await e!.task();
    }
  }

  /** A dead process's timers die with it. */
  stop(): void {
    this.stopped = true;
    this.queue = [];
  }

  pending(): number { return this.queue.length; }
}

const OPEN = new Set<ClaudePeer>();

/** Closes every seats daemon still serving (a test's or a shard's teardown after runSim). */
export async function closeClaudePeers(): Promise<void> {
  const all = [...OPEN];
  OPEN.clear();
  for (const p of all) await p.die();
}

/** One peer's ClaudeDaemon across the peer's daemon processes (A17-1). */
export class ClaudePeer {
  daemon: ClaudeDaemon | null = null;
  repo: (LiveRepo & { key: Buffer | null; endpoint: string | null }) | null = null;
  clock: SyncedClock;
  scheduler: DueScheduler;
  /** The pids of the live fake Claude processes of this peer (pidAlive; seat_claude_kill removes one). */
  readonly alive = new Set<number>();
  /** The daemon's Random: one per peer for the run (a restart continues the stream, never replays it). */
  readonly random: Random;
  /** The daemon processes started so far (1 = the first). */
  generation = 0;
  /** Ring nonces the wake policy offered, by seat id (FakeSeatSim's doorbell op reads them). */
  readonly rings = new Map<string, string[]>();

  constructor(ctx: SimContext, readonly peer: PeerClone, private readonly fs: Fs, private readonly trace: Trace, private readonly peerClock: Clock) {
    this.random = seededRandom(`${ctx.seed}/${peer.name}/daemon`);
    this.clock = new SyncedClock(peerClock);
    this.scheduler = new DueScheduler(this.clock);
  }

  /** The three EngineDeps the daemon owns (A5-5), read lazily: the neutral values while no daemon runs. */
  engineDeps(): Pick<EngineDeps, 'claude' | 'attribution' | 'lease'> {
    const attribution = (): AttributionPort => this.daemon?.engineDeps.attribution ?? humanOnlyAttribution;
    return {
      lease: { idleMs: () => this.daemon?.ctx.seatLease.idleMs() ?? 0 } as LeasePort,
      attribution: {
        removalAttributed: (p: string) => attribution().removalAttributed(p),
        shrinkAttributed: (p: string) => attribution().shrinkAttributed(p),
        observedEdit: (p: string) => attribution().observedEdit(p),
        hookAttributed: (p: string) => attribution().hookAttributed(p),
      } as AttributionPort,
      claude: {
        txnOpen: () => this.daemon?.ctx.defer.txnOpen() ?? false,
        deferred: () => this.daemon?.ctx.defer.deferred() ?? new Map<string, DeferReason>(),
        recheck: (paths: readonly string[]) => this.daemon?.ctx.defer.recheck(paths) ?? new Map<string, DeferReason>(),
        fenced: () => this.daemon?.ctx.defer.fenced() ?? new Set<string>(),
        applied: (paths: readonly string[], detail?: ReadonlyArray<AppliedPath>) => { this.daemon?.ctx.defer.applied(paths, detail); },
      } as ClaudeEnginePort,
    };
  }

  /** A sync point: the daemon's clock catches up with the peer's and every due daemon task runs. */
  async sync(): Promise<void> {
    if (this.daemon === null) return;
    this.clock.sync();
    await this.scheduler.runDue();
  }

  /** After a successful Engine.start: the daemon (created when this process has none), attached to `engine`, serving, leased. */
  async afterStart(engine: Engine): Promise<void> {
    if (this.repo === null) this.repo = await setupLiveRepo(this.peer.dir, { dataDir: `${this.peer.dir}-data` });
    if (this.daemon === null) {
      const repo = this.repo;
      this.clock = new SyncedClock(this.peerClock);
      this.scheduler = new DueScheduler(this.clock);
      const notifier: Notifier = { raise: () => undefined };
      const security: SecurityLog = { event: () => undefined, flush: async () => undefined };
      const bindings: ClaudeBindings = {
        ...plan5Bindings({ testBuild: true }),
        // R5-37: the scripted ring of SIM — every due wake rings the seat with a fixed text; the nonce is kept for the doorbell op.
        wakePolicy: scriptedRing((seatId, _ids, nonce) => {
          const list = this.rings.get(seatId) ?? [];
          list.push(nonce);
          this.rings.set(seatId, list);
          return { text: `cowork: a teammate needs you ref ${nonce}` };   // V-10: the text ends with `ref <nonce>`
        }),
      };
      const daemon = createClaudeDaemon({
        repo, key: repo.key!, endpoint: repo.endpoint!, pluginVersion: PLUGIN_VERSION,
        ports: { clock: this.clock, random: this.random, fs: this.fs, scheduler: this.scheduler, git: engine.core.repo, ipc: realIpc, notifier },
        log: nullLog, security, trace: this.trace, bindings, osLocale: 'en',
        pidAlive: (pid: number) => this.alive.has(pid),
        heartbeatMs: () => this.peerClock.monoMs(),
      });
      this.daemon = daemon;
      this.generation += 1;
      OPEN.add(this);
      await daemon.attach(engine, engine.core);
      const bound = await daemon.listen();
      if (bound !== 'serving') throw new Error(`ClaudePeer ${this.peer.name}: listen returned ${bound}`);
      daemon.ctx.seatLease.grantHuman(SEATS_HUMAN_LEASE_MIN);
      return;
    }
    await this.daemon.attach(engine, engine.core);
  }

  /** The daemon process died (a KilledAt) or the run ended: its server closes and its timers die; the data directory stays. */
  async die(): Promise<void> {
    const d = this.daemon;
    this.daemon = null;
    this.scheduler.stop();
    OPEN.delete(this);
    if (d !== null) await d.close('removal');
  }

  /** <peer>-data, the peer's CLAUDE_PLUGIN_DATA (R5-63 keeps it with a failing seed's artifacts). */
  get dataDir(): string { return this.repo?.dataDir ?? join(`${this.peer.dir}-data`); }
}
