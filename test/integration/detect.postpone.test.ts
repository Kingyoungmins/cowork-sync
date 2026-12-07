// The postponed revert judgement of detect.ts G2 #7 across an apply and a restart (F4-05; 05-holds HLD-27, HLD-28, Algorithm D2,
// INV-HLD-NOREVERT; rulings R3-EF4-13, R3-EF4-21, R3-EF4-24). A materialized delta whose disk holds restore-marker rows is judged
// only once the rows are gone, from the base before the rows. That base used to live only in memory (ObservedWrites): an apply that
// moved the private-index entry of the path forgot it (R3-EF4-21), and a restart started empty, so the later delta was judged from the
// marker-bearing entry and a teammate row dropped inside the marker block made no `revert` record. Real git on file:// clones; never
// mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep } from '../../src/engine/apply.js';
import { revertStep } from '../../src/engine/detect.js';
import { restart } from '../../src/engine/restart.js';
import { hasRestoreMarkerRow } from '../../src/data/rows.js';
import { ABSENT, type Oid } from '../../src/git/oid.js';
import { blobAt, heldSide } from '../../src/holds/record.js';
import { KilledAt, setCrashHandler } from '../../src/ports/crashpoint.js';
import { writeWork, type CoreFixture, type PeerFixture } from '../helpers/coreFixture.js';
import { P, prepIt, withPeers } from '../helpers/holdOpsFixture.js';
import { t9 } from '../helpers/maskFixture.js';
import { buf } from '../helpers/publishHelpers.js';
import { restartCore } from '../helpers/startFixture.js';

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };

const TEAM8 = 'eight by team';
const TEAM1 = 'one by team';
/** The disk mid-resolution: a restore's marker block with the teammate's side (row 8, TEAM8) deleted (an autosave). */
const MID = '1\n2\n3\n4\n5\n6\n7\n<<<<<<< cowork:disk\n||||||| cowork:base\n8\n=======\nLOCAL held eight\n>>>>>>> cowork:held\n9\n';

/** The teammate's TEAM8 applied, then the mid-resolution save materialized: the judgement is postponed (no record). */
async function postponed(fx: CoreFixture, p: PeerFixture): Promise<void> {
  await fx.pushTeamChange({ [P]: buf(t9([8, TEAM8])) });
  fx.advance(10_000);
  const a1 = await applyStep(p.core, await prepIt(p, { forceFetch: true }));
  assert.ok(a1.written.includes(P), JSON.stringify(a1));
  await prepIt(p);
  fx.advance(1_500);
  assert.deepEqual(await revertStep(p.core, await prepIt(p, { materialize: true })), [], 'precondition: the apply is no delta');
  await writeWork(p, P, MID);
  await prepIt(p);
  fx.advance(1_500);
  assert.deepEqual(await revertStep(p.core, await prepIt(p, { materialize: true })), [], 'not judged while the rows are on the disk');
  assert.deepEqual(p.core.holds.nonTerminal().filter((r) => r.paths.includes(P)).map((r) => r.id), [], 'no record yet');
}

/** The human finishes the resolution (`final`: the rows gone, TEAM8 still dropped); the materialized delta's revert records. */
async function finish(fx: CoreFixture, p: PeerFixture, final: string): Promise<string[]> {
  await writeWork(p, P, final);
  await prepIt(p);
  fx.advance(2_500);
  await prepIt(p);
  fx.advance(1_500);
  return revertStep(p.core, await prepIt(p, { materialize: true }));
}

/** Exactly one revert record over P, with a marker-free H1 equal to `final`. */
async function oneRevert(p: PeerFixture, ids: readonly string[], final: string): Promise<void> {
  assert.equal(ids.length, 1, 'the teammate row dropped inside the marker block is a revert (INV-HLD-NOREVERT)');
  const r = p.core.holds.get(ids[0]!)!;
  assert.deepEqual([r.kind, r.guards.map((g) => g.name), r.local_only], ['PATCH', ['revert'], false]);
  const h1 = blobAt(heldSide(r), P);
  assert.ok(h1 !== undefined && h1 !== ABSENT);
  const bytes = await p.core.repo.readBlob(h1 as Oid);
  assert.equal(hasRestoreMarkerRow(bytes), false, 'a marker-free H1');
  assert.equal(bytes.toString('utf8'), final);
}

test('F4-05 (1): an apply that changes the path\'s private-index entry between the postponement and the marker removal keeps the postponed base: one revert record', T10, async () => {
  await withPeers('f4-postpone-apply', {}, async (fx) => {
    const p = fx.peers[0]!;
    await postponed(fx, p);
    // A teammate change of row 1 of the same path: the apply merges it into the marker-bearing disk and moves p's index entry.
    const before = (await p.core.repo.listIndex(p.core.path(`${p.core.refs.e}.index`))).get(P)?.oid;
    await fx.pushTeamChange({ [P]: buf(t9([1, TEAM1], [8, TEAM8])) });
    fx.advance(10_000);
    const a2 = await applyStep(p.core, await prepIt(p, { forceFetch: true }));
    assert.ok(a2.written.includes(P), `the apply wrote p: ${JSON.stringify(a2)}`);
    const after = (await p.core.repo.listIndex(p.core.path(`${p.core.refs.e}.index`))).get(P)?.oid;
    assert.notEqual(after, before, 'the apply moved p\'s private-index entry');
    const final = t9([1, TEAM1], [8, 'LOCAL held eight']);
    await oneRevert(p, await finish(fx, p, final), final);
  });
});

/** The revert records' H1 texts at P. */
async function heldTexts(p: PeerFixture, ids: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) {
    const h1 = blobAt(heldSide(p.core.holds.get(id)!), P);
    out.push(h1 === undefined || h1 === ABSENT ? String(h1) : (await p.core.repo.readBlob(h1 as Oid)).toString('utf8'));
  }
  return out;
}

// Fix round 1 (ROBUST review finding 1, R3-EF4-21): the postponed base B predates the apply. A stale editor buffer that saves B
// itself (or B with a teammate row the apply deleted) after the apply must not pass as an observed write of B, and the apply's own
// teammate change must still be judged (from the moved entry). Ported from the reviewer's probe postpone-apply-stale.test.mts.
test('F4-05 (1b): after an apply merged TEAM1 into the marker-bearing disk, a stale save of the pre-marker base itself drops TEAM1: a revert record holds the removal', T10, async () => {
  await withPeers('f4-postpone-apply-stale', {}, async (fx) => {
    const p = fx.peers[0]!;
    await postponed(fx, p);
    await fx.pushTeamChange({ [P]: buf(t9([1, TEAM1], [8, TEAM8])) });
    fx.advance(10_000);
    const a2 = await applyStep(p.core, await prepIt(p, { forceFetch: true }));
    assert.ok(a2.written.includes(P), `the apply wrote p: ${JSON.stringify(a2)}`);
    const final = t9([8, TEAM8]);   // the pre-marker base B: markers gone, TEAM1 (the apply's row) dropped
    const ids = await finish(fx, p, final);
    assert.equal(ids.length, 1, 'one revert record (INV-HLD-NOREVERT)');
    const texts = await heldTexts(p, ids);
    assert.ok(texts.includes(final), `the TEAM1 removal is held (H1 == the saved bytes): ${JSON.stringify(texts)}`);
    for (const t of texts) assert.equal(hasRestoreMarkerRow(buf(t)), false, 'a marker-free H1');
  });
});

test('F4-05 (1c): after an apply deleted a teammate-removed row while the marker rows remained, a stale save of the pre-marker base re-adds it: a revert record holds the re-add', T10, async () => {
  await withPeers('f4-postpone-apply-del', {}, async (fx) => {
    const p = fx.peers[0]!;
    await postponed(fx, p);
    // The teammate deletes row 3 ('3'); the apply merges the deletion into the marker-bearing disk.
    const tipText = '1\n2\n4\n5\n6\n7\neight by team\n9\n';
    await fx.pushTeamChange({ [P]: buf(tipText) });
    fx.advance(10_000);
    const a2 = await applyStep(p.core, await prepIt(p, { forceFetch: true }));
    assert.ok(a2.written.includes(P), `the apply wrote p: ${JSON.stringify(a2)}`);
    const final = t9([8, TEAM8]);   // the pre-marker base B: markers gone, row 3 back
    const ids = await finish(fx, p, final);
    assert.equal(ids.length, 1, 'one revert record (INV-HLD-NOREVERT: re-adding a row another writer removed)');
    const texts = await heldTexts(p, ids);
    assert.ok(texts.includes(final), `the re-add of row 3 is held (H1 == the saved bytes): ${JSON.stringify(texts)}`);
  });
});

// Fix round 2 (re-review N-1, Critical): a stale save that still carries the marker rows after the apply (the editor's pre-apply
// buffer autosaved mid-resolution) re-postpones the judgement; the delta it made (the moved entry -> the stale buffer: the apply's
// TEAM1 removed) must not be lost. The marker block's base rows ('8') are nobody's journaled addition, so nothing else taints p.
test('F4-05 (1d): after an apply merged TEAM1, a stale marker-bearing save (the pre-apply buffer) re-postpones; the resolution to the pre-marker base still holds the TEAM1 removal', T10, async () => {
  await withPeers('f4-postpone-stale-markers', {}, async (fx) => {
    const p = fx.peers[0]!;
    await postponed(fx, p);
    await fx.pushTeamChange({ [P]: buf(t9([1, TEAM1], [8, TEAM8])) });
    fx.advance(10_000);
    const a2 = await applyStep(p.core, await prepIt(p, { forceFetch: true }));
    assert.ok(a2.written.includes(P), `the apply wrote p: ${JSON.stringify(a2)}`);
    // The editor's buffer from before the apply autosaves: MID again (the markers stay, TEAM1 is gone).
    await writeWork(p, P, MID);
    await prepIt(p);
    fx.advance(1_500);
    assert.deepEqual(await revertStep(p.core, await prepIt(p, { materialize: true })), [], 'still postponed while the rows are on the disk');
    const final = t9([8, TEAM8]);   // the human keeps the team's row 8: the pre-marker base B, TEAM1 still dropped
    const ids = await finish(fx, p, final);
    assert.equal(ids.length, 1, 'one revert record (INV-HLD-NOREVERT: the apply\'s TEAM1 removal)');
    assert.deepEqual(await heldTexts(p, ids), [final], 'its H1 holds the TEAM1 removal (H1 == the saved bytes)');
  });
});

// Re-review M-1: both deltas of the late judgement taint (B -> next drops TEAM8, the moved entry -> next drops TEAM1): one record.
test('F4-05 (1e): when both the postponed base and the moved entry taint the same path, one revert record holds both removals', T10, async () => {
  await withPeers('f4-postpone-both', {}, async (fx) => {
    const p = fx.peers[0]!;
    await postponed(fx, p);
    await fx.pushTeamChange({ [P]: buf(t9([1, TEAM1], [8, TEAM8])) });
    fx.advance(10_000);
    const a2 = await applyStep(p.core, await prepIt(p, { forceFetch: true }));
    assert.ok(a2.written.includes(P), `the apply wrote p: ${JSON.stringify(a2)}`);
    const final = t9([8, 'LOCAL held eight']);   // TEAM8 dropped (vs B) and TEAM1 dropped (vs the moved entry)
    const ids = await finish(fx, p, final);
    assert.equal(ids.length, 1, 'one record per path');
    assert.deepEqual(await heldTexts(p, ids), [final]);
  });
});

test('F4-05 (2): a daemon restart between the postponement and the marker removal keeps the postponed base: one revert record', T10, async () => {
  await withPeers('f4-postpone-restart', {}, async (fx) => {
    const p = fx.peers[0]!;
    await postponed(fx, p);
    await restartCore(p);
    await restart(p.core);
    const final = t9([8, 'LOCAL held eight']);
    await oneRevert(p, await finish(fx, p, final), final);
  });
});

test('F4-05 (2b): a kill at apply.state in an apply between the postponement and the marker removal, then a restart: one revert record', T10, async () => {
  await withPeers('f4-postpone-kill', {}, async (fx) => {
    const p = fx.peers[0]!;
    await postponed(fx, p);
    await fx.pushTeamChange({ [P]: buf(t9([1, TEAM1], [8, TEAM8])) });
    fx.advance(10_000);
    const it = await prepIt(p, { forceFetch: true });
    let fired = false;
    setCrashHandler((name) => {
      if (name === 'apply.state' && !fired) {
        fired = true;
        throw new KilledAt(name);
      }
    });
    try {
      await assert.rejects(applyStep(p.core, it), (e: unknown) => e instanceof KilledAt);
    } finally {
      setCrashHandler(null);
    }
    assert.ok(fired, 'the kill fired');
    await restartCore(p);
    await restart(p.core);
    const final = t9([1, TEAM1], [8, 'LOCAL held eight']);
    await oneRevert(p, await finish(fx, p, final), final);
  });
});
