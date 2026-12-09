// src/claude/daemon/turnConfirmed.ts — Plan 5 Task 11 fix round 1: TurnContext.firstConfirmedInTurn (Plan 4 C-7, REG-33, R1-111), per
// daemon: the claims a seat first confirmed in its current turn (the drafts its PostToolUse / TXN-close confirmations created). The gate's
// PredictQuery and every seatEffect read it; a new turn (seat.turn.promptId, a fallback wake turn's start instant) starts an empty set.
import { turnKeyOf } from './shadow.js';
import type { DaemonCtx } from './ctx.js';
import type { Seat } from './seats.js';

const states = new WeakMap<DaemonCtx, Map<string, { turn: string; ids: Set<string> }>>();

function stateOf(ctx: DaemonCtx): Map<string, { turn: string; ids: Set<string> }> {
  let m = states.get(ctx);
  if (m === undefined) {
    m = new Map();
    states.set(ctx, m);
  }
  return m;
}

/** The claims this seat first confirmed in its current turn (a copy). */
export function confirmedInTurn(ctx: DaemonCtx, seat: Seat): ReadonlySet<string> {
  const e = stateOf(ctx).get(seat.seatId ?? '');
  return e !== undefined && e.turn === turnKeyOf(seat) ? new Set(e.ids) : new Set();
}

/** Notes the claim ids a confirmation of this seat drafted (its first confirmations in the turn); a new turn starts over. */
export function noteConfirmedInTurn(ctx: DaemonCtx, seat: Seat, claimIds: readonly string[]): void {
  const turn = turnKeyOf(seat);
  const m = stateOf(ctx);
  const seatId = seat.seatId ?? '';
  const e = m.get(seatId);
  if (e === undefined || e.turn !== turn) m.set(seatId, { turn, ids: new Set(claimIds) });
  else for (const id of claimIds) e.ids.add(id);
}
