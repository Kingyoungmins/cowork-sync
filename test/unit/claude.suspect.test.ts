// test/unit/claude.suspect.test.ts — Plan 5 Task 11: the SUSPECT self-guard (suspectNow, refreshForSuspect; PRO-37 gate half,
// CCI-17, R5-06, Q-5 (b), C5) and row 12 of regionRows over a scripted RegionsPort (06 test 13, TC-CCI-04, R1-406, BL2-07 (a)).
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { suspectNow, refreshForSuspect } from '../../src/claude/daemon/suspect.js';
import { evaluateEdit } from '../../src/claude/daemon/gate.js';
import { C } from '../../src/claude/wire/constants.js';
import { GatedClock } from '../helpers/gatedClock.js';
import { gateCtx, editReq, SEAT, PEER } from '../helpers/gateCtx.js';
import type { EngineView } from '../../src/claude/daemon/engineView.js';
import type { Anchor } from '../../src/ports/clock.js';
import type { ClaimViewCopy, ConfirmResultCopy, ViewClaimCopy } from '../../src/claude/daemon/claudeDaemon.js';
import { k2Hits } from '../../src/claude/daemon/post.js';
import type { InflightLease } from '../../src/claude/daemon/leases.js';

const anchorsView = (a: { lastFetch: Anchor | null; lastPush: Anchor | null; suspendGapMs: number }): EngineView => ({ ownAnchors: () => a }) as unknown as EngineView;

test('suspectNow: own last fetch or push older than 60 s by max(Δwall, Δmono), or a suspend gap over 5 s', () => {
  const clock = new GatedClock({ startMono: 1_000_000 });
  const at = (ageMono: number, ageWall = ageMono): Anchor => ({ mono: clock.monoMs() - ageMono, wall: clock.wallMs() - ageWall });
  assert.equal(suspectNow(anchorsView({ lastFetch: at(60_000), lastPush: null, suspendGapMs: 0 }), clock), false);
  assert.equal(suspectNow(anchorsView({ lastFetch: at(60_001), lastPush: null, suspendGapMs: 0 }), clock), true);
  assert.equal(suspectNow(anchorsView({ lastFetch: at(90_000), lastPush: at(60_000), suspendGapMs: 0 }), clock), false, 'the newest of fetch and push decides');
  assert.equal(suspectNow(anchorsView({ lastFetch: null, lastPush: null, suspendGapMs: 0 }), clock), true, 'both null');
  assert.equal(suspectNow(anchorsView({ lastFetch: at(10_000, 61_000), lastPush: null, suspendGapMs: 0 }), clock), true, 'Δmono 10,000 with Δwall 61,000');
  assert.equal(suspectNow(anchorsView({ lastFetch: at(1_000), lastPush: null, suspendGapMs: 5_001 }), clock), true, 'a suspend gap over 5 s with a fresh fetch');
  assert.equal(suspectNow(anchorsView({ lastFetch: at(1_000), lastPush: null, suspendGapMs: 5_000 }), clock), false);
});

test('refreshForSuspect: extend{7000} before any await, the fetch joined, fresh or timeout at 5 s', async () => {
  const clock = new GatedClock({ startMono: 1_000_000 });
  const ext: number[] = [];
  let resolveFetch!: () => void;
  let fetches = 0;
  const engine = { freshFetch: () => { fetches += 1; return new Promise<void>((r) => { resolveFetch = r; }); } };
  const p = refreshForSuspect(engine, (ms) => { ext.push(ms); return true; }, clock);
  assert.deepEqual(ext, [C.SUSPECT_DEADLINE_MAX_MS], 'extended synchronously, before the first await');
  assert.equal(fetches, 1);
  clock.advance(1_200);
  resolveFetch();
  assert.equal(await p, 'fresh');
  // Not done by 5,000 ms → timeout.
  const q = refreshForSuspect({ freshFetch: () => new Promise<void>(() => undefined) }, () => true, clock);
  clock.advance(C.SUSPECT_FETCH_WAIT_MS - 1);
  await Promise.resolve();
  let settled = false;
  void q.then(() => { settled = true; });
  await new Promise((r) => setImmediate(r));
  assert.equal(settled, false, 'still waiting at 4,999 ms');
  clock.advance(1);
  assert.equal(await q, 'timeout');
});

// ---- row 12 through evaluateEdit -----------------------------------------------------------------------------------

const claim = (claimId: string, seat: string, o: Partial<ViewClaimCopy> = {}): ViewClaimCopy => ({
  claimId, path: 'src/f.ts', holder: { peer: PEER, seat, epoch: 'e1', agent: '' }, granularity: 'symbol',
  label: { kind: 'function', qualname: 'foo', simple: 'foo', type: '', disc: '' }, regionSpec: 'foo', csId: 'cs1',
  source: { kind: 'folded', anchor: 'd'.repeat(40), anchorBlob: null, ranges: [[1, 3]], tombstones: [] },
  order: { tier: 0, a: 1, b: 1 }, grant: null, reservedForReq: null, ...o,
});
const viewOf = (claims: ViewClaimCopy[]): ClaimViewCopy => ({ tip: 'e'.repeat(40) as ClaimViewCopy['tip'], claims });

function suspectRig(o: { suspect: boolean; stale: boolean }) {
  const d = gateCtx();
  const clock = new GatedClock({ startMono: 1_000_000 });
  (d.ctx.ports as { clock: unknown }).clock = clock;
  d.set.file('src/f.ts', 'function foo() {\n  return 1;\n}\n');
  // Own last fetch: fresh (5 s) or stale (61 s).
  const age = o.stale ? 61_000 : 5_000;
  (d.ctx.engine as unknown as { ownAnchors: () => unknown }).ownAnchors = () => ({ lastFetch: { mono: clock.monoMs() - age, wall: clock.wallMs() - age }, lastPush: null, suspendGapMs: 0 });
  let view = viewOf([claim('c5', SEAT)]);
  d.set.regions({ claimView: () => view, verifiedLabel: (id) => (id === 'c5' ? { kind: 'function', qualname: 'parse', simple: 'parse', type: '', disc: '' } : null) });
  d.set.predict({ status: 'located', diskLines: [[2, 2]], ownTouches: [{ claimId: 'c5', suspect: o.suspect, granted: false }] });
  let fetchDone!: () => void;
  const fetchCalls: number[] = [];
  (d.ctx.engine as unknown as { freshFetch: () => Promise<void> }).freshFetch = () => { fetchCalls.push(clock.monoMs()); return new Promise<void>((r) => { fetchDone = r; }); };
  const ext: Array<{ ms: number; at: number }> = [];
  let extended = false;
  const extend = (ms: number): boolean => { ext.push({ ms, at: clock.monoMs() }); if (extended) return false; extended = true; return true; };
  return { d, clock, ext, extend, fetchCalls, setView: (v: ClaimViewCopy) => { view = v; }, done: () => fetchDone() };
}

/** Steps the gated clock until `p` settles (10 ms at a time, the freed work reaching its next stop), at most `maxMs`. */
async function drive<T>(clock: GatedClock, p: Promise<T>, maxMs: number, at?: { ms: number; fn: () => void }): Promise<T> {
  let out: { v: T } | null = null;
  void p.then((v) => { out = { v }; });
  const start = clock.monoMs();
  for (let i = 0; i < 2_000 && out === null && clock.monoMs() - start <= maxMs; i++) {
    await new Promise((r) => setImmediate(r));
    if (out !== null) break;
    if (at !== undefined && clock.monoMs() - start >= at.ms) { at.fn(); at = undefined; continue; }
    clock.advance(10);
  }
  return out === null ? p : (out as { v: T }).v;
}

test('SUSPECT: extend within 100 ms, ≤ 7 s total; claim lost → SUSPECT_LOST; still held → passes; network blocked → G1', async () => {
  // A suspect own touch, the fresh view still holding c5 for S → continues at row 13 on a fresh predict (G2 here).
  {
    const r = suspectRig({ suspect: true, stale: false });
    const t0 = r.clock.monoMs();
    const o = await drive(r.clock, evaluateEdit(editReq('src/f.ts'), r.d.ctx, r.extend), 7_000, { ms: 1_200, fn: r.done });
    assert.equal(o.g, 'G2');
    assert.equal(r.ext.length, 1);
    assert.equal(r.ext[0]!.ms, 7_000);
    assert.ok(r.ext[0]!.at - t0 <= C.SUSPECT_EXTEND_WITHIN_MS, 'extend within 100 ms of receipt');
    assert.equal(r.d.predicts.length, 2, 'a fresh predict after the refresh');
    assert.ok(r.clock.monoMs() - t0 <= 7_000);
  }
  // Not suspect-marked but this PC is stale (suspectNow) → the same row applies; the fresh view shows c5 held by T → SUSPECT_LOST.
  {
    const r = suspectRig({ suspect: false, stale: true });
    const o = await drive(r.clock, evaluateEdit(editReq('src/f.ts'), r.d.ctx, r.extend), 7_000, { ms: 1_200, fn: () => { r.setView(viewOf([claim('c5', '2'.repeat(32))])); r.done(); } });
    assert.ok(o.g === 'G1');
    assert.equal(o.code, 'SUSPECT_LOST');
    assert.equal(o.params['label'], 'parse');
    assert.ok(typeof o.params['dur_s'] === 'number' && o.params['dur_s'] >= 61, 'dur_s = this PC\'s own staleness in whole seconds');
    assert.equal(o.record, null);
  }
  // The fresh view shows c5 STALE (gone from the claim view) → SUSPECT_LOST.
  {
    const r = suspectRig({ suspect: true, stale: false });
    const o = await drive(r.clock, evaluateEdit(editReq('src/f.ts'), r.d.ctx, r.extend), 7_000, { ms: 1_200, fn: () => { r.setView(viewOf([])); r.done(); } });
    assert.ok(o.g === 'G1' && o.code === 'SUSPECT_LOST');
  }
  // The fetch not done by 5,000 ms → SUSPECT_LOST, total ≤ 7,000 ms from receipt.
  {
    const r = suspectRig({ suspect: true, stale: false });
    const t0 = r.clock.monoMs();
    const o = await drive(r.clock, evaluateEdit(editReq('src/f.ts'), r.d.ctx, r.extend), 7_000);
    assert.ok(o.g === 'G1' && o.code === 'SUSPECT_LOST');
    assert.ok(r.clock.monoMs() - t0 <= 7_000);
  }
  // No own touch: no extend, no fetch (only row 12 may extend).
  {
    const r = suspectRig({ suspect: true, stale: true });
    r.d.set.predict({ status: 'located', diskLines: [[2, 2]], ownTouches: [] });
    const o = await evaluateEdit(editReq('src/f.ts'), r.d.ctx, r.extend);
    assert.equal(o.g, 'G2');
    assert.equal(r.ext.length, 0);
    assert.equal(r.fetchCalls.length, 0);
  }
});

test('with noRegions every edit is G2 (no foreign claim exists)', async () => {
  const d = gateCtx();
  const ext: number[] = [];
  // Every row-12 precondition except an own touch: this PC stale, a suspend gap.
  (d.ctx.engine as unknown as { ownAnchors: () => unknown }).ownAnchors = () => ({ lastFetch: null, lastPush: null, suspendGapMs: 60_000 });
  for (let i = 0; i < 100; i++) {
    const path = `src/n${i}.ts`;
    d.set.file(path, `x ${i}\n`);
    const o = await evaluateEdit(editReq(path, { toolUseId: `tu${i}` }), d.ctx, (ms) => { ext.push(ms); return true; });
    assert.equal(o.g, 'G2', path);
  }
  assert.deepEqual(ext, [], 'none extends');
  assert.equal(d.calls.filter((c) => c.m === 'shadows.prerecord').length, 0, 'no SHADOW, no deny.prerecord');
});

// ---- fix round 1 --------------------------------------------------------------------------------------------------

test('fix round 1 (item 3): after a SUSPECT refresh the INFLIGHT lease carries the fresh claim view; a foreign claim F folded during the suspend is K2 at Post', async () => {
  const r = suspectRig({ suspect: true, stale: false });
  const F = claim('cF', '9'.repeat(32), { holder: { peer: 'f'.repeat(32), seat: '9'.repeat(32), epoch: 'e1', agent: '' } });
  const o = await drive(r.clock, evaluateEdit(editReq('src/f.ts'), r.d.ctx, r.extend), 7_000, { ms: 1_200, fn: () => { r.setView(viewOf([claim('c5', SEAT), F])); r.done(); } });
  assert.equal(o.g, 'G2');
  const lease = (o as { lease: InflightLease }).lease;
  assert.ok(lease.view?.claims.some((c) => c.claimId === 'cF'), 'the lease holds the fresh view, the one its tentative fence came from');
  const res: ConfirmResultCopy = { status: 'confirmed', hunksInBase: [], touches: [{ claimId: 'cF', holder: { peer: 'f'.repeat(32), seat: '9'.repeat(32), epoch: 'e1', agent: '' } as never, reason: 'overlap' }],
    localTouches: [], drafts: [], notOwnContained: [] };
  assert.deepEqual(k2Hits(r.d.ctx, SEAT, 'src/f.ts', res, lease.view).map((h) => h.claimId), ['cF'], 'K2 at Post sees F');
});

test('fix round 1 (minor): this PC suspect and an own claim on the path → extend within 100 ms, before the row 8 wait and once only', async () => {
  const r = suspectRig({ suspect: false, stale: true });
  (r.d.ctx.engine as unknown as { pathState: () => Promise<string> }).pathState = async () => { await r.clock.sleep(500); return 'idle'; };
  const t0 = r.clock.monoMs();
  const o = await drive(r.clock, evaluateEdit(editReq('src/f.ts'), r.d.ctx, r.extend), 7_000, { ms: 1_200, fn: r.done });
  assert.equal(o.g, 'G2');
  assert.equal(r.ext.length, 1, 'extended once');
  assert.ok(r.ext[0]!.at - t0 <= C.SUSPECT_EXTEND_WITHIN_MS, `extend within 100 ms of receipt (at +${r.ext[0]!.at - t0} ms; row 8 waited 500 ms)`);
});

test('fix round 1 (minor): refreshForSuspect aborts its freshFetch waiter at the 5 s timeout', async () => {
  const clock = new GatedClock({ startMono: 1_000_000 });
  let signal: AbortSignal | undefined;
  const q = refreshForSuspect({ freshFetch: (s?: AbortSignal) => { signal = s; return new Promise<void>(() => undefined); } }, () => true, clock);
  clock.advance(C.SUSPECT_FETCH_WAIT_MS);
  assert.equal(await q, 'timeout');
  assert.equal(signal?.aborted, true, 'the timed-out waiter is removed from the engine');
});

// ---- fix round 2 --------------------------------------------------------------------------------------------------

test('fix round 2 (item 1): a peer apply lands during row 8\'s wait after the early extend → the lease\'s pre-image (the K1 base) and row 9\'s predict are read after the wait', async () => {
  const r = suspectRig({ suspect: false, stale: true });
  const after = 'function foo() {\n  return 2;\n}\n// peer line\n';
  (r.d.ctx.engine as unknown as { pathState: () => Promise<string> }).pathState = async () => {
    await r.clock.sleep(500);
    r.d.set.file('src/f.ts', after);   // the writer's write group applies a peer's lines to the path during the wait
    return 'idle';
  };
  const t0 = r.clock.monoMs();
  const o = await drive(r.clock, evaluateEdit(editReq('src/f.ts'), r.d.ctx, r.extend), 7_000, { ms: 1_200, fn: r.done });
  assert.equal(o.g, 'G2');
  assert.equal(r.ext.length, 1, 'still extended once');
  assert.ok(r.ext[0]!.at - t0 <= C.SUSPECT_EXTEND_WITHIN_MS, 'still extended within 100 ms');
  const lease = (o as { lease: InflightLease }).lease;
  assert.equal(lease.preHeld?.bytes.toString('utf8'), after, 'the pre-image holds the peer apply');
  const oid = createHash('sha1').update(`blob ${Buffer.byteLength(after)}\0`).update(after).digest('hex');
  const last = r.d.predicts[r.d.predicts.length - 1]!;
  assert.deepEqual(last.disk, { kind: 'disk', path: 'src/f.ts', oid }, 'row 9 (and row 12\'s refresh) predict on the bytes after the wait');
  assert.ok(r.d.predicts.every((q, i) => i === 0 || (q.disk as { oid?: string }).oid === oid), 'only the early decision predicted on the old bytes');
});
