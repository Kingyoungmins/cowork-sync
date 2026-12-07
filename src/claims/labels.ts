// Label verification and the claim-label accessors (04-regions §3.17 "Label verification" steps 1–5 and the display
// paragraph, §3.18 row "Label verification", §3.19's last paragraph; REG-30, REG-34, SEC-35; R4-19, R4-24, R4-52,
// R4-54, R4-66; X-23, X-34) — Task 13. Reads only (L-REGION-WRITE): the verifier writes the one SEC-35 mismatch line
// to the daemon's security log and nothing else; every blob read goes through RegionService; every hunk and image
// from src/regions/mapper (L-ONE-MAPPER). Verification is display-only: it changes no fold verdict, touch result or
// claim view (REG-34's last sentence), never raises a message code (R2-D02) and never schedules a parse from
// `verified` (R4-66).
import { ABSENT, type Oid, type OidOrAbsent } from '../git/oid.js';
import type { PeerId } from '../board/ids.js';
import type { ClaimLabel, ClaimOp } from '../board/ops.js';
import { isAbsentPathForm } from '../board/ops.js';
import type { ClaimRec, FoldState } from '../board/fold.js';
import type { ClaimHostView } from './host.js';
import type { SeatKey, ViewClaim } from './types.js';
import { isEarlier, mapClaimInto } from './view.js';
import type { Deadline } from '../regions/budgets.js';
import { normalizeRanges } from '../regions/mapper.js';
import type { BlobRef, Language, Label, Ranges, TableOrNone } from '../regions/types.js';
import type { RegionCodeParams } from '../regions/codes.js';
import type { RegionService } from '../regions/service.js';
import { pathClassOf } from '../regions/pathClass.js';
import { validLabel } from '../sec/validators.js';

/** The row→label read (R4-19, REG-34 step 3) lives in src/regions/label.ts (the worker module owns the table
 *  shapes; L-REGION-DEPS) and is re-exported here as the contract's home (§Interfaces "Claims"). */
import { leafLabelAt } from '../regions/label.js';
export { leafLabelAt };

/** SEC-35's mismatch line (R4-52): one record per (claim_id, anchor), params with ids and paths only. */
export const SEC_RECORD_INVALID = 'SEC_RECORD_INVALID';

/** R4-19: the label of a file claim and of a path without a symbol table (F12's whole-file label). */
export const FILE_LABEL: ClaimLabel = Object.freeze({ kind: 'file', qualname: '', simple: '', type: '', disc: '' });

/** X-23: the one display helper every renderer uses for a claim label (Plan 5's since_query labels, Plan 6's texts,
 *  Plan 7's show/since/wrap, F04-a): '?' for null; else l.qualname when it is non-empty and passes validLabel
 *  (R4-24: a label field failing validLabel renders '?'), else '?'. Raw text, never capped here: the renderer applies
 *  glossary §19's caps ({label} 80, {sym} = path::label 80) and its own sanitizer. Pure; reads nothing. */
export function claimLabelText(l: ClaimLabel | null): string {
  if (l === null) return '?';
  return l.qualname !== '' && validLabel(l.qualname) ? l.qualname : '?';
}

const intersect = (a: Ranges, b: Ranges): boolean => {
  for (const [lo, hi] of a) for (const [lo2, hi2] of b) if (lo <= hi2 && lo2 <= hi) return true;
  return false;
};

/** 04 §3.17 / REG-30: the claim_id of a SHADOW key (seat_id, foreign claim_id, path): the earliest claim in claim
 *  order (isEarlier) among the foreign claims a denied hunk intersects; null when none. */
export function shadowClaimId(intersected: readonly ViewClaim[]): string | null {
  let best: ViewClaim | null = null;
  for (const c of intersected) if (best === null || isEarlier(c.order, best.order)) best = c;
  return best?.claimId ?? null;
}

/** Glossary §24 default 10, claim half: the seat's newest HELD claim by board position (claimOrder: highest height,
 *  then highest line); null when none. The request half (newest non-terminal request first) is Plan 6's. */
export function newestHeldClaim(
  state: FoldState,
  order: ReadonlyMap<string, { height: number; line: number }>,
  seat: { peer: PeerId; epoch: string; seat: string },
): string | null {
  let best: { id: string; a: number; b: number } | null = null;
  for (const [id, rec] of Object.entries(state.claims)) {
    if (rec.state !== 'HELD' || rec.holder.peer !== seat.peer || rec.holder.seat !== seat.seat) continue;
    const o = order.get(id);
    const a = o?.height ?? state.height;
    const b = o?.line ?? 0;
    if (best === null || a > best.a || (a === best.a && b > best.b)) best = { id, a, b };
  }
  return best?.id ?? null;
}

/** cowork_release(claim_id | "all"), /cowork release <claim_id>, cowork_show(id): "all" → the seat's HELD claim ids
 *  in claim order; a claim id with a folded record → [it]; anything else → 'NOT_FOUND'. Never resolves a label or a
 *  symbol name (REG-12, REG-30). */
export function resolveClaimArg(
  state: FoldState,
  order: ReadonlyMap<string, { height: number; line: number }>,
  seat: { peer: PeerId; epoch: string; seat: string },
  arg: string,
): readonly string[] | 'NOT_FOUND' {
  if (arg === 'all') {
    const held: Array<{ id: string; a: number; b: number }> = [];
    for (const [id, rec] of Object.entries(state.claims)) {
      if (rec.state !== 'HELD' || rec.holder.peer !== seat.peer || rec.holder.seat !== seat.seat) continue;
      const o = order.get(id);
      held.push({ id, a: o?.height ?? state.height, b: o?.line ?? 0 });
    }
    held.sort((x, y) => x.a - y.a || x.b - y.b || x.id.localeCompare(y.id));
    return held.map((h) => h.id);
  }
  return arg in state.claims ? [arg] : 'NOT_FOUND';
}

const cap64 = (s: string): string => (s.length > 64 ? s.slice(0, 64) : s);

/** The folded record's ViewClaim (the private shape view.ts's foldedView builds; regionNotes maps through it). */
function foldedClaim(claimId: string, rec: ClaimRec, order: ReadonlyMap<string, { height: number; line: number }>, height: number): ViewClaim {
  const o = order.get(claimId);
  return {
    claimId, path: rec.path, holder: rec.holder, granularity: rec.granularity, label: rec.label,
    regionSpec: rec.regionSpec, csId: rec.cs_id,
    source: {
      kind: 'folded', anchor: rec.anchor as Oid, anchorBlob: rec.base_blob === null ? null : (rec.base_blob as Oid),
      ranges: rec.ranges, tombstones: rec.tombstones.map((t) => ({ anchor: t.anchor as Oid, anchorBlob: t.anchor as Oid, ranges: t.ranges })),
    },
    order: { tier: 0, a: o?.height ?? height, b: o?.line ?? 0 },
    grant: rec.grant ?? null, reservedForReq: rec.reserved_for_req ?? null,
  };
}

/** The verdict data /cowork show <claim> (Plan 7) and deny/hold reason clauses (Plans 5, 6) render for one folded
 *  claim; never raised into status (04 §3.19, R4-54). In this order: REGION_SPEC_MISMATCH iff rec.regionSpec ≠
 *  host.regionSpec (peer = host.peerDisplay(holder.peer), ≤ 64 characters raw, glossary §19); REGION_WHOLE_FILE iff
 *  the fold-mode mapping of the claim's ranges from its anchor blob to `against` is WHOLE_FILE (D > 5,000, REG-07);
 *  REGION_BLOCK_ONLY iff `against`'s path class is 5 or 6 (reason = PathClassVerdict.blockReason);
 *  REGION_CONFLICT_MARKERS iff class 1. [] for an unknown claim id or 'ABSENT'. Writes nothing. */
export async function regionNotes(host: ClaimHostView, claimId: string, against: BlobRef | 'ABSENT'): Promise<RegionNote[]> {
  const f = host.fold();
  const rec = f?.state.claims[claimId];
  if (f === undefined || f === null || rec === undefined || against === 'ABSENT') return [];
  const notes: RegionNote[] = [];
  if (rec.regionSpec !== host.regionSpec) {
    notes.push({ code: 'REGION_SPEC_MISMATCH', params: { path: rec.path, claim_id: claimId, peer: cap64(host.peerDisplay(rec.holder.peer)) } });
  }
  const c = foldedClaim(claimId, rec, f.order, f.state.height);
  if (c.source.kind === 'folded' && c.source.anchorBlob !== null) {
    const image = mapClaimInto(ctxOf(host, f), c, against, host.regions.deps.budgets.deadline('map'));
    if (image === 'WHOLE_FILE') notes.push({ code: 'REGION_WHOLE_FILE', params: { path: rec.path, claim_id: claimId } });
  }
  const bytes = await host.regions.bytes(against, rec.path);
  if (bytes !== 'MISSING') {
    const epochBase = safeEpochBase(host);
    if (epochBase !== null) {
      const facts = { mode: '100644' as const, attrs: (await host.regions.deps.attrs(epochBase, [rec.path])).get(rec.path) };
      const v = pathClassOf(rec.path, bytes, facts, (l: Language) => host.regions.availability().get(l) === 'ok');
      if (v.cls === 5 || v.cls === 6) notes.push({ code: 'REGION_BLOCK_ONLY', params: { path: rec.path, reason: v.blockReason ?? 'no_grammar' } });
      else if (v.cls === 1) notes.push({ code: 'REGION_CONFLICT_MARKERS', params: { path: rec.path } });
    }
  }
  return notes;
}

export type RegionNote =
  | { readonly code: 'REGION_SPEC_MISMATCH'; readonly params: RegionCodeParams['REGION_SPEC_MISMATCH'] }
  | { readonly code: 'REGION_WHOLE_FILE'; readonly params: RegionCodeParams['REGION_WHOLE_FILE'] }
  | { readonly code: 'REGION_BLOCK_ONLY'; readonly params: RegionCodeParams['REGION_BLOCK_ONLY'] }
  | { readonly code: 'REGION_CONFLICT_MARKERS'; readonly params: RegionCodeParams['REGION_CONFLICT_MARKERS'] };

function safeEpochBase(host: ClaimHostView): Oid | null {
  try {
    return host.epochBase();
  } catch {
    return null;   // before a state exists there is no EPOCH_BASE to class against: no note rows
  }
}

/** The sync, cache-backed line reader the claim mapping reads through (REG-07's cache rule: a miss is a null, never
 *  a synchronous git read on the engine thread). */
function ctxOf(host: ClaimHostView, f: { tip: Oid; state: FoldState; order: ReadonlyMap<string, { height: number; line: number }> }) {
  return {
    tip: f.tip, state: f.state, order: f.order, store: host.store, self: host.self, regionSpec: host.regionSpec,
    lines: (ref: BlobRef) => host.regions.deps.cache.lines(ref) ?? null,
  };
}

/** The F12 RegionMapper (LIF-27, F12's attributionRows): labels of the leaf units touched by hunks(from, to) in to's
 *  table; a whole-file label for NO_TABLE paths and for an absent `to`; `from` = ABSENT → every leaf unit of to's
 *  table (T-F12-draft-same-computation shape). Reads only this daemon's own tables (04 §3.17 step 5: save attribution
 *  is unaffected by REG-34) at priority `save`; never calls LabelVerifier.verified (R1-164, 08 §3.7.2). */
export async function labelsOfChange(s: RegionService, from: OidOrAbsent, to: OidOrAbsent, path: string, epochBase: Oid): Promise<readonly Label[]> {
  if (to === ABSENT) return [FILE_LABEL];
  const t = await s.table(to, path, { epochBase, priority: 'save' });
  if (!('units' in t)) return [FILE_LABEL];               // NO_TABLE → the whole-file label
  if (t.grammar === null) return [FILE_LABEL];            // a block table names no leaf unit
  if (from === ABSENT) return t.units.filter((u) => u.leaf && !u.residue).map((u) => u.label);
  const [fromLines, toLines] = await Promise.all([s.lines(from, path), s.lines(to, path)]);
  if (fromLines === 'MISSING' || toLines === 'MISSING') return [FILE_LABEL];
  // F4-60 (04-regions:99, R-F4-8): the full-D diff runs in a worker at priority save, never on the engine thread;
  // an overrun or a crash degrades to the whole-file label (REG-07's WHOLE_FILE degrade).
  const r = await s.deps.workers.run({ kind: 'hunks', from: fromLines, to: toLines }, 'save', s.deps.budgets.deadline('map'));
  if (r.kind !== 'ok' || r.value === null) return [FILE_LABEL];   // null: past the job's cap (a capped job only)
  const rows = normalizeRanges(
    r.value
      .filter((h) => h.bLo <= h.bHi || h.bHi === h.bLo - 1)   // a deletion keeps its insertion point
      .map((h) => [h.bLo, Math.max(h.bLo, h.bHi)] as [number, number]),
  );
  const out: Label[] = [];
  for (const u of t.units) if (u.leaf && !u.residue && intersect(u.ranges, rows)) out.push(u.label);
  return out;
}

// ---- LabelVerifier (REG-34) ---------------------------------------------------------------------------------------

export interface ScheduleItem { readonly claimId: string; readonly opId: string; readonly rec: ClaimRec; }

const keyOf = (claimId: string, anchor: string): string => `${claimId}\u{0}${anchor}`;

/** REG-34's verifier: FIFO, one `label_at` job at a time at priority `bg`, keyed by (claim_id, anchor); a re-anchor
 *  is a new key (step 5). Emits no trace event and writes no op — the one line it writes is the SEC-35 mismatch
 *  record, once per key, to the daemon's security log (R4-52). */
export class LabelVerifier {
  /** The (claim_id, anchor) keys scheduled or answered, and their answers — pruned to the HELD claims (F4-77). */
  private readonly seen = new Set<string>();
  private readonly answers = new Map<string, ClaimLabel | null>();
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;

  constructor(private readonly host: HostLike, private readonly securityLog: LogLike) {}

  /** Schedules (bg worker, outside the fold and the gate decision) the re-derivation of each newly folded or
   *  re-anchored HELD claim op this daemon did not compute; one line on mismatch. A RELEASED or STALE record is
   *  never scheduled (F4-77). A record `own` names — its holder is this daemon in its current epoch, which the
   *  caller knows live (the attached host view's `epoch` is fixed when the host is built) — is verified by
   *  construction (REG-34 step 1, F4-76): its answer is the op's label at once, with no job. */
  schedule(claims: ReadonlyArray<ScheduleItem>, own: (rec: ClaimRec) => boolean = () => false): void {
    for (const it of claims) {
      if (it.rec.state !== 'HELD') continue;
      const key = keyOf(it.claimId, it.rec.anchor);
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      if (own(it.rec)) {
        this.answers.set(key, { ...it.rec.label });
        continue;
      }
      this.pending += 1;
      this.chain = this.chain.then(() => this.verifyOne(it)).catch(() => undefined);
    }
  }

  /** F4-77: forgets every key of a claim the fold no longer holds HELD (released, gone STALE or compacted away) and,
   *  ROBUST M-4, every older anchor of a HELD claim: 04 §3.17 step 5 recomputes after every re-anchor, so only the
   *  current (claim_id, anchor) key is ever asked for, and the memory follows the board. */
  prune(state: FoldState): void {
    for (const key of [...this.seen]) {
      const at = key.indexOf('\u{0}');
      const rec = state.claims[key.slice(0, at)];
      if (rec?.state === 'HELD' && rec.anchor === key.slice(at + 1)) continue;
      this.seen.delete(key);
      this.answers.delete(key);
    }
  }

  /** The verified label, or null (rendered '?'): unverified, unfinished, block/file/absent-path, NO_TABLE, an error
   *  span on the first line, a missing blob; never schedules a parse. */
  verified(claimId: string, anchor: Oid): ClaimLabel | null {
    return this.answers.get(keyOf(claimId, anchor)) ?? null;
  }

  /** Resolves when no verification job is queued or running (tests and the SIM harness only; the engine never awaits it). */
  async idle(): Promise<void> {
    await this.chain;
  }

  /** REG-34 steps 2–4 for one key. */
  private async verifyOne(it: ScheduleItem): Promise<void> {
    try {
      const key = keyOf(it.claimId, it.rec.anchor);
      const answer = await this.derive(it);
      if (this.seen.has(key)) this.answers.set(key, answer);   // a key pruned while its job ran stays forgotten
    } finally {
      this.pending -= 1;
    }
  }

  private async derive(it: ScheduleItem): Promise<ClaimLabel | null> {
    const rec = it.rec;
    const h = this.host.get();
    if (rec.granularity !== 'symbol') return null;                       // step 2: block and file claims are not verified
    if (isAbsentPathForm(rec) || rec.ranges.length === 0) return null;
    const epochBase = safeEpochBase(h);
    if (epochBase === null) return null;
    const bytes = await h.regions.bytes(rec.base_blob as Oid, rec.path);
    if (bytes === 'MISSING') return null;
    const facts = { mode: '100644' as const, attrs: (await h.regions.deps.attrs(epochBase, [rec.path])).get(rec.path) };
    const v = pathClassOf(rec.path, bytes, facts, (l: Language) => h.regions.availability().get(l) === 'ok');
    if (v.cls !== 4 || v.lang === null) return null;                     // step 3: a class-4 parse only
    const cached = h.regions.deps.cache.get(rec.base_blob as Oid, rec.path);
    if (cached !== undefined) return this.settle(it, leafLabelAt(cached, rec.ranges[0]![0]!));
    const r = await h.regions.deps.workers.run(
      { kind: 'label_at', lang: v.lang, ref: rec.base_blob as Oid, bytes, line: rec.ranges[0]![0]!, regionSpec: h.regionSpec },
      'bg', h.regions.deps.budgets.deadline('parse'),
    );
    if (r.kind !== 'ok') return null;                                    // deadline or crash: not verified, no REGION_BUDGET (04 §3.18)
    return this.settle(it, r.value);
  }

  /** REG-34 step 4's comparison: verified iff the derived label equals the op's label in all five fields; a non-null
   *  different label is a mismatch — one security line, params with ids and paths only (R4-52, SEC-35, SEC-38). */
  private settle(it: ScheduleItem, derived: Label | null): ClaimLabel | null {
    if (derived === null) return null;
    const claimed = it.rec.label;
    const same = derived.kind === claimed.kind && derived.qualname === claimed.qualname && derived.simple === claimed.simple
      && derived.type === claimed.type && derived.disc === claimed.disc;
    if (same) return { ...claimed };
    this.securityLog.write('security', SEC_RECORD_INVALID, {
      field: 'label', validator: 'verifyLabel', op_id: it.opId, claim_id: it.claimId,
      holder_peer: it.rec.holder.peer, anchor: it.rec.anchor, path: it.rec.path,
    });
    return null;
  }
}

/** The host the verifier reads through: RegionHost (the attached ClaimHostView); typed locally so src/claims keeps
 *  its one dependency direction (the real RegionHost is structurally this). */
export interface HostLike {
  get(): ClaimHostView;
}
interface LogLike {
  write(level: string, code: string, params?: Record<string, unknown>): void;
}
