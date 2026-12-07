// seatEffectStep's CONFIRM context (C4-20 item 2, gate F4-33; 04 §3.11 CONFIRM steps 3–4, REG-07 local mode, 04:499):
// every source the view's claims on the path map from is read before confirm (a cache miss would map a far foreign
// claim WHOLE_FILE and hold the edit), and each mapping runs under the region budgets' 'map' deadline — an expired map
// deadline makes the far foreign claim a degraded-whole-file touch, an expired gate deadline does not. Real clones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEngines } from '../helpers/engineFixture.js';
import { landClaim } from '../helpers/claimBoard.js';
import { buf, editAndCapture, prep, remoteLiveCode, treeOf } from '../helpers/publishHelpers.js';
import { blobIdOf, testSnapshot } from '../helpers/regionRuntime.js';
import { publishStep } from '../../src/engine/publish.js';
import { clockBudgets, testBudgetInjector, type RegionBudgets } from '../../src/regions/budgets.js';

/** Engine cells under the PC-wide test load: a timeout is never evidence (R-F4-14). */
const T = { timeout: 120 * 60_000 };
const MP = 'src/m.py';
/** M15: unit a rows 1–2, b rows 5–7, c rows 10–15. */
const ROWS = ['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'];
const M15 = (): Buffer => buf(ROWS.join('\n') + '\n');
const withRow = (b: Buffer, row: number, text: string): Buffer => {
  const ls = b.toString('utf8').split('\n');
  ls[row - 1] = text;
  return Buffer.from(ls.join('\n'), 'utf8');
};

/** A seat's confirmed effect on src/m.py with the claim view at the open (Plan 5's PreToolUse records it; the scripted
 *  seat records none): pre = TIP's blob, post = a working snapshot of `bytes`. */
async function editWithView(p: Awaited<ReturnType<typeof rig>>['p0'], bytes: Buffer) {
  const pre = p.core.revertTreesNow()!.TIP.get(MP)!.oid;
  const post = testSnapshot(p.core.regions.deps.snapshots, MP, bytes, 'f4-confirm');
  const viewAtOpen = p.engine.claimView();
  assert.ok(viewAtOpen !== null && viewAtOpen.claims.length > 0, 'the view at the open holds p1’s claim');
  return p.engine.seatEffect({
    seat: SEAT, agent: 'main', csId: `${SEAT}/1`, path: MP, pre, post, viewAtOpen,
    turn: { origin: 'prompt', firstConfirmedInTurn: new Set<string>() },
  });
}
const SEAT = 'c0ffee00c0ffee00c0ffee00c0ffee00';

/** p1 holds c anchored on M15's blob X; p0's code push changes a's row 2, so TIP[m.py] = Y ≠ X (p1 never re-anchors). */
async function rig(name: string) {
  const fx = await makeEngines(name, { n: 2, files: { [MP]: M15() } });
  await fx.startAll();
  const p0 = fx.peers[0]!;
  const held = await landClaim(fx, 1, { seat: 'w1', path: MP, ranges: [[10, 15]] });
  const Y = withRow(M15(), 2, '    return 2');
  const { it } = await editAndCapture(fx, p0, { [MP]: Y });
  await publishStep(p0.core, it);
  for (let i = 0; i < 10 && (await treeOf(p0, await remoteLiveCode(fx, p0))).get(MP)?.oid !== blobIdOf(Y); i++) {
    fx.advance(120_000);
    await publishStep(p0.core, await prep(p0));
  }
  assert.equal((await treeOf(p0, await remoteLiveCode(fx, p0))).get(MP)?.oid, blobIdOf(Y), 'TIP carries Y');
  await prep(p0);
  return { fx, p0, held, X: blobIdOf(M15()), Y };
}

test('C4-20 item 2: seatEffectStep reads every claim source before CONFIRM — an uncached foreign anchor maps, it is not a WHOLE_FILE touch (F4-33)', T, async () => {
  const { fx, p0, X, Y } = await rig('claims-step-confirm-lines');
  try {
    // X's line array leaves p0's cache (an eviction, or a restart that never parsed it).
    const cache = p0.core.regions.deps.cache;
    const lines = cache.lines.bind(cache);
    cache.lines = (ref) => (ref === X ? undefined : lines(ref));
    const r = await editWithView(p0, withRow(Y, 2, '    return 3'));
    assert.equal(r.status, 'confirmed');
    assert.deepEqual(r.touches, [], 'p1’s claim on c lies far from the edit of a: no degraded-whole-file touch');
  } finally { await fx.cleanup(); }
});

test('C4-20 item 2: seatEffectStep maps under the map deadline — an expired map deadline is a degraded-whole-file touch, an expired gate deadline is not (REG-07, 04:499)', T, async () => {
  const { fx, p0, Y } = await rig('claims-step-confirm-deadline');
  try {
    const inject = testBudgetInjector();
    (p0.core.regions.deps as { budgets: RegionBudgets }).budgets = clockBudgets(p0.core.deps.ports.clock, inject);
    inject.expire('gate', 10);
    const calm = await editWithView(p0, withRow(Y, 2, '    return 3'));
    assert.deepEqual(calm.touches, [], 'an expired gate deadline does not bound CONFIRM’s mapping');
    inject.expire('map', 10);
    const late = await editWithView(p0, withRow(Y, 2, '    return 4'));
    assert.deepEqual(late.touches.map((t) => t.reason), ['degraded-whole-file'], 'an expired map deadline maps the far claim WHOLE_FILE');
  } finally { await fx.cleanup(); }
});
