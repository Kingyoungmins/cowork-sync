// What one seed of a profile runs (Plan 2 Task 19, Plan 3 Task 16; 11-testing §3.3, §3.11; rulings R-31, R-32, R3-47, R3-49, R3-51):
// the seed tuple, the engine factory, the SimOptions and the exit oracles of run-shard.ts — the one composition every seed runner uses,
// so a test can read it without running a seed.
//   edits   R-31: human edits only (editGenerator, PROFILES.edits), seedFilesPlan2, the R-32 quiescence, no crash injection;
//   faults  the same plus partitions, transient rejections and lease races, and crash injection p = 0.02 per step;
//   holds   R3-47: holdsSetup — 3 peers by default, PROFILES.holds.steps (60) steps, seedFilesPlan3, crash rate 0.02, the MASS resume
//           before each quiescence round (EF2 D2);
//   claims  R4-59: claimsSetup — 3 peers per CLAIMS_PEER_PROFILE (p1 autocrlf, p2 win32), two scripted seats each on p0 and p1,
//           PROFILES.claims.steps (60) steps, seedFilesClaims, crash rate 0.02, every peer's region GitRepo a readGuard (INV-REG-READ),
//           the honest bindings of claimsBindings.ts (never labelNoise, never a boardLag);
//   seats   Plan 5 Task 17 (R5-16): seatsSetup — 3 peers (p1 autocrlf), each with an in-process ClaudeDaemon and 0–3 fake seats
//           (peer 0 at least 1), PROFILES.seats.steps (60) steps, seedFilesPlan2, crash rate 0.02.
// Every profile (R3-49, R3-37, R4-59) runs with one model noted by its generator — a MarkerModel, or (claims) a
// ClaimsModel — SimOptions.settled = holdTimersSettled and exitOracles(ns, {holds: {markers}, claims?}): Plan 2's
// six exit oracles followed by Plan 3's ten and, for claims, the seven Plan 4 oracles (X-112).
// tools/ is outside src/, so the L-CLOCK and L-PORTS lints do not apply here.
import type { MutantId } from '../../src/engine/deps.js';
import { CLAIMS_BINDINGS } from './claimsBindings.js';
import { RELEASE_NAMESPACE } from '../../src/engine/refs.js';
import { seededRandom } from '../../src/ports/random.js';
import { realEngine } from '../../test/sim/engineAdapter.js';
import { claimsSetup, editGenerator, holdsSetup, PROFILES, seedFilesPlan2 } from '../../test/sim/generators.js';
import { DEFAULT_QUIESCENCE, holdTimersSettled, type EngineFactory, type Oracle, type SeedTuple, type SimOptions } from '../../test/sim/harness.js';
import { MarkerModel, markerRun } from '../../test/sim/markers.js';
import { exitOracles } from '../../test/sim/oracles.js';
import type { ClaimsModel } from '../../test/sim/seats.js';
import { seatsSetup } from '../../test/sim/fakeSeats.js';
import type { Profile } from './seedProtocol.js';

/** R-31 / R3-47: crash injection of the `faults`, `holds` and `claims` profiles, per step. */
export const CRASH_RATE = 0.02;

export interface ProfileRun { tuple: SeedTuple; factory: EngineFactory; options: SimOptions; oracles: Oracle[]; /** The holds profile's MarkerModel, or the claims profile's ClaimsModel (R4-59). */ markers: MarkerModel | ClaimsModel; }

/**
 * One seed of `profile`: `steps` defaults to PROFILES[profile].steps (edits 40, faults 40, holds 60), `peers` to 3; `mutants` switches
 * test-build mutants on (R-29, R3-50).
 */
export function profileRun(seed: string, profile: Profile, o: { steps?: number; peers?: number; mutants?: readonly MutantId[] } = {}): ProfileRun {
  const steps = o.steps ?? PROFILES[profile].steps;
  const peers = o.peers ?? 3;
  const mutants = new Set(o.mutants ?? []);
  if (profile === 'holds') {
    const h = holdsSetup(seed, { mutants, steps, peers, crashRate: CRASH_RATE });
    return { tuple: h.tuple, factory: h.factory, options: h.options, markers: h.markers, oracles: exitOracles(RELEASE_NAMESPACE, { holds: { markers: h.markers } }) };
  }
  if (profile === 'claims') {
    // R4-59: claimsSetup is the only composer; the honest bindings (claimsBindings.ts) keep the run under the
    // readGuard without a wrapper. The exit list composes Plan 3's ten over an empty MarkerModel (the claims
    // profile composes no holds markers, so INV-NOLOSS is vacuous on the ledger) with the seven Plan 4
    // oracles (X-112) — every SIM run asserts Plan 2's six, Plan 3's ten and Task 17's rows.
    const c = claimsSetup(seed, { mutants, steps, peers, crashRate: CRASH_RATE, claims: CLAIMS_BINDINGS });
    const holds = new MarkerModel(markerRun(seed));
    return { tuple: c.tuple, factory: c.factory, options: c.options, markers: c.model, oracles: exitOracles(RELEASE_NAMESPACE, { holds: { markers: holds }, claims: { model: c.model } }) };
  }
  if (profile === 'seats') {
    // Plan 5 Task 17 (R5-16): seatsSetup is the only composer — each peer's in-process ClaudeDaemon and its fake seats. Task 18
    // appends the Claude oracles (oraclesClaude.ts); until then a seats seed asserts Plan 2's six and Plan 3's ten over its markers.
    const s = seatsSetup(seed, { mutants, steps, peers, crashRate: CRASH_RATE });
    return { tuple: s.tuple, factory: s.factory, options: s.options, markers: s.markers, oracles: exitOracles(RELEASE_NAMESPACE, { holds: { markers: s.markers } }) };
  }
  const markers = new MarkerModel(markerRun(seed));
  return {
    tuple: { seed, peers, ops: steps },
    factory: realEngine({ mutants }),
    markers,
    oracles: exitOracles(RELEASE_NAMESPACE, { holds: { markers } }),
    options: {
      generator: editGenerator(PROFILES[profile], markers),
      quiescence: DEFAULT_QUIESCENCE,
      seedFiles: seedFilesPlan2(seededRandom(`${seed}/files`)),
      settled: holdTimersSettled,
      ...(profile === 'faults' ? { crash: { rate: CRASH_RATE } } : {}),
    },
  };
}
