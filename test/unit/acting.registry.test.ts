// Plan 5 Task 15: ActingVerbRegistry (SEC-25 steps 3–7, R5-13, R5-60, A15-2, A15-3, X-58, R2-J4) over a real EvidenceStore, a VirtualClock
// (the 3 s evidence wait elapses at once; mono_ns comes from a machine clock with another origin, as the loader's does) and spies on
// SeatLeasePort.renewHuman and the engine's done/resolve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ActingVerbRegistry, registerPlan5Verbs } from '../../src/claude/daemon/acting.js';
import { EvidenceStore } from '../../src/claude/daemon/evidence.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import type { Seat } from '../../src/claude/daemon/seats.js';
import { normArgs } from '../../src/claude/wire/hookInput.js';
import type { CliCaller, SessionClientFrame, WireJson } from '../../src/claude/wire/frames.js';
import type { Engine } from '../../src/engine/loop.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { VirtualClock } from '../sim/vclock.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
type ActingFrame = Extract<SessionClientFrame, { t: 'acting' }>;

function rig(): { r: ActingVerbRegistry; ctx: DaemonCtx; renew: { n: number }; trace: TraceEvent[]; clock: VirtualClock; machine: () => number; seat: Seat } {
  const clock = new VirtualClock({ startMono: 1_000_000 });
  const machine = (): number => clock.monoMs() + 7_200_000_000;
  const renew = { n: 0 };
  const trace: TraceEvent[] = [];
  const seat = { seatId: 'S1', seatKey: 'K1', number: 1, turn: { origin: null, pending: [], recordedPromptId: null } } as unknown as Seat;
  const ctx = {
    repo: { coworkDir: '/nowhere/cowork' },
    ports: { clock, fs: { rename: async () => { throw new Error('ENOENT'); } } },
    trace: { emit: (e: TraceEvent) => { trace.push(e); } },
    security: { event: () => undefined },
    turns: { classifyExpansion: () => 'human' },
    seats: { byKey: () => seat, peerId: () => 'peer-1' },
    seatLease: { renewHuman: () => { renew.n += 1; } },
  } as unknown as DaemonCtx;
  (ctx as unknown as { evidence: EvidenceStore }).evidence = new EvidenceStore(ctx, Buffer.alloc(32, 1), machine);
  return { r: new ActingVerbRegistry(ctx), ctx, renew, trace, clock, machine, seat };
}

function frame(argv: readonly string[], c: Partial<CliCaller>, params: WireJson = {}): ActingFrame {
  const { verb, argsSha256 } = normArgs(argv);
  return { t: 'acting', verb, args_sha256: argsSha256, mode: 'slash', tty: false, ancestry_has_claude: true, params, ...c } as ActingFrame;
}
const BASH: Partial<CliCaller> = { mode: 'slash', tty: false, ancestry_has_claude: true };
const TTY: Partial<CliCaller> = { mode: 'tty', tty: true, ancestry_has_claude: false };

function mintFor(x: ReturnType<typeof rig>, argv: readonly string[], promptId: string): void {
  const { verb, argsSha256 } = normArgs(argv);
  const ns = (BigInt(x.machine()) * 1_000_000n).toString();
  assert.equal(x.ctx.evidence.mint(x.seat, { seat_key: 'K1', prompt_id: promptId, verb, args_sha256: argsSha256, mono_ns: ns, used: false }), 'minted');
}

test('register throws on a duplicate; the evidence gate runs before the registry', async () => {
  const x = rig();
  const h = async (): Promise<{ ok: boolean; code: string; params: Record<string, never> }> => ({ ok: true, code: 'CS_DONE', params: {} });
  x.r.register('done', h);
  assert.throws(() => x.r.register('done', h));
  const refused = await x.r.handle(frame(['revert', 's1/4'], BASH));
  assert.deepEqual(refused, { t: 'acting_result', ok: false, code: 'SEC_REFUSE_NOT_HUMAN', params: { cmd: '/cowork revert' } });
  mintFor(x, ['revert', 's1/4'], 'p1');
  // No build branch exists in handle: a test build and a --release build answer alike (R5-60).
  assert.deepEqual(await x.r.handle(frame(['revert', 's1/4'], BASH)), { t: 'acting_result', ok: false, code: 'RF_UNKNOWN_VERB', params: { verb: 'revert' } });
  // The record was consumed: the same request is refused again.
  assert.equal((await x.r.handle(frame(['revert', 's1/4'], BASH))).code, 'SEC_REFUSE_NOT_HUMAN');
  assert.deepEqual(x.trace.filter((e) => e.kind === 'acting').map((e) => (e as { accepted: boolean }).accepted), [false, true, false]);
});

test('SEC_REFUSE_NOT_HUMAN names the command to retype', async () => {
  const x = rig();
  assert.deepEqual((await x.r.handle(frame(['done'], BASH))).params, { cmd: '/cowork done' });
  assert.deepEqual((await x.r.handle(frame(['resolve', ID, '--publish'], BASH, { id: ID, verb: 'publish' }))).params,
    { cmd: `/cowork resolve ${ID} --publish` });
  // A malformed id or verb never reaches the command text (argument text never reaches the daemon, SEC-26).
  assert.deepEqual((await x.r.handle(frame(['resolve', 'x'], BASH, { id: '$(rm -rf /)', verb: 'publish' }))).params, { cmd: '/cowork resolve' });
  assert.deepEqual((await x.r.handle(frame(['save', 'x'], TTY))).code, 'RF_UNKNOWN_VERB');   // tty route: accepted, then the lookup
});

test('no Plan 5 handler has a preview or confirm step', async () => {
  const x = rig();
  const calls: unknown[][] = [];
  const engine = {
    done: () => { calls.push(['done']); },
    resolve: async (...a: unknown[]) => { calls.push(['resolve', ...a]); return { kind: 'done', code: 'RESOLVED_PUBLISH', id: ID, created: null }; },
  } as unknown as Engine;
  registerPlan5Verbs(x.r, engine);
  assert.deepEqual(await x.r.handle(frame(['done'], TTY)), { t: 'acting_result', ok: true, code: 'CS_DONE', params: {} });
  assert.deepEqual(await x.r.handle(frame(['resolve', ID, '--publish'], TTY, { id: ID, verb: 'publish' })),
    { t: 'acting_result', ok: true, code: 'RESOLVED_PUBLISH', params: { hid: ID, created: null } });
  assert.deepEqual(calls, [['done'], ['resolve', ID, 'publish', { humanEvidence: true, actor: 'human' }]]);
  const own = Object.getOwnPropertyNames(x.r).concat(Object.getOwnPropertyNames(Object.getPrototypeOf(x.r)));
  assert.equal(own.some((n) => /confirm|preview|token/i.test(n)), false);
});

test("a handler's data rides acting_result unchanged and an accepted request renews the human lease once", async () => {
  const x = rig();
  const data = { preview: [1, 2], token: 't' };
  x.r.register('save', async () => ({ ok: true, code: 'X', params: {}, data }));
  const res = await x.r.handle(frame(['save', 'x'], TTY));
  assert.deepEqual(res, { t: 'acting_result', ok: true, code: 'X', params: {}, data });
  assert.equal(x.renew.n, 1);
  await x.r.handle(frame(['save', 'x'], BASH));
  assert.equal(x.renew.n, 1);   // refused: no renewal
  registerPlan5Verbs(x.r, { done: () => undefined, resolve: async () => ({ kind: 'refused', code: 'HOLD_NOT_OWNER', params: { hid: ID } }) } as unknown as Engine);
  assert.equal('data' in (await x.r.handle(frame(['done'], TTY))), false);
  assert.deepEqual(await x.r.handle(frame(['resolve', ID, '--park'], TTY, { id: ID, verb: 'park' })),
    { t: 'acting_result', ok: false, code: 'HOLD_NOT_OWNER', params: { hid: ID } });
  assert.equal(x.renew.n, 3);
});

test('a refused precheck consumes no evidence and renews no lease; a throwing handler traces no acceptance', async () => {
  // Review fix 4: params and the attached engine are checked before the record is consumed; acceptance is traced after the handler returns.
  const x = rig();
  let ready = false;
  const calls: string[] = [];
  const engine = {
    done: () => { calls.push('done'); },
    resolve: async () => { calls.push('resolve'); return { kind: 'done', code: 'RESOLVED_PUBLISH', id: ID, created: null }; },
  } as unknown as Engine;
  registerPlan5Verbs(x.r, engine, () => ready);
  mintFor(x, ['done'], 'p1');
  assert.deepEqual(await x.r.handle(frame(['done'], BASH)), { t: 'acting_result', ok: false, code: 'DAEMON_DOWN', params: {} });
  assert.equal(x.renew.n, 0);
  ready = true;
  assert.deepEqual(await x.r.handle(frame(['done'], BASH)), { t: 'acting_result', ok: true, code: 'CS_DONE', params: {} });   // the same record
  assert.equal(x.renew.n, 1);
  mintFor(x, ['resolve', ID, '--publish'], 'p2');
  assert.deepEqual(await x.r.handle(frame(['resolve', ID, '--publish'], BASH, { id: 'not-a-hold', verb: 'publish' })),
    { t: 'acting_result', ok: false, code: 'RF_UNKNOWN_VERB', params: { verb: 'resolve' } });
  assert.equal((await x.r.handle(frame(['resolve', ID, '--publish'], BASH, { id: ID, verb: 'publish' }))).code, 'RESOLVED_PUBLISH');
  assert.deepEqual(calls, ['done', 'resolve']);
  x.r.register('save', async () => { throw new Error('engine stopped'); });
  await assert.rejects(x.r.handle(frame(['save', 'x'], TTY)), /engine stopped/);
  assert.equal(x.renew.n, 3);   // the human did act: the renewal precedes the handler, only the acceptance trace waits for it
  assert.deepEqual(x.trace.filter((e) => e.kind === 'acting').map((e) => (e as { accepted: boolean }).accepted), [false, true, false, true, false]);
});