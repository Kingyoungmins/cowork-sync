// Task 14 (Plan 4): releaseClaims (X-22) over claimHostOf(core) — plan doc 2739–2742. Real cores
// (makeCores {n: 1}); the claims land through the production helper claimBoard (its own EMIT stand-in), the
// fold at the leased tip is the real fold, and a release draft the test queues through Outbox.add lands and
// folds as the fold's release row (T-PRO-04, R2-L05). The verifier's hand-built STALE record rides the
// leasedFold seam (the R4-37 precedent). Claim ids are lowercase base32 ^[a-z2-7]{16}$ (R4-24).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClaimRec, FoldState } from '../../src/board/fold.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import { publishStep } from '../../src/engine/publish.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import { releaseClaims } from '../../src/claims/release.js';
import { landClaim, landRelease } from '../helpers/claimBoard.js';
import { prep, withCores } from '../helpers/publishHelpers.js';
import { assertNoWrites } from '../helpers/regionAsserts.js';
import { testSnapshot } from '../helpers/regionRuntime.js';

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };

const S0 = 'a'.repeat(32);   // peer 0's first seat (the release holder)
const T1 = 'b'.repeat(32);   // peer 0's second seat (a foreign holder)
const S2 = 'd'.repeat(32);   // a seat of this peer with no claim at all
const P = 'p.py';
const py = (): string => `${Array.from({ length: 60 }, (_, i) => `p_${i} = ${i}`).join('\n')}\n`;
const FILES: Record<string, Buffer> = { 'README.md': Buffer.from('# release fixture\n'), 'p.py': Buffer.from(py()) };
const LABEL: ClaimLabel = { kind: 'function', qualname: 'b', simple: 'b', type: '', disc: '' };

const idsOf = (d: unknown): string[] => (d as { claim_ids: string[] }).claim_ids;

test('releaseClaims releases the holder\'s HELD claims and refuses the rest', T10, async () => {
  await withCores('release-refusals', { n: 1, files: FILES }, async (fx) => {
    const p0 = fx.peers[0]!;
    const core = p0.core;
    const kA = await landClaim(fx, 0, { seat: S0, path: P, ranges: [[2, 3]], label: LABEL });
    const kB = await landClaim(fx, 0, { seat: S0, path: P, ranges: [[20, 21]], label: LABEL });
    const kT1 = await landClaim(fx, 0, { seat: T1, path: P, ranges: [[40, 41]], label: LABEL });
    await prep(p0);   // the fold at the leased tip now carries the three claims
    const host = claimHostOf(core);
    const holder = { peer: core.peerId, seat: S0 };

    // Both HELD own claims release as ONE draft whose claim_ids follow claim order whatever the target's.
    const both = releaseClaims(host, holder, 'explicit', [kB, kA]);
    assert.equal(both.drafts.length, 1);
    assert.deepEqual(both.drafts[0]!.type, 'release');
    assert.deepEqual(idsOf(both.drafts[0]), [kA, kB]);
    assert.deepEqual(both.refused, []);

    // A foreign seat's HELD claim is refused 'not_own'; the release names the own id only.
    const mixed = releaseClaims(host, holder, 'explicit', [kA, kT1]);
    assert.deepEqual(mixed.drafts.map(idsOf), [[kA]]);
    assert.deepEqual(mixed.refused, [{ claimId: kT1, why: 'not_own' }]);

    // An id that is only this seat's TENTATIVE draft → 'unlanded' (never draft-owner-resolved, REG-30), and no
    // draft when nothing else releases.
    const kd = 'kaaaaaaaaaaaaaaz';
    core.claims.putDraft({
      claimId: kd, seat: holder, agent: 'main', csId: `${S0}/9`, path: P,
      srcBlob: testSnapshot(core.claims.snapshots, P, Buffer.from('x = 1\n')), srcRanges: [[1, 1]],
      granularity: 'symbol', label: LABEL,
    });
    const d1 = releaseClaims(host, holder, 'explicit', [kd]);
    assert.deepEqual(d1.drafts, []);
    assert.deepEqual(d1.refused, [{ claimId: kd, why: 'unlanded' }]);

    // … or an allocated, unlanded claim slot (the outbox's memory-only slot, R4-31).
    const ks = 'kaaaaaaaaaaaaaay';
    core.outbox.addClaimSlot(ks);
    const d2 = releaseClaims(host, holder, 'explicit', [ks]);
    assert.deepEqual(d2.drafts, []);
    assert.deepEqual(d2.refused, [{ claimId: ks, why: 'unlanded' }]);

    // An unknown id is 'not_own'; a symbol name or a label is never resolved (REG-12, REG-30).
    const d3 = releaseClaims(host, holder, 'explicit', ['kaaaaaaaaaaaaaax', 'compute_total', LABEL.qualname]);
    assert.deepEqual(d3.refused, [
      { claimId: 'kaaaaaaaaaaaaaax', why: 'not_own' },
      { claimId: 'compute_total', why: 'not_own' },
      { claimId: LABEL.qualname, why: 'not_own' },
    ]);
    assert.deepEqual(d3.drafts, []);
  });
});

test("'all' releases every HELD claim of the holder seat in claim order, and nothing is written", T10, async () => {
  await withCores('release-all', { n: 1, files: FILES }, async (fx) => {
    const p0 = fx.peers[0]!;
    const core = p0.core;
    const kA = await landClaim(fx, 0, { seat: S0, path: P, ranges: [[2, 3]], label: LABEL });
    const kB = await landClaim(fx, 0, { seat: S0, path: P, ranges: [[20, 21]], label: LABEL });
    const kT1 = await landClaim(fx, 0, { seat: T1, path: P, ranges: [[40, 41]], label: LABEL });
    await prep(p0);
    // The verifier's STALE record of the holder seat (the fold makes none here): spliced into the leased fold.
    const leased = core.leasedFold;
    assert.ok(leased !== null);
    const st: FoldState = structuredClone(leased.state);
    const stale: ClaimRec = {
      path: P, anchor: leased.tip, base_blob: leased.tip, ranges: [[30, 31]], tombstones: [], granularity: 'symbol',
      label: LABEL, regionSpec: core.deps.regionSpec, cs_id: `${S0}/8`,
      holder: { peer: core.peerId, epoch: 'f'.repeat(32), seat: S0, agent: 'main' }, op_id: `${core.peerId}/stale`, state: 'STALE',
    };
    st.claims.kaaaaaaaaaaaaaas = stale;
    core.leasedFold = { tip: leased.tip, state: st };
    const host = claimHostOf(core);
    const s1 = { peer: core.peerId, seat: S0 };

    const r = releaseClaims(host, s1, 'seat_end', 'all');
    assert.equal(r.drafts.length, 1);
    assert.deepEqual(idsOf(r.drafts[0]), [kA, kB], 'claim order; the STALE record and T1\'s claim excluded');
    assert.deepEqual(r.refused, []);

    // The calls write nothing (X-22, PRO-30): the outbox, the store, the registry head, the state ref, the objects.
    await assertNoWrites(core, () => releaseClaims(host, s1, 'seat_end', 'all'));

    // A seat with no HELD claim releases nothing and refuses nothing.
    assert.deepEqual(releaseClaims(host, { peer: core.peerId, seat: S2 }, 'stop', 'all'), { drafts: [], refused: [] });
    void kT1;
  });
});

test('a released draft folds as the release row of Task 8', T10, async () => {
  await withCores('release-fold', { n: 1, files: FILES }, async (fx) => {
    const p0 = fx.peers[0]!;
    const core = p0.core;
    const k1 = await landClaim(fx, 0, { seat: S0, path: P, ranges: [[2, 3]], label: LABEL });
    await prep(p0);
    const { drafts, refused } = releaseClaims(claimHostOf(core), { peer: core.peerId, seat: S0 }, 'explicit', [k1]);
    assert.deepEqual(refused, []);
    assert.equal(drafts.length, 1);
    core.outbox.add(drafts[0]!);   // the callers' step (PRO-30)
    for (let i = 0; i < 40 && core.outbox.size > 0; i++) {
      fx.advance(6_000);
      await publishStep(core, await prep(p0));
    }
    assert.equal(core.outbox.size, 0, 'the release landed');
    await prep(p0);
    const rec = core.leasedFold!.state.claims[k1]!;
    assert.equal(rec.state, 'RELEASED');
    assert.equal(rec.release_reason, 'explicit');
    assert.equal(rec.terminal_height, core.leasedFold!.state.height, 'the landing height');
    void landRelease;   // the same row the helper's typed draft lands
  });
});
