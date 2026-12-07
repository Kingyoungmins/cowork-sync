// Hunk attribution port (REG-19; R4-05) — Task 5 declared the port type; Task 12 adds csAttribution, the one
// attribution the engine binds (04-regions §3.7; CCI-27's table, 06-claude §3.8.3); F4-31 adds csAttributionOf, the
// path-filtered form over the CS table.
import type { PeerId } from '../board/ids.js';
import type { Hunk } from '../regions/types.js';
import { seatOfCs } from '../holds/changesets.js';
import type { SeatKey } from './types.js';

/** Seats of the change-set authors behind one hunk of one path (REG-19's S(h)). */
export interface HunkAttributionPort { seatsOf(csIds: readonly string[], path: string, hunk: Hunk, self: PeerId): readonly SeatKey[]; }

/** The seats the CS ids spell, deduplicated (CCI-30: the agents of one seat are one seat), each of peer `self`. */
function seatsOfCs(csIds: readonly string[], self: PeerId): readonly SeatKey[] {
  return [...new Set(csIds.map(seatOfCs))].map((seat) => ({ peer: self, seat }));
}

/**
 * The CS-seat attribution without a CS table (R4-05; 04 §3.7): every hunk of the group is authored by every group
 * CS's seat. The peer of every seat is `self`: the gate gates this daemon's own ready trees, so the authors are this
 * daemon's seats; the human CS (`<peer>/human/<n>`, seatOfCs 'human') is this peer's human pseudo-seat, which is
 * exactly the exception REG-19's human clause reads. Path-blind, so it answers a superset of csAttributionOf's seats:
 * it only ever makes more hunks foreign (it may hold a holder's own edit whose group carries another seat's CS on
 * other paths — the binding with the CS table is csAttributionOf).
 */
export const csAttribution: HunkAttributionPort = Object.freeze({
  seatsOf(csIds: readonly string[], path: string, hunk: Hunk, self: PeerId): readonly SeatKey[] {
    void path; void hunk;
    return seatsOfCs(csIds, self);
  },
});

/**
 * The CS-seat attribution over the CS table (plan line 2536, F4-31; 04 §3.7 "the gate does not block the holder's own
 * hunks"): the hunks of p are authored by the seats of the group CSs whose CS-table paths contain p. `pathsOf(csId)`
 * answers a CS's paths, null for a CS the table does not list — such a CS is kept (unknown authorship never narrows
 * S(h)); when no CS of the group names p, the whole group's seats are kept (some CS authored the hunk). Both keep
 * the answer a superset of the true authors: the gate may block more, never less.
 */
export function csAttributionOf(pathsOf: (csId: string) => readonly string[] | null): HunkAttributionPort {
  return Object.freeze({
    seatsOf(csIds: readonly string[], path: string, hunk: Hunk, self: PeerId): readonly SeatKey[] {
      void hunk;
      const on = csIds.filter((id) => {
        const paths = pathsOf(id);
        return paths === null || paths.includes(path);
      });
      return seatsOfCs(on.length === 0 ? csIds : on, self);
    },
  });
}
