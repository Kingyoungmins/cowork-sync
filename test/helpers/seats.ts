// The scripted seat (Plan 4 Task 11; plan 1571, 2492–2493): PRO-20's seat bookkeeping driven through the real
// engine — seat_start queued before the first draft, edits through Engine.seatEffect (the pre-image is the
// TIP's blob, 'ABSENT' for a new path; the post registers in the core's own snapshot store), end() queues
// seat_end + release{reason: 'seat_end'} with the seat's folded claim ids and discards its drafts
// (PRO-20, R4-04, OQ-19, 2Q-17, 3Q-05, 2X-11). The draft's outbox slot is Task 14's: before it the outbox
// never holds a claim op (A-10).
import { ABSENT } from '../../src/git/oid.js';
import { randomHex } from '../../src/ports/random.js';
import type { Engine } from '../../src/engine/loop.js';
import type { EngineCore } from '../../src/engine/core.js';
import type { BlobRef } from '../../src/regions/types.js';
import type { ConfirmResult, TurnContext } from '../../src/claims/types.js';
import { testSnapshot } from './regionRuntime.js';

export interface ScriptedSeat {
  readonly seat: string;
  readonly csId: string;
  start(): void;
  edit(path: string, bytes: Buffer, o?: { csId?: string; hookFree?: boolean; turn?: TurnContext }): Promise<ConfirmResult>;
  end(): void;
}

export function scriptedSeat(f: { engine: Engine; core: EngineCore }, o?: { agent?: string }): ScriptedSeat {
  const core = f.core;
  const agent = o?.agent ?? 'main';
  // The seat's 32-hex id: the claim op's holder.seat must be one (R4-25's claimOp parser) and the CS-seat
  // attribution spells a CS's seat segment exactly so (csAttribution). The stand-in era's friendly `S<n>` name
  // never formed a valid claim op; the EMIT fill materializes through the same parser at every build.
  const seat = randomHex(core.deps.ports.random, 16);
  const csId = `${seat}/1`;
  let started = false;
  let ended = false;
  const start = (): void => {
    if (started || ended) return;
    started = true;
    core.outbox.add({ type: 'seat_start', seat_id: seat, permission_mode: 'default' });
  };
  return {
    seat,
    csId,
    start,
    edit: async (path, bytes, eo) => {
      start();
      const tip = core.revertTreesNow();
      const entry = tip?.TIP.get(path);
      const pre: BlobRef | 'ABSENT' = entry === undefined ? ABSENT : entry.oid;
      const post = testSnapshot(core.regions.deps.snapshots, path, bytes, 'scripted');
      const turn: TurnContext = eo?.turn ?? { origin: 'prompt', firstConfirmedInTurn: new Set<string>() };
      return f.engine.seatEffect({ seat, agent, csId: eo?.csId ?? csId, path, pre, post, turn });
    },
    end(): void {
      if (ended) return;
      ended = true;
      core.outbox.add({ type: 'seat_end', seat_id: seat, permission_mode: 'default' });
      // PRO-20: seat_end releases the seat's HELD claims from the fold (R4-04); the drafts are still
      // TENTATIVE — their outbox slot is Task 14's, so they are discarded, never released.
      const fold = core.leasedFold?.state.claims ?? {};
      const folded = Object.entries(fold)
        .filter(([, c]) => c.holder.peer === core.peerId && c.holder.seat === seat && c.state === 'HELD')
        .map(([id]) => id);
      if (folded.length > 0) core.outbox.add({ type: 'release', claim_ids: folded, reason: 'seat_end' });
      for (const d of [...core.claims.drafts()]) {
        if (d.seat.peer === core.peerId && d.seat.seat === seat) core.claims.discard(d.claimId);
      }
    },
  };
}
