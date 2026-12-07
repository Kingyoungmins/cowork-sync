// The `claims` profile's RealEngineOptions.claims bindings (R4-59): the empty object — no labelNoise, no
// boardLag, no forceEditCheckFail. The SIM run must be an honest one: the profile exercises the real claim
// checks with the real edit-check port, and its exit oracles (INV-FENCE and the O-REG rows) judge the real
// behavior. The test-only wrappers exist for test/sim/claims.*.test.ts to switch on per case (TC-REG-05's
// label noise, T-REG-04 (ii)'s board lag, T-REG-29's forced failures), never for a runner seed.
import type { EngineClaimsOptions } from '../../test/sim/claimsWrappers.js';

export const CLAIMS_BINDINGS: EngineClaimsOptions = Object.freeze({});
