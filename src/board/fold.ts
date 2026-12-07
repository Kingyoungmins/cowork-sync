// The fold (02-protocol §3.3, §3.4, §3.9; PRO-14…PRO-16, PRO-20, PRO-22, PRO-23, PRO-25…PRO-29, PRO-39, PRO-47,
// PRO-48; glossary §7, §24 default 9; rulings R-12, R-13).
//
// foldCommit is the 7-step algorithm for one board commit: pure (the previous state is never mutated), total
// (any BoardDraft folds; malformed input is a no-op, never an exception) and deterministic. It reads only its
// draft: no clock, no network, no local seat state. Plan 2 implements the effects of join, leave, seat_start,
// seat_end, event, caps and save; claim, release, request, request_status, answer, note and presume_absent are
// generically checked and then fold as no-ops, so claims, requests and notes stay empty (R-12). Plan 3 Task 3 adds
// the `hold` row (PRO-21: owner, prev_rev, the local_only stub and the held/ subtree rules; the effect stores the
// latest op with its owner and terminal_height; by controller ruling a terminal record stays terminal and keeps its
// first terminal_height, see applyHold), its own-rejection reasons (PRO-24) and its compaction (PRO-27).
//
// Folder walks a real board's first-parent chain: incrementally from a persisted (board, state), or, for a
// joiner or lost state, from the newest checkpoint at or below the tip, trusted (glossary §24 default 9).
// Every checkpoint height it folds is compared byte for byte; a mismatch is refolded once from the newest
// checkpoint this Folder byte-verified on the chain, else from genesis (P2-REFOLD), and one that persists
// sets checkpointMismatch (PRO-28, R-13). The verification is exported and restored across restarts
// (P2-FOLDPERSIST).
import { isOid, type Oid } from '../git/oid.js';
import type { GitRepo } from '../git/repo.js';
import { validId, validPathSyntax } from '../sec/validators.js';
import type { ClaimLabel } from './ops.js';
import { readBoardCommit, RemoteContentError, type BoardCommitData, type BoardDraft, type WriterId } from './boardCommit.js';
import { canonicalBytes, type Json } from './canonicalJson.js';
import { parseOpId, type EpochId, type OpId, type PeerId } from './ids.js';
import {
  CLAIM_RELEASE_REASONS, OPS_MAX_BYTES, OPS_MAX_LINES, isAbsentPathForm, parseHoldFields, parseOpLine, PLAN2_FOLDED_TYPES, REASON_CODE_RE,
  type EventKind, type HoldOp, type HoldOpGuard, type JoinOp, type Op, type OpType, type TeamCaps, type ClaimOp, type ReleaseOp,
} from './ops.js';
import { PROTO, type ProtocolJson } from './protocol.js';

export interface PeerRec {
  epoch: EpochId; status: 'active' | 'left' | 'absent'; retired_epochs: EpochId[];
  display: string; plugin_version: string; plugin_sha: string; regionSpec: string;
  config_fingerprint: Json; coauthor_optin: false | string; last_seq: number; last_height: number;
}
export interface FoldEvent { kind: EventKind; refs: string[]; reason_code: string; op_id: string; height: number; }
/**
 * FoldState.holds[hold_id] (02-protocol §3.3 "holds"; PRO-21, R3-24): the latest valid op's fields except id, type and
 * prev_rev, plus owner (the writer of the creating op) and terminal_height (the height of the op that entered a terminal
 * state; present exactly while the state is terminal). No blob oid and no text field (PRO-05).
 */
export interface FoldedHold {
  rev: number; kind: HoldOp['kind']; residence: HoldOp['residence']; state: HoldOp['state']; offer: HoldOp['offer'];
  guards: HoldOpGuard[]; paths: string[]; origin: string; cs_ids: string[]; peer_authors: string[]; local_only: boolean;
  owner: PeerId; terminal_height?: number;
}
/** A go-first grant on a claim record (glossary §3.3) — Task 5 type-only; Task 8 adds the grant effects (R4-26). */
export interface ClaimGrant { req_id: string; grantee: { peer: string; epoch: string; seat: string }; cs_id: string; since_height: number; }
/**
 * The claim record of the fold — Task 5 type-only; Task 8 fills FoldState.claims with it (R4-26, A-2). release_reason is
 * one of CLAIM_RELEASE_REASONS or the fold-derived 'superseded' (plan §Interfaces; parseFold refuses any other value).
 */
export interface ClaimRec {
  path: string; anchor: string; base_blob: string | null; ranges: Array<[number, number]>; tombstones: Array<{ anchor: string; ranges: Array<[number, number]> }>;
  granularity: 'symbol' | 'block' | 'file'; label: ClaimLabel; regionSpec: string; cs_id: string;
  holder: { peer: string; epoch: string; seat: string; agent: string }; op_id: string;
  state: 'HELD' | 'STALE' | 'RELEASED'; release_reason?: ReleaseOp['reason'] | 'superseded'; terminal_height?: number;
  reserved_for_req?: string; grant?: ClaimGrant;
}
export interface FoldState {
  v: 1; height: number; proto: number; teamRegionSpec: string;
  caps: TeamCaps | null;
  peers: Record<PeerId, PeerRec>;
  /** Keyed `<peer>/<epoch>/<seat_id>`. */
  seats: Record<string, { status: 'live' | 'ended'; permission_mode: string; ended_height?: number }>;
  /** Keyed claim_id (Plan 4 Task 8, R4-25); empty until then. */
  claims: Record<string, ClaimRec>; requests: Record<string, Json>; notes: Record<string, Json>;
  /** Keyed by hold_id (Plan 3 Task 3). */
  holds: Record<string, FoldedHold>;
  /** Keyed by the cid the op carried (never re-derived). */
  events: Record<string, FoldEvent>;
  last_save: { save_commit: string; saved_live: string; chain_base: string; height: number } | null;
  /** Claims, requests, holds, events, notes and ended seats (02-protocol §2 "record"; holds included, PRO-06). */
  record_count: number;
}
/**
 * Why an own op folded as a no-op (PRO-24 fold reasons). generic: step 3b (writer, seq or epoch: PRO-24 first bullet,
 * renumber), for every type, `hold` included; type: the op failed its schema (type 'unknown' for an unknown type) or its
 * type-specific validity — for a `hold` op, a writer that is not the record's owner or an op that would take a terminal
 * record back to a non-terminal state; prev_rev: a hold op whose prev_rev is not the folded rev (null on create);
 * validator: an own `hold` line that fails parsing (a SEC-35 validator, a malformed field, over 16 KiB); held_subtree: a
 * non-terminal, non-local_only hold op with paths whose carrying tree has no held/<hold_id>/; local_only_stub: a
 * local_only hold op whose carrying tree has held/<hold_id>/.
 */
export type OwnRejectionReason = 'generic' | 'type' | 'prev_rev' | 'validator' | 'held_subtree' | 'local_only_stub';
/**
 * An op of a commit written by this peer that folded as a no-op (02-protocol §2 "own-op rejection"). holdId: the hold_id
 * of a `hold` op (null for every other type, and for a hold line without a valid hold_id); foldedRev: that record's folded
 * rev when the op was folded (null when the fold holds no record of that id, and for every other type). A line without a
 * parsable op id is not reported, and lines past the first 1,000 / 64 KiB are not read at all.
 */
export interface OwnRejection { opId: string; type: OpType | 'unknown'; reason: OwnRejectionReason; holdId: string | null; foldedRev: number | null; }
/**
 * Plan 8a (R-V03; 12 §2 "op verdict", §9.7 item 1): what the fold decided for one ops.jsonl line, for every writer.
 * effective: applied by a type with an effect in this build (PLAN2_FOLDED_TYPES, which holds `hold` since Plan 3 Task 3);
 * unfolded: generic- and type-valid, folded as a deterministic no-op (a type outside PLAN2_FOLDED_TYPES, R-12); rejected:
 * the rest.
 */
export type OpVerdictKind = 'effective' | 'unfolded' | 'rejected';
export interface OpVerdict {
  /** 0-based index into BoardDraft.opsLines. */
  line: number;
  /** The parsed op's id; null when the fold did not parse the line (malformed, or never read). */
  opId: string | null;
  type: OpType | 'unknown';
  verdict: OpVerdictKind;
  /**
   * Only with 'rejected': malformed = parseOpLine or parseOpId null (a `hold` line that fails its validators included: the
   * own-rejection reason 'validator'); generic = genericOk false, a line past the 1,000-line/64 KiB loop bounds or a commit
   * without an attributable writer (such lines are never parsed: opId null, type 'unknown'); type = step 3c refused the op
   * (applyOp false, or for a `hold` op any applyHold reason: type, prev_rev, held_subtree, local_only_stub).
   */
  reason?: 'malformed' | 'generic' | 'type';
}
/**
 * landedOwnOpIds: this peer's ops of the commit that folded without rejection (disjoint from ownRejections).
 * compactedHolds: the hold ids PRO-27 compaction dropped at this height, sorted ([] unless h ≡ 0 mod 256); the writer of
 * the commit removes their held/ subtrees in it (holdsCompactedAt predicts them).
 * opVerdicts (Plan 8a, R-V03): one entry per opsLines element, in line order; independent of `self`.
 */
export interface FoldStepResult {
  state: FoldState; ownRejections: OwnRejection[]; landedOwnOpIds: string[]; protoMismatch: boolean; compactedHolds: string[]; opVerdicts: OpVerdict[];
}

export const CHECKPOINT_EVERY = 256;
export const COMPACT_AGE = 512;
export const K_EVICT = 200;
export const REPLAY_MAX = 255;

const CONFLICT_KINDS: ReadonlySet<string> = new Set<EventKind>(['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'breach']);
const EVENT_KINDS: ReadonlySet<string> = new Set<EventKind>(['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'breach', 'freeze', 'unfreeze', 'incident', 'nonretryable', 'health']);
const OP_TYPES: ReadonlySet<string> = new Set<OpType>([
  'join', 'leave', 'caps', 'seat_start', 'seat_end', 'claim', 'release', 'request', 'request_status', 'answer', 'note', 'presume_absent', 'hold', 'event', 'save',
]);
const HOST_THROTTLED = 'HOST_THROTTLED';
/** An H() value: 8 Crockford base32 characters. */
const CID_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
/** The terminal hold states (glossary §9; record.ts's TERMINAL_STATES, which src/board cannot import). */
const HOLD_TERMINAL: ReadonlySet<string> = new Set<HoldOp['state']>(['SUBSUMED', 'GONE', 'RESOLVED_PUBLISH', 'RESOLVED_DISCARD']);

type Seat = FoldState['seats'][string];
type Obj = Record<string, unknown>;

const has = (o: object, k: string): boolean => Object.hasOwn(o, k);
const isInt = (x: unknown, min: number): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min;

function peerOf(s: FoldState, peer: string): PeerRec | undefined {
  return has(s.peers, peer) ? s.peers[peer] : undefined;
}

/** The empty state B0 folds onto (height −1): teamRegionSpec starts as the genesis protocol.json value (PRO-48). */
export function initialFoldState(protocol: ProtocolJson): FoldState {
  return {
    v: 1, height: -1, proto: isInt(protocol.proto, 0) ? protocol.proto : 0, teamRegionSpec: protocol.regionSpec, caps: null,
    peers: {}, seats: {}, claims: {}, requests: {}, holds: {}, notes: {}, events: {}, last_save: null, record_count: 0,
  };
}

/** A Cowork-Writer the fold can attribute: two 128-bit hex ids and a seq >= 1 (else every op is a no-op). */
function validWriter(w: WriterId | null): WriterId | null {
  if (w === null || typeof w !== 'object') return null;
  return validId('hex128', w.peer) && validId('hex128', w.epoch) && isInt(w.seq, 1) ? w : null;
}

/**
 * Step 3b (PRO-16): the op is the writer's (peer, epoch); its seq is below the writer seq, above the previous
 * op of the writer in this commit and above last_seq when the writer's epoch is the recorded one; the epoch
 * is not retired; and it is active, or the op is a join. Checked against the state as the commit has changed
 * it so far (a join of a new epoch makes later ops of the commit count against the new epoch).
 */
function genericOk(s: FoldState, w: WriterId, id: OpId, prevSeq: number, type: OpType): boolean {
  if (id.peer !== w.peer || id.epoch !== w.epoch) return false;
  if (id.seq >= w.seq || id.seq <= prevSeq) return false;
  const rec = peerOf(s, w.peer);
  if (rec !== undefined) {
    if (rec.retired_epochs.includes(w.epoch)) return false;
    if (rec.epoch === w.epoch && id.seq <= rec.last_seq) return false;
  }
  return type === 'join' || (rec !== undefined && rec.epoch === w.epoch && rec.status === 'active');
}

function endSeats(s: FoldState, peer: string, epoch: string, h: number): void {
  const prefix = `${peer}/${epoch}/`;
  for (const [key, seat] of Object.entries(s.seats)) {
    if (key.startsWith(prefix) && seat.status === 'live') s.seats[key] = { status: 'ended', permission_mode: seat.permission_mode, ended_height: h };
  }
}

/**
 * The join row of the §3.3 table (PRO-20): an unknown peer or a new epoch becomes the active recorded epoch
 * with last_seq := the join's seq, and a new epoch retires the previous one (its seats end; with claim inputs its
 * HELD and STALE claims become RELEASED `superseded` and grants to its seats end, grant end (c); addressed requests
 * are Plan 6's); a left or absent epoch rejoins with its last_seq kept and, with claim inputs, its STALE claims become
 * RELEASED with no release_reason (02 §3.3 names none; Task 8 Notes). The announced fields are recorded every time.
 * `claimsOn` is false when foldCommit has no claim inputs: every claim effect is skipped as in Plan 2 (R4-26).
 */
function applyJoin(s: FoldState, w: WriterId, op: JoinOp, seq: number, h: number, claimsOn: boolean): void {
  const cf = op.config_fingerprint;
  const fields = {
    display: op.display, plugin_version: op.plugin_version, plugin_sha: op.plugin_sha, regionSpec: op.regionSpec,
    config_fingerprint: { filters: Object.fromEntries(Object.entries(cf.filters)), autocrlf: cf.autocrlf, eol_attrs: cf.eol_attrs, git: cf.git } as Json,
    coauthor_optin: op.coauthor_optin,
  };
  const rec = peerOf(s, w.peer);
  if (rec === undefined) {
    s.peers[w.peer] = { epoch: w.epoch, status: 'active', retired_epochs: [], ...fields, last_seq: seq, last_height: -1 };
    return;
  }
  if (rec.epoch !== w.epoch) {
    // 02-protocol §3.3 join effects (Task 16, PRO-25's fold half, T-PRO-40): the superseded epoch's own claims
    // release — the writer's new epoch re-claims what survives (recover's PRO-25 rebuild). A release op written
    // by an older epoch skips (PRO-30), so this is the one place an old epoch's claims leave the fold.
    if (claimsOn) {
      releaseWhere(s.claims, (c) => c.holder.peer === w.peer && c.holder.epoch === rec.epoch, 'superseded', h);
      endGrantsIn(s.claims, { kind: 'epoch_end', peer: w.peer, epoch: rec.epoch });
    }
    rec.retired_epochs.push(rec.epoch);
    endSeats(s, w.peer, rec.epoch, h);
    rec.epoch = w.epoch;
    rec.last_seq = seq;
  } else if (claimsOn && rec.status !== 'active') {
    // A left or absent (peer, epoch) is active again: its STALE claims are RELEASED (02 §3.3 join row, PRO-30).
    releaseWhere(s.claims, (c) => c.state === 'STALE' && c.holder.peer === w.peer && c.holder.epoch === w.epoch, undefined, h);
  }
  rec.status = 'active';
  Object.assign(rec, fields);
}

/**
 * Step 3c: type-specific validity and effects of a generically valid op; false = deterministic no-op. `claimsOn`
 * (foldCommit has claim inputs, R4-26): the claim effects of join, leave, seat_end and save (02 §3.3 rows; PRO-20,
 * PRO-23; grant ends (c) and (d) of §3.6); without inputs they are skipped exactly as in Plan 2.
 */
function applyOp(s: FoldState, w: WriterId, op: Op, seq: number, h: number, claimsOn: boolean): boolean {
  switch (op.type) {
    case 'join':
      applyJoin(s, w, op, seq, h, claimsOn);
      return true;
    case 'leave': {
      peerOf(s, w.peer)!.status = 'left';
      endSeats(s, w.peer, w.epoch, h);
      if (claimsOn) {
        // Its claims are RELEASED (`stop`); grants whose grantee is one of its seats end.
        releaseWhere(s.claims, (c) => c.holder.peer === w.peer && c.holder.epoch === w.epoch, 'stop', h);
        endGrantsIn(s.claims, { kind: 'epoch_end', peer: w.peer, epoch: w.epoch });
      }
      return true;
    }
    case 'seat_start': {
      const key = `${w.peer}/${w.epoch}/${op.seat_id}`;
      if (has(s.seats, key) && s.seats[key]!.status === 'live') return false;
      s.seats[key] = { status: 'live', permission_mode: op.permission_mode };
      return true;
    }
    case 'seat_end': {
      const key = `${w.peer}/${w.epoch}/${op.seat_id}`;
      const cur = has(s.seats, key) ? s.seats[key]! : undefined;
      if (cur === undefined || cur.status !== 'live') return false;
      s.seats[key] = { status: 'ended', permission_mode: cur.permission_mode, ended_height: h };
      if (claimsOn) {
        // Its claims are RELEASED (`seat_end`); grants to it end.
        releaseWhere(s.claims, (c) => c.holder.peer === w.peer && c.holder.epoch === w.epoch && c.holder.seat === op.seat_id, 'seat_end', h);
        endGrantsIn(s.claims, { kind: 'seat_end', peer: w.peer, epoch: w.epoch, seat: op.seat_id });
      }
      return true;
    }
    case 'event': {
      // PRO-22: a conflict kind whose cid is already folded is a no-op (INV-ONE-EVENT backstop).
      if (CONFLICT_KINDS.has(op.kind) && has(s.events, op.cid)) return false;
      s.events[op.cid] = { kind: op.kind, refs: [...op.refs], reason_code: op.reason_code, op_id: op.id, height: h };
      return true;
    }
    case 'caps':
      s.caps = { custom_refs: op.custom_refs, lease: op.lease, delete: op.delete, push_options: op.push_options, two_parent_ok: op.two_parent_ok };
      return true;
    case 'save':
      s.last_save = { save_commit: op.save_commit, saved_live: op.saved_live, chain_base: op.chain_base, height: h };
      if (claimsOn) {
        // PRO-23: each released_claim_ids entry held by one of the writer's own seats (HELD or STALE, its holder the
        // writer's (peer, epoch)) becomes RELEASED (`save`); other entries are skipped.
        const listed = new Set(op.released_claim_ids);
        releaseWhere(s.claims, (c, id) => listed.has(id) && c.holder.peer === w.peer && c.holder.epoch === w.epoch, 'save', h);
      }
      return true;
    case 'hold':
      // Handled by applyHold (its rejection carries a reason of its own); never reached.
      return false;
    case 'claim':
      // Handled by applyClaimRow (its rejection carries a claimReason of its own); never reached.
      return false;
    case 'release':
      // foldCommit folds a release itself (applyRelease with inputs, the Plan 2 no-op without); never reached.
      return false;

    default:
      // request, request_status, answer, note, presume_absent: no-ops until Plan 6 (R-12).
      return true;
  }
}

/**
 * The `release` row's effect (glossary §7; PRO-06: a teammate's claim_id is a no-op for this writer): each listed
 * claim that is HELD or STALE and whose holder (peer, epoch) is the writer's current (peer, epoch) becomes RELEASED —
 * a release written by an older epoch of the holder peer skips the record (02 §3.3 `release` row: "holder (peer,
 * epoch) is the writer"; PRO-30) and a RELEASED record is terminal. Others are skipped individually. Returns how
 * many qualified (0: the op is a no-op, 02 §3.3).
 */
function applyRelease(s: FoldState, w: WriterId, op: ReleaseOp, h: number): number {
  let n = 0;
  for (const cid of op.claim_ids) {
    const rec = has(s.claims, cid) ? s.claims[cid]! : undefined;
    if (rec === undefined || rec.state === 'RELEASED') continue;
    if (rec.holder.peer !== w.peer || rec.holder.epoch !== w.epoch) continue;
    releaseRec(rec, op.reason, h);
    n += 1;
  }
  return n;
}

/**
 * Makes one HELD or STALE record RELEASED at height h (02 §3.5): release_reason `reason` (none: a rejoin of an absent
 * epoch, Task 8 Notes), terminal_height h, and its grant ends (§3.6 grant end (d): the claim is released).
 */
function releaseRec(rec: ClaimRec, reason: ReleaseOp['reason'] | 'superseded' | undefined, h: number): void {
  rec.state = 'RELEASED';
  if (reason === undefined) delete rec.release_reason;
  else rec.release_reason = reason;
  rec.terminal_height = h;
  delete rec.grant;
}

/** releaseRec on every HELD or STALE record of `claims` that `pick` selects; true when one changed. In place. */
function releaseWhere(claims: Record<string, ClaimRec>, pick: (c: ClaimRec, id: string) => boolean, reason: ReleaseOp['reason'] | 'superseded' | undefined, h: number): boolean {
  let changed = false;
  for (const id of Object.keys(claims)) {
    const c = claims[id]!;
    if (c.state === 'RELEASED' || !pick(c, id)) continue;
    releaseRec(c, reason, h);
    changed = true;
  }
  return changed;
}
/** The folded hold record of `holdId` (undefined when none). */
const foldedHold = (s: FoldState, holdId: string): FoldedHold | undefined => (has(s.holds, holdId) ? s.holds[holdId] : undefined);

/**
 * The claim row of step 3c (PRO-17, PRO-24 bullet 3, 02 §3.3 `claim` row; R4-25, R4-26, R4-29), checked in the
 * order PRO-17 lists; the first failure names the rejection reason (a claimReason of its own on the returned
 * OwnClaimRejection):
 * 1. the holder is a live seat of the writer's active epoch — `holder.peer` is the writer's peer (a forged holder
 *    names another peer's seat, T-PRO-12; plan row "holder.peer = P2 on a P1 writer → validator") and the seat
 *    `<peer>/<epoch>/<seat>` is live ('validator', R4-29);
 * 2. `anchor` is the carrying commit's live code ('anchor');
 * 3. REG-08's base_blob row against the live tree's entry of the path: present → base_blob equals its blob; absent →
 *    the absent-path form ('base_blob'; R1-089);
 * 4. SEC-35's tree part (04 §3.3 class 5): every tombstone's anchor is an ancestor of the live code whose tree holds
 *    the op's path, as the resolver read it (`inputs.anchors`; 'ABSENT' otherwise, contract addition 3) ('validator');
 * 5. the claim_id is new or its record's holder is the same (peer, seat) ('validator': plan row "a claim_id whose
 *    record belongs to P2/T1 → validator"; an own-op rejection, never landed, F4-16);
 * 6. the record cap for a record-creating op (PRO-06, R4-30) ('validator');
 * 7. the overlap test (04 §3.9, R4-26; C4-40: symmetric) — the op is 'claim_overlap' when, for a partner that
 *    blocks at this op, foldOverlap(partner, op) or foldOverlap(op, partner) answered true (both pairs are in the
 *    needs). The symmetric rule makes INV-REG-NOVALID-OVERLAP (04-regions.md:635) hold whatever the claim order: an
 *    absent-path or tombstone-carrying op is also tested through its own tombstones. A partner blocks when its record is HELD now and its coordinates are the pair's: a previous-state record not
 *    re-landed earlier in this commit, or the earlier claim op of this commit that last landed it (02 §3.3, PRO-15:
 *    ops fold in line order against the state as the commit has changed it so far; F4-17).
 * parseOpLine has already checked ranges' well-formedness and the absent-path form's shape (PRO-14). Without inputs
 * (no resolver) the claim effects are skipped exactly as in Plan 2 — a no-op for its writer (R4-27).
 */
function applyClaimRow(
  s: FoldState, w: WriterId, op: ClaimOp, line: number, c: BoardDraft, inputs: ClaimFoldInputs | null,
  plan: ClaimPairPlan | null, landedAt: Map<string, number>, answered: readonly AnswerRelease[],
): OwnClaimRejection | null {
  if (inputs === null || plan === null) return null;
  const invalid = (claimReason: ClaimInvalidReason, overlaps?: string): OwnClaimRejection => {
    const r = rejectionOf(s, op, 'type') as OwnClaimRejection;
    r.claimId = op.claim_id;
    if (overlaps !== undefined) r.overlaps = overlaps;
    r.claimReason = claimReason;
    return r;
  };
  // (1) The holder: the writer's own peer, a live seat of its active epoch — or, for an op with reserved_for_req,
  // the reservation case of PRO-19 (02 §3.6): reservationValid, else 'reservation'. Before Plan 6 `answered` is
  // always empty (no `answer` op has an effect), so every reservation-shaped op folds invalid here and never reads
  // an input (claimFoldNeeds names no read for it: its holder is not the writer's peer; R4-06, OQ-21).
  const reservation = op.reserved_for_req !== undefined ? reservationRequest(s, op, w, answered) : null;
  if (op.reserved_for_req !== undefined) {
    if (reservation === null) return invalid('reservation');
  } else {
    if (op.holder.peer !== w.peer) return invalid('validator');
    const seatKey = `${w.peer}/${w.epoch}/${op.holder.seat}`;
    const seat = has(s.seats, seatKey) ? s.seats[seatKey]! : undefined;
    if (seat === undefined || seat.status !== 'live') return invalid('validator');
  }
  const holderPeer = reservation?.from.peer ?? w.peer;
  const holderEpoch = reservation?.from.epoch ?? w.epoch;
  // (2) The anchor row.
  if (op.anchor !== c.liveCode) return invalid('anchor');
  // (3) REG-08's base_blob row.
  const entry = inputs.entries.get(`${c.liveCode}:${op.path}`);
  if (entry === undefined) {
    if (!isAbsentPathForm(op)) return invalid('base_blob');
  } else if (op.base_blob === null || op.base_blob !== entry.blob) {
    return invalid('base_blob');
  }
  // (4) SEC-35's tree part.
  for (const t of op.tombstones) {
    if (!(inputs.anchors.get(t.anchor as Oid) ?? []).includes(op.path)) return invalid('validator');
  }
  // (5) The claim_id row (PRO-06 + R4-25).
  const cur = has(s.claims, op.claim_id) ? s.claims[op.claim_id]! : undefined;
  if (cur !== undefined && (cur.holder.peer !== holderPeer || cur.holder.seat !== op.holder.seat)) return invalid('validator');
  // (6) The record cap: a re-anchor or re-claim of an existing id keeps flowing.
  if (cur === undefined && recordCount(s) >= CLAIM_RECORD_CAP) return invalid('validator');
  // (7) The overlap row. The op lands with the record's granularity when it re-anchors a HELD record (02 §3.3), else
  // with its own: it is judged as it would land (re-review N-2).
  const landsAs = cur !== undefined && cur.state === 'HELD' ? cur.granularity : op.granularity;
  for (const slot of plan.slots.get(line) ?? []) {
    const rec = has(s.claims, slot.partner) ? s.claims[slot.partner]! : undefined;
    if (rec === undefined || !blocks(rec)) continue;
    const at = landedAt.get(slot.partner);
    if (slot.line === null ? at !== undefined : at !== slot.line) continue;
    if (rec.granularity !== slot.granularity) continue;   // the pair asked with the landed record's granularity (M-1)
    if (slot.opGranularity !== landsAs) continue;           // and with the op's own landed granularity (N-2)
    if (inputs.answers[slot.index] === true) return invalid('claim_overlap', slot.partner);
  }
  // Effect (02 §3.3 `claim` row). A re-anchor (a HELD record of the same holder seat) replaces anchor, base_blob,
  // ranges, tombstones, cs_id and label and clears reserved_for_req; it keeps op_id, holder (epoch and agent
  // included), granularity, regionSpec and grant — so the claim order does not move (plan claimOrder row, F4-15).
  // A re-claim (RELEASED or STALE) or a new id is the plain row: every field from the op, holder.epoch the writer's.
  const held = cur !== undefined && cur.state === 'HELD';
  const rec: ClaimRec = {
    path: op.path, anchor: op.anchor, base_blob: op.base_blob, ranges: op.ranges.map((r) => [r[0]!, r[1]!] as [number, number]),
    tombstones: op.tombstones.map((t) => ({ anchor: t.anchor, ranges: t.ranges.map((r) => [r[0]!, r[1]!] as [number, number]) })),
    granularity: held ? cur.granularity : op.granularity,
    label: { kind: op.label.kind, qualname: op.label.qualname, simple: op.label.simple, type: op.label.type, disc: op.label.disc },
    regionSpec: held ? cur.regionSpec : op.regionSpec, cs_id: op.cs_id,
    holder: held ? { ...cur.holder } : { peer: holderPeer, epoch: holderEpoch, seat: op.holder.seat, agent: op.holder.agent },
    op_id: held ? cur.op_id : op.id, state: 'HELD',
  };
  if (held && cur.grant !== undefined) rec.grant = cur.grant;
  // A valid reservation claim op stores its reserved_for_req (02 §3.5 "HELD (reserved_for_req)"); the holder's own
  // later claim op of the same claim_id re-anchors it and clears it (above: the record is rebuilt without it).
  if (reservation !== null && op.reserved_for_req !== undefined) rec.reserved_for_req = op.reserved_for_req;
  s.claims[op.claim_id] = rec;
  landedAt.set(op.claim_id, line);
  return null;
}

/** The record cap PRO-06 names (glossary §20; publish.ts's BOARD_RECORD_CAP — src/board cannot import src/engine). */
const CLAIM_RECORD_CAP = 5_000;

/** The fold's record count (claims, requests, holds, events, notes and ended seats) at the moment of the check. */
function recordCount(s: FoldState): number {
  let ended = 0;
  for (const seat of Object.values(s.seats)) if (seat.status === 'ended') ended++;
  return Object.keys(s.claims).length + Object.keys(s.requests).length + Object.keys(s.holds).length
    + Object.keys(s.events).length + Object.keys(s.notes).length + ended;
}

/**
 * The `hold` row of step 3c (PRO-21), checked in this order: the writer is the record's owner (the writer of its
 * creating op) else 'type'; prev_rev equals the folded rev (null when the fold holds no record of that id) else
 * 'prev_rev' (rev > prev_rev is the parser's); a terminal record stays terminal, else 'type'; local_only ⇒ no
 * held/<hold_id>/ in the carrying tree, else 'local_only_stub'; non-terminal ∧ ¬local_only ∧ paths ≠ [] ⇒
 * held/<hold_id>/ present, else 'held_subtree'. Effect: the record is the op's fields (without id, type, prev_rev) plus
 * owner, and terminal_height = h when the op enters a terminal state.
 *
 * Controller ruling (Plan 3 Task 3 fix round 1; spec-edit list PRO-21): a terminal hold record never returns to a
 * non-terminal state — the reviving op is the owner's own 'type' no-op — and a terminal → terminal op applies but keeps
 * the first terminal_height. A record that must hold bytes again is a new record with a new hold_id. Glossary §9 /
 * Table 1 and the registry have no transition out of a terminal state; the rule makes compaction at h a function of the
 * state before the commit at h (holdsCompactedAt), so the writer of that commit removes exactly the held/ subtrees the
 * fold drops. Returns null when the op applied.
 */
function applyHold(s: FoldState, w: WriterId, op: HoldOp, held: ReadonlySet<string>, h: number): OwnRejection | null {
  const cur = foldedHold(s, op.hold_id);
  if (cur !== undefined && cur.owner !== w.peer) return rejectionOf(s, op, 'type');
  if ((cur?.rev ?? null) !== op.prev_rev) return rejectionOf(s, op, 'prev_rev');
  const terminal = HOLD_TERMINAL.has(op.state);
  const wasTerminal = cur !== undefined && HOLD_TERMINAL.has(cur.state);
  if (wasTerminal && !terminal) return rejectionOf(s, op, 'type');
  if (op.local_only && held.has(op.hold_id)) return rejectionOf(s, op, 'local_only_stub');
  if (!terminal && !op.local_only && op.paths.length > 0 && !held.has(op.hold_id)) return rejectionOf(s, op, 'held_subtree');
  const entry: FoldedHold = {
    rev: op.rev, kind: op.kind, residence: op.residence, state: op.state, offer: op.offer,
    guards: op.guards.map((g) => ({ name: g.name, class: g.class, owner: g.owner })), paths: [...op.paths], origin: op.origin,
    cs_ids: [...op.cs_ids], peer_authors: [...op.peer_authors], local_only: op.local_only, owner: cur?.owner ?? w.peer,
  };
  if (terminal) entry.terminal_height = wasTerminal && cur.terminal_height !== undefined ? cur.terminal_height : h;
  s.holds[op.hold_id] = entry;
  return null;
}

/** An own rejection of `op` (holdId and foldedRev for a `hold` op, read from the state as the commit changed it so far). */
function rejectionOf(s: FoldState, op: Op, reason: OwnRejectionReason): OwnRejection {
  if (op.type !== 'hold') return { opId: op.id, type: op.type, reason, holdId: null, foldedRev: null };
  return { opId: op.id, type: 'hold', reason, holdId: op.hold_id, foldedRev: foldedHold(s, op.hold_id)?.rev ?? null };
}

/**
 * An own malformed line is reported only when it carries a parsable op id (else there is no op to act on): 'type', or for
 * a `hold` line 'validator' with its hold_id when that is a ULID (else null) and the folded rev of that id (PRO-24).
 */
function malformedRejection(s: FoldState, line: string): OwnRejection | null {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const id = (v as Obj)['id'];
  const type = (v as Obj)['type'];
  if (typeof id !== 'string' || parseOpId(id) === null) return null;
  if (type === 'hold') {
    const hid = (v as Obj)['hold_id'];
    const holdId = typeof hid === 'string' && validId('ulid', hid) ? hid : null;
    return { opId: id, type: 'hold', reason: 'validator', holdId, foldedRev: holdId === null ? null : (foldedHold(s, holdId)?.rev ?? null) };
  }
  return { opId: id, type: typeof type === 'string' && OP_TYPES.has(type) ? (type as OpType) : 'unknown', reason: 'type', holdId: null, foldedRev: null };
}

/** Step 6 (PRO-48): switch to X′ when every peer of R announced X′ in its latest join. */
function reevaluateTeamRegionSpec(s: FoldState): void {
  const r = rankedSet(s);
  if (r.length === 0) return;
  const x = s.peers[r[0]!]!.regionSpec;
  if (x !== s.teamRegionSpec && r.every((p) => s.peers[p]!.regionSpec === x)) s.teamRegionSpec = x;
}

/** The terminal holds of `s` with terminal_height <= h − 512, sorted; [] unless h ≡ 0 (mod 256). */
function compactableHolds(s: FoldState, h: number): string[] {
  if (h % CHECKPOINT_EVERY !== 0) return [];
  const limit = h - COMPACT_AGE;
  return Object.keys(s.holds).filter((id) => {
    const x = s.holds[id]!;
    return HOLD_TERMINAL.has(x.state) && x.terminal_height !== undefined && x.terminal_height <= limit;
  }).sort();
}

/**
 * PRO-27: the hold ids compaction drops at height h ([] unless h ≡ 0 mod 256), from the state before the commit at h
 * (s at height h − 1). Equal to foldCommit's compactedHolds there, whatever that commit carries: an op of h cannot
 * change which records are terminal with terminal_height ≤ h − 512 (a terminal record stays terminal and keeps its
 * terminal_height; a record entering a terminal state at h gets terminal_height h). The writer of the commit at h
 * removes their held/ subtrees (Task 4).
 */
export function holdsCompactedAt(s: FoldState, h: number): string[] {
  return compactableHolds(s, h);
}

/**
 * Step 7 (PRO-27, 02-protocol.md:229): drop terminal records with terminal_height <= h − 512: events (terminal at
 * creation), RELEASED claims (Plan 4 Task 8; F4-22: the 5,000-record cap counts them, so a board that never dropped
 * them would fill up for good) and terminal holds; ended seats with ended_height <= h − 512 once no non-terminal claim
 * or request references them (a HELD or STALE claim's holder seat or its grant's grantee seat; a request without a
 * terminal_height's from or to_holder seat — requests are Plan 6's and empty until then). Live seats, HELD and STALE
 * claims and non-terminal holds are never dropped. Returns the dropped hold ids, sorted.
 */
function compact(s: FoldState, h: number): string[] {
  const limit = h - COMPACT_AGE;
  for (const [cid, e] of Object.entries(s.events)) {
    if (e.height <= limit) delete s.events[cid];
  }
  for (const [id, c] of Object.entries(s.claims)) {
    if (c.state === 'RELEASED' && c.terminal_height !== undefined && c.terminal_height <= limit) delete s.claims[id];
  }
  const referenced = referencedSeats(s);
  for (const [key, seat] of Object.entries(s.seats)) {
    if (seat.status === 'ended' && seat.ended_height !== undefined && seat.ended_height <= limit && !referenced.has(key)) delete s.seats[key];
  }
  const dropped = compactableHolds(s, h);
  for (const id of dropped) delete s.holds[id];
  return dropped;
}

function countRecords(s: FoldState): number {
  return recordCount(s);
}

/** `<peer>/<epoch>/<seat>` keys the non-terminal claims and requests of `s` reference (PRO-27's ended-seat rule). */
function referencedSeats(s: FoldState): Set<string> {
  const out = new Set<string>();
  for (const c of Object.values(s.claims)) {
    if (c.state === 'RELEASED') continue;
    out.add(`${c.holder.peer}/${c.holder.epoch}/${c.holder.seat}`);
    if (c.grant !== undefined) out.add(`${c.grant.grantee.peer}/${c.grant.grantee.epoch}/${c.grant.grantee.seat}`);
  }
  for (const r of Object.values(s.requests)) {
    if (!isObj(r) || has(r, 'terminal_height')) continue;
    for (const k of ['from', 'to_holder']) {
      const x = r[k];
      if (isObj(x) && typeof x['peer'] === 'string' && typeof x['epoch'] === 'string' && typeof x['seat'] === 'string') out.add(`${x['peer']}/${x['epoch']}/${x['seat']}`);
    }
  }
  return out;
}

/**
 * 02-protocol §3.3 7-step algorithm for one commit at height prev.height + 1 (0 for B0). Pure, total, never
 * throws; compaction at h mod 256 == 0. Only the first 1,000 lines whose LF lies within the first 64 KiB
 * are read (an over-16 KiB line among them is malformed). last_seq never decreases within an epoch (a
 * stale writer seq cannot make an already folded op id valid again, PRO-16).
 */
export function foldCommit(prev: FoldState, c: BoardDraft, self: PeerId, inputs: ClaimFoldInputs | null = null): FoldStepResult {
  const s = structuredClone(prev);
  const h = prev.height + 1;
  s.height = h;
  const ownRejections: OwnRejection[] = [];
  const landedOwnOpIds: string[] = [];
  // Plan 8a (R-V03): one verdict per line, decided where the loop decides; a line the loop never reaches (no
  // attributable writer, or past the 1,000-line/64 KiB bounds) keeps this default.
  const opVerdicts: OpVerdict[] = c.opsLines.map((_, line) => ({ line, opId: null, type: 'unknown', verdict: 'rejected', reason: 'generic' }));
  // Plan 4 Task 8 (R4-26): the resolver ran before foldCommit (ClaimInputsResolver, src/claims/foldInputs.ts);
  // `inputs` carries its answers. Without it (null) the claim effects are skipped exactly as in Plan 2 (R4-27).
  // Step 2: another proto sets the local VERSION flag; folding continues (PRO-47).
  const proto = isInt(c.protocol.proto, 0) ? c.protocol.proto : 0;
  s.proto = proto;
  // Step 1: no attributable writer → every op is a no-op; go to step 5 (which then has nobody to update).
  const w = validWriter(c.writer);
  if (w !== null) {
    const own = w.peer === self;
    // The held/<hold_id>/ subtrees of the carrying commit's tree (PRO-21).
    const held: ReadonlySet<string> = new Set(Array.isArray(c.heldIds) ? c.heldIds : []);
    let prevSeq = 0;
    let bytes = 0;
    // The claim rows' pair slots, computed from (prev, c) at the first claim op (the resolver answered the same
    // claimFoldNeeds(prev, c) pairs, in order), and per claim_id the line of this commit's claim op that last
    // landed it (an in-commit partner blocks only with those coordinates, F4-17). Local to this call (INV-REG-FOLD).
    let plan: ClaimPairPlan | null = null;
    const landedAt = new Map<string, number>();
    // The answer{release} lines folded earlier in this commit (reservationValid's input, 02 §3.6): the `answer`
    // branch collects them once Plan 6 gives `answer` an effect; until then it stays empty (R4-06; Task 8 Notes).
    const answered: AnswerRelease[] = [];
    const claimsOn = inputs !== null;
    const n = Math.min(c.opsLines.length, OPS_MAX_LINES);
    for (let i = 0; i < n; i++) {
      const line = c.opsLines[i]!;
      bytes += Buffer.byteLength(line, 'utf8') + 1;
      if (bytes > OPS_MAX_BYTES) break;
      // Step 3a: schema, SEC-35 validators, registry reason codes; unknown fields ignored.
      const op = parseOpLine(line);
      if (op === null) {
        opVerdicts[i] = { line: i, opId: null, type: 'unknown', verdict: 'rejected', reason: 'malformed' };
        const r = own ? malformedRejection(s, line) : null;
        if (r !== null) ownRejections.push(r);
        continue;
      }
      const id = parseOpId(op.id);
      if (id === null) {
        // parseOpLine already refuses such an id (the line above); this guard reports it exactly as that refusal does.
        opVerdicts[i] = { line: i, opId: null, type: 'unknown', verdict: 'rejected', reason: 'malformed' };
        continue;
      }
      // Step 3b.
      const ok = genericOk(s, w, id, prevSeq, op.type);
      if (id.peer === w.peer && id.epoch === w.epoch && id.seq > prevSeq) prevSeq = id.seq;
      if (!ok) {
        opVerdicts[i] = { line: i, opId: op.id, type: op.type, verdict: 'rejected', reason: 'generic' };
        if (own) ownRejections.push(rejectionOf(s, op, 'generic'));
        continue;
      }
      // Without inputs (no resolver) claim and release keep Plan 2's no-op form: no effect, no own rejection, verdict
      // 'unfolded' and landed like every other Plan 2 no-op type (R4-26, R4-27; plan Task 8 rows "without inputs every
      // claim effect is skipped exactly as in Plan 2" and V-01 "the same commit without inputs → unfolded"; F4-16).
      if (inputs === null && (op.type === 'claim' || op.type === 'release')) {
        opVerdicts[i] = { line: i, opId: op.id, type: op.type, verdict: 'unfolded' };
        if (own) landedOwnOpIds.push(op.id);
        continue;
      }
      // Step 3c.
      let rejected: OwnRejection | null;
      if (op.type === 'hold') rejected = applyHold(s, w, op, held, h);
      else if (op.type === 'claim') {
        plan ??= inputs === null ? null : claimPairPlan(prev, c);
        rejected = applyClaimRow(s, w, op, i, c, inputs, plan, landedAt, answered);
      }
      // With inputs, a release none of whose ids qualifies is a deterministic no-op (02 §3.3 release row: "if none
      // qualify, the op is a no-op"), told to its writer (a release without inputs never gets here, above).
      else if (op.type === 'release') rejected = applyRelease(s, w, op, h) > 0 ? null : rejectionOf(s, op, 'type');
      else rejected = applyOp(s, w, op, id.seq, h, claimsOn) ? null : rejectionOf(s, op, 'type');
      if (rejected !== null) {
        // The verdict's reason is the class of the own-rejection reason: 'generic' (the step 3b class) stays 'generic';
        // every step 3c reason ('type', and a hold's 'prev_rev', 'held_subtree' or 'local_only_stub') is 'type'.
        // applyHold never returns 'generic' and 'validator' never reaches step 3c (such a line is 'malformed' at step 3a):
        // the 'generic' arm keeps the mapping total over OwnRejectionReason.
        opVerdicts[i] = { line: i, opId: op.id, type: op.type, verdict: 'rejected', reason: 'type' };
        if (own) ownRejections.push(rejected);
        continue;
      }
      opVerdicts[i] = { line: i, opId: op.id, type: op.type, verdict: PLAN2_FOLDED_TYPES.has(op.type) ? 'effective' : 'unfolded' };
      if (own) landedOwnOpIds.push(op.id);
    }
    // Step 4 (PRO-19, 02 §3.6 grant end (a)): a `Cowork-CS: <cs_id> state=closed` trailer of this commit, written by the
    // grantee's peer, ends every grant with that cs_id; with claim inputs only (R4-26).
    // The closed cs_ids are collected once and the claims walked once (ROBUST review I-2: a 1 MiB commit message can
    // carry ~10,000 trailers; one walk per trailer over 5,000 claims cost seconds per commit).
    if (claimsOn && Array.isArray(c.cs)) {
      const closed = new Set<string>();
      for (const t of c.cs) if (t.state === 'closed') closed.add(t.csId);
      if (closed.size > 0) endLandedGrants(s.claims, w.peer, closed);
    }
    // Step 5: the commit consumed a window, even when every op was a no-op.
    const rec = peerOf(s, w.peer);
    if (rec !== undefined) {
      rec.last_height = h;
      if (rec.epoch === w.epoch) rec.last_seq = Math.max(rec.last_seq, w.seq);
    }
  }
  // Step 6.
  reevaluateTeamRegionSpec(s);
  // Step 7.
  const compactedHolds = h % CHECKPOINT_EVERY === 0 ? compact(s, h) : [];
  s.record_count = countRecords(s);
  return { state: s, ownRejections, landedOwnOpIds, protoMismatch: proto !== PROTO, compactedHolds, opVerdicts };
}

/** RFC 8785 canonical JSON of the state (integers only): the checkpoint/state.json and journal bytes. */export function serializeFold(s: FoldState): Buffer {
  return canonicalBytes(s as unknown as Json);
}

const STATE_KEYS = ['caps', 'claims', 'events', 'height', 'holds', 'last_save', 'notes', 'peers', 'proto', 'record_count', 'requests', 'seats', 'teamRegionSpec', 'v'];
const PEER_KEYS = ['coauthor_optin', 'config_fingerprint', 'display', 'epoch', 'last_height', 'last_seq', 'plugin_sha', 'plugin_version', 'regionSpec', 'retired_epochs', 'status'];
const CAPS_KEYS = ['custom_refs', 'delete', 'lease', 'push_options', 'two_parent_ok'];
const EVENT_KEYS = ['height', 'kind', 'op_id', 'reason_code', 'refs'];
const SAVE_KEYS = ['chain_base', 'height', 'save_commit', 'saved_live'];
const PEER_STATUS: ReadonlySet<string> = new Set(['active', 'left', 'absent']);

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function keysAre(o: Obj, keys: readonly string[]): boolean {
  const k = Object.keys(o).sort();
  return k.length === keys.length && k.every((x, i) => x === keys[i]);
}
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

function toPeer(v: unknown): PeerRec | null {
  if (!isObj(v) || !keysAre(v, PEER_KEYS)) return null;
  const { epoch, status, retired_epochs: retired, display, plugin_version: pv, plugin_sha: ps, regionSpec, config_fingerprint: cf, coauthor_optin: co, last_seq: ls, last_height: lh } = v;
  if (typeof epoch !== 'string' || !validId('hex128', epoch) || typeof status !== 'string' || !PEER_STATUS.has(status)) return null;
  if (!isStrArray(retired) || !retired.every((e) => validId('hex128', e))) return null;
  if (typeof display !== 'string' || typeof pv !== 'string' || typeof ps !== 'string' || typeof regionSpec !== 'string') return null;
  if (co !== false && typeof co !== 'string') return null;
  if (!isInt(ls, 0) || !isInt(lh, -1)) return null;
  return {
    epoch, status: status as PeerRec['status'], retired_epochs: retired, display, plugin_version: pv, plugin_sha: ps, regionSpec,
    config_fingerprint: cf as Json, coauthor_optin: co, last_seq: ls, last_height: lh,
  };
}

function toSeat(v: unknown): Seat | null {
  if (!isObj(v) || typeof v['permission_mode'] !== 'string') return null;
  if (v['status'] === 'live' && keysAre(v, ['permission_mode', 'status'])) return { status: 'live', permission_mode: v['permission_mode'] };
  if (v['status'] === 'ended' && keysAre(v, ['ended_height', 'permission_mode', 'status']) && isInt(v['ended_height'], 0)) {
    return { status: 'ended', permission_mode: v['permission_mode'], ended_height: v['ended_height'] };
  }
  return null;
}

function toEvent(v: unknown): FoldEvent | null {
  if (!isObj(v) || !keysAre(v, EVENT_KEYS)) return null;
  const { kind, refs, reason_code: rc, op_id: opId, height } = v;
  if (typeof kind !== 'string' || !EVENT_KINDS.has(kind) || !isStrArray(refs)) return null;
  if (typeof rc !== 'string' || !REASON_CODE_RE.test(rc) || typeof opId !== 'string' || !validId('op', opId) || !isInt(height, 0)) return null;
  return { kind: kind as EventKind, refs, reason_code: rc, op_id: opId, height };
}

const HOLD_KEYS = ['cs_ids', 'guards', 'kind', 'local_only', 'offer', 'origin', 'owner', 'paths', 'peer_authors', 'residence', 'rev', 'state'];
const TERMINAL_HOLD_KEYS = [...HOLD_KEYS, 'terminal_height'].sort();

/**
 * A folded hold entry: exactly the FoldedHold keys, the op fields as parseOpLine checks them, owner a peer id, and
 * terminal_height a height (an integer ≥ 0) present exactly when the state is terminal (the fold never writes another shape).
 */
function toHold(v: unknown): FoldedHold | null {
  if (!isObj(v) || typeof v['state'] !== 'string') return null;
  const terminal = HOLD_TERMINAL.has(v['state']);
  if (!keysAre(v, terminal ? TERMINAL_HOLD_KEYS : HOLD_KEYS)) return null;
  const f = parseHoldFields(v);
  const owner = v['owner'];
  if (f === null || typeof owner !== 'string' || !validId('hex128', owner)) return null;
  const entry: FoldedHold = { ...f, owner };
  if (terminal) {
    const th = v['terminal_height'];
    if (!isInt(th, 0)) return null;
    entry.terminal_height = th;
  }
  return entry;
}

/** The parseOpLine range rule (ops.ts claimOp): each row 1-based, lo ≤ hi, sorted and disjoint. */
const claimRangesOk = (rs: readonly unknown[]): boolean => {
  for (const r of rs as ReadonlyArray<unknown>) {
    if (!Array.isArray(r) || r.length !== 2 || !isInt(r[0], 1) || !isInt(r[1], 1) || (r[0] as number) > (r[1] as number)) return false;
  }
  for (let i = 1; i < rs.length; i++) {
    if (!((rs[i - 1] as unknown as Array<number>)[1]! < (rs[i] as unknown as Array<number>)[0]!)) return false;
  }
  return true;
};

const CLAIM_REC_KEYS = ['anchor', 'base_blob', 'cs_id', 'granularity', 'holder', 'label', 'op_id', 'path', 'ranges', 'regionSpec', 'state', 'tombstones'];
/** The optional keys of a claim record: grant and reserved_for_req on any state; release_reason and terminal_height
 *  only on a RELEASED record (terminal_height required there; release_reason absent after an absent epoch's rejoin). */
const CLAIM_REC_OPTIONAL = new Set(['grant', 'reserved_for_req', 'release_reason', 'terminal_height']);
const CLAIM_LABEL_KEYS = ['disc', 'kind', 'qualname', 'simple', 'type'];
const CLAIM_HOLDER_KEYS = ['agent', 'epoch', 'peer', 'seat'];
const TOMBSTONE_KEYS = ['anchor', 'ranges'];
const GRANT_KEYS = ['cs_id', 'grantee', 'req_id', 'since_height'];
const GRANTEE_KEYS = ['epoch', 'peer', 'seat'];

/**
 * The claim record row of state.json (the applyClaimRow shape; R4-25): exactly the ClaimRec keys (plan parseFold row
 * "an extra key … → null"; F4-19), every field checked, nothing repaired, every object copied (never aliased). The
 * label is five strings (validLabel fails only at render, SEC-35/R4-24 — never a fold input). The `agent` field is
 * the op-parser's free-text rule — non-empty, at most 64 UTF-16 units (ops.ts claimOp), not hex128 (review round 1:
 * the production shape writes 'main'). Ranges and tombstone ranges take parseOpLine's range checks (lo ≤ hi,
 * sorted, disjoint), not just positivity.
 */
function toClaimRec(v: unknown): ClaimRec | null {
  if (!isObj(v)) return null;
  for (const k of Object.keys(v)) if (!CLAIM_REC_KEYS.includes(k) && !CLAIM_REC_OPTIONAL.has(k)) return null;
  for (const k of CLAIM_REC_KEYS) if (!has(v, k)) return null;
  const { path, anchor, base_blob: baseBlob, ranges, tombstones, granularity, label, regionSpec, cs_id: csId, holder, op_id: opId, state } = v;
  if (typeof path !== 'string' || !validPathSyntax(path)) return null;
  if (typeof anchor !== 'string' || !isOid(anchor)) return null;
  if (baseBlob !== null && (typeof baseBlob !== 'string' || !isOid(baseBlob))) return null;
  if (!Array.isArray(ranges) || !claimRangesOk(ranges)) return null;
  if (!Array.isArray(tombstones)) return null;
  for (const t of tombstones as unknown[]) {
    if (!isObj(t) || !keysAre(t, TOMBSTONE_KEYS) || typeof t['anchor'] !== 'string' || !isOid(t['anchor']) || !Array.isArray(t['ranges'])) return null;
    if (!claimRangesOk(t['ranges'] as unknown[])) return null;
  }
  if (granularity !== 'symbol' && granularity !== 'block' && granularity !== 'file') return null;
  if (!isObj(label) || !keysAre(label, CLAIM_LABEL_KEYS) || !CLAIM_LABEL_KEYS.every((k) => typeof label[k] === 'string')) return null;
  // Any string, '' included: parseOpLine admits it and the fold never reads it (REG-04), so every record the fold can
  // write must load back (ROBUST review M-2: a '' record made every later checkpoint unreadable).
  if (typeof regionSpec !== 'string') return null;
  if (typeof csId !== 'string' || !validId('cs', csId)) return null;
  if (!isObj(holder) || !keysAre(holder, CLAIM_HOLDER_KEYS)) return null;
  const hp = holder['peer']; const he = holder['epoch']; const hs = holder['seat']; const ha = holder['agent'];
  if (typeof hp !== 'string' || !validId('hex128', hp) || typeof he !== 'string' || !validId('hex128', he)) return null;
  if (typeof hs !== 'string' || !validId('hex128', hs)) return null;
  if (typeof ha !== 'string' || ha.length === 0 || ha.length > 64) return null;
  if (typeof opId !== 'string' || !validId('op', opId)) return null;
  if (state !== 'HELD' && state !== 'STALE' && state !== 'RELEASED') return null;
  const l = label as Record<string, string>;
  const rec: ClaimRec = {
    path, anchor, base_blob: baseBlob as string | null,
    ranges: (ranges as Array<Array<number>>).map((r) => [r[0]!, r[1]!] as [number, number]),
    tombstones: (tombstones as Array<{ anchor: string; ranges: Array<Array<number>> }>).map((t) => ({
      anchor: t.anchor, ranges: t.ranges.map((r) => [r[0]!, r[1]!] as [number, number]),
    })),
    granularity, label: { kind: l['kind']!, qualname: l['qualname']!, simple: l['simple']!, type: l['type']!, disc: l['disc']! }, regionSpec, cs_id: csId,
    holder: { peer: hp, epoch: he, seat: hs, agent: ha }, op_id: opId, state,
  };
  if (state === 'RELEASED') {
    if (has(v, 'release_reason')) {
      // One of the six op reasons or the fold-derived 'superseded' (02 §3.3 release and join rows; C4-22 carry m4).
      const rr = v['release_reason'];
      if (typeof rr !== 'string' || !(rr === 'superseded' || (CLAIM_RELEASE_REASONS as ReadonlySet<string>).has(rr))) return null;
      rec.release_reason = rr as ClaimRec['release_reason'];
    }
    if (!isInt(v['terminal_height'], 0)) return null;
    rec.terminal_height = v['terminal_height'];
  } else if (has(v, 'release_reason') || has(v, 'terminal_height')) {
    return null;
  }
  if (has(v, 'reserved_for_req')) {
    const res = v['reserved_for_req'];
    if (typeof res !== 'string' || !validId('ulid', res)) return null;
    rec.reserved_for_req = res;
  }
  // The optional go-first grant (R4-06; the shape Plan 6's applyGrant writes): the reader carries every field
  // the schema does — a state whose record carries a grant must round-trip (the T-REG-19 seeded-grant defect).
  if (has(v, 'grant')) {
    const g = v['grant'];
    if (!isObj(g) || !keysAre(g, GRANT_KEYS)) return null;
    const gr = g['req_id']; const ge = g['grantee']; const gc = g['cs_id']; const sh = g['since_height'];
    if (typeof gr !== 'string' || !validId('ulid', gr)) return null;
    if (!isObj(ge) || !keysAre(ge, GRANTEE_KEYS)) return null;
    const gp = ge['peer']; const gep = ge['epoch']; const gs = ge['seat'];
    if (typeof gp !== 'string' || !validId('hex128', gp) || typeof gep !== 'string' || !validId('hex128', gep) || typeof gs !== 'string' || !validId('hex128', gs)) return null;
    if (typeof gc !== 'string' || !validId('cs', gc) || !isInt(sh, 0)) return null;
    rec.grant = { req_id: gr, grantee: { peer: gp, epoch: gep, seat: gs }, cs_id: gc, since_height: sh };
  }
  return rec;
}

/** Each value through `conv`, every key through `keyOk` (checked before it is used as a property name). */
function toRecord<T>(v: unknown, keyOk: (k: string) => boolean, conv: (x: unknown) => T | null): Record<string, T> | null {
  if (!isObj(v)) return null;
  const out: Record<string, T> = {};
  for (const [k, x] of Object.entries(v)) {
    if (!keyOk(k)) return null;
    const t = conv(x);
    if (t === null) return null;
    out[k] = t;
  }
  return out;
}

const seatKeyOk = (k: string): boolean => {
  const parts = k.split('/');
  return parts.length === 3 && parts.every((p) => validId('hex128', p));
};

function toFoldState(v: unknown): FoldState | null {
  if (!isObj(v) || !keysAre(v, STATE_KEYS)) return null;
  if (v['v'] !== 1 || !isInt(v['height'], -1) || !isInt(v['proto'], 0) || typeof v['teamRegionSpec'] !== 'string' || !isInt(v['record_count'], 0)) return null;
  const capsV = v['caps'];
  let caps: TeamCaps | null = null;
  if (capsV !== null) {
    if (!isObj(capsV) || !keysAre(capsV, CAPS_KEYS) || !CAPS_KEYS.every((k) => typeof capsV[k] === 'boolean')) return null;
    caps = { custom_refs: capsV['custom_refs'] as boolean, lease: capsV['lease'] as boolean, delete: capsV['delete'] as boolean, push_options: capsV['push_options'] as boolean, two_parent_ok: capsV['two_parent_ok'] as boolean };
  }
  const saveV = v['last_save'];
  let lastSave: FoldState['last_save'] = null;
  if (saveV !== null) {
    if (!isObj(saveV) || !keysAre(saveV, SAVE_KEYS) || !isOid(saveV['save_commit']) || !isOid(saveV['saved_live']) || !isOid(saveV['chain_base']) || !isInt(saveV['height'], 0)) return null;
    lastSave = { save_commit: saveV['save_commit'], saved_live: saveV['saved_live'], chain_base: saveV['chain_base'], height: saveV['height'] };
  }
  const peers = toRecord(v['peers'], (k) => validId('hex128', k), toPeer);
  const seats = toRecord(v['seats'], seatKeyOk, toSeat);
  const events = toRecord(v['events'], (k) => CID_RE.test(k), toEvent);
  const opaque = (x: unknown): Record<string, Json> | null => (isObj(x) ? (x as Record<string, Json>) : null);
  const claims = toRecord(v['claims'], (k) => validId('claim', k), toClaimRec);
  const requests = opaque(v['requests']);
  const holds = toRecord(v['holds'], (k) => validId('ulid', k), toHold);
  const notes = opaque(v['notes']);
  if (peers === null || seats === null || events === null || claims === null || requests === null || holds === null || notes === null) return null;
  const s: FoldState = {
    v: 1, height: v['height'], proto: v['proto'], teamRegionSpec: v['teamRegionSpec'], caps, peers, seats, claims, requests, holds, notes, events,
    last_save: lastSave, record_count: v['record_count'],
  };
  return countRecords(s) === s.record_count && !datedAbove(s) ? s : null;
}

/**
 * A record dated above the state's own height (final review minor, board): a fold at height h dates every event and
 * ended seat at the height that made it, a peer's last_height at its last board commit and the last save at its
 * commit, all ≤ h. Such a state is no fold's output; trusted as a joiner's checkpoint, a future-dated HOST_THROTTLED
 * event would read as newly folded on every later fold and restart the fallback every tick.
 */
function datedAbove(s: FoldState): boolean {
  const h = s.height;
  if (s.last_save !== null && s.last_save.height > h) return true;
  if (Object.values(s.events).some((e) => e.height > h)) return true;
  if (Object.values(s.seats).some((x) => x.ended_height !== undefined && x.ended_height > h)) return true;
  // A claim's terminal_height and a grant's since_height too (ROBUST review M-4): a future-dated RELEASED record in a
  // trusted checkpoint would never compact and hold a cap slot for good.
  if (Object.values(s.claims).some((c) => (c.terminal_height ?? -1) > h || (c.grant?.since_height ?? -1) > h)) return true;
  return Object.values(s.peers).some((p) => p.last_height > h);
}

/** The state serializeFold wrote, or null: anything else (another schema, non-canonical bytes, a BOM) is refused. */
export function parseFold(buf: Buffer): FoldState | null {
  try {
    const s = toFoldState(JSON.parse(buf.toString('utf8')));
    return s !== null && serializeFold(s).equals(buf) ? s : null;
  } catch {
    return null;
  }
}

/** Peers with an active epoch, sorted (glossary §3 live set). */
export function liveSet(s: FoldState): PeerId[] {
  return Object.keys(s.peers).filter((p) => s.peers[p]!.status === 'active').sort();
}

/** The live set minus ghosts: peers whose last board commit is K_EVICT or more heights below the state's height (−1: none). */
export function rankedSet(s: FoldState): PeerId[] {
  return liveSet(s).filter((p) => s.height - s.peers[p]!.last_height < K_EVICT);
}

/** PRO-39: 1 + |{p ∈ R : (last_height(p), p) < (last_height(self), self)}| (−1 when none); 1 when self ∉ R. */
export function governorRank(s: FoldState, self: PeerId): number {
  const r = rankedSet(s);
  if (!r.includes(self)) return 1;
  const mine = s.peers[self]!.last_height;
  let before = 0;
  for (const p of r) {
    const lh = s.peers[p]!.last_height;
    if (lh < mine || (lh === mine && p < self)) before++;
  }
  return 1 + before;
}

const isThrottle = (e: FoldEvent): boolean => e.kind === 'health' && e.reason_code === HOST_THROTTLED;

/** PRO-55 restart rule: a HOST_THROTTLED health event within the last `heights` first-parent heights. */
export function recentThrottleEvent(s: FoldState, heights: number): boolean {
  return Object.values(s.events).some((e) => isThrottle(e) && s.height - e.height < heights);
}

export interface VersionVerdict { proto: boolean; regionSpec: boolean; checkpointMismatch: boolean; }
/**
 * A board commit a fold call folded: where it sits and what it points at, never its bodies (final review FA-3: a
 * hostile range packs thousands of commits carrying multi-MB entries into a small push, so a call must not keep a body
 * per commit).
 */
export interface FoldedCommit {
  oid: Oid; firstParent: Oid | null; liveCode: Oid;
  /** The commit's protocol.json as read: on the newest record of the call only (the loop reads the tip's). */
  protocol?: ProtocolJson;
}
export interface FoldOutcome {
  board: Oid; state: FoldState;
  /** Folded by this call, oldest first: light records (FoldedCommit). */
  newCommits: FoldedCommit[];
  ownRejections: OwnRejection[]; landedOwnOpIds: string[];
  version: VersionVerdict;
  /** HOST_THROTTLED health events among newCommits. */
  throttleEventsFolded: number;
}

/** Commits read ahead of the one being folded (each read is a few git calls); nothing else of a range is held. */
const READ_AHEAD = 8;
/**
 * The commits one fold call keeps for a refold's second pass over them (estimated bytes, least recently used out
 * first). An honest board commit costs about a kilobyte, so a refold re-reads nothing on any realistic range; a hostile
 * range of multi-MB bodies is simply re-read.
 */
const READ_CACHE_MAX_BYTES = 16 * 1_048_576;

/**
 * What a cached BoardCommitData costs, counted from above: its ops lines and regionSpec as UTF-16, its checkpoint
 * bytes, every parent, change-set trailer and held id (a 1 MiB commit message can carry ~10,000 Cowork-CS trailers, and
 * git accepts ~21,000 repeated parents), and some overhead. readBoardCommit's strings hold no part of the commit text.
 */
function readCost(c: BoardCommitData): number {
  let n = 1_024 + 2 * c.protocol.regionSpec.length + (c.checkpoint?.length ?? 0);
  n += 128 * c.parents.length + 256 * c.cs.length + 128 * c.heldIds.length;
  for (const line of c.opsLines) n += 64 + 2 * line.length;
  return n;
}

/** Commits read by one fold call, bounded by READ_CACHE_MAX_BYTES (final review FA-3: never one entry per commit of a range). */
class ReadCache {
  private readonly entries = new Map<Oid, { c: BoardCommitData; cost: number }>();
  private bytes = 0;

  /** The cached commit, when it was read with its checkpoint or none is needed. */
  get(oid: Oid, withCheckpoint: boolean): BoardCommitData | undefined {
    const hit = this.entries.get(oid);
    if (hit === undefined || (withCheckpoint && hit.c.checkpoint === null)) return undefined;
    this.entries.delete(oid);
    this.entries.set(oid, hit);
    return hit.c;
  }

  put(c: BoardCommitData): void {
    const old = this.entries.get(c.oid);
    if (old !== undefined) {
      this.entries.delete(c.oid);
      this.bytes -= old.cost;
    }
    const cost = readCost(c);
    if (cost > READ_CACHE_MAX_BYTES) return;
    this.entries.set(c.oid, { c, cost });
    this.bytes += cost;
    for (const [oid, e] of this.entries) {
      if (this.bytes <= READ_CACHE_MAX_BYTES) break;
      this.entries.delete(oid);
      this.bytes -= e.cost;
    }
  }
}

interface StepReport { ownRejections: OwnRejection[]; landedOwnOpIds: string[]; throttle: number; }
interface Plan { state: FoldState; oids: Oid[]; }

function reportOf(r: FoldStepResult): StepReport {
  const h = r.state.height;
  const throttle = Object.values(r.state.events).filter((e) => e.height === h && isThrottle(e)).length;
  return { ownRejections: r.ownRejections, landedOwnOpIds: r.landedOwnOpIds, throttle };
}

/** PRO-28's byte comparison: the commit carries a checkpoint/state.json equal to serializeFold(s). */
function matches(c: BoardCommitData, s: FoldState): boolean {
  return c.checkpoint !== null && serializeFold(s).equals(c.checkpoint);
}

/**
 * What a Folder knows beyond the fold state (P2-FOLDPERSIST): the newest checkpoint it byte-verified (the
 * only refold base besides genesis, P2-REFOLD) and the R-13 flag. The caller persists it with each fold-state
 * update (meta.fold_verified, meta.checkpoint_mismatch) and passes it back at construction after a restart.
 */
export interface FoldVerification { verified: { board: Oid; height: number } | null; checkpointMismatch: boolean; }

/** A byte-verified checkpoint; `state` is a private copy (never handed out), null after a restore until the checkpoint is read back. */
interface Verified { board: Oid; height: number; state: FoldState | null; }

/** A restored verified checkpoint must name a commit oid at a checkpoint height; anything else is dropped. */
function restoredVerified(r: FoldVerification | null | undefined): Verified | null {
  const v = r?.verified;
  if (v === null || v === undefined || typeof v !== 'object') return null;
  return isOid(v.board) && isInt(v.height, 0) && v.height % CHECKPOINT_EVERY === 0 ? { board: v.board, height: v.height, state: null } : null;
}

/**
 * Incremental fold along the first-parent chain. from null (join, lost state): start at the newest checkpoint
 * ≤ tip (≤ 255 replayed), trusted (glossary §24 default 9) and never marked verified; B0 is verified on the
 * way by folding it once from the empty state. A `from` whose board is unknown, off the tip's first-parent
 * chain, or not at from.state's height is discarded and the fold starts at the checkpoint (PRO-25); `from` is
 * never handed to git. Every checkpoint height folded is compared byte for byte (PRO-28): a match marks it
 * verified and clears checkpointMismatch; a mismatch → one refold from the newest checkpoint this Folder
 * verified on this chain, below the checked height and at or below the height this call started from (so every
 * report of the call is recomputed), else from genesis (P2-REFOLD), whose state replaces the incremental one and
 * whose reports replace this call's; still different → checkpointMismatch, kept until a later checkpoint matches
 * (R-13), across restarts through `restored` (P2-FOLDPERSIST). A refold therefore never starts from an
 * unverified base. A board whose chain does not start at a genesis board commit is not foldable and throws
 * (the incident check guards the chain's shape before any fold); readBoardCommit's errors propagate as is.
 */
export class Folder {
  private readonly repo: GitRepo;
  private readonly self: PeerId;
  /** The checkpoint this Folder most recently byte-verified (PRO-28): the refold base when it is on the chain. */
  private verified: Verified | null;
  /** A checkpoint mismatch that survived one refold (R-13); cleared when a later checkpoint matches. */
  private mismatch: boolean;
  /** The last tip whose height this Folder counted (heightOf). */
  private known: { tip: Oid; height: number } | null = null;
  /** Own `hold` rejections foldTo reported since the last takeHoldRejections, oldest first. */
  private holdRejections: OwnRejection[] = [];
  /** Own `claim` rejections foldTo reported since the last takeClaimRejections, oldest first (R4-28). */
  private claimRejections: OwnClaimRejection[] = [];
  /** `<height> <op id>` of every own `claim` rejection ever queued (the holdRejectionKeys rule, R4-28). */
  private readonly claimRejectionKeys = new Set<string>();
  /** claim_id → {height, line} of the op that last made the record HELD (R4-29; claimOrder). */
  private order: Map<string, ClaimOrderEntry> = new Map();
  /**
   * `<height> <op id>` of every own `hold` rejection ever queued, drained or not: a later foldTo that folds the same heights
   * again (a `from` behind them, a joiner's fold from the checkpoint, a P2-REFOLD) never queues it twice. It is never pruned
   * (a refold can restart from genesis); own hold rejections are rare and a Folder lives one daemon run.
   */
  private readonly holdRejectionKeys = new Set<string>();
  /** The claim inputs resolver (R4-26); null (the default) keeps the Plan 2 no-op claim rows. */
  claimInputsResolver: ClaimInputsResolver | null = null;
  /** The height the current fold chain starts from (the starting checkpoint's, 0 at genesis): claimOrder's ties (R4-29). */
  private startHeight = 0;
  /** Whether claimOrder's checkpoint claims were seeded for the current chain (reset by every foldTo). */
  private seeded = false;

  constructor(repo: GitRepo, self: PeerId, restored?: FoldVerification | null) {
    this.repo = repo;
    this.self = self;
    this.verified = restoredVerified(restored);
    this.mismatch = restored?.checkpointMismatch === true;
  }

  /** The verification to persist with the fold state (P2-FOLDPERSIST). */
  verification(): FoldVerification {
    const v = this.verified;
    return { verified: v === null ? null : { board: v.board, height: v.height }, checkpointMismatch: this.mismatch };
  }

  /**
   * Drains the own `hold` rejections foldTo reported since the last call, oldest first (each call's final reports, a
   * P2-REFOLD's replacements included, never the reports they replaced). Each (height, op id) is queued once per Folder,
   * however often its height is folded again. They also stay in that call's FoldOutcome.ownRejections; non-hold rejections
   * are only there. Task 4's mirrorSync acts on them (R3-27). In memory: a restart drains nothing it folded before.
   */
  takeHoldRejections(): OwnRejection[] {
    const out = this.holdRejections;
    this.holdRejections = [];
    return out;
  }

  /**
   * R4-28 (Task 8's gap, filled by Task 11): drains the own `claim` rejections foldTo reported since the last
   * call, oldest first (each call's final reports, a P2-REFOLD's replacements included, never the reports they
   * replaced). Each (height, op id) is queued once per Folder, however often its height is folded again — the
   * takeHoldRejections rule. They also stay in that call's FoldOutcome.ownRejections; non-claim rejections are
   * not drained by this (Task 4's mirrorSync keeps reading takeHoldRejections).
   */
  takeClaimRejections(): OwnClaimRejection[] {
    const out = this.claimRejections;
    this.claimRejections = [];
    return out;
  }

  /**
   * R4-29 (Task 8's gap, filled by Task 11): claim_id → {height, line} of the op that last made the record
   * HELD. A re-anchor (a HELD record re-landed by its holder seat) keeps the old entry; a release then a
   * re-claim re-lands the record, so the re-claim's op replaces the entry; claims present in the starting
   * checkpoint get the checkpoint's height with ties by claim_id (line = the claim_id order), overwritten by
   * any op folded past the checkpoint. Built from the remembered per-height records of every foldTo.
   */
  claimOrder(): ReadonlyMap<string, ClaimOrderEntry> {
    return new Map(this.order);
  }

  async foldTo(tip: Oid, from: { board: Oid; state: FoldState } | null, ownRegionSpec: string): Promise<FoldOutcome> {
    const cache = new ReadCache();
    const H = await this.heightOf(tip);
    const plan = (from === null ? null : await this.continueFrom(tip, H, from)) ?? (await this.startFromCheckpoint(tip, H, cache));
    this.seeded = false;
    let state = plan.state;
    // Every height above `start` is this call's: a refold must recompute all of their reports (P2-REFOLD).
    const start = plan.state.height;
    this.startHeight = start;
    const reports = new Map<number, StepReport>();
    // Read in order, a few commits ahead, and folded as read: the call keeps a light record per commit (final review
    // FA-3), the newest commit's protocol.json, and the bounded read cache.
    const newCommits: FoldedCommit[] = [];
    let newest: ProtocolJson | null = null;
    for await (const c of this.readSeq(plan.oids, start + 1, cache)) {
      const r = foldCommit(state, c, this.self, await this.inputsFor(state, c));
      state = r.state;
      reports.set(state.height, reportOf(r));
      this.recordClaimOps(state, r, start);
      if (state.height % CHECKPOINT_EVERY === 0) state = await this.verify(c, state, start, reports, cache);
      newCommits.push({ oid: c.oid, firstParent: c.firstParent, liveCode: c.liveCode });
      newest = c.protocol;
    }
    const last = newCommits[newCommits.length - 1];
    if (last !== undefined && newest !== null) last.protocol = newest;
    const ownRejections: OwnRejection[] = [];
    const landedOwnOpIds: string[] = [];
    let throttleEventsFolded = 0;
    for (const h of [...reports.keys()].sort((a, b) => a - b)) {
      const r = reports.get(h)!;
      ownRejections.push(...r.ownRejections);
      landedOwnOpIds.push(...r.landedOwnOpIds);
      throttleEventsFolded += r.throttle;
      // The final reports only (a P2-REFOLD has replaced the ones it recomputed), each (height, op id) once per Folder.
      for (const x of r.ownRejections) {
        const key = `${h} ${x.opId}`;
        if (x.type === 'hold') {
          if (this.holdRejectionKeys.has(key)) continue;
          this.holdRejectionKeys.add(key);
          this.holdRejections.push(x);
        } else if (x.type === 'claim') {
          // R4-28: own claim rejections are drained by takeClaimRejections the same way.
          if (this.claimRejectionKeys.has(key)) continue;
          this.claimRejectionKeys.add(key);
          this.claimRejections.push(x as OwnClaimRejection);
        }
      }
    }
    return {
      board: tip, state, newCommits, ownRejections, landedOwnOpIds,
      version: { proto: state.proto !== PROTO, regionSpec: ownRegionSpec !== state.teamRegionSpec, checkpointMismatch: this.mismatch },
      throttleEventsFolded,
    };
  }

  /**
   * R4-29's order maintenance over one folded commit (claimOrder's input): for every claim op this peer landed
   * in the commit whose record is HELD after it, the entry is (height, line) — a re-anchor (a HELD record
   * before the commit) keeps the old entry, a release then a re-claim replaces it. The starting checkpoint's
   * claims (the first commit of a fold) are seeded at the checkpoint's height with ties by claim_id.
   */
  private recordClaimOps(state: FoldState, r: FoldStepResult, start: number): void {
    if (!this.seeded) {
      this.seeded = true;
      let line = 0;
      for (const id of Object.keys(state.claims).sort()) if (!this.order.has(id)) this.order.set(id, { height: start, line: line++ });
    }
    const h = r.state.height;
    for (const opId of r.landedOwnOpIds) {
      const entry = Object.entries(state.claims).find(([, c]) => c.op_id === opId);
      if (entry === undefined || entry[1].state !== 'HELD') continue;
      const [id] = entry as [string, ClaimRec];
      const cur = this.order.get(id);
      if (cur === undefined || cur.height < h) {
        const line = r.opVerdicts.find((v) => v.opId === opId)?.line ?? 0;
        this.order.set(id, { height: h, line });
      }
    }
  }

  /**
   * The claim inputs of one commit (R4-26): the resolver's answer when the Folder has one, else null (Plan 2's no-op claim
   * rows). A Folder with a resolver always passes inputs: a resolver that answers none is a defect and fails the fold
   * (R4-26 "a test-build assertion fails any `unfolded` claim verdict when inputs were passed"), never a silent Plan 2
   * fold of claim ops. A FoldObjectMissingError propagates: nothing at or after this commit is folded (contract
   * addition 4).
   */
  private async inputsFor(prev: FoldState, c: BoardDraft): Promise<ClaimFoldInputs | null> {
    if (this.claimInputsResolver === null) return null;
    const inputs = await this.claimInputsResolver.resolve(prev, c);
    if (inputs === undefined || inputs === null) throw new Error(`Folder: the claim inputs resolver answered no claim inputs at height ${prev.height + 1} (R4-26)`);
    return inputs;
  }

  /** The height H of a board tip: B0's only parent is the parentless L0, so the first-parent chain of a tip at
   * height H has H + 2 commits. A commit's chain never changes, so the last tip's height is remembered and an
   * unchanged tip (the idle loop) costs no git call.
   */
  private async heightOf(tip: Oid): Promise<number> {
    if (this.known !== null && this.known.tip === tip) return this.known.height;
    const H = (await this.repo.firstParentCount(tip)) - 2;
    if (!(H >= 0)) throw new RemoteContentError(`Folder: ${tip} is not a board commit`);
    this.known = { tip, height: H };
    return H;
  }

  /**
   * PRO-25: the commits after from.board up to tip (height H), when from.board is the commit at from.state's
   * height on tip's first-parent chain (the tip itself, with nothing to fold, when that height is H); else null
   * (discard `from`). Only the tip's own chain is listed, so an unknown, unrelated or off-chain from.board never
   * reaches git.
   */
  private async continueFrom(tip: Oid, H: number, from: { board: Oid; state: FoldState }): Promise<Plan | null> {
    const h0 = from.state.height;
    if (!Number.isSafeInteger(h0) || h0 < 0 || h0 > H) return null;
    if (h0 === H) return from.board === tip ? { state: from.state, oids: [] } : null;
    const n = H - h0;
    const chain = await this.repo.firstParents(tip, null, n + 1);
    if (chain.length !== n + 1 || chain[n] !== from.board) return null;
    return { state: from.state, oids: chain.slice(0, n).reverse() };
  }

  /**
   * PRO-29: the newest checkpoint at or below the tip that parses at its own height, trusted (glossary §24
   * default 9) and not marked verified (P2-REFOLD). At height 0 the fold of B0 from the empty state is
   * compared with B0's checkpoint instead: a match verifies B0 (same reads); otherwise the fold starts at genesis.
   */
  private async startFromCheckpoint(tip: Oid, H: number, cache: ReadCache): Promise<Plan> {
    for (let c = H - (H % CHECKPOINT_EVERY); c >= 0; c -= CHECKPOINT_EVERY) {
      const chain = (await this.repo.firstParents(tip, null, H - c + 1)).reverse();
      if (chain.length !== H - c + 1) throw new RemoteContentError(`Folder: the first-parent chain of ${tip} is shorter than its count`);
      const ck = await this.read(chain[0]!, true, cache);
      if (c === 0) {
        if (ck.firstParent !== null) break;
        const e0 = initialFoldState(ck.protocol);
        const s0 = foldCommit(e0, ck, this.self, await this.inputsFor(e0, ck)).state;
        if (!matches(ck, s0)) break;
        this.markVerified(ck.oid, 0, s0);
        return { state: s0, oids: chain.slice(1) };
      }
      const s = ck.checkpoint === null ? null : parseFold(ck.checkpoint);
      if (s !== null && s.height === c) return { state: s, oids: chain.slice(1) };
    }
    return this.fromGenesis(tip, H, cache);
  }

  private async fromGenesis(at: Oid, h: number, cache: ReadCache): Promise<Plan> {
    const chain = (await this.repo.firstParents(at, null, h + 1)).reverse();
    // B0 sits at height 0, a checkpoint height: read with its checkpoint, the fold's own pass finds it in the cache.
    const b0 = chain.length === h + 1 ? await this.read(chain[0]!, true, cache) : null;
    if (b0 === null || b0.firstParent !== null) throw new RemoteContentError(`Folder: the first-parent chain of ${at} does not start at a genesis board commit`);
    return { state: initialFoldState(b0.protocol), oids: chain };
  }

  /**
   * PRO-28 at a checkpoint height h: match → verified, flag cleared; mismatch → one refold (P2-REFOLD), whose
   * state and reports replace the incremental ones; still different → checkpointMismatch (R-13). A checkpoint
   * below h that the refold byte-matches on its way is verified too (B0 first, when it starts at genesis).
   * `start` is the height this call started folding from (its reports cover start + 1..h).
   */
  private async verify(c: BoardCommitData, state: FoldState, start: number, reports: Map<number, StepReport>, cache: ReadCache): Promise<FoldState> {
    const h = state.height;
    if (matches(c, state)) {
      this.markVerified(c.oid, h, state);
      this.mismatch = false;
      return state;
    }
    const base = await this.refoldBase(c.oid, h, start, cache);
    let s = base.state;
    for await (const x of this.readSeq(base.oids, base.state.height + 1, cache)) {
      const r = foldCommit(s, x, this.self, await this.inputsFor(s, x));
      s = r.state;
      if (reports.has(s.height)) reports.set(s.height, reportOf(r));
      if (s.height < h && s.height % CHECKPOINT_EVERY === 0 && matches(x, s)) this.markVerified(x.oid, s.height, s);
    }
    if (matches(c, s)) {
      this.markVerified(c.oid, h, s);
      this.mismatch = false;
    } else {
      this.mismatch = true;
    }
    return s;
  }

  /**
   * Records a byte-verified checkpoint. Its state is a private copy: the state a call returns (or folds on
   * from) is the caller's, and a caller that edits it must not change a later refold's base.
   */
  private markVerified(board: Oid, height: number, state: FoldState): void {
    this.verified = { board, height, state: structuredClone(state) };
  }

  /**
   * P2-REFOLD: the newest checkpoint this Folder byte-verified, when it lies below h and at or below `start`
   * (so the refold recomputes every report this call produced: one at h itself would fold nothing, one above
   * `start` would keep the reports between `start` and it) and it is the commit at its height on the
   * first-parent chain of `at` (height h); else genesis. Never a checkpoint the board merely carries: a wrong
   * but self-consistent lineage would match its own later checkpoints. A restored checkpoint's state is read
   * back from its commit (the bytes this Folder matched before the restart).
   */
  private async refoldBase(at: Oid, h: number, start: number, cache: ReadCache): Promise<Plan> {
    const v = this.verified;
    if (v !== null && v.height < h && v.height <= start) {
      const n = h - v.height;
      const chain = await this.repo.firstParents(at, null, n + 1);
      if (chain.length === n + 1 && chain[n] === v.board) {
        v.state ??= await this.checkpointState(v.board, v.height, cache);
        if (v.state !== null) return { state: v.state, oids: chain.slice(0, n).reverse() };
      }
    }
    return this.fromGenesis(at, h, cache);
  }

  /** The checkpoint/state.json of `board` when it parses at `height`, else null. */
  private async checkpointState(board: Oid, height: number, cache: ReadCache): Promise<FoldState | null> {
    const ck = await this.read(board, true, cache);
    const s = ck.checkpoint === null ? null : parseFold(ck.checkpoint);
    return s !== null && s.height === height ? s : null;
  }

  /**
   * One board commit, from the call's cache or read (readBoardCommit's errors propagate typed). checkpoint/state.json is
   * read only when the caller compares or parses it (a checkpoint height, the starting checkpoint); the held/ tree object's
   * names always (Plan 3 Task 3: a non-terminal `hold` op needs its held/<hold_id>/ in the same commit, PRO-21, else
   * 'held_subtree'; readCost counts every held id). Every size and type check still runs on both.
   */
  private async read(oid: Oid, withCheckpoint: boolean, cache: ReadCache): Promise<BoardCommitData> {
    const hit = cache.get(oid, withCheckpoint);
    if (hit !== undefined) return hit;
    const c = await readBoardCommit(this.repo, oid, { checkpoint: withCheckpoint, held: true });
    cache.put(c);
    return c;
  }

  /**
   * The commits of `oids` in order, `oids[i]` at height firstHeight + i (its checkpoint read when that height is a
   * checkpoint height), read at most READ_AHEAD ahead of the one handed out: memory is bounded by the read-ahead, not
   * by the range (final review FA-3). A read that fails throws when its turn comes, so the earliest failing commit's
   * error is the one that propagates.
   */
  private async *readSeq(oids: readonly Oid[], firstHeight: number, cache: ReadCache): AsyncGenerator<BoardCommitData> {
    const ahead: Array<Promise<BoardCommitData>> = [];
    let next = 0;
    const fill = (): void => {
      while (ahead.length < READ_AHEAD && next < oids.length) {
        const i = next++;
        const p = this.read(oids[i]!, (firstHeight + i) % CHECKPOINT_EVERY === 0, cache);
        // Awaited in order below; a later read that fails meanwhile (or after an abandoned walk) is not an unhandled rejection.
        p.catch(() => undefined);
        ahead.push(p);
      }
    };
    fill();
    while (ahead.length > 0) {
      const c = await ahead.shift()!;
      fill();
      yield c;
    }
  }
}

// ============================================================================
// Plan 4 Task 8: the claim fold (02-protocol §3.3 steps 3–4 and 7, §3.4, §3.5,
// §3.6 "Grants and reservations", §3.9; 04-regions §3.5, §3.9; PRO-06, PRO-17,
// PRO-19, PRO-20, PRO-23, PRO-24, PRO-27, PRO-30; rulings R4-24…R4-29).
//
// The fold stays pure, total and synchronous: every git read and every mapping
// happens in the ClaimInputsResolver (src/claims/foldInputs.ts) before
// foldCommit runs. foldCommit reads only inputs.treeEntry and inputs.overlaps;
// without inputs (the fourth argument null) every claim effect is skipped
// exactly as in Plan 2 (R4-26, R4-27's fallback).
// ============================================================================

/** The claim state of one record (glossary §3, 02-protocol §3.5 "claims"). */
export type ClaimState = 'HELD' | 'STALE' | 'RELEASED';

/** Why a claim op folded as a no-op for its writer (PRO-17, PRO-24 bullet 3; contract addition 1). */
export type ClaimInvalidReason = 'validator' | 'anchor' | 'base_blob' | 'ranges' | 'label' | 'cs_id' | 'holder' | 'claim_overlap' | 'reservation';

/** The full own-rejection shape this task reports: a claim's reason, its claim_id and the overlapping claim. */
export interface OwnClaimRejection extends OwnRejection {
  claimId?: string;
  overlaps?: string;
  claimReason?: ClaimInvalidReason;
}

/** One side of a fold's overlap pair (R4-26, 04 §3.9 step 2): the identity the resolver's entry filter and the
 *  rejection's `overlaps` key read (plan 984: overlaps only on claim_overlap), and the side's claim fields with each
 *  tombstone still naming its anchor commit — overlapPairsOf (src/claims/overlapPairs.ts) resolves every tombstone to
 *  the blob of `tombstone.anchor:path` before any mapping. `kind` 'record': an active claim of the previous state
 *  (its `anchorTree` is its anchor, never read: its base_blob was checked when it folded); 'op': a claim op of the
 *  commit (`anchorTree` = the carrying commit's live code, the tree of its own-path entry). */
export interface ClaimPairSide {
  readonly claimId: string;
  readonly kind: 'record' | 'op';
  readonly anchorTree: string;
  readonly path: string;
  readonly granularity: 'symbol' | 'block' | 'file';
  readonly anchorBlob: string | null;
  readonly ranges: ReadonlyArray<readonly [number, number]>;
  readonly tombstones: ReadonlyArray<{ readonly anchor: string; readonly ranges: ReadonlyArray<readonly [number, number]> }>;
}

/** The needs one commit's claim ops named (R4-26): a superset of every read foldCommit asks. */
export interface ClaimFoldNeeds {
  /** Every (tree, path) the commit's claim ops read: each claim op's own path on the carrying commit's live code
   *  (the only own-path tree: PRO-17's anchor row, F4-10), and each tombstone's path on its anchor — the op's own
   *  tombstones and those of every active claim it is paired with (04 §3.9 step 2 maps each from its own blob). */
  trees: ReadonlyArray<readonly [Oid, string]>;
  /** Every tombstone anchor oid those tombstones name, once each (the resolver's ancestry check, contract addition 3). */
  anchors: readonly string[];
  /** Every pair the fold may ask: for each active claim A (a HELD record of the previous state, or an earlier claim op
   *  of the commit) of a different holder seat on the op's path, (A, op) (04-regions.md:359) immediately followed by
   *  the reversed (op, A) (C4-40's symmetric rule). The pair list is decided before the resolver reads bytes; the
   *  answers are one per element, in order. */
  pairs: ReadonlyArray<readonly [ClaimPairSide, ClaimPairSide]>;
}

/**
 * What a resolver answers for one commit's claim ops: the tree entries the fold asks for, keyed `<tree>:<path>`;
 * the line arrays of every blob named, keyed by oid; per tombstone anchor the class-5 sibling paths
 * (SEC-35's tree part, read in the anchor tree and intersected with the claims' paths); and one answer per
 * needs.pairs element (false when no job ran). An unlisted key is a defect — the spy property of
 * test/unit/fold.claim.test.ts catches it (R4-26).
 */
export interface ClaimFoldInputs {
  readonly entries: ReadonlyMap<string, { readonly blob: Oid; readonly mode: string }>;
  readonly lines: ReadonlyMap<Oid, readonly Buffer[]>;
  /** Per tombstone anchor oid that is a commit and an ancestor of the carrying commit's live code: the named paths its
   *  tree holds (04 §3.3's class-5 read). Any other anchor has no entry: 'ABSENT' (contract addition 3). */
  readonly anchors: ReadonlyMap<Oid, readonly string[]>;
  /** One answer per ClaimFoldNeeds.pairs element, in order. */
  readonly answers: readonly boolean[];
}

/** The resolver Folder.foldTo calls once per commit (R4-26); null (a Folder without claim inputs) skips every claim effect. */
export interface ClaimInputsResolver {
  resolve(prev: FoldState, c: BoardDraft): Promise<ClaimFoldInputs>;
}

/** The claims of a starting state (a checkpoint restore): `<claim_id> → {height, line}` (R4-29; contract addition 5). */
export interface ClaimOrderEntry { height: number; line: number; }

/** FoldCommit's optional fourth argument (R4-26). Omitting it (or passing null) keeps the Plan 2 no-op claim rows. */
export type ClaimInputs = ClaimFoldInputs | null;

/** One overlap slot of a claim op: its needs.pairs index, the partner claim id, for an earlier claim op of the commit
 *  that op's line (null for an active record of the previous state), and the granularities the pair assumed for the
 *  partner and for the op (each the one its record has once it lands: M-1, N-2). */
interface PairSlot {
  readonly index: number; readonly partner: string; readonly line: number | null;
  readonly granularity: ClaimRec['granularity']; readonly opGranularity: ClaimRec['granularity'];
}
/** claimFoldNeeds with the slots foldCommit reads: per claim op line, its pairs. Recomputed from (prev, c) by every
 *  foldCommit that has inputs — never shared state (INV-REG-FOLD: foldCommit is a pure function of (prev, c, inputs);
 *  F4-13 removed the module-global slot maps). */
interface ClaimPairPlan { readonly needs: ClaimFoldNeeds; readonly slots: ReadonlyMap<number, readonly PairSlot[]>; }

/** A record's blocking state for the overlap test: HELD only (STALE never blocks, PRO-17; R1-099). */
const blocks = (r: ClaimRec): boolean => r.state === 'HELD';

/** True when `op` creates a fold record (PRO-06, R2-L18; contract addition 2): a never-seen claim_id, or a compacted one. */
export function claimCreatesRecord(s: FoldState, claimId: string): boolean {
  return !has(s.claims, claimId);
}

/**
 * The commit's claim needs (R4-26, OQ-11, 2Q-05, A-11, 2X-09): a superset of every tree entry and overlap pair
 * foldCommit asks for it. Only the claim ops the fold loop reads (its 1,000-line / 64 KiB bounds) that pass PRO-17's
 * static rows — the holder is the writer's own peer and the anchor is the carrying commit's live code — name reads or
 * pairs: no other op can fold valid, so a hostile anchor or holder costs no read (F4-10, F4-11). Pairs: each such op
 * against every HELD record of a different holder seat on its path in prev (STALE never blocks, PRO-17), and against
 * every earlier such op of the commit on that path of a different holder seat (the later of two overlapping claims is
 * the invalid one, PRO-17); each pair is named in both directions, (active, op) then (op, active) (C4-40). Whether a partner blocks at the op — still HELD, not re-anchored or released earlier in the
 * commit, an earlier op that itself folded valid — is decided by foldCommit (F4-17); the pair list is the superset.
 * Partners are taken in claim id order, so the list does not depend on the state's key order (a checkpoint restore
 * and an incremental fold name the same pairs).
 */
export function claimFoldNeeds(prev: FoldState, c: BoardDraft): ClaimFoldNeeds {
  return claimPairPlan(prev, c).needs;
}

function claimPairPlan(prev: FoldState, c: BoardDraft): ClaimPairPlan {
  const trees: Array<readonly [Oid, string]> = [];
  const anchors: string[] = [];
  const pairs: Array<readonly [ClaimPairSide, ClaimPairSide]> = [];
  const slots = new Map<number, PairSlot[]>();
  const w = validWriter(c.writer);
  if (w === null) return { needs: { trees, anchors, pairs }, slots };
  const claimOps: Array<{ op: ClaimOp; line: number }> = [];
  let bytes = 0;
  const n = Math.min(c.opsLines.length, OPS_MAX_LINES);
  for (let i = 0; i < n; i++) {
    const l = c.opsLines[i]!;
    bytes += Buffer.byteLength(l, 'utf8') + 1;
    if (bytes > OPS_MAX_BYTES) break;
    const op = parseOpLine(l);
    if (op !== null && op.type === 'claim' && op.holder.peer === w.peer && op.anchor === c.liveCode) claimOps.push({ op, line: i });
  }
  if (claimOps.length === 0) return { needs: { trees, anchors, pairs }, slots };
  const treeKeys = new Set<string>();
  const tree = (t: string, path: string): void => {
    const k = `${t}:${path}`;
    if (treeKeys.has(k)) return;
    treeKeys.add(k);
    trees.push([t as Oid, path]);
  };
  const anchorSet = new Set<string>();
  const tombReads = (path: string, ts: ReadonlyArray<{ anchor: string }>): void => {
    for (const t of ts) {
      tree(t.anchor, path);
      if (!anchorSet.has(t.anchor)) {
        anchorSet.add(t.anchor);
        anchors.push(t.anchor);
      }
    }
  };
  const tombs = (ts: ReadonlyArray<{ anchor: string; ranges: ReadonlyArray<readonly [number, number]> }>): ClaimPairSide['tombstones'] =>
    ts.map((t) => ({ anchor: t.anchor, ranges: t.ranges.map((r) => [r[0], r[1]] as const) }));
  // Each side is built once and shared by all its pairs (ROBUST review I-1): a record paired with every op of the
  // commit is one object, so neither the needs nor the worker message grow with pairs × ranges.
  const recSides = new Map<string, ClaimPairSide>();
  const recSide = (id: string, r: ClaimRec): ClaimPairSide => {
    let s = recSides.get(id);
    if (s === undefined) {
      s = {
        claimId: id, kind: 'record', anchorTree: r.anchor, path: r.path, granularity: r.granularity,
        anchorBlob: r.base_blob, ranges: r.ranges.map((x) => [x[0], x[1]] as const), tombstones: tombs(r.tombstones),
      };
      recSides.set(id, s);
      // Its tombstone reads are named once, with its one side (re-review N-1: never once per pair).
      tombReads(r.path, r.tombstones);
    }
    return s;
  };
  const opSides = new Map<string, ClaimPairSide>();
  const opSide = (op: ClaimOp, line: number, granularity: ClaimOp['granularity'] = op.granularity): ClaimPairSide => {
    const key = `${line}/${granularity}`;
    let s = opSides.get(key);
    if (s === undefined) {
      s = {
        claimId: op.claim_id, kind: 'op', anchorTree: c.liveCode, path: op.path, granularity,
        anchorBlob: op.base_blob, ranges: op.ranges.map((r) => [r[0], r[1]] as const), tombstones: tombs(op.tombstones),
      };
      opSides.set(key, s);
    }
    return s;
  };
  // (c1 = the partner, c2 = the op), then the reversed pair (C4-40): both slots carry the partner's and the op's
  // granularities, so applyClaimRow asks them under the same conditions.
  const push = (line: number, c1: ClaimPairSide, c2: ClaimPairSide, partner: string, partnerLine: number | null): void => {
    const list = slots.get(line) ?? [];
    list.push({ index: pairs.length, partner, line: partnerLine, granularity: c1.granularity, opGranularity: c2.granularity });
    pairs.push([c1, c2]);
    list.push({ index: pairs.length, partner, line: partnerLine, granularity: c1.granularity, opGranularity: c2.granularity });
    pairs.push([c2, c1]);
    slots.set(line, list);
  };
  // prev's HELD records per path, in claim id order.
  const held = new Map<string, Array<[string, ClaimRec]>>();
  for (const id of Object.keys(prev.claims).sort()) {
    const r = prev.claims[id]!;
    if (!blocks(r)) continue;
    const list = held.get(r.path) ?? [];
    list.push([id, r]);
    held.set(r.path, list);
  }
  // The granularity an in-commit op's record can have once it lands (ROBUST review M-1): a HELD re-anchor keeps the
  // record's (02 §3.3 claim row), so besides the op's own value it is prev's HELD record of the same holder seat, or
  // any value an earlier op of the commit on that claim id and seat could have left. The fold asks the slot whose
  // granularity is the landed record's (applyClaimRow row 7).
  const grans = new Map<string, Set<ClaimOp['granularity']>>();
  const opGrans: Array<ReadonlySet<ClaimOp['granularity']>> = [];
  for (const { op } of claimOps) {
    const key = `${op.claim_id}/${op.holder.seat}`;
    const g = new Set<ClaimOp['granularity']>([op.granularity]);
    const r = has(prev.claims, op.claim_id) ? prev.claims[op.claim_id]! : undefined;
    if (r !== undefined && blocks(r) && r.holder.peer === w.peer && r.holder.seat === op.holder.seat) g.add(r.granularity);
    for (const x of grans.get(key) ?? []) g.add(x);
    grans.set(key, new Set([...(grans.get(key) ?? []), ...g]));
    opGrans.push(g);
  }
  for (const [k, { op, line }] of claimOps.entries()) {
    tree(c.liveCode, op.path);
    tombReads(op.path, op.tombstones);
    const mine = `${w.peer}/${op.holder.seat}`;
    // The op is paired once per granularity it can land with (its own, or a HELD record's it re-anchors; N-2).
    const mineGrans = [...opGrans[k]!].sort();
    for (const [id, r] of held.get(op.path) ?? []) {
      if (id === op.claim_id || `${r.holder.peer}/${r.holder.seat}` === mine) continue;
      const c1 = recSide(id, r);
      for (const g2 of mineGrans) push(line, c1, opSide(op, line, g2), id, null);
    }
    for (const [e, earlier] of claimOps.slice(0, k).entries()) {
      if (earlier.op.path !== op.path || earlier.op.holder.seat === op.holder.seat || earlier.op.claim_id === op.claim_id) continue;
      for (const g of [...opGrans[e]!].sort()) {
        for (const g2 of mineGrans) push(line, opSide(earlier.op, earlier.line, g), opSide(op, line, g2), earlier.op.claim_id, earlier.line);
      }
    }
  }
  return { needs: { trees, anchors, pairs }, slots };
}

// ============================================================================
// Plan 4 Task 8 (F4-23): grants, reservations and the PRO-19 fold helpers Plan 6
// calls (02-protocol §3.5, §3.6 "Grants and reservations"; PRO-19, PRO-30,
// PRO-36; R4-06, X-25). The in-place forms below are foldCommit's own; the
// exported helpers are pure: each returns a new state that differs from its
// input only in `claims` (every other member is the input's own reference) and
// returns the input itself when nothing changes (verify pass V-10, Plan 6's O-9).
// ============================================================================

/** Why a grant ends (02 §3.6 "A grant ends at the first of these"). */
export type GrantEndCause =
  | { kind: 'landed'; peer: string; csId: string }               // (a) Cowork-CS: <cs_id> state=closed by the grantee's peer (fold step 4)
  | { kind: 'returned'; reqId: string }                           // (b) request_status{returned} (Plan 6)
  | { kind: 'seat_end'; peer: string; epoch: string; seat: string } | { kind: 'epoch_end'; peer: string; epoch: string }   // (c)
  | { kind: 'released'; claimId: string };                        // (d)

/** One answer{release} line folded earlier in the commit (reservationValid's earlierInCommit; Plan 6 fills it). */
export interface AnswerRelease { readonly reqId: string; readonly kind: 'release'; readonly writerPeer: string; }

/** Whether `cause` ends the grant of claim `id` (a record without a grant: never). */
function grantEnds(c: ClaimRec, id: string, cause: GrantEndCause): boolean {
  const g = c.grant;
  if (g === undefined) return false;
  switch (cause.kind) {
    case 'landed': return g.grantee.peer === cause.peer && g.cs_id === cause.csId;
    case 'returned': return g.req_id === cause.reqId;
    case 'seat_end': return g.grantee.peer === cause.peer && g.grantee.epoch === cause.epoch && g.grantee.seat === cause.seat;
    case 'epoch_end': return g.grantee.peer === cause.peer && g.grantee.epoch === cause.epoch;
    case 'released': return id === cause.claimId;
  }
}

/** Fold step 4's grant end (a) for one commit: one walk over the claims, ending each grant whose grantee is `peer` and whose
 *  cs_id is in `closed` (the commit's closed Cowork-CS trailers). In place. */
function endLandedGrants(claims: Record<string, ClaimRec>, peer: string, closed: ReadonlySet<string>): void {
  for (const c of Object.values(claims)) {
    if (c.grant !== undefined && c.grant.grantee.peer === peer && closed.has(c.grant.cs_id)) delete c.grant;
  }
}

/** Ends every grant `cause` ends; no claim's state changes. In place; true when one ended. */
function endGrantsIn(claims: Record<string, ClaimRec>, cause: GrantEndCause): boolean {
  let changed = false;
  for (const id of Object.keys(claims)) {
    const c = claims[id]!;
    if (!grantEnds(c, id, cause)) continue;
    delete c.grant;
    changed = true;
  }
  return changed;
}

/** The pure form: `edit` runs on a copy of s.claims; s itself when it reports no change (V-10). */
function onClaims(s: FoldState, edit: (claims: Record<string, ClaimRec>) => boolean): FoldState {
  const claims = structuredClone(s.claims);
  return edit(claims) ? { ...s, claims } : s;
}

/**
 * PRO-19 / 02 §3.6 answer{grant}'s effect (Plan 6 decides its validity): every listed HELD claim gets exactly `g`
 * (HELD → HELD + grant, 02 §3.5); unknown and non-HELD ids are skipped.
 */
export function applyGrant(s: FoldState, claimIds: readonly string[], g: ClaimGrant): FoldState {
  return onClaims(s, (claims) => {
    let changed = false;
    for (const id of claimIds) {
      const c = has(claims, id) ? claims[id]! : undefined;
      if (c === undefined || c.state !== 'HELD') continue;
      c.grant = { req_id: g.req_id, grantee: { peer: g.grantee.peer, epoch: g.grantee.epoch, seat: g.grantee.seat }, cs_id: g.cs_id, since_height: g.since_height };
      changed = true;
    }
    return changed;
  });
}

/** Ends every grant `cause` ends (02 §3.6 (a)–(d)); no claim's state changes. */
export function endGrants(s: FoldState, cause: GrantEndCause): FoldState {
  return onClaims(s, (claims) => endGrantsIn(claims, cause));
}

/**
 * X-25 (for Plan 6): ends the grants whose req_id is reqId (one go-first request's grant, on each of its claims) — a
 * returned request or a landed grantee CS; endGrants ends grants in bulk by cause. `cause` and `height` name the ending
 * op for Plan 6's caller; neither is stored (a grant has no end record). Unknown reqId → s itself.
 */
export function endGrant(s: FoldState, reqId: string, cause: GrantEndCause, height: number): FoldState {
  void cause;
  void height;
  return onClaims(s, (claims) => endGrantsIn(claims, { kind: 'returned', reqId }));
}

/**
 * X-25: answer{release}'s claim effect (02 §3.6): each listed claim that is HELD or STALE and held by holderSeat becomes
 * RELEASED with release_reason 'answer' and terminal_height = height, its grant ended (end (d)); other ids are skipped.
 */
export function releaseClaimsByAnswer(s: FoldState, claimIds: readonly string[], holderSeat: { peer: string; epoch: string; seat: string }, height: number): FoldState {
  const listed = new Set(claimIds);
  return onClaims(s, (claims) => releaseWhere(claims, (c, id) => listed.has(id) && c.holder.peer === holderSeat.peer
    && c.holder.epoch === holderSeat.epoch && c.holder.seat === holderSeat.seat, 'answer', height));
}

/** X-25: the STALE claims of (peer, epoch) become RELEASED with no release_reason and terminal_height = height (as a rejoin of an absent epoch). */
export function releaseStaleClaims(s: FoldState, peer: string, epoch: string, height: number): FoldState {
  return onClaims(s, (claims) => releaseWhere(claims, (c) => c.state === 'STALE' && c.holder.peer === peer && c.holder.epoch === epoch, undefined, height));
}

/**
 * PRO-36 (Plan 6's presume_absent): the (peer, epoch)'s HELD claims become STALE (terminal_height stays absent; STALE
 * never blocks, PRO-17) and grants whose grantee is that epoch end (grant end (c)).
 */
export function staleClaims(s: FoldState, peer: string, epoch: string): FoldState {
  return onClaims(s, (claims) => {
    let changed = false;
    for (const c of Object.values(claims)) {
      if (c.state !== 'HELD' || c.holder.peer !== peer || c.holder.epoch !== epoch) continue;
      c.state = 'STALE';
      changed = true;
    }
    return endGrantsIn(claims, { kind: 'epoch_end', peer, epoch }) || changed;
  });
}

/** A folded request's parties, read from the opaque requests map (02 §3.3 fold state `requests`; Plan 6 types it). */
interface RequestParties { readonly reqId: string; readonly from: { peer: string; epoch: string; seat: string }; readonly toHolder: { peer: string; epoch: string; seat: string }; }
function partiesOf(v: unknown): RequestParties | null {
  if (!isObj(v)) return null;
  const seatOf = (x: unknown): { peer: string; epoch: string; seat: string } | null =>
    isObj(x) && typeof x['peer'] === 'string' && typeof x['epoch'] === 'string' && typeof x['seat'] === 'string' ? { peer: x['peer'], epoch: x['epoch'], seat: x['seat'] } : null;
  const from = seatOf(v['from']);
  const toHolder = seatOf(v['to_holder']);
  const reqId = v['req_id'];
  return from === null || toHolder === null || typeof reqId !== 'string' ? null : { reqId, from, toHolder };
}

/**
 * The request a reservation claim op names when the op's reservation bullets of 02 §3.6 hold, else null: an
 * answer{release} on a request q with q.req_id = reserved_for_req, written by the same writer's peer, was folded
 * earlier in the commit; the writer is q's to_holder peer; the holder is q's from seat, still live (its epoch taken
 * from q). The ordinary overlap bullet is applyClaimRow's row 7.
 */
function reservationRequest(s: FoldState, op: ClaimOp, w: WriterId, earlierInCommit: readonly AnswerRelease[]): RequestParties | null {
  const r = op.reserved_for_req;
  if (r === undefined) return null;
  if (!earlierInCommit.some((a) => a.reqId === r && a.kind === 'release' && a.writerPeer === w.peer)) return null;
  for (const key of Object.keys(s.requests).sort()) {
    if (!key.startsWith(`${r}|`)) continue;
    const q = partiesOf(s.requests[key]);
    if (q === null || q.reqId !== r || q.toHolder.peer !== w.peer) continue;
    if (q.from.peer !== op.holder.peer || q.from.seat !== op.holder.seat) continue;
    const seat = `${q.from.peer}/${q.from.epoch}/${q.from.seat}`;
    if (has(s.seats, seat) && s.seats[seat]!.status === 'live') return q;
  }
  return null;
}

/**
 * 02 §3.6: a reservation claim op is valid iff it carries reserved_for_req = r, an answer{release} by the same writer
 * on a request q with q.req_id = r was folded earlier in the same commit (`earlierInCommit`), the writer is q's
 * to_holder peer, the holder is q's from seat (still live). The ordinary overlap bullet is NOT tested here (it needs
 * the fold inputs): foldCommit's overlap row decides it, and a Plan 6 caller using this helper alone must run the
 * overlap test itself (plan :1015 names it; SPEC review M-3). Before Plan 6 foldCommit always passes an empty
 * earlierInCommit (R4-06).
 */
export function reservationValid(s: FoldState, op: ClaimOp, writer: WriterId, earlierInCommit: readonly AnswerRelease[]): boolean {
  return reservationRequest(s, op, writer, earlierInCommit) !== null;
}
