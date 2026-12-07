// The claim store (04 §3.3 pins, §3.5 drafts; REG-21, REG-35; R4-24, R4-28, R4-31) — Task 5 (skeleton: claim ids,
// drafts bookkeeping, CS blocks and rejection memory), Task 11 (drafts, deferrals), Task 14 (emission).
import type { Random } from '../ports/random.js';
import type { TableCache } from '../regions/cache.js';
import type { SnapshotStore } from '../regions/snapshots.js';
import type { BlobRef } from '../regions/types.js';
import type { Draft, SeatEffect, SeatKey } from './types.js';

/** RFC 4648 base32, lowercase, of `bytes` (R4-24's 10-byte ids: 16 characters of [a-z2-7]). */
export function base32Of(bytes: Uint8Array): string {
  const A = 'abcdefghijklmnopqrstuvwxyz234567';
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += A[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += A[(value << (5 - bits)) & 31];
  return out;
}

/** A new claim id: RFC 4648 base32 lowercase of 10 random bytes (R4-24). No clock. */
export function newClaimId(r: Random): string {
  return base32Of(r.bytes(10));
}

/** The same blob handle: one stored oid, or one snapshot (path, oid) (a DiskSnapshotId is keyed by both). */
function sameRef(a: BlobRef, b: BlobRef): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  return a.path === b.path && a.oid === b.oid;
}

/** The snapshot-store owner token of one draft's pin (REG-35): `claim/<claimId>`. */
export const draftOwner = (claimId: string): string => `claim/${claimId}`;

/**
 * The claim store of one engine run (in memory): the confirmed TENTATIVE drafts, the CSs an own claim_overlap
 * blocked (R4-28), the deferred confirms of CONFIRM step 1 and the (claim_id, reason) rejections already reported
 * (PRO-38). A draft's srcBlob is pinned in the snapshot store under draftOwner(claimId) (REG-35: no object is
 * written and the bytes are never evicted while the draft is held).
 */
export class ClaimStore {
  private readonly held = new Map<string, Draft>();
  private readonly blocks = new Map<string, string>();
  private readonly heldEffects = new Map<string, SeatEffect[]>();
  private readonly rejected = new Set<string>();
  private seq = 0;   // the local confirmation order (R4-29)

  constructor(readonly snapshots: SnapshotStore, readonly cache: TableCache, readonly random: Random) {}

  newClaimId(): string {
    return newClaimId(this.random);
  }

  /** Confirmed TENTATIVE drafts, local confirmation order, all seats or one's. */
  drafts(seat?: SeatKey): readonly Draft[] {
    const all = [...this.held.values()].sort((a, b) => a.confirmSeq - b.confirmSeq);
    return seat === undefined ? all : all.filter((d) => d.seat.peer === seat.peer && d.seat.seat === seat.seat);
  }

  /**
   * Records a draft; replaces a draft with the same claimId keeping its confirmSeq (claim order follows the first
   * confirmation, R4-29; contract addition 3) and a new draft takes the next sequence number. Pins the draft's
   * srcBlob in the snapshot store under draftOwner(claimId) (REG-35). A replacement with another srcBlob (draft
   * reuse, R1-092) moves the pin (F4-37): the new snapshot is retained under a hand-over token first, then the old
   * pin is released and the new one taken under draftOwner — the held draft's srcBlob is readable at every step and
   * the replaced one is not kept alive.
   */
  putDraft(d: Omit<Draft, 'confirmSeq'>): Draft {
    const prev = this.held.get(d.claimId);
    const confirmSeq = prev === undefined ? ++this.seq : prev.confirmSeq;
    const owner = draftOwner(d.claimId);
    if (prev === undefined || !sameRef(prev.srcBlob, d.srcBlob)) {
      const handOver = `${owner}#replace`;
      if (typeof d.srcBlob === 'object') this.snapshots.retain(d.srcBlob, handOver);   // throws SnapshotGoneError for a released handle, before any change
      if (prev !== undefined && typeof prev.srcBlob === 'object') {
        this.snapshots.release(owner);
        this.cache.unpin(owner);
      }
      if (typeof d.srcBlob === 'object') {
        this.snapshots.retain(d.srcBlob, owner);
        this.cache.pin(d.srcBlob, owner);   // REG-35: never evicted while the draft is held
        this.snapshots.release(handOver);
      }
    }
    const draft: Draft = { ...d, confirmSeq };
    this.held.set(d.claimId, draft);
    return draft;
  }

  /** Unpins a draft (discard; Task 14 records the emission bookkeeping). */
  discard(claimId: string): void {
    const prev = this.held.get(claimId);
    if (prev === undefined) return;
    this.held.delete(claimId);
    if (typeof prev.srcBlob === 'object') {
      this.snapshots.release(draftOwner(claimId));
      this.cache.unpin(draftOwner(claimId));
    }
  }

  /** A draft's op landed: the folded record takes over; unpins (Task 14). */
  emitted(claimId: string): void {
    this.discard(claimId);
  }

  /** R4-28: an own claim_overlap names the CS it blocks, with the overlapping claim ids. */
  blockCs(csId: string, overlaps: string): void {
    this.blocks.set(csId, overlaps);
  }

  blockedBy(csId: string): string | null {
    return this.blocks.get(csId) ?? null;
  }

  /** Every CS block as [csId, overlaps] pairs (EngineInspection.claims.blocked; Task 14 clears them). */
  blockedAll(): Array<readonly [string, string]> {
    return [...this.blocks];
  }

  /** EMIT step 5: clears the CSs a now-published or released CS no longer blocks. */
  unblockWhere(pred: (overlaps: string) => boolean): void {
    for (const [csId, overlaps] of [...this.blocks]) if (pred(overlaps)) this.blocks.delete(csId);
  }

  /** CONFIRM step 1: a deferred confirm is kept per cs_id (one per path) until its next stable read or the CS boundary. */
  deferConfirm(e: SeatEffect): void {
    const list = this.heldEffects.get(e.csId) ?? [];
    if (!list.some((x) => x.path === e.path)) list.push(e);
    this.heldEffects.set(e.csId, list);
  }

  deferred(csId: string): readonly SeatEffect[] {
    return this.heldEffects.get(csId) ?? [];
  }

  clearDeferred(csId: string, path: string): void {
    const list = this.heldEffects.get(csId);
    if (list === undefined) return;
    const rest = list.filter((x) => x.path !== path);
    if (rest.length === 0) this.heldEffects.delete(csId);
    else this.heldEffects.set(csId, rest);
  }

  /** PRO-38: true the first time per (claim_id, reason), false on a repeat. */
  markRejected(claimId: string, reason: string): boolean {
    const key = `${claimId}\n${reason}`;
    if (this.rejected.has(key)) return false;
    this.rejected.add(key);
    return true;
  }

  /** Task 16 (PRO-25 claim part): drops every confirmed draft (each unpinned), the CS blocks and the deferred
   *  effects — a re-anchor's rebuilt outbox carries no claim slot and the store is emptied in the same step. */
  clear(): void {
    for (const id of [...this.held.keys()]) this.discard(id);
    this.blocks.clear();
    this.heldEffects.clear();
    this.seq = 0;
  }
}
