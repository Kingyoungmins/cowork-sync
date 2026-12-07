// Plan 4 Task 17: the test-only wrappers RealEngineOptions.claims binds (TST-03's forms).
// - `labelNoise`: every claim op's five label fields are replaced by random validLabel strings at
//   Outbox.fillClaim (TC-REG-05, T-REG-24 SIM shape); reanchorFills' re-fills go through the same proxy,
//   seeded from `${seed}/${peer}/label-noise`.
// - `boardLag`: dropClaim at every intent build while `decide(claimId)` answers true — Task 14's
//   T-REG-04 (ii) wrapper (the re-anchor withheld, the board keeps the claim's old label at the old anchor).
// - `forceEditCheckFail`: the edit-check port whose checkpoint-mode checks fail (T-REG-29's rev 2.3 timing:
//   a mid-turn checkpoint's passing edit check returns a failing verdict; the turn-end and predict checks
//   are untouched, so run A's turn-end publication stays the rev 2.3 one).
// The outbox wrappers keep the Outbox itself: a Proxy around it, so a restart's Outbox.fromJson replacement
// is untouched (the adapter re-wraps at every boot).
import type { EditCheckPort, EditCheckVerdict } from '../../src/holds/ports.js';
import type { GitRepo, RepoContext } from '../../src/git/repo.js';
import type { Oid } from '../../src/git/oid.js';
import type { ClaimLabel, ClaimOp } from '../../src/board/ops.js';
import { Outbox } from '../../src/board/outbox.js';
import { randomInt, seededRandom, type Random } from '../../src/ports/random.js';
import { validLabel } from '../../src/sec/validators.js';

/** The current claim fills of an outbox (claim id → its fill, from the entries), for reanchorFills' proxy. */
function claimFillsOf(outbox: Outbox): Map<string, Omit<ClaimOp, 'id'>> {
  const fills = new Map<string, Omit<ClaimOp, 'id'>>();
  for (const e of outbox.snapshotForRebuild().entries) {
    if (e.draft.type !== 'claim') continue;
    const d = e.draft as unknown as { claim_id?: unknown };
    if (typeof d.claim_id === 'string') fills.set(d.claim_id, e.draft as unknown as Omit<ClaimOp, 'id'>);
  }
  return fills;
}

/** The outbox of a realEngine peer whose claim ops carry noisy labels (TST-03): fillClaim replaces each label field with a random validLabel string. */
export function labelNoiseOutbox(outbox: Outbox, seed: string): Outbox {
  const r: Random = seededRandom(`${seed}/label-noise`);
  const one = (): string => {
    const n = 1 + randomInt(r, 20);
    let s = '';
    for (let x = 0; x < n; x++) s += String.fromCharCode(97 + randomInt(r, 26));
    return s;
  };
  const noise = (): ClaimLabel => ({ kind: one(), qualname: one(), simple: one(), type: one(), disc: one() });
  void validLabel;   // the generated strings are validLabel's by construction; kept for the test's own assertions
  return new Proxy(outbox, {
    get(target, prop, receiver) {
      if (prop === 'fillClaim') {
        return (claimId: string, content: Omit<ClaimOp, 'id'>): void =>
          (target as Outbox).fillClaim(claimId, { ...content, label: noise() } as Omit<ClaimOp, 'id'>);
      }
      if (prop === 'reanchorFills') {
        return (from: string, to: string): void => {
          for (const [id, fill] of claimFillsOf(target)) {
            if (fill.anchor !== from) continue;
            (target as Outbox).fillClaim(id, { ...fill, anchor: to, label: noise() } as Omit<ClaimOp, 'id'>);
          }
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

/** The outbox of a realEngine peer with board lag (T-REG-04 (ii), Task 14): dropClaim at every intent build while `decide(claimId)` answers true. */
export function boardLagOutbox(outbox: Outbox, decide: (claimId: string) => boolean): Outbox {
  return new Proxy(outbox, {
    get(target, prop, receiver) {
      if (prop === 'dropClaim') {
        return (claimId: string): void => {
          if (decide(claimId)) (target as Outbox).dropClaim(claimId);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

/** T-REG-29's forced-fail edit checks: every otherwise-passing CHECKPOINT-mode check fails with check 2; turn-end and predict checks pass through. */
export function forceEditCheckFailPort(inner: EditCheckPort): EditCheckPort {
  return {
    async check(repo: GitRepo, a: Oid, r: Oid, tip: Oid, csPaths: readonly string[], opts?: { csId?: string; mode?: 'checkpoint' | 'predict' }): Promise<EditCheckVerdict> {
      const v = await inner.check(repo, a, r, tip, csPaths, opts);
      return v.verdict === 'pass' && opts?.mode === 'checkpoint' ? { verdict: 'fail', failed: [2] } : v;
    },
  };
}

/** RealEngineOptions.claims (Plan 4 Task 17): the test-only wrappers (readGuard itself is not an option — every claims peer's repo is wrapped). */
export interface EngineClaimsOptions {
  /** TC-REG-05's labelNoise form: every claim op's five label fields are random validLabel strings at fillClaim. */
  labelNoise?: boolean;
  /** T-REG-04 (ii)'s board lag: the claim id whose re-anchor is withheld at every intent build while this answers true. */
  boardLag?: (claimId: string) => boolean;
  /** T-REG-29's forced-fail edit checks (the rev 2.3 timing): every checkpoint-mode edit check returns a failing verdict. */
  forceEditCheckFail?: boolean;
  /** 05 P5 (HLD-06): B1 bound to openGate — the one sanctioned claim input replaced by the claim-free gate, in every world of holds.p5. */
  claimGateOpen?: boolean;
}

/** The RepoContext type re-exported for the wrapper's own typing needs (unused here; keeps the import list honest). */
export type { RepoContext };
