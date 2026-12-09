// Plan 5 Task 9: SeatHealth — DEGRADED (host_timeout, silence, gate_bypassed), NO_HOOKS by its three triggers with FREEZE
// NOHOOKS, the policy wiring (NO_MCP, HOOK_ONLY), the hook-latency p95 and the lease-expiry rate (06 §3.11.4–§3.11.6,
// CCI-33…CCI-35, SEC-28, SEC-29; 06 tests 27, 28, 39 wiring half; 09 test 18; TC-CCI-13). A VirtualClock, the real
// SeatRegistry, and doubles for ReadSets, LeaseTable, AttributionWindows and the EventStore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VirtualClock } from '../sim/vclock.js';
import { TraceRecorder } from '../sim/traceRecorder.js';
import { SeatRegistry, type Seat } from '../../src/claude/daemon/seats.js';
import { SeatHealth } from '../../src/claude/daemon/health.js';
import { runStep } from '../../src/claude/daemon/pipeline.js';
import { seededRandom } from '../../src/ports/random.js';
import { recordingNotifier } from '../../src/ports/notifier.js';
import type { DaemonCtx, HookRequest, ReplyDraft } from '../../src/claude/daemon/ctx.js';
import type { HookFrame, HookPayload, McpHelloFrame, PolicyHit } from '../../src/claude/wire/frames.js';
import type { OpDraft } from '../../src/board/ops.js';
import type { Trace } from '../../src/ports/trace.js';
import { LeaseTable } from '../../src/claude/daemon/leases.js';
import type { DiskSnapshots } from '../../src/claude/daemon/hookRead.js';

type Draft = Extract<OpDraft, { type: 'seat_start' | 'seat_end' | 'event' }>;
const A = '5ea70000000000000000000000000001';
const B = '5ea70000000000000000000000000002';
const P = '5ea70000000000000000000000000003';
const Q = '5ea70000000000000000000000000004';
const keyOf = (id: string): string => `k-${id.slice(-1)}`;

function rig(o: { realLeases?: boolean } = {}) {
  const clock = new VirtualClock();
  const drafts: Draft[] = [];
  const notices: Array<{ seatId: string; code: string; params: Record<string, unknown> }> = [];
  const pids = new Set<number>([4242]);
  const seats = new SeatRegistry({
    clock, random: seededRandom('health'), trace: new TraceRecorder() as unknown as Trace, peer: 'p1',
    outbox: (d) => drafts.push(d), pidAlive: (pid) => pids.has(pid),
    notice: (seatId, code, params) => notices.push({ seatId, code, params }), signals: { send: () => undefined },
  });
  const open = new Map<string, { inflight: number; txns: number }>();
  const expiredSubs: Array<() => void> = [];
  const reads = new Map<string, Set<string>>();
  const edits = new Map<string, Set<string>>();
  const editedCalls: Array<{ seatId: string; since: number }> = [];
  const events: Array<{ target: string; code: string; params: Record<string, unknown>; slot: string }> = [];
  const logLines: Array<{ code: string; params: Record<string, unknown> }> = [];
  const notifier = recordingNotifier();
  const freezes: Array<{ on: boolean; cause: string }> = [];
  // The real LeaseTable (its TXN cap included) for the cells that need it; else the double.
  const table = o.realLeases === true ? new LeaseTable(clock, new TraceRecorder() as unknown as Trace, {} as DiskSnapshots) : null;
  const ctx = {
    ports: { clock, notifier }, seats,
    leases: table ?? { openFor: (id: string) => open.get(id) ?? { inflight: 0, txns: 0 }, onExpired: (cb: () => void) => { expiredSubs.push(cb); return () => undefined; } },
    readSets: { fullReadSet: (id: string) => reads.get(id) ?? new Set<string>() },
    windows: { editedSince: (id: string, since: number) => { editedCalls.push({ seatId: id, since }); return edits.get(id) ?? new Set<string>(); } },
    events: { add: (target: string, e: { code: string; params: Record<string, unknown>; slot: string }) => { events.push({ target, code: e.code, params: e.params, slot: e.slot }); return []; } },
    log: { write: (_l: string, code: string, params?: Record<string, unknown>) => { logLines.push({ code, params: params ?? {} }); } },
  } as unknown as DaemonCtx;
  const health = new SeatHealth(ctx, { setFreezeReason: async (_r, on, cause) => { freezes.push({ on, cause }); }, heartbeatMs: () => clock.monoMs() });
  const hello = (id: string, o?: { messaging?: boolean }): Seat => seats.fromHello({ t: 'hello', seat_id: id, seat_key: keyOf(id), claude_pid: 4242, cc_version: '2.1.0',
    plugin_version: '0.6.0', hook_proto: 1, messaging_present: o?.messaging ?? true } as McpHelloFrame);
  const hook = (id: string, ev: HookFrame['event'] = 'PostToolUse', mode = 'default'): Seat => {
    const s = seats.fromHook({ seat_key: keyOf(id), claude_pid: 4242, session_id: `s-${id}`, permission_mode: mode, plugin_version: '0.6.0', hook_proto: 1 });
    seats.observeActivity(s, ev, ev === 'UserPromptSubmit' ? { event: 'UserPromptSubmit', nonces: [] } : {});
    health.onHook(id, ev);
    return s;
  };
  /** A seat bound by hello whose hooks run (the hook first, as in a real session). */
  const paired = (id: string): Seat => { hook(id, 'SessionStart'); return hello(id); };
  const healthEvents = (id: string): string[] => drafts.filter((d) => d.type === 'event' && d.refs[0] === id).map((d) => (d as { reason_code: string }).reason_code);
  /** One payload through the health.observe step (the pipeline's own call). */
  const observe = async (id: string, payload: HookPayload): Promise<void> => {
    const frame = { t: 'hook', event: payload.event, h: {} as HookFrame['h'], payload } as HookFrame;
    const d: ReplyDraft = { carrier: 'none', items: [], deny: null, block: null, done: false };
    await runStep('health.observe', { frame, seat: seats.bySeatId(id)!, startedMono: 0, extend: () => false, turn: null, trigger: null } as HookRequest, d, { health } as unknown as DaemonCtx);
  };
  return { clock, seats, drafts, notices, pids, open, expiredSubs, reads, edits, editedCalls, events, logLines, notifier, freezes, health, hello, hook, paired, healthEvents, table, observe };
}

const hit = (setting: string, value: string, scope: PolicyHit['scope'] = 'user', file = 'C:\\Users\\u\\.claude\\settings.json'): PolicyHit => ({ setting, file, scope, value });

test('health.degraded: a forced host timeout on PreToolUse → DEGRADED once, only that seat\'s 30-min set deferred, another seat\'s applies continue, recovery after 3 matched pairs; a 15-min test inside a TXN and 5 min at a permission prompt never DEGRADED', async () => {
  const r = rig();
  r.paired(A); r.paired(B);
  r.reads.set(A, new Set(['r.ts'])); r.edits.set(A, new Set(['e1.ts', 'e2.ts'])); r.reads.set(B, new Set(['b.ts']));
  r.clock.advance(2_000_000);
  const before = r.healthEvents(A).length;
  r.health.onPost(A, 'tu-9');   // no onPre(A, 'tu-9'): the host timed the hook out
  assert.deepEqual(r.seats.seatWiring(A).flags, ['DEGRADED']);
  assert.deepEqual(r.healthEvents(A).slice(before), ['DEGRADED'], 'one health event for the flag');
  assert.deepEqual(r.events.filter((e) => e.code === 'DEGRADED'), [{ target: A, code: 'DEGRADED', params: { cause: 'host_timeout', n: 3 }, slot: 'both' }], 'context + system mirror once');
  assert.deepEqual([...r.health.degradedPaths()].sort(), [['e1.ts', A], ['e2.ts', A], ['r.ts', A]]);
  assert.ok(r.editedCalls.every((c) => c.since === r.clock.monoMs() - 1_800_000), 'the 30-min window');
  assert.ok(![...r.health.degradedPaths().keys()].includes('b.ts'), 'seat B is not deferred');
  r.health.onPost(A, 'tu-10');
  assert.equal(r.events.filter((e) => e.code === 'DEGRADED').length, 1, 'a second unmatched Post while DEGRADED adds no event');
  const mark = r.healthEvents(A).length;
  for (const t of ['p1', 'p2']) { r.health.onPre(A, t); r.health.onPost(A, t); }
  assert.deepEqual(r.seats.seatWiring(A).flags, ['DEGRADED'], 'two pairs do not recover');
  r.health.onPre(A, 'p3'); r.health.onPost(A, 'p3');
  assert.deepEqual(r.seats.seatWiring(A).flags, [], 'recovered after 3 matched pairs');
  assert.deepEqual(r.healthEvents(A).slice(mark), ['SEAT_FULL'], 'the cleared flag queues one health event (R5-34)');
  assert.equal(r.events.filter((e) => e.code === 'DEGRADED').length, 1, 'recovery is not announced');
  assert.equal(r.health.degradedPaths().size, 0);

  // Negative leg: MID_TURN with an open TXN for 900,000 ms, then AWAITING_PERMISSION for 300,000 ms, no hook.
  const n = rig();
  n.paired(A);
  n.hook(A, 'UserPromptSubmit');   // MID_TURN
  n.open.set(A, { inflight: 0, txns: 1 });
  for (let t = 0; t < 900_000; t += 5_000) { n.clock.advance(5_000); n.seats.onHeartbeat(n.seats.bySeatId(A)!); await n.health.tick(); }
  n.open.delete(A);
  n.seats.observeActivity(n.seats.bySeatId(A)!, 'Notification', { event: 'Notification', type: 'permission_prompt' });
  for (let t = 0; t < 300_000; t += 5_000) { n.clock.advance(5_000); n.seats.onHeartbeat(n.seats.bySeatId(A)!); await n.health.tick(); }
  assert.deepEqual(n.seats.seatWiring(A).flags, [], 'never DEGRADED');
});

test('a 15-min Bash run inside a TXN is never DEGRADED with the real LeaseTable, whose TXN cap drops the TXN after 120 s; its Post ends the run and silence counts again (06 §3.11.5, CCI-34, review fix 1)', async () => {
  const r = rig({ realLeases: true });
  r.paired(A);
  r.hook(A, 'UserPromptSubmit');   // MID_TURN
  r.hook(A, 'PreToolUse');
  await r.observe(A, { event: 'PreToolUse', gating: 'shell', tool_name: 'Bash', tool_use_id: 'sh1', command: 'npm test', run_in_background: false } as HookPayload);
  r.table!.openTxn({ toolUseId: 'sh1', seatId: A, agentId: null, sessionId: `s-${A}`, tool: 'Bash', foldHeight: 0, sOpen: {}, approximate: false, background: false, csId: null, view: null });
  for (let t = 0; t < 900_000; t += 5_000) {
    r.clock.advance(5_000);
    r.seats.onHeartbeat(r.seats.bySeatId(A)!);
    r.table!.expire();
    await r.health.tick();
  }
  assert.equal(r.table!.openFor(A).txns, 0, 'the cap dropped the TXN long before 15 min');
  assert.deepEqual(r.seats.seatWiring(A).flags, [], 'never DEGRADED while the shell tool runs');
  // The Post ends the run: 60 s of silence after it is DEGRADED{silence} again.
  r.hook(A, 'PostToolUse');
  await r.observe(A, { event: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'sh1', path: null, read: null, exit_status: 0, command: 'npm test' } as HookPayload);
  for (let t = 0; t < 60_000; t += 5_000) { r.clock.advance(5_000); r.seats.onHeartbeat(r.seats.bySeatId(A)!); await r.health.tick(); }
  assert.deepEqual(r.seats.seatWiring(A).flags, ['DEGRADED']);
  assert.deepEqual(r.events.filter((e) => e.code === 'DEGRADED').map((e) => e.params['cause']), ['silence']);
});

test('silence: 60 s without hooks while MID_TURN, pid alive, heartbeat continuing, no TXN or INFLIGHT, not awaiting permission → DEGRADED', async () => {
  const run = async (o: { inflight?: boolean; txn?: boolean; awaiting?: boolean; staleHeartbeat?: boolean; pidGone?: boolean } = {}): Promise<{ at59: string[]; at60: string[]; ev: unknown[] }> => {
    const r = rig();
    r.paired(A);
    r.hook(A, 'UserPromptSubmit');
    if (o.awaiting === true) r.seats.observeActivity(r.seats.bySeatId(A)!, 'Notification', { event: 'Notification', type: 'permission_prompt' });
    if (o.inflight === true) r.open.set(A, { inflight: 1, txns: 0 });
    if (o.txn === true) r.open.set(A, { inflight: 0, txns: 1 });
    const seat = r.seats.bySeatId(A)!;
    const t0 = seat.lastHookMono!;
    if (o.staleHeartbeat !== true) { r.clock.advance(30_000); r.seats.onHeartbeat(seat); r.clock.advance(29_999); }
    else r.clock.advance(59_999);
    if (o.pidGone === true) r.pids.clear();
    assert.equal(r.clock.monoMs() - t0, 59_999);
    await r.health.tick();
    const at59 = [...r.seats.seatWiring(A).flags];
    r.clock.advance(1);
    await r.health.tick();
    return { at59, at60: [...r.seats.seatWiring(A).flags], ev: r.events.filter((e) => e.code === 'DEGRADED').map((e) => e.params) };
  };
  const base = await run();
  assert.deepEqual(base.at59, [], 'no flag at 59,999 ms');
  assert.deepEqual(base.at60, ['DEGRADED']);
  assert.deepEqual(base.ev, [{ cause: 'silence', n: 0 }]);
  for (const o of [{ inflight: true }, { txn: true }, { awaiting: true }, { staleHeartbeat: true }, { pidGone: true }]) {
    assert.deepEqual((await run(o)).at60, [], JSON.stringify(o));
  }
});

test('markGateBypassed makes the seat DEGRADED with cause gate_bypassed', () => {
  const r = rig();
  r.paired(A);
  r.edits.set(A, new Set(['g.ts']));
  r.health.markGateBypassed(A);
  r.health.markGateBypassed(A);
  assert.deepEqual(r.seats.seatWiring(A).flags, ['DEGRADED']);
  assert.deepEqual(r.events.filter((e) => e.code === 'DEGRADED').map((e) => e.params), [{ cause: 'gate_bypassed', n: 1 }]);
});

test('hookLatencyP95Ms is null before any hook and the p95 of the daemon-side hook handling times after', () => {
  const r = rig();
  assert.equal(r.health.hookLatencyP95Ms(), null);
  for (let ms = 100; ms >= 1; ms--) r.health.recordHookHandling(ms);
  assert.equal(r.health.hookLatencyP95Ms(), 95);
});

test('leaseExpiriesPerHour counts lease expiries, not releases, over the last 60 min of Δmono', () => {
  const r = rig();
  assert.equal(r.health.leaseExpiriesPerHour(), 0);
  for (const cb of r.expiredSubs) cb();
  r.clock.advance(1_800_000);
  for (const cb of r.expiredSubs) { cb(); cb(); }
  assert.equal(r.health.leaseExpiriesPerHour(), 3);
  r.clock.advance(1_800_001);
  assert.equal(r.health.leaseExpiriesPerHour(), 2, 'the first expiry left the 60-min window');
});

test('disableAllHooks + a cowork MCP tool call → FREEZE NOHOOKS within 10 s and one notification; a session opened in a non-live repo then started → no NOHOOKS; ≥ 3 unmatched edit Posts in 10 min → freeze; lifted when every NO_HOOKS seat sends a hook', async () => {
  // Trigger (1): P paired by hello only.
  const r = rig();
  r.paired(A);
  r.hello(P);
  r.clock.advance(1_000);
  r.health.onMcpToolCall(P);
  r.clock.advance(9_999);
  await r.health.tick();
  assert.equal(r.seats.seatWiring(P).wiring, 'FULL', 'not before 10 s');
  r.clock.advance(1);
  await r.health.tick();
  assert.equal(r.seats.seatWiring(P).wiring, 'NO_HOOKS');
  assert.deepEqual(r.freezes, [{ on: true, cause: 'mcp_without_hooks' }]);
  assert.deepEqual(r.notifier.calls.map((c) => [c.cls, c.params]), [['NT_NOHOOKS', { cause: 'mcp_without_hooks' }]]);
  assert.deepEqual(r.events.filter((e) => e.code === 'NOHOOKS'), [{ target: 'all', code: 'NOHOOKS', params: { cause: 'mcp_without_hooks' }, slot: 'both' }]);
  await r.health.tick();
  assert.equal(r.freezes.length, 1, 'once');

  // A hook from P at t + 9,999 instead → nothing.
  const h = rig();
  h.hello(P);
  h.health.onMcpToolCall(P);
  h.clock.advance(9_999);
  h.hook(P, 'PostToolUse');
  h.clock.advance(5_000);
  await h.health.tick();
  assert.deepEqual([h.seats.seatWiring(P).wiring, h.freezes.length], ['FULL', 0]);

  // Started later: hello at 0, tool call at 1,000, the UserPromptSubmit after /cowork start at 2,000 → nothing; no SessionStart ever.
  const s = rig();
  s.hello(P);
  s.clock.advance(1_000); s.health.onMcpToolCall(P);
  s.clock.advance(1_000); s.hook(P, 'UserPromptSubmit');
  s.clock.advance(60_000); await s.health.tick();
  assert.deepEqual([s.seats.seatWiring(P).wiring, s.freezes.length], ['FULL', 0]);

  // Trigger (2): unmatched edit Posts at 0, 300,000 and 599,999 → freeze; at 0, 300,000 and 600,001 → none.
  for (const [last, frozen] of [[599_999, true], [600_001, false]] as const) {
    const q = rig();
    q.paired(Q);
    const t0 = q.clock.monoMs();
    q.health.onPost(Q, 'u1');
    q.clock.advance(300_000); q.health.onPost(Q, 'u2');
    q.clock.advance(t0 + last - q.clock.monoMs()); q.health.onPost(Q, 'u3');
    await q.health.settled();
    assert.equal(q.seats.seatWiring(Q).wiring === 'NO_HOOKS', frozen, `last at ${last}`);
    assert.deepEqual(q.freezes, frozen ? [{ on: true, cause: 'unmatched_posts' }] : []);
  }

  // Lift: P (trigger 1) sends any hook → still frozen while Q (trigger 2) stays NO_HOOKS; Q's next edit PreToolUse lifts it.
  r.paired(Q);
  r.health.onPost(Q, 'u1'); r.health.onPost(Q, 'u2'); r.health.onPost(Q, 'u3');
  assert.equal(r.seats.seatWiring(Q).wiring, 'NO_HOOKS');
  r.hook(P, 'Notification');
  assert.equal(r.seats.seatWiring(P).wiring, 'FULL', 'P lifted by any hook');
  r.hook(Q, 'PostToolUse');
  assert.equal(r.seats.seatWiring(Q).wiring, 'NO_HOOKS', 'an unmatched-Post seat is not lifted by any hook (A9-5)');
  await r.health.settled();
  assert.equal(r.freezes.length, 1, 'still frozen');
  r.health.onPre(Q, 'g1');
  await r.health.settled();
  assert.equal(r.seats.seatWiring(Q).wiring, 'FULL');
  assert.deepEqual(r.freezes, [{ on: true, cause: 'mcp_without_hooks' }, { on: false, cause: 'unmatched_posts' }], 'one unfreeze');
});

test('static hits: disableAllHooks or allowManagedHooksOnly with cowork\'s hooks unobserved, or enabledPlugins disabling commonhold → NO_HOOKS for seats with no hook evidence; a seat whose hook carried the hit stays FULL', async () => {
  const managed = hit('disableAllHooks', 'true', 'managed', 'C:\\Program Files\\ClaudeCode\\managed-settings.json');
  const r = rig();
  r.paired(A);
  r.health.onStaticHits(A, [{ ...managed, extra: 'dropped' } as unknown as PolicyHit]);
  assert.equal(r.seats.seatWiring(A).wiring, 'FULL', 'its hook proves hooks run');
  r.hello(P);
  r.clock.advance(9_999); await r.health.tick();
  assert.equal(r.seats.seatWiring(P).wiring, 'FULL');
  r.clock.advance(1); await r.health.tick();
  assert.deepEqual([r.seats.seatWiring(P).wiring, r.seats.bySeatId(P)!.wiringCause], ['NO_HOOKS', 'static:disableAllHooks']);
  assert.deepEqual(r.freezes, [{ on: true, cause: 'static:disableAllHooks' }]);
  // Only setting, file, scope and value are kept: the stored hit reproduces the managed one exactly (via a second report).
  r.health.onStaticHits(A, []);
  await r.health.tick();
  assert.deepEqual(r.freezes.map((f) => f.on), [true, false], 'no static hit remains → lifted');
  assert.equal(r.seats.seatWiring(P).wiring, 'FULL');

  // allowManagedHooksOnly with cowork hooks observed → no effect.
  const m = rig();
  m.paired(A);
  m.health.onStaticHits(A, [hit('allowManagedHooksOnly', 'true', 'managed')]);
  m.hello(P);
  m.clock.advance(20_000); await m.health.tick();
  assert.deepEqual([m.seats.seatWiring(P).wiring, m.freezes.length], ['FULL', 0]);

  // enabledPlugins disabling commonhold in .claude/settings.local.json → the same as disableAllHooks.
  const e = rig();
  e.paired(A);
  e.health.onStaticHits(A, [hit('enabledPlugins', 'false', 'local', 'C:\\repo\\.claude\\settings.local.json')]);
  e.hello(P);
  e.clock.advance(10_000); await e.health.tick();
  assert.deepEqual([e.seats.seatWiring(P).wiring, e.seats.bySeatId(P)!.wiringCause], ['NO_HOOKS', 'static:enabledPlugins']);
  // P ended → lifted.
  await e.seats.end(e.seats.bySeatId(P)!, 'mcp_eof');
  await e.health.settled();
  assert.deepEqual(e.freezes.map((f) => f.on), [true, false]);
});

test('deniedMcpServers or allowManagedMcpServersOnly blocking cowork → NO_MCP, not a FREEZE', async () => {
  for (const h of [hit('deniedMcpServers', '["cowork"]'), hit('allowManagedMcpServersOnly', 'true', 'managed')]) {
    const r = rig();
    r.hook(A, 'SessionStart');
    await r.seats.awaitBound(r.seats.byKey(keyOf(A))!, r.clock.monoMs());   // no hello: the daemon mints after the pairing window
    const id = r.seats.byKey(keyOf(A))!.seatId!;
    const seat = r.seats.bySeatId(id)!;
    const before = r.drafts.length;
    r.health.policyWiring(seat, [h]);
    await r.health.tick();
    assert.equal(r.seats.seatWiring(id).wiring, 'NO_MCP', h.setting);
    assert.deepEqual(r.freezes, [], 'no freeze reason');
    assert.ok(r.drafts.slice(before).every((d) => d.type !== 'event' || (d as { reason_code: string }).reason_code === 'SEAT_NO_MCP'));
  }
  // A paired seat whose policy names cowork in deniedMcpServers: NO_MCP and exactly one SEAT_NO_MCP health event.
  const p = rig();
  const seat = p.paired(A);
  const mark = p.healthEvents(A).length;
  p.health.policyWiring(seat, [hit('deniedMcpServers', '["cowork"]')]);
  assert.deepEqual([p.seats.seatWiring(A).wiring, p.healthEvents(A).slice(mark)], ['NO_MCP', ['SEAT_NO_MCP']]);
  assert.deepEqual(p.freezes, []);
});

test('crossSessionInbound refuse → HOOK_ONLY; deniedMcpServers → NO_MCP, not a FREEZE; MCP killed → one HOOK_ONLY notice, gating unchanged', async () => {
  for (const v of ['refuse', 'hold']) {
    const r = rig();
    const seat = r.paired(A);
    r.health.policyWiring(seat, [hit('crossSessionInbound', v)]);
    assert.deepEqual([seat.wiring, seat.wiringCause], ['HOOK_ONLY', `cross_session_${v}`]);
    assert.deepEqual(r.notices.map((n) => [n.code, n.params]), [['HOOK_ONLY', { cause: `cross_session_${v}` }]]);
    r.health.policyWiring(seat, []);
    assert.deepEqual([seat.wiring, seat.wiringCause], ['FULL', null], 'the hit gone → FULL');
  }
  // messaging_present false at SessionStart (no messaging env, --bare) → HOOK_ONLY no_messaging.
  const b = rig();
  const bs = b.paired(A);
  b.health.policyWiring(bs, [], false);
  assert.deepEqual([bs.wiring, bs.wiringCause], ['HOOK_ONLY', 'no_messaging']);
  // MCP lost while the pid lives and hooks keep arriving: exactly one HOOK_ONLY {mcp_lost} at the seat's next hook.
  const m = rig();
  const ms = m.paired(A);
  const draft = (): ReplyDraft => ({ carrier: 'none', items: [], deny: null, block: null, done: false });
  const step = async (payload: HookPayload): Promise<ReplyDraft> => {
    const d = draft();
    const frame = { t: 'hook', event: payload.event, h: {} as HookFrame['h'], payload } as HookFrame;
    await runStep('health.observe', { frame, seat: ms, startedMono: 0, extend: () => false, turn: null, trigger: null } as HookRequest, d, { health: m.health } as unknown as DaemonCtx);
    return d;
  };
  const pre = { event: 'PreToolUse', gating: 'edit', tool_name: 'Edit', tool_use_id: 'g1', path: 'a.ts', tool_input: {} } as HookPayload;
  const beforeLoss = await step(pre);
  m.seats.onMcpClosed(ms);
  m.hook(A, 'PreToolUse');
  m.seats.onMcpClosed(ms);
  await m.health.tick();
  assert.deepEqual(m.notices.filter((n) => n.code === 'HOOK_ONLY').map((n) => n.params), [{ cause: 'mcp_lost' }], 'one notice; a second loss with the same cause → none');
  const afterLoss = await step({ ...pre, tool_use_id: 'g2' } as HookPayload);
  assert.deepEqual(afterLoss, beforeLoss, 'the gating draft is not touched by wiring');
  m.hello(A);
  assert.equal(ms.wiring, 'FULL', '/mcp reconnect (hello) → FULL');
});

test('06 test 39 wiring half: every permission mode × crossSessionInbound cell publishes the right seat state', () => {
  for (const mode of ['default', 'acceptEdits', 'auto', 'bypassPermissions', 'plan']) {
    for (const cross of [null, 'accept', 'hold', 'refuse']) {
      const r = rig();
      r.hook(A, 'SessionStart', mode);
      const seat = r.hello(A);
      r.health.policyWiring(seat, cross === null ? [] : [hit('crossSessionInbound', cross)]);
      const cell = `${mode} × ${cross ?? 'unset'}`;
      const held = cross === 'hold' || cross === 'refuse';
      assert.equal(seat.wiring, held ? 'HOOK_ONLY' : 'FULL', cell);
      assert.equal(r.healthEvents(A).at(-1), held ? 'HOOK_ONLY' : 'SEAT_FULL', cell);
      const start = r.drafts.find((d) => d.type === 'seat_start') as { permission_mode: string } | undefined;
      assert.equal(start?.permission_mode, mode, `${cell}: seat_start carries the mode`);
    }
  }
});

test('09 test 18 policy matrix: each setting gives its seat state, NOHOOKS set and lifted, and its health event', async () => {
  const rows: Array<{ name: string; hits: PolicyHit[]; messaging?: boolean; want: string; freeze: boolean }> = [
    { name: 'disableAllHooks', hits: [hit('disableAllHooks', 'true', 'managed')], want: 'NO_HOOKS', freeze: true },
    { name: 'allowManagedHooksOnly', hits: [hit('allowManagedHooksOnly', 'true', 'managed')], want: 'NO_HOOKS', freeze: true },
    { name: 'deniedMcpServers', hits: [hit('deniedMcpServers', '["cowork"]')], want: 'NO_MCP', freeze: false },
    { name: 'crossSessionInbound: hold', hits: [hit('crossSessionInbound', 'hold')], want: 'HOOK_ONLY', freeze: false },
    { name: 'crossSessionInbound: refuse', hits: [hit('crossSessionInbound', 'refuse')], want: 'HOOK_ONLY', freeze: false },
    { name: 'no messaging env', hits: [], messaging: false, want: 'HOOK_ONLY', freeze: false },
  ];
  for (const row of rows) {
    const r = rig();
    if (row.freeze) {
      // The hooks-off rows: a seat with no hook evidence (hello only; the hit reported without a hook of its own).
      const seat = r.hello(P);
      r.health.onStaticHits(P, row.hits);
      r.health.policyWiring(seat, row.hits);
      r.clock.advance(10_000); await r.health.tick();
      assert.equal(seat.wiring, row.want, row.name);
      assert.deepEqual(r.healthEvents(P).slice(-1), ['NOHOOKS'], row.name);
      r.health.onStaticHits(P, []);
      await r.health.tick();
      assert.deepEqual(r.freezes.map((f) => f.on), [true, false], `${row.name}: set and lifted`);
      assert.equal(seat.wiring, 'FULL');
      continue;
    }
    const seat = r.paired(A);
    const mark = r.healthEvents(A).length;
    r.health.policyWiring(seat, row.hits, row.messaging ?? true);
    assert.equal(seat.wiring, row.want, row.name);
    assert.deepEqual(r.healthEvents(A).slice(mark), [row.want === 'NO_MCP' ? 'SEAT_NO_MCP' : 'HOOK_ONLY'], `${row.name}: one health event`);
    r.health.policyWiring(seat, []);
    assert.equal(seat.wiring, 'FULL', `${row.name}: the hit gone`);
    assert.deepEqual(r.healthEvents(A).slice(mark), [row.want === 'NO_MCP' ? 'SEAT_NO_MCP' : 'HOOK_ONLY', 'SEAT_FULL'], `${row.name}: one event per change`);
    assert.deepEqual(r.freezes, [], `${row.name}: no freeze`);
  }
});

test('SessionEnd logs SESSION_END {seat, mono} and the first hook after it SEAT_HOOK {seat, mono} on the heartbeat clock', () => {
  const r = rig();
  r.paired(A);
  r.clock.advance(1_000);
  r.hook(A, 'SessionEnd');
  const at = r.clock.monoMs();
  r.clock.advance(500);
  r.hook(A, 'PostToolUse');
  r.hook(A, 'PostToolUse');
  assert.deepEqual(r.logLines.filter((l) => l.code === 'SESSION_END' || l.code === 'SEAT_HOOK'),
    [{ code: 'SESSION_END', params: { seat: A, mono: at } }, { code: 'SEAT_HOOK', params: { seat: A, mono: at + 500 } }]);
});

test('a hook of ANY seat after a SessionEnd is logged as SEAT_HOOK (§3.17.2; review minor): another live session is no host death', () => {
  const r = rig();
  r.paired(A); r.paired(B);
  r.clock.advance(1_000);
  r.hook(A, 'SessionEnd');
  const at = r.clock.monoMs();
  r.clock.advance(700);
  r.hook(B, 'PreToolUse');
  r.hook(B, 'PostToolUse');
  assert.deepEqual(r.logLines.filter((l) => l.code === 'SESSION_END' || l.code === 'SEAT_HOOK'),
    [{ code: 'SESSION_END', params: { seat: A, mono: at } }, { code: 'SEAT_HOOK', params: { seat: B, mono: at + 700 } }]);
});
