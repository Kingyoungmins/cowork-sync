// Algorithm GATE (04-regions §3.7, §3.1 `gate`; REG-19…REG-21; R1-120…R1-127; T-REG-24; R4-37, R4-05, R4-63) — Task 12.
// Pure over the host's accessors: hunks(A[p], R[p]) on the group's changed paths that carry a claim only, every
// foreign claim mapped into A[p] (REG-07 local mode, Task 11's mapClaimInto; the M22 form maps by label), Task 6's
// touch per hunk with the post table of R[p], the blocked per the attributed CS. It consults no hold registry,
// writes nothing (R1-121, REG-20, REG-13) and returns blocked CSs — never hunks to remove (REG-02). Fail closed
// (F4-30, INV-FENCE): a side whose rows cannot be read, or whose diff overran, is a WHOLE_FILE touch of every claim
// on the path, never "no hunks". The full-D diff runs in the region worker pool when the host offers one (F4-60,
// 04-regions:99); the claim mapping is REG-07's local mode under deadline('map') — D > 5,000 or > 200 ms maps
// WHOLE_FILE, which only blocks more (F4-61, 04-regions:499, R-F4-8). gate() itself emits no trace (TC-F10-14:
// predictRevert, which calls it, emits nothing); regionGate emits the one `gate` event per call (R4-63).
// src/claims imports src/engine never (R4-02).
import type { PeerId } from '../board/ids.js';
import type { FoldState } from '../board/fold.js';
import type { Oid } from '../git/oid.js';
import type { GitRepo, TreeEntry, TreeMap } from '../git/repo.js';
import type { Trace } from '../ports/trace.js';
import type { BlobRef, Hunk, Language, Ranges, RegionTable, TableOrNone, Unit } from '../regions/types.js';
import { isDisk } from '../regions/types.js';
import { D_CAP, editDistance, hunks, imageOf } from '../regions/mapper.js';
import { SnapshotGoneError } from '../regions/snapshots.js';
import { groupNameHit, type PartialTypeInfo } from '../regions/groupName.js';
import { languageOf } from '../regions/runtime.js';
import { declaresPartial, partialTypeFiles } from '../regions/partial.js';
import { touch } from '../regions/touch.js';
import type { Deadline } from '../regions/budgets.js';
import type { GateBlockDetail, PublishGatePort } from '../holds/ports.js';
import type { HoldRecord } from '../holds/record.js';
import { seatOfCs } from '../holds/changesets.js';
import { claimView, isEarlier, mapByLabel, mapClaimInto, seatIsLater, type ClaimCtx, type MapMemo } from './view.js';
import type { ClaimView, GateAdmitted, GateBlocked, GateResult, SeatKey, ViewClaim } from './types.js';
import type { HunkAttributionPort } from './attribution.js';
import type { ClaimHostView } from './host.js';
import type { ClaimStore } from './store.js';

/** The claim order map (R4-29): claim_id → {height, line}. */
type Order = ReadonlyMap<string, { height: number; line: number }>;

/** A never-expiring deadline: only for a host that offers no deadline('map') (a hand-built test host). B1 itself has no
 *  time budget (R4-71); its local-mode mapping does — REG-07's 200 ms cap (04-regions:499, F4-61). */
const NEVER: Deadline = {
  kind: 'gate', budgetMs: Number.POSITIVE_INFINITY,
  expired: (): boolean => false, remainingMs: (): number => Number.MAX_SAFE_INTEGER,
};

/** R4-37 (contract addition 1): `regionGate(host).gate` throws this for a tip other than the folded one (and with
 *  no fold yet); the publish step lets it end the window (fail closed). */
export class GateTipError extends Error {
  constructor(readonly tip: Oid, readonly folded: Oid | null) {
    super(`gate: tip ${tip} is not the folded tip${folded === null ? ' (no fold yet)' : ` ${folded}`}`);
    this.name = 'GateTipError';
  }
}

/** One ready publication group's GATE input (HLD-45): its CS ids, the changed paths and the ready pair's trees. */
export interface GateGroup { readonly paths: readonly string[]; readonly csIds: readonly string[]; readonly A: TreeMap; readonly R: TreeMap; }

/** The slice of ClaimHostView gate reads. Structural on purpose: the engine's claimHost builds one over the core,
 *  and the unit tests hand-build one over committed blobs. `lines` is the sync reader the diff and the claim
 *  mapping read through (null: the rows cannot be read — the gate fails closed, WHOLE_FILE); `load` makes a blob's
 *  rows readable by `lines` for every path kind (a missing blob is not an error — `lines` then answers null).
 *  `hunks` and `mapDeadline` are optional so a host without a worker pool or budgets still gates: without `hunks`
 *  the diff runs on the caller's thread capped at D_CAP (REG-07 step 5: D > 5,000 → WHOLE_FILE), without
 *  `mapDeadline` the mapping never expires. */
export interface GateHost {
  readonly store: ClaimStore; readonly self: PeerId; readonly regionSpec: string;
  readonly flags: { readonly perPcForeignness: boolean; readonly matchByLabel: boolean };
  readonly attribution: HunkAttributionPort;
  readonly trace: Trace;
  fold(): { readonly tip: Oid; readonly state: FoldState; readonly order: Order } | null;
  lines(ref: BlobRef): readonly Buffer[] | null;
  load(ref: BlobRef, path: string): Promise<void>;
  table(ref: BlobRef, path: string): Promise<TableOrNone>;
  bytes(ref: BlobRef, path: string): Promise<Buffer | null>;
  partialGrep(simpleName: string): Promise<PartialTypeInfo>;
  /** F4-60: hunks(from, to) in the region worker pool (RegionService.hunks) with no time budget (R4-71: B1 runs to
   *  completion; ROBUST I-4) and REG-07's D cap (D > 5,000 → 'WHOLE_FILE', as the host-less fallback; F4 N-1); 'ABSENT'
   *  is the empty file; `path` attributes a crash's REGION_BUDGET; a missing object or a crash → 'WHOLE_FILE'. */
  hunks?(from: BlobRef | 'ABSENT', to: BlobRef | 'ABSENT', path: string): Promise<readonly Hunk[] | 'WHOLE_FILE'>;
  /** F4-61: REG-07's local-mode deadline, deadline('map') (200 ms; expiry maps WHOLE_FILE). */
  mapDeadline?(): Deadline;
}

/** The claim context the mapping and the sibling rule read through (the fold, the store, self, the line reader). */
function ctxOf(host: GateHost): ClaimCtx {
  const f = host.fold();
  return {
    tip: f === null ? ('0'.repeat(40) as Oid) : f.tip,
    state: f === null ? null : f.state,
    order: f === null ? new Map() : f.order,
    store: host.store,
    self: host.self,
    regionSpec: host.regionSpec,
    lines: (ref: BlobRef) => host.lines(ref),
  };
}

/** REG-19 (04 §3.7): `c` is foreign to a hunk attributed to `seats` unless every attributed seat is `c`'s holder
 *  seat. The human exception: hunks attributed only to this peer's `human` never make a claim of this daemon
 *  foreign; another seat on the same PC stays foreign; agents of one seat are one seat (CCI-30). No attribution is
 *  the human pseudo-seat of some other daemon: foreign. `flags.perPcForeignness` (M21) compares peers instead of
 *  seats and replaces the human exception wholesale (11-testing §3.9 M21). */
export function isForeign(c: ViewClaim, seats: readonly SeatKey[], host: { readonly self: PeerId; readonly flags: { readonly perPcForeignness: boolean } }): boolean {
  if (seats.length === 0) return true;
  const holder: SeatKey = { peer: c.holder.peer, seat: c.holder.seat };
  const same = host.flags.perPcForeignness
    ? (a: SeatKey, b: SeatKey): boolean => a.peer === b.peer
    : (a: SeatKey, b: SeatKey): boolean => a.peer === b.peer && a.seat === b.seat;
  if (seats.every((s) => same(s, holder))) return false;
  // The human exception (REG-19): hunks attributed only to this peer's `human` — one CS or several (the daemon's
  // own delta beside a mid-turn capture) — never make a claim of this daemon foreign.
  if (!host.flags.perPcForeignness && seats.length > 0 && seats.every((s) => s.peer === host.self && s.seat === 'human')
    && c.holder.peer === host.self) return false;
  return true;
}

/** The blob refs the claim's mapping reads from (its source), for the preload step. */
function sourceRefs(c: ViewClaim): BlobRef[] {
  const src = c.source;
  return src.kind === 'tentative'
    ? [src.srcBlob]
    : src.anchorBlob === null ? src.tombstones.map((t) => t.anchorBlob) : [src.anchorBlob, ...src.tombstones.map((t) => t.anchorBlob)];
}

/** The step-5 units the hunk adds: the post table's leaf units meeting the hunk's post rows. */
function addedUnits(t: RegionTable, hs: readonly Hunk[]): Unit[] {
  return t.units.filter((u) => u.leaf && hs.some((h) => u.ranges.some(([lo, hi]) => lo <= (h.bLo <= h.bHi ? h.bHi : h.bLo) && h.bLo <= hi)));
}

/** The step-5 claimed units: the post table's leaf units meeting the claim's image (every leaf unit for a WHOLE_FILE image). */
function claimedUnits(t: RegionTable, mapped: Ranges | 'TOMBSTONE' | 'WHOLE_FILE'): Unit[] {
  if (mapped === 'WHOLE_FILE') return t.units.filter((u) => u.leaf);
  if (mapped === 'TOMBSTONE') return [];
  return t.units.filter((u) => u.leaf && mapped.some(([lo, hi]) => u.ranges.some(([l2, h2]) => lo <= h2 && l2 <= hi)));
}

/** hunks(A[p], R[p]) for GATE, or the whole-file form (one hunk over every row, `whole`) when a side's rows cannot be
 *  read or the diff could not finish — the caller then maps every claim WHOLE_FILE (fail closed, F4-30). An ABSENT
 *  side is the empty file. The diff runs in the host's worker pool when it offers one (F4-60); else on this thread
 *  capped at D_CAP (REG-07 step 5: D > 5,000 degrades WHOLE_FILE). */
async function sideHunks(host: GateHost, path: string, a: TreeEntry | undefined, r: TreeEntry | undefined): Promise<{ readonly hunks: readonly Hunk[]; readonly whole: boolean }> {
  const aLines = a === undefined ? [] : host.lines(a.oid);
  const rLines = r === undefined ? [] : host.lines(r.oid);
  const whole = { hunks: [{ aLo: 1, aHi: Math.max(1, aLines?.length ?? 1), bLo: 1, bHi: Math.max(1, rLines?.length ?? 1) }], whole: true } as const;
  if (aLines === null || rLines === null) return whole;
  if (host.hunks !== undefined) {
    const hs = await host.hunks(a === undefined ? 'ABSENT' : a.oid, r === undefined ? 'ABSENT' : r.oid, path);
    return hs === 'WHOLE_FILE' ? whole : { hunks: hs, whole: false };
  }
  if (editDistance(aLines, rLines, D_CAP) === null) return whole;
  return { hunks: hunks(aLines, rLines), whole: false };
}

/**
 * Algorithm GATE (04 §3.7): hunks(A[p], R[p]) on the changed paths only, foreign claims mapped into A[p], touch
 * per hunk, blocked per the attributed CS. `view` defaults to the host fold's claim view; predictRevert hands the
 * same shape over in-memory buffers. Emits no trace (regionGate does, once per call — TC-F10-14).
 */
export async function gate(host: GateHost, groups: readonly GateGroup[], tip: Oid, view: ClaimView | null = null): Promise<GateResult> {
  const ctx = ctxOf(host);
  const v = view ?? claimView(ctx) ?? { tip: '0'.repeat(40) as Oid, claims: [] };
  const blocked: GateBlocked[] = [];
  const admitted: GateAdmitted[] = [];
  const partials = new Map<string, PartialTypeInfo>();
  const mapDeadline = (): Deadline => host.mapDeadline?.() ?? NEVER;
  // ROBUST I-3: one memo per call — each claim (and each seat's claim REG-21 maps) is mapped into A[p] once.
  const memo: MapMemo = new Map();
  for (const g of groups) {
    for (const p of g.paths) {
      const aEntry = g.A.get(p);
      const rEntry = g.R.get(p);
      if (aEntry?.oid === rEntry?.oid) continue;   // a path with R[p] = A[p] is never parsed (REG-20)
      const claims = v.claims.filter((c) => c.path === p);
      if (claims.length === 0) continue;   // F4-60: no claim on p — no read, no parse, no diff
      // Preload every line array the diff and the mapping read (REG-07 local mode): both sides, each claim's
      // source, and the sibling drafts REG-21's rule maps into A[p].
      for (const e of [aEntry, rEntry]) if (e !== undefined) await host.load(e.oid, p);
      for (const c of claims) for (const ref of sourceRefs(c)) await host.load(ref, p);
      for (const d of host.store.drafts()) if (d.path === p) await host.load(d.srcBlob, p);
      const diff = await sideHunks(host, p, aEntry, rEntry);
      const hs = diff.hunks;
      if (hs.length === 0) continue;
      const postTable: TableOrNone = rEntry === undefined || diff.whole
        ? { kind: 'NO_TABLE', reason: rEntry === undefined ? 'special' : 'budget', lineCount: null }
        : await host.table(rEntry.oid, p);
      const lang: Language | null = languageOf(p);
      let rBytes: Buffer | null | undefined;   // read only for C#'s partial-type grep fallback
      for (const c of claims) {
        // The claim mapped into A[p] (REG-07 local mode); the M22 form maps the claim's unit by label into the post table.
        let mapped: Ranges | 'TOMBSTONE' | 'WHOLE_FILE';
        if (diff.whole) {
          mapped = 'WHOLE_FILE';   // an unreadable side or an overrun diff: every claim on p touches (fail closed, F4-30)
        } else if (host.flags.matchByLabel) {
          mapped = !('units' in postTable) ? [] : mapByLabel(c.label, postTable.units);
        } else if (aEntry === undefined) {
          mapped = 'WHOLE_FILE';   // a new file: every claim degrades (touch step 1)
        } else {
          mapped = mapClaimInto(ctx, c, aEntry.oid, mapDeadline(), memo);
        }
        const inPost = mapped === 'WHOLE_FILE' || mapped === 'TOMBSTONE' ? [] : imageOf(hs, mapped);
        let groupName = false;
        if (lang !== null && 'units' in postTable) {
          const added = addedUnits(postTable, hs);
          const claimed = claimedUnits(postTable, mapped);
          let partial: PartialTypeInfo | null = null;
          if (lang === 'c_sharp' && c.label.simple !== '') {
            const key = `${p}\u{0}${c.label.simple}`;
            const hit = partials.get(key);
            if (hit !== undefined) partial = hit;
            else {
              partial = await host.partialGrep(c.label.simple);
              partials.set(key, partial);
            }
          }
          if (partial !== null && partial.failed && rBytes === undefined) rBytes = rEntry === undefined ? null : await host.bytes(rEntry.oid, p);
          groupName = groupNameHit(lang, added, claimed, partial,
            partial !== null && partial.failed && rBytes !== null && rBytes !== undefined ? { path: p, fileDeclaresPartial: declaresPartial(rBytes, c.label.simple) } : undefined);
        }
        // REG-21's test per seat for this claim, once (it does not depend on the hunk — ROBUST I-3).
        const later = new Map<string, boolean>();
        const into = aEntry === undefined ? undefined : { to: aEntry.oid, deadline: mapDeadline(), memo };
        const isLater = (s: SeatKey): boolean => {
          const k = JSON.stringify([s.peer, s.seat]);
          let v = later.get(k);
          if (v === undefined) {
            v = seatIsLater(ctx, s, c, mapped, p, into);
            later.set(k, v);
          }
          return v;
        };
        for (const h of hs) {
          const seats = host.attribution.seatsOf(g.csIds, p, h, host.self);
          if (!isForeign(c, seats, host)) continue;
          const t = touch(h, { granularity: c.granularity, regionSpec: c.regionSpec }, { inBase: mapped === 'TOMBSTONE' ? [] : mapped, inPost, post: postTable, groupNameHit: groupName }, host.regionSpec);
          if (!t.touch) continue;
          // An active grant admits exactly the grantee's granted cs_id (PRO-19, T-REG-19).
          if (c.grant !== null && seats.length > 0 && seats.every((s) => s.peer === c.grant!.grantee.peer && s.seat === c.grant!.grantee.seat)
            && g.csIds.every((id) => id === c.grant!.cs_id)) {
            if (!admitted.some((a) => a.csId === c.grant!.cs_id && a.claimId === c.claimId && a.path === p)) admitted.push({ csId: c.grant!.cs_id, claimId: c.claimId, path: p });
            continue;
          }
          // A confirmed TENTATIVE sibling claim blocks only seats later in claim order (REG-21, R1-126): the seat's own
          // earlier drafts and claims are mapped into A[p] like c before they are compared (F4-32).
          const blocking = c.source.kind === 'tentative' ? seats.filter(isLater) : seats;
          if (blocking.length === 0) continue;
          for (const s of blocking) {
            for (const csId of csOfSeat(g, s, host.self)) {
              if (blocked.some((b) => b.csId === csId && b.claimId === c.claimId)) continue;
              blocked.push({ csId, claimId: c.claimId, holder: { peer: c.holder.peer, seat: c.holder.seat }, path: p, reason: t.reason });
            }
          }
        }
      }
    }
  }
  return { blocked, admitted };
}

/** The group's CS ids whose seat is `s` (seatOfCs spells the seat in every CS id — a human or recovered CS reads
 *  'human'). An empty list means the group names no CS of this seat: no blocked entry (the spec records blocks
 *  "for every CS attributed to `h`", and the CS-seat attribution only ever answers the group's own seats). */
function csOfSeat(g: GateGroup, s: SeatKey, self: PeerId): readonly string[] {
  return g.csIds.filter((id) => s.peer === self && seatOfCs(id) === s.seat);
}

/** The claim-order claim view at the leased tip (the fold's claim view; null before the first fold). */
export function viewAtFold(host: GateHost): ClaimView | null {
  return claimView(ctxOf(host));
}

/**
 * R4-37, X-15, X-27 (contract additions 1–3): the `PublishGatePort` binding. `gate(repo, tip, A, R, paths,
 * csIds)` runs Algorithm GATE over the one ready pair at the exact leased tip — a tip other than the folded one
 * (and no fold yet) throws GateTipError (fail closed; R4-37) — adds every CS the claim store blocks
 * (`store.blockedBy`, R4-28: a CS whose own claim op folded invalid by overlap is blocked at its group's next
 * gate call) as a `claim_overlap` entry, emits the one `gate` trace event and answers the full detail (X-15) with
 * `claimId` naming the earliest blocking claim in claim order. `claimStillBlocks` re-runs the touch test on
 * hunks(H0, H1) of the record's `claim:` guards at the host's folded tip (Table 3's `claim` PREDICATE, B3-03).
 */
export function regionGate(host: GateHost): PublishGatePort {
  return {
    async gate(_repo, tip, A, R, paths, csIds) {
      const f = host.fold();
      if (f === null || f.tip !== tip) throw new GateTipError(tip, f?.tip ?? null);
      const result = await gate(host, [{ paths, csIds, A, R }], tip);
      const blocked: GateBlocked[] = [...result.blocked];
      for (const csId of csIds) {
        if (blocked.some((b) => b.csId === csId)) continue;
        const partner = host.store.blockedBy(csId);
        if (partner === null) continue;
        const rec: FoldState['claims'][string] | undefined = f.state.claims[partner];
        const draft = host.store.drafts().find((d) => d.claimId === partner);
        blocked.push({
          csId, claimId: partner,
          holder: rec !== undefined ? { peer: rec.holder.peer, seat: rec.holder.seat } : { peer: draft?.seat.peer ?? host.self, seat: draft?.seat.seat ?? 'human' },
          path: rec?.path ?? draft?.path ?? '',
          reason: 'claim_overlap',
        });
      }
      const detail: GateBlockDetail = { blocked, admitted: result.admitted };
      host.trace.emit({
        kind: 'gate', peer: host.self, tip: String(tip), csIds: [...csIds],
        blocked: blocked.map((b) => ({ cs: b.csId, claim: b.claimId, holder: `${b.holder.peer}/${b.holder.seat}`, path: b.path, reason: b.reason })),
        admitted: result.admitted.map((a) => ({ cs: a.csId, claim: a.claimId, path: a.path })),
      });
      // Plan 4 Task 15 (REG-24 (b)): the detail rides even on a pass — its admitted rows are the fence's gate input.
      if (blocked.length === 0) return { block: null, detail };
      return { block: { claimId: earliest(blocked, viewAtFold(host)), claimIds: claimIdsOf(blocked), detail } };
    },
    claimStillBlocks: (r: HoldRecord) => stillBlocks(host, r),
  };
}

/** The blocking claim ids, first-seen order (X-15). */
function claimIdsOf(blocked: readonly GateBlocked[]): readonly string[] {
  const out: string[] = [];
  for (const b of blocked) if (!out.includes(b.claimId)) out.push(b.claimId);
  return out;
}

/** The earliest blocking claim in claim order (R4-37: `block.claimId` names it; a claim absent from the view ranks last). */
function earliest(blocked: readonly GateBlocked[], v: ClaimView | null): string {
  const order = new Map((v?.claims ?? []).map((c) => [c.claimId, c.order] as const));
  let best: string | null = null;
  let bestOrder: { tier: 0 | 1; a: number; b: number } | null = null;
  for (const b of blocked) {
    const o = order.get(b.claimId) ?? { tier: 0 as const, a: Number.MAX_SAFE_INTEGER, b: 0 };
    if (bestOrder === null || isEarlier(o, bestOrder)) {
      bestOrder = o;
      best = b.claimId;
    }
  }
  return best ?? blocked[0]!.claimId;
}

/** Table 3's `claim` PREDICATE (R4-37, B3-03; HLD-45's release rule: the claim PIN releases when the gate no longer
 *  blocks): B1's own decision (F4-35) — Algorithm GATE over the record as one group (`paths`, `cs_ids`, A = H0,
 *  R = H1; an ABSENT side is the path's absence, so a deletion or a new file is a whole-side hunk exactly as at B1)
 *  at the host's folded tip, answering true while any `claim:` guard's claim blocks a record CS. A guard whose
 *  claim is absent from the view (released, stale, never landed) does not block; a grant admits only when every
 *  record cs_id is the granted one (PRO-19, as B1); every read GATE cannot make fails closed (F4-30); no fold
 *  answers true (fail closed). A record with several `claim:` guards answers true while either blocks. Like
 *  regionGate, a record CS the claim store blocks against a guard claim (`store.blockedBy`, R4-28) answers true. */
async function stillBlocks(host: GateHost, r: HoldRecord): Promise<boolean> {
  const guards = new Set(r.guards.map((g) => g.name).filter((n) => n.startsWith('claim:')).map((n) => n.slice('claim:'.length)));
  if (guards.size === 0) return false;
  const f = host.fold();
  if (f === null) return true;   // fail closed: no fold, no answer (B3-03)
  if (!('h0' in r.blobs)) return false;   // a three-slot record never carries a `claim:` guard
  const A = new Map<string, TreeEntry>();
  const R = new Map<string, TreeEntry>();
  for (const p of r.paths) {
    const h0 = r.blobs.h0[p] ?? 'ABSENT';
    const h1 = r.blobs.h1[p] ?? 'ABSENT';
    if (h0 !== 'ABSENT') A.set(p, { path: p, mode: '100644', oid: h0 });
    if (h1 !== 'ABSENT') R.set(p, { path: p, mode: '100644', oid: h1 });
  }
  // regionGate's store.blockedBy leg (R4-28, SPEC I-3): a record CS whose own claim op folded invalid by overlap with
  // a guard claim stays blocked at B1, so the PIN stays — its hunks need not touch the partner in local mode.
  for (const cs of r.cs_ids) {
    const partner = host.store.blockedBy(cs);
    if (partner !== null && (guards.has(partner) || partner.split(',').some((id) => guards.has(id)))) return true;
  }
  const res = await gate(host, [{ paths: r.paths, csIds: r.cs_ids, A, R }], f.tip);
  return res.blocked.some((b) => guards.has(b.claimId));
}

export type { GitRepo, TreeMap, Oid };

/** The 0x0A rows of a buffer (each row keeps its LF; the trailing empty part is dropped) — bytes only, no text
 *  decode (L-UTF8-WRITE): the cache's line rows are the blob's bytes cut at 0x0A, CRLF rows keep their CR. */
function splitLines(b: Buffer): readonly Buffer[] {
  const rows: Buffer[] = [];
  let start = 0;
  while (start < b.length) {
    const nl = b.indexOf(0x0a, start);
    if (nl === -1) {
      rows.push(b.subarray(start));
      break;
    }
    rows.push(b.subarray(start, nl + 1));
    start = nl + 1;
  }
  return rows;
}

/**
 * The GateHost of the engine's ClaimHostView (R4-36) — the one place the engine's claim host is read into GATE's
 * inputs (src/claims imports src/engine never, R4-02): the view's store, self, regionSpec, mutant flags,
 * attribution and trace verbatim, its fold (the leased tip, R4-37's check), and the region service's plumbing —
 * `lines` reads the table cache's line arrays (a DiskSnapshotId reads the snapshot store; a released one its pinned
 * line array, else null — never a throw, F4-37); `load` reads the blob's rows through `regions.lines` (bytes →
 * lineArray, for every path kind: a path whose table is never cached — .ipynb, binary, -text, filter,
 * working-tree-encoding — and a parse overrun included, F4-30) into the cache's lines-only entry, with no parse;
 * `hunks` is the worker-pool diff (`regions.hunks`, F4-60) with no deadline — B1 has no time budget, so a diff queued
 * behind other jobs never expires into a whole-file block (R4-71, ROBUST I-4) — under REG-07's D cap (F4 N-1), and
 * `mapDeadline` deadline('map')
 * (F4-61); `table`
 * and `bytes` answer NO_TABLE/null for an unreadable blob; every read the adapter cannot make answers null, which
 * GATE turns into a WHOLE_FILE touch (P2-safe: a slow or missing read blocks more, never passes a hunk).
 * `partialGrep` is Task 6's partial-type grep over the service. GateTipError and the port contract stay in
 * regionGate; this adapter only feeds it.
 */
export function claimGateHost(view: ClaimHostView): GateHost {
  const regions = view.regions;
  return {
    store: view.store,
    self: view.self,
    regionSpec: view.regionSpec,
    flags: view.flags,
    attribution: view.attribution,
    trace: view.trace,
    fold: () => view.fold(),
    lines: (ref) => {
      if (!isDisk(ref)) return regions.deps.cache.lines(ref) ?? null;
      try {
        return splitLines(regions.deps.snapshots.bytes(ref));
      } catch (e) {
        if (e instanceof SnapshotGoneError) return regions.deps.cache.lines(ref) ?? null;   // REG-35: a pinned line array outlives the handle
        throw e;
      }
    },
    load: async (ref, path) => {
      if (isDisk(ref) || regions.deps.cache.lines(ref) !== undefined) return;
      try {
        const rows = await regions.lines(ref, path);
        if (rows !== 'MISSING') regions.deps.cache.putLines(ref, rows);
      } catch { /* an unreadable blob stays unreadable: lines() answers null → WHOLE_FILE (fail closed) */ }
    },
    hunks: async (from, to, path) => {
      try {
        // No time budget (R4-71, ROBUST I-4), but REG-07's D cap: D > 5,000 → WHOLE_FILE (04:578, F4 N-1).
        return await regions.hunks(from, to, { path, deadline: null, cap: D_CAP });
      } catch {
        return 'WHOLE_FILE';
      }
    },
    mapDeadline: () => regions.deps.budgets.deadline('map'),
    table: async (ref, path) => {
      try {
        return await regions.table(ref, path, { epochBase: view.epochBase() });
      } catch {
        return { kind: 'NO_TABLE', reason: 'special', lineCount: null };
      }
    },
    bytes: async (ref, path) => {
      try {
        const b = await regions.bytes(ref, path);
        return b === 'MISSING' ? null : b;
      } catch {
        void path;
        return null;
      }
    },
    partialGrep: (simpleName) => partialTypeFiles(regions, simpleName),
  };
}
