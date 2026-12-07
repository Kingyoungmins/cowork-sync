// Engine.predict against the claim view (F4-75; 04 §3.11 PREDICT, R4-36): predictStep reads the claim view through the
// attached claim host (claimHostOf(core).view()), which is the fold at the leased tip plus the store's drafts
// (claimViewStep). A landed foreign claim on the unit an Edit's old_string locates is a touch of that claim; an
// Edit elsewhere is none. Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PredictQuery } from '../../src/claims/types.js';
import { makeEngines } from '../helpers/engineFixture.js';
import { landClaim } from '../helpers/claimBoard.js';
import { buf, editAndCapture, prep, remoteLiveCode, treeOf } from '../helpers/publishHelpers.js';
import { publishStep } from '../../src/engine/publish.js';
import { blobIdOf, testSnapshot } from '../helpers/regionRuntime.js';

/** Engine cells under the PC-wide test load: a timeout is never evidence (R-F4-14). */
const T10 = { timeout: 120 * 60_000 };
const MP = 'src/m.py';
/** M15 (Task 13's notation): unit a rows 1–2, b rows 5–7, c rows 10–15. */
const M15 = (): Buffer => buf(['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'].join('\n') + '\n');

test('F4-75: Engine.predict with a landed foreign claim names it in touches; an edit of another unit touches nothing', T10, async () => {
  const fx = await makeEngines('engine-predict-view', { n: 2, files: { [MP]: M15() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const held = await landClaim(fx, 1, { seat: 'w1', path: MP, ranges: [[5, 7]] });   // p1 holds b
    await prep(p0);   // p0 folds p1's claim at its leased tip
    await p0.engine.iterate();
    assert.equal(p0.core.leasedFold?.state.claims[held]?.state, 'HELD', 'p0 folded the foreign claim');
    const disk = testSnapshot(p0.core.regions.deps.snapshots, MP, M15(), 'predict-test');
    const q = (old: string, next: string): PredictQuery => ({
      seat: 'a'.repeat(32), agent: 'main', tool: 'Edit', input: { file_path: MP, old_string: old, new_string: next }, path: MP,
      disk, viewBlob: blobIdOf(M15()), turn: { origin: 'prompt', firstConfirmedInTurn: new Set<string>() },
    });
    const inB = await p0.engine.predict(q('    y = x + 1', '    y = x + 2'));
    assert.equal(inB.status, 'located', JSON.stringify(inB));
    assert.deepEqual(inB.touches.map((t) => t.claimId), [held], 'the Edit inside b touches p1’s claim');
    const inC = await p0.engine.predict(q('    v = v * 2', '    v = v * 3'));
    assert.equal(inC.status, 'located', JSON.stringify(inC));
    assert.deepEqual(inC.touches, [], 'an Edit inside c touches nothing');
  } finally { await fx.cleanup(); }
});

/** p1 holds b anchored on M15's blob X; p0's code push changes a's row 2, so the view blob Y ≠ X. */
async function movedRig(name: string) {
  const fx = await makeEngines(name, { n: 2, files: { [MP]: M15() } });
  await fx.startAll();
  const p0 = fx.peers[0]!;
  const held = await landClaim(fx, 1, { seat: 'w1', path: MP, ranges: [[5, 7]] });
  const ls = M15().toString('utf8').split('\n');
  ls[1] = '    return 2';
  const Y = Buffer.from(ls.join('\n'), 'utf8');
  const { it } = await editAndCapture(fx, p0, { [MP]: Y });
  await publishStep(p0.core, it);
  for (let i = 0; i < 10 && (await treeOf(p0, await remoteLiveCode(fx, p0))).get(MP)?.oid !== blobIdOf(Y); i++) {
    fx.advance(120_000);
    await publishStep(p0.core, await prep(p0));
  }
  await prep(p0);
  await p0.engine.iterate();
  const disk = testSnapshot(p0.core.regions.deps.snapshots, MP, Y, 'predict-test');
  const q = (old: string, next: string): PredictQuery => ({
    seat: 'a'.repeat(32), agent: 'main', tool: 'Edit', input: { file_path: MP, old_string: old, new_string: next }, path: MP,
    disk, viewBlob: blobIdOf(Y), turn: { origin: 'prompt', firstConfirmedInTurn: new Set<string>() },
  });
  return { fx, p0, held, X: blobIdOf(M15()), q };
}

test('C4-20 item 4: predictStep reads every claim source first — an uncached foreign anchor maps, it is no false WHOLE_FILE touch (gate SPEC I-6)', T10, async () => {
  const { fx, p0, X, q } = await movedRig('engine-predict-preload');
  try {
    const cache = p0.core.regions.deps.cache;
    const lines = cache.lines.bind(cache);
    cache.lines = (ref) => (ref === X ? undefined : lines(ref));   // X leaves the cache (an eviction or a restart)
    const inC = await p0.engine.predict(q('    v = v * 2', '    v = v * 3'));
    assert.equal(inC.status, 'located', JSON.stringify(inC));
    assert.deepEqual(inC.touches, [], 'an Edit inside c is not a touch of p1’s claim on b');
  } finally { await fx.cleanup(); }
});

test('C4-20 item 3: a pure insertion at the end of a foreign claim is decided by V1’s re-parse (04 §3.11 step 7, F4-34)', T10, async () => {
  const { fx, p0, held, q } = await movedRig('engine-predict-reparse');
  try {
    // A row appended after b's last row: a pure insertion at b's boundary — only V1's table can tell it extends b.
    const r = await p0.engine.predict(q('    return y\n', '    return y\n    w = y\n'));
    assert.equal(r.status, 'located', `decided, not undecided: ${JSON.stringify(r)}`);
    assert.deepEqual(r.touches.map((t) => t.claimId), [held], 'the insertion extends b: a touch of p1’s claim');
  } finally { await fx.cleanup(); }
});
