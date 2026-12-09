// Plan 5 Task 10 fix round 1 (item 10): runHookSteps, the step loop of server.ts's processHook. The work gate.edit queues on
// HookRequest.afterReply (the pre-image settle) runs after the reply, and also when a later PreToolUse step throws (the caller then
// fails closed). The later step is the real transition.deliver (gate.js loads it), made to throw through its ctx.transitions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../src/claude/daemon/gate.js';
import { runHookSteps } from '../../src/claude/daemon/pipeline.js';
import { gateCtx, gateSeat } from '../helpers/gateCtx.js';
import type { DaemonCtx, HookRequest, ReplyDraft } from '../../src/claude/daemon/ctx.js';
import type { HookFrame } from '../../src/claude/wire/frames.js';

const frame: HookFrame = {
  t: 'hook', event: 'PreToolUse',
  h: { seat_key: 'k', claude_pid: 1, session_id: 's1', prompt_id: 'p1', agent_id: null, agent_type: null, permission_mode: 'default', repo_root: '/repo', plugin_version: '0.6.1', hook_proto: 3 },
  payload: { event: 'PreToolUse', gating: 'edit', tool_name: 'Edit', tool_use_id: 'tu-1', path: 'src/a.ts', tool_input: { old_string: 'a', new_string: 'b' } },
} as HookFrame;
const draft = (): ReplyDraft => ({ carrier: 'none', items: [], deny: null, block: null, done: false });
const macrotask = (): Promise<void> => new Promise((r) => { setImmediate(r); });

/** The gate double's ctx with the members the later PreToolUse steps read; transition.deliver throws when ail. */
const withLater = (base: DaemonCtx, fail: boolean): DaemonCtx => Object.assign(Object.create(base) as DaemonCtx, {
  transitions: { forSeat: () => { if (fail) throw new Error('later step failed'); return []; }, takeRecovered: () => [], noteDaemonDown: () => undefined },
  events: { add: () => [], retire: () => undefined, nextHook: () => undefined },
  meter: { touch: () => undefined },
  health: { onPre: () => undefined, onShellPre: () => undefined },
});

test('runHookSteps: the reply is written, then the queued settle runs', async () => {
  const d = gateCtx();
  d.set.file('src/a.ts', 'x\n');
  const r = { frame, seat: gateSeat(), startedMono: 0, extend: () => false, turn: null, trigger: null, afterReply: [] } as unknown as HookRequest;
  const order: string[] = [];
  await runHookSteps(r, draft(), withLater(d.ctx, false), () => { order.push(`reply settles=${d.calls.filter((c) => c.m === 'reads.settle').length}`); });
  await macrotask();
  await macrotask();
  assert.deepEqual(order, ['reply settles=0']);
  assert.equal(d.calls.filter((c) => c.m === 'reads.settle').length, 1, 'the settle ran after the reply');
});

test('runHookSteps: a step after gate.edit throws; no reply is written and the queued settle still runs', async () => {
  const d = gateCtx();
  d.set.file('src/a.ts', 'x\n');
  const r = { frame, seat: gateSeat(), startedMono: 0, extend: () => false, turn: null, trigger: null, afterReply: [] } as unknown as HookRequest;
  let replied = false;
  await assert.rejects(runHookSteps(r, draft(), withLater(d.ctx, true), () => { replied = true; }), /later step failed/);
  await macrotask();
  await macrotask();
  assert.equal(replied, false);
  assert.equal(d.calls.filter((c) => c.m === 'reads.settle').length, 1, 'the queue is flushed though the pipeline threw');
  assert.ok(d.leases.inflight('tu-1')?.pre !== null, 'setPre stored the settled pre-image');
});
