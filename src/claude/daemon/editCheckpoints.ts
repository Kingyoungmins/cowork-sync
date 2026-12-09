// src/claude/daemon/editCheckpoints.ts — the edit-checkpoint coordinator (CCI-56, 06 §3.8.4, glossary §27.1, §29.8,
// R5-20…R5-22; Plan 5 Task 13). At every edit checkpoint trigger (the `checkpoint.trigger` step after post.edit,
// txn.close and lease.release, or a hookless TXN close through onCloseTrigger) it counts the CS's edit_n, evaluates the
// skip predicates in 06 §3.8.4's order (paused, 1 pinned, 2 shadow, 3 shrink, 6 batch, 4 slow_read), takes the
// candidate's content identity within the 150 ms bound and queues the candidate per CS: at most one in flight (its
// checkpoint signal sent to the engine) and one waiting (a newer trigger replaces it). Plan 3's engine settles the
// in-flight candidate (Engine.onCandidateSettled) and reports every closing, green or tool capture
// (Engine.onCaptureTaken), which resolves awaitCapture. No outcome writes a code, an event, a carrier item, an outbox
// draft or a log line (06 §3.14.4); last_check lives in Plan 3's memory-only store (X-05).
//
// The trigger's `known` snapshots are borrowed (Task 12 carry): post.edit's live while the view blob holds them and
// closeTxn's are released when its confirmation ends, possibly before this runs. Only their `oid` and `size` are read —
// readonly fields DiskSnapshots never clears at release — and they are copied at onTrigger's first synchronous step,
// so neither a later release nor the caller's map matters; no byte is ever read from them.
import type { SkipReason } from '../../holds/lastCheck.js';   // declared in src/holds/lastCheck.ts; re-exported here
import type { LastCheckStore } from '../../holds/lastCheck.js';
import { shadowCsIds } from '../../holds/changesets.js';
import { isTerminal, type HoldRecord } from '../../holds/record.js';
import type { CaptureExpect, CsSignal } from '../../holds/signals.js';
import type { OidOrAbsent } from '../../git/oid.js';
import { emptyOrShrunk, type DiskSnapshot } from './hookRead.js';
import { captureIdentity } from './signals.js';
import { onCloseTrigger } from './txnClose.js';
import { registerStep } from './pipeline.js';
import { C } from '../wire/constants.js';
import type { Engine } from '../../engine/loop.js';
import type { DaemonCtx, HookRequest } from './ctx.js';

export type { SkipReason } from '../../holds/lastCheck.js';

/** A12-1 (Task 12 fills it from PostOutcome.trigger / TxnCloseResult.trigger). `pre` (additive, Task 13): the edited
 *  paths' pre-images for skip 3 (post.edit's; a TXN close has none, so only a 0-byte post-image is shrunk there). */
export interface EditTrigger {
  seatId: string; agentId: string | null; csId: string; source: 'edit_post' | 'txn_close'; toolUseId: string; paths: readonly string[];
  known: ReadonlyMap<string, DiskSnapshot>; pre?: ReadonlyMap<string, DiskSnapshot | null>;
}

export type TriggerOutcome = 'queued' | { skipped: SkipReason | 'pinned' | 'shadow' | 'paused' };
/** captureIdentity's signature (a test double replaces it). */
export type IdentityFn = (seatId: string, csPaths: readonly string[], known: ReadonlyMap<string, DiskSnapshot>, ctx: DaemonCtx, budgetMs: number) => Promise<Readonly<Record<string, OidOrAbsent>> | null>;

/** Fix round 1: how long an in-flight candidate holds its CS's queue without a settle before it is taken as lost. Far above any
 *  settle the engine gives (the 300 ms quiet period, one loop slot, the edit check's own bound and a stalled check). */
export const IN_FLIGHT_LOST_MS = 30_000;

interface Cand { candSeq: number; editN: number; signal: Extract<CsSignal, { kind: 'checkpoint' }>; sentMono: number | null; }
interface Queue { editN: number; inFlight: Cand | null; waiting: Cand | null; }
interface Waiter { csId: string; candSeq: number; done: (v: true | 'late') => void; }

export class EditCheckpoints {
  private readonly queues = new Map<string, Queue>();
  private readonly waiters = new Set<Waiter>();
  private readonly identity: IdentityFn;
  private store: LastCheckStore | null = null;
  /** Fix round 1: the engine's ChangeSets, for the apply generation a trigger takes (skip 5). */
  private cs: { applyGens(paths: readonly string[]): Record<string, number> } | null = null;
  private unsubs: Array<() => void> = [];

  /** A13-11: built with the rest of DaemonCtx before the Engine exists; the Engine arrives through attachEngine. */
  constructor(private readonly ctx: DaemonCtx, opts: { identity?: IdentityFn } = {}) {
    this.identity = opts.identity ?? captureIdentity;
  }

  /** 06 §3.8.4 flow steps 1 and 3 at one trigger. Resolves without waiting for Engine.signal or any edit check (R5-24). */
  async onTrigger(t: EditTrigger, budgetMs: number): Promise<TriggerOutcome> {
    // The borrowed snapshots: copied now, before any await (oid and size only).
    const known = new Map<string, DiskSnapshot>([...t.known].map(([p, s]) => [p, s]));
    const pre = new Map<string, DiskSnapshot | null>(t.pre === undefined ? [] : [...t.pre]);
    const q = this.queueOf(t.csId);
    const editN = (q.editN += 1);
    const candSeq = this.ctx.signals.nextCandSeq(t.csId);
    const skip = this.skipNow(t, known, pre);
    if (skip !== null) return this.skipped(t, editN, skip);
    const paths = [...new Set([...this.csPathsOf(t.csId), ...t.paths])].sort();
    // Fix round 1: the apply generation at the trigger, before the identity wait: an apply meanwhile is skip 5 (base_moved), not 4.
    const aGen = this.cs?.applyGens(paths) ?? null;
    let expect: Readonly<Record<string, OidOrAbsent>> | null;
    try {
      expect = await this.identity(t.seatId, paths, known, this.ctx, budgetMs);
    } catch {
      expect = null;
    }
    if (expect === null) return this.skipped(t, editN, 'slow_read');
    this.store?.noteCandidate(t.csId, candSeq, editN);
    const signal: Cand['signal'] = { kind: 'checkpoint', seat: t.seatId, source: 'edit', candSeq, paths, expect: { ...expect } as CaptureExpect, ...(aGen !== null ? { aGen } : {}) };
    const c: Cand = { candSeq, editN, signal, sentMono: null };
    this.emit(t, editN, candSeq, 'candidate');
    if (q.inFlight === null || this.lost(q.inFlight)) this.send(q, c);
    else q.waiting = c;                                        // a newer trigger replaces the waiting one, never the one in flight
    return 'queued';
  }

  /** Engine.onCandidateSettled: the in-flight candidate ended; the drop reasons map to last_check skips (pass, fail and
   *  incomplete are Plan 3's own writes); ('dropped', null) — the CS closed or its group is held — drops the queue. */
  settled(csId: string, candSeq: number, outcome: 'pass' | 'fail' | 'incomplete' | 'dropped', why: 'expect' | 'base_moved' | null): void {
    const q = this.queues.get(csId);
    if (outcome === 'dropped' && why !== null) this.store?.recordFor(csId, candSeq, { kind: 'skipped', skip: why === 'expect' ? 'slow_read' : 'base_moved', more: 0 });
    if (q === undefined) return;
    if (outcome === 'dropped' && why === null) {
      q.inFlight = null;
      q.waiting = null;
      return;
    }
    if (q.inFlight?.candSeq !== candSeq) return;
    q.inFlight = null;
    const next = q.waiting;
    q.waiting = null;
    if (next !== null) this.send(q, next);
  }

  queueState(csId: string): { editN: number; inFlight: number | null; waiting: number | null } {
    const q = this.queues.get(csId);
    return { editN: q?.editN ?? 0, inFlight: q?.inFlight?.candSeq ?? null, waiting: q?.waiting?.candSeq ?? null };
  }

  /** A13-11 (R5-55): called by ClaudeDaemon.attach; subscribes engine.onCandidateSettled → settled, engine.onCaptureTaken
   *  → the awaitCapture waiters, and the hookless TXN closes (onCloseTrigger, A13-10) of this daemon's seats. */
  attachEngine(engine: Engine): void {
    for (const u of this.unsubs) u();
    this.store = engine.core.cs.lastCheck;
    this.cs = engine.core.cs;
    // Fix round 1: a (re)attached engine — a start or a restart — holds none of the candidates sent before it; every queue goes
    // (edit_n stays, R5-22).
    for (const q of this.queues.values()) {
      q.inFlight = null;
      q.waiting = null;
    }
    this.unsubs = [
      engine.onCandidateSettled((cs, n, o, why) => this.settled(cs, n, o, why)),
      engine.onCaptureTaken((cs, n, late) => this.taken(cs, n, late)),
      onCloseTrigger((t) => {
        if (this.ctx.seats.bySeatId(t.seatId) === null) return;   // the registry is process-wide; a trigger names its seat
        void this.onTrigger(t, C.CANDIDATE_BOUND_MS).catch(() => undefined);
      }),
    ];
  }

  /** A13-11: true when the engine reports csId's capture of candSeq on time, 'late' when it reports it late or not
   *  within waitMs. */
  awaitCapture(csId: string, candSeq: number, waitMs: number): Promise<true | 'late'> {
    return new Promise((resolve) => {
      let open = true;
      const timer = new AbortController();
      const w: Waiter = {
        csId, candSeq,
        done: (v) => {
          if (!open) return;
          open = false;
          this.waiters.delete(w);
          timer.abort();                                         // fix round 1: the capture came first, so the timer goes
          resolve(v);
        },
      };
      this.waiters.add(w);
      void this.ctx.ports.clock.sleep(waitMs, timer.signal).then(() => w.done('late'), () => undefined);
    });
  }

  // ---- private ----------------------------------------------------------------------------------------------------------

  private taken(csId: string, candSeq: number, late: boolean): void {
    for (const w of [...this.waiters]) if (w.csId === csId && w.candSeq === candSeq) w.done(late ? 'late' : true);
  }

  /** Fix round 1: an in-flight candidate unsettled for IN_FLIGHT_LOST_MS is taken as lost (a rejected send, a lost state update,
   *  a signal another CS took); its late settle, if any, names an older cand_seq and is ignored. */
  private lost(c: Cand): boolean {
    return c.sentMono !== null && this.ctx.ports.clock.monoMs() - c.sentMono >= IN_FLIGHT_LOST_MS;
  }

  private queueOf(csId: string): Queue {
    let q = this.queues.get(csId);
    if (q === undefined) {
      q = { editN: 0, inFlight: null, waiting: null };
      this.queues.set(csId, q);
    }
    return q;
  }

  private send(q: Queue, c: Cand): void {
    q.inFlight = c;
    q.waiting = null;
    c.sentMono = this.ctx.ports.clock.monoMs();
    void this.ctx.signals.send(c.signal);                      // never awaited: the edit check never sits on a reply path
  }

  private csPathsOf(csId: string): readonly string[] {
    try {
      return this.ctx.engine.csPaths(csId);
    } catch {
      return [];
    }
  }

  /** 06 §3.8.4 skips in order: paused, 1 pinned, 2 shadow, 3 shrink, 6 batch (4 slow_read is the identity's; 5 the settle's). */
  private skipNow(t: EditTrigger, known: ReadonlyMap<string, DiskSnapshot>, pre: ReadonlyMap<string, DiskSnapshot | null>): SkipReason | 'pinned' | 'shadow' | 'paused' | null {
    const seat = this.ctx.seats.bySeatId(t.seatId);
    if (seat !== null && seat.flags.has('PAUSED')) return 'paused';
    let records: readonly HoldRecord[] = [];
    try {
      records = this.ctx.engine.registry().nonTerminal();
    } catch {
      records = [];
    }
    const pinned = records.some((r) => r.kind === 'PIN' && r.residence === 'ON_DISK' && !isTerminal(r) && r.guards.length > 0 && r.cs_ids.includes(t.csId));
    if (pinned) return 'pinned';
    if (shadowCsIds({ nonTerminal: () => records }).has(t.csId)) return 'shadow';
    for (const e of this.ctx.items.forTurn(t.seatId)) {
      if (e.kind !== 'denied') continue;
      let cs: string | null = null;
      try {
        cs = this.ctx.engine.openCsOf(t.seatId, e.agentId);
      } catch {
        cs = null;
      }
      if (cs === t.csId) return 'shadow';
    }
    for (const p of t.paths) {
      const post = known.get(p);
      if (post !== undefined && emptyOrShrunk(pre.get(p) ?? null, post)) return 'shrink';
    }
    if (this.ctx.leases.openFor(t.seatId).inflight > 0 || this.ctx.leases.txnOpen()) return 'batch';
    return null;
  }

  private skipped(t: EditTrigger, editN: number, why: SkipReason | 'pinned' | 'shadow' | 'paused'): TriggerOutcome {
    if (why === 'shrink' || why === 'slow_read' || why === 'batch' || why === 'base_moved') this.store?.record(t.csId, { edit_n: editN, kind: 'skipped', skip: why, more: 0 });
    this.emit(t, editN, null, why);
    return { skipped: why };
  }

  private emit(t: EditTrigger, editN: number, candSeq: number | null, outcome: 'candidate' | SkipReason | 'pinned' | 'shadow' | 'paused'): void {
    let peer = '';
    try {
      peer = this.ctx.engine.peer();
    } catch {
      peer = '';
    }
    this.ctx.trace.emit({ kind: 'edit_trigger', peer, seat: t.seatId, cs: t.csId, editN, candSeq, outcome });
  }
}

/** checkpoint.trigger (PostToolUse, and PostToolUseFailure per A13-9): HookRequest.trigger, set by post.edit or
 *  txn.close, goes to EditCheckpoints.onTrigger before the reply (the identity wait is bounded by CANDIDATE_BOUND_MS);
 *  the check itself runs after the reply. A step never throws. */
registerStep('checkpoint.trigger', async (r: HookRequest, _d, ctx: DaemonCtx): Promise<void> => {
  const t = r.trigger;
  if (t === null) return;
  try {
    await ctx.checkpoints.onTrigger(t, C.CANDIDATE_BOUND_MS);
  } catch {
    // a coordinator failure skips this checkpoint; the next one or the closing capture covers the edit
  }
});
