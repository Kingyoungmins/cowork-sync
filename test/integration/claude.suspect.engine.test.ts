// test/integration/claude.suspect.engine.test.ts — Plan 5 Task 11: row 12 over the real engine (06 test 13, TC-CCI-04, CCI-17,
// R1-406, BL2-07 (a)). The gate's SUSPECT refresh waits on Engine.freshFetch through EngineView: a fetch that started after the request
// and its fold continue the evaluation (G2 here); with the remote away the 5 s wait ends in SUSPECT_LOST.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { seatHarness } from '../helpers/seatHarness.js';
import { noRegions } from '../../src/claude/daemon/regions.js';
import type { ClaimViewCopy, PredictResultCopy, RegionsPort } from '../../src/claude/daemon/claudeDaemon.js';

const T10 = { timeout: 10 * 60_000 };
const C5 = 'cccccccccccccccc';
const PATH = 'src/s.txt';

test('SUSPECT over the real engine: a fresh fetch continues at row 13 (G2); the remote away → SUSPECT_LOST after 5 s', T10, async () => {
  let seatId = '';
  let predicts = 0;
  const regions: RegionsPort = {
    ...noRegions,
    claimView: (): ClaimViewCopy => ({ tip: '1'.repeat(40) as ClaimViewCopy['tip'], claims: [{
      claimId: C5, path: PATH, holder: { peer: h.engines.peers[0]!.core.peerId, seat: seatId, epoch: 'e1', agent: '' }, granularity: 'block',
      label: { kind: 'block', qualname: 'b', simple: 'b', type: '', disc: '' }, regionSpec: 'b', csId: 'cs1',
      source: { kind: 'folded', anchor: '0'.repeat(40), anchorBlob: null, ranges: [[1, 3]], tombstones: [] }, order: { tier: 0, a: 1, b: 1 }, grant: null, reservedForReq: null }] }),
    predict: async (): Promise<PredictResultCopy> => { predicts += 1; return { status: 'located', diskLines: [[2, 2]], hunksInBase: [], touches: [], moved: null, fallbackUsed: false,
      ownTouches: [{ claimId: C5, suspect: true, granted: false }], ownContained: false }; },
  };
  const h = await seatHarness({ peers: 1, bindings: { regions }, files: { [PATH]: Buffer.from('a\nb\nc\n', 'utf8') } });
  try {
    await h.engines.startAll();
    await h.engines.rounds(2);
    const peer = h.engines.peers[0]!;
    // Fix round 2 (item 1): the gate's row-12 refresh is counted where it asks the engine (EngineView calls Engine.freshFetch at run time).
    // A suspect PC predicts once early for the extend and again after row 8, so the predict count before the refresh is 1 or 2.
    let asked = 0;
    const freshFetch = peer.engine.freshFetch.bind(peer.engine);
    peer.engine.freshFetch = (signal?: AbortSignal) => { asked += 1; return freshFetch(signal); };
    // The hook's deadline runs on the harness clock (fix round 1): the cell's clock moves decide the 1.5 s / 7 s budget, not this machine's
    // real time (one real engine iteration can take tens of seconds on a loaded PC).
    const seat = h.fakeSeat(0, { hookClock: 'harness' });
    await seat.hello();
    await seat.hook('SessionStart', { source: 'startup', session_id: 'a1' });
    seatId = seat.seatId() ?? '';
    const edit = (id: string) => seat.hook('PreToolUse', { tool_name: 'Edit', tool_use_id: id, tool_input: { old_string: 'b\n', new_string: 'B\n', file_path: join(peer.clone.dir, 'src', 's.txt') } });
    // Fresh: the hook waits on freshFetch; the engine's next iteration fetches and folds (no clock move: the 5 s wait cannot expire).
    let settled1 = false;
    const t1 = Date.now();
    const r1 = edit('s1').finally(() => { settled1 = true; });
    // The iterations must start after the gate asked for the fresh fetch (row 12 follows row 9's predict).
    for (let i = 0; i < 400 && asked === 0 && !settled1; i++) await new Promise<void>((r) => { setTimeout(r, 10); });
    const beforeRefresh = predicts;
    let its = 0;
    for (; its < 6 && !settled1; its++) await peer.engine.iterate();
    const o1 = await r1;
    assert.equal(o1.exit, 0, `still held after the fresh fold: continues at row 13 → G2 (got: ${o1.stderr}${o1.reply?.text ?? ''}; `
      + `${Date.now() - t1} ms real, ${its} iterations, ${predicts} predicts)`);
    assert.equal(predicts, beforeRefresh + 1, 'one fresh predict after the refresh');
    // The remote away: no fetch completes; the 5 s wait ends in SUSPECT_LOST.
    const away = `${h.engines.remote.dir}.away`;
    await rename(h.engines.remote.dir, away);
    try {
      // The daemon's 5 s wait is on the harness clock: advance it in small steps (no iteration: the remote is away), quickly in real time.
      let settled2 = false;
      const a0 = asked;
      const r2 = edit('s2').finally(() => { settled2 = true; });
      // The extend is sent by the time row 12 asks for the fresh fetch: no clock move before it (the 1.5 s pre-extend budget).
      for (let i = 0; i < 2_000 && asked === a0 && !settled2; i++) await new Promise<void>((r) => { setTimeout(r, 10); });
      await new Promise<void>((r) => { setTimeout(r, 50); });   // the extend frame reaches the hook before the clock moves
      // Just past the 5 s wait, then no further move: the hook's 7 s budget is not spent while the daemon's reply is under way in real time.
      for (let i = 0; i < 21 && !settled2; i++) {
        await h.advance(250);
        await new Promise<void>((r) => { setTimeout(r, 20); });
      }
      const o2 = await r2;
      const text2 = `${o2.stderr}${o2.reply?.text ?? ''}`;
      assert.equal(o2.exit, 2, text2);
      assert.ok(text2.includes('SUSPECT_LOST'), `G1 SUSPECT_LOST (got: ${text2})`);
    } finally {
      await rename(away, h.engines.remote.dir);
    }
  } finally {
    await h.cleanup();
  }
});
