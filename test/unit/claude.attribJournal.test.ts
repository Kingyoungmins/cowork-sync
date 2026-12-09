// test/unit/claude.attribJournal.test.ts — Plan 5 Task 12: the apply journal and the ATTRIBUTION note (06 §3.13 item 1,
// CCI-43, R2-D1), the journal.attribution step and the onApplied subscription.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApplyJournal, appliedRows, subscribeJournal } from '../../src/claude/daemon/attribJournal.js';
import { ReadSets } from '../../src/claude/daemon/post.js';
import { runStep, type StepId } from '../../src/claude/daemon/pipeline.js';
import type { ReplyDraft } from '../../src/claude/daemon/ctx.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import { postCtx, postReq, postSeat, S } from '../helpers/postCtx.js';

const draft = (): ReplyDraft => ({ carrier: 'post', items: [], deny: null, block: null, done: false });
const rec = { path: 'src/a.ts', rows: [40, 44] as const, label: '?', name: 'Minji', held: false };

test('one coalesced ATTRIBUTION ≤ 600 for applies into a full-read file or a ranged read overlapping ± 20 lines', async () => {
  const d = postCtx();
  d.ctx.readSets.recordFull(S, 'src/a.ts');
  // The seat's previous tool call.
  await runStep('journal.attribution' as StepId, postReq({ tool: 'Bash', path: null }), draft(), d.ctx);
  d.clock.advance(10);
  d.journal.record({ ...rec, mono: d.clock.monoMs() });
  const dr = draft();
  await runStep('journal.attribution' as StepId, postReq({ tool: 'Grep', path: null }), dr, d.ctx);
  assert.deepEqual(dr.items.map((i) => [i.code, i.params, i.slot]),
    [['ATTRIBUTION', { path: 'src/a.ts', lines: '40-44', label: '?', name: 'Minji', held: 'false' }, 'attribution']]);
  const dr2 = draft();
  await runStep('journal.attribution' as StepId, postReq({ tool: 'Grep', path: null }), dr2, d.ctx);
  assert.equal(dr2.items.length, 0, 'only applies since the previous tool call');
  // Ranged reads.
  for (const [rows, n] of [[[10, 19], 0], [[25, 30], 1]] as const) {
    const j = new ApplyJournal(() => 100);
    const rs = new ReadSets();
    rs.recordRange(S, 'src/a.ts', rows);
    j.record({ ...rec, mono: 50 });
    assert.equal(j.attributionNote(S, 0, rs) === null ? 0 : 1, n, `range ${rows.join('-')}`);
  }
  // Two applies since the previous call → one note for the newest; a held claim → held.
  const j = new ApplyJournal();
  const rs = new ReadSets();
  rs.recordFull(S, 'src/a.ts');
  j.record({ ...rec, mono: 1 });
  j.record({ ...rec, rows: [50, 51], held: true, label: 'foo', claimId: 'c1', mono: 2 });
  const note = j.attributionNote(S, 0, rs)!;
  assert.deepEqual(note.params, { path: 'src/a.ts', lines: '50-51', label: 'foo', name: 'Minji', held: 'true', claims: 'c1' });
  // PULL_MODE: none.
  const p = postCtx();
  p.ctx.readSets.recordFull(S, 'src/a.ts');
  p.journal.record({ ...rec, mono: p.clock.monoMs() });
  const pd = draft();
  await runStep('journal.attribution' as StepId, postReq({ tool: 'Grep', path: null, seat: postSeat({ flags: ['PULL_MODE'] }) }), pd, p.ctx);
  assert.equal(pd.items.length, 0);
});

test('the journal learns every apply from onApplied: rows from the from→to blob diff, the writer\'s display name, READ_REPLACED instants', async () => {
  assert.deepEqual(appliedRows(Buffer.from('a\nb\nc\n'), Buffer.from('a\nB\nc\n')), [2, 2]);
  assert.deepEqual(appliedRows(Buffer.from('a\n'), Buffer.from('a\nx\ny\n')), [2, 3]);
  assert.equal(appliedRows(Buffer.from('a\n'), Buffer.from('a\n')), null);
  const d = postCtx();
  const subs: Array<(detail: unknown) => void> = [];
  const blobs = new Map([['f'.repeat(40), 'a\nb\nc\n'], ['e'.repeat(40), 'a\nB\nc\n']]);
  const ctx = Object.assign(Object.create(d.ctx) as DaemonCtx, {
    defer: { onApplied: (cb: (detail: unknown) => void) => { subs.push(cb); return () => undefined; } },
    ports: { ...d.ctx.ports, git: { ...d.ctx.ports.git, readBlob: async (o: string) => Buffer.from(blobs.get(o) ?? '') } },
  });
  subscribeJournal(ctx);
  d.ctx.readSets.recordFull(S, 'src/a.ts');
  subs[0]!([{ path: 'src/a.ts', from: 'f'.repeat(40), to: 'e'.repeat(40), writer: 'b'.repeat(32) }]);
  await d.tick(0);
  assert.equal(d.journal.replacedWithin('src/a.ts', 2_000), true);
  assert.equal(d.ctx.readSets.lastApplyInto(S), d.clock.monoMs());
  const note = d.journal.attributionNote(S, Number.NEGATIVE_INFINITY, d.ctx.readSets)!;
  assert.deepEqual(note.params, { path: 'src/a.ts', lines: '2-2', label: '?', name: 'Minji', held: 'false' });
});

test('fix round 1 (item 5): an apply whose rows arrive after the seat\'s next tool call is still noted at the call after', async () => {
  const d = postCtx();
  const subs: Array<(detail: unknown) => void> = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  const ctx = Object.assign(Object.create(d.ctx) as DaemonCtx, {
    defer: { onApplied: (cb: (detail: unknown) => void) => { subs.push(cb); return () => undefined; } },
    ports: { ...d.ctx.ports, git: { ...d.ctx.ports.git, readBlob: async (o: string) => { await gate; return Buffer.from(o === 'f'.repeat(40) ? 'a\nb\n' : 'a\nB\n'); } } },
  });
  subscribeJournal(ctx);
  d.ctx.readSets.recordFull(S, 'src/a.ts');
  subs[0]!([{ path: 'src/a.ts', from: 'f'.repeat(40), to: 'e'.repeat(40), writer: 'b'.repeat(32) }]);   // the apply at t
  d.clock.advance(10);
  const first = draft();
  await runStep('journal.attribution' as StepId, postReq({ tool: 'Grep', path: null }), first, d.ctx);   // rows not journaled yet
  assert.equal(first.items.length, 0);
  d.clock.advance(10);
  release();
  await d.tick(0);                                                     // the rows land now
  d.clock.advance(10);
  const next = draft();
  await runStep('journal.attribution' as StepId, postReq({ tool: 'Grep', path: null }), next, d.ctx);
  assert.deepEqual(next.items.map((i) => i.params['lines']), ['2-2']);
});
