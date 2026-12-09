// src/claude/daemon/txnClose.ts — the TXN close (06 §3.7.3 close, §3.8.2–§3.8.4 trigger (b), CCI-22, CCI-26, CCI-38;
// Task 12). Registers the step txn.close; subscribeTxnClose (the composition) runs closeTxn for every other close.
import { registerStep } from './pipeline.js';
import { shortRead, type DiskSnapshot } from './hookRead.js';
import { sameStat } from '../../ports/fs.js';
import { ABSENT, type Oid } from '../../git/oid.js';
import { deliverLate, k2Hits, k2Outcome, sendEffect, wakeBackstop, within, type K2Hit } from './post.js';
import { C } from '../wire/constants.js';
import type { CarrierItem } from './carriers.js';
import type { Txn, ReleaseWhy } from './leases.js';
import type { EditTrigger } from './editCheckpoints.js';
import type { PostOutcome } from './post.js';
import type { DaemonCtx } from './ctx.js';
import { confirmedInTurn, noteConfirmedInTurn } from './turnConfirmed.js';
import type { Params } from './claudeDaemon.js';
import type { Hunk } from '../../regions/types.js';

export interface TxnCloseResult { attributed: ReadonlyArray<{ path: string; post: DiskSnapshot }>; block: PostOutcome['block']; items: CarrierItem[]; trigger: EditTrigger | null; }

const unify = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');

/** Trigger (b) (06 §3.8.4, glossary §27.1): the close of a Bash or PowerShell TXN by its own call — post, post_failure,
 *  background_return, cap — that attributed at least one change. Monitor, permission_denied and the turn-boundary
 *  closes are never checkpoints. */
const TRIGGER_WHY: ReadonlySet<ReleaseWhy> = new Set<ReleaseWhy>(['post', 'post_failure', 'background_return', 'cap']);

/** The dirty paths of the window: every S_open path (except the ones already dirty at the open: they keep their
 *  pre-window attribution, CCI-22) whose newest snapshot entry no longer names its S_open oid (a snapshot taken
 *  mid-window already saw the change: fix round 1, item 4), has no entry or stat, or whose file's stat moved (a tracked
 *  file gone included); plus the untracked files absent from S_open, listed once. */
async function dirtyPaths(t: Txn, ctx: DaemonCtx): Promise<{ tracked: string[]; created: string[] }> {
  const abs = (p: string): string => `${unify(ctx.repo.root)}/${p}`;
  const entries = ctx.engine.snapshotEntries();
  const tracked: string[] = [];
  for (const p of Object.keys(t.sOpen)) {
    if (t.preDirty?.has(p) === true) continue;
    const e = entries.get(p);
    if (e === undefined || e.oid !== t.sOpen[p] || e.stat === null) { tracked.push(p); continue; }
    let cur;
    try {
      cur = await ctx.ports.fs.lstat(abs(p));
    } catch {
      tracked.push(p);                                                   // undecidable: read it (the safe side)
      continue;
    }
    if (cur === null) { if (t.sOpen[p] !== ABSENT) tracked.push(p); continue; }
    if (!sameStat(e.stat, cur)) tracked.push(p);
  }
  const created: string[] = [];
  for (const p of await ctx.engine.untracked()) if (!Object.hasOwn(t.sOpen, p) && t.preDirty?.has(p) !== true) created.push(p);
  return { tracked, created };
}

/** CCI-22 close: short-reads exactly the stat-dirty paths (and the new untracked ones), keeps the changed ones, sends one
 *  effect signal with all of them and the TXN's tool_use_id (awaited, R-F2-5), attributes them to the seat's open CS
 *  (attributeClosed, 2 loop periods), confirms each LIVE path against the claim view of the TXN's open (K2, CCI-26) and,
 *  in a wake turn, calls the backstop (CCI-38). Never writes the working tree (INV-CCI-NO-REWRITE).
 *  `bound` (fix round 1, item 3): a hook-carried close answers within it (CONFIRM_P95_MS); a confirmation still running
 *  then finishes on its own, its block and items ride the seat's next hook (deliverLate) and its trigger (b) goes to
 *  onCloseTrigger. The confirmation owns the post snapshots until it ends. */
export async function closeTxn(t: Txn, why: ReleaseWhy, ctx: DaemonCtx, bound: number | null = null): Promise<TxnCloseResult> {
  const empty: TxnCloseResult = { attributed: [], block: null, items: [], trigger: null };
  if (why === 'permission_denied') return empty;                         // a denied call wrote nothing
  const { tracked, created } = await dirtyPaths(t, ctx);
  const attributed: Array<{ path: string; post: DiskSnapshot }> = [];
  const owned: DiskSnapshot[] = [];
  let handed = false;                                                     // the snapshots went to the confirmation
  try {
    for (const p of [...tracked, ...created]) {
      const read = await shortRead(ctx.ports.fs, `${unify(ctx.repo.root)}/${p}`);
      if (read.kind === 'unreadable') continue;
      const post = await ctx.reads.take(p, read);
      owned.push(post);
      const before = Object.hasOwn(t.sOpen, p) ? t.sOpen[p]! : ABSENT;
      if (post.oid === before && post.oid !== ABSENT) continue;           // touched, not changed
      if (post.oid === ABSENT && before === ABSENT && read.kind === 'missing') continue;
      attributed.push({ path: p, post });
    }
    if (attributed.length === 0) return empty;
    handed = true;
    const job = (async (): Promise<TxnCloseResult> => {
      try {
        return await confirmClose(t, why, ctx, attributed);
      } finally {
        for (const s of owned) await ctx.reads.release(s);
      }
    })();
    if (bound === null) return await job;
    const got = await within(ctx, job, bound);
    if (got.done) return got.v;
    job.then((late) => {
      deliverLate(ctx, t.seatId, late);
      if (late.trigger !== null) for (const cb of [...triggerSubs]) cb(late.trigger);
    }, (e: unknown) => {
      ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where: 'txn.close.confirm', error: e instanceof Error ? e.name : 'unknown' });
    });
    return { attributed, block: null, items: [], trigger: null };
  } finally {
    if (!handed) for (const s of owned) await ctx.reads.release(s);
  }
}

/** The confirmation half of a close: the effect signal → openCsOf → attributeClosed → per-path seatEffect → K2 → the
 *  wake-turn backstop → trigger (b). */
async function confirmClose(t: Txn, why: ReleaseWhy, ctx: DaemonCtx, attributed: ReadonlyArray<{ path: string; post: DiskSnapshot }>): Promise<TxnCloseResult> {
  const seatId = t.seatId;
  const paths = attributed.map((a) => a.path);
  const origin = ctx.turns.originOf(seatId);
  await sendEffect(ctx, { kind: 'effect', seat: seatId, agent: t.agentId, toolUseId: t.toolUseId, paths, turnOrigin: origin });
  const csId = ctx.engine.openCsOf(seatId, t.agentId);
  ctx.windows.attributeClosed({ ...t, csId }, paths, ctx.ports.clock.monoMs() + 2 * ctx.engine.loopPeriodMs());
  if (csId === null) return { attributed, block: null, items: [], trigger: null };
  const seat = ctx.seats.bySeatId(seatId);
  let block: PostOutcome['block'] = null;
  const items: CarrierItem[] = [];
  const hits: K2Hit[] = [];
  const changes: Array<{ path: string; hunks: readonly Hunk[]; post: DiskSnapshot }> = [];
  for (const a of attributed) {
    if (ctx.engine.scopeOf(a.path, a.post.size).cls !== 'LIVE') continue;   // new-file fix round 1: a new path by its size (U10)
    const before = Object.hasOwn(t.sOpen, a.path) ? t.sOpen[a.path]! : ABSENT;
    const res = await ctx.bindings.regions.seatEffect({ seat: seatId, agent: t.agentId ?? '', csId, path: a.path, pre: before === ABSENT ? 'ABSENT' : before as Oid,
      post: a.post.oid === ABSENT ? 'ABSENT' : { kind: 'disk', path: a.path, oid: a.post.oid as Oid },
      turn: { origin, firstConfirmedInTurn: seat === null ? new Set<string>() : confirmedInTurn(ctx, seat) }, ...(t.view !== null ? { viewAtOpen: t.view } : {}) });
    if (seat !== null) noteConfirmedInTurn(ctx, seat, res.drafts.map((d) => d.claimId));   // Task 11 fix round 1 (R1-111)
    hits.push(...k2Hits(ctx, seatId, a.path, res, t.view));
    changes.push({ path: a.path, hunks: res.hunksInBase, post: a.post });
  }
  if (seat !== null) {
    const k2 = await k2Outcome(ctx, seat, t.agentId, t.toolUseId, csId, t.view, hits, new Map(attributed.map((a) => [a.path, a.post])), true);
    block = k2.block;
    items.push(...k2.items);
    if (seat.turn.origin === 'wake' || origin === 'wake') items.push(...await wakeBackstop(ctx, seatId, csId, changes, 'txn'));
  }
  const trigger: EditTrigger | null = TRIGGER_WHY.has(why) && (t.tool === 'Bash' || t.tool === 'PowerShell')
    ? { seatId, agentId: t.agentId, csId, source: 'txn_close', toolUseId: t.toolUseId, paths, known: new Map(attributed.map((a) => [a.path, a.post])) }
    : null;
  return { attributed, block, items, trigger };
}

/** A12-1: trigger (b) of a hookless close (cap, background return), delivered to EditCheckpoints.onTrigger; hook-carried
 *  closes set HookRequest.trigger instead. Process-wide (a trigger names its seat); Task 13 subscribes. */
const triggerSubs = new Set<(t: EditTrigger) => void>();
export function onCloseTrigger(cb: (t: EditTrigger) => void): () => void {
  triggerSubs.add(cb);
  return () => { triggerSubs.delete(cb); };
}

/** The TXN ids whose close the txn.close step carries itself (a hook to reply to); the onTxnClosed subscription skips them. */
const HOOK_CARRIED = new WeakMap<DaemonCtx, Set<string>>();
function carried(ctx: DaemonCtx): Set<string> {
  let s = HOOK_CARRIED.get(ctx);
  if (s === undefined) {
    s = new Set();
    HOOK_CARRIED.set(ctx, s);
  }
  return s;
}

/** The composition's one subscription (claudeDaemon.ts): every TXN close no hook carries (cap, background return, new
 *  turn, Stop, StopFailure, SessionEnd, seat end) runs closeTxn; its K2 block and items ride the seat's next hook
 *  (EventStore, mandatory HELD_CS) and its trigger (b) goes to onCloseTrigger. */
export function subscribeTxnClose(ctx: DaemonCtx): () => void {
  return ctx.leases.onTxnClosed(async (t, why) => {
    if (carried(ctx).delete(t.toolUseId)) return;
    const out = await closeTxn(t, why, ctx);
    deliverLate(ctx, t.seatId, out);
    if (out.trigger !== null) for (const cb of [...triggerSubs]) cb(out.trigger);
  });
}

/** txn.close: the Post / PostFailure / PermissionDenied of a TXN's own tool_use_id releases it through
 *  LeaseTable.release (why post, background_return, post_failure, permission_denied) and runs closeTxn before the
 *  reply; its block (K2) and items join the reply, its trigger is HookRequest.trigger (Task 13). */
registerStep('txn.close', async (r, d, ctx) => {
  const p = r.frame.payload;
  if (p.event !== 'PostToolUse' && p.event !== 'PostToolUseFailure' && p.event !== 'PermissionDenied') return;
  const t = ctx.leases.txn(p.tool_use_id);
  if (t === null) return;
  const why: ReleaseWhy = p.event === 'PostToolUse' ? (t.background ? 'background_return' : 'post') : p.event === 'PostToolUseFailure' ? 'post_failure' : 'permission_denied';
  carried(ctx).add(t.toolUseId);
  ctx.leases.release(t.toolUseId, why);
  carried(ctx).delete(t.toolUseId);
  const out = await closeTxn(t, why, ctx, C.CONFIRM_P95_MS);
  if (out.block !== null && d.block === null) d.block = out.block;
  d.items.push(...out.items);
  if (out.trigger !== null) r.trigger = out.trigger;
});

export type { Params };
