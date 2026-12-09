// Plan 5 Task 15: EvidenceStore (SEC-25, SEC-26, CCI-54, INV-HUMANONLY, R5-13, R5-14, R5-38, R5-57, X-02, V-7) over a GatedClock
// (its sleeps), a machine clock with another origin (mono_ns and every age: the loader's process.hrtime.bigint(), i.e. machineMonoMs), a TurnOrigin
// double and an in-memory Fs holding <coworkDir>/tmp/evidence.jsonl.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EvidenceStore } from '../../src/claude/daemon/evidence.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import type { Seat } from '../../src/claude/daemon/seats.js';
import { evidenceTag, normArgs } from '../../src/claude/wire/hookInput.js';
import { canonicalJsonLine } from '../../src/claude/wire/ndjson.js';
import type { EvidenceRecord } from '../../src/claude/wire/frames.js';
import type { Fs } from '../../src/ports/fs.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { GatedClock } from '../helpers/gatedClock.js';

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const KEY = Buffer.alloc(32, 7);
const COWORK = '/repo/.git/cowork';
const FILE = `${COWORK}/tmp/evidence.jsonl`;

/** A Map-backed Fs: every operation settles on a microtask (no real I/O), so a GatedClock step drives the 50 ms grid. */
class MemFs {
  readonly files = new Map<string, Buffer>();
  reads = 0;
  async readFile(p: string): Promise<Buffer> {
    this.reads += 1;
    const b = this.files.get(p);
    if (b === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return Buffer.from(b);
  }
  async writeFile(p: string, b: Buffer): Promise<void> { this.files.set(p, Buffer.from(b)); }
  async appendFile(p: string, b: Buffer): Promise<void> { this.files.set(p, Buffer.concat([this.files.get(p) ?? Buffer.alloc(0), b])); }
  async rename(a: string, b: string): Promise<void> {
    const v = this.files.get(a);
    if (v === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    this.files.delete(a);
    this.files.set(b, v);
  }
  async unlink(p: string): Promise<void> {
    if (!this.files.delete(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
  }
  async mkdirp(): Promise<void> { /* directories are implicit */ }
  async stat(p: string): Promise<{ size: number } | null> { const b = this.files.get(p); return b === undefined ? null : { size: b.length }; }
  text(p: string): string { return this.files.get(p)?.toString('utf8') ?? ''; }
}

interface Rig { store: EvidenceStore; clock: GatedClock; machine: () => number; fs: MemFs; trace: TraceEvent[]; security: Array<{ code: string }>; seat: Seat; renew: { n: number };
  origin: { v: 'human' | 'wake' } }

/** The machine clock runs ahead of the daemon clock by this much: production's daemon clock is performance.now() (daemon uptime), the loader's
 *  mono_ns is process.hrtime.bigint() (machine uptime). */
const MACHINE_AHEAD_MS = 7_200_000_000;

function rig(o?: { key?: Buffer | null }): Rig {
  const clock = new GatedClock({ startMono: 1_000_000 });
  const machine = (): number => clock.monoMs() + MACHINE_AHEAD_MS;
  const fs = new MemFs();
  const trace: TraceEvent[] = [];
  const security: Array<{ code: string }> = [];
  const renew = { n: 0 };
  const origin = { v: 'human' as 'human' | 'wake' };
  const seat = { seatId: 'S1', seatKey: 'K1', number: 1, turn: { origin: null, pending: [], recordedPromptId: null } } as unknown as Seat;
  const ctx = {
    repo: { root: '/repo', gitdir: '/repo/.git', coworkDir: COWORK, dataDir: '/data', endpointRoot: '/repo/.git' },
    ports: { clock, fs: fs as unknown as Fs },
    trace: { emit: (e: TraceEvent) => { trace.push(e); } },
    security: { event: (code: string) => { security.push({ code }); }, flush: async () => undefined },
    turns: { classifyExpansion: () => origin.v },
    seats: { byKey: (k: string) => (k === 'K1' ? seat : null), peerId: () => 'peer-1' },
    seatLease: { renewHuman: () => { renew.n += 1; } },
  } as unknown as DaemonCtx;
  return { store: new EvidenceStore(ctx, o?.key === undefined ? KEY : o.key, machine), clock, machine, fs, trace, security, seat, renew, origin };
}

const nsOf = (ms: number): string => (BigInt(ms) * 1_000_000n).toString();
function record(verb: string, args: string, promptId: string, monoMs: number): EvidenceRecord {
  return { seat_key: 'K1', prompt_id: promptId, verb, args_sha256: normArgs(`${verb} ${args}`.trim()).argsSha256, mono_ns: nsOf(monoMs), used: false };
}
const taggedLine = (r: EvidenceRecord, key: Buffer = KEY): string => canonicalJsonLine({ ...r, tag: evidenceTag(key, r) } as never) + '\n';
const untaggedLine = (r: EvidenceRecord): string => canonicalJsonLine({ ...r } as never) + '\n';

/** One 50 ms grid step: advance, then let the store's microtask chain (ingest, match) settle. */
async function step(c: GatedClock, ms = 50): Promise<void> {
  c.advance(ms);
  for (let i = 0; i < 20; i++) await new Promise<void>((r) => { setImmediate(r); });
}

test('mint only from a human-classified /cowork expansion', () => {
  const r = rig();
  const t = r.machine();
  assert.equal(r.store.mint(r.seat, record('done', '', 'p1', t)), 'minted');
  assert.equal(r.store.mint(r.seat, record('done', '', 'p1', t)), 'duplicate');
  r.origin.v = 'wake';
  assert.equal(r.store.mint(r.seat, record('done', '', 'p2', t)), 'refused_wake');
  r.origin.v = 'human';
  assert.equal(r.store.mint(r.seat, record('done', '', 'p3', t), ['cws-0123456789abcdef']), 'refused_nonce');
  assert.equal(r.store.mint(r.seat, { ...record('done', '', 'p4', t), prompt_id: 'p4 cws-0123456789abcdef' }), 'refused_nonce');
  assert.equal(r.trace.filter((e) => e.kind === 'evidence' && e.op === 'mint').length, 1);
});

test('await accepts an unused record ≤ 60 s old with the same verb and args_sha256, once', async () => {
  const r = rig();
  const t = r.machine();
  r.store.mint(r.seat, record('done', '', 'p1', t));
  await step(r.clock, 59_999);
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: true, seatId: 'S1' });
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });   // single use
  const t2 = r.machine();
  r.store.mint(r.seat, record('done', '', 'p2', t2));
  await step(r.clock, 60_001);
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
  const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
  r.store.mint(r.seat, record('resolve', `${id} --publish`, 'p3', r.machine()));
  const discard = normArgs(['resolve', id, '--discard']).argsSha256;
  assert.deepEqual(await r.store.await({ verb: 'resolve', argsSha256: discard }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
  assert.deepEqual(await r.store.await({ verb: 'resolve', argsSha256: normArgs(['resolve', id, '--publish']).argsSha256 }, { maxAgeMs: 60_000, waitMs: 0 }),
    { ok: true, seatId: 'S1' });
});

test('await waits ≤ 3 s, ingesting evidence.jsonl every 50 ms', async () => {
  const r = rig();
  const t = r.clock.monoMs();
  let at: number | null = null;
  const p = r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 3_000 }).then((v) => { at = r.clock.monoMs(); return v; });
  while (r.clock.monoMs() < t + 2_000) await step(r.clock);
  await r.fs.appendFile(FILE, Buffer.from(taggedLine(record('done', '', 'p1', r.machine()))));
  while (at === null && r.clock.monoMs() < t + 4_000) await step(r.clock);
  assert.deepEqual(await p, { ok: true, seatId: 'S1' });
  assert.ok(at !== null && at <= t + 2_050, `resolved at +${(at ?? 0) - t}`);

  const t2 = r.clock.monoMs();
  let at2: number | null = null;
  const p2 = r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 3_000 }).then((v) => { at2 = r.clock.monoMs(); return v; });
  while (at2 === null && r.clock.monoMs() < t2 + 3_100) await step(r.clock);
  await r.fs.appendFile(FILE, Buffer.from(taggedLine(record('done', '', 'p2', r.machine()))));
  assert.deepEqual(await p2, { ok: false });
  assert.ok(at2 !== null && at2 - t2 >= 3_000 && at2 - t2 <= 3_050, `refused at +${(at2 ?? 0) - t2}`);
});

test('ingestFile: a verifying tag mints, a bad tag is discarded with SEC_EVIDENCE_TAG_INVALID, an untagged line only for start/doctor before ipc.key exists, used and expired lines leave the file', async () => {
  const r = rig();
  const t = r.machine();
  const good = record('done', '', 'p1', t);
  const bad = record('save', '"x"', 'p2', t);
  const tag = evidenceTag(KEY, bad);
  const flipped = (parseInt(tag[0]!, 16) ^ 1).toString(16) + tag.slice(1);
  await r.fs.appendFile(FILE, Buffer.from(taggedLine(good) + canonicalJsonLine({ ...bad, tag: flipped } as never) + '\n'));
  await r.store.ingestFile();
  assert.deepEqual(r.security.map((s) => s.code), ['SEC_EVIDENCE_TAG_INVALID']);
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: true, seatId: 'S1' });
  assert.deepEqual(await r.store.await({ verb: 'save', argsSha256: bad.args_sha256 }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });

  const nokey = rig({ key: null });
  await nokey.fs.appendFile(FILE, Buffer.from(untaggedLine(record('start', '', 'p3', nokey.machine())) + untaggedLine(record('save', '"x"', 'p4', nokey.machine()))));
  await nokey.store.ingestFile();
  assert.deepEqual(await nokey.store.await({ verb: 'start', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: true, seatId: 'S1' });
  assert.deepEqual(await nokey.store.await({ verb: 'save', argsSha256: record('save', '"x"', 'p4', 0).args_sha256 }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });

  // A consumed line and a line older than 60 s both leave the file.
  await r.fs.appendFile(FILE, Buffer.from(taggedLine(record('done', '', 'p5', r.machine())) + taggedLine(record('stop', '', 'p6', r.machine()))));
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: true, seatId: 'S1' });
  await step(r.clock, 60_001);
  await r.store.ingestFile();
  assert.equal(r.fs.text(FILE), '');
  assert.deepEqual(await r.store.await({ verb: 'stop', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
});

test('grants: only a human-classified /cowork since expansion records a single-use grant, and it never counts as evidence', async () => {
  const r = rig();
  r.store.grant(r.seat, 'since', sha256(''), 'p2');
  assert.equal(await r.store.awaitGrant('since', sha256(''), { maxAgeMs: 60_000, waitMs: 0 }), true);
  assert.equal(await r.store.awaitGrant('since', sha256(''), { maxAgeMs: 60_000, waitMs: 0 }), false);
  r.store.grant(r.seat, 'since', sha256(''), 'p3');
  await step(r.clock, 60_001);
  assert.equal(await r.store.awaitGrant('since', sha256(''), { maxAgeMs: 60_000, waitMs: 0 }), false);
  r.store.grant(r.seat, 'since', sha256(''), 'p4');
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
  r.origin.v = 'wake';
  r.store.grant(r.seat, 'since', sha256('"x"'), 'p5');
  assert.equal(await r.store.awaitGrant('since', sha256('"x"'), { maxAgeMs: 60_000, waitMs: 0 }), false);
  // @ts-expect-error grants exist for 'since' only (X-02): status and wrap mint none
  r.store.grant(r.seat, 'status', sha256('"--flow"'), 'p6');
  assert.equal(r.renew.n, 0);
});

test('awaitGrant waits ≤ 3 s for a since grant that lands after the request, re-checking every 50 ms', async () => {
  const r = rig();
  const t = r.clock.monoMs();
  let at: number | null = null;
  const p = r.store.awaitGrant('since', sha256(''), { maxAgeMs: 60_000, waitMs: 3_000 }).then((v) => { at = r.clock.monoMs(); return v; });
  while (r.clock.monoMs() < t + 2_000) await step(r.clock);
  r.store.grant(r.seat, 'since', sha256(''), 'p1');
  while (at === null && r.clock.monoMs() < t + 4_000) await step(r.clock);
  assert.equal(await p, true);
  assert.ok(at !== null && at <= t + 2_050);

  const t2 = r.clock.monoMs();
  let at2: number | null = null;
  const p2 = r.store.awaitGrant('since', sha256(''), { maxAgeMs: 60_000, waitMs: 3_000 }).then((v) => { at2 = r.clock.monoMs(); return v; });
  while (at2 === null) await step(r.clock);
  assert.equal(await p2, false);
  assert.ok(at2! - t2 >= 3_000 && at2! - t2 <= 3_050);
  r.store.grant(r.seat, 'since', sha256(''), 'p2');   // the late grant stays for the next matching request
  assert.equal(await r.store.awaitGrant('since', sha256(''), { maxAgeMs: 60_000, waitMs: 0 }), true);
});

test('evidence and grants carry args_sha256 only', async () => {
  const r = rig();
  const summary = 'quarterly numbers';
  const rec = record('save', JSON.stringify(summary), 'p1', r.machine());
  r.store.mint(r.seat, rec);
  r.store.grant(r.seat, 'since', normArgs(['since', summary]).argsSha256, 'p2');
  await r.fs.appendFile(FILE, Buffer.from(taggedLine(record('save', JSON.stringify(summary), 'p3', r.machine()))));
  await r.store.ingestFile();
  const dump = JSON.stringify(r.trace) + JSON.stringify([...r.fs.files.values()].map((b) => b.toString('utf8'))) + JSON.stringify(r.store);
  assert.equal(dump.includes(summary), false);
});

test('nothing comes from UserPromptSubmit', async () => {
  // The store has no UserPromptSubmit entry point: a UserPromptSubmit frame carries only nonces (CCI-54), and nothing reaches mint or grant from it.
  const r = rig();
  assert.equal(typeof (r.store as unknown as Record<string, unknown>)['fromPrompt'], 'undefined');
  assert.deepEqual(await r.store.await({ verb: 'save', argsSha256: normArgs('save x').argsSha256 }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
});

test('mintedWithin is true for a pause expansion minted 59 s before or after the instant, false at 61 s, and stays answerable after the record is consumed', async () => {
  const r = rig();
  const t = r.machine();
  r.store.mint(r.seat, record('pause', '', 'p1', t));
  assert.equal(r.store.mintedWithin('pause', t + 59_000, 60_000), true);
  assert.equal(r.store.mintedWithin('pause', t - 59_000, 60_000), true);
  assert.equal(r.store.mintedWithin('pause', t + 61_000, 60_000), false);
  assert.equal(r.store.mintedWithin('resume', t, 60_000), false);
  assert.deepEqual(await r.store.await({ verb: 'pause', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: true, seatId: 'S1' });
  await step(r.clock, 90_000);
  assert.equal(r.store.mintedWithin('pause', t + 59_000, 60_000), true);
});

test('the 60 s window, the file drop and every expiry use the machine clock of mono_ns, not the daemon clock; a mono_ns > 1 s ahead is refused', async () => {
  // Review fix 1: the daemon clock (GatedClock, another origin) only paces the waits; ages are machine-clock Δmono.
  const r = rig();
  r.store.mint(r.seat, record('done', '', 'p1', r.machine()));
  await step(r.clock, 60_001);
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
  assert.equal(r.trace.some((e) => e.kind === 'evidence' && e.op === 'expire' && e.promptId === 'p1'), true);
  await r.fs.appendFile(FILE, Buffer.from(taggedLine(record('stop', '', 'p2', r.machine() - 60_001))));
  await r.store.ingestFile();
  assert.deepEqual(await r.store.await({ verb: 'stop', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
  assert.equal(r.store.mint(r.seat, record('save', '"x"', 'p3', r.machine() + 1_001)), 'refused_nonce');
  assert.equal(r.trace.some((e) => e.kind === 'evidence' && e.op === 'refuse' && e.promptId === 'p3' && e.why === 'mono'), true);
  assert.equal(r.store.mint(r.seat, record('save', '"x"', 'p4', r.machine() + 500)), 'minted');
});

test('a consumed prompt_id never mints again: its evidence.jsonl copy, or a second frame, is a duplicate for MINT_MEMORY_MS', async () => {
  // Review fix 2 (09 §2, 09 test 8, INV-HUMANONLY): the loader writes the file line when IPC delivery missed its deadline, so both copies can arrive.
  const r = rig();
  const rec = record('done', '', 'p1', r.machine());
  assert.equal(r.store.mint(r.seat, rec), 'minted');
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: true, seatId: 'S1' });
  await r.fs.appendFile(FILE, Buffer.from(taggedLine(rec)));
  await r.store.ingestFile();
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
  assert.equal(r.store.mint(r.seat, rec), 'duplicate');
  assert.equal(r.trace.filter((e) => e.kind === 'evidence' && e.op === 'mint').length, 1);
});

test('a file line whose seat_key names no seat mints only for start/doctor', async () => {
  // Review fix 3: a seatless mint skips the wake check, so only the verbs that run before a seat exists may take it.
  const r = rig();
  const lost = { ...record('done', '', 'p1', r.machine()), seat_key: 'K9' };
  const early = { ...record('start', '', 'p2', r.machine()), seat_key: 'K9' };
  await r.fs.appendFile(FILE, Buffer.from(taggedLine(lost) + taggedLine(early)));
  await r.store.ingestFile();
  assert.deepEqual(await r.store.await({ verb: 'done', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: false });
  assert.deepEqual(await r.store.await({ verb: 'start', argsSha256: sha256('') }, { maxAgeMs: 60_000, waitMs: 0 }), { ok: true, seatId: null });
});