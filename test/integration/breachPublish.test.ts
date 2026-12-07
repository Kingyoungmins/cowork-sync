// Breaches merged by a publish (F4-83; DAT-44, 03-data.md:396: "a TIP change inside an earlier local claim MUST add
// guard `claim-breach` and pause publication of p until the holder restores"; REG-25, 04 §3.16: the (LA_C, TIP] walk,
// one CLAIM_BREACH_HIT per hit). The holder's apply returns early (disk_low: the whole apply defers, before its walk)
// while a teammate's commit lands inside its earlier claim, and the holder publishes in that window: the publish's rc-1
// conflict on the path keeps the tie-break's breach verdict (its K4 carries `claim-breach`), and the walk runs before
// LA_C moves to C, so the breach is reported exactly once — the next applies walk only (C, TIP]. Virtual clock only
// (a coalesced apply, the brief's first form, cannot share a window with a permitted publish after a team landing:
// PRO-40's team guard outlasts the 10 s coalescing, so disk_low — the same early return — stands in for it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep, FREE_SPACE_MARGIN_BYTES } from '../../src/engine/apply.js';
import { publishStep } from '../../src/engine/publish.js';
import { guardName, type HoldRecord } from '../../src/holds/record.js';
import type { BreachHit } from '../../src/claims/types.js';
import { landClaim } from '../helpers/claimBoard.js';
import { withEngines } from '../helpers/engineFixture.js';
import type { PeerFixture } from '../helpers/coreFixture.js';
import { editAndCapture, LogRecorder, prep, remoteLiveCode } from '../helpers/publishHelpers.js';

const T10 = { timeout: 10 * 60_000 };
const M = 'src/m.py';
const O = 'src/other.py';
const H = 'a'.repeat(32);   // p0's claim-holder seat id

/** M15's shape (test/unit/tieBreak.test.ts): 15 rows — def a rows 1–2, def b rows 5–7, def c rows 10–15. */
const ROWS = ['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'];
const M15 = (): Buffer => Buffer.from(ROWS.join('\n') + '\n', 'utf8');
const setRow = (base: Buffer, row: number, text: string): Buffer => {
  const parts = base.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  parts[row - 1] = text;
  return Buffer.from(parts.join('\n') + '\n', 'utf8');
};

/** The breach-port spy (deps.regions.breach, read by claimHostOf at call time) and the daemon-log recorder. */
function watch(p: PeerFixture): { hits: BreachHit[]; calls: number; log: LogRecorder } {
  const s = { hits: [] as BreachHit[], calls: 0, log: new LogRecorder() };
  (p.core.deps.regions as unknown as { breach: { onBreach: (hits: readonly BreachHit[]) => void } }).breach = {
    onBreach: (hits) => { s.calls += 1; s.hits.push(...hits); },
  };
  p.core.deps.log = s.log;
  return s;
}

const conflictedK4 = (p: PeerFixture, path: string): HoldRecord[] =>
  p.core.holds.nonTerminal().filter((r) => r.kind === 'PATCH' && r.state === 'CONFLICTED' && r.paths.includes(path));

test('a publish in a window whose apply deferred disk_low keeps the breach: claim-breach on the K4 and one CLAIM_BREACH_HIT (F4-83)', T10, async () => {
  await withEngines('breach-publish', { n: 2, files: { [M]: M15(), [O]: Buffer.from('x = 1\n', 'utf8') } }, async (fx) => {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const k0 = await landClaim(fx, 0, { seat: H, path: M, ranges: [[6, 6]] });
    // p0's local edit inside its claim plus an edit elsewhere (so the publish writes a code commit C and moves LA_C).
    await editAndCapture(fx as never, p0, { [M]: setRow(M15(), 6, '    y = x + 3'), [O]: Buffer.from('x = 2\n', 'utf8') });
    const spy = watch(p0);
    // The teammate's commit inside k0 lands after the capture.
    await fx.pushTeamChange({ [M]: setRow(M15(), 6, '    y = x + 2') });
    const teamC = await remoteLiveCode(fx, p0);
    await prep(p0);       // the fetch reveals the team commit
    fx.advance(90_000);   // past PRO-40's team guard and the apply spacing
    // The disk is low: the whole apply defers disk_low (it returns before its breach walk; LA_C stays).
    const freeBytes = p0.fs.freeBytes;
    p0.fs.freeBytes = async () => FREE_SPACE_MARGIN_BYTES + 10;
    const it = await prep(p0, true);
    const ap = await applyStep(p0.core, it);
    assert.equal(ap.skipped, 'disk_low', 'precondition: the holder\'s apply deferred disk_low');
    const pub = await publishStep(p0.core, it);
    assert.equal(pub.outcome, 'landed', `precondition: the publish lands its code commit: ${JSON.stringify({ outcome: pub.outcome, why: pub.why })}`);
    assert.ok(pub.c !== null, 'precondition: a code commit C (LA_C moves)');
    const recs = conflictedK4(p0, M);
    assert.equal(recs.length, 1, 'one K4 record holds the local side of the claimed path');
    assert.ok(recs[0]!.guards.map(guardName).includes('claim-breach'), 'DAT-44: the publish-side K4 carries claim-breach');
    // Space returns; the next applies walk only (C, TIP]: the breach stays reported once.
    p0.fs.freeBytes = freeBytes;
    for (let i = 0; i < 2; i++) {
      fx.advance(11_000);
      await applyStep(p0.core, await prep(p0, true));
    }
    assert.equal(spy.calls, 1, 'REG-25: the breach is reported once');
    assert.deepEqual(spy.hits.map((h) => [h.claimId, h.commit, h.path, h.holdId]), [[k0, teamC, M, recs[0]!.id]], 'the hit names k0, the teammate\'s commit, the path and the K4 record');
    assert.equal(spy.log.lines.filter((l) => l.code === 'CLAIM_BREACH_HIT').length, 1, 'one CLAIM_BREACH_HIT line');
  });
});
