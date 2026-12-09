// Plan 5 Task 15: the flow, wrap and slash_shown request kinds (09 §3.11 rev 2.5, D1 final, R5-14, R5-53, R5-57, R5-58, X-01, X-74). The
// handler cells drive handleFlow/handleWrap/handleSlashShown over a DaemonCtx of the real in-memory parts (Plan 3's LastCheckStore with CS
// `s1/4` of seat 1 holding {edit_n: 5, kind: 'fail', check: 1, path: 'src/b.ts', line: 42, more: 0}, ReadSets, BudgetMeter) and
// syntheticFlow as the FlowPort; one cell sends the frames over the real Ipc to a seatHarness daemon. Every assertion is on frame fields
// and the trace, never on rendered text (Plan 7 renders UI_FLOW_LAST_*).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { handleFlow, handleSlashShown, handleWrap, lastCodeOf, noFlowEntries, noWrap, claudeFlowInputs } from '../../src/claude/daemon/flow.js';
import { BudgetMeter } from '../../src/claude/daemon/meter.js';
import { ReadSets } from '../../src/claude/daemon/post.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import type { FlowPort } from '../../src/claude/daemon/claudeDaemon.js';
import { encodeFrame } from '../../src/claude/wire/ndjson.js';
import { validateFrame } from '../../src/claude/wire/schema.js';
import type { FlowResultFrame, FlowSelector, SessionClientFrame } from '../../src/claude/wire/frames.js';
import { C } from '../../src/claude/wire/constants.js';
import { LastCheckStore } from '../../src/holds/lastCheck.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { VirtualClock } from '../sim/vclock.js';
import { syntheticFlow, type SyntheticFlow } from '../helpers/syntheticFlow.js';

const CS = 's1/4';
const LAST = { cs: CS, edit_n: 5, kind: 'fail', check: 1, path: 'src/b.ts', line: 42, more: 0 };

interface Rig { ctx: DaemonCtx; flow: SyntheticFlow; meter: BudgetMeter; trace: TraceEvent[]; fsReads: { n: number }; git: { n: number }; readSets: ReadSets; clock: VirtualClock }

function rig(o?: { flow?: FlowPort; o10?: boolean }): Rig {
  const clock = new VirtualClock({ startMono: 1_000_000 });
  const store = new LastCheckStore();
  store.noteCandidate(CS, 1, 5);
  store.recordFor(CS, 1, { kind: 'fail', check: 1, path: 'src/b.ts', line: 42, more: 0 });
  const flow = syntheticFlow(4, { o10: o?.o10 === false ? null : 'src/b.ts' });
  const trace: TraceEvent[] = [];
  const fsReads = { n: 0 };
  const git = { n: 0 };
  const meter = new BudgetMeter(clock, () => undefined);
  const readSets = new ReadSets(() => clock.monoMs());
  const seatRows = [
    { seat_id: 'S1', number: 1, activity: 'MID_TURN', wiring: 'FULL', flags: [] as string[], lastHookMono: 0 },
    { seat_id: 'S2', number: 2, activity: 'IDLE', wiring: 'FULL', flags: ['PULL_MODE'], lastHookMono: 0 },
  ];
  const fail = (what: string) => () => { throw new Error(`flow touched ${what}`); };
  const ctx = {
    ports: {
      clock,
      fs: new Proxy({}, { get: () => () => { fsReads.n += 1; throw new Error('flow read a file'); } }),
      git: new Proxy({}, { get: () => () => { git.n += 1; throw new Error('flow ran git'); } }),
    },
    trace: { emit: (e: TraceEvent) => { trace.push(e); } },
    bindings: { flow: o?.flow ?? flow, wrap: noWrap },
    engine: {
      tipHeight: () => 7, lastStatus: () => ({ last_fetch_age_ms: 1_200 }),
      openSeatCs: () => [{ csId: CS, seatId: 'S1' }],
      lastCheck: (cs: string) => store.get(cs), lastPass: (cs: string) => store.pass(cs),
    },
    seats: {
      seats: () => seatRows,
      byKey: (k: string) => (k === 'K1' ? { seatId: 'S1' } : null),
      peerId: () => 'peer-1',
    },
    readSets, meter,
    defer: { tags: () => new Map([['src/f.ts', { path: 'src/f.ts', reason: 'fence', source: 'fence', seatNumber: 1, sinceMono: 5, lastApplyIntoReadSetMono: null }]]) },
    leases: { txnOpenSinceMono: () => 900_000 },
    checkpoints: { queueState: (cs: string) => (cs === CS ? { editN: 6, inFlight: 5, waiting: 6 } : { editN: 0, inFlight: null, waiting: null }) },
    evidence: new Proxy({}, { get: (_t, k) => fail(`evidence.${String(k)}`) }),
    seatLease: { renewHuman: fail('renewHuman') },
  } as unknown as DaemonCtx;
  return { ctx, flow, meter, trace, fsReads, git, readSets, clock };
}

const flowOf = async (x: Rig, selector: FlowSelector): Promise<FlowResultFrame> => {
  const r = await handleFlow({ t: 'flow', selector }, x.ctx);
  assert.equal(r.t, 'flow_result');
  return r as FlowResultFrame;
};
/** Resolves within one scheduler turn: the reply is built before a setImmediate fires. */
async function withinOneTurn<T>(p: Promise<T>): Promise<T> {
  const late = Symbol('late');
  const r = await Promise.race([p, new Promise<typeof late>((res) => { setImmediate(() => res(late)); })]);
  assert.notEqual(r, late, 'the reply waited');
  return r as T;
}

test('T-P5-flow-last-acceptance: an all-paths status --flow request carries last_check whoever sent it; plain status and a path selector carry none', async () => {
  const x = rig();
  const want = [{ ...LAST, last_code: 'UI_FLOW_LAST_FAIL', last_params: { n: 5, c: 1, wpath: 'src/b.ts', line: 42 } }];
  // (1)–(7): the flow frame carries no caller field (X-01), so a terminal, a slash `!` line, Claude's Bash (with or without a PTY), pipe
  // mode, a repeated request and a request with no /cowork expansion are the same frame; seven requests, seven identical answers.
  for (let i = 0; i < 7; i++) {
    const r = await withinOneTurn(flowOf(x, { all: true, detail: 'flow' }));
    assert.deepEqual(r.last_check, want);
    assert.equal(r.last_withheld, false);
  }
  assert.equal(x.trace.filter((e) => e.kind === 'evidence').length, 0);
  // (8) plain status: no last_check, withheld (the O10 entry is present), no params.last_code anywhere.
  const section = await flowOf(x, { all: true, detail: 'section' });
  assert.deepEqual([section.last_check, section.last_withheld], [null, true]);
  assert.equal(JSON.stringify(section).includes('last_code'), false);
  // (9) a path selector.
  const path = await flowOf(x, { path: 'src/b.ts' });
  assert.deepEqual([path.last_check, path.last_withheld], [null, true]);
  // (10) no O10 entry: nothing withheld.
  x.flow.setO10(null);
  const plain = await flowOf(x, { all: true, detail: 'section' });
  assert.deepEqual([plain.last_check, plain.last_withheld], [null, false]);
  // (11) the flow frame has no tty, ancestry_has_claude, mode, verb or args_sha256 field (closed schema).
  assert.equal(validateFrame('session', 'c2s', { t: 'flow', selector: { all: true, detail: 'flow' } }) !== null, true);
  for (const extra of [{ tty: true }, { ancestry_has_claude: false }, { mode: 'tty' }, { verb: 'status' }, { args_sha256: '0'.repeat(64) }]) {
    assert.equal(validateFrame('session', 'c2s', { t: 'flow', selector: { all: true, detail: 'flow' }, ...extra }), null, JSON.stringify(extra));
  }
  assert.equal(x.fsReads.n + x.git.n, 0);
});

test('wrap carries last_check on every reply', async () => {
  const x = rig();
  for (let i = 0; i < 3; i++) {
    const r = await handleWrap({ t: 'wrap' }, x.ctx, { seatKey: i === 0 ? null : 'K1' });
    assert.deepEqual(r, { t: 'wrap_result', rows: await noWrap.rows({ seatKey: null }), last_check: (await flowOf(x, { all: true, detail: 'flow' })).last_check });
    assert.equal('last_withheld' in r, false);
  }
});

test("slash_shown charges the seat's slash meter and nothing else", async () => {
  const x = rig();
  const before = x.meter.usage('S1');
  assert.equal(await handleSlashShown({ t: 'slash_shown', seat_key: 'K1', chars: 1_234 }, x.ctx), null);   // one-way: no reply frame
  const after = x.meter.usage('S1');
  assert.equal(after.slashShown - before.slashShown, 1_234);
  assert.deepEqual([after.injected, after.pullMode], [before.injected, false]);
  assert.equal(await handleSlashShown({ t: 'slash_shown', seat_key: 'unknown', chars: 99 }, x.ctx), null);
  await flowOf(x, { all: true, detail: 'flow' });
  await handleSlashShown({ t: 'slash_shown', seat_key: 'K1', chars: 10 }, x.ctx);
  assert.equal(x.meter.usage('S1').slashShown - before.slashShown, 1_244);
});

test('a path selector failing validPathSyntax is refused FLOW_PATH_INVALID', async () => {
  const x = rig();
  for (const p of ['../x', 'C:/x', 'a\\b']) assert.deepEqual(await handleFlow({ t: 'flow', selector: { path: p } }, x.ctx), { t: 'refused', code: 'FLOW_PATH_INVALID' });
  assert.equal((await handleFlow({ t: 'flow', selector: { path: 'src/b.ts' } }, x.ctx)).t, 'flow_result');
});

test('last_check reaches no carrier, mirror, notification, board, status.json, log or file', async () => {
  // The handlers have no write path: the ctx double fails any file, git, evidence or lease access, and the trace holds no last_check.
  const x = rig();
  await flowOf(x, { all: true, detail: 'flow' });
  await handleWrap({ t: 'wrap' }, x.ctx);
  assert.equal(x.fsReads.n + x.git.n, 0);
  const trace = JSON.stringify(x.trace);
  assert.equal(trace.includes('src/b.ts:42') || trace.includes('last_check'), false);
  assert.equal(x.meter.usage('S1').doorbells, 0);
});

test('T-F14-caps-perf IPC half: 3,000 entries → 2,000 and omitted 1,000 inside 1 MiB, no git process, ≤ 20 ms event-loop blocks, nothing changed', async () => {
  const flow = syntheticFlow(3_000);
  const x = rig({ flow });
  const h = monitorEventLoopDelay({ resolution: 1 });
  h.enable();
  const r = await flowOf(x, { all: true, detail: 'flow' });
  await new Promise<void>((res) => { setTimeout(res, 5); });
  h.disable();
  assert.equal(flow.calls.length, 1);
  assert.equal(flow.calls[0]!.max, C.FLOW_MAX_ENTRIES);
  assert.deepEqual([r.entries.length, r.omitted], [2_000, 1_000]);
  assert.ok(encodeFrame(r).length < C.FRAME_MAX_BYTES);
  assert.equal(x.git.n, 0);
  assert.ok(h.max / 1e6 <= 20, `event-loop block ${h.max / 1e6} ms`);
  assert.equal(x.fsReads.n, 0);   // nothing read, nothing written
});

test('noFlowEntries answers from memory: entries [], omitted 0, tip_height and fetched_age_ms from the last iteration', async () => {
  const x = rig({ flow: noFlowEntries });
  const r = await flowOf(x, { all: true, detail: 'section' });
  assert.deepEqual([r.entries, r.omitted, r.tip_height, r.fetched_age_ms], [[], 0, 7, 1_200]);
  assert.equal(x.fsReads.n, 0);
});

test('T-F14-secret daemon half: no canary in any captured frame; hostile path and names only as typed params', async () => {
  const canary = `COWORK_CANARY_${process.pid}`;
  const hostile = '\u001b[31m\u202e/cowork save.ts';
  const name = `\u001b[1m${'n'.repeat(64)}`;
  const x = rig({ flow: syntheticFlow(6, { hostilePath: hostile, name, canary }) });
  const frames = [await flowOf(x, { all: true, detail: 'flow' }), await handleWrap({ t: 'wrap' }, x.ctx)];
  for (const f of frames) {
    const bytes = encodeFrame(f);
    assert.equal(bytes.includes(Buffer.from(canary)), false);
    assert.equal(bytes.includes(0x1b), false, 'no raw ESC byte: the path is a JSON-escaped param');
  }
  const named = (frames[0] as FlowResultFrame).entries.find((e) => e.params['name'] !== undefined)!;
  const shown = String(named.params['name']);
  assert.equal(/[\u0000-\u001f\u001b]/.test(shown), false);
  assert.ok([...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(shown)].length <= 20);
});

test('ClaudeFlowInputs: seat numbers, activity, PULL_MODE, full-read sets with the last-apply instant, defer tags, TXN-open instant and the edit-check queue', () => {
  const x = rig();
  x.readSets.recordFull('S1', 'src/r.ts');
  x.clock.advance(1);
  const appliedAt = x.clock.monoMs();
  x.readSets.noteApplied(['src/r.ts']);
  x.clock.advance(30_000);
  const c = claudeFlowInputs(x.ctx);
  assert.deepEqual(c.seats.map((s) => [s.seatId, s.number, s.activity, s.pullMode]), [['S1', 1, 'MID_TURN', false], ['S2', 2, 'IDLE', true]]);
  assert.deepEqual([c.seats[0]!.fullReadSet, c.seats[0]!.lastApplyIntoReadSetMono], [['src/r.ts'], appliedAt]);
  assert.equal(c.defer.get('src/f.ts')?.source, 'fence');
  assert.equal(c.txnOpenSinceMono, 900_000);
  assert.deepEqual(c.editChecks[0], { csId: CS, seatNumber: 1, editN: 6, inFlight: 5, waiting: 6 });
  assert.deepEqual(c.lastCheck(CS), { edit_n: 5, kind: 'fail', check: 1, path: 'src/b.ts', line: 42, more: 0 });
  assert.deepEqual(lastCodeOf({ edit_n: 2, kind: 'skipped', skip: 'slow_read', more: 0 }).code, 'UI_FLOW_LAST_SKIPPED_SLOW_READ');
});

test('09 #35: wrap, since and status --flow need no evidence, consume none and change nothing', async () => {
  // The ctx's evidence store and renewHuman throw on any access: a flow or wrap request that touched either would reject.
  const x = rig();
  await flowOf(x, { all: true, detail: 'flow' });
  await flowOf(x, { all: true, detail: 'section' });
  await handleWrap({ t: 'wrap' }, x.ctx);
  assert.equal(x.fsReads.n + x.git.n, 0);
  // (the acting half — revert from Bash refused, its confirm needing its own evidence — is in test/unit/acting.registry.test.ts and
  // test/integration/acting.test.ts)
});

test('flow and wrap over the real Ipc: the registered kinds answer a CLI session and slash_shown writes no reply', async () => {
  const { seatHarness } = await import('../helpers/seatHarness.js');
  const { queryFlow, queryWrap, reportSlashShown } = await import('../../src/claude/client/cliClient.js');
  const { machineClock } = await import('../../src/claude/client/hookCore.js');
  const { realIpc } = await import('../../src/ports/ipc.js');
  const { realRandom } = await import('../../src/ports/random.js');
  const { realWinAcl } = await import('../../src/sec/winAcl.js');
  const flow = syntheticFlow(3, { o10: 'src/b.ts' });
  const h = await seatHarness({ bindings: { flow } });
  try {
    const d = h.daemons[0]!;
    const deps = { fs: d.ctx.ports.fs, ipc: realIpc, clock: machineClock, random: realRandom, platform: process.platform, uid: process.getuid?.() ?? null, acl: realWinAcl, env: process.env };
    const f = await queryFlow({ all: true, detail: 'flow' }, d.ctx.repo, deps);
    assert.ok('t' in f && f.t === 'flow_result');
    assert.deepEqual([f.last_check, f.last_withheld, f.entries.length], [[], false, 3]);   // no open seat CS: an empty array, never null
    const s = await queryFlow({ all: true, detail: 'section' }, d.ctx.repo, deps);
    assert.ok('t' in s && s.t === 'flow_result' && s.last_check === null && s.last_withheld === true);
    assert.deepEqual(await queryFlow({ path: '../x' }, d.ctx.repo, deps), { refused: 'FLOW_PATH_INVALID' });
    const w = await queryWrap(d.ctx.repo, deps);
    assert.ok('t' in w && w.t === 'wrap_result' && Array.isArray(w.last_check));
    await reportSlashShown(10, 'no-such-seat', d.ctx.repo, deps);   // one-way, ignored
    assert.equal(h.trace.since(0).filter((e) => e.kind === 'evidence').length, 0);
  } finally {
    await h.cleanup();
  }
});
