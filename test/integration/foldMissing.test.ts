// A missing fold object ends the iteration and the next fetch retries (Plan 4 Task 8; plan :2260, contract
// addition 7; R4-76, X-30, X-31; 04-regions §6 "the fold does not guess"). Real engines on real clones of one
// bare remote; git is never mocked. Peer 1 lands two claims of different seats on one path (disjoint ranges), so
// folding the second one pairs it with the first and the resolver reads the path's blob (one readBlobs per board
// commit, R4-26). Peer 0 folds the first claim, then the test deletes, in peer 0's clone, the loose object of that
// blob: git never resends an object reachable from a ref the client already has, so the next fetch does not bring
// it back. Peer 0's iteration must end `fold_object_missing` — no INCIDENT, no apply, no publish, the fold and the
// leased fold unchanged — with the status cause and one FOLD_OBJECT_MISSING log record only once the miss is older
// than 60 s, at most one record per 10 min, and the fold must proceed once the object is back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdir, readFile, rename, rm, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { PeerFixture } from '../helpers/coreFixture.js';
import { logOf, makeEngines } from '../helpers/engineFixture.js';
import { landClaim } from '../helpers/claimBoard.js';
import { remoteLiveCode, treeOf } from '../helpers/publishHelpers.js';

const T = { timeout: 20 * 60_000 };
const P = 'src/mod.py';
/** rows: alpha 1–2, blank 3, beta 4–6. */
const PY = (): Buffer => Buffer.from(['def alpha():', '    return 1', '', 'def beta(x):', '    y = x + 1', '    return y', '# fold-missing fixture', ''].join('\n'), 'utf8');

interface StatusShape { state: string; freeze_reasons: string[]; message_code: string | null; message_params: Record<string, unknown> }
const statusOf = async (p: PeerFixture): Promise<StatusShape> =>
  JSON.parse(await readFile(join(p.core.deps.paths.coworkDir, 'status.json'), 'utf8')) as StatusShape;
const missingLogs = (p: PeerFixture): number => logOf(p).lines.filter((l) => l.code === 'FOLD_OBJECT_MISSING').length;
const causeOf = (s: StatusShape): unknown => s.message_params['cause'];

/**
 * Makes every object of the clone loose (test-only; between iterations, no git process running): each pack is moved
 * out of objects/pack and fed to `git unpack-objects`, which writes the objects the repository then lacks. A fetch
 * stores what it receives as a pack, so the blob the test deletes must first become a loose file of its own.
 */
async function explodePacks(gitDir: string): Promise<void> {
  const packDir = join(gitDir, 'objects', 'pack');
  const out = join(gitDir, 'fold-missing-packs');
  await mkdir(out, { recursive: true });
  for (const f of (await readdir(packDir)).filter((x) => x.endsWith('.pack'))) {
    const base = f.slice(0, -'.pack'.length);
    const bytes = await readFile(join(packDir, f));
    for (const name of await readdir(packDir)) if (name.startsWith(`${base}.`)) await rename(join(packDir, name), join(out, name));
    execFileSync('git', [`--git-dir=${gitDir}`, 'unpack-objects', '-q'], { input: bytes });
  }
}

test('a missing fold object ends the iteration and the next fetch retries (plan :2260, contract addition 7, R4-76, X-31)', T, async () => {
  const fx = await makeEngines('fold-missing', { n: 2 });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    // The claimed file arrives by a teammate's push: peer 0 fetches its few objects unpacked (git's unpackLimit), so the
    // blob is a loose object the test can delete (a blob of the cloned history sits in a pack).
    await fx.pushTeamChange({ [P]: PY() });
    await fx.rounds(2);
    const k1 = await landClaim(fx, 1, { seat: 'w1', path: P, ranges: [[1, 2]] });
    await fx.rounds(2);   // peer 0 holds (fetched and applied) the live commit and folds k1 HELD
    assert.equal(p0.core.leasedFold?.state.claims[k1]?.state, 'HELD', 'peer 0 folded the first claim');
    const live = await remoteLiveCode(fx, p1);
    const blob = (await treeOf(p0, live)).get(P)?.oid;
    assert.ok(blob !== undefined, 'the live commit holds the claimed path');
    // The loose object of the claimed path's blob in peer 0's clone.
    const loose = join(p0.core.deps.paths.gitDir, 'objects', blob.slice(0, 2), blob.slice(2));
    await explodePacks(p0.core.deps.paths.gitDir);
    const bytes = await readFile(loose).catch(() => null);
    assert.ok(bytes !== null, `the blob ${blob} is a loose object in peer 0's clone`);
    await rm(loose);
    assert.equal(await p0.core.repo.hasObject(blob, 'blob'), false, 'the object is gone from peer 0');

    // Peer 1 lands a board-only claim op anchored at the same live code; it pairs with k1 (another seat, same path).
    const k2 = await landClaim(fx, 1, { seat: 'w2', path: P, ranges: [[4, 6]] });
    const leasedBefore = p0.core.leasedFold;
    const foldBefore = p0.core.view!.fold;
    assert.ok(foldBefore !== null, 'peer 0 has a persisted fold');
    const heightBefore = foldBefore.height;
    const pushesBefore = p0.core.pushAttempts;
    const applyBefore = p0.core.lastApplyMono;
    const skippedBefore = logOf(p0).lines.filter((l) => l.code === 'ITERATION_SKIPPED').length;

    fx.advance(2_500);
    await p0.engine.iterate();   // resolves: the miss never ends iterate()
    assert.equal(p0.core.foldMissing?.oid, blob, 'core.foldMissing names the missing blob');
    const firstSince = p0.core.foldMissing!.sinceMono;
    assert.equal(p0.core.leasedFold, leasedBefore, 'core.leasedFold unchanged');
    assert.equal(p0.core.view!.fold?.height, heightBefore, 'the persisted fold unchanged');
    assert.equal(p0.core.view!.fold?.claims[k2], undefined, 'the claim is not folded');
    assert.equal(p0.core.pushAttempts, pushesBefore, 'no publish in that iteration');
    assert.equal(p0.core.lastApplyMono, applyBefore, 'no apply in that iteration');
    assert.ok(!p0.core.view!.meta.freeze_reasons.includes('INCIDENT'), 'no INCIDENT is entered');
    const skipped = logOf(p0).lines.filter((l) => l.code === 'ITERATION_SKIPPED');
    assert.equal(skipped.length, skippedBefore + 1, 'one ITERATION_SKIPPED line');
    assert.equal(skipped[skipped.length - 1]!.params['why'], 'fold_object_missing');
    assert.equal(missingLogs(p0), 0, 'no FOLD_OBJECT_MISSING while the miss is younger than 60 s');
    assert.notEqual(causeOf(await statusOf(p0)), 'fold_object_missing', 'no status cause while young');
    // Fix round 1 (ROBUST I-1, SPEC I-1): an iteration inside the fetch spacing (its fetch deferred) folds nothing new and
    // must not end the miss; a hold verb during the miss is refused HOLD_FROZEN, never a throw (SPEC M-1).
    fx.advance(1_000);
    await p0.engine.iterate();
    assert.equal(p0.core.foldMissing?.sinceMono, firstSince, "a deferred fetch keeps the first miss's anchor");
    const verb = await fx.resolve(0, '01HQZZZZZZZZZZZZZZZZZZZZZR', 'discard');
    assert.deepEqual([verb.kind, (verb as { code?: string }).code], ['refused', 'HOLD_FROZEN'], 'a hold verb during the miss is HOLD_FROZEN');
    assert.equal(p0.core.foldMissing?.sinceMono, firstSince, "the verb's own iteration keeps the anchor");

    fx.advance(29_000);
    await p0.engine.iterate();
    assert.equal(p0.core.foldMissing?.sinceMono, firstSince, 'the first miss keeps its anchor');
    assert.equal(missingLogs(p0), 0, 'still young at 32.5 s');
    assert.notEqual(causeOf(await statusOf(p0)), 'fold_object_missing');

    fx.advance(32_500);   // 62.5 s after the first miss (older than 60 s)
    await p0.engine.iterate();
    const s60 = await statusOf(p0);
    assert.equal(s60.state, 'degraded', 'degraded after 60 s');
    assert.equal(s60.message_code, 'NOT_CONVERGED');
    assert.equal(causeOf(s60), 'fold_object_missing', 'not_converged cause fold_object_missing');
    assert.ok(!s60.freeze_reasons.includes('INCIDENT'), 'no INCIDENT after 60 s');
    assert.equal(missingLogs(p0), 1, 'one FOLD_OBJECT_MISSING record');
    assert.equal(logOf(p0).lines.find((l) => l.code === 'FOLD_OBJECT_MISSING')!.params['oid'], blob);
    assert.ok(!logOf(p0).lines.some((l) => l.code === 'LOST_STATE'), 'no LOST_STATE');

    fx.advance(300_000);
    await p0.engine.iterate();
    assert.equal(missingLogs(p0), 1, 'no second record before 10 min');
    fx.advance(300_000);   // 600,000 ms after the first record
    await p0.engine.iterate();
    assert.equal(missingLogs(p0), 2, 'a second record once 600,000 ms have passed');
    assert.ok(!(await statusOf(p0)).freeze_reasons.includes('INCIDENT'));

    // The object is back: the next iteration folds the claim HELD and the cause leaves status.json.
    await mkdir(join(p0.core.deps.paths.gitDir, 'objects', blob.slice(0, 2)), { recursive: true });
    await writeFile(loose, bytes);
    fx.advance(2_500);
    await p0.engine.iterate();
    assert.equal(p0.core.leasedFold?.state.claims[k2]?.state, 'HELD', 'the claim folds HELD after the restore');
    assert.equal(p0.core.foldMissing, null, 'core.foldMissing is cleared');
    assert.notEqual(causeOf(await statusOf(p0)), 'fold_object_missing', 'the cause leaves status.json');
    await fx.rounds(1);   // the run continues
    assert.equal(p0.core.leasedFold?.state.claims[k2]?.state, 'HELD');
  } finally { await fx.cleanup(); }
});
