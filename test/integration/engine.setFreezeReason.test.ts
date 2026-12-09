// Plan 5 Task 9: Engine.setFreezeReason — FREEZE NOHOOKS set or lifted by one state transition with one queued
// freeze/unfreeze event (XP-01, BL2-10, glossary §8, the R-27 pattern of setEpochFreeze). Real git against a file://
// bare remote; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { StatusJson } from '../../src/engine/status.js';
import type { Oid } from '../../src/git/oid.js';
import { writeWork, type PeerFixture } from '../helpers/coreFixture.js';
import { countCalls, remoteBoardTip, storedText, withEngines } from '../helpers/engineFixture.js';
import { liveOf } from '../helpers/incidentFixture.js';
import { buf } from '../helpers/publishHelpers.js';

async function statusOf(p: PeerFixture): Promise<StatusJson> {
  return JSON.parse((await readFile(join(p.deps.paths.coworkDir, 'status.json'))).toString('utf8')) as StatusJson;
}

type EventDraft = { type: string; kind?: string; reason_code?: string };
const eventsOf = (p: PeerFixture): EventDraft[] =>
  (p.core.outbox.drafts() as unknown as EventDraft[]).filter((d) => d.type === 'event' && (d.kind === 'freeze' || d.kind === 'unfreeze'));

test('setFreezeReason makes one state transition and queues one freeze event; a repeat is a no-op', async () => {
  await withEngines('set-freeze-reason', { n: 2 }, async (fx) => {
    await fx.startAll();
    await fx.rounds(3);
    const p = fx.peers[1]!;
    const commits = countCalls(p.core, 'commit');
    await p.engine.setFreezeReason('NOHOOKS', true, 'x');
    assert.equal(commits.n, 1, 'one CAS');
    assert.deepEqual(p.core.view!.meta.freeze_reasons, ['NOHOOKS']);
    assert.deepEqual(eventsOf(p).map((e) => [e.kind, e.reason_code]), [['freeze', 'NOHOOKS']], 'one queued freeze event');
    let s = await statusOf(p);
    assert.deepEqual([s.state, s.freeze_reasons], ['frozen', ['NOHOOKS']]);

    // A repeat: no CAS, no op.
    await p.engine.setFreezeReason('NOHOOKS', true, 'x');
    assert.equal(commits.n, 1, 'no second CAS');
    assert.equal(eventsOf(p).length <= 1, true, 'no second op');

    // While frozen: no code publish, no daemon-initiated working-tree write; fetch and fold continue; a seat_start
    // waits in the outbox while the freeze event leaves board-only.
    const team = await fx.pushTeamChange({ 'team.txt': buf('team\n') });
    await writeWork(p, 'local.txt', 'local\n');
    p.core.outbox.add({ type: 'seat_start', seat_id: '5ea70000000000000000000000000001', permission_mode: 'default' });
    const liveBefore = team.live;
    const fetches = countCalls(p.core.fetcher, 'fetch');
    for (let i = 0; i < 12; i++) { fx.advance(2_500); await p.engine.iterate(); }
    fetches.restore();
    assert.deepEqual(p.core.view!.meta.freeze_reasons, ['NOHOOKS']);
    assert.equal(await storedText(p, 'team.txt'), null, 'no daemon-initiated working-tree write');
    assert.equal(await liveOf(p, (await remoteBoardTip(fx)) as Oid), liveBefore, 'no code publish');
    assert.ok(fetches.n > 0, 'fetch and fold continue');
    assert.ok((p.core.outbox.drafts() as unknown as EventDraft[]).some((d) => d.type === 'seat_start'), 'seat_start waits in the outbox');
    assert.equal(eventsOf(p).length, 0, 'the freeze event left board-only');

    // Lifted: one CAS, freeze_reasons [], one unfreeze event.
    const before = commits.n;
    await p.engine.setFreezeReason('NOHOOKS', false, 'x');
    assert.equal(commits.n, before + 1, 'one CAS to lift');
    assert.deepEqual(p.core.view!.meta.freeze_reasons, []);
    assert.deepEqual(eventsOf(p).map((e) => [e.kind, e.reason_code]), [['unfreeze', 'NOHOOKS']]);
    s = await statusOf(p);
    assert.deepEqual(s.freeze_reasons, []);
    commits.restore();
  });
});
