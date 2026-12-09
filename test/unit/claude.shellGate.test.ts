// Plan 5 Task 10: evaluateShell and the gate.shell step (06 §3.9, CCI-28, CCI-22 open half, R1-701, R1-702, R5-05, COO-25; 06 test 22 and
// 30 shell variant, TC-CCI-15 shell rows), unit over the gate ctx double (test/helpers/gateCtx.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateShell, type ShellGateRequest } from '../../src/claude/daemon/shellGate.js';
import { runStep } from '../../src/claude/daemon/pipeline.js';
import { gateCtx, gateSeat, PEER, SEAT, GITDIR, type GateDouble } from '../helpers/gateCtx.js';
import type { HookRequest, ReplyDraft } from '../../src/claude/daemon/ctx.js';
import type { HookFrame, ShellTool } from '../../src/claude/wire/frames.js';
import type { ViewClaimCopy, ClaimViewCopy } from '../../src/claude/daemon/claudeDaemon.js';
import type { Oid } from '../../src/git/oid.js';

const req = (command: string, o: Partial<ShellGateRequest> = {}): ShellGateRequest =>
  ({ seat: gateSeat(), agentId: null, sessionId: 's1', tool: 'Bash', toolUseId: 'tb1', command, background: false, ...o });
const view = (o: unknown): unknown => (o as { g: string }).g === 'G1' ? { g: 'G1', code: (o as { code: string }).code, cls: ((o as { params: { class: string } }).params).class } : { g: (o as { g: string }).g };
const foreignHeld = (path: string): ViewClaimCopy => ({ claimId: 'C1', path, holder: { peer: PEER, seat: '2'.repeat(32), epoch: 'e', agent: '' }, source: { kind: 'folded' } } as unknown as ViewClaimCopy);

async function answer(d: GateDouble, command: string, o: Partial<ShellGateRequest> = {}): Promise<unknown> {
  return view(await evaluateShell(req(command, o), d.ctx));
}

test('every class answers G1 {class, hint} with its code; read-only commands open the TXN', async () => {
  const d = gateCtx();
  const cases: Array<[string, ShellTool, unknown]> = [
    ['cd sub && git reset --hard', 'Bash', { g: 'G1', code: 'SHELL_GIT', cls: 'a' }],
    ['& git.exe stash', 'PowerShell', { g: 'G1', code: 'SHELL_GIT', cls: 'a' }],
    ['black .', 'Bash', { g: 'G1', code: 'SHELL_FORMATTER', cls: 'b' }],
    ['black a.py', 'Bash', { g: 'G2' }],
    ['node C:/p/dist/cli.js save', 'Bash', { g: 'G1', code: 'SHELL_COWORK_CLI', cls: 'd' }],
    ['node C:/p/dist/cli.js status', 'Bash', { g: 'G2' }],
    ['rm .git/cowork/live', 'Bash', { g: 'G1', code: 'SHELL_COWORK_CLI', cls: 'd' }],
    [`rm ${GITDIR}/cowork/live`, 'Bash', { g: 'G1', code: 'SHELL_COWORK_CLI', cls: 'd' }],
    ['cat "$CLAUDE_PLUGIN_DATA/ipc.key"', 'Bash', { g: 'G1', code: 'SHELL_COWORK_CLI', cls: 'd' }],
    ['cat .git/cowork/status.json', 'Bash', { g: 'G2' }],
    ['claude --worktree x', 'Bash', { g: 'G1', code: 'WORKTREE_DENY', cls: 'e' }],
    ['git status', 'Bash', { g: 'G2' }],
  ];
  let n = 0;
  for (const [command, tool, want] of cases) assert.deepEqual(await answer(d, command, { tool, toolUseId: `t${n++}` }), want, command);
  const o = await evaluateShell(req('git commit -m x'), d.ctx);
  assert.ok(o.g === 'G1');
  assert.equal(typeof o.params['hint'], 'string');
  assert.ok((o.params['hint'] as string).length > 0);
  assert.deepEqual(Object.keys(o.params).sort(), ['class', 'hint']);
});

test('class (c) denies only when a literal target holds a foreign HELD claim', async () => {
  const cmds: Array<[string, ShellTool]> = [["sed -i 's/a/b/' src/a.py", 'Bash'], ["perl -pi -e 's/a/b/' src/a.py", 'Bash'], ['echo x > src/a.py', 'Bash'],
    ['echo x >> src/a.py', 'Bash'], ['tee src/a.py', 'Bash'], [`python -c "open('src/a.py','w')"`, 'Bash'], ['Set-Content src/a.py x', 'PowerShell'], ['Out-File src/a.py', 'PowerShell']];
  for (const [command, tool] of cmds) {
    const held = gateCtx();
    held.set.regions({ claimViewOf: (k) => (k.peer === PEER && k.seat === SEAT ? [foreignHeld('src/a.py')] : []) });
    assert.deepEqual(await answer(held, command, { tool }), { g: 'G1', code: 'SHELL_INPLACE', cls: 'c' }, command);
    const none = gateCtx();
    none.set.regions({ claimViewOf: () => [foreignHeld('src/b.py')] });
    assert.deepEqual(await answer(none, command, { tool }), { g: 'G2' }, `${command}: no claim on the target`);
    assert.equal(none.leases.stateSizes().inflights + none.leases.txnsAll().length, 1, 'the TXN opens');
    assert.deepEqual(await answer(gateCtx(), command, { tool }), { g: 'G2' }, `${command}: noRegions`);
  }
});

test('in a wake turn every file-writing command → WAKE_TURN in both modes; read-only commands run', async () => {
  for (const mode of ['allow', 'deny'] as const) {
    for (const command of ['echo x > out.txt', 'black .', "sed -i 's/a/b/' any.py"]) {
      const d = gateCtx();
      d.set.turnEdits(mode);
      const o = await evaluateShell(req(command, { seat: gateSeat({ origin: 'wake' }) }), d.ctx);
      assert.deepEqual(o.g === 'G1' ? [o.code, o.params] : o.g, ['WAKE_TURN', { mode }], `${mode}: ${command}`);
      assert.equal(d.leases.txnsAll().length, 0);
    }
    for (const command of ['ls', 'cat a.py', 'git status', 'npm test', 'node gen.js']) {
      const d = gateCtx();
      d.set.turnEdits(mode);
      const o = await evaluateShell(req(command, { seat: gateSeat({ origin: 'wake' }) }), d.ctx);
      assert.equal(o.g, 'G2', `${mode}: ${command}`);
      assert.equal(d.leases.txnsAll().length, 1, 'the TXN opens');
    }
  }
  // A human turn: the same writer passes (no claim).
  assert.deepEqual(await answer(gateCtx(), 'echo x > out.txt'), { g: 'G2' });
});

test('a passing shell call opens the TXN and answers G2, or G3 under OFFLINE/AUTH', async () => {
  const tip = 'e'.repeat(40) as Oid;
  for (const [tool, background, pause, g] of [['Bash', false, null, 'G2'], ['Monitor', false, 'NONRETRYABLE', 'G2'], ['PowerShell', true, 'OFFLINE', 'G3'], ['Bash', true, 'AUTH', 'G3']] as const) {
    const d = gateCtx();
    const cv: ClaimViewCopy = { tip, claims: [] };
    d.set.regions({ claimView: () => cv });
    d.set.pause(pause);
    d.set.snapshot(new Map([['src/a.ts', { oid: 'b'.repeat(40) as Oid, stat: null }]]));
    const renews: string[] = [];
    const orig = d.leases.renewReads.bind(d.leases);
    d.leases.renewReads = (s: string) => { renews.push(s); orig(s); };
    const o = await evaluateShell(req('npm test', { tool, background, toolUseId: `t-${tool}` }), d.ctx);
    assert.equal(o.g, g);
    assert.ok('txn' in o);
    const txns = d.leases.txnsAll();
    assert.equal(txns.length, 1, 'openTxn once');
    assert.deepEqual({ tool: txns[0]!.tool, background: txns[0]!.background, foldHeight: txns[0]!.foldHeight, view: txns[0]!.view, sOpen: txns[0]!.sOpen, id: txns[0]!.toolUseId },
      { tool, background, foldHeight: 7, view: cv, sOpen: { 'src/a.ts': 'b'.repeat(40) }, id: `t-${tool}` });
    assert.deepEqual(renews, [SEAT], 'every gate.shell run renews the seat\'s READ leases');
  }
  const d = gateCtx();
  const o = await evaluateShell(req('git stash'), d.ctx);
  assert.equal(o.g, 'G1');
  assert.equal(d.leases.txnsAll().length, 0, 'a G1 opens none');
});

const frame = (command: string, tool: ShellTool = 'Bash'): HookFrame => ({
  t: 'hook', event: 'PreToolUse',
  h: { seat_key: 'k', claude_pid: 1, session_id: 's1', prompt_id: 'p1', agent_id: 'ag1', agent_type: null, permission_mode: 'default', repo_root: '/repo', plugin_version: '0.6.1', hook_proto: 3 },
  payload: { event: 'PreToolUse', gating: 'shell', tool_name: tool, tool_use_id: 'tb9', command, run_in_background: true },
});
const draft = (): ReplyDraft => ({ carrier: 'none', items: [], deny: null, block: null, done: false });

test('gate.shell: a G1 sets the deny and traces g1; a pass opens the TXN with the frame\'s agent and background; an edit frame is not this step\'s', async () => {
  const d = gateCtx();
  const r = { frame: frame('git pull'), seat: gateSeat(), startedMono: 0, extend: () => false, turn: null, trigger: null, afterReply: [] } as HookRequest;
  const dr = draft();
  await runStep('gate.shell', r, dr, d.ctx);
  assert.equal(dr.deny?.code, 'SHELL_GIT');
  assert.equal(dr.deny?.form, 'other');
  const e = gateCtx();
  const dr2 = draft();
  await runStep('gate.shell', { ...r, frame: frame('ls', 'PowerShell') } as HookRequest, dr2, e.ctx);
  assert.equal(dr2.deny, null);
  assert.deepEqual(dr2.items, []);
  const t = e.leases.txn('tb9');
  assert.deepEqual([t?.tool, t?.agentId, t?.background, t?.sessionId], ['PowerShell', 'ag1', true, 's1']);
  assert.deepEqual([d, e].map((x) => x.trace.events.filter((ev) => ev.kind === 'hook').map((ev) => [(ev as { outcome: string }).outcome, (ev as { code: string | null }).code])),
    [[['g1', 'SHELL_GIT']], [['g2', null]]]);
  const f = gateCtx();
  const editFrame = { ...frame('x'), payload: { event: 'PreToolUse', gating: 'edit', tool_name: 'Edit', tool_use_id: 'te', path: 'src/a.ts', tool_input: {} } } as HookFrame;
  await runStep('gate.shell', { ...r, frame: editFrame } as HookRequest, draft(), f.ctx);
  assert.equal(f.leases.txnsAll().length, 0);
});
