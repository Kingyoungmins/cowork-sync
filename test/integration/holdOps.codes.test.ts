// Hold codes reach the daemon's hold-code consumer (F4-06; 01-engine / Plan 5 A8-9: EngineCore.onHoldCode feeds routeHoldCode, A7-5,
// "the consumer of every Plan 3 hold-code raise"; 05-holds §1: CS_READY_CANCELLED "C yes, H —, each member seat's next hook"). A code
// raised through holdOps.raise, and CS_READY_CANCELLED where the engine cancels a ready pair (the restart decision), reach the
// onHoldCode listeners with the params routeHoldCode reads ({cs} for CS_READY_CANCELLED); their status and daemon-log writes stay as
// they were (CS_READY_CANCELLED stays out of status: no human text). Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep } from '../../src/engine/apply.js';
import { raise } from '../../src/engine/holdOps.js';
import type { HoldCodeRaise } from '../../src/holds/incoming.js';
import { KilledAt, setCrashHandler } from '../../src/ports/crashpoint.js';
import { buf, editAndCapture, lines, LogRecorder, prep, withCores } from '../helpers/publishHelpers.js';
import { restartCore, startOk } from '../helpers/startFixture.js';

const T10 = { timeout: 10 * 60_000 };
const BASE = lines(12, (i) => `row ${i}`);
const row = (text: string, i: number, value: string): string => {
  const rs = text.split('\n');
  rs[i - 1] = value;
  return rs.join('\n');
};
const FILES: Record<string, Buffer> = { 'README.md': buf('# hold codes fixture\n'), 'b.txt': buf(BASE), 'notes.md': buf('# Notes\n\nalpha\n') };

test('F4-06: a hold code raised through holdOps.raise reaches the onHoldCode listeners; its status and log writes are unchanged', T10, async () => {
  await withCores('holdcodes-raise', { n: 1, files: FILES }, async (fx) => {
    const p = fx.peers[0]!;
    const log = new LogRecorder();
    p.deps.log = log;
    const seen: HoldCodeRaise[] = [];
    p.core.onHoldCode((r) => { seen.push(r); });
    raise(p.core, 'HOLD_GONE', { hid: 'h-1', paths: ['a.txt', 'b.txt'] });
    assert.deepEqual(seen, [{ code: 'HOLD_GONE', params: { hid: 'h-1', paths: ['a.txt', 'b.txt'] } }], 'the listener saw the raise');
    assert.deepEqual(p.core.holdCode, { code: 'HOLD_GONE', params: { hid: 'h-1', paths: ['a.txt', 'b.txt'] } }, 'status as before');
    assert.deepEqual(log.lines.map((l) => [l.level, l.code, l.params]), [['info', 'HOLD_GONE', { hid: 'h-1', paths: 'a.txt,b.txt' }]], 'the log line as before');
  });
});

test('F4-06: CS_READY_CANCELLED at the restart decision (a TAKE_TIP displacement of a ready pair) reaches the onHoldCode listeners as {cs}; the log line keeps {cs_id}; status is not set', T10, async () => {
  await withCores('holdcodes-ready-cancelled', { n: 1, files: FILES }, async (fx) => {
    const p = fx.peers[0]!;
    const { pair: notes } = await editAndCapture(fx, p, { 'notes.md': '# Notes\n\nalpha\nlocal line\n' });
    fx.advance(1_000);
    const { pair: same } = await editAndCapture(fx, p, { 'b.txt': row(BASE, 6, 'row 6 local') });
    await fx.pushTeamChange({ 'notes.md': buf('# Notes\n\nalpha\nteam line\n'), 'b.txt': buf(row(BASE, 6, 'row 6 team')) });
    fx.advance(10_000);
    const it = await prep(p);
    setCrashHandler((name) => {
      if (name === 'apply.group.phase2') throw new KilledAt(name);
    });
    try {
      await assert.rejects(applyStep(p.core, it), (e: unknown) => e instanceof KilledAt);
    } finally {
      setCrashHandler(null);
    }
    await restartCore(p);
    const log = new LogRecorder();
    p.deps.log = log;
    const seen: HoldCodeRaise[] = [];
    p.core.onHoldCode((r) => { seen.push(r); });
    const r = await startOk(p, 'restart');
    assert.equal(r.restart?.intent, 'apply');
    assert.deepEqual(p.core.cs.ready().map((x) => x.csId), [notes.csId], 'precondition: the TAKE_TIP pair is cancelled');
    assert.ok(log.lines.some((l) => l.code === 'CS_READY_CANCELLED' && l.params['cs_id'] === same.csId), 'the log line keeps {cs_id}');
    const cancelled = seen.filter((x) => x.code === 'CS_READY_CANCELLED');
    assert.deepEqual(cancelled, [{ code: 'CS_READY_CANCELLED', params: { cs: same.csId } }], 'the listener saw CS_READY_CANCELLED {cs}');
    assert.notEqual(p.core.holdCode?.code, 'CS_READY_CANCELLED', 'no status code (05 §1: H —)');
  });
});
