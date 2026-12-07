// Breach (04 §3.16; REG-25; R4-51) — Task 5 declares BreachPort (type only); Task 15 adds BreachCommit, breach
// and logBreach. The breach walk itself (the (LA_C, TIP] first-parent live-code commits, the Cowork-* trailers,
// the tree diffs) reads src/git and src/board, which src/claims never imports (L-REGION-DEPS): it lives in
// src/engine/mergeChecks.ts, which builds one BreachCommit per live commit changing a claimed path and hands them
// here. This module maps the holder's claims into each commit's parent side (Task 11's mapClaimInto, REG-07 local
// mode), decides REG-25's path-level attribution questions and reports every touching hunk through Task 6's touch —
// pure over the caller's line cache (L-REGION-WRITE: it writes nothing; the hits travel only through BreachPort, X-28).
import { foldHunks, imageOf } from '../regions/mapper.js';
import { mapClaimInto, type ClaimCtx } from './view.js';
import { touch } from '../regions/touch.js';
import { seatOfCs } from '../holds/changesets.js';
import type { Deadline } from '../regions/budgets.js';
import type { PeerId } from '../board/ids.js';
import type { Oid } from '../git/oid.js';
import type { BlobRef, Hunk, Ranges, TableOrNone } from '../regions/types.js';
import type { Trace } from '../ports/trace.js';
import type { Log } from '../ports/log.js';
import type { BreachHit, ViewClaim } from './types.js';

/** The caller's handler of one breach report (Plan 6 binds a log-only port by default). */
export interface BreachPort { onBreach(hits: readonly BreachHit[]): void; }

/** A never-expiring deadline: only for a host that offers no deadline('map'). Breach itself has no time budget (like B1,
 *  R4-71); its local-mode mapping does — REG-07's 200 ms cap (F4-61). */
const NEVER: Deadline = {
  kind: 'gate', budgetMs: Number.POSITIVE_INFINITY,
  expired: (): boolean => false, remainingMs: (): number => Number.MAX_SAFE_INTEGER,
};

/** One live commit of the walk (04 §3.16): the trailers and the parent/commit blobs of every changed path the
 *  walk found a local HELD claim on. `blob = null` means C deleted the path; `parentBlob = null` means p is new in
 *  C (no parent side to map a claim into — no hit for it). `csIds` per path = the `Cowork-CS-Paths` lists naming
 *  the path; the commit's `Cowork-CS` trailers carry the state the grant exception reads. `baseMove` is the
 *  caller's reading of the `Cowork-Base` trailer (04 §3.16's exception: a base-move commit reports base_move: true). */
export interface BreachCommit {
  readonly commit: Oid;
  readonly baseMove: boolean;
  readonly writerPeer: PeerId | null;                       // the peer segment of Cowork-Writer (null: absent)
  readonly seats: readonly string[];                        // every Cowork-Seat value of the commit
  readonly csTrailers: ReadonlyArray<{ readonly csId: string; readonly state: 'closed' | 'checkpoint' }>;
  readonly paths: ReadonlyMap<string, { readonly parentBlob: Oid | null; readonly blob: Oid | null; readonly csIds: readonly string[] }>;
}

/** The caller's line and table accessors (the engine's table cache; unit tests hand-build one over committed blobs). */
export interface BreachHost {
  readonly self: PeerId;
  readonly regionSpec: string;
  lines(ref: BlobRef): readonly Buffer[] | null;
  load(ref: BlobRef, path: string): Promise<void>;
  table(ref: BlobRef, path: string): Promise<TableOrNone>;
 /** F4-60: hunks(from, to) in the region worker pool (RegionService.hunks under the D cap); absent, the diff runs here *  under REG-07's D cap (D > 5,000 → one hunk over every row). */ hunks?(from: BlobRef | 'ABSENT', to: BlobRef | 'ABSENT', path: string): Promise<readonly Hunk[] | 'WHOLE_FILE'>; /** F4-61: REG-07's local-mode deadline, deadline('map') (200 ms → WHOLE_FILE); absent, the mapping never expires. */ mapDeadline?(): Deadline;
}

/** The blob refs a claim's mapping reads from (its source), for the preload step. */
function sourceRefs(c: ViewClaim): BlobRef[] {
  const src = c.source;
  return src.kind === 'tentative'
    ? [src.srcBlob]
    : src.anchorBlob === null ? src.tombstones.map((t) => t.anchorBlob) : [src.anchorBlob, ...src.tombstones.map((t) => t.anchorBlob)];
}

/**
 * REG-25's path-level decisions (04 §3.16), decided per (commit, claim, path): skip when the grant landing (a
 * closed `Cowork-CS` trailer for an active grant's cs_id on that claim), when the commit is the holder peer's
 * human work (the writer peer is the holder peer and the commit's only Cowork-Seat is `human` — REG-19's
 * exception), or when the attribution for p is unambiguously the holder seat's (every CS naming p belongs to the
 * holder seat, else — with none — every Cowork-Seat is it). Mixed attribution still reports (P2): the primary
 * condition ("the attribution contains no CS of the holder seat, Cowork-Seat is not the holder seat") is read at
 * path level only when unambiguous, exactly as 04 §3.16 says.
 */
function skipFor(bc: BreachCommit, entry: { readonly csIds: readonly string[] }, c: ViewClaim): boolean {
  if (c.grant !== null && bc.csTrailers.some((t) => t.csId === c.grant!.cs_id && t.state === 'closed')) return true;   // the grant landing
  if (bc.writerPeer === c.holder.peer && bc.seats.length === 1 && bc.seats[0] === 'human') return true;                 // the holder peer's human work
  const seats = entry.csIds.length > 0 ? entry.csIds.map((id) => seatOfCs(id)) : bc.seats;
  return seats.length > 0 && seats.every((s) => s === c.holder.seat);                                                    // the holder seat's own commit
}

/**
 * REG-25 over the given commits and claims: each claim mapped into C^1[p], hunks(C^1[p], C[p]), touch per hunk,
 * every touching hunk one hit per (claim, commit) (the path-level attribution questions above were already
 * answered; the walk handed the candidates). The hits' `holdId` stays null — breachStep fills it (X-28).
 */
export async function breach(host: BreachHost, commits: readonly BreachCommit[], claims: readonly ViewClaim[]): Promise<BreachHit[]> {
  if (commits.length === 0 || claims.length === 0) return [];
  const hits: BreachHit[] = [];
  const ctx: ClaimCtx = {
    tip: '0'.repeat(40) as never, state: null, order: new Map(),
    store: { drafts: (): never[] => [] } as unknown as ClaimCtx['store'],
    self: host.self, regionSpec: host.regionSpec, lines: (ref: BlobRef) => host.lines(ref),
  };
  // Preload every line array the mappings and diffs read (REG-07 local mode reads stored blobs through the cache).
  for (const bc of commits) {
    for (const [p, e] of bc.paths) for (const ref of [e.parentBlob, e.blob]) if (ref !== null) await host.load(ref, p);
  }
  for (const c of claims) for (const ref of sourceRefs(c)) await host.load(ref, c.path);
  // F4-60: hunks(C^1[p], C[p]) once per (parent, blob) pair of this walk — through the host's worker pool when it offers
  // one, else here under REG-07's D cap; over the cap, unreadable or a failed job → one hunk over every row (every claim
  // on the path touches it: a degrade reports more, never less — R-F4-8).
  const memo = new Map<string, readonly Hunk[]>();
  const pairHunks = async (from: Oid, to: Oid | null, p: string, fromLines: readonly Buffer[], toLines: readonly Buffer[]): Promise<readonly Hunk[]> => {
    const key = `${from}>${to ?? 'ABSENT'}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let hs: readonly Hunk[] | 'WHOLE_FILE' | null;
    if (host.hunks !== undefined) {
      try {
        hs = await host.hunks(from, to ?? 'ABSENT', p);
      } catch {
        hs = 'WHOLE_FILE';
      }
    } else {
      hs = foldHunks(fromLines, toLines);
    }
    const out = hs === null || hs === 'WHOLE_FILE' ? [{ aLo: 1, aHi: Math.max(1, fromLines.length), bLo: 1, bHi: toLines.length }] : hs;
    memo.set(key, out);
    return out;
  };
  for (const bc of commits) {
    for (const [p, e] of bc.paths) {
      if (e.parentBlob === null) continue;   // p is new in C: the claim cannot predate the path
      const fromLines = host.lines(e.parentBlob);
      if (fromLines === null) continue;
      const toLines: readonly Buffer[] = e.blob === null ? [] : host.lines(e.blob) ?? [];
      const hs = await pairHunks(e.parentBlob, e.blob, p, fromLines, toLines);
      if (hs.length === 0) continue;
      const post: TableOrNone = e.blob === null
        ? { kind: 'NO_TABLE', reason: 'special', lineCount: null }
        : await host.table(e.blob, p);
      for (const c of claims) {
        if (c.path !== p || skipFor(bc, e, c)) continue;
        const mapped = mapClaimInto(ctx, c, e.parentBlob, host.mapDeadline?.() ?? NEVER);
        const inBase: Ranges | 'WHOLE_FILE' = mapped === 'TOMBSTONE' ? [] : mapped;
        const inPost = mapped === 'WHOLE_FILE' || mapped === 'TOMBSTONE' ? [] : imageOf(hs, mapped);
        let touched = false;
        for (const h of hs) {
          const t = touch(h, { granularity: c.granularity, regionSpec: c.regionSpec }, { inBase, inPost, post, groupNameHit: false }, host.regionSpec);
          if (t.touch) { touched = true; break; }
        }
        if (touched) {
          hits.push({ claimId: c.claimId, holder: { peer: c.holder.peer, seat: c.holder.seat }, commit: bc.commit, path: p, baseMove: bc.baseMove, holdId: null });
        }
      }
    }
  }
  return hits;
}

/**
 * The one report route (X-28): one daemon-log line per hit with ids only (CLAIM_BREACH_HIT, V-17 — claim_id,
 * holder, commit, path, base_move), one `breach` trace event per hit, then `onBreach` once per apply (nothing when
 * the hits are empty). No ApplyReport field carries breaches.
 */
export function logBreach(hits: readonly BreachHit[], sink: { readonly log: Log; readonly trace: Trace; readonly peer: string }, port: BreachPort): void {
  if (hits.length === 0) return;
  for (const h of hits) {
    sink.log.write('info', 'CLAIM_BREACH_HIT', {
      claim_id: h.claimId, holder_peer: h.holder.peer, holder_seat: h.holder.seat, commit: h.commit, path: h.path, base_move: h.baseMove,
    });
    sink.trace.emit({ kind: 'breach', peer: sink.peer, claim: h.claimId, holder: `${h.holder.peer}/${h.holder.seat}`, commit: h.commit, path: h.path, baseMove: h.baseMove });
  }
  port.onBreach(hits);
}
