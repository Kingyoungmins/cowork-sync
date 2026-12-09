// test/unit/editCheckpoints.test.ts — Plan 5 Task 13: EditCheckpoints over DaemonCtx doubles (06 §3.8.4 skips 1–6 and
// flow steps 1–3, CCI-56, INV-CCI-EDITCHECK, R5-07, R5-20…R5-22, R5-24, R5-55, A13-4, A13-5, A13-11). A recording
// SignalPump, a VirtualClock (GatedClock: sleep waits for advance), a scripted captureIdentity, CS `s1/4` of seat S (32 hex), Plan 3's real LastCheckStore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditCheckpoints, IN_FLIGHT_LOST_MS, type EditTrigger, type IdentityFn } from '../../src/claude/daemon/editCheckpoints.js';
import { LastCheckStore } from '../../src/holds/lastCheck.js';
import type { DaemonCtx, HookRequest, ReplyDraft } from '../../src/claude/daemon/ctx.js';
import { runStep } from '../../src/claude/daemon/pipeline.js';
import type { DiskSnapshot } from '../../src/claude/daemon/hookRead.js';
import type { Engine } from '../../src/engine/loop.js';
import type { CsSignal } from '../../src/holds/signals.js';
import type { OidOrAbsent } from '../../src/git/oid.js';
import { GatedClock } from '../helpers/gatedClock.js';   // a VirtualClock whose sleep waits for advance()
import { TraceRecorder } from '../sim/traceRecorder.js';

const S = '1'.repeat(32);
const PEER = 'a'.repeat(32);
const CS = 's1/4';
const X = 'x'.repeat(40) as OidOrAbsent;
const Y = 'y'.repeat(40) as OidOrAbsent;

const snap = (path: string, oid: string, size = 10): DiskSnapshot => Object.freeze({ path, oid: oid as OidOrAbsent, bytes: null, spill: null, size });

type Settled = (cs: string, n: number, o: 'pass' | 'fail' | 'incomplete' | 'dropped', why: 'expect' | 'base_moved' | null) => void;
type Taken = (cs: string, n: number, late: boolean) => void;

function rig(o: { identity?: IdentityFn; csPaths?: readonly string[]; send?: (s: CsSignal) => Promise<void> } = {}) {
  const clock = new GatedClock();
  const trace = new TraceRecorder();
  const sends: CsSignal[] = [];
  const draws: string[] = [];
  let seq = 0;
  const records: unknown[] = [];
  const items: Array<{ agentId: string | null; kind: string; id: string }> = [];
  const lease = { inflight: 0, txns: 0, txnOpen: false };
  const flags = new Set<string>();
  const spies = { events: 0, log: 0, outbox: 0 };
  const csPaths = new Map<string, readonly string[]>([[CS, o.csPaths ?? ['src/a.py']]]);
  const ctx = {
    ports: { clock },
    trace,
    log: { write: () => { spies.log += 1; } },
    events: { add: () => { spies.events += 1; return null; } },
    engine: {
      peer: () => PEER,
      registry: () => ({ nonTerminal: () => records }),
      csPaths: (id: string) => csPaths.get(id) ?? [],
      openCsOf: () => CS,
      addOps: () => { spies.outbox += 1; },
    },
    seats: { bySeatId: (id: string) => (id === S ? { seatId: S, flags } : null) },
    items: { forTurn: () => items },
    leases: { openFor: () => ({ inflight: lease.inflight, txns: lease.txns }), txnOpen: () => lease.txnOpen },
    reads: { bytesOf: () => { throw new Error('EditCheckpoints read a borrowed snapshot\'s bytes'); }, retain: (s: DiskSnapshot) => s, release: () => Promise.resolve() },
    signals: {
      send: (s: CsSignal) => { sends.push(s); return o.send?.(s) ?? Promise.resolve(); },
      nextCandSeq: (cs: string) => { draws.push(cs); return ++seq; },
    },
  } as unknown as DaemonCtx;
  const store = new LastCheckStore();
  const notes: Array<[string, number, number]> = [];
  const note = store.noteCandidate.bind(store);
  store.noteCandidate = (cs, n, e) => { notes.push([cs, n, e]); note(cs, n, e); };
  const gens = new Map<string, number>();
  const settledSubs: Settled[] = [];
  const takenSubs: Taken[] = [];
  const engine = {
    core: { cs: { lastCheck: store, applyGens: (paths: readonly string[]) => Object.fromEntries(paths.map((p) => [p, gens.get(p) ?? 0])) } },
    onCandidateSettled: (cb: Settled) => { settledSubs.push(cb); return () => undefined; },
    onCaptureTaken: (cb: Taken) => { takenSubs.push(cb); return () => undefined; },
  } as unknown as Engine;
  const identity: IdentityFn = o.identity ?? (async (_seat, paths, known) => Object.fromEntries(paths.map((p) => [p, known.get(p)?.oid ?? Y])));
  const cp = new EditCheckpoints(ctx, { identity });
  cp.attachEngine(engine);
  return { gens, cp2: () => new EditCheckpoints(ctx, { identity }), engine, clock, trace, sends, draws, records, items, lease, flags, spies, store, notes, settledSubs, takenSubs, cp, ctx, csPaths, nextSeq: () => ++seq };
}

let tu = 0;
const trig = (o: Partial<EditTrigger> = {}): EditTrigger => ({
  seatId: S, agentId: null, csId: CS, source: 'edit_post', toolUseId: `toolu_${++tu}`, paths: ['src/a.py'],
  known: new Map([['src/a.py', snap('src/a.py', X)]]), ...o,
});
const outcomes = (r: ReturnType<typeof rig>) => r.trace.events.filter((e) => e.kind === 'edit_trigger').map((e) => (e.kind === 'edit_trigger' ? [e.outcome, e.candSeq, e.editN] : null));

test('skips 1–2 record nothing, skips 3, 4 and 6 record last_check skipped, a paused seat records nothing', async () => {
  let identityNull = false;
  const r = rig({ identity: async (_s, paths, known) => (identityNull ? null : Object.fromEntries(paths.map((p) => [p, known.get(p)?.oid ?? Y]))) });
  const guard = [{ name: 'claim:abcdefghij234567' }];
  // (1) a held PIN of this CS.
  r.records.push({ id: 'p1', kind: 'PIN', residence: 'ON_DISK', state: 'ACTIVE', guards: guard, cs_ids: [CS], paths: ['src/a.py'] });
  assert.deepEqual(await r.cp.onTrigger(trig(), 150), { skipped: 'pinned' });
  assert.equal(r.store.get(CS), null);
  // (2) a non-terminal SHADOW naming the CS.
  r.records.length = 0;
  r.records.push({ id: 'p2', kind: 'PATCH', residence: 'OFF_DISK', state: 'PARKED', guards: guard, cs_ids: [CS], paths: ['src/a.py'] });
  assert.deepEqual(await r.cp.onTrigger(trig(), 150), { skipped: 'shadow' });
  assert.equal(r.store.get(CS), null);
  r.records.length = 0;
  // (3) a 0-byte post-image against a 1,000-byte pre-image.
  assert.deepEqual(await r.cp.onTrigger(trig({ known: new Map([['src/a.py', snap('src/a.py', X, 0)]]), pre: new Map([['src/a.py', snap('src/a.py', Y, 1_000)]]) }), 150), { skipped: 'shrink' });
  assert.deepEqual(r.store.get(CS), { edit_n: 3, kind: 'skipped', skip: 'shrink', more: 0 });
  // (4) the identity misses its bound.
  identityNull = true;
  assert.deepEqual(await r.cp.onTrigger(trig(), 150), { skipped: 'slow_read' });
  assert.deepEqual(r.store.get(CS), { edit_n: 4, kind: 'skipped', skip: 'slow_read', more: 0 });
  identityNull = false;
  // (5) a sibling INFLIGHT lease of the seat.
  r.lease.inflight = 1;
  assert.deepEqual(await r.cp.onTrigger(trig(), 150), { skipped: 'batch' });
  assert.deepEqual(r.store.get(CS), { edit_n: 5, kind: 'skipped', skip: 'batch', more: 0 });
  r.lease.inflight = 0;
  // (6) a paused seat.
  r.flags.add('PAUSED');
  assert.deepEqual(await r.cp.onTrigger(trig(), 150), { skipped: 'paused' });
  assert.deepEqual(r.store.get(CS), { edit_n: 5, kind: 'skipped', skip: 'batch', more: 0 }, 'paused records nothing');
  assert.equal(r.sends.length, 0, 'SignalPump.send never called');
  assert.deepEqual(outcomes(r), [['pinned', null, 1], ['shadow', null, 2], ['shrink', null, 3], ['slow_read', null, 4], ['batch', null, 5], ['paused', null, 6]]);
});

test('a TXN other than the closing one makes a TXN-close trigger skip batch', async () => {
  const r = rig();
  r.lease.txnOpen = true;
  assert.deepEqual(await r.cp.onTrigger(trig({ source: 'txn_close' }), 150), { skipped: 'batch' });
  r.lease.txnOpen = false;   // only the closing TXN, already released at checkpoint.trigger
  assert.equal(await r.cp.onTrigger(trig({ source: 'txn_close' }), 150), 'queued');
  assert.equal(r.sends.length, 1);
});

test('a deny of this turn not yet converted (tmp record only) also skips as shadow', async () => {
  const r = rig();
  r.items.push({ agentId: null, kind: 'denied', id: '01ARZ3NDEKTSV4RRFFQ69G5FAV' });
  assert.deepEqual(await r.cp.onTrigger(trig(), 150), { skipped: 'shadow' });
  assert.equal(r.store.get(CS), null);
  assert.equal(r.sends.length, 0);
});

test('edit_n counts every trigger, skipped ones included, and cand_seq comes from SignalPump.nextCandSeq', async () => {
  const r = rig();
  r.lease.inflight = 1;
  await r.cp.onTrigger(trig(), 150);                     // edit_n 1, batch
  r.lease.inflight = 0;
  assert.equal(await r.cp.onTrigger(trig(), 150), 'queued');   // edit_n 2
  r.cp.settled(CS, 2, 'pass', null);
  assert.equal(r.ctx.signals.nextCandSeq(CS), 3, 'a green checkpoint draws cand_seq 3 in between');
  assert.equal(await r.cp.onTrigger(trig(), 150), 'queued');   // edit_n 3
  const cands = r.sends.filter((s): s is Extract<CsSignal, { kind: 'checkpoint' }> => s.kind === 'checkpoint').map((s) => s.candSeq);
  assert.deepEqual(cands, [2, 4]);
  assert.deepEqual(r.notes, [[CS, 2, 2], [CS, 4, 3]]);
  assert.deepEqual(outcomes(r), [['batch', null, 1], ['candidate', 2, 2], ['candidate', 4, 3]]);
});

test('the candidate signal carries candSeq, the CS paths and expect for every CS path', async () => {
  const r = rig({ csPaths: ['src/a.py', 'src/b.py'] });
  assert.equal(await r.cp.onTrigger(trig({ paths: ['src/a.py', 'src/b.py'] }), 150), 'queued');
  assert.deepEqual(r.sends, [{ kind: 'checkpoint', seat: S, source: 'edit', candSeq: 1, paths: ['src/a.py', 'src/b.py'], expect: { 'src/a.py': X, 'src/b.py': Y }, aGen: { 'src/a.py': 0, 'src/b.py': 0 } }]);
});

test('the per-CS queue keeps at most one in flight and one waiting; a newer trigger replaces the waiting one, never the one in flight', async () => {
  const r = rig();
  r.csPaths.set('s2/1', ['src/z.py']);
  await r.cp.onTrigger(trig(), 150);   // T1, cand 1
  await r.cp.onTrigger(trig(), 150);   // T2, cand 2
  await r.cp.onTrigger(trig(), 150);   // T3, cand 3
  assert.deepEqual(r.sends.map((s) => (s.kind === 'checkpoint' ? s.candSeq : -1)), [1]);
  assert.deepEqual(r.cp.queueState(CS), { editN: 3, inFlight: 1, waiting: 3 });
  r.cp.settled(CS, 1, 'pass', null);
  assert.deepEqual(r.sends.map((s) => (s.kind === 'checkpoint' ? s.candSeq : -1)), [1, 3], 'T2 never sent');
  assert.deepEqual(r.cp.queueState(CS), { editN: 3, inFlight: 3, waiting: null });
  await r.cp.onTrigger(trig({ csId: 's2/1', paths: ['src/z.py'], known: new Map() }), 150);
  assert.equal(r.sends.length, 3, 'another CS has its own queue');
  assert.equal(r.sends[2]!.kind === 'checkpoint' && r.sends[2]!.candSeq, 4);
});

test('settled maps the drop reasons and records nothing for pass, fail and incomplete', async () => {
  const r = rig();
  const one = async (): Promise<number> => {
    await r.cp.onTrigger(trig(), 150);
    return r.cp.queueState(CS).inFlight!;
  };
  let n = await one();                                    // edit_n 1
  r.cp.settled(CS, n, 'dropped', 'expect');
  assert.deepEqual(r.store.get(CS), { edit_n: 1, kind: 'skipped', skip: 'slow_read', more: 0 });
  n = await one();                                        // edit_n 2
  r.cp.settled(CS, n, 'dropped', 'base_moved');
  assert.deepEqual(r.store.get(CS), { edit_n: 2, kind: 'skipped', skip: 'base_moved', more: 0 });
  for (const o of ['pass', 'fail', 'incomplete'] as const) {
    n = await one();
    r.cp.settled(CS, n, o, null);
    assert.deepEqual(r.store.get(CS), { edit_n: 2, kind: 'skipped', skip: 'base_moved', more: 0 }, `${o}: EditCheckpoints writes nothing`);
  }
  await r.cp.onTrigger(trig(), 150);                     // edit_n 6, in flight
  await r.cp.onTrigger(trig(), 150);                     // edit_n 7, waiting
  r.cp.settled(CS, r.cp.queueState(CS).inFlight!, 'dropped', null);
  assert.deepEqual(r.store.get(CS), { edit_n: 2, kind: 'skipped', skip: 'base_moved', more: 0 }, '(dropped, null) records nothing');
  assert.deepEqual(r.cp.queueState(CS), { editN: 7, inFlight: null, waiting: null }, 'a CS close drops the queue, edit_n stays');
});

test('attachEngine subscribes the settle and capture callbacks; awaitCapture resolves true, \'late\' or \'late\' on timeout', async () => {
  const r = rig();
  assert.equal(r.settledSubs.length, 1);
  assert.equal(r.takenSubs.length, 1);
  await r.cp.onTrigger(trig(), 150);
  const n = r.cp.queueState(CS).inFlight!;
  r.settledSubs[0]!(CS, n, 'dropped', 'expect');
  assert.deepEqual(r.store.get(CS), { edit_n: 1, kind: 'skipped', skip: 'slow_read', more: 0 }, 'the engine\'s settle reaches settled');
  const flush = () => new Promise<void>((res) => setImmediate(res));
  // true at 1,200 ms
  let got: true | 'late' | null = null;
  void r.cp.awaitCapture(CS, 5, 5_000).then((v) => { got = v; });
  r.clock.advance(1_200);
  r.takenSubs[0]!(CS, 6, false);                          // another candSeq resolves nothing
  await flush();
  assert.equal(got, null);
  r.takenSubs[0]!(CS, 5, false);
  await flush();
  assert.equal(got, true);
  // late: true
  got = null;
  void r.cp.awaitCapture(CS, 7, 5_000).then((v) => { got = v; });
  r.takenSubs[0]!(CS, 7, true);
  await flush();
  assert.equal(got, 'late');
  // nothing fires: 'late' at 5,000 ms
  got = null;
  void r.cp.awaitCapture(CS, 8, 5_000).then((v) => { got = v; });
  r.clock.advance(4_999);
  await flush();
  assert.equal(got, null);
  r.clock.advance(1);
  await flush();
  assert.equal(got, 'late');
});

test('onTrigger never awaits Engine.signal', async () => {
  const r = rig({ send: () => new Promise<void>(() => undefined) });
  assert.equal(await r.cp.onTrigger(trig(), 150), 'queued');
  assert.equal(r.sends.length, 1);
});

test('no outcome produces a code, an event, a carrier item, an outbox draft or a log line', async () => {
  let identityNull = false;
  const r = rig({ identity: async (_s, paths, known) => (identityNull ? null : Object.fromEntries(paths.map((p) => [p, known.get(p)?.oid ?? Y]))) });
  const guard = [{ name: 'claim:abcdefghij234567' }];
  const out: unknown[] = [];
  out.push(await r.cp.onTrigger(trig(), 150));                                         // queued
  r.cp.settled(CS, r.cp.queueState(CS).inFlight!, 'pass', null);
  out.push(await r.cp.onTrigger(trig(), 150));
  r.cp.settled(CS, r.cp.queueState(CS).inFlight!, 'fail', null);
  r.records.push({ id: 'p1', kind: 'PIN', residence: 'ON_DISK', state: 'ACTIVE', guards: guard, cs_ids: [CS], paths: [] });
  out.push(await r.cp.onTrigger(trig(), 150));
  r.records.length = 0;
  r.records.push({ id: 'p2', kind: 'PATCH', residence: 'OFF_DISK', state: 'PARKED', guards: guard, cs_ids: [CS], paths: [] });
  out.push(await r.cp.onTrigger(trig(), 150));
  r.records.length = 0;
  out.push(await r.cp.onTrigger(trig({ known: new Map([['src/a.py', snap('src/a.py', X, 0)]]) }), 150));
  identityNull = true;
  out.push(await r.cp.onTrigger(trig(), 150));
  identityNull = false;
  r.lease.inflight = 1;
  out.push(await r.cp.onTrigger(trig(), 150));
  r.lease.inflight = 0;
  r.flags.add('PAUSED');
  out.push(await r.cp.onTrigger(trig(), 150));
  assert.equal(out.length, 8);
  assert.deepEqual(r.spies, { events: 0, log: 0, outbox: 0 });
  for (const o of out) assert.ok(o === 'queued' || (typeof o === 'object' && o !== null && Object.keys(o).join() === 'skipped'), 'no code, no carrier item rides an outcome');
});

test('the trigger\'s known snapshots are borrowed: EditCheckpoints copies their oids at the trigger and never reads their bytes', async () => {
  // Task 12 carry: post.edit's and closeTxn's `known` snapshots may be released before checkpoint.trigger or onCloseTrigger runs.
  let release: () => void = () => undefined;
  const gate = new Promise<void>((res) => { release = res; });
  const r = rig({
    csPaths: ['src/b.py', 'src/a.py'],
    identity: async (_s, paths, known) => {
      await gate;                                          // the caller lets go of its map and snapshots meanwhile
      return Object.fromEntries(paths.map((p) => [p, known.get(p)?.oid ?? Y]));
    },
  });
  const known = new Map([['src/a.py', snap('src/a.py', X)]]);
  const p = r.cp.onTrigger(trig({ paths: ['src/a.py'], known }), 150);
  known.clear();
  release();
  assert.equal(await p, 'queued');
  const s = r.sends[0]!;
  assert.ok(s.kind === 'checkpoint');
  assert.deepEqual(s.expect, { 'src/a.py': X, 'src/b.py': Y });
});

test('checkpoint.trigger hands HookRequest.trigger to EditCheckpoints.onTrigger before the reply; a hook without one checkpoints nothing', async () => {
  const r = rig();
  const ctx = { ...r.ctx, checkpoints: r.cp } as unknown as DaemonCtx;
  const d = { carrier: 'post', items: [], deny: null, block: null, done: false } as unknown as ReplyDraft;
  await runStep('checkpoint.trigger', { trigger: null } as unknown as HookRequest, d, ctx);
  assert.equal(r.sends.length, 0);
  await runStep('checkpoint.trigger', { trigger: trig() } as unknown as HookRequest, d, ctx);
  assert.equal(r.sends.length, 1, 'the candidate is queued by the time the step resolves');
  assert.deepEqual(d.items, [], 'no carrier item');
});

test('fix round 1: the trigger takes the apply generation of the candidate paths before its identity wait', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((res) => { release = res; });
  const r = rig({ identity: async (_s, paths, known) => { await gate; return Object.fromEntries(paths.map((p) => [p, known.get(p)?.oid ?? Y])); } });
  r.gens.set('src/a.py', 4);
  const p = r.cp.onTrigger(trig(), 150);
  r.gens.set('src/a.py', 5);                               // an apply lands during the identity wait
  release();
  assert.equal(await p, 'queued');
  const s = r.sends[0]!;
  assert.ok(s.kind === 'checkpoint');
  assert.deepEqual(s.aGen, { 'src/a.py': 4 }, 'the engine sees the move and answers base_moved, not slow_read');
});

test('fix round 1: an in-flight candidate that never settles stops holding its CS\'s queue after IN_FLIGHT_LOST_MS; its late settle is ignored', async () => {
  const r = rig();
  await r.cp.onTrigger(trig(), 150);                     // cand 1, in flight
  await r.cp.onTrigger(trig(), 150);                     // cand 2, waiting
  assert.deepEqual(r.cp.queueState(CS), { editN: 2, inFlight: 1, waiting: 2 });
  r.clock.advance(IN_FLIGHT_LOST_MS - 1);
  await r.cp.onTrigger(trig(), 150);                     // cand 3 replaces the waiting one
  assert.deepEqual(r.cp.queueState(CS), { editN: 3, inFlight: 1, waiting: 3 });
  r.clock.advance(1);
  await r.cp.onTrigger(trig(), 150);                     // cand 4: cand 1 is taken as lost
  assert.deepEqual(r.cp.queueState(CS), { editN: 4, inFlight: 4, waiting: null });
  assert.deepEqual(r.sends.map((s) => (s.kind === 'checkpoint' ? s.candSeq : -1)), [1, 4]);
  r.cp.settled(CS, 1, 'pass', null);                     // a late settle of the lost candidate
  assert.deepEqual(r.cp.queueState(CS), { editN: 4, inFlight: 4, waiting: null });
});

test('fix round 1: attaching an engine again (a start or restart) drops every queue and keeps edit_n', async () => {
  const r = rig();
  await r.cp.onTrigger(trig(), 150);
  await r.cp.onTrigger(trig(), 150);
  r.cp.attachEngine(r.engine);
  assert.deepEqual(r.cp.queueState(CS), { editN: 2, inFlight: null, waiting: null });
  await r.cp.onTrigger(trig(), 150);
  assert.equal(r.sends.length, 2, 'the next trigger is sent at once');
});

test('fix round 1: awaitCapture cancels its timer when the capture arrives', async () => {
  const r = rig();
  const p = r.cp.awaitCapture(CS, 5, 5_000);
  assert.equal(r.clock.pending(), 1);
  r.takenSubs[r.takenSubs.length - 1]!(CS, 5, false);
  assert.equal(await p, true);
  await new Promise<void>((res) => setImmediate(res));
  assert.equal(r.clock.pending(), 0, 'no sleep is left armed');
});
