// Plan 5 Task 10: gate row 3 in a wake-originated turn (CCI-38 hook points, R1-906 slot, R2-C9 gate half, BL3-11 gate half, R5-05, A10-5):
// the frame predicts first and hands the prediction and the user.json mode to WakeScopePort.gateEdit; a human-origin turn never asks it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEdit } from '../../src/claude/daemon/gate.js';
import { plan5WakeScope, type WakeScopePort } from '../../src/claude/daemon/wakeScope.js';
import { gateCtx, editReq, gateSeat, SEAT } from '../helpers/gateCtx.js';
import type { PredictResultCopy } from '../../src/claude/daemon/claudeDaemon.js';

const noExtend = (): boolean => false;

function spyScope(answer: (mode: 'allow' | 'deny') => 'allow' | { deny: 'allow' | 'deny' }): { port: WakeScopePort; calls: Array<{ seatId: string; path: string; p: PredictResultCopy | null; mode: string }> } {
  const calls: Array<{ seatId: string; path: string; p: PredictResultCopy | null; mode: string }> = [];
  return { calls, port: { ...plan5WakeScope, gateEdit: (seatId, path, p, mode) => { calls.push({ seatId, path, p, mode }); return answer(mode); } } };
}

test('row 3: a wake-turn edit consults WakeScopePort with the prediction and the user.json mode', async () => {
  // plan5WakeScope itself: allow → evaluation continues (G2); deny → G1 WAKE_TURN {mode: 'deny', path}.
  for (const [mode, want] of [['allow', { g: 'G2' }], ['deny', { g: 'G1', code: 'WAKE_TURN', params: { mode: 'deny', path: 'src/a.ts' } }]] as const) {
    const d = gateCtx();
    d.set.turnEdits(mode);
    d.set.file('src/a.ts', 'x\n');
    const o = await evaluateEdit(editReq('src/a.ts', { seat: gateSeat({ origin: 'wake' }) }), d.ctx, noExtend);
    assert.deepEqual(o.g === 'G1' ? { g: o.g, code: o.code, params: o.params } : { g: o.g }, want, mode);
    assert.equal(d.predicts.length, 1, 'the prediction is computed once (before row 3) and reused at row 9');
    assert.equal(d.predicts[0]?.turn.origin, 'wake');
    if (o.g === 'G1') assert.equal(d.calls.filter((c) => c.m === 'reads.unhold').length, 1, 'the deny returns the held read');
  }
  // The frame hands the prediction it computed first.
  const d = gateCtx();
  d.set.file('src/a.ts', 'x\n');
  d.set.predict({ status: 'located', diskLines: [[1, 1]] });
  const s = spyScope(() => ({ deny: 'allow' }));
  d.set.wakeScope(s.port);
  const o = await evaluateEdit(editReq('src/a.ts', { seat: gateSeat({ origin: 'wake' }) }), d.ctx, noExtend);
  assert.deepEqual(o.g === 'G1' ? [o.code, o.params] : null, ['WAKE_TURN', { mode: 'allow', path: 'src/a.ts' }], 'a scripted {deny: allow} is WAKE_TURN in mode allow');
  assert.equal(s.calls.length, 1);
  assert.deepEqual({ ...s.calls[0], p: s.calls[0]!.p?.status }, { seatId: SEAT, path: 'src/a.ts', p: 'located', mode: 'allow' });
  assert.equal(d.leases.stateSizes().inflights, 0);
  // Row 3 comes after rows 1–2 and before row 4.
  const r4 = gateCtx();
  r4.set.wakeScope(spyScope(() => 'allow').port);
  const o4 = await evaluateEdit(editReq('.git/x', { seat: gateSeat({ origin: 'wake' }) }), r4.ctx, noExtend);
  assert.equal(o4.g === 'G1' ? o4.code : null, 'STATE_FILE');
  const r1 = gateCtx();
  const s1 = spyScope(() => ({ deny: 'deny' }));
  r1.set.wakeScope(s1.port);
  const o1 = await evaluateEdit(editReq('src/a.ts', { seat: gateSeat({ origin: 'wake', ccVersion: '2.1.1' }) }), r1.ctx, noExtend);
  assert.equal(o1.g === 'G1' ? o1.code : null, 'CC_TOO_OLD');
  assert.equal(s1.calls.length, 0);
  // A human-origin turn never calls gateEdit.
  for (const origin of ['human', null] as const) {
    const h = gateCtx();
    const sh = spyScope(() => ({ deny: 'deny' }));
    h.set.wakeScope(sh.port);
    const oh = await evaluateEdit(editReq('src/a.ts', { seat: gateSeat({ origin }) }), h.ctx, noExtend);
    assert.equal(oh.g, 'G2');
    assert.equal(sh.calls.length, 0, `origin ${String(origin)}`);
  }
});
