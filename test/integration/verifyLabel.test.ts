// The verifyLabel integration tests (Plan 4 Task 13; plan 2590–2610; REG-34, SEC-35, R4-19, R4-52, R4-66):
// two Engines on real clones. A foreign claim op lands the production way — typed drafts in the writer's
// outbox, a board-only publish, the fold's own claim row (test/helpers/claimBoard.ts, Task 14's EMIT
// stand-in) — and the reader's LabelVerifier, built by the production wiring (core.ts's labelStep call on
// every fold; labelVerifierOf's one-per-core WeakMap over deps.regions.host + deps.regions.securityLog),
// re-derives the label at the claim's base row through the reader's own git clone and region service.
// Engine.verifiedLabel answers the cache; a five-field mismatch writes exactly one SEC_RECORD_INVALID line
// to the verifier's security log and nothing else (the fold record keeps the op's label — display-only,
// REG-34's last sentence). Git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEC_RECORD_INVALID } from '../../src/claims/labels.js';
import { labelVerifierOf } from '../../src/engine/labelStep.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import type { Oid } from '../../src/git/oid.js';
import type { Log } from '../../src/ports/log.js';
import { makeEngines, type EngineFixture } from '../helpers/engineFixture.js';
import { landClaim } from '../helpers/claimBoard.js';
import { claimView } from '../../src/claims/view.js';
import { serializeFold } from '../../src/board/fold.js';
import { touch } from '../../src/regions/touch.js';
import { randomHex } from '../../src/ports/random.js';
import { publishStep } from '../../src/engine/publish.js';
import { editAndCapture, prep, remoteLiveCode } from '../helpers/publishHelpers.js';

const T = { timeout: 10 * 60_000 };
const P = 'src/mod.py';
/** rows: alpha 1–2, blank 3, beta 4–6. */
const PY = (): Buffer => Buffer.from(['def alpha():', '    return 1', '', 'def beta(x):', '    y = x + 1', '    return y', ''].join('\n'), 'utf8');
const BETA: ClaimLabel = { kind: 'function', qualname: 'beta', simple: 'beta', type: '', disc: '' };

interface SecLine { readonly level: string; readonly code: string; readonly params: Readonly<Record<string, unknown>>; }

/** The fixture with peer 1's verifier security log replaced by a recorder (before any fold built the verifier). */
async function rig(label: string): Promise<{ fx: EngineFixture; sec: SecLine[] }> {
  const fx = await makeEngines(label, { n: 2, files: { [P]: PY() } });
  const sec: SecLine[] = [];
  const recorder: Log = { write: (level, code, params) => sec.push({ level, code, params: params ?? {} }) };
  (fx.peers[1]!.core.deps.regions as unknown as { securityLog: Log }).securityLog = recorder;
  return { fx, sec };
}

test('a foreign claim op verifies through the engine wiring; Engine.verifiedLabel answers it (REG-34 steps 1–5)', T, async () => {
  const { fx, sec } = await rig('verify-label-honest');
  try {
    await fx.startAll();
    const kid = await landClaim(fx, 0, { seat: 'w1', path: P, ranges: [[4, 6]], label: BETA });
    await fx.rounds(2);   // the reader folds the landed claim; core.ts's labelStep scheduled it
    const p1 = fx.peers[1]!;
    const rec = p1.core.leasedFold?.state.claims[kid];
    assert.ok(rec !== undefined && rec.state === 'HELD', `the claim folded HELD on the reader (${JSON.stringify(p1.core.leasedFold?.state.claims)})`);
    await labelVerifierOf(p1.core).idle();
    assert.deepEqual(p1.engine.verifiedLabel(kid, rec.anchor as Oid), BETA, 'the derived label verified');
    assert.deepEqual(sec, [], 'an honest label logs nothing');
  } finally { await fx.cleanup(); }
});

test('F4-76: the writer’s own current-epoch claim is verified by construction — Engine.verifiedLabel answers its op label with no job (REG-34 step 1)', { timeout: 120 * 60_000 }, async () => {
  const { fx } = await rig('verify-label-own');
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    // The writer's own verifier (one per core; the fixture's worker pool is shared by both peers, so the reader's
    // verification of the same claim would show in a pool spy): every job it schedules runs through verifyOne.
    const v = labelVerifierOf(p0.core) as unknown as { verifyOne(it: { claimId: string }): Promise<void> };
    const jobs: string[] = [];
    const verifyOne = v.verifyOne.bind(v);
    v.verifyOne = (it) => {
      jobs.push(it.claimId);
      return verifyOne(it);
    };
    const kid = await landClaim(fx, 0, { seat: 'w1', path: P, ranges: [[4, 6]], label: BETA });
    await fx.rounds(2);
    const rec = p0.core.leasedFold?.state.claims[kid];
    assert.ok(rec !== undefined && rec.state === 'HELD' && rec.holder.peer === p0.core.peerId, 'the writer folded its own claim HELD');
    await labelVerifierOf(p0.core).idle();
    assert.deepEqual(p0.engine.verifiedLabel(kid, rec.anchor as Oid), BETA, 'the own claim renders its op label, not ?');
    assert.deepEqual(jobs, [], 'the writer’s verifier ran no job for it');
  } finally { await fx.cleanup(); }
});

test('T-REG-26: a forged label renders ? and leaves fold validity, touch and the claim view as in the honest run (REG-34, SEC-35, R1-012, R2-B07; plan :2658, F4-74)', { timeout: 120 * 60_000 }, async () => {
  // Run A (honest label) and run B (qualname 'Evil.run', simple 'run') on the same seed: every id, oid and time is the
  // same, so the reader's fold and claim view may differ only in that record's label.
  const run = async (name: string, label: ClaimLabel) => {
    const fx = await makeEngines(name, { n: 2, files: { [P]: PY() }, seed: 'verify-label-treg26' });
    const sec: SecLine[] = [];
    (fx.peers[1]!.core.deps.regions as unknown as { securityLog: Log }).securityLog = { write: (level, code, params) => sec.push({ level, code, params: params ?? {} }) };
    try {
      await fx.startAll();
      const kid = await landClaim(fx, 0, { seat: 'w1', path: P, ranges: [[4, 6]], label });
      await fx.rounds(2);
      const p1 = fx.peers[1]!;
      await labelVerifierOf(p1.core).idle();
      const st = p1.core.leasedFold!.state;
      const rec = st.claims[kid]!;
      const post = await p1.core.regions.table(rec.base_blob as Oid, P, { epochBase: p1.core.view!.meta.EPOCH_BASE });
      // touch of the reader's hunk on beta's row 5 (`y = x + 1` changed) against the claim (Task 6's touch).
      const t = touch({ aLo: 5, aHi: 5, bLo: 5, bHi: 5 } as never, { granularity: rec.granularity, regionSpec: rec.regionSpec }, { inBase: rec.ranges, inPost: rec.ranges, post, groupNameHit: false }, p1.core.deps.regionSpec);
      // Commit oids embed commit times, so the live-code anchor and the board tip differ between the two fixtures: each
      // is checked against its own run, then normalized; every other byte of the fold and the view must match.
      assert.equal(rec.anchor, p1.core.leasedFold!.state.claims[kid]!.anchor);
      const fold = JSON.parse(serializeFold(st).toString('utf8')) as { claims: Record<string, { label?: unknown; anchor?: unknown }> };
      assert.deepEqual(fold.claims[kid]!.label, label, 'the record keeps the op label (display-only)');
      delete fold.claims[kid]!.label;
      fold.claims[kid]!.anchor = '<anchor>';
      const view = p1.engine.claimView()!;
      assert.equal(view.tip, p1.core.leasedFold!.tip, 'the view sits at the leased tip');
      const viewClaims = view.claims.map((c) => ({
        ...c, label: c.claimId === kid ? '<label>' : c.label,
        source: c.source.kind === 'folded' && c.source.anchor === rec.anchor ? { ...c.source, anchor: '<anchor>' } : c.source,
      }));
      return {
        kid, state: rec.state, verified: p1.engine.verifiedLabel(kid, rec.anchor as Oid), sec,
        fold: JSON.stringify(fold), view: JSON.stringify({ tip: '<tip>', claims: viewClaims }), touch: t,
      };
    } finally { await fx.cleanup(); }
  };
  const forged: ClaimLabel = { kind: 'function', qualname: 'Evil.run', simple: 'run', type: '', disc: '' };
  const a = await run('verify-label-treg26-a', BETA);
  const b = await run('verify-label-treg26-b', forged);
  assert.equal(a.kid, b.kid, 'the same seed: the same claim id');
  assert.deepEqual(a.verified, BETA, 'A: the honest label verifies');
  assert.equal(b.verified, null, 'B: the forged label renders ?');
  assert.deepEqual(a.sec, [], 'A: no security line');
  assert.equal(b.sec.length, 1, 'B: exactly one security line');
  assert.ok(!JSON.stringify(b.sec).includes('Evil.run') && !JSON.stringify(b.sec).includes('"run"'), 'it carries no label text');
  assert.equal(a.state, 'HELD');
  assert.equal(b.state, 'HELD', 'fold validity is unchanged');
  assert.equal(b.fold, a.fold, 'the folds differ only in that record’s label');
  assert.equal(b.view, a.view, 'the claim views differ only in the label');
  assert.deepEqual(a.touch, { touch: true, reason: 'base-overlap' });
  assert.deepEqual(b.touch, a.touch, 'touch is the same');
});

test('labelStep schedules each new (claim_id, anchor) once and skips own current-epoch claims (R4-66, REG-34 steps 1–2; plan :2659, F4-74)', { timeout: 120 * 60_000 }, async () => {
  const { fx } = await rig('verify-label-sched');
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    // The reader's own verifier: every job it schedules runs through verifyOne (the worker pool is shared by both peers).
    const v = labelVerifierOf(p0.core) as unknown as { verifyOne(it: { claimId: string }): Promise<void> };
    const jobs: string[] = [];
    const verifyOne = v.verifyOne.bind(v);
    v.verifyOne = (it) => {
      jobs.push(it.claimId);
      return verifyOne(it);
    };
    const kA = await landClaim(fx, 1, { seat: 'w1', path: P, ranges: [[1, 2]], label: { kind: 'function', qualname: 'alpha', simple: 'alpha', type: '', disc: '' } });
    const kB = await landClaim(fx, 1, { seat: 'w1', path: P, ranges: [[4, 6]], label: BETA });
    // p0's own claim on the blank row between them (a block claim: adjacent claims never overlap, 04 §3.13).
    const kOwn = await landClaim(fx, 0, { seat: 's1', path: P, ranges: [[3, 3]], granularity: 'block' });
    await fx.rounds(2);
    await labelVerifierOf(p0.core).idle();
    assert.deepEqual([...jobs].sort(), [kA, kB].sort(), 'two jobs: p1’s two claims, none for p0’s own');
    assert.equal(p0.core.leasedFold?.state.claims[kOwn]?.state, 'HELD');
    // An unrelated board commit (a fresh seat of p1) schedules none.
    const before = jobs.length;
    fx.peers[1]!.core.outbox.add({ type: 'seat_start', seat_id: randomHex(fx.peers[1]!.core.deps.ports.random, 16), permission_mode: 'default' });
    await fx.rounds(4, 120_000);
    await labelVerifierOf(p0.core).idle();
    assert.deepEqual(jobs.slice(before), [], 'no job: no new (claim_id, anchor) key');
    // A p1 re-anchor of kB (the same claim_id at a new anchor) is a new key: one job. The live code first moves
    // (p0's code commit on another path), so p1's re-landed op carries a new anchor.
    const live0 = await remoteLiveCode(fx, p0);
    const { it } = await editAndCapture(fx, p0, { 'src/other.py': Buffer.from('x = 1\n', 'utf8') });
    await publishStep(p0.core, it);
    for (let i = 0; i < 10 && (await remoteLiveCode(fx, p0)) === live0; i++) {
      fx.advance(120_000);
      await publishStep(p0.core, await prep(p0));
    }
    assert.notEqual(await remoteLiveCode(fx, p0), live0, 'the live code moved');
    const atReanchor = jobs.length;
    await landClaim(fx, 1, { seat: 'w1', path: P, ranges: [[4, 6]], label: BETA, claimId: kB });
    await fx.rounds(2);
    await labelVerifierOf(p0.core).idle();
    assert.notEqual(p0.core.leasedFold?.state.claims[kB]?.anchor, undefined);
    assert.deepEqual(jobs.slice(atReanchor), [kB], 'the re-anchor schedules exactly one job');
  } finally { await fx.cleanup(); }
});

test('Engine.claimView is null before the first fold and claimView(fold at the leased tip, store) after (A-07; plan :2663, F4-74)', { timeout: 120 * 60_000 }, async () => {
  const { fx } = await rig('verify-label-view');
  try {
    const p0 = fx.peers[0]!;
    assert.equal(p0.engine.claimView(), null, 'null before startAll');
    await fx.startAll();
    await fx.rounds(1);
    const lf = p0.core.leasedFold;
    assert.ok(lf !== null, 'the first iteration folded');
    const view = p0.engine.claimView();
    assert.ok(view !== null);
    assert.equal(view.tip, lf.tip, 'tip = the leased board tip');
    assert.deepEqual(view, claimView({ tip: lf.tip, state: lf.state, order: p0.core.folder.claimOrder(), store: p0.core.claims, self: p0.core.peerId, regionSpec: p0.core.deps.regionSpec, lines: (r) => p0.core.regions.deps.cache.lines(r) ?? null }));
  } finally { await fx.cleanup(); }
});

test('a forged label writes exactly one SEC_RECORD_INVALID line, ids and paths only, and the record keeps the op label (SEC-35, R4-52)', T, async () => {
  const { fx, sec } = await rig('verify-label-forge');
  try {
    await fx.startAll();
    const forged: ClaimLabel = { kind: 'function', qualname: 'Evil.run', simple: 'run', type: '', disc: '' };
    const kid = await landClaim(fx, 0, { seat: 'w1', path: P, ranges: [[4, 6]], label: forged });
    await fx.rounds(2);
    const p1 = fx.peers[1]!;
    const rec = p1.core.leasedFold?.state.claims[kid];
    assert.ok(rec !== undefined && rec.state === 'HELD');
    await labelVerifierOf(p1.core).idle();
    assert.equal(sec.length, 1, JSON.stringify(sec));
    assert.equal(sec[0]!.code, SEC_RECORD_INVALID);
    assert.equal(sec[0]!.level, 'security');
    assert.deepEqual(Object.keys(sec[0]!.params).sort(), ['anchor', 'claim_id', 'field', 'holder_peer', 'op_id', 'path', 'validator']);
    assert.equal(sec[0]!.params['path'], P);
    assert.equal(sec[0]!.params['claim_id'], kid);
    assert.equal(p1.engine.verifiedLabel(kid, rec.anchor as Oid), null, 'a mismatch is not verified');
    assert.deepEqual(rec.label, forged, 'the fold record keeps the op label (display-only)');
  } finally { await fx.cleanup(); }
});
