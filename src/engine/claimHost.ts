// The engine-side adapter of the claim host view (R4-36) — Task 5. src/claims may not import src/engine (R4-02):
// claimHostOf is the one place EngineCore is read into a ClaimHostView.
import type { PeerId } from '../board/ids.js';
import type { Scope, ScopeClass } from '../data/scope.js';
import type { HunkAttributionPort } from '../claims/attribution.js';
import { csAttributionOf } from '../claims/attribution.js';
import type { BreachPort } from '../claims/breach.js';
import type { ClaimHostView } from '../claims/host.js';
import type { SuspectPort } from '../claims/ports.js';
import type { Oid } from '../git/oid.js';
import type { TreeMap } from '../git/repo.js';
import type { RegionCode, RegionCodeParams } from '../regions/codes.js';
import type { EngineCore } from './core.js';
import { flowScope } from './core.js';
import { raiseRegionCode } from './regionCodes.js';
import { claimViewStep } from './labelStep.js';

/**
 * The claim host view of `core` (R4-36): its repo, region service and claim store, the fold at the leased tip
 * (core.leasedFold, set after every fold of prepareIteration), the newest iteration's scope (UNMANAGED before
 * one) and epoch base, and the test-build mutant flags (M21, M22, M46_n, R4-62). The optional RegionDeps ports
 * fall back to their Plan-2-shaped defaults (Task 12 binds csAttribution, Task 15 logBreach).
 */
export function claimHostOf(core: EngineCore): ClaimHostView {
  const deps = core.deps;
  return {
    repo: core.repo,
    regions: core.regions,
    store: core.claims,
    hasClaimSlot: (claimId: string): boolean => core.outbox.claimSlots().includes(claimId),   // X-22's 'unlanded' half
    self: core.peerId,
    // SPEC M-2: read live — core.ts attaches this view once, at core creation (before any state: the epoch was '').
    get epoch(): string {
      return core.revertEpoch() ?? '';
    },
    regionSpec: deps.regionSpec,
    fold: () =>
      core.leasedFold === null
        ? null
        : { tip: core.leasedFold.tip, state: core.leasedFold.state, order: core.folder.claimOrder() },   // claimOrder (R4-29, Task 8)
    // The claim view PREDICT's touches read (F4-75; 04 §3.11): the fold at the leased tip plus the store's drafts
    // (claimViewStep, Task 13); null before the first fold.
    view: () => claimViewStep(core),
    scope: (p) => scopeOf(core, p),
    epochBase: () => epochBaseOf(core),
    tipMap: () => tipMapOf(core),
    localSeats: (): ReadonlySet<string> => localSeatsOf(core),
    peerDisplay: (peer: PeerId): string => core.displayName(peer) ?? peer,
    // C4-20 item 1 (F4-31): the default reads the CS table — a path's authors are the seats of the group CSs that
    // list it (csAttributionOf); Plan 5 may replace it.
    attribution: deps.regions.attribution ?? csAttributionOf(csPathsOf(core)),
    suspect: deps.regions.suspect ?? ({ isSuspect: () => false } as SuspectPort),
    breach: deps.regions.breach ?? ({ onBreach: () => undefined } as BreachPort),   // logBreach (Task 15) replaces it
    flags: {
      perPcForeignness: deps.testMutants.has('M21'),
      matchByLabel: deps.testMutants.has('M22'),
      skipChecks: skipChecksOf(deps.testMutants),
    },
    raise: <C extends RegionCode>(code: C, params: RegionCodeParams[C]): void => raiseRegionCode(core, code, params),
    trace: deps.trace,
    log: deps.log,
  };
}

/** A CS's paths from the CS table (null: the table does not list it), for csAttributionOf. The table is built once per
 *  synchronous run (gate SPEC M-1: one `core.cs.table()` per B1 / claimStillBlocks pass, not one per seatsOf call,
 *  which is per hunk per claim) and dropped at the next microtask, so a later pass always reads a fresh table. */
function csPathsOf(core: EngineCore): (csId: string) => readonly string[] | null {
  let map: Map<string, readonly string[]> | null = null;
  return (csId) => {
    if (map === null) {
      const m = new Map<string, readonly string[]>();
      for (const e of core.cs.table().cs) m.set(e.cs_id, e.paths);
      map = m;
      queueMicrotask(() => { map = null; });
    }
    return map.get(csId) ?? null;
  };
}

/** The live seats of this daemon (F4-71, R4-40): the fold keys seats `<peer>/<epoch>/<seat_id>`; only this peer's
 *  seats of its current epoch are its own, and the claim record's holder.seat is the bare `<seat_id>` segment. */
function localSeatsOf(core: EngineCore): ReadonlySet<string> {
  const epoch = core.revertEpoch();
  if (epoch === null) return new Set();
  const prefix = `${core.peerId}/${epoch}/`;
  const out = new Set<string>();
  for (const [k, s] of Object.entries(core.leasedFold?.state.seats ?? {})) {
    if (s.status === 'live' && k.startsWith(prefix)) out.add(k.slice(prefix.length));
  }
  return out;
}

function skipChecksOf(mutants: ReadonlySet<string>): ReadonlySet<1 | 2 | 3 | 4> {
  const out = new Set<1 | 2 | 3 | 4>();
  for (const n of [1, 2, 3, 4] as const) if (mutants.has(`M46_${n}`)) out.add(n);
  return out;
}

/** The newest prepared iteration's scope class of `p`; UNMANAGED when no iteration can class it. */
function scopeOf(core: EngineCore, p: string): ScopeClass {
  const s: Scope | null = flowScope(core)(p);
  return s === null ? 'UNMANAGED' : s.cls;
}

function epochBaseOf(core: EngineCore): Oid {
  const e = core.view?.meta.EPOCH_BASE;
  if (e === undefined) throw new Error('claimHostOf: epochBase before a state exists');
  return e;
}

function tipMapOf(core: EngineCore): TreeMap {
  const now = core.revertTreesNow();
  if (now === null) throw new Error('claimHostOf: tipMap before a fold');
  return now.TIP;
}
