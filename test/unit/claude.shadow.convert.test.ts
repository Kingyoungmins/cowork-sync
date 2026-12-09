// test/unit/claude.shadow.convert.test.ts — Plan 5 Task 11 fix round 1: the K1 deny records' conversion never throws and a leftover
// never blocks attach (06 §3.6.6 step 7, INV-CCI-RECORD-FIRST); concurrent denies on one shadow key mint one id (CCI-19, INV-ONE-EVENT).
// A scripted registry that refuses a taken preset id exactly as HoldRegistry.presetId does, and a scripted git for hashRouteBStdin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ShadowRecorder, DENY_WRITE_WINDOW_MS, DENY_RETRY_FIRST_MS, DENY_RETRY_MAX } from '../../src/claude/daemon/shadow.js';
import { runTicker } from '../../src/claude/daemon/pipeline.js';
import { isTerminal, type HoldRecord } from '../../src/holds/record.js';
import type { HoldRegistry, NewRecord } from '../../src/holds/registry.js';
import type { GitRepo } from '../../src/git/repo.js';
import type { ShortRead } from '../../src/claude/daemon/hookRead.js';
import type { EditInput } from '../../src/claude/wire/frames.js';
import { gateCtx, gateSeat, GITDIR } from '../helpers/gateCtx.js';
import { seededRandom } from '../../src/ports/random.js';

const PATH = 'src/f.ts';
const FILE = 'function foo() {\n  return 1;\n}\nfunction bar() {\n  return 9;\n}\n';
const TMP = `${GITDIR}/cowork/tmp`;

function scriptedRegistry() {
  const recs = new Map<string, HoldRecord>();
  const reg = {
    get: (id: string) => recs.get(id),
    byPath: (p: string) => [...recs.values()].filter((r) => r.paths.includes(p)),
    nonTerminal: () => [...recs.values()].filter((r) => !isTerminal(r)),
    all: () => [...recs.values()],
    holdOutcome: async (n: NewRecord & { id?: string; guards?: readonly string[] }) => {
      if (n.id === undefined) throw new Error('the shadow always presets its id');
      if (recs.has(n.id)) throw new Error(`hold: ULID ${n.id} is already a record id`);   // HoldRegistry.presetId
      const guards = [...(n.guard === null ? [] : [n.guard]), ...(n.guards ?? [])].map((name) => ({ name, class: 'DECISION', owner: 'HLD' }));
      recs.set(n.id, { id: n.id, kind: n.kind, residence: n.residence, state: n.state, paths: [...n.paths], blobs: n.blobs, guards, origin: n.origin,
        peer_authors: [], local_only: false } as unknown as HoldRecord);
      return { id: n.id, created: true, attachedGuard: null, conflictedExisting: false };
    },
    transition: async (id: string, patch: Partial<HoldRecord>) => { recs.set(id, { ...recs.get(id)!, ...patch } as HoldRecord); },
    addGuard: async (id: string, name: string) => { const r = recs.get(id)!; recs.set(id, { ...r, guards: [...r.guards, { name, class: 'DECISION', owner: 'HLD' }] } as HoldRecord); },
    /** The fold ended the SHADOW (its claim guard released). */
    end: (id: string) => { recs.set(id, { ...recs.get(id)!, state: 'GONE' } as HoldRecord); },
  };
  return reg;
}

const git = { run: async (_a: string[], o: { stdin?: Buffer }) => ({ code: 0, stdout: Buffer.from(`${createHash('sha1').update(o.stdin ?? Buffer.alloc(0)).digest('hex')}\n`), stderr: Buffer.alloc(0) }) } as unknown as GitRepo;

function rig() {
  const d = gateCtx();
  (d.ctx.ports as { random: unknown }).random = seededRandom('t11-convert');
  const reg = scriptedRegistry();
  (d.ctx.engine as unknown as { registry: () => unknown }).registry = () => reg;
  const bound = { holds: reg as unknown as HoldRegistry, repo: git };
  const disk = (s: string): ShortRead => ({ kind: 'ok', bytes: Buffer.from(s, 'utf8'), stat: {} as never }) as ShortRead;
  const edit = (from: string, to: string): EditInput => ({ old_string: from, new_string: to });
  const tmpFiles = () => [...d.written.keys()].filter((k) => k.startsWith(`${TMP}/deny-`));
  return { d, reg, bound, disk, edit, tmpFiles };
}

test('a fold ends the SHADOW between a repeat prerecord and its convert → a new record, never a throw; the files are gone', async () => {
  const r = rig();
  const rec = new ShadowRecorder(r.d.ctx);
  const seat = gateSeat();
  const a = await rec.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE));
  assert.ok(a !== null && a.newRecord);
  await rec.convert(a.id, r.bound);
  const b = await rec.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 9;', 'return 8;'), r.disk(FILE));
  assert.ok(b !== null && b.id === a.id && !b.newRecord, 'a repeat on the live SHADOW');
  r.reg.end(a.id);                                                       // the fold after the Pre view ends it
  const out = await rec.convert(a.id, r.bound);
  assert.equal(out, 'converted');
  const live = r.reg.nonTerminal().filter((x) => x.guards.some((g) => g.name === 'claim:c1'));
  assert.equal(live.length, 1, 'one new SHADOW');
  assert.notEqual(live[0]!.id, a.id, 'never the ended id');
  assert.deepEqual(r.tmpFiles(), [], 'every deny file read is deleted');
});

test('a kill after a repeat prerecord, the SHADOW ended before the restart → convertLeftovers converts, never throws (attach is never blocked)', async () => {
  const r = rig();
  const first = new ShadowRecorder(r.d.ctx);
  const seat = gateSeat();
  const a = (await first.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE)))!;
  await first.convert(a.id, r.bound);
  await first.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 9;', 'return 8;'), r.disk(FILE));
  // Killed before the convert; the fold ends the SHADOW; a new daemon attaches.
  r.reg.end(a.id);
  const second = new ShadowRecorder(r.d.ctx);
  await second.convertLeftovers(r.bound);
  assert.equal(r.reg.nonTerminal().filter((x) => x.guards.some((g) => g.name === 'claim:c1')).length, 1, 'the leftover became a new SHADOW');
  assert.deepEqual(r.tmpFiles(), []);
});

// Fix round 2 (item 2), a named contract change: the round-1 cell quarantined every file of a failed conversion and every file that
// could not be read; a throw from the conversion (a git spawn error, a registry CAS error) or a read error (EBUSY) now leaves the
// files in place (INV-NOLOSS: a still-valid K1 record is converted later), and only an undecodable file older than the write window
// is quarantined.
test('fix round 2 (item 2): a conversion throw or a read error keeps every file in place and logs; a later convert converts it', async () => {
  const r = rig();
  const rec = new ShadowRecorder(r.d.ctx);
  const a = (await rec.prerecord(gateSeat(), null, PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE)))!;
  const name = `${TMP}/deny-${a.id}-1.bin`;
  const quarantined = () => [...r.d.written.keys()].filter((k) => k.startsWith(`${TMP}/quarantine/`));
  // A registry CAS error.
  const holdOutcome = r.reg.holdOutcome;
  (r.reg as { holdOutcome: unknown }).holdOutcome = async () => { throw new Error('registry CAS failed'); };
  assert.equal(await rec.convert(a.id, r.bound), 'deferred');
  assert.deepEqual(r.tmpFiles(), [name], 'the file stays in the scan');
  (r.reg as { holdOutcome: unknown }).holdOutcome = holdOutcome;
  // A git spawn error.
  const spawnFails = { run: async () => { throw Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' }); } } as unknown as GitRepo;
  assert.equal(await rec.convert(a.id, { holds: r.bound.holds, repo: spawnFails }), 'deferred');
  assert.deepEqual(r.tmpFiles(), [name]);
  // A temporary read error.
  const fs = r.d.ctx.ports.fs as { readFile: (p: string) => Promise<Buffer> };
  const readFile = fs.readFile;
  fs.readFile = async (p: string) => { if (p.split(/[\\/]/).join('/') === name) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return readFile(p); };
  assert.equal(await rec.convert(a.id, r.bound), 'deferred');
  assert.deepEqual(r.tmpFiles(), [name]);
  fs.readFile = readFile;
  assert.deepEqual(quarantined(), [], 'nothing quarantined');
  assert.equal(r.d.calls.filter((c) => c.m === 'log.write' && c.a[1] === 'DENY_RECORD_KEPT').length, 3, 'each kept conversion is logged');
  // The next attach converts the kept record.
  await new ShadowRecorder(r.d.ctx).convertLeftovers(r.bound);
  assert.deepEqual(r.tmpFiles(), []);
  assert.equal(r.reg.nonTerminal().filter((x) => x.guards.some((g) => g.name === 'claim:c1')).length, 1, 'the record was not lost');
});

test('fix round 2 (item 2): an undecodable file older than the write window is quarantined; a young one (a prerecord still writing) stays with its id\'s files', async () => {
  const r = rig();
  const id1 = '01KDVDNA00XCJ0T2XTKFR2X9E4';
  const nowNs = BigInt(r.d.clock.wallMs()) * 1_000_000n;
  const oldNs = nowNs - BigInt(DENY_WRITE_WINDOW_MS + 1) * 1_000_000n;
  r.d.written.set(`${TMP}/deny-${id1}-1.bin`, { bytes: Buffer.from('not a record'), mode: 0o600, mtimeNs: oldNs });
  // A good record of the key, then its next file only partly written (the meta line's lengths do not match the bytes yet).
  const rec = new ShadowRecorder(r.d.ctx);
  const a = (await rec.prerecord(gateSeat(), null, PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE)))!;
  const partial = `${TMP}/deny-${a.id}-2.bin`;
  r.d.written.set(partial, { bytes: Buffer.from(`{"base_len":null,"claim_id":"c1","claim_ids":["c1"],"id":"${a.id}","path":"src/f.ts","post_len":90,"seat_id":"s","seq":2,"v":1}\nab`), mode: 0o600, mtimeNs: nowNs });
  // Fix round 3 (item 1), a named contract change: the live (non-attach) convert, the only path the write window applies to (attach
  // quarantines an undecodable file at once: no prerecord runs there).
  await rec.convert(id1, r.bound);
  await rec.convert(a.id, r.bound);
  const quarantined = [...r.d.written.keys()].filter((k) => k.startsWith(`${TMP}/quarantine/`)).map((k) => k.slice(`${TMP}/quarantine/`.length));
  assert.deepEqual(quarantined, [`deny-${id1}-1.bin`], 'the old undecodable file is out of the leftover scan, kept for the doctor');
  assert.equal(r.d.calls.filter((c) => c.m === 'log.write' && c.a[1] === 'DENY_RECORD_QUARANTINED').length, 1);
  assert.deepEqual(r.tmpFiles().sort(), [`${TMP}/deny-${a.id}-1.bin`, partial].sort(), 'the young file and its id\'s readable file wait for the writer');
  assert.equal(r.reg.all().length, 0, 'not converted from a partial set');
});

test('fix round 2 (item 3): a record ended after the prerecord → currentId names the new id once, and convert creates the record under it', async () => {
  const r = rig();
  const rec = new ShadowRecorder(r.d.ctx);
  const seat = gateSeat();
  const a = (await rec.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE)))!;
  await rec.convert(a.id, r.bound);
  r.d.ctx.items.record(seat.seatId!, null, 'denied', a.id);
  const b = (await rec.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 9;', 'return 8;'), r.disk(FILE)))!;
  assert.equal(b.id, a.id);
  r.reg.end(a.id);
  assert.equal(rec.currentId(a.id, r.bound), rec.currentId(a.id, r.bound), 'minted once');
  const next = rec.currentId(a.id, r.bound);
  assert.notEqual(next, a.id);
  assert.deepEqual(r.d.ctx.items.forTurn(seat.seatId!).map((x) => x.id), [next], 'the TurnItems entry is renamed');
  assert.equal(await rec.convert(a.id, r.bound), 'converted');
  assert.ok(r.reg.get(next) !== undefined && !isTerminal(r.reg.get(next)!), 'the record carries the id the reply named');
});

test('fix round 3 (item 1): at attach an undecodable file is a dead partial write → quarantined at once, even inside the write window; the key keeps one SHADOW', async () => {
  const r = rig();
  const seat = gateSeat();
  const first = new ShadowRecorder(r.d.ctx);
  const a = (await first.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE)))!;
  await first.convert(a.id, r.bound);
  // A repeat deny's write cut by a kill -9: the file is there, partly written, seconds old.
  const b = (await first.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 9;', 'return 8;'), r.disk(FILE)))!;
  assert.equal(b.id, a.id);
  const cut = `${TMP}/deny-${a.id}-2.bin`;
  const w = r.d.written.get(cut)!;
  r.d.written.set(cut, { ...w, bytes: w.bytes.subarray(0, w.bytes.length - 5) });
  // The restart within the window: no prerecord can be running at attach.
  const second = new ShadowRecorder(r.d.ctx);
  await second.convertLeftovers(r.bound);
  assert.deepEqual(r.tmpFiles(), [], 'nothing deferred at attach');
  assert.deepEqual([...r.d.written.keys()].filter((k) => k.startsWith(`${TMP}/quarantine/`)), [`${TMP}/quarantine/deny-${a.id}-2.bin`]);
  // The next deny on the key composes onto the existing SHADOW (CCI-19, INV-ONE-EVENT), and a later attach finds nothing more.
  const c = (await second.prerecord(seat, null, PATH, 'c1', ['c1'], r.edit('return 9;', 'return 8;'), r.disk(FILE)))!;
  assert.equal(c.id, a.id, 'the same record');
  await second.convert(c.id, r.bound);
  await new ShadowRecorder(r.d.ctx).convertLeftovers(r.bound);
  assert.equal(r.reg.nonTerminal().filter((x) => x.guards.some((g) => g.name === 'claim:c1')).length, 1, 'one SHADOW for the key');
});

test('fix round 3 (item 2): a deferred record is retried by the shadows ticker with a bounded backoff and converts without a new deny', async () => {
  const r = rig();
  const rec = new ShadowRecorder(r.d.ctx);
  (r.d.ctx as unknown as { shadows: ShadowRecorder }).shadows = rec;
  const a = (await rec.prerecord(gateSeat(), null, PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE)))!;
  const holdOutcome = r.reg.holdOutcome;
  let fails = 0;
  (r.reg as { holdOutcome: unknown }).holdOutcome = async () => { fails += 1; throw new Error('registry CAS failed'); };
  assert.equal(await rec.convert(a.id, r.bound), 'deferred');
  assert.equal(fails, 1);
  await runTicker('shadows', r.d.ctx);
  assert.equal(fails, 1, 'not before the first backoff step');
  r.d.clock.advance(DENY_RETRY_FIRST_MS);
  await runTicker('shadows', r.d.ctx);
  assert.equal(fails, 2, 'retried once the step is due');
  (r.reg as { holdOutcome: unknown }).holdOutcome = holdOutcome;
  r.d.clock.advance(2 * DENY_RETRY_FIRST_MS);
  await runTicker('shadows', r.d.ctx);
  assert.deepEqual(r.tmpFiles(), [], 'converted with no new deny');
  assert.equal(r.reg.nonTerminal().filter((x) => x.guards.some((g) => g.name === 'claim:c1')).length, 1);
  // Bounded: a record that keeps failing is retried DENY_RETRY_MAX times, then left to the next deny or attach.
  const b = (await rec.prerecord(gateSeat(), null, 'src/g.ts', 'c2', ['c2'], r.edit('return 1;', 'return 2;'), r.disk(FILE)))!;
  fails = 0;
  (r.reg as { holdOutcome: unknown }).holdOutcome = async () => { fails += 1; throw new Error('registry CAS failed'); };
  assert.equal(await rec.convert(b.id, r.bound), 'deferred');
  for (let i = 0; i < 40; i++) {
    r.d.clock.advance(60_000);
    await runTicker('shadows', r.d.ctx);
  }
  assert.equal(fails, 1 + DENY_RETRY_MAX, 'the first convert and DENY_RETRY_MAX retries');
  assert.equal(r.tmpFiles().length, 1, 'still kept for the next deny or attach');
});

test('concurrent denies on one shadow key (the seat\'s subagents) mint one id and one SHADOW; the second post-image keeps the first edit', async () => {
  const r = rig();
  const rec = new ShadowRecorder(r.d.ctx);
  const seat = gateSeat();
  const [a, b] = await Promise.all([
    rec.prerecord(seat, 'a1', PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE)),
    rec.prerecord(seat, 'a2', PATH, 'c1', ['c1'], r.edit('return 9;', 'return 8;'), r.disk(FILE)),
  ]);
  assert.ok(a !== null && b !== null);
  assert.equal(a.id, b.id, 'one id');
  assert.deepEqual([a.newRecord, b.newRecord], [true, false], 'one new record (INV-ONE-EVENT)');
  const last = r.d.written.get(`${TMP}/deny-${a.id}-2.bin`)!.bytes.toString('utf8');
  assert.ok(last.includes('return 2;') && last.includes('return 8;'), 'the second post-image composes over the first');
});

test('the tmp directory entry is fsynced after the record is created', async () => {
  const r = rig();
  const rec = new ShadowRecorder(r.d.ctx);
  await rec.prerecord(gateSeat(), null, PATH, 'c1', ['c1'], r.edit('return 1;', 'return 2;'), r.disk(FILE));
  const order = r.d.calls.map((c) => c.m).filter((m) => m === 'fs.writeFileExclusive' || m === 'fs.fsyncDir');
  assert.deepEqual(order, ['fs.writeFileExclusive', 'fs.fsyncDir']);
});
