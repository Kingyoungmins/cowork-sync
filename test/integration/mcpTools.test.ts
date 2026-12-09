// Plan 5 Task 14: handleTool and outboxCoord (06 #37, R2-H2…R2-H14, R5-10, R5-41, R5-42, X-22, X-39, SEC-27, A14-4, A14-6). Ruling (A14-11):
// these cells run handleTool over the DaemonCtx double of test/helpers/toolCtx.ts with scripted RegionsPort/CoordToolsPort/WakeScopePort doubles
// (X-20, X-39 signatures); the cells that need a real engine (the board landing after a FREEZE lift, the restore's disk write) are the
// pre-release gate's (Task 18 with Task 9's Engine.setFreezeReason).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { handleTool, outboxCoord, unavailableScan, canaryScan, requestDisplayId, type McpToolResult } from '../../src/claude/daemon/mcpTools.js';
import type { CoordToolsPort, ToolResult } from '../../src/claude/daemon/claudeDaemon.js';
import type { Json } from '../../src/board/canonicalJson.js';
import { TOOL_NAMES } from '../../src/claude/client/mcp/tools.js';
import { toolCtx, record, seatOf, viewClaim, SEAT, OTHER, PEER } from '../helpers/toolCtx.js';
import { noteConfirmedInTurn } from '../../src/claude/daemon/turnConfirmed.js';
import { COLLIDING_ULIDS, COLLIDING_DISPLAY } from '../fixtures/displayIdCollision.js';
import { H } from '../../src/board/ids.js';
import { hunks } from '../../src/regions/mapper.js';
import { lineArray } from '../../src/regions/lines.js';

const R1 = '01JREC00000000000000000001';
const R2 = '01JREC00000000000000000002';
const code = (r: McpToolResult): string | null => ((r.structured as Record<string, Json>)['code'] as string | undefined) ?? null;
const field = (r: McpToolResult, k: string): Json | undefined => (r.structured as Record<string, Json>)[k];
const okOf = (r: McpToolResult): boolean => (r.structured as Record<string, Json>)['ok'] === true;
const refusedWith = (r: McpToolResult, c: string): void => {
  assert.equal(code(r), c, r.text);
  assert.equal((r.structured as Record<string, Json>)['ok'], false);
  assert.ok(!('isError' in (r.structured as object)));
  assert.ok(r.text.length <= 400);
};

test('06 #37: every refusal code is a non-error result', async () => {
  const d = toolCtx({ noteScan: unavailableScan });
  const s = seatOf();
  d.set.records([
    record(R1, { origin: OTHER }), record(R2, { state: 'RESOLVED_DISCARD' }),
    record(COLLIDING_ULIDS[0]), record(COLLIDING_ULIDS[1]),
    record('01JREC00000000000000000003', { guards: [{ name: 'quarantine-review', class: 'DECISION', owner: 'SEC' }] }),
    record('01JREC00000000000000000004', { paths: ['src/m.ts'] }),
  ]);
  d.set.claims([viewClaim('aaaaaaaaaaaaaaaa', 'src/m.ts', OTHER), viewClaim('bbbbbbbbbbbbbbbb', 'src/m.ts', '3'.repeat(32))]);
  refusedWith(await handleTool(s, 'cowork_request', { rid: R1, mode: 'handoff' }, d.ctx), 'NOT_OWN_RECORD');
  refusedWith(await handleTool(s, 'cowork_request', { rid: R2, mode: 'handoff' }, d.ctx), 'TERMINAL_RECORD');
  assert.equal(requestDisplayId(COLLIDING_ULIDS[0]), COLLIDING_DISPLAY);
  assert.equal(requestDisplayId(COLLIDING_ULIDS[1]), COLLIDING_DISPLAY);
  refusedWith(await handleTool(s, 'cowork_request', { rid: COLLIDING_DISPLAY, mode: 'go_first' }, d.ctx), 'AMBIGUOUS_ID');
  refusedWith(await handleTool(s, 'cowork_request', { rid: '01JREC00000000000000000003', mode: 'handoff' }, d.ctx), 'QUARANTINE_HUMAN_ONLY');
  refusedWith(await handleTool(s, 'cowork_request', { rid: '01JREC00000000000000000004', mode: 'handoff' }, d.ctx), 'MULTI_HOLDER');
  // 06 section 3.16.3: exactly one holder seat, and a PATCH/PIN record (fix round 1, item 4).
  d.set.records([record('01JREC00000000000000000005', { paths: ['src/free.ts'] }), record('01JREC00000000000000000006', { kind: 'INCOMING', residence: 'ON_DISK', state: 'ACTIVE' })]);
  d.set.claims([viewClaim('aaaaaaaaaaaaaaaa', 'src/a.ts', OTHER)]);
  for (const mode of ['go_first', 'handoff']) refusedWith(await handleTool(s, 'cowork_request', { rid: '01JREC00000000000000000005', mode }, d.ctx), 'MULTI_HOLDER');
  refusedWith(await handleTool(s, 'cowork_request', { rid: '01JREC00000000000000000006', mode: 'handoff' }, d.ctx), 'NOT_OWN_RECORD');
  assert.equal(d.drafts.filter((x) => x['type'] === 'request').length, 0, 'no request op without exactly one holder');
  refusedWith(await handleTool(s, 'cowork_note', { text: 'hi' }, d.ctx), 'NOTE_SCAN_UNAVAILABLE');
  refusedWith(await handleTool(s, 'cowork_show', { id: 'nope' }, d.ctx), 'UNKNOWN_ID');
  d.set.release({ drafts: [], refused: [{ claimId: 'cccccccccccccccc', why: 'not_own' }] });
  refusedWith(await handleTool(s, 'cowork_release', { claim_id: 'cccccccccccccccc' }, d.ctx), 'NOT_OWN_CLAIM');
  d.set.release({ drafts: [], refused: [{ claimId: 'cccccccccccccccc', why: 'unlanded' }] });
  refusedWith(await handleTool(s, 'cowork_release', { claim_id: 'cccccccccccccccc' }, d.ctx), 'RELEASE_UNLANDED');
  const canary = toolCtx({ noteScan: canaryScan });
  refusedWith(await handleTool(s, 'cowork_note', { text: 'see COWORK_CANARY_x1' }, canary.ctx), 'NOTE_SECRET_HIT');
  assert.equal(canary.drafts.length, 0, 'nothing filed');
  // cowork_respond on a request addressed to another seat: the port's refusal (Plan 6's CoordTools shape) maps to the frame result.
  const port: CoordToolsPort = { ...outboxCoord(d.ctx), respond: async (): Promise<ToolResult> => ({ ok: false, code: 'NOT_ADDRESSED_TO_SEAT', text: 'x' }) };
  const p = toolCtx({ coordTools: port });
  refusedWith(await handleTool(s, 'cowork_respond', { rid: R1, verb: 'accept' }, p.ctx), 'NOT_ADDRESSED_TO_SEAT');
});

test('cowork_request while frozen returns queued with the FREEZE reason and publishes after the lift', async () => {
  const d = toolCtx({ noteScan: canaryScan });
  const s = seatOf();
  d.set.records([record(R1)]);
  d.set.claims([viewClaim('aaaaaaaaaaaaaaaa', 'src/a.ts', OTHER)]);
  d.set.freeze(['NOHOOKS']);
  const r = await handleTool(s, 'cowork_request', { rid: R1, mode: 'handoff' }, d.ctx);
  assert.deepEqual(r.structured, { ok: true, queued: 'NOHOOKS' });
  assert.equal(d.drafts.filter((x) => x['type'] === 'request').length, 1, 'the outbox holds the request draft');
  d.set.freeze(['PAUSED', 'NOHOOKS']);
  assert.equal(field(await handleTool(s, 'cowork_request', { rid: R1, mode: 'go_first' }, d.ctx), 'queued'), 'PAUSED');
  d.set.freeze(['NOHOOKS', 'PAUSED']);
  assert.equal(field(await handleTool(s, 'cowork_note', { text: 'n' }, d.ctx), 'queued'), 'PAUSED', 'glossary §8 order, not set order');
  d.set.freeze([]);
  d.set.pause('VERSION');
  assert.equal(field(await handleTool(s, 'cowork_request', { rid: R1, mode: 'handoff' }, d.ctx), 'queued'), 'VERSION_PAUSED');
  assert.equal(field(await handleTool(s, 'cowork_note', { text: 'n' }, d.ctx), 'queued'), 'VERSION_PAUSED');
  d.set.release({ drafts: [], refused: [] });
  assert.deepEqual((await handleTool(s, 'cowork_release', { claim_id: 'all' }, d.ctx)).structured, { ok: true }, 'release is allowed under a regionSpec pause');
  d.set.pause(null);
  assert.deepEqual((await handleTool(s, 'cowork_request', { rid: R1, mode: 'handoff' }, d.ctx)).structured, { ok: true }, 'lifted: no queued');
});

test('MULTI_HOLDER for both modes and no request op', async () => {
  const d = toolCtx();
  d.set.records([record(R1, { paths: ['src/m.ts'] })]);
  d.set.claims([viewClaim('aaaaaaaaaaaaaaaa', 'src/m.ts', OTHER), viewClaim('bbbbbbbbbbbbbbbb', 'src/m.ts', '3'.repeat(32))]);
  for (const mode of ['go_first', 'handoff']) refusedWith(await handleTool(seatOf(), 'cowork_request', { rid: R1, mode }, d.ctx), 'MULTI_HOLDER');
  assert.equal(d.drafts.filter((x) => x['type'] === 'request').length, 0);
});

test('accept on a go_first request is written as verb grant, on handoff as accept', async () => {
  const d = toolCtx();
  d.set.records([record(R1, { origin: OTHER }), record(R2, { origin: OTHER })]);
  d.set.claims([viewClaim('aaaaaaaaaaaaaaaa', 'src/a.ts', SEAT)]);
  const port = outboxCoord(d.ctx);
  const req = { seat: OTHER, agent: '', turnOrigin: null, lang: 'en' as const };
  await port.request(req, { rid: R1, mode: 'go_first' });
  await port.request(req, { rid: R2, mode: 'handoff' });
  const c = { seat: SEAT, agent: '', turnOrigin: null, lang: 'en' as const };
  await port.respond(c, { rid: R1, verb: 'accept' });
  await port.respond(c, { rid: R2, verb: 'accept' });
  const answers = d.drafts.filter((x) => x['type'] === 'answer');
  assert.deepEqual(answers.map((x) => [x['req_id'], x['verb'], x['by'], (x['to_holder'] as Record<string, unknown>)['seat']]),
    [[R1, 'grant', 'claude', SEAT], [R2, 'accept', 'claude', SEAT]]);
  const requests = d.drafts.filter((x) => x['type'] === 'request');
  assert.deepEqual(requests.map((x) => [x['req_id'], x['mode'], x['origin'], (x['to_holder'] as Record<string, unknown>)['seat']]),
    [[R1, 'go_first', 'claude', SEAT], [R2, 'handoff', 'claude', SEAT]]);
});

test('cowork_respond reads the mode and the addressed seat from the board request and resolves the display id (another daemon filed it)', async () => {
  const d = toolCtx();
  const R3 = '01JREC00000000000000000003';
  const from = { peer: 'b'.repeat(32), epoch: 'e', seat: OTHER };
  d.set.requests({
    [`${R1}|x`]: { req_id: R1, mode: 'go_first', from, to_holder: { peer: PEER, epoch: 'e', seat: SEAT } },
    [`${R2}|x`]: { req_id: R2, mode: 'handoff', from, to_holder: { peer: PEER, epoch: 'e', seat: SEAT } },
    [`${R3}|x`]: { req_id: R3, mode: 'go_first', from, to_holder: { peer: PEER, epoch: 'e', seat: '3'.repeat(32) } },
  });
  const s = seatOf();
  assert.ok(okOf(await handleTool(s, 'cowork_respond', { rid: requestDisplayId(R1), verb: 'accept' }, d.ctx)));
  assert.ok(okOf(await handleTool(s, 'cowork_respond', { rid: R2, verb: 'accept' }, d.ctx)));
  refusedWith(await handleTool(s, 'cowork_respond', { rid: R3, verb: 'accept' }, d.ctx), 'NOT_ADDRESSED_TO_SEAT');
  refusedWith(await handleTool(s, 'cowork_respond', { rid: '01JREC00000000000000000009', verb: 'decline' }, d.ctx), 'UNKNOWN_ID');
  const answers = d.drafts.filter((x) => x['type'] === 'answer');
  assert.deepEqual(answers.map((x) => [x['req_id'], x['verb'], (x['to_holder'] as Record<string, unknown>)['seat']]), [[R1, 'grant', SEAT], [R2, 'accept', SEAT]]);
});

test('cowork_note targets the newest request, else the newest HELD claim, else null', async () => {
  const d = toolCtx({ noteScan: canaryScan });
  const s = seatOf();
  assert.ok(okOf(await handleTool(s, 'cowork_note', { text: 'first' }, d.ctx)));
  d.set.claims([viewClaim('aaaaaaaaaaaaaaaa', 'src/a.ts', SEAT), viewClaim('bbbbbbbbbbbbbbbb', 'src/b.ts', SEAT)]);
  assert.ok(okOf(await handleTool(s, 'cowork_note', { text: 'second' }, d.ctx)));
  d.set.records([record(R1)]);
  assert.ok(okOf(await handleTool(s, 'cowork_request', { rid: R1, mode: 'handoff' }, d.ctx)));
  assert.ok(okOf(await handleTool(s, 'cowork_note', { text: 'third\u0007' }, d.ctx)));
  const notes = d.drafts.filter((x) => x['type'] === 'note');
  assert.deepEqual(notes.map((x) => x['target']), [null, 'bbbbbbbbbbbbbbbb', R1]);
  assert.equal(notes[2]!['text'], 'third', 'passed through sanitize(…, \'claude\')');
  // A text outside the schema (missing, or over maxLength 280) is not a secret-scan hit (fix round 1, item 6).
  for (const args of [{}, { text: 'x'.repeat(281) }] as Json[]) refusedWith(await handleTool(s, 'cowork_note', args, d.ctx), 'UNKNOWN_ID');
  assert.equal(d.drafts.filter((x) => x['type'] === 'note').length, 3);
});

test('cowork_release drafts release{reason: explicit} only for the seat\'s own landed claims', async () => {
  const d = toolCtx();
  d.set.release({ drafts: [{ claimId: 'c1' } as never], refused: [] });
  const r = await handleTool(seatOf(), 'cowork_release', { claim_id: 'c1' }, d.ctx);
  assert.ok(okOf(r));
  const call = d.calls.find((c) => c.m === 'regions.releaseClaims')!;
  assert.deepEqual(call.a, [{ peer: PEER, seat: SEAT }, 'explicit', ['c1']]);
  await handleTool(seatOf(), 'cowork_release', { claim_id: 'all' }, d.ctx);
  assert.deepEqual(d.calls.filter((c) => c.m === 'regions.releaseClaims')[1]!.a[2], 'all');
  // noRegions (the Plan 5 binding before Plan 4): a named claim is not this seat's; 'all' releases nothing and succeeds.
  const n = toolCtx();
  (n.ctx.bindings as { regions: unknown }).regions = (await import('../../src/claude/daemon/regions.js')).noRegions;
  refusedWith(await handleTool(seatOf(), 'cowork_release', { claim_id: 'c1' }, n.ctx), 'NOT_OWN_CLAIM');
  assert.deepEqual((await handleTool(seatOf(), 'cowork_release', { claim_id: 'all' }, n.ctx)).structured, { ok: true });
  assert.equal(n.drafts.length, 0);
});

test('cowork_status within 30 s with an unchanged digest → STATUS_NO_CHANGE; otherwise the full view ≤ 400 chars', async () => {
  const d = toolCtx();
  d.set.notShared(Array.from({ length: 52 }, (_, i) => `ns/${String(i).padStart(2, '0')}.bin`));
  d.set.records([record(R1)]);
  const s = seatOf();
  const first = await handleTool(s, 'cowork_status', {}, d.ctx);
  assert.ok(first.text.includes('wiring FULL'));
  assert.ok(first.text.length <= 400);
  d.clock.advance(10_000);
  assert.ok((await handleTool(s, 'cowork_status', {}, d.ctx)).text.includes('STATUS_NO_CHANGE'));
  d.clock.advance(21_000);
  assert.ok(!(await handleTool(s, 'cowork_status', {}, d.ctx)).text.includes('STATUS_NO_CHANGE'), 'at 31 s: full');
  const { statusView } = await import('../../src/claude/daemon/mcpTools.js');
  const v = statusView({ seat: SEAT, agent: '', turnOrigin: null, lang: 'en' }, d.ctx, Array.from({ length: 52 }, (_, i) => `p${i}`));
  assert.equal((v['not_shared'] as string[]).length, 50);
  assert.equal(v['not_shared_more'], 2);
  assert.deepEqual(v['held'], [requestDisplayId(R1)]);
  // requests in/out with state and local age (fix round 1, item 7): in = board requests addressed to the seat; out = the seat's own filings.
  const q = toolCtx();
  q.set.records([record(R1)]);
  q.set.claims([viewClaim('aaaaaaaaaaaaaaaa', 'src/a.ts', OTHER)]);
  q.set.requests({ [`${R2}|x`]: { req_id: R2, mode: 'go_first', from: { peer: 'b'.repeat(32), epoch: 'e', seat: OTHER }, to_holder: { peer: PEER, epoch: 'e', seat: SEAT } } });
  assert.ok(okOf(await handleTool(s, 'cowork_request', { rid: R1, mode: 'handoff' }, q.ctx)));
  statusView({ seat: SEAT, agent: '', turnOrigin: null, lang: 'en' }, q.ctx, []);
  q.clock.advance(5_000);
  const w = statusView({ seat: SEAT, agent: '', turnOrigin: null, lang: 'en' }, q.ctx, []);
  assert.deepEqual(w['requests_in'], [{ id: requestDisplayId(R2), mode: 'go_first', state: 'open', age_s: 5 }]);
  assert.deepEqual(w['requests_out'], [{ id: requestDisplayId(R1), mode: 'handoff', state: 'none', age_s: 5 }]);
  const txt = (await handleTool(s, 'cowork_status', {}, q.ctx)).text;
  assert.ok(txt.includes(`requests in ${requestDisplayId(R2)}`) && txt.includes(`out ${requestDisplayId(R1)}`), txt);
});

test('cowork_show resolves ids first', async () => {
  const views: string[] = [];
  const d = toolCtx({ revertView: { view: async (cs: string) => { views.push(cs); return { kind: 'summary_only', summary: { cs, commits: 2, paths: 1 }, paths: [], kept: [] }; } } });
  d.set.records([record(R1)]);
  d.set.claims([viewClaim('aaaaaaaaaaaaaaaa', 'src/a.ts', SEAT)]);
  const s = seatOf();
  for (const id of [requestDisplayId(R1), R1]) assert.ok((await handleTool(s, 'cowork_show', { id }, d.ctx)).text.includes(R1), id);
  assert.ok((await handleTool(s, 'cowork_show', { id: 'aaaaaaaaaaaaaaaa' }, d.ctx)).text.includes('src/a.ts'));
  const cs = await handleTool(s, 'cowork_show', { id: 's1/4' }, d.ctx);
  assert.ok(okOf(cs));
  assert.deepEqual(views, ['s1/4']);
  refusedWith(await handleTool(s, 'cowork_show', { id: 'src/a.ts' }, d.ctx), 'UNKNOWN_ID');
  // C<cid> is glossary section 3's H(winner op id, loser op id), the fold's event key (fix round 1, item 2): never a hold's display id.
  const cid = H('op-winner', 'op-loser');
  d.set.events({ [cid]: { kind: 'K1', refs: ['aaaaaaaaaaaaaaaa'], reason_code: 'K1_OVERLAP', op_id: 'op-x', height: 3 } });
  const conflict = await handleTool(s, 'cowork_show', { id: `C${cid}` }, d.ctx);
  assert.ok(okOf(conflict) && conflict.text.includes('K1') && conflict.text.includes('K1_OVERLAP'), conflict.text);
  d.set.records([record(R1, { state: 'CONFLICTED' })]);
  refusedWith(await handleTool(s, 'cowork_show', { id: `C${requestDisplayId(R1).slice(1)}` }, d.ctx), 'UNKNOWN_ID');
  // A record of another peer's fold: its board fields only inside the teammate note block (fix round 1, item 8).
  const F = '01JREC0000000000000000000F';
  d.set.fold([F]);
  const foreign = await handleTool(s, 'cowork_show', { id: F }, d.ctx);
  const at = foreign.text.indexOf('T-NOTE');
  assert.ok(at >= 0 && foreign.text.indexOf('owner') > at, foreign.text);
});

test('cowork_checkpoint emits checkpoint{source: tool} with expect and returns cs_id, paths and captured', async () => {
  const d = toolCtx();
  d.set.openCs(`${SEAT}/3`, ['src/a.ts']);
  const r = await handleTool(seatOf(), 'cowork_checkpoint', {}, d.ctx);
  assert.deepEqual(r.structured, { ok: true, cs_id: `${SEAT}/3`, paths: ['src/a.ts'], captured: true });
  const sig = d.calls.find((c) => c.m === 'signals.send')!.a[0] as Record<string, unknown>;
  assert.equal(sig['kind'], 'checkpoint');
  assert.equal(sig['source'], 'tool');
  assert.equal(sig['candSeq'], 7);
  assert.deepEqual(sig['expect'], { 'src/a.ts': 'ABSENT' });
  assert.deepEqual(d.calls.find((c) => c.m === 'checkpoints.awaitCapture')!.a, [`${SEAT}/3`, 7, 5_000]);
  d.set.awaitCapture('late');
  assert.equal(field(await handleTool(seatOf(), 'cowork_checkpoint', {}, d.ctx), 'captured'), 'late');
  // A scripted identity miss (a path that is not stageable): captured late without waiting, and no expect.
  const m = toolCtx();
  m.set.openCs(`${SEAT}/4`, ['.git/config']);
  assert.equal(field(await handleTool(seatOf(), 'cowork_checkpoint', {}, m.ctx), 'captured'), 'late');
  assert.equal(m.calls.filter((c) => c.m === 'checkpoints.awaitCapture').length, 0);
  assert.equal((m.calls.find((c) => c.m === 'signals.send')!.a[0] as Record<string, unknown>)['expect'], undefined);
  assert.equal(d.calls.filter((c) => c.m === 'signals.send' && (c.a[0] as Record<string, unknown>)['kind'] === 'checks_run').length, 0);
  const src = (await import('node:fs')).readFileSync(new URL('../../src/claude/daemon/mcpTools.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('onCaptureTaken'));
});

test('cowork_resolve of a record inside a foreign claim returns the K1 refusal and writes nothing; a valid restore writes through writeLocal in a synthetic INFLIGHT lease and joins the seat\'s CS', async () => {
  const d = toolCtx();
  d.set.records([record(R1, { guards: [{ name: 'conflict', class: 'DECISION', owner: 'HLD' }] })]);
  d.set.predict({ touches: [{ claimId: 'aaaaaaaaaaaaaaaa', reason: 'overlap' }] });
  refusedWith(await handleTool(seatOf(), 'cowork_resolve', { id: R1, mode: 'restore' }, d.ctx), 'CLAIM_HELD_DENY');
  assert.equal(d.calls.filter((c) => c.m === 'engine.restore' || c.m === 'leases.acquire').length, 0, 'nothing written');
  d.set.predict({ touches: [] });
  const r = await handleTool(seatOf(), 'cowork_resolve', { id: R1, mode: 'restore' }, d.ctx);
  assert.ok(okOf(r), r.text);
  const seq = d.calls.filter((c) => ['leases.acquire', 'engine.restore', 'leases.release'].includes(c.m)).map((c) => c.m);
  assert.deepEqual(seq, ['leases.acquire', 'engine.restore', 'leases.release']);
  const lease = d.calls.find((c) => c.m === 'leases.acquire')!.a[0] as Record<string, unknown>;
  assert.equal(lease['synthetic'], true);
  assert.equal(lease['seatId'], SEAT);
  assert.equal(lease['path'], 'src/a.ts');
  assert.deepEqual(d.calls.find((c) => c.m === 'engine.restore')!.a, [R1, { seat: SEAT, agent: null }]);
  assert.deepEqual(d.calls.find((c) => c.m === 'leases.release')!.a, [lease['toolUseId'], 'synthetic_done']);
  // The restore's write joins the seat's CS through an effect signal naming the path (fix round 1, item 5).
  const effects = d.calls.filter((c) => c.m === 'signals.send' && (c.a[0] as Record<string, unknown>)['kind'] === 'effect').map((c) => c.a[0]);
  assert.deepEqual(effects, [{ kind: 'effect', seat: SEAT, agent: null, toolUseId: `restore:${R1}`, paths: ['src/a.ts'], turnOrigin: 'prompt' }]);
});

test('fix round 2 (item 4): the restore\'s predict carries the claims the seat first confirmed in this turn', async () => {
  const d = toolCtx();
  d.set.records([record(R1, { guards: [{ name: 'conflict', class: 'DECISION', owner: 'HLD' }] })]);
  const seat = seatOf();
  noteConfirmedInTurn(d.ctx, seat, ['k1', 'k2']);
  await handleTool(seat, 'cowork_resolve', { id: R1, mode: 'restore' }, d.ctx);
  const q = d.calls.find((c) => c.m === 'regions.predict')!.a[0] as { turn: { firstConfirmedInTurn: ReadonlySet<string> } };
  assert.deepEqual([...q.turn.firstConfirmedInTurn].sort(), ['k1', 'k2']);
});

test('restore refusals map per R5-41', async () => {
  const d = toolCtx();
  d.set.records([record(R1), record(R2, { state: 'RESOLVED_PUBLISH' })]);
  const s = seatOf();
  const cases: Array<[import('../../src/engine/resolve.js').ResolveResult, string]> = [
    [{ kind: 'claude_refused', reason: 'not_owner' }, 'NOT_OWN_RECORD'],
    [{ kind: 'claude_refused', reason: 'binary' }, 'RESTORE_BINARY_HUMAN_ONLY'],
    [{ kind: 'claude_refused', reason: 'quarantine' }, 'QUARANTINE_HUMAN_ONLY'],
    [{ kind: 'claude_refused', reason: 'state' }, 'RESTORE_NOT_ALLOWED'],
    [{ kind: 'locked', paths: ['src/a.ts'] }, 'PATH_BUSY'],
  ];
  for (const [res, c] of cases) {
    d.set.restore(res);
    refusedWith(await handleTool(s, 'cowork_resolve', { id: R1, mode: 'restore' }, d.ctx), c);
  }
  refusedWith(await handleTool(s, 'cowork_resolve', { id: R2, mode: 'restore' }, d.ctx), 'TERMINAL_RECORD');
});

test('a restore in a wake-originated turn passes the wake-scope backstop before the result', async () => {
  const seen: unknown[][] = [];
  const d = toolCtx({ wakeScope: { gateEdit: () => 'allow', backstop: async (...a: unknown[]) => { seen.push(a); return null; } } as never });
  d.set.records([record(R1, { local_only: true })]);
  d.set.origin('wake');
  d.set.openCs(`${SEAT}/2`, ['src/a.ts']);
  const r = await handleTool(seatOf(SEAT, 'wake'), 'cowork_resolve', { id: R1, mode: 'restore' }, d.ctx);
  assert.ok(okOf(r));
  assert.equal(seen.length, 1);
  const [seat, cs, changes, at] = seen[0]! as [string, string, Array<Record<string, unknown>>, string];
  assert.deepEqual([seat, cs, at], [SEAT, `${SEAT}/2`, 'restore']);
  assert.deepEqual(changes.map((c) => [c['path'], c['h1'], c['localOnly']]), [['src/a.ts', 'b'.repeat(40), true]]);
  // The authoritative hunks of the restore write (06 section 3.8.2a; fix round 1, item 3): disk before -> disk after, and the post snapshot's bytes.
  const pre = 'one\ntwo\nthree\n';
  const post = 'one\nTWO\nthree\nfour\n';
  const w = toolCtx({ wakeScope: { gateEdit: () => 'allow', backstop: async (...a: unknown[]) => { seen.push(a); return null; } } as never });
  w.set.records([record(R1)]);
  w.set.origin('wake');
  w.set.openCs(`${SEAT}/2`, ['src/a.ts']);
  w.set.disk({ 'src/a.ts': pre });
  w.set.restoreWrites({ 'src/a.ts': post });
  assert.ok(okOf(await handleTool(seatOf(SEAT, 'wake'), 'cowork_resolve', { id: R1, mode: 'restore' }, w.ctx)));
  const ch = (seen[1]![2] as Array<Record<string, unknown>>)[0]!;
  const want = hunks(lineArray(Buffer.from(pre)), lineArray(Buffer.from(post)));
  assert.ok(want.length > 0);
  assert.deepEqual(ch['hunks'], want);
  const snap = ch['post'] as { bytes: Buffer; size: number };
  assert.equal(snap.bytes.toString(), post);
  assert.equal(snap.size, post.length);
});

test('09 #26 MCP half / SEC-27: no tool reaches a branch move, a foreign release, a discard, a config change, a review accept, a scan acknowledge, a quarantined write, save, stop or pause', async () => {
  const arbArgs = fc.dictionary(fc.constantFrom('id', 'rid', 'mode', 'verb', 'text', 'claim_id', 'note', 'est_minutes'),
    fc.oneof(fc.string({ maxLength: 30 }), fc.constantFrom(R1, 'restore', 'handoff', 'go_first', 'accept', 'release', 'all', 's1/4'), fc.integer()));
  await fc.assert(fc.asyncProperty(fc.constantFrom(...TOOL_NAMES), arbArgs, async (name, args) => {
    const d = toolCtx({ noteScan: canaryScan });
    d.set.records([record(R1)]);
    d.set.release({ drafts: [], refused: [] });
    const r = await handleTool(seatOf(), name, args as Json, d.ctx);
    assert.ok(typeof r.text === 'string' && !('isError' in (r.structured as object)));
    const restores = d.calls.filter((c) => c.m === 'engine.restore');
    if (name !== 'cowork_resolve') assert.equal(restores.length, 0);
    for (const c of restores) assert.equal(c.a[0], R1);
    // Every draft a tool files is one of request/answer/note (release is Plan 4's one emitter through releaseClaims, X-22).
    for (const x of d.drafts) assert.ok(['request', 'answer', 'note'].includes(String(x['type'])), String(x['type']));
    for (const c of d.calls.filter((x) => x.m === 'regions.releaseClaims')) {
      assert.deepEqual(c.a[0], { peer: PEER, seat: SEAT });
      assert.equal(c.a[1], 'explicit');
    }
    const known = new Set(['engine.addOps', 'engine.restore', 'regions.releaseClaims', 'regions.predict', 'health.onMcpToolCall', 'signals.send',
      'checkpoints.awaitCapture', 'leases.acquire', 'leases.release']);
    for (const c of d.calls) assert.ok(known.has(c.m), c.m);
  }), { numRuns: 500 });
});
