// Task 15's breach integration tests (04 §3.16, REG-25, T-REG-22, X-28): breachStep walks (LA_C, TIP]'s
// first-parent live commits and one hit per (claim, commit) whose touching hunks stay — the engine form of the
// unit-pinned breach(). The observer is the holder itself: a claim landed on p0 through claimBoard's landClaim
// (contract addition 2, Task 14's EMIT stand-in), Plan 3's team writer (the non-conforming teammate,
// I-DAT-13's shape) pushes inside the claim, and p0's apply both makes the K4 conflict (a tie-break verdict,
// whose record's holdId the hit carries) and reports the walk through the BreachPort (deps.regions.breach, the
// claimHost binding read at call time) with one CLAIM_BREACH_HIT daemon-log line per hit (V-17's ids only).
// p0's own commits never hit: a published seat-H commit sits behind the walk's LA_C and names only seat H (the
// holder seat — REG-19's every-seat-is-the-holder skip), and a human commit is the writer-peer exception. The
// fixture is defs (M15's shape) so symbol-granularity claims touch precisely: a def-c hunk never hits a def-b
// claim. The module rewinds nothing: a re-run changes no disk, no A, no registry head and drafts no event op
// (INV-ONE-EVENT). Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep } from '../../src/engine/apply.js';
import { prepareIteration } from '../../src/engine/core.js';
import { breachStep } from '../../src/engine/mergeChecks.js';
import { captureStep, queueSignal } from '../../src/engine/csStep.js';
import { publishStep } from '../../src/engine/publish.js';
import { guardName, type HoldRecord } from '../../src/holds/record.js';
import type { BreachHit } from '../../src/claims/types.js';
import type { RegionJob, RegionWorkers, WorkerPriority } from '../../src/regions/pool.js';
import type { Deadline } from '../../src/regions/budgets.js';
import { LogRecorder, prep, remoteLiveCode, stateA, withCores } from '../helpers/publishHelpers.js';
import { landClaim } from '../helpers/claimBoard.js';
import { readWork, writeWork, type CoreFixture, type PeerFixture } from '../helpers/coreFixture.js';

const T10 = { timeout: 10 * 60_000 };
const M = 'src/m.py';
const O = 'src/other.py';
const H = 'a'.repeat(32);   // p0's claim-holder seat id

/** M15's shape (test/unit/tieBreak.test.ts): 15 rows — def a rows 1–2, def b rows 5–7, def c rows 10–15;
 *  rows 3, 4, 8, 9 blank. `edit(row, text)` replaces one row's text. */
const ROWS = ['def a():', '    return 1', '', '', 'def b(x):', '    y = x + 1', '    return y', '', '', 'def c():', '    v = 3', '    v = v + 1', '    v = v * 2', '    v = v - 1', '    return v'];
const withRow = (row: number, text: string): Buffer => {
  const parts = [...ROWS];
  parts[row - 1] = text;
  return Buffer.from(parts.join('\n') + '\n', 'utf8');
};
/** The same rows with one row replaced — the team pushes cumulate (each push's bytes carry the earlier edits). */
const setRow = (base: Buffer, row: number, text: string): Buffer => {
  const parts = base.toString('utf8').split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  parts[row - 1] = text;
  return Buffer.from(parts.join('\n') + '\n', 'utf8');
};
const OFILE = (): Buffer => Buffer.from('def o():\n    return 1\n', 'utf8');   // def o rows 1–2
const withORow = (text: string): Buffer => Buffer.from(`def o():\n    ${text}\n`, 'utf8');

let tool = 0;

/** The claim-port spy (deps.regions.breach) and the daemon-log recorder (deps.log), both read at call time. */
interface Spy { hits: BreachHit[]; calls: number }
function watch(p: PeerFixture): Spy {
  const s: Spy = { hits: [], calls: 0 };
  (p.core.deps.regions as { breach: { onBreach: (hits: readonly BreachHit[]) => void } }).breach = {
    onBreach: (hits) => { s.calls += 1; s.hits.push(...hits); },
  };
  p.core.deps.log = new LogRecorder();
  return s;
}

const conflictedK4 = (p: PeerFixture): HoldRecord[] =>
  p.core.holds.nonTerminal().filter((r) => r.kind === 'PATCH' && r.state === 'CONFLICTED');

/** A human edit closed by its 20 s quiet period and captured (the publishable form). */
async function humanEdit(fx: CoreFixture, p: PeerFixture, files: Record<string, Buffer>): Promise<string[]> {
  for (const [path, bytes] of Object.entries(files)) await writeWork(p, path, bytes);
  await prep(p);
  fx.advance(20_000);
  const it = await prep(p, true);
  return (await captureStep(p.core, it)).captured;
}

/** A hook-free seat write (a plain disk write, the daemon-side form) closed with `stop` and captured (gateB1's form). */
async function seatEdit(fx: CoreFixture, p: PeerFixture, seat: string, files: Record<string, Buffer>): Promise<string[]> {
  for (const [path, bytes] of Object.entries(files)) await writeWork(p, path, bytes);
  queueSignal(p.core, { kind: 'effect', seat, agent: null, toolUseId: `toolu_${++tool}`, paths: Object.keys(files), turnOrigin: 'prompt' });
  await prep(p);
  queueSignal(p.core, { kind: 'stop', seat });
  fx.advance(20_000);
  const it = await prep(p, true);
  return (await captureStep(p.core, it)).captured;
}

/** Every byte-carrying mapping job (map, hunks) across one applyStep, through the workers.run spy
 *  (placement.test.ts's form) — the breach walk and the tie-break map through the cache, so the spy pins what
 *  the workers saw: no job's bytes carry an unclaimed path's content. */
async function byteJobsOf(p: PeerFixture, run: () => Promise<unknown>): Promise<Extract<RegionJob, { kind: 'map' | 'hunks' }>[]> {
  const workers = p.core.regions.deps.workers;
  const orig = workers.run.bind(workers);
  const jobs: Extract<RegionJob, { kind: 'map' | 'hunks' }>[] = [];
  workers.run = (async (job: RegionJob, priority: WorkerPriority, deadline: Deadline | null) => {
    if (job.kind === 'map' || job.kind === 'hunks') jobs.push(job);
    return orig(job, priority, deadline);
  }) as unknown as typeof workers.run;
  try {
    await run();
  } finally {
    workers.run = orig as unknown as typeof workers.run;
  }
  return jobs;
}

test('breachStep walks (LA_C, TIP] and builds BreachCommits only for paths with a local HELD claim', T10, async () => {
  await withCores('p4-breach-walk', { n: 2, files: { [M]: withRow(6, '    y = x + 1'), [O]: OFILE() } }, async (fx) => {
    const p0 = fx.peers[0]!;
    const s = watch(p0);
    const k0 = await landClaim(fx, 0, { seat: H, path: M, ranges: [[6, 6]] });
    const laC0 = p0.core.view!.laC;   // the last APPLIED code commit — the walk window's base until an apply commits
    const t1 = setRow(withRow(6, '    y = x + 1'), 6, '    y = x + 2');
    await fx.pushTeamChange({ [M]: t1 });
    const row6 = await remoteLiveCode(fx, p0);
    await fx.pushTeamChange({ [O]: withORow('return 2') });
    const other1 = await remoteLiveCode(fx, p0);
    const t3 = setRow(t1, 12, '    v = v + 9');
    await fx.pushTeamChange({ [M]: t3 });
    const tip = await remoteLiveCode(fx, p0);
    // p0's unpublished edit of the claimed row (the daemon-side disk form) races the team commit's row 6.
    await writeWork(p0, M, withRow(6, '    y = x + 3'));
    await prep(p0);
    fx.advance(10_000);
    const it = await prep(p0);
    const jobs = await byteJobsOf(p0, () => applyStep(p0.core, it));
    // The walk reported exactly the row-6 commit on the claimed path: one hit through the spy, carrying the K4
    // record this apply made (the tie-break's `claim-breach` record) as its holdId (X-28). Def c's row-12 commit
    // (another unit, symbol precision) and src/other.py (no local claim) stay unreported.
    const rec = conflictedK4(p0).find((x) => x.paths.includes(M));
    assert.ok(rec !== undefined, `a CONFLICTED record on ${M}: ${JSON.stringify(conflictedK4(p0).map((x) => x.paths))}`);
    assert.deepEqual(rec.guards.map(guardName), ['conflict', 'claim-breach']);   // R4-49's composed guards
    assert.deepEqual(s.hits, [{ claimId: k0, holder: { peer: p0.core.peerId, seat: H }, commit: row6, path: M, baseMove: false, holdId: rec.id }]);
    assert.equal(s.calls, 1);
    // The walk's window: the first-parent live chain (LA_C, TIP] over the pre-apply LA_C (laC0), newest first —
    // def c's row-12 commit, src/other.py's commit, then the row-6 commit inside the claim.
    assert.deepEqual(await p0.core.repo.firstParents(tip, laC0, 100), [tip, other1, row6]);
    // The unclaimed path's commit mapped nothing: no map/hunks job the workers saw carries src/other.py's
    // content (the breach walk and the tie-break map through the cache, not through the pool).
    for (const j of jobs) for (const b of [...j.from, ...j.to]) assert.ok(!b.toString('utf8').includes('def o()'), 'no mapping job for src/other.py');
  });
});

test('T-REG-22 through the engine: a non-conforming push inside the claim is a hit; p0 own commits are not', T10, async () => {
  await withCores('p4-breach-treg22', { n: 2, files: { [M]: withRow(6, '    y = x + 1'), [O]: OFILE() } }, async (fx) => {
    const p0 = fx.peers[0]!;
    const s = watch(p0);
    const k0 = await landClaim(fx, 0, { seat: H, path: M, ranges: [[6, 6]] });
    // p0's own seat-H commit changes def c's row 12 (the holder seat's own CS — the gate admits it, the walk
    // skips it): captured, published, and the walk's LA_C moves past it.
    const ownBase = setRow(withRow(6, '    y = x + 1'), 12, '    v = v + 9');
    const cap = await seatEdit(fx, p0, H, { [M]: ownBase });
    assert.deepEqual(cap, [`${H}/1`]);
    fx.advance(6_000);
    const pub = await publishStep(p0.core, await prep(p0));
    assert.equal(pub.outcome, 'landed', JSON.stringify(pub));
    const own = await remoteLiveCode(fx, p0);
    const cOwn = await p0.core.repo.readCommit(own);
    assert.equal(cOwn.trailers.find((t) => t.key === 'Cowork-Writer')?.value.split('/')[0], p0.core.peerId, 'the own commit is p0-written');
    assert.deepEqual(cOwn.trailers.filter((t) => t.key === 'Cowork-Seat').map((t) => t.value), [H]);
    // The team writer's row-6 push (no B1) with no local edit on the claimed rows: the next apply reports it —
    // one hit with holdId null (no K4 record on the path in that apply, X-28; the apply's local work is def c's
    // row, a different unit, so the merge is clean). The push's bytes carry the row-12 edit.
    await fx.pushTeamChange({ [M]: setRow(ownBase, 6, '    y = x + 2') });
    const row6 = await remoteLiveCode(fx, p0);
    await writeWork(p0, O, withORow('return 3'));
    await prep(p0);
    fx.advance(10_000);
    const it = await prep(p0, true);
    await applyStep(p0.core, it);
    assert.deepEqual(s.hits, [{ claimId: k0, holder: { peer: p0.core.peerId, seat: H }, commit: row6, path: M, baseMove: false, holdId: null }]);
    assert.equal(s.calls, 1);
    // A further team commit on def c (outside the claim's rows; row 6 and 12 stay): no second report — and the
    // walk's window sits behind p0's own commit (LA_C moved with its publish).
    await fx.pushTeamChange({ [M]: setRow(setRow(ownBase, 6, '    y = x + 2'), 13, '    v = v * 9') });
    await writeWork(p0, O, withORow('return 4'));
    await prep(p0);
    fx.advance(10_000);
    await applyStep(p0.core, await prep(p0, true));
    assert.equal(s.calls, 1, `no second report: ${JSON.stringify(s.hits)}`);
    assert.ok(s.hits.every((h) => h.commit !== own), 'no hit for p0 own commit');
    assert.equal(fx.trace.ofKind('breach').length, 1);
  });
});

test('logBreach: one daemon-log line and one breach event per hit, onBreach once per apply', T10, async () => {
  await withCores('p4-breach-log', { n: 2, files: { [M]: withRow(6, '    y = x + 1'), [O]: OFILE() } }, async (fx) => {
    const p0 = fx.peers[0]!;
    const s = watch(p0);
    const k0 = await landClaim(fx, 0, { seat: H, path: M, ranges: [[6, 6]] });
    const k1 = await landClaim(fx, 0, { seat: H, path: O, ranges: [[1, 2]] });
    // Two team commits, one per claimed path; p0's unpublished edits of both rows race them: the apply makes two
    // K4 records (a tie-break breach each) and one onBreach call with both hits.
    await fx.pushTeamChange({ [M]: withRow(6, '    y = x + 2') });
    const row6 = await remoteLiveCode(fx, p0);
    await fx.pushTeamChange({ [O]: withORow('return 2') });
    const other1 = await remoteLiveCode(fx, p0);
    await writeWork(p0, M, withRow(6, '    y = x + 3'));
    await writeWork(p0, O, withORow('return 3'));
    await prep(p0);
    fx.advance(10_000);
    const it = await prep(p0);
    const r = await applyStep(p0.core, it);
    assert.equal(conflictedK4(p0).length, 2, `two K4 records: ${JSON.stringify(r.records)}`);
    assert.equal(s.calls, 1, `one onBreach call: ${JSON.stringify(s.calls)}`);
    assert.equal(s.hits.length, 2, `two hits: ${JSON.stringify(s.hits)}`);
    // The hits arrive newest commit first; each carries its own path's K4 record as the holdId.
    const recM = conflictedK4(p0).find((x) => x.paths.includes(M))!;
    const recO = conflictedK4(p0).find((x) => x.paths.includes(O))!;
    assert.deepEqual(s.hits, [
      { claimId: k1, holder: { peer: p0.core.peerId, seat: H }, commit: other1, path: O, baseMove: false, holdId: recO.id },
      { claimId: k0, holder: { peer: p0.core.peerId, seat: H }, commit: row6, path: M, baseMove: false, holdId: recM.id },
    ]);
    // V-17: the two daemon-log lines carry only claim_id, holder, commit, path and base_move.
    const log = p0.core.deps.log as LogRecorder;
    const lines = log.lines.filter((l) => l.code === 'CLAIM_BREACH_HIT');
    assert.equal(lines.length, 2, `two log lines: ${JSON.stringify(log.lines.map((l) => l.code))}`);
    for (const l of lines) assert.deepEqual(Object.keys(l.params).sort(), ['base_move', 'claim_id', 'commit', 'holder_peer', 'holder_seat', 'path']);
    assert.deepEqual(lines.map((l) => l.params.claim_id), [k1, k0]);
    // One `breach` trace event per hit, with the same ids.
    const ev = fx.trace.ofKind('breach');
    assert.deepEqual(ev.map((e) => ({ claim: e.claim, path: e.path, baseMove: e.baseMove })), [
      { claim: k1, path: O, baseMove: false },
      { claim: k0, path: M, baseMove: false },
    ]);
  });
});

test('breach rewinds nothing and creates no event', T10, async () => {
  await withCores('p4-breach-rewind', { n: 2, files: { [M]: withRow(6, '    y = x + 1'), [O]: OFILE() } }, async (fx) => {
    const p0 = fx.peers[0]!;
    const s = watch(p0);
    const k0 = await landClaim(fx, 0, { seat: H, path: M, ranges: [[6, 6]] });
    const laC0 = p0.core.view!.laC;
    await fx.pushTeamChange({ [M]: withRow(6, '    y = x + 2') });
    await writeWork(p0, M, withRow(6, '    y = x + 3'));
    await prep(p0);
    fx.advance(10_000);
    await applyStep(p0.core, await prep(p0));
    assert.equal(s.calls, 1);
    // The state a second walk must not change.
    const disk = (await readWork(p0, M))!.toString('utf8');
    const a = await stateA(p0);
    const head = p0.core.holds.head();
    const outbox = p0.core.outbox.size;
    const again = await breachStep(p0.core, await prep(p0), laC0);
    // The re-walk re-reports the same commit (no de-dup) and rewinds nothing: the disk, A, the registry head and
    // the outbox are unchanged, and no event op is drafted (INV-ONE-EVENT).
    assert.equal(again.length, 1, `the re-walk reported: ${JSON.stringify(again)}`);
    assert.equal(s.calls, 2);
    assert.equal((await readWork(p0, M))!.toString('utf8'), disk);
    assert.deepEqual(await stateA(p0), a);
    assert.equal(p0.core.holds.head(), head);
    assert.equal(p0.core.outbox.size, outbox);
    assert.ok(k0.length > 0);
  });
});
