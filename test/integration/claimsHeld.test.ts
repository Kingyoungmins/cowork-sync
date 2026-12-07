// The claims_held integration test (Plan 4 Task 13; plan 2611–2630; R4-53, ENG-57's claims row, the plan's
// M15 sketch): a peer's seat bookkeeping and typed claim drafts (join + seat_start + claim, and a typed
// release — test/helpers/claimBoard.ts, Task 14's EMIT stand-in) land through its real board-only publish,
// the fold holds the records, and status.json's `claims_held` counts this peer's HELD records — one per held
// claim, dropping by one on release{explicit}. The reader peer holds none of them (the count is by holder),
// while it sees the foreign records as HELD in its own fold. Git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { claimsHeld } from '../../src/engine/labelStep.js';
import type { PeerFixture } from '../helpers/coreFixture.js';
import { makeEngines } from '../helpers/engineFixture.js';
import { buf } from '../helpers/publishHelpers.js';
import { landClaim, landRelease } from '../helpers/claimBoard.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import type { PeerId } from '../../src/board/ids.js';
import { initialFoldState, type ClaimRec } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import { computeStatus, type StatusInputs } from '../../src/engine/status.js';

const T = { timeout: 10 * 60_000 };
const P = 'src/mod.py';
/** rows: alpha 1–2, blank 3, beta 4–6. */
const PY = (): Buffer => Buffer.from(['def alpha():', '    return 1', '', 'def beta(x):', '    y = x + 1', '    return y', ''].join('\n'), 'utf8');
const ALPHA: ClaimLabel = { kind: 'function', qualname: 'alpha', simple: 'alpha', type: '', disc: '' };
const BETA: ClaimLabel = { kind: 'function', qualname: 'beta', simple: 'beta', type: '', disc: '' };

const statusOf = async (p: PeerFixture): Promise<{ claims_held: number }> =>
  JSON.parse(await readFile(join(p.core.deps.paths.coworkDir, 'status.json'), 'utf8')) as { claims_held: number };

test('claimsHeld counts this peer\'s HELD claims only (R4-53, OQ-34, 3Q-10, R1-099a, 2X-27; plan :2666, F4-74)', () => {
  const P0 = '02222222222222222222222222222222' as PeerId;
  const P1 = '03333333333333333333333333333333' as PeerId;
  const state = initialFoldState(genesisProtocol(12, 'rs-1'));
  const rec = (peer: PeerId, seat: string, st: ClaimRec['state']): ClaimRec => ({
    path: P, anchor: 'a'.repeat(40), base_blob: 'b'.repeat(40), ranges: [[1, 2]], tombstones: [], granularity: 'symbol', label: ALPHA,
    regionSpec: 'rs-1', cs_id: `${seat}/1`, holder: { peer, epoch: 'e'.repeat(32), seat, agent: 'main' }, op_id: `${peer}/${'e'.repeat(32)}/1`, state: st,
  });
  const ids = 'abcdefghijklmnop';
  let n = 0;
  const put = (r: ClaimRec): void => { state.claims[`k${ids.slice(n, n + 1)}${'a'.repeat(14)}`] = r; n += 1; };
  // p0 HELD x3 (seats s1, s2 and human), STALE x1, RELEASED x1; p1 HELD x2.
  put(rec(P0, 's1', 'HELD')); put(rec(P0, 's2', 'HELD')); put(rec(P0, 'human', 'HELD'));
  put(rec(P0, 's1', 'STALE')); put({ ...rec(P0, 's2', 'RELEASED'), release_reason: 'explicit' } as ClaimRec);
  put(rec(P1, 't1', 'HELD')); put(rec(P1, 't1', 'HELD'));
  // Two TENTATIVE drafts of p0 live only in its store: claimsHeld reads the fold, never the store.
  assert.equal(claimsHeld(state, P0), 3);
  assert.equal(claimsHeld(state, P1), 2);
  assert.equal(claimsHeld(null, P0), 0);
  // A Plan 2 StatusInputs literal without the optional claimsHeld key writes claims_held 0 (A-14).
  const literal: StatusInputs = {
    refused: null, down: null, freeze: [], offline: null, nonretryable: null, version: null,
    notConverged: [], pendingOlderThan60s: false, throttle: null, branchRewritten: null, lastEvent: null,
    counts: { csReady: 0, csOpen: 0, holdsActive: 0, holdsLocalOnly: 0, incoming: 0 },
    branch: 'main', peerId: P0, pluginVersion: '0.0.0', heartbeatMs: 0, loopPeriodMs: 2_500, lastFetchAgeMs: 0, lastPushAgeMs: null,
    diverged: null, noChecksConfigured: false, holdCode: null,
  };
  assert.equal(computeStatus(literal).claims_held, 0);
  assert.equal(computeStatus({ ...literal, claimsHeld: claimsHeld(state, P0) }).claims_held, 3);
});

test('status.json counts this peer\'s HELD claims and drops one on release{explicit} (R4-53)', T, async () => {
  const fx = await makeEngines('claims-held-status', { n: 2, files: { [P]: PY() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    const k1 = await landClaim(fx, 0, { seat: 'w1', path: P, ranges: [[1, 2]], label: ALPHA });
    const k2 = await landClaim(fx, 0, { seat: 'w2', path: P, ranges: [[4, 6]], label: BETA });
    await fx.rounds(2);   // each peer folds the landed records into its leased fold
    const fold0 = p0.core.leasedFold?.state;
    assert.ok(fold0 !== undefined, 'the writer has a leased fold');
    assert.equal(fold0.claims[k1]!.state, 'HELD');
    assert.equal(fold0.claims[k2]!.state, 'HELD');
    assert.equal(claimsHeld(fold0, p0.core.peerId), 2, 'two HELD claims of this peer');
    assert.equal((await statusOf(p0)).claims_held, 2, 'status.json counts both');
    assert.equal(claimsHeld(p1.core.leasedFold?.state ?? null, p1.core.peerId), 0, 'the reader holds none');
    assert.equal(p1.core.leasedFold?.state.claims[k1]!.state, 'HELD', 'the reader sees the foreign record');
    await landRelease(fx, 0, [k2], 'explicit');
    await fx.rounds(2);
    assert.equal(claimsHeld(p0.core.leasedFold!.state, p0.core.peerId), 1, 'one claim left held');
    assert.equal((await statusOf(p0)).claims_held, 1, 'the release dropped one');
    assert.equal(p0.core.leasedFold!.state.claims[k2]!.state, 'RELEASED');
    assert.equal(p0.core.leasedFold!.state.claims[k2]!.release_reason, 'explicit');
  } finally { await fx.cleanup(); }
});
