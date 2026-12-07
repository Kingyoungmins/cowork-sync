// F4-06's routed hold codes whose raise sites a4-holds did not own (ruling C4-12: a4-merge applies them): an apply's
// CS_READY_CANCELLED (apply.ts) reaches the onHoldCode listeners as {cs} (raiseReadyCancelled, as the publish ok
// update's does), publish's raiseHold codes (HOLD_MIRROR_REJECTED) reach them too (notifyHoldCode), and the daemon's
// routeHoldCode posts the engine's CS_GROUP_WAITING {paths, seats} to each live member seat (05-holds §1: "each open
// member seat's next hook"; holdSteps.ts raises {paths, seats}). The cells are a4-holds' RED file
// (f4/logs/holds/holdOps.codes.others.red.test.ts) with their titles renamed only. Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep } from '../../src/engine/apply.js';
import { captureStep, queueSignal } from '../../src/engine/csStep.js';
import { publishStep } from '../../src/engine/publish.js';
import { EventStore, routeHoldCode } from '../../src/claude/daemon/events.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import type { HoldCodeRaise } from '../../src/holds/incoming.js';
import { makeGuard, type HoldRecord } from '../../src/holds/record.js';
import type { Oid } from '../../src/git/oid.js';
import { writeWork, type CoreFixture, type PeerFixture } from '../helpers/coreFixture.js';
import { blob, P, pair, plantRecord, prepIt, withPeers } from '../helpers/holdOpsFixture.js';
import { t9 } from '../helpers/maskFixture.js';
import { buf, captureReady, lines, prep, withCores } from '../helpers/publishHelpers.js';
import { VirtualClock } from '../sim/vclock.js';
import { TraceRecorder } from '../sim/traceRecorder.js';

const T10 = { timeout: 10 * 60_000 };
const SA = 'a'.repeat(32);
const SB = 'b'.repeat(32);
const py = (name: string, tag = ''): string => lines(12, (i) => `${name}_${i} = ${i}${i === 4 ? tag : ''}`);

test('F4-06 apply: CS_READY_CANCELLED of an apply\'s TAKE_TIP displacement reaches the onHoldCode listeners as {cs}', T10, async () => {
  const FILES: Record<string, Buffer> = { 'README.md': buf('# f4-06\n'), 'd.py': buf(py('d')), 'e.py': buf(py('e')) };
  await withCores('f4-06-apply-cancel', { n: 2, files: FILES }, async (fx: CoreFixture) => {
    const p = fx.peers[0]!;
    const seen: HoldCodeRaise[] = [];
    p.core.onHoldCode((r) => { seen.push(r); });
    let tool = 0;
    for (const [seat, files] of [[SA, { 'd.py': py('d', ' # local'), 'e.py': py('e', ' # A') }], [SB, { 'e.py': py('e', ' # A and B') }]] as const) {
      for (const [path, text] of Object.entries(files)) await writeWork(p, path, text);
      queueSignal(p.core, { kind: 'effect', seat, agent: null, toolUseId: `toolu_${++tool}`, paths: Object.keys(files), turnOrigin: 'prompt' });
      await prep(p);
    }
    queueSignal(p.core, { kind: 'stop', seat: SA });
    queueSignal(p.core, { kind: 'stop', seat: SB });
    await captureStep(p.core, await prep(p, true));
    const t: PeerFixture = fx.peers[1]!;
    await writeWork(t, 'd.py', py('d', ' # team'));
    await prep(t);
    fx.advance(20_000);
    await captureReady(t, await prep(t, true));
    fx.advance(6_000);
    assert.equal((await publishStep(t.core, await prep(t))).outcome, 'landed');
    fx.advance(10_000);
    const r = await applyStep(p.core, await prep(p));
    assert.deepEqual(r.cancelled.sort(), [`${SA}/1`, `${SB}/1`], 'precondition');
    assert.deepEqual(seen.filter((x) => x.code === 'CS_READY_CANCELLED').map((x) => x.params['cs']).sort(), [`${SA}/1`, `${SB}/1`]);
  });
});

test('F4-06 publish raiseHold: HOLD_MIRROR_REJECTED reaches the onHoldCode listeners', T10, async () => {
  const ID = '01J9ZQ3V5W6X7Y8Z9A0B1C2D4A';
  const TAINT = t9([5, '||||||| cowork:base'], [6, '5'], [7, '>>>>>>> cowork:held']);
  await withPeers('f4-06-mirror-rejected', {}, async (fx) => {
    const p = fx.peers[0]!;
    const seen: HoldCodeRaise[] = [];
    p.core.onHoldCode((r) => { seen.push(r); });
    const it0 = await prepIt(p, { holdPaths: [P] });
    const a = it0.A.get(P)!.oid;
    const taint: Oid = await blob(p, TAINT);
    const rec: HoldRecord = {
      id: ID, rev: 1, owner: p.core.peerId, kind: 'PATCH', residence: 'ON_DISK', state: 'ACTIVE', offer: 'none', declines: 0,
      displaced_by: null, paths: [P], blobs: pair(a, taint), guards: [makeGuard('revert')], origin: 'daemon',
      cs_ids: [], peer_authors: [], local_only: false, age_anchor: { since_rev: 1, anchor_wall_ms: 0, mono_accum_ms: 0 }, proto: 1,
    };
    await plantRecord(p, rec);
    fx.advance(10_000);
    await publishStep(p.core, await prepIt(p, { forceFetch: true }));
    fx.advance(10_000);
    await publishStep(p.core, await prepIt(p, { forceFetch: true }));
    assert.equal(p.core.holdCode?.code, 'HOLD_MIRROR_REJECTED', 'precondition: status has it');
    assert.ok(seen.some((x) => x.code === 'HOLD_MIRROR_REJECTED' && x.params['hold_id'] === ID), `listeners: ${JSON.stringify(seen)}`);
  });
});

test('F4-06 routeHoldCode: the engine\'s CS_GROUP_WAITING raise {paths, seats} reaches every open member seat', () => {
  const store = new EventStore(new VirtualClock({ startMono: 0 }), { bytes: (n: number) => Uint8Array.from({ length: n }, (_, i) => i % 256) }, new TraceRecorder());
  const ctx = {
    events: store,
    seats: { seats: () => [{ seat_id: SA, activity: 'MID_TURN' }, { seat_id: SB, activity: 'MID_TURN' }], bySeatId: () => null },
    readSets: { fullReadSet: () => new Set<string>() },
    engine: { registry: () => new Map() },
  } as unknown as DaemonCtx;
  const posted = routeHoldCode({ code: 'CS_GROUP_WAITING', params: { paths: ['e.py'], seats: [SA, SB] } }, ctx);
  assert.equal(posted.length, 2, 'one post per open member seat (05 §1: each open member seat\'s next hook)');
});
