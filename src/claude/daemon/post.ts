// src/claude/daemon/post.ts — PostToolUse handling (06 §3.8.1–§3.8.2a, §3.13, CCI-21, CCI-25, CCI-26, CCI-43, F05
// prerequisites; R5-08, R5-31, R5-50; Task 12). Registers the steps post.edit and post.read.
//
// Per-daemon state (the held-range overlay, the K2 detector, the records-told sets, the late-slot queue, the human-edit
// observer) lives in one PostState per DaemonCtx (postState), so two daemons in one process (the seat harness, SIM)
// keep their own, as with signals.ts's idle timers.
import { C } from '../wire/constants.js';
import { registerStep } from './pipeline.js';
import { shortRead, emptyOrShrunk, normalizedEqual, type DiskSnapshot, type ShortRead } from './hookRead.js';
import { hashRouteBStdin } from '../../data/blobRoutes.js';
import { lineArray } from '../../regions/lines.js';
import { pinCs } from '../../holds/changesets.js';
import { reasonKey } from '../../holds/record.js';
import { ABSENT, type Oid, type OidOrAbsent } from '../../git/oid.js';
import type { CarrierItem } from './carriers.js';
import type { SlotExtraPort } from './carriers.js';
import type { EditTrigger } from './editCheckpoints.js';
import type { DaemonCtx, HookRequest } from './ctx.js';
import { confirmedInTurn, noteConfirmedInTurn } from './turnConfirmed.js';
import type { InflightLease } from './leases.js';
import type { Seat } from './seats.js';
import type { CsSignal } from '../../holds/signals.js';
import type { Hunk } from '../../regions/types.js';
import type { BlobRefCopy, ClaimViewCopy, ConfirmResultCopy, DiskSnapshotIdCopy, Params, ViewClaimCopy } from './claudeDaemon.js';

type Rows = readonly [number, number];

/** 06 §2 view blob: per (seat, path); never leaves the daemon. Each set hands over one DiskSnapshot reference, which the
 *  view keeps until it is replaced or cleared (then `drop` returns it; the composition passes DiskSnapshots.release). */
export class ViewBlobs {
  private readonly bySeat = new Map<string, Map<string, DiskSnapshot>>();
  constructor(private readonly drop: (s: DiskSnapshot) => Promise<void> | void = () => undefined) { }

  set(seatId: string, path: string, s: DiskSnapshot): void {
    let per = this.bySeat.get(seatId);
    if (per === undefined) {
      per = new Map();
      this.bySeat.set(seatId, per);
    }
    const old = per.get(path);
    per.set(path, s);
    if (old !== undefined) this.release(old);
  }

  get(seatId: string, path: string): DiskSnapshot | null {
    return this.bySeat.get(seatId)?.get(path) ?? null;
  }

  /** Additive (ENOENT Read): the seat's view blob of the path is cleared. */
  clear(seatId: string, path: string): void {
    const per = this.bySeat.get(seatId);
    const old = per?.get(path);
    if (per === undefined || old === undefined) return;
    per.delete(path);
    if (per.size === 0) this.bySeat.delete(seatId);
    this.release(old);
  }

  clearSeat(seatId: string): void {
    const per = this.bySeat.get(seatId);
    if (per === undefined) return;
    this.bySeat.delete(seatId);
    for (const s of per.values()) this.release(s);
  }

  private release(s: DiskSnapshot): void {
    try {
      void Promise.resolve(this.drop(s)).catch(() => undefined);
    } catch { /* a stale snapshot: nothing to return */ }
  }
}

/** CCI-21, CCI-43 item 1: full reads and ranged reads with their ranges (± ATTRIB_RANGE_SLACK_LINES overlap); memory
 *  only (which files a seat reads never leaves the daemon, 06 §3.13 item 7 (g)). */
export class ReadSets {
  private readonly full = new Map<string, Map<string, number>>();            // seat → path → the read's mono
  private readonly ranges = new Map<string, Map<string, Rows[]>>();          // seat → path → recorded ranges
  private readonly applyInto = new Map<string, number>();                    // seat → the newest apply into its read set
  /** The composition passes the daemon clock; a test double without one stamps 0. */
  constructor(private readonly now: () => number = () => 0) { }

  recordFull(seatId: string, path: string): void {
    perSeat(this.full, seatId).set(path, this.now());
  }

  recordRange(seatId: string, path: string, rows: Rows): void {
    const per = perSeat(this.ranges, seatId);
    const list = per.get(path) ?? [];
    if (!list.some((r) => r[0] === rows[0] && r[1] === rows[1])) list.push([rows[0], rows[1]]);
    if (list.length > 64) list.shift();                                      // bounded per (seat, path)
    per.set(path, list);
  }

  fullReadSet(seatId: string, sinceMono?: number): ReadonlySet<string> {
    const out = new Set<string>();
    for (const [p, at] of this.full.get(seatId) ?? []) if (sinceMono === undefined || at >= sinceMono) out.add(p);
    return out;
  }

  /** A full read of the path, or a recorded range within ATTRIB_RANGE_SLACK_LINES of `rows` (closed intervals). */
  overlaps(seatId: string, path: string, rows: Rows): boolean {
    if (this.full.get(seatId)?.has(path) === true) return true;
    const slack = C.ATTRIB_RANGE_SLACK_LINES;
    return (this.ranges.get(seatId)?.get(path) ?? []).some((r) => rows[0] <= r[1] + slack && rows[1] >= r[0] - slack);
  }

  /** Whether the seat read the path at all (full or ranged). */
  has(seatId: string, path: string): boolean {
    return this.full.get(seatId)?.has(path) === true || this.ranges.get(seatId)?.has(path) === true;
  }

  lastApplyInto(seatId: string): number | null {
    return this.applyInto.get(seatId) ?? null;
  }

  /** An apply wrote these paths: every seat that read one of them gets the apply instant (F14 lastApplyIntoReadSetMono). */
  noteApplied(paths: readonly string[]): void {
    const now = this.now();
    const seats = new Set([...this.full.keys(), ...this.ranges.keys()]);
    for (const s of seats) if (paths.some((p) => this.has(s, p))) this.applyInto.set(s, now);
  }

  clearSeat(seatId: string): void {
    this.full.delete(seatId);
    this.ranges.delete(seatId);
    this.applyInto.delete(seatId);
  }
}

function perSeat<V>(m: Map<string, Map<string, V>>, seatId: string): Map<string, V> {
  let per = m.get(seatId);
  if (per === undefined) {
    per = new Map();
    m.set(seatId, per);
  }
  return per;
}

export interface PostOutcome { block: { code: 'HELD_CS'; params: Params } | null; items: CarrierItem[]; trigger: EditTrigger | null; effects: ReadonlyArray<{ path: string }>; }

const NONE: PostOutcome = Object.freeze({ block: null, items: [], trigger: null, effects: [] }) as PostOutcome;
const none = (): PostOutcome => ({ block: null, items: [], trigger: null, effects: [] });

const EDIT_TOOLS: ReadonlySet<string> = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const unify = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');
const absOf = (ctx: DaemonCtx, path: string): string => `${unify(ctx.repo.root)}/${path}`;
const labelText = (l: { simple: string } | null | undefined): string => (l === null || l === undefined ? '?' : l.simple);
const errName = (e: unknown): string => (e instanceof Error ? e.name : 'unknown');

/** A12-3 (R5-31): held ranges refreshed after every PostToolUse on a path; get returns null when base ≠ materialized
 *  (the next materialization replaced the overlay); memory only. */
export class HeldRangeOverlay {
  private readonly m = new Map<string, { ranges: ReadonlyArray<Rows>; base: OidOrAbsent }>();
  set(path: string, ranges: ReadonlyArray<Rows>, base: OidOrAbsent): void { this.m.set(path, { ranges, base }); }
  get(path: string, materialized: OidOrAbsent | null): ReadonlyArray<Rows> | null {
    const e = this.m.get(path);
    if (e === undefined) return null;
    if (materialized === null || e.base !== materialized) {
      this.m.delete(path);
      return null;
    }
    return e.ranges;
  }
  clear(path: string): void { this.m.delete(path); }
}

/** One foreign HELD claim of the fold recorded at the Pre / TXN open that a confirmed hunk touches (K2, glossary §10). */
export interface K2Hit { path: string; claimId: string; holder: string; label: string; }

/** A12-9 (K2, CCI-26, record first): the whole CS's LIVE post-images go into one PIN with guard `claim:<id>` before the
 *  reply; repeats on the same (seat, claim) join the record (same id, no new request or notice). */
export class K2Detector {
  constructor(private readonly ctx: DaemonCtx) { }

  async check(seat: Seat, agentId: string | null, csId: string, _view: ClaimViewCopy | null, hits: ReadonlyArray<K2Hit>,
    posts: ReadonlyMap<string, DiskSnapshot>): Promise<{ holdId: string; joined: boolean; localOnly: boolean } | null> {
    if (hits.length === 0) return null;
    const ctx = this.ctx;
    const seatId = seat.seatId ?? '';
    const reg = ctx.engine.registry();
    const claimIds = [...new Set(hits.map((h) => h.claimId))];
    const joinOf = (): string | null => {
      for (const r of reg.nonTerminal()) {
        if (r.kind !== 'PIN' || !r.cs_ids.includes(csId)) continue;
        if (r.guards.some((g) => claimIds.some((c) => g.name === `claim:${c}`))) return r.id;
      }
      return null;
    };
    const known = joinOf();
    if (known !== null) return { holdId: known, joined: true, localOnly: reg.get(known)?.local_only === true };
    const live = livePathsOf(ctx, csId, posts);
    const { h1, failed } = await recordBlobs(ctx, live, posts);
    // HLD-03 / DAT-18 / 06 §3.8.2 step 1 (fix round 1): a required-filter failure is born under guard filter-failure
    // (record.ts: local_only from the first commit) with no h1 for the failed paths; the claim guards join it next.
    const n = pinCs(failed.length > 0 ? 'filter-failure' : `claim:${claimIds[0]!}`, [csId], live, ctx.engine.A(), h1, seatId, 'pending_leftover');
    if ('h1' in n.blobs) for (const p of failed) delete (n.blobs.h1 as Record<string, OidOrAbsent>)[p];
    const out = await reg.holdOutcome(n);
    for (const c of failed.length > 0 ? claimIds : claimIds.slice(1)) {
      const rec = reg.get(out.id);
      if (rec !== undefined && !rec.guards.some((g) => g.name === `claim:${c}`)) await reg.addGuard(out.id, `claim:${c}`);
    }
    postState(ctx).told.first(out.id);                                    // told by the block itself, never again as OWN_CHANGE_HELD
    if (out.created) ctx.items.record(seatId, agentId, 'held', out.id);
    return { holdId: out.id, joined: !out.created, localOnly: reg.get(out.id)?.local_only === true };
  }
}

/** The CS's LIVE paths (glossary §9: only LIVE paths enter a record): the CS table's paths plus the ones in hand. */
function livePathsOf(ctx: DaemonCtx, csId: string, posts: ReadonlyMap<string, unknown>): string[] {
  const all = new Set<string>([...ctx.engine.csPaths(csId), ...posts.keys()]);
  // New-file fix round 1: a new path is classed with the size of its post-image in hand (U10), and a pending one never enters a record.
  return [...all].filter((p) => ctx.engine.scopeOf(p, (posts.get(p) as { size?: number } | undefined)?.size).cls === 'LIVE').sort();
}

/** Record blobs through the pinned clean path only (hashRouteBStdin with --path, write true; L-OBJ-WRITE): the post-image
 *  in hand, else one short read of the disk. A missing file is ABSENT. A required-filter failure (fix round 1; HLD-03,
 *  DAT-18, 06 §3.8.2 step 1, INV-SECRET) gives that path no h1 at all: it is listed in `failed`, and nothing is hashed
 *  for it without --path or with --no-filters, so neither secret nor plain bytes reach an object. */
async function recordBlobs(ctx: DaemonCtx, paths: readonly string[], posts: ReadonlyMap<string, DiskSnapshot>): Promise<{ h1: Record<string, OidOrAbsent>; failed: string[] }> {
  const h1: Record<string, OidOrAbsent> = {};
  const failed: string[] = [];
  for (const p of paths) {
    const r = await recordBlobOf(ctx, p, posts.get(p) ?? null);
    if (r === null) failed.push(p);
    else h1[p] = r;
  }
  return { h1, failed };
}

/** One record blob, or null on a required-filter failure (the path gets no h1 and the record guard filter-failure). */
async function recordBlobOf(ctx: DaemonCtx, path: string, post: DiskSnapshot | null): Promise<OidOrAbsent | null> {
  let bytes: Buffer | null;
  if (post !== null) bytes = post.oid === ABSENT && post.bytes === null && post.spill === null ? null : await ctx.reads.bytesOf(post);
  else {
    const r = await shortRead(ctx.ports.fs, absOf(ctx, path));
    bytes = r.kind === 'ok' || r.kind === 'unstable' ? r.bytes : null;
  }
  if (bytes === null) return ABSENT;
  const oid = await hashRouteBStdin(ctx.ports.git, bytes, path, true);
  return typeof oid === 'string' ? oid : null;
}

/** A12-10 (HLD-22, HLD-23): what a seat was told once (a record from its own change) and the PIN context lines, once per
 *  (seat, path, turn). */
export class RecordsTold {
  private readonly told = new Set<string>();
  private readonly pinContext = new Set<string>();
  first(holdId: string): boolean {
    if (this.told.has(holdId)) return false;
    this.told.add(holdId);
    return true;
  }
  firstPinContext(seatId: string, path: string, turnKey: string): boolean {
    const k = `${seatId}\u0000${path}\u0000${turnKey}`;
    if (this.pinContext.has(k)) return false;
    this.pinContext.add(k);
    if (this.pinContext.size > 4_096) this.pinContext.delete(this.pinContext.values().next().value as string);
    return true;
  }
}

const SEAT_ID = /^[0-9a-f]{32}$/;
const seatSegment = (s: string): string | null => {
  const i = s.indexOf('/');
  const seg = i < 0 ? s : s.slice(0, i);
  return SEAT_ID.test(seg) ? seg : null;
};

/** After every engine iteration (the status observer): every non-terminal record created from a live seat's own change
 *  (origin or a cs_id names the seat) → OWN_CHANGE_HELD {rid, path, reason} once and TurnItems 'recorded'; a PIN instead
 *  tells HOLD_PIN_CONTEXT {path, rid, reason} once per (seat, path, turn) (BL3-06, HLD-22, HLD-23). Plan 5 never emits
 *  HOLD_NOT_SHARED (plan note; flagged). */
export function scanRecords(ctx: DaemonCtx, told: RecordsTold): void {
  const reg = ctx.engine.registry();
  for (const r of reg.nonTerminal()) {
    const seatId = seatSegment(r.origin) ?? r.cs_ids.map(seatSegment).find((s): s is string => s !== null) ?? null;
    if (seatId === null) continue;
    const seat = ctx.seats.bySeatId(seatId);
    if (seat === null || seat.ended) continue;
    const reason = reasonKey(r, (id) => reg.get(id)) ?? null;
    if (r.kind === 'PIN') {
      const turnKey = seat.turn.promptId ?? '';
      for (const path of r.paths) {
        if (!told.firstPinContext(seatId, path, turnKey)) continue;
        ctx.events.add(seatId, { code: 'HOLD_PIN_CONTEXT', params: { path, rid: r.id, reason }, family: 'held', mandatory: false, slot: 'context' });
      }
      continue;
    }
    const path = r.paths[0];
    if (path === undefined || !told.first(r.id)) continue;
    ctx.events.add(seatId, { code: 'OWN_CHANGE_HELD', params: { rid: r.id, path, reason }, family: 'held', mandatory: false, slot: 'context' });
    ctx.items.record(seatId, null, 'recorded', r.id);
  }
}

/** A12-11 (R2-D4, 06 §3.13 item 4): a human-class change on this PC inside a HELD region claimed by a seat of this same
 *  peer is told to that seat (HUMAN_EDIT_OWN_CLAIM {label, a, b}) at its next hook, never raised as K5 (no breach event is
 *  drafted). Contract change (Task 12): observe takes the human-class deltas {path, rows}; their source is the engine's
 *  human-CS subscription, which is Task 16's (claudeDaemon.ts: "The fold-step and human-CS subscriptions are Task 16's"). */
export class HumanEdits {
  private readonly told = new Set<string>();
  constructor(private readonly ctx: DaemonCtx) { }
  async observe(deltas: ReadonlyArray<{ path: string; rows: Rows }> = []): Promise<void> {
    if (deltas.length === 0) return;
    const ctx = this.ctx;
    const peer = ctx.engine.peer();
    for (const s of ctx.seats.seats()) {
      if (s.activity === 'ENDED' || s.seat_id === '') continue;
      for (const c of ctx.bindings.regions.claimViewOf({ peer, seat: s.seat_id })) {
        if (c.holder.peer !== peer || c.holder.seat !== s.seat_id) continue;
        if ((c.source as { kind?: unknown } | null)?.kind !== 'folded') continue;
        const rows = claimRows(c);
        for (const d of deltas) {
          if (d.path !== c.path) continue;
          const hit = rows.some((r) => d.rows[0] <= r[1] && d.rows[1] >= r[0]);
          if (!hit) continue;
          const key = `${s.seat_id}\u0000${c.claimId}\u0000${d.rows[0]}-${d.rows[1]}`;
          if (this.told.has(key)) continue;
          this.told.add(key);
          ctx.events.add(s.seat_id, { code: 'HUMAN_EDIT_OWN_CLAIM', params: { label: labelText(c.label), a: d.rows[0], b: d.rows[1] }, family: 'note', mandatory: false, slot: 'context' });
        }
      }
    }
  }
}

/** A claim's rows from its regionSpec (`<lo>-<hi>[,<lo>-<hi>…]`); a file claim covers every row. */
function claimRows(c: ViewClaimCopy): Rows[] {
  if (c.granularity === 'file') return [[1, Number.MAX_SAFE_INTEGER]];
  const out: Rows[] = [];
  for (const m of c.regionSpec.matchAll(/(\d+)-(\d+)/g)) out.push([Number(m[1]), Number(m[2])]);
  return out.length > 0 ? out : [[1, Number.MAX_SAFE_INTEGER]];
}

/** A12-5 (F05-08): late SlotExtraPort results ride the seat's next PostToolUse of the same turn; an item of an earlier
 *  turn (its Stop passed) is dropped. Plan 6's claim-ahead mapping pushes here. `turnOf` names the seat's current turn
 *  (the composition passes the seat's prompt id); without one every item stays until dropTurn. */
export class LateSlotQueue {
  private readonly q = new Map<string, Array<{ agentId: string | null; item: CarrierItem; turn: string | null }>>();
  constructor(private readonly turnOf: (seatId: string) => string | null = () => null) { }
  push(seatId: string, agentId: string | null, item: CarrierItem): void {
    const list = this.q.get(seatId) ?? [];
    list.push({ agentId, item, turn: this.turnOf(seatId) });
    if (list.length > 16) list.shift();
    this.q.set(seatId, list);
  }
  take(seatId: string, agentId: string | null, charsLeft: number): CarrierItem | null {
    const list = this.q.get(seatId);
    if (list === undefined) return null;
    const turn = this.turnOf(seatId);
    for (let i = list.length - 1; i >= 0; i--) if (list[i]!.turn !== turn) list.splice(i, 1);
    if (charsLeft <= 0) return null;
    const i = list.findIndex((e) => e.agentId === agentId);
    if (i < 0) {
      if (list.length === 0) this.q.delete(seatId);
      return null;
    }
    const [hit] = list.splice(i, 1);
    if (list.length === 0) this.q.delete(seatId);
    return hit!.item;
  }
  /** Fix round 1 (item 7): an item taken but not fitting the slot goes back to the front of the seat's queue. */
  requeue(seatId: string, agentId: string | null, item: CarrierItem): void {
    const list = this.q.get(seatId) ?? [];
    list.unshift({ agentId, item, turn: this.turnOf(seatId) });
    if (list.length > 16) list.pop();
    this.q.set(seatId, list);
  }
  dropTurn(seatId: string): void { this.q.delete(seatId); }
}

/** A12-5: the slotExtra binding the composition installs — a queued late item first, else the port's own answer. A late
 *  item that then does not fit the slot is requeued (fix round 1, item 7); the port's own items go to its unfit. */
export function withLateQueue(port: SlotExtraPort | null, q: LateSlotQueue): SlotExtraPort {
  const fromQueue = new WeakSet<CarrierItem>();
  return Object.freeze({
    postExtra(seatId: string, agentId: string | null, charsLeft: number, held: readonly string[]): CarrierItem | null {
      const late = q.take(seatId, agentId, charsLeft);
      if (late !== null) {
        fromQueue.add(late);
        return late;
      }
      return port?.postExtra(seatId, agentId, charsLeft, held) ?? null;
    },
    unfit(seatId: string, agentId: string | null, item: CarrierItem): void {
      if (fromQueue.has(item)) {
        fromQueue.delete(item);
        q.requeue(seatId, agentId, item);
      } else port?.unfit?.(seatId, agentId, item);
    },
  });
}

// ---- per-daemon state ------------------------------------------------------------------------------------------------

export interface PostState { overlay: HeldRangeOverlay; k2: K2Detector; told: RecordsTold; late: LateSlotQueue; humans: HumanEdits;
  lastCall: Map<string, number>;                     // seat → mono of its previous PostToolUse (ATTRIBUTION's "since")
  pendingConfirm: Map<string, number>; }             // `${csId}\0${path}` → retries of a deferred seatEffect

const STATE = new WeakMap<DaemonCtx, PostState>();

/** The one PostState of a daemon ctx (created on first use). */
export function postState(ctx: DaemonCtx): PostState {
  let s = STATE.get(ctx);
  if (s === undefined) {
    s = {
      overlay: new HeldRangeOverlay(), k2: new K2Detector(ctx), told: new RecordsTold(),
      late: new LateSlotQueue((seatId) => ctx.seats.bySeatId(seatId)?.turn.promptId ?? null), humans: new HumanEdits(ctx),
      lastCall: new Map(), pendingConfirm: new Map(),
    };
    STATE.set(ctx, s);
  }
  return s;
}

/** A seat's end (fix round 1, item 8): its view blobs, read sets, queued late items and previous-call instant go. */
export function dropPostSeat(ctx: DaemonCtx, seatId: string): void {
  ctx.views.clearSeat(seatId);
  (ctx.readSets as { clearSeat?: (s: string) => void }).clearSeat?.(seatId);
  const st = postState(ctx);
  st.late.dropTurn(seatId);
  st.lastCall.delete(seatId);
}

// ---- shared helpers ----------------------------------------------------------------------------------------------------

/** R-F2-5: the effect signal, awaited until Plan 3's queueSignal has run (SignalPump.sendSettled); a pump without it
 *  (a test double) falls back to send. */
export function sendEffect(ctx: DaemonCtx, s: CsSignal): Promise<void> {
  const pump = ctx.signals as unknown as { sendSettled?: (s: CsSignal) => Promise<void>; send: (s: CsSignal) => Promise<void> };
  return typeof pump.sendSettled === 'function' ? pump.sendSettled(s) : pump.send(s);
}

/** Resolves {done: true, v} when p settles within ms of the daemon clock (the Scheduler port), else {done: false}. */
export function within<T>(ctx: DaemonCtx, p: Promise<T>, ms: number): Promise<{ done: true; v: T } | { done: false }> {
  return new Promise((resolve) => {
    let settled = false;
    ctx.ports.scheduler.schedule(() => {
      if (settled) return;
      settled = true;
      resolve({ done: false });
    }, ctx.ports.clock.monoMs() + ms);
    p.then((v) => {
      if (settled) return;
      settled = true;
      resolve({ done: true, v });
    }, () => {
      if (settled) return;
      settled = true;
      resolve({ done: false });
    });
  });
}

/** The K2 hits of a confirmation: touches of claims that were foreign HELD (folded, holder ≠ this seat) in the claim
 *  view read when the Pre or TXN open was answered (a claim folded after it is K3 at publish, not K2). */
export function k2Hits(ctx: DaemonCtx, seatId: string, path: string, res: ConfirmResultCopy, viewAtPre: ClaimViewCopy | null): K2Hit[] {
  if (viewAtPre === null) return [];
  const peer = ctx.engine.peer();
  const out: K2Hit[] = [];
  for (const t of res.touches) {
    const c = viewAtPre.claims.find((x) => x.claimId === t.claimId);
    if (c === undefined || (c.source as { kind?: unknown } | null)?.kind !== 'folded') continue;
    if (c.holder.peer === peer && c.holder.seat === seatId) continue;
    out.push({ path, claimId: c.claimId, holder: ctx.engine.displayName(c.holder.peer), label: labelText(c.label) });
  }
  return out;
}

/** The K2 step after the hits (record first, then the block and Plan 6's onK2 items, X-40). */
export async function k2Outcome(ctx: DaemonCtx, seat: Seat, agentId: string | null, toolUseId: string, csId: string, view: ClaimViewCopy | null,
  hits: ReadonlyArray<K2Hit>, posts: ReadonlyMap<string, DiskSnapshot>, foldedAtPre: boolean): Promise<{ block: PostOutcome['block']; items: CarrierItem[] }> {
  const k2 = await postState(ctx).k2.check(seat, agentId, csId, view, hits, posts);
  if (k2 === null) return { block: null, items: [] };
  const first = hits[0]!;
  const block = { code: 'HELD_CS' as const, params: { rid: k2.holdId, cs: csId, label: first.label, holder: first.holder } };
  if (k2.joined) return { block, items: [] };
  const holders = (view?.claims ?? []).filter((c) => hits.some((h) => h.claimId === c.claimId))
    .map((c) => ({ peer: c.holder.peer, seat: c.holder.seat, claimId: c.claimId, sibling: c.holder.peer === ctx.engine.peer(), siblingClaimOpKey: null }));
  const items = await ctx.bindings.coordHooks.onK2({ seat: seat.seatId ?? '', agent: agentId ?? '', toolUseId, csId, holdId: k2.holdId,
    claimIds: [...new Set(hits.map((h) => h.claimId))], holders, foldedAtPre });
  return { block, items };
}

/** The wake-turn backstop (CCI-38 hook point, X-41): LIVE changes only, each with h1 (record blob, hashRouteBStdin
 *  write true) and localOnly (a required-filter failure: h1 null and localOnly true, fix round 1); a PIN → OWN_CHANGE_HELD
 *  {rid, path, reason: 'wake-scope'} (mandatory) and TurnItems 'held'. */
export async function wakeBackstop(ctx: DaemonCtx, seatId: string, csId: string,
  changes: ReadonlyArray<{ path: string; hunks: readonly Hunk[]; post: DiskSnapshot }>, at: 'post' | 'txn'): Promise<CarrierItem[]> {
  const live = changes.filter((c) => ctx.engine.scopeOf(c.path, c.post.size).cls === 'LIVE');   // new-file fix round 2: a new path by its size (U10)
  if (live.length === 0) return [];
  const withH1: Array<{ path: string; hunks: readonly Hunk[]; post: DiskSnapshot; h1: Oid | 'ABSENT' | null; localOnly: boolean }> = [];
  for (const c of live) {
    const r = await recordBlobOf(ctx, c.path, c.post);
    withH1.push({ ...c, h1: r === null ? null : r === ABSENT ? 'ABSENT' : r as Oid, localOnly: r === null });
  }
  const held = await ctx.bindings.wakeScope.backstop(seatId, csId, withH1, at);
  if (held === null) return [];
  postState(ctx).told.first(held.holdId);
  ctx.items.record(seatId, null, 'held', held.holdId);
  return [{ code: 'OWN_CHANGE_HELD', params: { rid: held.holdId, path: live[0]!.path, reason: 'wake-scope' }, eventId: null, family: 'own_change_held_wake',
    mandatory: true, slot: 'context', tier: 0 }];
}

/** A late result (a confirmation slower than CONFIRM_P95_MS, a deferred or a second-read confirmation, a hookless TXN
 *  close) rides the seat's next hook through the EventStore: the K2 block as a mandatory HELD_CS event, the rest as is. */
export function deliverLate(ctx: DaemonCtx, seatId: string, out: { block: PostOutcome['block']; items: readonly CarrierItem[] }): void {
  if (seatId === '') return;
  if (out.block !== null) ctx.events.add(seatId, { code: out.block.code, params: out.block.params, family: 'k2', mandatory: true, slot: 'context' });
  for (const it of out.items) ctx.events.add(seatId, { code: it.code, params: it.params, family: it.family, mandatory: it.mandatory, slot: it.slot === 'system' ? 'system' : 'context' });
}

const lineCountOf = (b: Buffer): number => lineArray(b).length;

/** R5-31 (BL3-05 refresh, HLD-21): the held ranges of the last maskStep on S_disk[p], mapped onto the post-image
 *  (mapRanges local mode); TOMBSTONE or WHOLE_FILE → the whole post-image; until the next materialization. */
async function refreshHeldRanges(ctx: DaemonCtx, path: string, post: DiskSnapshot): Promise<void> {
  const st = postState(ctx);
  const base = ctx.engine.materializedOid(path);
  st.overlay.clear(path);                                                  // fix round 1 (item 6): an ABSENT post-image clears it too
  if (base === null || base === ABSENT || post.oid === ABSENT) return;
  const raw = ctx.engine.heldRanges(path);
  if (raw.length === 0) return;
  const to: DiskSnapshotIdCopy = { kind: 'disk', path, oid: post.oid as Oid };
  const mapped = await ctx.bindings.regions.mapRanges(base as Oid, to, raw, 'local');
  const ranges: ReadonlyArray<Rows> = mapped === 'TOMBSTONE' || mapped === 'WHOLE_FILE' ? [[1, lineCountOf(await ctx.reads.bytesOf(post))]] : mapped;
  st.overlay.set(path, ranges, base);
}

const preRefOf = (pre: DiskSnapshot | null, path: string): BlobRefCopy | 'ABSENT' =>
  pre === null || pre.oid === ABSENT ? 'ABSENT' : { kind: 'disk', path, oid: pre.oid as Oid };

// ---- edit-class PostToolUse (06 §3.8.1, §3.8.2, §3.8.2a, §3.8.4 step 3) -------------------------------------------------

/** One confirmation of (pre, post) for the seat's open CS: the effect signal (awaited, R-F2-5) → openCsOf → seatEffect
 *  (status 'deferred' → retried at the next stable read) → K2 → the wake-turn backstop. Returns the CS id it confirmed for. */
async function confirmEdit(ctx: DaemonCtx, seat: Seat, agentId: string | null, toolUseId: string, path: string, lease: InflightLease,
  pre: DiskSnapshot | null, post: DiskSnapshot, secondRead: boolean): Promise<{ csId: string | null; block: PostOutcome['block']; items: CarrierItem[] }> {
  const seatId = seat.seatId ?? '';
  const origin = ctx.turns.originOf(seatId);
  if (!secondRead) await sendEffect(ctx, { kind: 'effect', seat: seatId, agent: agentId, toolUseId, paths: [path], turnOrigin: origin });
  const csId = ctx.engine.openCsOf(seatId, agentId);
  if (csId === null) return { csId: null, block: null, items: [] };
  const res = await ctx.bindings.regions.seatEffect({ seat: seatId, agent: agentId ?? '', csId, path, pre: preRefOf(pre, path),
    post: post.oid === ABSENT ? 'ABSENT' : { kind: 'disk', path, oid: post.oid as Oid },
    turn: { origin, firstConfirmedInTurn: confirmedInTurn(ctx, seat) }, ...(lease.view !== null ? { viewAtOpen: lease.view } : {}) });
  if (res.status === 'deferred') {
    scheduleDeferred(ctx, seat, agentId, toolUseId, path, lease, pre, csId);
    return { csId, block: null, items: [] };
  }
  noteConfirmedInTurn(ctx, seat, res.drafts.map((d) => d.claimId));   // Task 11 fix round 1: the turn's first-confirmed claims (R1-111)
  const hits = k2Hits(ctx, seatId, path, res, lease.view);
  const k2 = await k2Outcome(ctx, seat, agentId, toolUseId, csId, lease.view, hits, new Map([[path, post]]), true);
  const items = [...k2.items];
  if (seat.turn.origin === 'wake') items.push(...await wakeBackstop(ctx, seatId, csId, [{ path, hunks: res.hunksInBase, post }], 'post'));
  return { csId, block: k2.block, items };
}

/** A 'deferred' confirmation is called again for the same CS at the seat's next stable read (here: a fresh short read
 *  SHRINK_SECOND_READ_MS later, at most 5 times); its results ride the seat's next hook. */
function scheduleDeferred(ctx: DaemonCtx, seat: Seat, agentId: string | null, toolUseId: string, path: string, lease: InflightLease,
  pre: DiskSnapshot | null, csId: string): void {
  const st = postState(ctx);
  const key = `${csId}\u0000${path}`;
  const n = (st.pendingConfirm.get(key) ?? 0) + 1;
  if (n > 5) {
    st.pendingConfirm.delete(key);
    return;
  }
  st.pendingConfirm.set(key, n);
  const kept = pre === null ? null : ctx.reads.retain(pre);
  ctx.ports.scheduler.schedule(async () => {
    try {
      const read = await shortRead(ctx.ports.fs, absOf(ctx, path));
      if (read.kind !== 'ok' && read.kind !== 'missing') return;
      const post = await ctx.reads.take(path, read);
      try {
        const out = await confirmEdit(ctx, seat, agentId, toolUseId, path, lease, kept, post, true);
        if (out.csId !== null) deliverLate(ctx, seat.seatId ?? '', out);
      } finally {
        await ctx.reads.release(post);
      }
    } catch (e) {
      ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where: 'post.edit.deferred', error: errName(e) });
    } finally {
      if (kept !== null) await ctx.reads.release(kept);
    }
  }, ctx.ports.clock.monoMs() + C.SHRINK_SECOND_READ_MS);
}

/** W2 (glossary §26 W2, CCI-55): an empty-or-shrunk post-image is used only after a second stable read ≥
 *  SHRINK_SECOND_READ_MS later; then confirmation and K2 run and their results ride the seat's next hook. */
function scheduleSecondRead(ctx: DaemonCtx, seat: Seat, agentId: string | null, toolUseId: string, path: string, lease: InflightLease,
  pre: DiskSnapshot | null): void {
  const kept = pre === null ? null : ctx.reads.retain(pre);
  ctx.ports.scheduler.schedule(async () => {
    try {
      const read = await shortRead(ctx.ports.fs, absOf(ctx, path));
      if (read.kind !== 'ok' && read.kind !== 'missing') return;             // still unstable / unreadable: nothing confirmed
      const post = await ctx.reads.take(path, read);
      let kept2 = false;
      try {
        const preBytes = kept === null ? null : await ctx.reads.bytesOf(kept);
        if (preBytes !== null && normalizedEqual(preBytes, await ctx.reads.bytesOf(post))) return;
        const out = await confirmEdit(ctx, seat, agentId, toolUseId, path, lease, kept, post, true);
        deliverLate(ctx, seat.seatId ?? '', out);
        ctx.views.set(seat.seatId ?? '', path, post);
        kept2 = true;
        await refreshHeldRanges(ctx, path, post);
      } finally {
        if (!kept2) await ctx.reads.release(post);
      }
    } catch (e) {
      ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where: 'post.edit.secondRead', error: errName(e) });
    } finally {
      if (kept !== null) await ctx.reads.release(kept);
    }
  }, ctx.ports.clock.monoMs() + C.SHRINK_SECOND_READ_MS);
}

/** The pre-image of a matched Post: the lease's settled snapshot (a new reference), else its held read settled now. */
async function preOf(ctx: DaemonCtx, lease: InflightLease): Promise<DiskSnapshot | null> {
  if (lease.pre !== null) return ctx.reads.retain(lease.pre);
  const h = lease.preHeld;
  if (h === null) return null;
  return ctx.reads.settle(ctx.reads.hold(h.path, { kind: h.unstable ? 'unstable' : 'ok', bytes: h.bytes, stat: h.stat }));
}

/** 06 §3.8.4 step 3 order (record first): lease lookup → post-image short read (empty-or-shrunk rule) → normalizedEqual →
 *  effect signal (awaited) → openCsOf → seatEffect (≤ CONFIRM_P95_MS on the reply; later → next hook) → K2 → wake-turn
 *  backstop → view blob, held-range overlay, onEditPost → trigger. An unmatched Post (no INFLIGHT lease) confirms,
 *  holds and checkpoints nothing (human-class). A NOT_SHARED path is a not-shared item of the turn: no claim, no K2. */
export async function handleEditPost(r: HookRequest, ctx: DaemonCtx): Promise<PostOutcome> {
  const p = r.frame.payload;
  if (p.event !== 'PostToolUse' || !EDIT_TOOLS.has(p.tool_name) || p.path === null) return NONE;
  const lease = ctx.leases.inflight(p.tool_use_id);
  if (lease === null) return none();
  const seat = r.seat;
  const seatId = seat.seatId ?? '';
  const agentId = r.frame.h.agent_id;
  const path = p.path;
  const toolUseId = p.tool_use_id;
  // New-file fix round 1: a new path (absent from A) is classed with its size on disk, as row 5 classed it with the Write's content
  // (U10 > 1 MiB), so the gate and the Post agree; a pending one (no tick has admitted it: maybe ignored) is no not-shared item either.
  const onDisk = ctx.engine.A().has(path) ? null : await ctx.ports.fs.lstat(absOf(ctx, path)).catch(() => null);
  const scope = ctx.engine.scopeOf(path, onDisk?.size);
  if (scope.cls !== 'LIVE') {
    if (scope.pending !== true) ctx.items.record(seatId, agentId, 'not_shared', path);
    await within(ctx, sendEffect(ctx, { kind: 'effect', seat: seatId, agent: agentId, toolUseId, paths: [path], turnOrigin: ctx.turns.originOf(seatId) }), C.CONFIRM_P95_MS);   // fix round 1 (item 3): bounded like the edit Post
    ctx.windows.onEditPost(seatId, path, toolUseId);
    return { block: null, items: [], trigger: null, effects: [{ path }] };
  }
  const read: ShortRead = await shortRead(ctx.ports.fs, absOf(ctx, path));
  if (read.kind === 'unreadable') return none();
  const pre = await preOf(ctx, lease);
  const post = await ctx.reads.take(path, read);
  let postOwned = true;                                                     // the post reference is ours until the view takes it
  try {
    const preBytes = pre === null ? null : await ctx.reads.bytesOf(pre);
    const postBytes = await ctx.reads.bytesOf(post);
    if (preBytes !== null && normalizedEqual(preBytes, postBytes)) {     // EOL-only / BOM-only: no claim, no causer
      ctx.views.set(seatId, path, post);
      postOwned = false;
      ctx.windows.onEditPost(seatId, path, toolUseId);
      return none();
    }
    if (emptyOrShrunk(pre, post)) {                                       // W2: nothing confirmed until the second read
      scheduleSecondRead(ctx, seat, agentId, toolUseId, path, lease, pre);
      await within(ctx, sendEffect(ctx, { kind: 'effect', seat: seatId, agent: agentId, toolUseId, paths: [path], turnOrigin: ctx.turns.originOf(seatId) }), C.CONFIRM_P95_MS); // fix round 1 (item 3)
      const csId = ctx.engine.openCsOf(seatId, agentId);
      ctx.views.set(seatId, path, post);
      postOwned = false;
      ctx.windows.onEditPost(seatId, path, toolUseId);
      const trigger: EditTrigger | null = csId === null ? null
        : { seatId, agentId, csId, source: 'edit_post', toolUseId, paths: [path], known: new Map([[path, post]]), pre: new Map([[path, pre]]) };
      return { block: null, items: [], trigger, effects: [{ path }] };
    }
    // Fix round 1 (item 2): the confirmation holds its own references to pre and post, so a late (or deferred) one
    // still reads them after this Post's finally and the lease release dropped theirs.
    const jobPre = pre === null ? null : ctx.reads.retain(pre);
    const jobPost = ctx.reads.retain(post);
    const job = (async () => {
      try {
        return await confirmEdit(ctx, seat, agentId, toolUseId, path, lease, jobPre, jobPost, false);
      } finally {
        await ctx.reads.release(jobPost);
        if (jobPre !== null) await ctx.reads.release(jobPre);
      }
    })();
    const got = await within(ctx, job, C.CONFIRM_P95_MS);
    let out: { csId: string | null; block: PostOutcome['block']; items: CarrierItem[] } = { csId: null, block: null, items: [] };
    if (got.done) out = got.v;
    else {
      job.then((late) => { deliverLate(ctx, seatId, late); }, (e: unknown) => {
        ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where: 'post.edit.confirm', error: errName(e) });
      });
    }
    ctx.views.set(seatId, path, post);
    postOwned = false;
    await refreshHeldRanges(ctx, path, post);
    ctx.windows.onEditPost(seatId, path, toolUseId);
    const csId = out.csId ?? ctx.engine.openCsOf(seatId, agentId);
    const trigger: EditTrigger | null = csId === null ? null
      : { seatId, agentId, csId, source: 'edit_post', toolUseId, paths: [path], known: new Map([[path, post]]), pre: new Map([[path, pre]]) };
    return { block: out.block, items: out.items, trigger, effects: [{ path }] };
  } finally {
    if (postOwned) await ctx.reads.release(post);
    if (pre !== null) await ctx.reads.release(pre);
  }
}

// ---- PostToolUse(Read) (CCI-21, CCI-43 items 2–3, F05 prerequisites, R5-50) ---------------------------------------------

/** A12-6 (R5-50): the host's unranged Read row count and its offset base, null until the one-time host check records
 *  them (a ranged Read is then recorded raw and never converted; an unranged Read records no range). */
export const READ_HOST_DEFAULT_ROWS: number | null = null;
export const READ_OFFSET_BASE: 0 | 1 | null = null;

/** The read's recorded rows: [offset, offset + limit − 1] (offset base 0 → shifted by one); an unranged full read →
 *  [1, rows] when the host's row count is known, else none. */
export function readRows(read: { offset: number | null; limit: number | null; full: boolean }, host: { rows: number | null; offsetBase: 0 | 1 | null }): Rows | null {
  if (read.offset !== null && read.limit !== null) {
    const lo = host.offsetBase === 0 ? read.offset + 1 : read.offset;
    return [lo, lo + read.limit - 1];
  }
  if (read.offset === null && read.limit === null && host.rows !== null) return [1, host.rows];
  return null;
}

/** CCI-21: a full Read of a LIVE path takes a READ lease (A12-8) and joins the full-read set; a ranged Read records its
 *  range; every non-empty, non-ENOENT Read of a LIVE path sets the view blob from one short read (ENOENT clears it);
 *  an ACTIVE ON_DISK record in the file → HOLD_IN_FILE {path, rid, reason} (the coordination event ≤ 1,000, flagged);
 *  an ENOENT or 0-byte Read of a tracked path the writer replaced within READ_REPLACED_WINDOW_MS → READ_REPLACED {path}.
 *  No hash-object -w on this path (the view blob is hashed without -w by DiskSnapshots.settle). */
export async function handleReadPost(r: HookRequest, ctx: DaemonCtx, host: { rows: number | null; offsetBase: 0 | 1 | null } = { rows: READ_HOST_DEFAULT_ROWS, offsetBase: READ_OFFSET_BASE }): Promise<PostOutcome> {
  const p = r.frame.payload;
  if (p.event !== 'PostToolUse' || p.read === null || p.path === null) return NONE;
  const seatId = r.seat.seatId ?? '';
  const path = p.path;
  const read = p.read;
  const items: CarrierItem[] = [];
  const empty = read.enoent || read.size === 0;
  if (empty && ctx.engine.A().has(path) && ctx.journal.replacedWithin(path, C.READ_REPLACED_WINDOW_MS)) {
    items.push({ code: 'READ_REPLACED', params: { path }, eventId: null, family: 'note', mandatory: false, slot: 'context', tier: 0 });
  }
  if (read.enoent) ctx.views.clear(seatId, path);
  if (ctx.engine.scopeOf(path).cls !== 'LIVE') return { block: null, items, trigger: null, effects: [] };
  if (read.full) {
    ctx.leases.acquireRead(seatId, path);
    ctx.readSets.recordFull(seatId, path);
  }
  const rows = readRows(read, host);
  if (rows !== null) ctx.readSets.recordRange(seatId, path, rows);
  if (!empty) {
    const sr = await shortRead(ctx.ports.fs, absOf(ctx, path));
    if (sr.kind === 'ok' || sr.kind === 'unstable') {
      const view = await ctx.reads.take(path, sr);
      ctx.views.set(seatId, path, view);
      if (view.oid !== ABSENT) {
        ctx.bindings.coordHooks.onRead({ seat: seatId, agent: r.frame.h.agent_id ?? '', path,
          read: { ...(read.offset !== null ? { offset: read.offset } : {}), ...(read.limit !== null ? { limit: read.limit } : {}), full: read.full, enoent: read.enoent, size: read.size ?? 0 },
          viewBlob: view.oid as Oid, lineCount: lineCountOf(sr.bytes) });
      }
    } else if (sr.kind === 'missing') ctx.views.clear(seatId, path);
  }
  const reg = ctx.engine.registry();
  for (const rec of reg.byPath(path)) {
    if (rec.state !== 'ACTIVE' || rec.residence !== 'ON_DISK') continue;
    items.push({ code: 'HOLD_IN_FILE', params: { path, rid: rec.id, reason: reasonKey(rec, (id) => reg.get(id)) ?? null }, eventId: null, family: 'held',
      mandatory: false, slot: 'context', tier: 0 });
  }
  return { block: null, items, trigger: null, effects: [] };
}

// ---- the steps ---------------------------------------------------------------------------------------------------------

registerStep('post.edit', async (r, d, ctx) => {
  const out = await handleEditPost(r, ctx);
  if (out.block !== null && d.block === null) d.block = out.block;
  d.items.push(...out.items);
  if (out.trigger !== null) r.trigger = out.trigger;
});

registerStep('post.read', async (r, d, ctx) => {
  const p = r.frame.payload;
  if (p.event !== 'PostToolUse' || p.read === null) return;
  const out = await handleReadPost(r, ctx);
  d.items.push(...out.items);
});
