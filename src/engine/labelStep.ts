// The claim-view and label steps (R4-53, F04, F05, F12; REG-34) — Task 13. src/claims/labels.ts owns LabelVerifier,
// RegionNote, claimLabelText and the rest; these steps delegate to it and keep the one WeakMap per EngineCore.
import type { FoldState } from '../board/fold.js';
import type { PeerId } from '../board/ids.js';
import type { ClaimLabel } from '../board/ops.js';
import type { Oid } from '../git/oid.js';
import type { BlobRef } from '../regions/types.js';
import type { ClaimView, SeatKey, ViewClaim } from '../claims/types.js';
import { LabelVerifier, regionNotes, type RegionNote, type ScheduleItem } from '../claims/labels.js';
import { claimView, claimViewOf } from '../claims/view.js';
import type { EngineCore } from './core.js';
import { claimHostOf } from './claimHost.js';
import { tombstoneBlobKnown } from './emitStep.js';

/** The sync, cache-backed line reader the claim mapping reads through (a cache miss is a null, never a git read). */
function linesOf(core: EngineCore): (ref: BlobRef) => readonly Buffer[] | null {
  return (ref) => core.regions.deps.cache.lines(ref) ?? null;
}

/** claimView over the fold at the leased tip (claimHostOf's fold()): null before the first fold. */
export function claimViewStep(core: EngineCore): ClaimView | null {
  const f = claimHostOf(core).fold();
  if (f === null) return null;
  return claimView({
    tip: f.tip, state: f.state, order: f.order, store: core.claims, self: core.peerId, regionSpec: core.deps.regionSpec, lines: linesOf(core),
    // view.ts:67's fix: a tombstone's blob is its anchor commit's entry at the path, as far as this core resolved it.
    tombstoneBlob: (anchor, path) => tombstoneBlobKnown(core, anchor, path),
  });
}

/** The F05 reader-seat form: claimViewOf over the fold at the leased tip. */
export function claimViewOfStep(core: EngineCore, reader: SeatKey): readonly ViewClaim[] {
  const f = claimHostOf(core).fold();
  if (f === null) return [];
  return claimViewOf({ tip: f.tip, state: f.state, order: f.order, store: core.claims, self: core.peerId, regionSpec: core.deps.regionSpec, lines: linesOf(core) }, reader);
}

/** The verified label (REG-34's cache read, never a parse): the verifier's answer for (claimId, anchor); null renders '?'. */
export function verifiedLabelStep(core: EngineCore, claimId: string, anchor: Oid): ClaimLabel | null {
  return labelVerifierOf(core).verified(claimId, anchor);
}

/** R4-53: the HELD claims this peer holds in the state fold, by holder seat; null → 0 (Plan 2's other literals). */
export function claimsHeld(state: FoldState | null, self: PeerId): number {
  if (state === null) return 0;
  let n = 0;
  for (const rec of Object.values(state.claims)) if (rec.state === 'HELD' && rec.holder.peer === self) n += 1;
  return n;
}

/** The verdict data of /cowork show <claim> (04 §3.19): the show-only region codes as RegionNote[]; never raised
 *  into status. `against` defaults to A[p] of this peer's current state (the record's base blob). */
export async function claimNotesStep(core: EngineCore, claimId: string, against?: BlobRef | 'ABSENT'): Promise<RegionNote[]> {
  const host = claimHostOf(core);
  let target: BlobRef | 'ABSENT' = 'ABSENT';
  if (against !== undefined) target = against;
  else {
    const f = host.fold();
    const rec = f === null ? undefined : f.state.claims[claimId];
    if (f !== null && rec !== undefined && rec.base_blob !== null) target = rec.base_blob as Oid;
  }
  return regionNotes(host, claimId, target);
}

/** The one verifier per EngineCore (module WeakMap), built from deps.regions.host and deps.regions.securityLog. */
const verifiers = new WeakMap<EngineCore, LabelVerifier>();

export function labelVerifierOf(core: EngineCore): LabelVerifier {
  let v = verifiers.get(core);
  if (v === undefined) {
    v = new LabelVerifier(core.deps.regions.host, core.deps.regions.securityLog);
    verifiers.set(core, v);
  }
  return v;
}

/** Schedules the re-derivations of newly folded claim ops (REG-34 step 1): every HELD record of this fold call's
 *  claims whose (claim_id, anchor) key the verifier has not seen (F4-77: RELEASED and STALE records are never
 *  scheduled, and the keys of claims no longer HELD are pruned first). Records whose holder is (core.peerId, the
 *  current epoch) are verified by construction — the verifier answers their op label with no job (F4-76). A
 *  re-anchor changes anchor and so is a new key (step 5). The verifier runs one job at a time at priority bg; it
 *  emits no trace event and writes no op, so SIM determinism holds whatever the job timing. */
export function labelStep(core: EngineCore, outcome: { state: FoldState } | null): void {
  if (outcome === null) return;
  const v = labelVerifierOf(core);
  v.prune(outcome.state);
  const items: ScheduleItem[] = [];
  for (const [claimId, rec] of Object.entries(outcome.state.claims)) {
    if (rec.state === 'HELD') items.push({ claimId, opId: rec.op_id, rec });
  }
  const epoch = core.revertEpoch();
  if (items.length > 0) v.schedule(items, (rec) => epoch !== null && rec.holder.peer === core.peerId && rec.holder.epoch === epoch);
}
