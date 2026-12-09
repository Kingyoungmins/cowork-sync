// test/unit/claude.post.read.test.ts — Plan 5 Task 12: PostToolUse(Read) (handleReadPost: READ lease, read sets, view
// blob, HOLD_IN_FILE, READ_REPLACED, the R5-50 host check) and the in-file notes told after an iteration (scanRecords,
// HumanEdits, the HOLD_MIRROR_REJECTED route), over the postCtx double.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleReadPost, readRows, scanRecords, RecordsTold, HumanEdits } from '../../src/claude/daemon/post.js';
import { routeHoldCode } from '../../src/claude/daemon/events.js';
import { noRegions } from '../../src/claude/daemon/regions.js';
import type { HoldRecord } from '../../src/holds/record.js';
import type { ReadInfo } from '../../src/claude/wire/frames.js';
import { postCtx, postReq, postSeat, folded, oidOf, S, PEER, type PostDouble } from '../helpers/postCtx.js';

const full = (size = 500): ReadInfo => ({ offset: null, limit: null, full: true, enoent: false, size });
const ranged = (offset: number, limit: number): ReadInfo => ({ offset, limit, full: false, enoent: false, size: 100 });
const readReq = (path: string, read: ReadInfo) => postReq({ tool: 'Read', path, read });

function record(d: PostDouble, r: Partial<HoldRecord> & { id: string }): void {
  d.records.push({ rev: 1, owner: PEER, kind: 'PATCH', residence: 'ON_DISK', state: 'ACTIVE', offer: 'none', declines: 0, displaced_by: null, paths: ['src/t.ts'],
    blobs: { h0: {}, h1: {} }, guards: [{ name: 'revert', class: 'DECISION', owner: 'x' }], origin: 'human', cs_ids: [], peer_authors: [], local_only: false,
    age_anchor: { since_rev: 1, anchor_wall_ms: 0, mono_accum_ms: 0 }, proto: 1, ...r } as unknown as HoldRecord);
}

test('a full Read takes a READ lease and joins the full-read set; a ranged Read records its range by raw offset and limit', async () => {
  const d = postCtx();
  d.set.file('src/a.ts', 'x\n');
  await handleReadPost(readReq('src/a.ts', full()), d.ctx);
  assert.equal(d.leases.readsOn('src/a.ts').length, 1);
  assert.ok(d.ctx.readSets.fullReadSet(S).has('src/a.ts'));
  d.set.file('src/b.ts', 'x\n');
  await handleReadPost(readReq('src/b.ts', ranged(100, 50)), d.ctx);
  assert.equal(d.leases.readsOn('src/b.ts').length, 0, 'no lease for a ranged read');
  const rs = d.ctx.readSets;
  assert.equal(rs.overlaps(S, 'src/b.ts', [169, 175]), true);
  assert.equal(rs.overlaps(S, 'src/b.ts', [170, 175]), false);
  assert.equal(rs.overlaps(S, 'src/b.ts', [60, 80]), true);
  assert.equal(rs.overlaps(S, 'src/b.ts', [60, 79]), false);
  d.set.scope('dist/x.js', 'SAVE_ONLY');
  d.set.file('dist/x.js', 'x\n');
  await handleReadPost(readReq('dist/x.js', full()), d.ctx);
  assert.equal(d.leases.readsOn('dist/x.js').length, 0, 'a non-LIVE path gets no lease');
});

test('every Read of a LIVE path sets the view blob from one short read', async () => {
  const d = postCtx();
  d.set.file('src/a.ts', 'one\n');
  await handleReadPost(readReq('src/a.ts', full()), d.ctx);
  assert.equal(d.ctx.views.get(S, 'src/a.ts')!.oid, oidOf('one\n'));
  d.set.file('src/a.ts', 'two\n');
  await handleReadPost(readReq('src/a.ts', ranged(1, 1)), d.ctx);
  assert.equal(d.ctx.views.get(S, 'src/a.ts')!.oid, oidOf('two\n'));
  await handleReadPost(readReq('src/a.ts', { offset: null, limit: null, full: false, enoent: true, size: null }), d.ctx);
  assert.equal(d.ctx.views.get(S, 'src/a.ts'), null, 'ENOENT clears the view blob');
  d.set.file('src/b.ts', 'b\n');
  await handleReadPost(readReq('src/b.ts', full()), d.ctx);
  d.ctx.views.clearSeat(S);
  assert.equal(d.ctx.views.get(S, 'src/b.ts'), null);
  assert.equal(d.refs(), 0, 'every view reference was returned');
});

test('a Read of a file with an ACTIVE PATCH returns HOLD_IN_FILE; ENOENT within 2 s of a writer replace → READ_REPLACED', async () => {
  const d = postCtx();
  record(d, { id: 'H1' });
  d.set.file('src/t.ts', 't\n');
  const out = await handleReadPost(readReq('src/t.ts', full()), d.ctx);
  assert.deepEqual(out.items.map((i) => [i.code, i.params]), [['HOLD_IN_FILE', { path: 'src/t.ts', rid: 'H1', reason: 'revert' }]]);
  const gone = { offset: null, limit: null, full: true, enoent: true, size: null };
  for (const [ago, hit] of [[1_999, true], [2_001, false]] as const) {
    const e = postCtx();
    e.journal.noteReplaced('src/a.ts', e.clock.monoMs());
    e.clock.advance(ago);
    const o = await handleReadPost(readReq('src/a.ts', gone), e.ctx);
    assert.equal(o.items.some((i) => i.code === 'READ_REPLACED'), hit, `${ago} ms`);
    const z = await handleReadPost(readReq('src/a.ts', { ...gone, enoent: false, size: 0 }), e.ctx);
    assert.equal(z.items.some((i) => i.code === 'READ_REPLACED'), hit, `0 bytes, ${ago} ms`);
  }
  const u = postCtx();
  u.journal.noteReplaced('src/new.ts', u.clock.monoMs());
  const o = await handleReadPost(readReq('src/new.ts', gone), u.ctx);
  assert.equal(o.items.length, 0, 'an untracked path → none');
});

test('R5-50 host check: until the unranged Read row count and the offset base are recorded, only read.full is used', async () => {
  const def = { rows: null, offsetBase: null };
  assert.deepEqual(readRows({ offset: 100, limit: 50, full: false }, def), [100, 149]);
  assert.equal(readRows({ offset: null, limit: null, full: true }, def), null);
  assert.deepEqual(readRows({ offset: null, limit: null, full: true }, { rows: 2_000, offsetBase: 1 }), [1, 2_000]);
  assert.deepEqual(readRows({ offset: 0, limit: 10, full: false }, { rows: null, offsetBase: 0 }), [1, 10]);
  const d = postCtx();
  d.set.file('src/a.ts', 'x\n');
  await handleReadPost(readReq('src/a.ts', full()), d.ctx, { rows: 2_000, offsetBase: 1 });
  d.ctx.readSets.clearSeat(S);
  await handleReadPost(readReq('src/a.ts', full()), d.ctx, { rows: 2_000, offsetBase: 1 });
  d.ctx.readSets.clearSeat(S);
  await handleReadPost(readReq('src/a.ts', ranged(0, 10)), d.ctx, { rows: null, offsetBase: 0 });
  assert.equal(d.ctx.readSets.overlaps(S, 'src/a.ts', [31, 40]), false, 'recorded [1, 10], not [0, 9] widened');
  assert.equal(d.ctx.readSets.overlaps(S, 'src/a.ts', [30, 40]), true);
});

test('a fold-rejected hold op → HOLD_MIRROR_REJECTED exactly once at the creating seat\'s next hook (a bare seat-id origin)', () => {
  const d = postCtx();
  record(d, { id: 'P1', kind: 'PIN', origin: S, cs_ids: [`${S}/1`] });
  const raise = { code: 'HOLD_MIRROR_REJECTED', params: { hold_id: 'P1' } } as never;
  routeHoldCode(raise, d.ctx);
  routeHoldCode(raise, d.ctx);
  assert.deepEqual(d.events.map((e) => [e.seat, e.code, e.params]), [[S, 'HOLD_MIRROR_REJECTED', { rid: 'P1' }]]);
  // With S ended, the next seat to hook gets it (addFirst).
  const e = postCtx();
  e.set.seat({ ...postSeat(), ended: true } as never);
  record(e, { id: 'P2', kind: 'PIN', origin: S });
  routeHoldCode({ code: 'HOLD_MIRROR_REJECTED', params: { hold_id: 'P2' } } as never, e.ctx);
  assert.deepEqual(e.events.map((x) => x.seat), ['*first*']);
});

test('a record created from the seat\'s own change is told once, and a PIN\'s paths once per turn', () => {
  const d = postCtx();
  const told = new RecordsTold();
  record(d, { id: 'R1', origin: S, paths: ['src/t.ts'] });
  scanRecords(d.ctx, told);
  scanRecords(d.ctx, told);
  assert.deepEqual(d.events.map((e) => [e.code, e.params]), [['OWN_CHANGE_HELD', { rid: 'R1', path: 'src/t.ts', reason: 'revert' }]]);
  assert.deepEqual(d.items.forTurn(S), [{ agentId: null, kind: 'recorded', id: 'R1' }]);
  d.events.length = 0;
  record(d, { id: 'P3', kind: 'PIN', origin: S, cs_ids: [`${S}/3`], paths: ['a.ts', 'b.ts'], guards: [{ name: 'claim:c1', class: 'DECISION', owner: 'x' }] });
  scanRecords(d.ctx, told);
  scanRecords(d.ctx, told);
  assert.deepEqual(d.events.map((e) => [e.code, (e.params as { path: string }).path]), [['HOLD_PIN_CONTEXT', 'a.ts'], ['HOLD_PIN_CONTEXT', 'b.ts']]);
  d.set.seat(postSeat({ promptId: 'p2' }));
  scanRecords(d.ctx, told);
  assert.equal(d.events.length, 4, 'once more in the next turn');
});

test('a human edit inside an own claim is told to that seat, not raised as K5', async () => {
  const d = postCtx();
  d.set.regions({ claimViewOf: () => [folded('k1', 'src/f.ts', { peer: PEER, seat: S }, { simple: 'foo', spec: '10-20' })] });
  const h = new HumanEdits(d.ctx);
  await h.observe([{ path: 'src/f.ts', rows: [12, 13] }]);
  await h.observe([{ path: 'src/f.ts', rows: [12, 13] }]);
  assert.deepEqual(d.events.map((e) => [e.seat, e.code, e.params]), [[S, 'HUMAN_EDIT_OWN_CLAIM', { label: 'foo', a: 12, b: 13 }]]);
  assert.equal(d.events.some((e) => e.code.includes('BREACH')), false, 'no breach event');
  const e = postCtx();
  e.set.regions({ claimViewOf: noRegions.claimViewOf });
  await new HumanEdits(e.ctx).observe([{ path: 'src/f.ts', rows: [12, 13] }]);
  assert.equal(e.events.length, 0, 'noRegions: nothing');
});
