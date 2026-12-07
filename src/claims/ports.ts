// src/claims/ports.ts (R4-57; PRO-37) — Task 5 declared SuspectPort and noSuspect; Task 16 adds plan4Ports, the one
// binding of the four region ports (X-33) that every EngineDeps construction site spreads after plan3Ports() (X-111).
import type { EditCheckPort, PublishGatePort, SymbolPort, T0RegionsPort } from '../holds/ports.js';
import type { ClaimHostView, RegionHost } from './host.js';
import { regionEditCheck } from './editCheckPort.js';
import { claimGateHost, regionGate, type GateHost } from './gate.js';
import { regionSymbols } from './symbols.js';
import { regionT0 } from './t0.js';

/** Whether a claim id is suspect (REG's SHADOW rule set; PRO-37). Plan 6 binds the real one. */
export interface SuspectPort { isSuspect(claimId: string): boolean; }

/** No claim is ever suspect: the default before Plan 6 (fail-open to the K2/K3 path, PRO-37's stub). */
export const noSuspect: SuspectPort = Object.freeze({
  isSuspect: (_claimId: string): boolean => false,
});

/**
 * The one Plan 4 binding of the four region ports (X-33). A site cannot pass the ClaimHostView — the host attaches
 * inside createEngineCore, after the deps literal is built (R4-36) — so the edit-check, gate and symbol bindings
 * read the host's newest attached view at every call: the deferring view below forwards each member to
 * `host.get()` (a later core over the same deps re-attaches and every call follows, host.ts), and the gate host is
 * rebuilt from it at every member access for the same reason (claimGateHost captures `regions` at construction).
 * `regionT0` already takes the RegionHost itself (t0.ts).
 */
export function plan4Ports(host: RegionHost): { editCheck: EditCheckPort; t0Regions: T0RegionsPort; gate: PublishGatePort; symbols: SymbolPort } {
  const view = deferredView(host);
  return { editCheck: regionEditCheck(view), gate: regionGate(deferredGateHost(host)), symbols: regionSymbols(view), t0Regions: regionT0(host) };
}

/** A ClaimHostView over `host` that reads the newest attached view at every member access (never at bind time). */
function deferredView(host: RegionHost): ClaimHostView {
  const inner = (): ClaimHostView => host.get();
  return {
    get repo() { return inner().repo; },
    get regions() { return inner().regions; },
    get store() { return inner().store; },
    get self() { return inner().self; },
    get epoch() { return inner().epoch; },
    get regionSpec() { return inner().regionSpec; },
    get hasClaimSlot() { return inner().hasClaimSlot; },
    fold: () => inner().fold(),
    view: () => inner().view(),
    scope: (path) => inner().scope(path),
    epochBase: () => inner().epochBase(),
    tipMap: () => inner().tipMap(),
    localSeats: () => inner().localSeats(),
    peerDisplay: (peer) => inner().peerDisplay(peer),
    get attribution() { return inner().attribution; },
    get suspect() { return inner().suspect; },
    get breach() { return inner().breach; },
    get flags() { return inner().flags; },
    raise: (code, params) => inner().raise(code, params),
    get trace() { return inner().trace; },
    get log() { return inner().log; },
  };
}

/** A GateHost over `host` that builds claimGateHost on EVERY member access — always after the attach and always
 *  from the newest attached view: a cached host would stay bound to the first core's view (its fold, regions and
 *  snapshot store), which a restart's new core over the same deps replaces (host.ts, R4-36). */
function deferredGateHost(host: RegionHost): GateHost {
  const g = (): GateHost => claimGateHost(host.get());
  return {
    get store() { return g().store; },
    get self() { return g().self; },
    get regionSpec() { return g().regionSpec; },
    get flags() { return g().flags; },
    get attribution() { return g().attribution; },
    get trace() { return g().trace; },
    fold: () => g().fold(),
    lines: (ref) => g().lines(ref),
    load: async (ref, path) => { await g().load(ref, path); },
    table: async (ref, path) => await g().table(ref, path),
    bytes: async (ref, path) => await g().bytes(ref, path),
    partialGrep: async (name) => await g().partialGrep(name),
  };
}
