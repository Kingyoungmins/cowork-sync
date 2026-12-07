// The F04 claim rows (Plan 4 Task 13; 10-product §3.9a item 2 (b), F04 §6 T-F04-golden/T-F04-incremental; R4-66, X-76):
// the team areas' verified labels, the my-paths extension with claims, and the records' STALE/RELEASED rows, over the
// SB-F04 twin. The twin folds without claim inputs (R4-27), so this file injects claim records into the folded states
// — what a board with a claim-input resolver folds to — and exercises the label slot with hand-rolled verifiers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import type { ClaimRec } from '../../src/board/fold.js';
import { sinceFinish, sinceInit, sincePush, type SinceLabel, type SinceStep } from '../../src/since/report.js';
import { batchReport, sbPeerIds, sbRandom, SB_SEED, sbF04, sbF04Golden, sbF04Peers, sbSteps, type SbSim } from '../helpers/sbF04.js';

const canon = (r: unknown): string => canonicalJson(r as Json);

const ANCHOR = 'c'.repeat(40);
const ANCHOR2 = 'f'.repeat(40);
const LABEL = { kind: 'method', qualname: 'Engine.iterate', simple: 'iterate', type: 'Engine', disc: '' } as const;

/** A claim record as a board with a claim-input resolver folds it (the fields the claim rows and the label slot read). */
function claimRec(kid: string, o: { peer: string; path: string; csId: string; label?: typeof LABEL }): ClaimRec {
  return {
    path: o.path, anchor: ANCHOR, base_blob: '1'.repeat(40), ranges: [[10, 20]], tombstones: [], granularity: 'symbol',
    label: o.label ?? LABEL, regionSpec: 'rs-1', cs_id: o.csId, op_id: `op-${kid}`,
    holder: { peer: o.peer, epoch: 'ep', seat: 'w1', agent: 'main' }, state: 'HELD',
  };
}

/**
 * Injects claim records into the twin's folded states: HELD from `from` through `release` − 1 (or through the tip when
 * release is null), RELEASED with `reason` at `release` and gone above it; `reAnchor` changes the record's anchor and
 * op id at that height (a re-anchor op the fold would land). Every step gets its own copy.
 */
function inject(sim: SbSim, kid: string, rec: ClaimRec, o: { from: number; release: number | null; reason?: ClaimRec['release_reason']; reAnchor?: number; anchor2?: string }): void {
  for (const s of sim.steps) {
    const h = s.data.height;
    if (h < o.from) continue;
    if (o.release !== null && h > o.release) continue;
    const r = { ...rec, anchor: o.reAnchor !== undefined && h >= o.reAnchor ? (o.anchor2 ?? ANCHOR2) : rec.anchor, op_id: o.reAnchor !== undefined && h >= o.reAnchor ? `op-${kid}-2` : rec.op_id };
    if (o.release !== null && h === o.release) s.after.claims[kid] = { ...r, state: 'RELEASED', release_reason: o.reason ?? 'explicit', terminal_height: h };
    else s.after.claims[kid] = r;
  }
}

/** batchReport with a verifiedLabel slot recording its (claim_id, anchor) calls. */
function claimReport(sim: SbSim, o: { from: number; you: string; label?: (claimId: string, anchor: string) => SinceLabel | null }): { report: ReturnType<typeof batchReport>; calls: Array<[string, string]> } {
  const calls: Array<[string, string]> = [];
  const label = o.label === undefined ? undefined : (claimId: string, anchor: string): SinceLabel | null => {
    calls.push([claimId, anchor]);
    return o.label!(claimId, anchor);
  };
  return { report: batchReport(sim.start, sim.steps, { from: o.from, you: o.you as never, label }), calls };
}

test('[F04-a] T-F04-golden label variant: an unverified claim label is omitted', () => {
  const { a, b } = sbF04Peers();
  const sim = sbSteps(SB_SEED, sbF04({}));
  const kB = claimRec('kB', { peer: b.peer, path: 'src/engine/loop.ts', csId: `${b.peer}/human/1` });
  inject(sim, 'kB', kB, { from: 11, release: null });          // folded at 11, before B's checkpoint at 12
  const gold = sbF04Golden({});
  const withLabel = {
    ...gold,
    team: gold.team.map((t, i) => i === 0
      ? { ...t, areas: [{ code: 'UI_SINCE_TEAM_AREA', params: { area: 'src/engine', n: 1, labels: 'iterate' }, csIds: t.areas[0]!.csIds }] }
      : t),
  };
  // Verified: B's one area entry carries the label.
  const { report: r1, calls } = claimReport(sim, { from: 10, you: a.peer, label: (kid, anchor) => (kid === 'kB' && anchor === ANCHOR ? LABEL : null) });
  assert.deepEqual(calls, [['kB', ANCHOR]]);
  assert.deepEqual(r1, withLabel);
  assert.deepEqual(r1.team[0]!.areas[0]!.params, { area: 'src/engine', n: 1, labels: 'iterate' });
  // Not verified (null): the entry carries no label and every other field equals the golden.
  const { report: r2, calls: calls2 } = claimReport(sim, { from: 10, you: a.peer, label: () => null });
  assert.deepEqual(calls2, [['kB', ANCHOR]]);
  assert.deepEqual(r2, gold);
  // No slot at all (Plan 2's other callers): the golden, and no scheduling happened.
  assert.deepEqual(batchReport(sim.start, sim.steps, { from: 10, you: a.peer }), gold);
});

test('[F04-a] claim rows: new claim, re-anchor, each release reason and this peer\'s claims at from and to', () => {
  const { a, b } = sbF04Peers();
  const kA = claimRec('kA', { peer: a.peer, path: 'src/a.py', csId: `${a.peer}/human/9` });
  for (const reason of ['explicit', 'answer', 'save', 'seat_end', 'stop', 'reservation_transfer', 'superseded'] as const) {
    const actions = sbF04({});
    actions[23] = { kind: 'commit', c: { writer: 'b', cs: [{ csId: `${b.peer}/human/4`, paths: ['src/a.py'] }] } };   // B's group on A's claim path
    const sim = sbSteps(SB_SEED, actions);
    inject(sim, 'kA', kA, { from: 10, release: 26, reason });    // HELD at from (10), released at 26
    const { report: r } = claimReport(sim, { from: 10, you: a.peer });
    // A's claim at from puts src/a.py in my paths: B's group at 23 is a touch.
    assert.deepEqual(r.you.touches, [{ code: 'UI_SINCE_TOUCH', params: { peer: b.peer, name: 'B', path: 'src/a.py', k: 1 }, csIds: [`${b.peer}/human/4`] }]);
    // The release ends the claim with the record's release_reason in the row's label.
    assert.deepEqual(r.you.records, [{ code: 'UI_SINCE_RELEASED', params: { h: 26, claim_id: 'kA', path: 'src/a.py', label: reason } }]);
    // A claim of another holder gives nothing.
    const sim2 = sbSteps(SB_SEED, sbF04({}));
    inject(sim2, 'kB', claimRec('kB', { peer: b.peer, path: 'src/b.py', csId: `${b.peer}/human/5` }), { from: 12, release: 26 });
    assert.deepEqual(batchReport(sim2.start, sim2.steps, { from: 10, you: a.peer }).you.records, []);
  }
});

test('[F04-a] STALE rows and the re-anchor leaving one label entry', () => {
  const { a } = sbF04Peers();
  const sim = sbSteps(SB_SEED, sbF04({}));
  // A's own claim goes STALE at 24 (the fold's derived transition) — a row without a label param.
  const kS = claimRec('kS', { peer: a.peer, path: 'src/s.py', csId: `${a.peer}/human/8` });
  inject(sim, 'kS', kS, { from: 11, release: null });
  for (const s of sim.steps) if (s.data.height === 24) s.after.claims['kS'] = { ...kS, state: 'STALE' };
  // B's claim on B's own group is re-anchored at 14: still one HELD record → one label entry, one anchor queried.
  const kB = claimRec('kB', { peer: sbF04Peers().b.peer, path: 'src/engine/loop.ts', csId: `${sbF04Peers().b.peer}/human/1` });
  inject(sim, 'kB', kB, { from: 11, release: null, reAnchor: 14 });
  const gold = sbF04Golden({});
  const { report: r, calls } = claimReport(sim, { from: 10, you: a.peer, label: (kid) => (kid === 'kB' ? LABEL : null) });
  assert.deepEqual(r.you.records, [{ code: 'UI_SINCE_STALE', params: { h: 24, claim_id: 'kS', path: 'src/s.py' } }]);
  assert.deepEqual(r.team[0]!.areas[0]!.params, { area: 'src/engine', n: 1, labels: 'iterate' });
  assert.ok(calls.length > 0 && calls.every(([kid]) => kid === 'kB'), JSON.stringify(calls));
  assert.equal(new Set(calls.map(([, anchor]) => anchor)).size, 1, 'one anchor per label call set');
  // The other sections are the golden's.
  assert.deepEqual(r.saves, gold.saves);
  assert.deepEqual(r.events, gold.events);
});

test('[F04-a] T-F04-incremental with claim rows', () => {
  const SEED = 'f04-claims-incremental';
  const HEIGHT = 3_000;
  const ids = sbPeerIds(SEED, ['b', 'c', 'a', 'd']);
  const a = ids.get('a')!.peer;
  const b = ids.get('b')!.peer;
  const sim = sbSteps(SEED, sbRandom(SEED, HEIGHT));
  inject(sim, 'kA', claimRec('kA', { peer: a, path: 'src/a.py', csId: `${a}/human/9` }), { from: 5, release: 1_700, reason: 'explicit' });
  inject(sim, 'kB', claimRec('kB', { peer: b, path: 'src/engine/loop.ts', csId: `${b}/human/1` }), { from: 50, release: null });
  inject(sim, 'kT', claimRec('kT', { peer: a, path: 'src/t.py', csId: `${a}/human/10` }), { from: 1_500, release: null, reAnchor: 1_600 });
  for (const s of sim.steps) if (s.data.height === 2_500) s.after.claims['kT'] = { ...sim.steps[2_499]!.after.claims['kT']!, state: 'STALE' };
  const steps: readonly SinceStep[] = sim.steps;
  const you = a;
  const from = 1_200;
  const batch = canon(batchReport(sim.start, steps, { from, you: you as never }));
  const one = JSON.parse(batch) as { you: { records: Array<{ code: string }>; touches: unknown[] } };
  assert.ok(one.you.records.some((x) => x.code === 'UI_SINCE_RELEASED'), 'the release row is on the board');
  assert.ok(one.you.records.some((x) => x.code === 'UI_SINCE_STALE'), 'the STALE row is on the board');
  const split = fc.integer({ min: 1, max: steps.length - 1 });
  fc.assert(fc.property(split, (k) => {
    let acc = sinceInit(sim.start, from, you as never, []);
    for (let i = 0; i < k; i++) acc = sincePush(acc, steps[i]!);
    const mid = canon(sinceFinish(acc, null));
    assert.equal(mid, canon(batchReport(sim.start, steps.slice(0, k), { from, you: you as never })));
    for (let i = k; i < steps.length; i++) acc = sincePush(acc, steps[i]!);
    assert.equal(canon(sinceFinish(acc, null)), batch);
  }), { numRuns: 2_000, seed: 0x5f13 });
});
