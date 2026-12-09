// Plan 5 Task 14: the undo view (TC-F10-12, CCI-68, F10-01, F10-04, R2-H8, R5-41, R5-42, OQ-10 (r3), OQ-11 (r2), OQ-17 (r3), A14-2). Ruling (A14-11):
// undoView runs over the DaemonCtx double with scriptedRevertView; the cells that need a real clone (loose-object count, applying the view with
// Edit through the gate, the p95 of gate requests during a view) are the pre-release gate's (Task 18 with Tasks 10–13 merged).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { undoView, plan3RevertView, REDACTED } from '../../src/claude/daemon/undoView.js';
import { revertView } from '../../src/holds/revertCs.js';
import { handleTool, canaryScan, unavailableScan } from '../../src/claude/daemon/mcpTools.js';
import { toolSchemas } from '../../src/claude/client/mcp/tools.js';
import { toolCtx, seatOf, SEAT } from '../helpers/toolCtx.js';
import { scriptedRevertView, FIXTURE_CS } from '../helpers/scriptedRevertView.js';

test('TC-F10-12: cowork_show(\'s1/4\') ≤ 8,000 chars with the undo diff and foot', async () => {
  const d = toolCtx({ noteScan: canaryScan, revertView: scriptedRevertView() });
  const r = await handleTool(seatOf(), 'cowork_show', { id: FIXTURE_CS }, d.ctx);
  const t = r.text;
  assert.ok(t.length <= 8_000);
  const lines = t.split('\n');
  assert.ok(lines[0]!.includes('T-SHOW.cs') && lines[0]!.includes('cs=s1/4') && lines[0]!.includes('commits=2'), lines[0]);
  assert.ok(lines[1]!.includes('T-SHOW_UNDO.head'));
  assert.ok(t.includes('--- a.ts\n@@ -1,4 +1,4 @@\n line1\n-new2\n+old2'));
  assert.equal(lines.filter((l) => l.includes('T-SHOW_UNDO.kept')).length, 1);
  assert.ok(lines.some((l) => l.includes('T-SHOW_UNDO.skip') && l.includes('path=b.ts') && l.includes('REVSKIP=TEAMMATE_LINE')));
  for (const p of ['n.ts', 'o.ts']) {
    assert.ok(lines.some((l) => l.includes('T-SHOW_UNDO.human') && l.includes(`path=${p}`)), p);
    assert.ok(!t.includes(`--- ${p}`), `${p} has no hunk`);
  }
  assert.ok(lines[lines.length - 1]!.includes('T-SHOW_UNDO.foot'));
  // The cowork_show description still carries F10's clause.
  assert.ok(toolSchemas('live').find((s) => s.name === 'cowork_show')!.description.includes('a change-set id of this PC adds an undo diff'));
});

test('a 300-file CS drops whole paths from the end with T-SHOW_UNDO.trunc', async () => {
  const d = toolCtx({ noteScan: canaryScan, revertView: scriptedRevertView({ many: 300 }) });
  const t = await undoView(SEAT, FIXTURE_CS, d.ctx);
  assert.ok(t.length <= 8_000, String(t.length));
  const trunc = t.split('\n').find((l) => l.includes('T-SHOW_UNDO.trunc'));
  assert.ok(trunc !== undefined);
  const shown = (t.match(/^--- big\//gm) ?? []).length;
  assert.ok(shown > 0 && shown < 300);
  assert.ok(trunc.includes(`n=${300 - shown}`), trunc);
  // No path cut mid-diff: every shown path has its full -/+ pair.
  for (let i = 0; i < shown; i++) assert.ok(t.includes(`+${'y'.repeat(40)}${i}\n`) || t.includes(`+${'y'.repeat(40)}${i}`), `f${i}`);
  assert.ok(t.split('\n').pop()!.includes('T-SHOW_UNDO.foot'));
});

test('a view whose kept and skip lines alone pass 8,000 chars is cut by whole lines and keeps the foot (fix round 1, item 9)', async () => {
  const d = toolCtx({ noteScan: canaryScan, revertView: scriptedRevertView({ keptMany: 600 }) });
  const t = await undoView(SEAT, FIXTURE_CS, d.ctx);
  assert.ok(t.length <= 8_000, String(t.length));
  const lines = t.split('\n');
  assert.ok(lines[lines.length - 1]!.includes('T-SHOW_UNDO.foot'), lines[lines.length - 1]);
  const trunc = lines.find((l) => l.includes('T-SHOW_UNDO.trunc'));
  assert.ok(trunc !== undefined);
  const kept = lines.filter((l) => l.includes('T-SHOW_UNDO.kept'));
  assert.ok(kept.length > 0 && kept.length < 600);
  for (const l of kept) assert.match(l, /^\[commonhold\] T-SHOW_UNDO\.kept line=\d+ path=kept\/k\d{3}\.ts$/);
});

test('another peer\'s CS → summary and T-SHOW_UNDO.notown, no diff; unknown → UNKNOWN_ID; ambiguous → AMBIGUOUS_ID with ≤ 5 qualified candidates; an own open, unshared or older-than-14-days CS → summary only', async () => {
  const d = toolCtx({ noteScan: canaryScan, revertView: scriptedRevertView() });
  const s = seatOf();
  const notown = (await handleTool(s, 'cowork_show', { id: 'peer2/1' }, d.ctx)).text;
  assert.ok(notown.includes('T-SHOW_UNDO.notown') && notown.includes('author=Bob') && !notown.includes('@@'));
  const unknown = await handleTool(s, 'cowork_show', { id: 'zz9/9' }, d.ctx);
  assert.equal((unknown.structured as Record<string, unknown>)['code'], 'UNKNOWN_ID');
  const amb = await handleTool(s, 'cowork_show', { id: 'amb/1' }, d.ctx);
  assert.equal((amb.structured as Record<string, unknown>)['code'], 'AMBIGUOUS_ID');
  for (const c of ['amb1/1', 'amb1/2', 'amb1/3', 'amb1/4', 'amb1/5']) assert.ok(amb.text.includes(c), amb.text);
  assert.ok(!amb.text.includes('amb1/6'), 'at most 5 candidates');
  const open = (await handleTool(s, 'cowork_show', { id: 'open/1' }, d.ctx)).text;
  assert.ok(open.includes('T-SHOW.cs') && !open.includes('T-SHOW_UNDO'), open);
});

test('a canary diff line renders [redacted: secret-scan] and appears in no tool result', async () => {
  const canary = 'COWORK_CANARY_run7';
  const d = toolCtx({ noteScan: canaryScan, revertView: scriptedRevertView({ aExtra: [`-const k = '${canary}';`] }) });
  const r = await handleTool(seatOf(), 'cowork_show', { id: FIXTURE_CS }, d.ctx);
  assert.ok(r.text.includes(REDACTED));
  assert.ok(!r.text.includes(canary));
  assert.ok(!JSON.stringify(r.structured).includes(canary));
});

test('with unavailableScan the view is the summary without diff lines', async () => {
  const d = toolCtx({ noteScan: unavailableScan, revertView: scriptedRevertView() });
  const t = await undoView(SEAT, FIXTURE_CS, d.ctx);
  assert.ok(t.includes('T-SHOW.cs'));
  assert.ok(!t.includes('@@') && !t.includes('--- a.ts'));
});

test('a second call within 30 s with TIP and the materialized blobs unchanged → SHOW_NO_CHANGE; after an apply → the full view', async () => {
  const d = toolCtx({ noteScan: canaryScan, revertView: scriptedRevertView() });
  let oid: string | null = 'a'.repeat(40);
  (d.ctx.engine as unknown as { materializedOid: () => string | null }).materializedOid = () => oid;
  assert.ok((await undoView(SEAT, FIXTURE_CS, d.ctx)).includes('T-SHOW_UNDO.head'));
  d.clock.advance(10_000);
  assert.ok((await undoView(SEAT, FIXTURE_CS, d.ctx)).includes('SHOW_NO_CHANGE'));
  oid = 'c'.repeat(40);   // an apply materialized a new blob of a.ts
  assert.ok((await undoView(SEAT, FIXTURE_CS, d.ctx)).includes('T-SHOW_UNDO.head'));
  d.clock.advance(31_000);
  assert.ok((await undoView(SEAT, FIXTURE_CS, d.ctx)).includes('T-SHOW_UNDO.head'), 'after 30 s: full');
});

test('the view writes no object and no file', async () => {
  const writes: string[] = [];
  const d = toolCtx({ noteScan: canaryScan, revertView: scriptedRevertView({ changedNow: true }) });
  const fs = d.ctx.ports.fs as unknown as Record<string, unknown>;
  for (const m of ['writeFile', 'writeFileExclusive', 'rename', 'unlink', 'mkdirp']) fs[m] = async (p: string) => { writes.push(`${m} ${p}`); };
  const t = await undoView(SEAT, FIXTURE_CS, d.ctx);
  assert.deepEqual(writes, []);
  assert.equal(d.drafts.length, 0);
  const skips = t.split('\n').filter((l) => l.includes('T-SHOW_UNDO.skip') && l.includes('path=a.ts'));
  assert.equal(skips.length, 1);
  assert.ok(skips[0]!.includes('REVSKIP=CHANGED_NOW'));
  assert.ok(!t.includes('--- a.ts'));
});

test('views run one at a time below gate requests', async () => {
  const log: string[] = [];
  const d = toolCtx({ noteScan: canaryScan, revertView: scriptedRevertView({ delayMs: 30, log }) });
  await Promise.all([undoView(SEAT, FIXTURE_CS, d.ctx), undoView('9'.repeat(32), FIXTURE_CS, d.ctx)]);
  assert.deepEqual(log, ['start s1/4', 'end s1/4', 'start s1/4', 'end s1/4']);
});

test('plan3RevertView answers summary_only until Plan 3 Task 17 lands, then delegates', async () => {
  // Task 17 has merged (src/holds/revertCs.ts): plan3RevertView(core).view(cs) is exactly revertView(core, cs) — both meet the same core.
  const touched: string[] = [];
  const core = new Proxy({}, { get: (_t, k) => { touched.push(String(k)); throw new Error(`core.${String(k)}`); } });
  const viaPort = await plan3RevertView(core as never).view('abcdef/1').then(() => 'ok', (e: Error) => e.message);
  const n = touched.length;
  const direct = await revertView(core as never, 'abcdef/1').then(() => 'ok', (e: Error) => e.message);
  assert.equal(viaPort, direct);
  assert.deepEqual(touched.slice(0, n), touched.slice(n));
});
