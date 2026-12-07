// Tranche 4's emit-side production changes (6747777e), one characterization cell each (F4-58 (e), (f)); each cell is
// proven by a mutant that reverts the change (logs in the F4 emit report):
// (e) emitStep 2b (04 §3.5 EMIT, R4-35): a claim slot whose claim has neither a draft nor an own HELD record can never
//     fill, so the build forgets it (else an initiating one would demand an unfillable board-only push every window);
// (f) settleDeferredConfirms (04 §3.11 CONFIRM step 1, INV-REG-READ): the CS-boundary settle re-runs the deferred
//     effect with R's stored blob oid as the post (a stored read, never re-registered as a snapshot) and counts the
//     boundary read as the confirming second read, so the deferral confirms and its draft's source is R's blob.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FileMode, TreeMap } from '../../src/git/repo.js';
import { emitStep } from '../../src/engine/emitStep.js';
import { settleDeferredConfirms } from '../../src/engine/claimsStep.js';
import { makeEngines } from '../helpers/engineFixture.js';
import { buf, prep } from '../helpers/publishHelpers.js';
import { scriptedSeat } from '../helpers/seats.js';

/** Engine cells under the PC-wide test load: a timeout is never evidence (R-F4-14). */
const T10 = { timeout: 120 * 60_000 };
const MP = 'src/m.py';
const ROWS = ['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'];
const M15 = (): Buffer => buf(ROWS.join('\n') + '\n');

test('F4-58 (e): a claim slot with neither a draft nor an own HELD record is forgotten at the build (emitStep 2b)', T10, async () => {
  const fx = await makeEngines('emit-t4-slotpurge', { n: 2, files: { [MP]: M15() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const it = await prep(p0);
    const orphan = 'kaaaaaaaaaaaaaaz';   // no draft, no folded record: a seat_end discarded its never-emitted draft
    p0.core.outbox.addClaimSlot(orphan, { initiates: true });
    assert.ok(p0.core.outbox.claimSlots().includes(orphan));
    const r = await emitStep(p0.core, it, { liveCode: it.tip, liveTree: it.tipMap, changedPaths: new Set() });
    assert.deepEqual(r, { blocked: [], filled: [] });
    assert.equal(p0.core.outbox.claimSlots().includes(orphan), false, 'the unfillable slot is gone after one build');
    assert.equal(p0.core.outbox.pendingAllowed(['ok']), false, 'nothing initiates a push any more');
  } finally { await fx.cleanup(); }
});

test('F4-58 (f): a deferred confirm settles at the CS boundary with R’s stored blob as the post and the boundary read as its second read', T10, async () => {
  const fx = await makeEngines('emit-t4-settle', { n: 2, files: { [MP]: M15() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await prep(p0);
    const seat = scriptedSeat(p0);
    // More than 50 % shorter (c deleted, b's row 6 changed): CONFIRM step 1 defers until a second read.
    const shorter = buf([...ROWS.slice(0, 5), '    y = x + 2', ROWS[6]!].join('\n') + '\n');
    const r = await seat.edit(MP, shorter);
    assert.equal(r.status, 'deferred', JSON.stringify(r.status));
    assert.equal(p0.core.claims.deferred(seat.csId).length, 1, 'the effect is kept for the boundary');
    assert.deepEqual(p0.core.claims.drafts(), [], 'no draft before the settle');
    // R: the capture's tree, whose blob of src/m.py is the stored object of those bytes.
    const oid = await p0.core.repo.hashBytes(shorter, true);
    const R: TreeMap = new Map([[MP, { path: MP, mode: '100644' as FileMode, oid }]]);
    await settleDeferredConfirms(p0.core, seat.csId, R);
    assert.deepEqual(p0.core.claims.deferred(seat.csId), [], 'the boundary read confirmed the deferral');
    const drafts = p0.core.claims.drafts();
    assert.ok(drafts.length >= 1, 'the settle drafted the claim');
    assert.ok(drafts.every((d) => d.srcBlob === oid), `the draft's source is R's stored blob, never a re-registered snapshot: ${JSON.stringify(drafts.map((d) => d.srcBlob))}`);
  } finally { await fx.cleanup(); }
});
