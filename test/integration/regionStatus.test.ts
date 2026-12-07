// The show-only region codes integration test (Plan 4 Task 13; plan 2631–2660; T-REG-16's show half,
// 04 §3.19, R4-54, R2-D02): claims landed the production way (test/helpers/claimBoard.ts, Task 14's EMIT
// stand-in) on a real engine; Engine.claimNotes answers each show-only code as RegionNote[] in the fixed
// order — REGION_SPEC_MISMATCH (the record's regionSpec vs the host's), REGION_WHOLE_FILE (the fold-mode
// mapping into `against` with D > 5,000), REGION_BLOCK_ONLY (against's path class 5/6, with its reason),
// REGION_CONFLICT_MARKERS (class 1) — and none of them reaches the status degraded rung (show-only, never
// raised). The mapping and class reads go through this daemon's lines cache (warm every blob first). Git is
// never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEngines } from '../helpers/engineFixture.js';
import { buf } from '../helpers/publishHelpers.js';
import { landClaim } from '../helpers/claimBoard.js';
import { testSnapshot } from '../helpers/regionRuntime.js';
import { logOf } from '../helpers/engineFixture.js';
import { raiseRegionCode } from '../../src/engine/regionCodes.js';
import { clockBudgets, testBudgetInjector, type RegionBudgets } from '../../src/regions/budgets.js';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ClaimLabel } from '../../src/board/ops.js';
import type { Oid } from '../../src/git/oid.js';

const T = { timeout: 10 * 60_000 };
const P = 'src/mod.py';
const X = 'src/x.py';
const MD = 'docs/long.md';
/** rows: alpha 1–2, blank 3, beta 4–6. */
const PY = (): Buffer => Buffer.from(['def alpha():', '    return 1', '', 'def beta(x):', '    y = x + 1', '    return y', ''].join('\n'), 'utf8');
const MD900 = (): Buffer => Buffer.from(Array.from({ length: 900 }, (_, i) => `para ${i}`).join('\n') + '\n', 'utf8');
const ALPHA: ClaimLabel = { kind: 'function', qualname: 'alpha', simple: 'alpha', type: '', disc: '' };
const BETA: ClaimLabel = { kind: 'function', qualname: 'beta', simple: 'beta', type: '', disc: '' };

/** Engine cells under the PC-wide test load: a timeout is never evidence (R-F4-14). */
const T120 = { timeout: 120 * 60_000 };
const statusOf = async (p: { core: { deps: { paths: { coworkDir: string } } } }): Promise<{ message_code: string | null; message_params: Record<string, unknown> | null }> =>
  JSON.parse(await readFile(join(p.core.deps.paths.coworkDir, 'status.json'), 'utf8')) as { message_code: string | null; message_params: Record<string, unknown> | null };

test('REGION_BUDGET reaches status.json once per path per 30 min Δmono (R1-023, REG-31, OQ-29, R4-54; plan :2670, F4-74)', T120, async () => {
  const fx = await makeEngines('region-status-budget', { n: 1, files: { [P]: PY() } });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    // The test seam: this core's region service takes its deadlines from an injector (testBudgetInjector, Task 1).
    const inject = testBudgetInjector();
    (p.core.regions.deps as { budgets: RegionBudgets }).budgets = clockBudgets(p.core.deps.ports.clock, inject);
    const epochBase = p.core.view!.meta.EPOCH_BASE;
    // Bytes no earlier step parsed (a NO_TABLE{budget} answer is never cached, so every call re-runs the parse).
    const ref = testSnapshot(p.core.regions.deps.snapshots, P, Buffer.concat([PY(), buf('# overrun\n')]), 'test');
    const overrun = async (): Promise<void> => {
      inject.expire('parse', 1);
      const t = await p.core.regions.table(ref, P, { epochBase, priority: 'fg' });
      assert.ok('kind' in t && t.reason === 'budget', `NO_TABLE{budget}: ${JSON.stringify(t)}`);
    };
    const budgetLines = (): number => logOf(p).lines.filter((l) => l.code === 'REGION_BUDGET').length;
    await overrun();
    await fx.rounds(1);
    const s = await statusOf(p);
    assert.equal(s.message_code, 'REGION_BUDGET');
    assert.deepEqual(s.message_params, { path: P, budget: 'parse' });
    assert.equal(budgetLines(), 1, 'one daemon-log line');
    const code = p.core.holdCode;
    fx.advance(600_000);   // +600,000 ms Δmono: inside the 30-minute window
    await overrun();
    assert.equal(budgetLines(), 1, 'no second line inside 30 min');
    assert.equal(p.core.holdCode, code, 'holdCode unchanged');
    fx.advance(1_200_001);   // +1,800,001 ms since the first: outside the window
    await overrun();
    assert.equal(budgetLines(), 2, 'raised again after 30 min');
  } finally { await fx.cleanup(); }
});

test('CLAIM_OVERLAP and CLAIM_REJECTED reach status.json with SEC-38-clean params (R2-D01, B2-12, SEC-38, R4-54; plan :2671, F4-74)', T120, async () => {
  const fx = await makeEngines('region-status-claim-codes', { n: 1, files: { [P]: PY() } });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    const seat = 'a'.repeat(32);
    const overlap = { cs_id: `${seat}/3`, claim_id: 'abcdefghij234567', overlaps: 'bcdefghij2345672', path: P };
    raiseRegionCode(p.core, 'CLAIM_OVERLAP', overlap);
    await fx.rounds(1);
    let s = await statusOf(p);
    assert.equal(s.message_code, 'CLAIM_OVERLAP');
    assert.deepEqual(s.message_params, overlap);
    const rejected = { claim_id: 'abcdefghij234567', reason: 'anchor' };
    raiseRegionCode(p.core, 'CLAIM_REJECTED', rejected as never);
    await fx.rounds(1);
    s = await statusOf(p);
    assert.equal(s.message_code, 'CLAIM_REJECTED');
    assert.deepEqual(s.message_params, rejected);
    // Every param value is a claim id, a CS id, a repo path or a closed-enum member (SEC-38).
    const ok = (v: unknown): boolean => typeof v === 'string' && (/^[a-z2-7]{16}$/.test(v) || /^[0-9a-f]{32}\/\d+$/.test(v) || v === P || v === 'anchor');
    for (const v of [...Object.values(overlap), ...Object.values(rejected)]) assert.ok(ok(v), String(v));
  } finally { await fx.cleanup(); }
});

test('Engine.claimNotes answers the four show-only codes and raises none into the status rung (T-REG-16, R4-54)', T, async () => {
  const fx = await makeEngines('region-status-notes', { n: 1, files: { [P]: PY(), [MD]: MD900(), [X]: buf('def top():\n    return 1\n') } });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    const kSpec = await landClaim(fx, 0, { seat: 'w1', path: P, ranges: [[1, 2]], label: ALPHA });
    const kWhole = await landClaim(fx, 0, { seat: 'w2', path: P, ranges: [[4, 6]], label: BETA });
    const kBlock = await landClaim(fx, 0, { seat: 'w3', path: MD, ranges: [[1, 5]] });
    const kMarkers = await landClaim(fx, 0, { seat: 'w4', path: X, ranges: [[1, 2]] });
    await fx.rounds(2);
    const fold = p.core.leasedFold?.state;
    assert.ok(fold !== undefined, 'a leased fold');
    for (const k of [kSpec, kWhole, kBlock, kMarkers]) assert.equal(fold.claims[k]!.state, 'HELD', k);
    const epochBase = p.core.view!.meta.EPOCH_BASE;
    // The mapping and the class reads go through the lines cache (a miss maps WHOLE_FILE): warm every blob.
    await p.core.regions.table(fold.claims[kWhole]!.base_blob as Oid, P, { epochBase });
    await p.core.regions.table(fold.claims[kBlock]!.base_blob as Oid, MD, { epochBase });
    const holdCodeBefore = p.core.holdCode;
    // REGION_SPEC_MISMATCH: the display path of a record whose regionSpec differs (tampered — display only).
    fold.claims[kSpec]!.regionSpec = 'rs-9';
    const specNotes = await p.engine.claimNotes(kSpec);
    // The foreign-spec rule also makes the mapping WHOLE_FILE (mapClaimInto short-circuits a foreign regionSpec),
    // so the verdict data is the mismatch and then the whole-file note — the unit test's same order (labels.test.ts).
    assert.deepEqual(specNotes, [
      { code: 'REGION_SPEC_MISMATCH', params: { path: P, claim_id: kSpec, peer: 'Peer p1' } },
      { code: 'REGION_WHOLE_FILE', params: { path: P, claim_id: kSpec } },
    ]);
    // REGION_WHOLE_FILE: the same-spec claim mapped into an image 6,000 rows above (D > 5,000), cache-warmed.
    const big = Buffer.concat([Buffer.from(`${Array.from({ length: 6_000 }, (_, i) => `pad ${i}`).join('\n')}\n\n`, 'utf8'), PY()]);
    const snap = testSnapshot(p.core.regions.deps.snapshots, P, big, 'test');
    await p.core.regions.table(snap, P, { epochBase });
    const wholeNotes = await p.engine.claimNotes(kWhole, snap);
    assert.deepEqual(wholeNotes, [{ code: 'REGION_WHOLE_FILE', params: { path: P, claim_id: kWhole } }]);
    // REGION_BLOCK_ONLY: the claim's own path is class 6 (a 900-row grammarless .md), against its base blob.
    const blockNotes = await p.engine.claimNotes(kBlock);
    assert.deepEqual(blockNotes, [{ code: 'REGION_BLOCK_ONLY', params: { path: MD, reason: 'no_grammar' } }]);
    // REGION_CONFLICT_MARKERS: against a conflict-marker image of X (class 1) after a clean mapping. The
    // mapping reads both sides through the lines cache: the claim's base blob and the image, both warmed.
    const conflict = Buffer.from('def top():\n<<<<<<< ours\n=======\n>>>>>>> theirs\n', 'utf8');
    const csnap = testSnapshot(p.core.regions.deps.snapshots, X, conflict, 'test');
    await p.core.regions.table(fold.claims[kMarkers]!.base_blob as Oid, X, { epochBase });
    await p.core.regions.table(csnap, X, { epochBase });
    const markerNotes = await p.engine.claimNotes(kMarkers, csnap);
    assert.deepEqual(markerNotes, [{ code: 'REGION_CONFLICT_MARKERS', params: { path: X } }]);
    // Show-only: the notes raised nothing into the status degraded rung's slot (R4-54, R2-D02).
    assert.equal(p.core.holdCode, holdCodeBefore, 'claimNotes raised no code');
  } finally { await fx.cleanup(); }
});
