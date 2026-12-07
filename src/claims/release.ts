// releaseClaims (X-22; Table B B-15; glossary §14 `claims_held`, 02-protocol §3.5; PRO-30) — Task 14. The one
// release emitter for Plans 5, 6 and 7: the drafts (`release` ops) a caller queues through `Outbox.add`, whose
// landing (the fold's release row) sets the records RELEASED with their terminal_height. Reads only through the
// host view; writes nothing (REG-35) — the store, the outbox and the registry head are unchanged until the
// caller queues the drafts (PRO-30, the release tests' assertNoWrites).
import type { ClaimHostView } from './host.js';
import type { SeatKey } from './types.js';
import type { OpDraft, ReleaseOp } from '../board/ops.js';
import { resolveClaimArg } from './labels.js';

/** The refusal of one target: not own (a foreign seat's, an unknown id, a STALE or RELEASED record) or not yet
 *  landed (this seat's TENTATIVE draft or an allocated, unlanded claim slot — never draft-owner-resolved, REG-30). */
export type ReleaseRefusal = { claimId: string; why: 'not_own' | 'unlanded' };

/** X-22: the release drafts for `holder`'s claims. `target` names claim ids explicitly, or 'all' — every HELD
 *  claim of the holder seat in claim order (`resolveClaimArg`'s 'all' form; STALE and other seats' claims are
 *  excluded). One release op when anything releases, `claim_ids` in claim order whatever the target's order;
 *  ids that resolve to nothing releasable are refused, never silently dropped; a label or a symbol name is
 *  never resolved (REG-12, REG-30). */
export function releaseClaims(core: ClaimHostView, holder: SeatKey, reason: ReleaseOp['reason'], target: readonly string[] | 'all'): { drafts: OpDraft[]; refused: ReleaseRefusal[] } {
  // The 'unlanded' half (X-22): this seat's TENTATIVE draft (ClaimStore) or an allocated, unlanded claim slot
  // (the outbox, through the host's optional port — memory-only, R4-31). Never resolved through a draft's owner
  // label (REG-30).
  const unlanded = (claimId: string): boolean =>
    core.store.drafts(holder).some((d) => d.claimId === claimId) || (core.hasClaimSlot?.(claimId) ?? false);
  const fold = core.fold();
  if (fold === null) {
    return { drafts: [], refused: target === 'all' ? [] : target.map((claimId) => ({ claimId, why: unlanded(claimId) ? 'unlanded' as const : 'not_own' as const })) };
  }
  const ids = target === 'all'
    ? resolveClaimArg(fold.state, fold.order, { peer: holder.peer, epoch: core.epoch, seat: holder.seat }, 'all')
    : target;
  if (ids === 'NOT_FOUND') return { drafts: [], refused: [] };
  const released: string[] = [];
  const refused: ReleaseRefusal[] = [];
  for (const claimId of ids) {
    const rec = fold.state.claims[claimId];
    if (rec === undefined) {
      // Not a folded record: this seat's TENTATIVE draft or an allocated, unlanded slot → 'unlanded'; an
      // unknown id → 'not_own'.
      refused.push({ claimId, why: unlanded(claimId) ? 'unlanded' : 'not_own' });
      continue;
    }
    if (rec.holder.peer !== holder.peer || rec.holder.seat !== holder.seat || rec.state !== 'HELD') {
      refused.push({ claimId, why: 'not_own' });   // a foreign seat's, a STALE or a RELEASED record
      continue;
    }
    released.push(claimId);
  }
  // Claim order (board first-parent position, then line) whatever the target's order.
  released.sort((a, b) => {
    const x = fold.order.get(a), y = fold.order.get(b);
    return (x?.height ?? 0) - (y?.height ?? 0) || (x?.line ?? 0) - (y?.line ?? 0) || (a < b ? -1 : a > b ? 1 : 0);
  });
  const drafts: OpDraft[] = released.length > 0
    ? [{ type: 'release', claim_ids: released, reason } as unknown as OpDraft]
    : [];
  return { drafts, refused };
}
