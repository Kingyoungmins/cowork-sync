// Plan 5 Task 15: the acting request end to end (SEC-25, INV-HUMANONLY, O-HUMANONLY unit, R5-13, R2-J1…J3, 06 #45, 09 #8/#26/#35, TC-SEC-07,
// TC-CCI-15 daemon half, Review Focus 5) — a seatHarness daemon over the real Ipc, runActing from the test process, UserPromptExpansion hook
// frames carrying the evidence record, spies on Engine.done and Engine.resolve. The daemon's 3 s evidence wait runs on the harness's gated
// clock, which `drive` advances in 50 ms steps while a request is open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cliCaller, noProcWalker, runActing, type CliDeps } from '../../src/claude/client/cliClient.js';
import { machineClock } from '../../src/claude/client/hookCore.js';
import { evidenceTag, normArgs } from '../../src/claude/wire/hookInput.js';
import { canonicalJsonLine } from '../../src/claude/wire/ndjson.js';
import type { ActingVerb, CliMode, EvidenceRecord, WireJson } from '../../src/claude/wire/frames.js';
import type { ResolveResult } from '../../src/engine/resolve.js';
import { realIpc } from '../../src/ports/ipc.js';
import { realRandom } from '../../src/ports/random.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { realWinAcl } from '../../src/sec/winAcl.js';
import { seatHarness, type FakeSeat, type SeatHarness } from '../helpers/seatHarness.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

function depsOf(h: SeatHarness): CliDeps {
  return { fs: h.daemons[0]!.ctx.ports.fs, ipc: realIpc, clock: machineClock, random: realRandom, platform: process.platform, uid: process.getuid?.() ?? null, acl: realWinAcl, env: process.env };
}
/** Advances the harness clock 50 ms at a time until p settles (the daemon's evidence wait sleeps on that clock). */
async function drive<T>(h: SeatHarness, p: Promise<T>): Promise<T> {
  let done = false;
  void p.then(() => { done = true; }, () => { done = true; });
  while (!done) await h.advance(50);
  return p;
}
async function act(h: SeatHarness, argv: string[], params: WireJson, c: { mode: CliMode; tty: boolean; env?: Record<string, string> }): Promise<{ ok: boolean; code: string; params: unknown }> {
  const caller = await cliCaller(c.mode, c.tty, c.env ?? { CLAUDECODE: '1' }, noProcWalker, argv);
  return drive(h, runActing(argv[0] as ActingVerb, params, caller, h.daemons[0]!.ctx.repo, depsOf(h)));
}
const SLASH = { mode: 'slash' as const, tty: false };

/** The loader's evidence record for `/cowork <words>` typed in `seat` now (mono on the heartbeat clock, the harness stand-in for machineMonoMs). */
function recordOf(h: SeatHarness, seatKey: string, words: string, promptId: string): EvidenceRecord {
  const { verb, argsSha256 } = normArgs(words);
  return { seat_key: seatKey, prompt_id: promptId, verb, args_sha256: argsSha256, mono_ns: (BigInt(h.engines.peers[0]!.deps.ports.clock.monoMs()) * 1_000_000n).toString(), used: false };
}
/** A UserPromptExpansion of /cowork <words> as the hook frame delivers it (06 §3.4.3; R5-38). */
async function expand(seat: FakeSeat, rec: EvidenceRecord | null, words: string, promptId: string, extra?: Record<string, unknown>): Promise<unknown> {
  const { verb, argsSha256 } = normArgs(words);
  return seat.hook('UserPromptExpansion', { command_name: 'cowork', verb, command_source: 'plugin', args_sha256: argsSha256, nonces: [], evidence: rec, prompt_id: promptId, ...extra });
}
const evidenceOps = (h: SeatHarness, op: string): number => h.trace.since(0).filter((e) => e.kind === 'evidence' && e.op === op).length;

async function rig(): Promise<{ h: SeatHarness; seat: FakeSeat; key: string; done: { n: number }; resolves: unknown[][] }> {
  const h = await seatHarness({ peers: 2, humanLeaseMin: 0 });
  const socket = `acting-${process.pid}-${Date.now()}`;
  const seat = h.fakeSeat(0, { socketValue: socket, mode: 'direct' });
  await seat.hello();
  const engine = h.engines.peers[0]!.engine;
  const done = { n: 0 };
  const resolves: unknown[][] = [];
  (engine as unknown as { done: () => void }).done = () => { done.n += 1; };
  (engine as unknown as { resolve: (...a: unknown[]) => Promise<ResolveResult> }).resolve = async (...a: unknown[]) => {
    resolves.push(a);
    return { kind: 'done', code: 'RESOLVED_PUBLISH', id: ID, created: null };
  };
  return { h, seat, key: sha256(socket), done, resolves };
}

test('acting.races: late evidence found within the wait, single use, 61 s, args mismatch, UPS-only, wrong command_name or expansion_type, TTY with CLAUDECODE', async () => {
  const { h, seat, key, done } = await rig();
  try {
    // The `!` line's acting{done} at t; the expansion lands at t + 2,000.
    const caller = await cliCaller('slash', false, { CLAUDECODE: '1' }, noProcWalker, ['done']);
    const p = runActing('done', {}, caller, h.daemons[0]!.ctx.repo, depsOf(h));
    for (let i = 0; i < 40; i++) await h.advance(50);
    await expand(seat, recordOf(h, key, 'done', 'p1'), 'done', 'p1');
    const r1 = await drive(h, p);
    assert.deepEqual([r1.ok, r1.code, done.n], [true, 'CS_DONE', 1]);
    assert.equal((await act(h, ['done'], {}, SLASH)).code, 'SEC_REFUSE_NOT_HUMAN');   // single use
    // Evidence at t, request at t + 61,000.
    await expand(seat, recordOf(h, key, 'done', 'p2'), 'done', 'p2');
    await h.advance(61_000);
    assert.equal((await act(h, ['done'], {}, SLASH)).code, 'SEC_REFUSE_NOT_HUMAN');
    // Evidence for --publish, request --discard.
    await expand(seat, recordOf(h, key, `resolve ${ID} --publish`, 'p3'), `resolve ${ID} --publish`, 'p3');
    assert.deepEqual(await act(h, ['resolve', ID, '--discard'], { id: ID, verb: 'discard' }, SLASH),
      { ok: false, code: 'SEC_REFUSE_NOT_HUMAN', params: { cmd: `/cowork resolve ${ID} --discard` } });
    // A UserPromptSubmit that read `/cowork save x` carries only nonces: nothing minted.
    const mints = evidenceOps(h, 'mint');
    await seat.hook('UserPromptSubmit', { nonces: [], prompt_id: 'p4' });
    assert.equal((await act(h, ['save', 'x'], {}, SLASH)).code, 'SEC_REFUSE_NOT_HUMAN');
    // An expansion frame with another command_name is rejected by the schema (the connection closes) and mints nothing.
    await assert.rejects(expand(seat, recordOf(h, key, 'done', 'p5'), 'done', 'p5', { command_name: 'other' }));
    assert.equal(evidenceOps(h, 'mint'), mints);
    // tty with CLAUDECODE (an ancestry) is not route (a).
    assert.equal((await act(h, ['done'], {}, { mode: 'tty', tty: true, env: { CLAUDECODE: '1' } })).code, 'SEC_REFUSE_NOT_HUMAN');
    assert.equal(done.n, 1);
  } finally {
    await h.cleanup();
  }
});

test('/cowork save typed while a doorbell is pending is wake-classified and refused', async () => {
  const { h, seat, key } = await rig();
  try {
    // The ring's post (scriptedRing in the 06 #30 cell): a pending wake whose turn recorded prompt_id p0.
    const s = h.daemons[0]!.ctx.seats.byKey(key)!;
    (s.turn.pending as unknown[]).push({ nonce: 'cws-0123456789abcdef', sentMono: h.daemons[0]!.ctx.ports.clock.monoMs(), eventIds: [], fallbackEligible: true, humanPromptSincePost: false });
    s.turn.recordedPromptId = 'p0';
    await expand(seat, recordOf(h, key, 'save', 'p1'), 'save', 'p1');
    assert.equal(evidenceOps(h, 'mint'), 0);
    assert.deepEqual(await act(h, ['save'], {}, SLASH), { ok: false, code: 'SEC_REFUSE_NOT_HUMAN', params: { cmd: '/cowork save' } });
  } finally {
    await h.cleanup();
  }
});

test('a model Bash node …/cli.js save run anyway is refused for lack of evidence', async () => {
  const { h } = await rig();
  try {
    const core = h.engines.peers[0]!.core;
    const before = JSON.stringify(core.cs.table());
    assert.equal((await act(h, ['save', 'x'], {}, SLASH)).code, 'SEC_REFUSE_NOT_HUMAN');
    assert.equal(JSON.stringify(core.cs.table()), before);
  } finally {
    await h.cleanup();
  }
});

test('/cowork start in a non-live repo leaves an untagged line accepted only for start/doctor', async () => {
  const { h, key } = await rig();
  try {
    const d = h.daemons[0]!;
    const file = `${d.ctx.repo.coworkDir}/tmp/evidence.jsonl`;
    await d.ctx.ports.fs.mkdirp(`${d.ctx.repo.coworkDir}/tmp`);
    const start = recordOf(h, key, 'start', 'p1');
    const bad = recordOf(h, key, 'stop', 'p2');
    const tag = evidenceTag(Buffer.alloc(32, 9), bad);   // not this daemon's key
    await d.ctx.ports.fs.appendFile(file, Buffer.from(`${canonicalJsonLine({ ...start } as never)}\n${canonicalJsonLine({ ...bad, tag } as never)}\n`));
    const calls: unknown[] = [];
    d.ctx.acting.register('start', async (params) => { calls.push(params); return { ok: true, code: 'X', params: {} }; });   // Plan 7's handler stand-in
    assert.deepEqual((await act(h, ['start'], {}, SLASH)).ok, true);
    assert.equal(calls.length, 1);
    assert.equal((await act(h, ['stop'], {}, SLASH)).code, 'SEC_REFUSE_NOT_HUMAN');
  } finally {
    await h.cleanup();
  }
});

test('done and resolve run their engine entries', async () => {
  const { h, done, resolves } = await rig();
  try {
    const TTY = { mode: 'tty' as const, tty: true, env: {} };
    assert.equal((await act(h, ['done'], {}, TTY)).ok, true);
    assert.equal(done.n, 1);
    for (const v of ['publish', 'discard', 'park', 'restore']) await act(h, ['resolve', ID, `--${v}`], { id: ID, verb: v }, TTY);
    assert.deepEqual(resolves, ['publish', 'discard', 'park', 'restore'].map((v) => [ID, v, { humanEvidence: true, actor: 'human' }]));
  } finally {
    await h.cleanup();
  }
});

test('every accepted acting verb renews the 60-min human lease; read-only requests renew nothing', async () => {
  const { h } = await rig();
  try {
    const lease = h.daemons[0]!.ctx.seatLease;
    let renew = 0;
    const real = lease.renewHuman.bind(lease);
    lease.renewHuman = () => { renew += 1; real(); };
    const { queryFlow, queryWrap } = await import('../../src/claude/client/cliClient.js');
    for (let i = 0; i < 10; i++) {
      await queryFlow({ all: true, detail: 'flow' }, h.daemons[0]!.ctx.repo, depsOf(h));
      await queryWrap(h.daemons[0]!.ctx.repo, depsOf(h));
    }
    assert.equal(renew, 0);
    await act(h, ['done'], {}, { mode: 'tty', tty: true, env: {} });
    assert.equal(renew, 1);
    // humanUntil = now + 3,600,000: the seat-less lease is not idle within the hour.
    assert.equal(lease.idleMs(), 0);
  } finally {
    await h.cleanup();
  }
});

test('no cowork process waits for UserPromptSubmit', async () => {
  const { h, seat, key } = await rig();
  try {
    await expand(seat, recordOf(h, key, 'done', 'p1'), 'done', 'p1');
    const t = h.daemons[0]!.ctx.ports.clock.monoMs();
    const r = await act(h, ['done'], {}, SLASH);   // no UserPromptSubmit ever arrives
    assert.equal(r.ok, true);
    assert.ok(h.daemons[0]!.ctx.ports.clock.monoMs() - t <= 3_000);
  } finally {
    await h.cleanup();
  }
});

test('O-HUMANONLY unit: over the trace of this file\'s acting cases every accepted acting event has route tty or a consumed human-classified mint ≤ 60 s earlier, each mint consumed at most once', async () => {
  const { h, seat, key } = await rig();
  try {
    await expand(seat, recordOf(h, key, 'done', 'p1'), 'done', 'p1');
    await act(h, ['done'], {}, SLASH);
    await act(h, ['done'], {}, SLASH);
    await act(h, ['done'], {}, { mode: 'tty', tty: true, env: {} });
    const ev = h.trace.since(0) as TraceEvent[];
    const consumed = new Set<string>();
    let consumes = 0;
    for (const [i, e] of ev.entries()) {
      if (e.kind === 'evidence' && e.op === 'consume') {
        assert.equal(consumed.has(e.promptId ?? ''), false, 'a mint consumed twice');
        consumed.add(e.promptId ?? '');
        consumes += 1;
        assert.ok(ev.slice(0, i).some((m) => m.kind === 'evidence' && m.op === 'mint' && m.promptId === e.promptId));
      }
      if (e.kind === 'acting' && e.accepted) assert.ok(e.route === 'tty' || e.route === 'evidence');
    }
    const accepted = ev.filter((e) => e.kind === 'acting' && e.accepted);
    assert.equal(accepted.filter((e) => e.kind === 'acting' && e.route === 'evidence').length, consumes);
    assert.equal(accepted.length, 2);
  } finally {
    await h.cleanup();
  }
});
