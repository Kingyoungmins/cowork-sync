// Plan 5 Task 10: the edit gate's ordered evaluation, rows 1–8 and 14 (06 §3.5.2, CCI-13, R1-402, R1-404, R1-408, P4X-08; 06 test 9 rows
// 1–8 and 14), unit over an EngineView double and a RegionsPort spy (test/helpers/gateCtx.ts). Every outcome is asserted as {g, code, params,
// form}; every G1 takes no lease and every G2/G3 exactly one, keyed by tool_use_id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEdit, regionRows, underGitdir, type GateOutcome } from '../../src/claude/daemon/gate.js';
import { runStep } from '../../src/claude/daemon/pipeline.js';
import { VersionPolicy } from '../../src/claude/daemon/versions.js';
import { readSymlinks } from '../../src/claude/daemon/engineView.js';
import { renderClaude } from '../../src/i18n/claude.js';
import { sanitize } from '../../src/text/sanitize.js';
import { gateCtx, editReq, gateSeat, SEAT, type GateDouble } from '../helpers/gateCtx.js';
import type { HookRequest, ReplyDraft } from '../../src/claude/daemon/ctx.js';
import type { HookFrame } from '../../src/claude/wire/frames.js';
import type { ScopeClass } from '../../src/data/scope.js';

const noExtend = (): boolean => false;
const shape = (o: GateOutcome): unknown => (o.g === 'G1' ? { g: o.g, code: o.code, params: o.params, form: o.form } : { g: o.g, note: o.note === null ? null : { code: o.note.code, params: o.note.params } });
const g1 = (code: string, params: Record<string, unknown>): unknown => ({ g: 'G1', code, params, form: 'other' });
const leaseCount = (d: GateDouble): number => d.leases.stateSizes().inflights;

async function outcome(d: GateDouble, path: string, o: Parameters<typeof editReq>[1] = {}): Promise<unknown> {
  const before = leaseCount(d);
  const out = await evaluateEdit(editReq(path, o), d.ctx, noExtend);
  const after = leaseCount(d);
  if (out.g === 'G1') assert.equal(after, before, `a G1 creates no lease (${path})`);
  else {
    assert.equal(after, before + 1, `a G2/G3 creates exactly one lease (${path})`);
    assert.equal(out.lease.toolUseId, (o.toolUseId ?? `tu-${path}`));
    assert.equal(d.leases.inflight(out.lease.toolUseId), out.lease);
  }
  return shape(out);
}

/** Every fixture of the rows cell, run on a fresh double after `prep`; returns the outcomes in order. */
async function fixtures(prep: (d: GateDouble) => void): Promise<unknown[]> {
  const out: unknown[] = [];
  const run = async (f: (d: GateDouble) => Promise<unknown>): Promise<void> => {
    const d = gateCtx();
    prep(d);
    out.push(await f(d));
  };
  // Row 1 (A5-10, A5-14): the daemon is 0.6.1 / proto 3.
  await run((d) => outcome(d, 'src/a.ts', { pluginVersion: '0.6.0', hookProto: 1 }));
  await run((d) => outcome(d, 'src/a.ts', { pluginVersion: '0.6.0', hookProto: 2 }));
  await run((d) => outcome(d, 'src/a.ts', { pluginVersion: '0.6.0', hookProto: 3 }));
  // Row 2.
  await run((d) => outcome(d, 'src/a.ts', { seat: gateSeat({ ccVersion: '2.1.269' }) }));
  await run((d) => outcome(d, 'src/a.ts', { seat: gateSeat({ ccVersion: '2.1.270' }) }));
  await run((d) => outcome(d, 'src/a.ts', { seat: gateSeat({ ccVersion: null }) }));
  // Row 4.
  await run((d) => outcome(d, '.git/cowork/live'));
  // Row 5: every non-LIVE class.
  for (const [p, cls] of [['.gitignore', 'SAVE_ONLY'], ['vendor/x.bin', 'UNMANAGED'], ['.claude/settings.json', 'QUARANTINED'], ['.env', 'NOT_ADMITTED'], ['local.cfg', 'LOCAL_ONLY']] as const) {
    await run((d) => { d.set.scope(p, cls as ScopeClass); return outcome(d, p); });
  }
  // Row 6: a new path failing portability; EngineView.portability's values verbatim.
  await run((d) => { d.set.portability('src/aux.ts', 'the name is not valid on every OS the team uses', 'rename it'); return outcome(d, 'src/aux.ts'); });
  // Row 7.
  await run((d) => { d.set.mode('link', '120000'); d.set.symlinks(false); d.set.file('link', 'src/real.ts\n'); return outcome(d, 'link'); });
  // Fix round 1 (contract change): the fail-safe denies a 120000 entry that lstat shows as a regular file even when core.symlinks reads true;
  // a real symlink on disk passes.
  await run((d) => { d.set.mode('link', '120000'); d.set.symlinks(true); d.set.file('link', 'src/real.ts\n'); return outcome(d, 'link'); });
  await run((d) => { d.set.mode('link', '120000'); d.set.symlinks(true); d.set.link('link'); return outcome(d, 'link'); });
  // Row 8.
  await run((d) => { d.set.pathState('busy'); return outcome(d, 'src/a.ts'); });
  // Row 14.
  for (const p of ['OFFLINE', 'AUTH', 'NONRETRYABLE', null] as const) await run((d) => { d.set.pause(p); return outcome(d, 'src/a.ts'); });
  // Precedence pairs: row 4 before 6, row 5 before 6, row 1 before 2.
  await run((d) => { d.set.portability('.git/aux', 'r', 's'); return outcome(d, '.git/aux'); });
  await run((d) => { d.set.scope('aux', 'NOT_ADMITTED'); d.set.portability('aux', 'r', 's'); return outcome(d, 'aux'); });
  await run((d) => outcome(d, 'src/a.ts', { pluginVersion: '0.6.0', hookProto: 1, seat: gateSeat({ ccVersion: '2.1.269' }) }));
  return out;
}

const G2 = { g: 'G2', note: null };
const EXPECTED: unknown[] = [
  g1('VERSION_RESTART', { v: '0.6.1' }), G2, G2,
  g1('CC_TOO_OLD', { have: '2.1.269', need: '2.1.270' }), G2, G2,
  g1('STATE_FILE', { path: '.git/cowork/live' }),
  { g: 'G2', note: { code: 'NOT_SHARED', params: { path: '.gitignore', reason: 'SAVE_ONLY' } } },
  { g: 'G2', note: { code: 'NOT_SHARED', params: { path: 'vendor/x.bin', reason: 'UNMANAGED' } } },
  { g: 'G2', note: { code: 'NOT_SHARED', params: { path: '.claude/settings.json', reason: 'quarantine: commit with git' } } },
  { g: 'G2', note: { code: 'NOT_SHARED', params: { path: '.env', reason: 'NOT_ADMITTED' } } },
  { g: 'G2', note: { code: 'NOT_SHARED', params: { path: 'local.cfg', reason: 'LOCAL_ONLY' } } },
  g1('PORTABILITY', { path: 'src/aux.ts', reason: 'the name is not valid on every OS the team uses', suggestion: 'rename it' }),
  g1('SYMLINK', { path: 'link', target: 'src/real.ts' }), g1('SYMLINK', { path: 'link', target: 'src/real.ts' }), G2,
  g1('PATH_BUSY', { path: 'src/a.ts' }),
  { g: 'G3', note: null }, { g: 'G3', note: null }, G2, G2,
  g1('STATE_FILE', { path: '.git/aux' }),
  { g: 'G2', note: { code: 'NOT_SHARED', params: { path: 'aux', reason: 'NOT_ADMITTED' } } },
  g1('VERSION_RESTART', { v: '0.6.1' }),
];

test('one fixture per row 1–8 and 14 with precedence pairs (STATE_FILE before PORTABILITY); NOT_SHARED for every non-LIVE class with quarantine: commit with git; G2 takes an INFLIGHT lease, G1 none', async () => {
  assert.deepEqual(await fixtures(() => {}), EXPECTED);
  // Row 5 never asks predict (P4X-08) and still takes its lease.
  const d = gateCtx();
  d.set.scope('.env', 'NOT_ADMITTED');
  const o = await evaluateEdit(editReq('.env'), d.ctx, noExtend);
  assert.equal(o.g, 'G2');
  assert.equal(d.calls.filter((c) => c.m === 'regions.predict').length, 0, 'predict is never called for a non-LIVE path');
  // Row 4's spelling: the gitdir in any case on win32 and darwin only.
  const repo = { root: '/repo', gitdir: '/repo/.git' };
  assert.equal(underGitdir('.GIT/config', repo, 'win32'), true);
  assert.equal(underGitdir('.GIT/config', repo, 'darwin'), true);
  assert.equal(underGitdir('.GIT/config', repo, 'linux'), false);
  assert.equal(underGitdir('.git', repo, 'linux'), true);
  assert.equal(underGitdir('.gitignore', repo, 'linux'), false);
  assert.equal(underGitdir('src/.git/x', repo, 'linux'), false);
  assert.equal(underGitdir('.git/x', { root: 'C:\\r', gitdir: 'C:\\r\\.git' }, 'win32'), true);
});

test('the gate keeps evaluating under FREEZE and never carries a transition', async () => {
  const frozen = await fixtures((d) => d.set.freeze(['NOHOOKS']));
  assert.deepEqual(frozen, EXPECTED);
  assert.ok(!JSON.stringify(frozen).includes('FROZEN'), 'no G1 text names FROZEN');
});

test('an unstable target read gives an INFLIGHT lease marked approximate with the second read\'s bytes', async () => {
  const d = gateCtx();
  d.set.file('src/a.ts', ['read-1', 'read-2']);
  const o = await evaluateEdit(editReq('src/a.ts'), d.ctx, noExtend);
  assert.ok(o.g === 'G2');
  assert.equal(o.lease.approximate, true);
  assert.equal(o.lease.preHeld?.unstable, true);
  assert.equal(o.lease.preHeld?.bytes.toString('utf8'), 'read-2', 'the second read\'s bytes');
  assert.equal(o.lease.pre, null, 'pre is set after the reply');
  assert.equal(d.predicts[0]?.disk, 'unstable');
  // A stable read: approximate false, the query names the bytes' blob id.
  const s = gateCtx();
  s.set.file('src/a.ts', 'stable\n');
  const so = await evaluateEdit(editReq('src/a.ts'), s.ctx, noExtend);
  assert.ok(so.g === 'G2');
  assert.equal(so.lease.approximate, false);
  assert.deepEqual(s.predicts[0]?.disk, { kind: 'disk', path: 'src/a.ts', oid: '2bf5ad0447d3370461c6f32a0a5bc8a3177376aa' }, 'git hash-object of "stable\\n", computed in process');
  assert.equal(s.calls.filter((c) => c.m === 'fs.readFile').length, 1, 'the only file read is the target\'s short read');
});

const frameOf = (path: string, toolUseId = `tu-${path}`): HookFrame => ({
  t: 'hook', event: 'PreToolUse',
  h: { seat_key: 'k', claude_pid: 1, session_id: 's1', prompt_id: 'p1', agent_id: null, agent_type: null, permission_mode: 'default', repo_root: '/repo', plugin_version: '0.6.1', hook_proto: 3 },
  payload: { event: 'PreToolUse', gating: 'edit', tool_name: 'Edit', tool_use_id: toolUseId, path, tool_input: { old_string: 'a', new_string: 'b' } },
});
const draft = (): ReplyDraft => ({ carrier: 'none', items: [], deny: null, block: null, done: false });

test('gate.edit: the step settles the pre-image after the reply and stores it with setPre; a G1 sets the deny and nothing settles', async () => {
  const d = gateCtx();
  d.set.file('src/a.ts', ['read-1', 'read-2']);
  const after: Array<() => Promise<void>> = [];
  const r = { frame: frameOf('src/a.ts'), seat: gateSeat(), startedMono: 0, extend: noExtend, turn: null, trigger: null, afterReply: after } as HookRequest;
  const dr = draft();
  await runStep('gate.edit', r, dr, d.ctx);
  assert.equal(dr.deny, null);
  assert.equal(d.calls.filter((c) => c.m === 'reads.settle').length, 0, 'nothing settles before the reply');
  assert.equal(after.length, 1);
  await after[0]!();
  const settle = d.calls.find((c) => c.m === 'reads.settle');
  assert.deepEqual(settle?.a, ['src/a.ts', 'read-2'], 'settle hashes the second read\'s bytes');
  assert.equal(d.leases.inflight('tu-src/a.ts')?.pre?.bytes?.toString('utf8'), 'read-2', 'setPre stored the DiskSnapshot of those bytes');
  const hook = d.trace.events.filter((e) => e.kind === 'hook');
  assert.deepEqual(hook.map((e) => (e as { outcome: string; code: string | null }).outcome), ['g2']);
  // A G1: the deny is set, nothing is queued after the reply and the held read is returned.
  const e = gateCtx();
  e.set.mode('link', '120000');
  e.set.symlinks(false);
  e.set.file('link', 'src/real.ts');
  const after2: Array<() => Promise<void>> = [];
  const dr2 = draft();
  await runStep('gate.edit', { ...r, frame: frameOf('link'), afterReply: after2 } as HookRequest, dr2, e.ctx);
  assert.deepEqual(dr2.deny, { code: 'SYMLINK', params: { path: 'link', target: 'src/real.ts' }, form: 'other' });
  assert.equal(after2.length, 0);
  assert.equal(e.calls.filter((c) => c.m === 'reads.unhold').length, 1, 'the G1 returns its held read');
  assert.deepEqual(e.trace.events.filter((x) => x.kind === 'hook').map((x) => [(x as { outcome: string }).outcome, (x as { code: string | null }).code]), [['g1', 'SYMLINK']]);
  // A shell frame is not this step's.
  const s = gateCtx();
  const shellFrame = { ...frameOf('x'), payload: { event: 'PreToolUse', gating: 'shell', tool_name: 'Bash', tool_use_id: 'tb', command: 'ls', run_in_background: false } } as HookFrame;
  await runStep('gate.edit', { ...r, frame: shellFrame, afterReply: [] } as HookRequest, draft(), s.ctx);
  assert.equal(s.leases.stateSizes().inflights, 0);
});

test('the gate never answers allow or ask', async () => {
  type Gs = GateOutcome['g'];
  const exact: Record<Gs, true> = { G1: true, G2: true, G3: true };
  assert.deepEqual(Object.keys(exact), ['G1', 'G2', 'G3']);
  // @ts-expect-error 'allow' is no gate outcome
  const bad: Gs = 'allow';
  void bad;
  for (const pause of [null, 'OFFLINE'] as const) {
    const d = gateCtx();
    d.set.pause(pause);
    const r = { frame: frameOf('src/a.ts'), seat: gateSeat(), startedMono: 0, extend: noExtend, turn: null, trigger: null, afterReply: [] } as HookRequest;
    const dr = draft();
    await runStep('gate.edit', r, dr, d.ctx);
    assert.equal(dr.deny, null, 'a G2/G3 sets no deny (its decision is context or none)');
    assert.equal(dr.block, null);
    assert.ok(dr.items.length <= 1);
  }
});

test('G1 reasons stay within their caps and carry no teammate free text', () => {
  const long = 'p'.repeat(200);
  const cases: Array<[string, Record<string, string>]> = [
    ['VERSION_RESTART', { v: '0.6.1' }], ['CC_TOO_OLD', { have: '2.1.269', need: '2.1.270' }], ['WAKE_TURN', { mode: 'allow', path: long }],
    ['STATE_FILE', { path: long }], ['PORTABILITY', { path: long, reason: 'r'.repeat(200), suggestion: 's'.repeat(200) }],
    ['SYMLINK', { path: long, target: long }], ['PATH_BUSY', { path: long }],
  ];
  for (const lang of ['en', 'ko'] as const) {
    for (const [code, params] of cases) {
      const text = sanitize(renderClaude(code, params, lang, 'deny'), 'deny');
      assert.ok(text.length <= 800, `${code} ${lang}: ${text.length}`);
    }
  }
});

test('G1 drafts carry no note item', async () => {
  for (const prep of [(d: GateDouble) => d.set.pathState('busy'), (d: GateDouble) => d.set.portability('src/new.ts', 'r', 's')]) {
    const d = gateCtx();
    prep(d);
    const r = { frame: frameOf('src/new.ts'), seat: gateSeat(), startedMono: 0, extend: noExtend, turn: null, trigger: null, afterReply: [] } as HookRequest;
    const dr = draft();
    await runStep('gate.edit', r, dr, d.ctx);
    assert.ok(dr.deny !== null);
    assert.ok(!dr.items.some((i) => i.family === 'note'));
  }
});

test('locate failure or undecided prediction answers G2', async () => {
  for (const status of ['undecided', 'locate_failed'] as const) {
    const d = gateCtx();
    d.set.file('src/a.ts', 'x\n');
    d.set.predict({ status });
    const o = await evaluateEdit(editReq('src/a.ts'), d.ctx, noExtend);
    assert.ok(o.g === 'G2', status);
    assert.equal(o.lease.tentative?.status, status, 'the lease\'s TENTATIVE fence state gets the prediction as given');
    assert.deepEqual(o.lease.tentative?.diskLines, [], 'no whole-file claim');
  }
  // No prediction (a locate failure) → no region outcome (Task 11: row 9 skips to row 13 with no prediction).
  const d = gateCtx();
  assert.equal(await regionRows(editReq('src/a.ts'), null, d.ctx, noExtend), null);
});

test('with noRegions every edit is G2 and no TENTATIVE claim exists; every value is Plan 4-shaped', async () => {
  const d = gateCtx();
  const tools = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] as const;
  for (let i = 0; i < 50; i++) {
    const path = `src/m${i}.ts`;
    if (i % 2 === 0) d.set.file(path, `line ${i}\n`);
    const o = await evaluateEdit(editReq(path, { toolName: tools[i % 4]!, toolUseId: `tu${i}` }), d.ctx, noExtend);
    assert.ok(o.g === 'G2', path);
    assert.deepEqual(o.lease.tentative?.touches ?? [], []);
    assert.deepEqual(o.lease.tentative?.diskLines ?? [], [], 'the TENTATIVE fence state is empty');
    assert.equal(o.lease.view, null, 'noRegions.claimView() is null');
    assert.equal(o.lease.seatId, SEAT);
  }
  assert.equal(d.leases.stateSizes().inflights, 50);
  // Every predict query carries the seat (never an agent id) and the turn origin.
  assert.ok(d.predicts.every((q) => q.seat === SEAT && q.agent === '' && q.turn.origin === 'prompt'));
});

test('two subagents of one seat editing the same function never deny each other', async () => {
  const d = gateCtx();
  d.set.file('src/f.ts', 'function foo() {\n  return 1;\n}\n');
  // The double reports a touch only for claims whose holder seat differs from q.seat; a1's confirmed TENTATIVE claim is held under seat S.
  const held = [{ claimId: 'T-a1', holder: { peer: 'a'.repeat(32), seat: SEAT, agent: 'a1' } }];
  d.set.predict((q) => ({ status: 'located', diskLines: [[2, 2]], touches: held.filter((c) => c.holder.seat !== q.seat).map((c) => ({ claimId: c.claimId, reason: 'overlap' })),
    ownTouches: held.filter((c) => c.holder.seat === q.seat).map((c) => ({ claimId: c.claimId, suspect: false, granted: false })) }));
  const a1 = await evaluateEdit(editReq('src/f.ts', { agentId: 'a1', toolUseId: 'tu-a1' }), d.ctx, noExtend);
  const a2 = await evaluateEdit(editReq('src/f.ts', { agentId: 'a2', toolUseId: 'tu-a2' }), d.ctx, noExtend);
  assert.ok(a1.g === 'G2' && a2.g === 'G2');
  assert.deepEqual(d.predicts.map((q) => [q.seat, q.agent]), [[SEAT, 'a1'], [SEAT, 'a2']], 'the seat is the seat id, the agent only in PredictQuery.agent');
  assert.deepEqual([a1.lease.agentId, a2.lease.agentId], ['a1', 'a2']);
  assert.deepEqual(a2.lease.tentative?.touches, [], 'a sibling subagent\'s claim is the seat\'s own: no touch');
  // SubagentStop(a1) sweeps only a1's lease.
  const stop = { ...frameOf('src/f.ts'), event: 'SubagentStop', h: { ...frameOf('src/f.ts').h, agent_id: 'a1' },
    payload: { event: 'SubagentStop', stop_hook_active: false, background_tasks_running: 0, ids_in_last_message: null } } as HookFrame;
  await runStep('lease.release', { frame: stop, seat: gateSeat(), startedMono: 0, extend: noExtend, turn: null, trigger: null } as HookRequest, draft(), d.ctx);
  assert.equal(d.leases.inflight('tu-a1'), null);
  assert.ok(d.leases.inflight('tu-a2') !== null);
});

test('Task 11: with real region rows, a sibling subagent\'s claim never denies its seat; a sibling seat on this daemon is denied (row 13 deny half)', async () => {
  const d = gateCtx();
  d.set.file('src/f.ts', 'function foo() {\n  return 1;\n}\n');
  const T = '2'.repeat(32);
  // a1's confirmed TENTATIVE claim, held under seat S, is in the claim view; this double reports it as a touch to EVERY seat, so only the
  // gate's own REG-19 seat-level foreignness keeps it from denying S's agents.
  const a1Claim = { claimId: 'T-a1', path: 'src/f.ts', holder: { peer: 'a'.repeat(32), seat: SEAT, epoch: 'e1', agent: 'a1' }, granularity: 'symbol' as const,
    label: { kind: 'function', qualname: 'foo', simple: 'foo', type: '', disc: '' }, regionSpec: 'foo', csId: 'cs1',
    source: { kind: 'tentative', srcBlob: 'a'.repeat(40), srcRanges: [[1, 3]] }, order: { tier: 1 as const, a: 1, b: 0 }, grant: null, reservedForReq: null };
  d.set.regions({ claimView: () => ({ tip: 'e'.repeat(40) as never, claims: [a1Claim] }) });
  d.set.predict({ status: 'located', diskLines: [[2, 2]], touches: [{ claimId: 'T-a1', reason: 'overlap' }] });
  const a2 = await evaluateEdit(editReq('src/f.ts', { agentId: 'a2', toolUseId: 'tu-a2' }), d.ctx, noExtend);
  assert.equal(a2.g, 'G2', 'the seat\'s own subagents are not foreign');
  // Seat T (another seat of this daemon) editing foo(): a1's claim is foreign to T → K1 CLAIM_HELD_DENY with a record.
  const t = await evaluateEdit(editReq('src/f.ts', { seat: gateSeat({ id: T }), agentId: null, toolUseId: 'tu-T', input: { old_string: 'return 1;', new_string: 'return 2;' } }), d.ctx, noExtend);
  assert.ok(t.g === 'G1');
  assert.equal(t.code, 'CLAIM_HELD_DENY');
  assert.equal(t.params['cid'], 'T-a1');
  assert.ok(t.record !== null);
  assert.equal(d.leases.inflight('tu-T'), null, 'a G1 creates no lease');
});

test('row 1 judges with ctx.versions; VersionPolicy.own names the daemon\'s version', () => {
  const v = new VersionPolicy({ pluginVersion: '0.6.1', hookProto: 3 });
  assert.deepEqual(v.own(), { pluginVersion: '0.6.1', hookProto: 3 });
});

test('readSymlinks reads core.symlinks as git reads a boolean; unset or a failed call answers true (fix round 1, row 7)', async () => {
  const of = (v: string | null | Error) => ({ configGet: async (): Promise<string | null> => { if (v instanceof Error) throw v; return v; } });
  for (const v of ['false', 'FALSE', 'no', 'Off', '0', ' false ']) assert.equal(await readSymlinks(of(v)), false, v);
  for (const v of ['true', 'yes', 'on', '1']) assert.equal(await readSymlinks(of(v)), true, v);
  assert.equal(await readSymlinks(of(null)), true);
  assert.equal(await readSymlinks(of(new Error('git failed'))), true);
});
test('a throw past the short read returns the held read before it propagates: predict in a wake turn, pathState (fix round 1, item 10)', async () => {
  const unholds = (d: GateDouble): number => d.calls.filter((c) => c.m === 'reads.unhold').length;
  const w = gateCtx();
  w.set.file('src/a.ts', 'x\n');
  w.set.predict(() => { throw new Error('predict failed'); });
  await assert.rejects(evaluateEdit(editReq('src/a.ts', { seat: gateSeat({ origin: 'wake' }) }), w.ctx, noExtend), /predict failed/);
  assert.equal(w.calls.filter((c) => c.m === 'reads.hold').length, 1);
  assert.equal(unholds(w), 1, 'predict threw: the held read is returned');
  const p = gateCtx();
  p.set.file('src/a.ts', 'x\n');
  // A wake turn takes the read (row 3's early predict) before row 8 runs.
  p.set.wakeScope({ gateEdit: () => 'allow' } as never);
  const ctx = { ...p.ctx, engine: { ...p.ctx.engine, pathState: async () => { throw new Error('pathState failed'); } } } as typeof p.ctx;
  await assert.rejects(evaluateEdit(editReq('src/a.ts', { seat: gateSeat({ origin: 'wake' }) }), ctx, noExtend), /pathState failed/);
  assert.equal(p.calls.filter((c) => c.m === 'reads.hold').length, 1);
  assert.equal(unholds(p), 1, 'pathState threw: the held read is returned');
});