// The outbox: this peer's pending board ops (02-protocol §2 "outbox", §3.2 step 2, §3.8; PRO-06, PRO-08,
// PRO-09, PRO-11, PRO-45), persisted as meta.outbox (ruling R-14).
//
// Order. Entries are kept as the allocated ones in increasing seq, then the unallocated ones in the order
// they were added. Seqs come from one monotonic counter (meta.seq_next), so a newly allocated seq is above
// every seq already held and appending keeps the order; take() therefore returns ops in strictly increasing
// seq, the ops.jsonl order (PRO-03).
//
// Ids. An op gets its seq when it is first placed into a publish intent (take) and keeps that id across
// rebuilds until it lands (landed) or is dropped; it is renumbered only by PRO-09's two rules (landed,
// renumberAtOrBelow). The cid of a non-conflict event kind is always H(own op id, kind) (PRO-11), set at
// allocation and recomputed at every renumbering; a conflict kind's cid is H(winner, loser), the caller's.
//
// Every op is the parseOpLine() normalization of its draft plus id, so what take() returns is exactly what
// a fold reads back, and serializeOps() accepts it. A draft that cannot form a valid op line is refused at
// add() (TypeError) instead of stalling the outbox later.
//
// Plan 3 (Task 4; HLD-10, PRO-06, PRO-09; R3-25): one pending `hold` draft per record (replaceHold replaces the unallocated
// draft of the same hold_id; an allocated op keeps its id and the new draft is appended after it), and PRO-06's withholding
// (take's room.withhold and pendingAllowed's withhold: the drafts it names neither leave nor count as pending).
//
// Plan 4 (Task 14; PRO-09, PRO-24, PRO-45; R4-30…R4-35): the claim slots — the only path a claim op takes out (X-26). A
// slot is keyed by claim_id and holds EMIT's fill for the intent being built; take() places only filled slots in seq
// order with the other ops, an allocated slot keeps its id across rebuilds (take, allocateClaimSlot) and is renumbered
// like any op, landed() removes the slot of a landed op, toJson()/drafts() leave every claim entry out (R4-31: a
// restart has no draft and no slot), and pendingAllowed() counts initiating slots only (R4-35).
import { validId } from '../sec/validators.js';
import { canonicalJson, type Json } from './canonicalJson.js';
import { formatOpId, parseOpId, type EpochId, type PeerId } from './ids.js';
import { eventCid, OPS_MAX_BYTES, OPS_MAX_LINES, parseOpLine, type ClaimOp, type EventKind, type HoldOp, type Op, type OpDraft } from './ops.js';

/**
 * What may be pushed (02-protocol §3.8 table). The engine passes one value per active condition (several
 * may hold at once, ruling P2-PUSHSTATES; see allowedInAll):
 * 'ok' = ok / degraded; 'frozen' = FREEZE without INCIDENT or CONFIG(url|public); 'incident' = FREEZE with
 * INCIDENT; 'config_net' = FREEZE with CONFIG(url|public); 'offline' = OFFLINE/AUTH; 'nonretryable';
 * 'version_proto' = VERSION, proto form; 'version_board_only' = VERSION, regionSpec form or checkpoint_mismatch.
 */
export type PushState = 'ok' | 'frozen' | 'incident' | 'config_net' | 'offline' | 'nonretryable' | 'version_proto' | 'version_board_only';
/** Backed by meta.seq_next; the high-water mark is persisted before any push that uses it (PRO-08). */
export interface SeqAllocator { next(): number; }
/** op is set once a seq is allocated (ids kept across rebuilds). */
export interface PendingOp { draft: OpDraft; op: Op | null; }

/**
 * One pending claim op, keyed by claim_id (Plan 4 Task 14, X-26): `fill` is EMIT's content for the intent being
 * built (take places only filled slots); `op` is the kept seq once one was allocated (kept across rebuilds,
 * PRO-09; allocated by allocateClaimSlot for verify pass V-10 / Plan 6's O-1); `initiates` (default true, R4-35)
 * says whether the slot makes pendingAllowed true. `entryId` is the op id of the this.entries entry that carries
 * the slot's draft while it is unlanded (null when the slot was only allocated); landed() removes the slot of a
 * landed op, so a slot never outlives its entry.
 */
export interface ClaimSlot {
  claimId: string;
  initiates: boolean;
  fill: Omit<ClaimOp, 'id'> | null;
  op: { peer: PeerId; epoch: EpochId; seq: number } | null;
  entryId: string | null;
}

type Self = { peer: PeerId; epoch: EpochId };
/** withhold (PRO-06, Plan 3 Task 4): drafts it names stay where they are (an unallocated one gets no seq); later ones keep seq order. */
type Room = { maxOps: number; maxBytes: number; withhold?: (d: OpDraft) => boolean };

/** Event kinds whose cid is H(own op id, kind) (02-protocol §3.2 item 4); the others are conflict kinds. */
const OWN_ID_CID_KINDS: ReadonlySet<string> = new Set<EventKind>(['freeze', 'unfreeze', 'incident', 'nonretryable', 'health']);
/**
 * The FREEZE row: freeze-class and health events, answer-class, release-class, hold mirrors (glossary §8), and the epoch's pending
 * `join` (ruling R3-EF4-3): a fold treats every other op of an unrecorded epoch as a no-op (02-protocol §3.3 step 3b, PRO-16), so
 * the freeze events and hold mirrors this row lets out (ENG-17) fold only behind the join, which leads the epoch's first board push.
 */
const FROZEN_TYPES: ReadonlySet<string> = new Set(['answer', 'request_status', 'release', 'seat_end', 'leave', 'hold', 'join']);
const FROZEN_EVENT_KINDS: ReadonlySet<string> = new Set(['freeze', 'unfreeze', 'health']);
/** The VERSION regionSpec row (glossary §8): no events at all, answers only with these verbs. */
const VERSION_TYPES: ReadonlySet<string> = new Set(['join', 'leave', 'seat_end', 'release', 'request_status', 'hold']);
const VERSION_ANSWER_VERBS: ReadonlySet<string> = new Set(['decline', 'later', 'release']);

const field = (d: OpDraft, k: string): unknown => (d as Record<string, unknown>)[k];
/** A `hold` draft of record holdId. */
const holdOf = (d: OpDraft, holdId: string): d is Omit<HoldOp, 'id'> => d.type === 'hold' && field(d, 'hold_id') === holdId;

/**
 * The 02-protocol §3.8 table for one state (PRO-45). Where rows overlap the most restrictive wins; the
 * PushState values already name the overlaps that the table resolves (FREEZE with INCIDENT is 'incident',
 * FREEZE with CONFIG(url|public) is 'config_net', both allowing nothing). The epoch's pending `join` may leave
 * in every row that allows a board-only push, FREEZE included (ruling R3-EF4-3), so it leads the epoch's first
 * board push whatever the state (it is always the first entry its epoch's outbox gets: start, the lost-state
 * rebuild, the re-anchor). Since that ruling the VERSION regionSpec row is a subset of the FREEZE row (FREEZE
 * also admits freeze/unfreeze/health events and the accept and grant answers), but the two conditions hold
 * independently, so when both hold only what both rows allow may leave: allowedInAll, which take and
 * pendingAllowed use.
 */
export function allowedInState(d: OpDraft, state: PushState): boolean {
  const type = field(d, 'type');
  switch (state) {
    case 'ok':
      return true;
    case 'frozen':
      if (type === 'event') return FROZEN_EVENT_KINDS.has(String(field(d, 'kind')));
      return FROZEN_TYPES.has(String(type));
    case 'version_board_only':
      if (type === 'answer') return VERSION_ANSWER_VERBS.has(String(field(d, 'verb')));
      return VERSION_TYPES.has(String(type));
    case 'incident':
    case 'config_net':
    case 'offline':
    case 'nonretryable':
    case 'version_proto':
      return false;
    default:
      throw new RangeError(`allowedInState: unknown push state ${JSON.stringify(state)}`);
  }
}

const PUSH_STATES: ReadonlySet<string> = new Set<PushState>(['ok', 'frozen', 'incident', 'config_net', 'offline', 'nonretryable', 'version_proto', 'version_board_only']);

/**
 * Every active state at once (ruling P2-PUSHSTATES): an op may leave only if each active row allows it, so
 * FREEZE together with the VERSION regionSpec pause (an EPOCH freeze plus checkpoint_mismatch) admits only
 * the intersection of the two rows. `[]` (no restricting condition) is the ok row. Every state is checked
 * before any is evaluated, so an unknown one is refused wherever it stands (RangeError).
 */
export function allowedInAll(d: OpDraft, states: readonly PushState[]): boolean {
  checkStates(states);
  return states.every((s) => allowedInState(d, s));
}

/** TypeError for a non-array, RangeError for an unknown state (before any state is evaluated). */
function checkStates(states: readonly PushState[]): void {
  if (!Array.isArray(states)) throw new TypeError('outbox: states must be an array of push states');
  for (const s of states) {
    if (!PUSH_STATES.has(s)) throw new RangeError(`outbox: unknown push state ${JSON.stringify(s)}`);
  }
}

/** The op for `draft` under `id`: own-id cid filled, normalized by parseOpLine; TypeError when it is not a valid op. */
function materialize(draft: OpDraft, id: string): Op {
  if (typeof draft !== 'object' || draft === null || Array.isArray(draft)) throw new TypeError('outbox: a draft must be an object');
  const o: Record<string, unknown> = { ...(draft as Record<string, unknown>), id };
  if (o['type'] === 'event' && OWN_ID_CID_KINDS.has(String(o['kind']))) o['cid'] = eventCid(id, o['kind'] as EventKind);
  let op: Op | null = null;
  try {
    op = parseOpLine(canonicalJson(o as Json));
  } catch {
    op = null;
  }
  if (op === null) throw new TypeError(`outbox: a ${String(o['type'])} draft does not form a valid op line`);
  return op;
}

/** ops.jsonl bytes of one op: its canonical line plus LF (as serializeOps counts them). */
const lineBytes = (op: Op): number => Buffer.byteLength(canonicalJson(op as unknown as Json), 'utf8') + 1;

/** The widest id a (peer, epoch) can have: its seq has 16 digits. Sizing a draft under it bounds its real line. */
const widestId = (self: Self): string => formatOpId({ peer: self.peer, epoch: self.epoch, seq: Number.MAX_SAFE_INTEGER });
const PROBE_SELF: Self = { peer: '0'.repeat(32), epoch: '0'.repeat(32) };

function seqOf(op: Op): number {
  const id = parseOpId(op.id);
  if (id === null) throw new TypeError(`outbox: op id ${JSON.stringify(op.id)} is not an op id`);
  return id.seq;
}

/** An entry is under `self` when its op id carries self's (peer, epoch). */
function isOwn(op: Op, self: Self): boolean {
  const id = parseOpId(op.id);
  return id !== null && id.peer === self.peer && id.epoch === self.epoch;
}

function capOf(v: number, cap: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) throw new RangeError(`outbox: room must be a number, got ${String(v)}`);
  return Math.max(0, Math.min(v, cap));
}

export class Outbox {
  /** Allocated entries (op !== null) by increasing seq, then unallocated ones in insertion order. */
  private entries: PendingOp[];
  /** The claim slots (Plan 4 Task 14, X-26), keyed claim_id; an entry of this.entries carries the slot's draft until its op lands. */
  private slots = new Map<string, ClaimSlot>();
  /** The claim slots whose op landed (F4-70), oldest first, until takeLandedClaims drains them: the fold that
   *  first holds the board commit decides whether the draft became the record (memory-only, like the slots). */
  private landedSlots: Array<{ readonly claimId: string; readonly opId: string }> = [];

  /** Drains the claim slots whose op landed since the last call (F4-70; claimRejectionStep reads them after the
   *  fold): each claim_id with the op id it landed under. */
  takeLandedClaims(): Array<{ readonly claimId: string; readonly opId: string }> {
    const out = this.landedSlots;
    this.landedSlots = [];
    return out;
  }

  /** Takes the entries as persisted (or built by a caller); each is validated like fromJson validates. */
  constructor(entries?: readonly PendingOp[]) {
    this.entries = normalize((entries ?? []).map(checkEntry));
  }

  /**
   * Registers the slot of claim_id (idempotent; one slot per claim_id; RangeError on a bad id). `o.initiates`
   * (default true, R4-35): only an initiating slot makes pendingAllowed true — seatEffectStep's slots for a new
   * or changed draft on a unit present in TIP; emitStep's build-time slots (re-anchor (a)/(b), a local-only draft
   * whose unit just entered the live code) pass `initiates: false`.
   */
  addClaimSlot(claimId: string, o?: { initiates?: boolean }): void {
    if (typeof claimId !== 'string' || !validId('claim', claimId)) throw new RangeError(`outbox: ${JSON.stringify(claimId)} is not a claim id`);
    const at = this.slots.get(claimId);
    if (at === undefined) this.slots.set(claimId, { claimId, initiates: o?.initiates ?? true, fill: null, op: null, entryId: null });
    else if (o?.initiates !== undefined) at.initiates = o.initiates;
  }

  /** The slotted claim ids, in slot order. */
  claimSlots(): readonly string[] {
    return [...this.slots.keys()];
  }

  /** One slot's state for emitStep's cleanup (Task 14 contract addition 2); null when no slot. */
  claimSlotView(id: string): { initiates: boolean; allocated: boolean; filled: boolean } | null {
    const s = this.slots.get(id);
    return s === undefined ? null : { initiates: s.initiates, allocated: s.op !== null, filled: s.fill !== null };
  }

  /** The claim ids whose slot is filled for the intent being built, in slot order (the widened withhold and the BOARD_FULL episode read these, Task 14). */
  filledClaimIds(): readonly string[] {
    return [...this.slots.values()].filter((s) => s.fill !== null).map((s) => s.claimId);
  }

  /**
   * Task 14 (buildAndJournal's recovery rounds): the entries and the slots, detached, as they were before the
   * build's first take. meta.outbox carries neither (R4-31), so the rebuilds restore exactly this across a
   * `Outbox.fromJson` — an allocated claim id keeps its seq across the rebuild (PRO-09), an unfilled allocated
   * slot keeps its id, and the initiates flags survive.
   */
  snapshotForRebuild(): { entries: Array<{ draft: OpDraft; op: Op | null }>; slots: ReadonlyArray<{ claimId: string; initiates: boolean; op: ClaimSlot['op'] }> } {
    return {
      entries: this.entries.map((e) => ({ draft: copyOf(e.draft), op: e.op === null ? null : (JSON.parse(canonicalJson(e.op as unknown as Json)) as Op) })),
      slots: [...this.slots.values()].map((s) => ({ claimId: s.claimId, initiates: s.initiates, op: s.op === null ? null : { ...s.op } })),
    };
  }

  /** The inverse of snapshotForRebuild: the entries are replaced, the slots are rebuilt from the snapshot (fills stay cleared — the next round's EMIT refills them). */
  resetForRebuild(b: { entries: Array<{ draft: OpDraft; op: Op | null }>; slots: ReadonlyArray<{ claimId: string; initiates: boolean; op: ClaimSlot['op'] }> }): void {
    this.slots = new Map(b.slots.map((s) => [s.claimId, { claimId: s.claimId, initiates: s.initiates, fill: null, op: s.op === null ? null : { ...s.op }, entryId: null }]));
    this.entries = normalize(b.entries.map(checkEntry));
    for (const e of this.entries) {
      if (e.draft.type !== 'claim') continue;
      const s = this.slots.get(String((e.draft as { claim_id?: unknown }).claim_id ?? ''));
      if (s !== undefined && e.op !== null) {
        s.op = parseOpId(e.op.id);
        s.entryId = e.op.id;
      }
    }
  }

  /**
   * EMIT's content for the intent being built. The fill must form a valid claim op (TypeError, with nothing
   * changed, when not); a kept id is reused (PRO-09) — with one, the entry is materialized under it at once, so
   * take()'s out stays in seq order. Every build starts at clearClaimFills().
   */
  fillClaim(claimId: string, content: Omit<ClaimOp, 'id'>): void {
    const slot = this.slots.get(claimId);
    if (slot === undefined) throw new RangeError(`outbox: fillClaim of ${JSON.stringify(claimId)} has no slot`);
    const fill: Omit<ClaimOp, 'id'> = { ...content, claim_id: claimId };
    materialize(claimSlotDraft(fill), widestId(PROBE_SELF));
    slot.fill = fill;
    const draft = copyOf(fill as unknown as OpDraft);
    const keptId = slot.op !== null ? formatOpId(slot.op) : null;
    const entry: PendingOp = { draft, op: keptId !== null ? materialize(draft, keptId) : null };
    const at = this.entries.findIndex((e) => isClaimOf(e.draft, claimId));
    if (at < 0) this.entries.push(entry);
    else this.entries[at] = entry;
    this.entries = normalize(this.entries);
  }

  /** At the start of every intent build: the fills of the last build do not carry over. */
  clearClaimFills(): void {
    for (const s of this.slots.values()) s.fill = null;
  }

  /**
   * Task 14 (publish wiring): the fills of this build were computed with a nominal `anchor` (the leased tip,
   * before the code commit existed); the commit that now carries them replaces it. The ranges and base blobs are
   * already final (tree(C) is the tree the recomputation ran against), so only the anchor field changes; each
   * re-filled entry is re-materialized under its kept id (PRO-09).
   */
  reanchorFills(from: string, to: string): void {
    for (const s of this.slots.values()) {
      if (s.fill === null || s.fill.anchor !== from) continue;
      this.fillClaim(s.claimId, { ...s.fill, anchor: to });
    }
  }

  /** Unfills the slot for the intent being built and keeps it (a failed drift re-anchor is retried at the next push, R4-32); the slot keeps any allocated id. */
  dropClaim(claimId: string): void {
    const slot = this.slots.get(claimId);
    if (slot !== undefined) slot.fill = null;
  }

  /** Forgets the slot: the draft was discarded, its op landed, or the claim was rejected. The slot's entry leaves with it. */
  removeClaimSlot(claimId: string): void {
    this.slots.delete(claimId);
    this.entries = this.entries.filter((e) => !isClaimOf(e.draft, claimId));
  }

  /**
   * The slot's op id now (verify pass V-10, Plan 6's O-1): allocated from the allocator as take() would at the
   * first placement (PRO-09) when the slot has none, else the kept id. Idempotent. Not persisted (toJson omits
   * slots, R4-31): after a restart the slot allocates afresh (a display-only cid change, R6-13's cost).
   */
  allocateClaimSlot(claimId: string, alloc: SeqAllocator, self: Self): string {
    const slot = this.slots.get(claimId);
    if (slot === undefined) throw new RangeError(`outbox: allocateClaimSlot of ${JSON.stringify(claimId)} has no slot`);
    if (slot.op === null) {
      const seq = alloc.next();
      const floor = this.maxOwnSeq(self);
      if (!Number.isSafeInteger(seq) || seq <= floor) throw new RangeError(`outbox: allocated seq ${String(seq)} does not rise above ${String(floor)}`);
      slot.op = { peer: self.peer, epoch: self.epoch, seq };
    }
    return formatOpId(slot.op);
  }

  /** Queues a draft; it gets its seq on first placement. TypeError when it cannot form a valid op line. */
  add(draft: OpDraft): void {
    materialize(draft, widestId(PROBE_SELF));
    this.entries.push({ draft: copyOf(draft), op: null });
  }

  /**
   * One pending op per record (HLD-10, R3-25): an earlier draft of the same hold_id without a seq is replaced in place (its
   * queue position kept); else the draft is appended (after an allocated op of that record, which keeps its id, PRO-09).
   * TypeError, with nothing changed, when it cannot form a valid op line.
   */
  replaceHold(draft: Omit<HoldOp, 'id'>): void {
    materialize(draft, widestId(PROBE_SELF));
    const at = this.entries.findIndex((e) => e.op === null && holdOf(e.draft, draft.hold_id));
    const entry: PendingOp = { draft: copyOf(draft), op: null };
    if (at < 0) this.entries.push(entry);
    else this.entries[at] = entry;
  }

  /** The newest pending (unlanded) draft or op of record holdId, as a draft copy; null when none. */
  pendingHold(holdId: string): Omit<HoldOp, 'id'> | null {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const d = this.entries[i]!.draft;
      if (holdOf(d, holdId)) return copyOf(d) as Omit<HoldOp, 'id'>;
    }
    return null;
  }

  /**
   * The newest allocated (sent or placed, not landed) op of record holdId; null when none. mirrorSync chains the next draft
   * on its rev (prevRev = the rev of r's newest allocated pending op, else the folded rev, R3-26; Plan 3 Task 4).
   */
  allocatedHold(holdId: string): HoldOp | null {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i]!;
      if (e.op !== null && e.op.type === 'hold' && e.op.hold_id === holdId) return JSON.parse(canonicalJson(e.op as unknown as Json)) as HoldOp;
    }
    return null;
  }

  /**
   * Allowed ops (PRO-45) in seq order within the caps; allocates seqs on first placement (event drafts get
   * cid = eventCid(id, kind)). The room is clamped to the ops.jsonl caps (1,000 ops, 64 KiB, PRO-03); the
   * first allowed op that does not fit ends the take, so later ops never jump ahead (oldest seq first,
   * PRO-06), and an op left out is not allocated a seq. `states` are every active push state; an op leaves
   * only if each allows it (allowedInAll; `[]` is ok). Ops not allowed stay, unallocated ones without a
   * seq. An op allocated under another (peer, epoch) can never fold valid for this writer (PRO-16); it is
   * placed again as a fresh draft. room.withhold (PRO-06: record-creating hold drafts at the 5,000-record cap) skips the
   * entries it names like ops the states do not allow: an unallocated one stays without a seq, later ones keep seq order.
   * A filled claim slot's entry is placed like any op (X-26): only filled, under the slot's kept id once one was
   * allocated (PRO-09, the current fill re-materialized under it), an unfilled slot waits.
   */
  take(states: readonly PushState[], self: Self, alloc: SeqAllocator, room: Room): Op[] {
    checkStates(states); // a malformed state list is refused before anything changes
    const maxOps = capOf(room.maxOps, OPS_MAX_LINES);
    const maxBytes = capOf(room.maxBytes, OPS_MAX_BYTES);
    if (this.entries.some((e) => e.op !== null && !isOwn(e.op, self))) {
      this.entries = normalize(this.entries.map((e) => (e.op !== null && !isOwn(e.op, self) ? { draft: e.draft, op: null } : e)));
    }
    const widest = widestId(self);
    let floor = this.maxOwnSeq(self);
    const out: Op[] = [];
    let bytes = 0;
    try {
      for (const e of this.entries) {
        const slot = this.slotOf(e);
        if (slot !== undefined && slot.fill === null) continue;   // an unfilled slot waits for EMIT (R4-32)
        if (!allowedInAll(e.draft, states)) continue;
        if (room.withhold !== undefined && room.withhold(e.draft)) continue;
        if (out.length >= maxOps) break;
        const size = e.op !== null ? lineBytes(e.op) : lineBytes(materialize(e.draft, widest));
        if (bytes + size > maxBytes) break;
        if (e.op === null) {
          e.op = mint(e.draft, alloc, self, floor);
          floor = seqOf(e.op);
        }
        if (slot !== undefined) {
          slot.op = parseOpId(e.op.id);   // the id the slot keeps across rebuilds (PRO-09)
          slot.entryId = e.op.id;
        }
        bytes += lineBytes(e.op);
        out.push(e.op);
      }
    } finally {
      this.entries = normalize(this.entries); // newly allocated entries join the allocated segment
    }
    return out;
  }

  /**
   * After an own intent with writer seq w landed: drop its ops; renumber every op with seq < w that was not
   * in it (order kept; cids recomputed) — the fold's last_seq of this epoch is now ≥ w, so those ids would
   * fold as no-ops (PRO-09). The slot of a landed claim op is removed (X-26: the claim is on the board; a
   * later EMIT of the same claim_id needs a new slot); an allocated slot not in the intent is renumbered
   * like any op (R4-32).
   */
  landed(intentOpIds: ReadonlySet<string>, writerSeq: number, alloc: SeqAllocator, self: Self): void {
    const floor = Math.max(this.maxOwnSeq(self), writerSeq);
    for (const [claimId, s] of this.slots) {
      if (s.entryId !== null && intentOpIds.has(s.entryId)) {
        this.slots.delete(claimId);   // its op landed (X-26)
        this.landedSlots.push({ claimId, opId: s.entryId });
      }
    }
    this.entries = this.entries.filter((e) => e.op === null || !intentOpIds.has(e.op.id));
    this.renumber((op) => seqOf(op) < writerSeq, alloc, self, floor);
  }

  /** PRO-09's second rule: at intent build, every op whose seq is ≤ the folded last_seq of its own epoch gets a new seq (order kept). */
  renumberAtOrBelow(lastSeq: number, alloc: SeqAllocator, self: Self): void {
    this.renumber((op) => seqOf(op) <= lastSeq, alloc, self, Math.max(this.maxOwnSeq(self), lastSeq));
  }

  /**
   * Removes every entry whose draft matches (e.g. an unpublished HOST_THROTTLED event once the mode is normal,
   * PRO-55); returns the count. A slotted claim entry is never removed here: its slot manages it (X-26).
   */
  drop(pred: (d: OpDraft) => boolean): number {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => this.slotOf(e) !== undefined || !pred(e.draft));
    return before - this.entries.length;
  }

  /**
   * Some queued op may leave while every state in `states` holds (PRO-42's "allowed outbox ops"; `[]` is ok); the drafts
   * `withhold` names do not count (PRO-06: false when only withheld drafts remain), and of the claim entries only an
   * initiating slot counts (R4-35: a re-anchor or a build-time slot never initiates a push). An initiating slot counts
   * filled or not (EMIT fills at the build its initiation caused; an unfilled one probes as the `claim` type it will
   * emit), and a filled one probes with its real draft, so the withhold sees its claim_id (R4-30).
   */
  pendingAllowed(states: readonly PushState[], withhold?: (d: OpDraft) => boolean): boolean {
    checkStates(states); // a malformed state list throws even on an empty outbox
    for (const s of this.slots.values()) {
      if (!s.initiates) continue;
      const d: OpDraft = s.fill !== null ? claimSlotDraft(s.fill) : ({ type: 'claim' } as unknown as OpDraft);
      if (!allowedInAll(d, states)) continue;
      if (withhold !== undefined && s.fill !== null && withhold(d)) continue;
      return true;
    }
    return this.entries.some((e) => {
      if (this.slotOf(e) !== undefined) return false;   // counted above, by its slot
      if (!allowedInAll(e.draft, states)) return false;
      return withhold === undefined || !withhold(e.draft);
    });
  }

  get size(): number {
    return this.entries.length;
  }

  /**
   * Copies of every entry's draft, in outbox order (allocated ones first, by seq). A new Outbox of these drafts with no
   * op is the same queue with every seq released: a re-anchor rebuilds the outbox under its new epoch this way (PRO-25).
   * A slotted claim entry never leaves through here — its slot is the only claim path (X-26) and a rebuild that took
   * these drafts would resurrect the claim as an ordinary op (R4-31's "no draft and no slot" after a restart).
   */
  drafts(): OpDraft[] {
    return this.entries.filter((e) => this.slotOf(e) === undefined).map((e) => copyOf(e.draft));
  }

  /** meta.outbox: `{ entries: [{ draft, op }] }` in outbox order (ruling R-14); every claim slot's entry is omitted (R4-31). */
  toJson(): Json {
    return { entries: this.entries.filter((e) => this.slotOf(e) === undefined).map((e) => ({ draft: e.draft as unknown as Json, op: e.op as unknown as Json })) };
  }

  /** The inverse of toJson. Anything malformed throws TypeError: a dropped entry would be a lost op. */
  static fromJson(j: Json): Outbox {
    if (typeof j !== 'object' || j === null || Array.isArray(j)) throw new TypeError('outbox: meta.outbox must be an object');
    const list = j['entries'];
    if (!Array.isArray(list)) throw new TypeError('outbox: meta.outbox.entries must be an array');
    return new Outbox(
      list.map((x) => {
        if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new TypeError('outbox: an entry must be an object');
        return { draft: x['draft'] as unknown as OpDraft, op: (x['op'] ?? null) as unknown as Op | null };
      }),
    );
  }

  /**
   * The highest seq this outbox holds under self's (peer, epoch); 0 when none. The publish's seq allocator starts above
   * it as well as above meta.seq_next, so an allocation the state never persisted can never make a writer seq ≤ an op
   * seq (PRO-09; Task 14 round 1). An allocated claim slot's kept id is held too.
   */
  maxOwnSeq(self: Self): number {
    const m = this.entries.reduce((m, e) => (e.op !== null && isOwn(e.op, self) ? Math.max(m, seqOf(e.op)) : m), 0);
    return [...this.slots.values()].reduce((m, s) => (s.op !== null ? Math.max(m, s.op.seq) : m), m);
  }

  /**
   * New seqs, in their current order, for the allocated ops matching `pred`; they move after the other
   * allocated ones. Every new seq must rise above `floor` (the landed writer seq or the folded last_seq, and
   * every seq held): a lower one would fold as a no-op again or reuse an id. An allocated slot without an
   * entry (allocateClaimSlot ran, EMIT has not filled) renumbers too (R4-32), after the entry ops.
   */
  private renumber(pred: (op: Op) => boolean, alloc: SeqAllocator, self: Self, floor: number): void {
    const moving = this.entries.filter((e) => e.op !== null && pred(e.op));
    const bare = [...this.slots.values()].filter((s) => s.op !== null && s.entryId === null && pred({ id: formatOpId(s.op) } as unknown as Op));
    if (moving.length === 0 && bare.length === 0) return;
    const movingSet = new Set(moving);
    const allocated = this.entries.filter((e) => e.op !== null && !movingSet.has(e));
    const rest = this.entries.filter((e) => e.op === null);
    let f = floor;
    const renumbered = moving.map((e) => {
      const op = mint(e.draft, alloc, self, f);
      f = seqOf(op);
      return { draft: e.draft, op };
    });
    this.entries = [...allocated, ...renumbered, ...rest];
    // A slot's entry was replaced by the renumbered one: keep its kept id (PRO-09) pointed at the new op id.
    const byOld = new Map(moving.map((e, i) => [e.op!.id, renumbered[i]!.op]));
    for (const s of this.slots.values()) {
      if (s.entryId === null) continue;
      const moved = byOld.get(s.entryId);
      if (moved === undefined) continue;
      s.entryId = moved.id;
      s.op = parseOpId(moved.id);
    }
    for (const s of bare) {
      const seq = alloc.next();
      if (!Number.isSafeInteger(seq) || seq <= f) throw new RangeError(`outbox: allocated seq ${String(seq)} does not rise above ${String(f)}`);
      s.op = { peer: self.peer, epoch: self.epoch, seq };
      f = seq;
    }
  }

  /** The slot that owns the claim entry `e`; undefined for a non-claim entry or a claim draft without a slot. */
  private slotOf(e: PendingOp): ClaimSlot | undefined {
    if (e.draft.type !== 'claim') return undefined;
    return this.slots.get(String((e.draft as { claim_id?: unknown }).claim_id ?? ''));
  }
}

/** A fresh seq for `draft` from the counter; one that does not rise above `floor` would reuse or reorder ids (PRO-08). */
function mint(draft: OpDraft, alloc: SeqAllocator, self: Self, floor: number): Op {
  const seq = alloc.next();
  if (!Number.isSafeInteger(seq) || seq <= floor) throw new RangeError(`outbox: allocated seq ${String(seq)} does not rise above ${floor}`);
  return materialize(draft, formatOpId({ peer: self.peer, epoch: self.epoch, seq }));
}

/** A detached copy, so a caller mutating its draft later cannot change a queued op. */
const copyOf = (d: OpDraft): OpDraft => JSON.parse(canonicalJson(d as unknown as Json)) as OpDraft;

/** Validates one entry: the draft forms a valid op, and an allocated op is exactly that draft under its id. */
function checkEntry(e: PendingOp): PendingOp {
  if (typeof e !== 'object' || e === null) throw new TypeError('outbox: an entry must be an object');
  const { op } = e;
  materialize(e.draft, widestId(PROBE_SELF));
  const draft = copyOf(e.draft);
  if (op === null) return { draft, op: null };
  if (typeof op !== 'object' || Array.isArray(op) || typeof op.id !== 'string' || parseOpId(op.id) === null) {
    throw new TypeError('outbox: an allocated entry needs an op with an op id');
  }
  const expected = materialize(draft, op.id);
  if (canonicalJson(expected as unknown as Json) !== canonicalJson(op as unknown as Json)) {
    throw new TypeError(`outbox: op ${op.id} does not match its draft`);
  }
  return { draft, op: expected };
}

/** Allocated entries by increasing seq (an id held twice is corrupt), then the unallocated ones in order. */
function normalize(entries: PendingOp[]): PendingOp[] {
  const allocated = entries.filter((e) => e.op !== null);
  const ids = new Set(allocated.map((e) => (e.op as Op).id));
  if (ids.size !== allocated.length) throw new TypeError('outbox: one op id is held by two entries');
  allocated.sort((a, b) => seqOf(a.op as Op) - seqOf(b.op as Op));
  return [...allocated, ...entries.filter((e) => e.op === null)];
}

/** The claim draft of `fill` under the probe id (materialize re-ids it): exactly what take() places for the slot. */
function claimSlotDraft(fill: Omit<ClaimOp, 'id'>): OpDraft {
  return { ...fill, id: widestId(PROBE_SELF) } as unknown as OpDraft;
}

/** Is `d` the claim draft of claimId? */
function isClaimOf(d: OpDraft, claimId: string): boolean {
  return d.type === 'claim' && (d as { claim_id?: unknown }).claim_id === claimId;
}
