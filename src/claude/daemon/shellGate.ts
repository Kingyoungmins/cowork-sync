// src/claude/daemon/shellGate.ts — the shell gate (CCI-28, CCI-29 class e, 06 §3.9, R5-05). Advisory: the tokenizer and
// classify are pure (src/claude/wire/shellTokens.ts); a passing call opens the TXN with the stat scan of CCI-22.
import { join } from 'node:path';
import { registerStep } from './pipeline.js';
import { traceGate, type GateOutcome } from './gate.js';
import { foreignHeldOnPath } from './regions.js';
import { scanTxnOpen, type Txn } from './leases.js';
import { classify, tokenize, writesFiles, type ShellHit } from '../wire/shellTokens.js';
import type { ShellTool } from '../wire/frames.js';
import type { DaemonCtx } from './ctx.js';
import type { Seat } from './seats.js';
import type { CarrierItem } from './carriers.js';

const CLASS_OF: Readonly<Record<ShellHit['cls'], { cls: 'a' | 'b' | 'c' | 'd' | 'e'; code: string; hint: string }>> = Object.freeze({
  git: { cls: 'a', code: 'SHELL_GIT', hint: 'commonhold keeps HEAD, the index and the worktree; ask the user to run this git command' },
  formatter: { cls: 'b', code: 'SHELL_FORMATTER', hint: 'run the formatter on the files you changed, named one by one' },
  inplace: { cls: 'c', code: 'SHELL_INPLACE', hint: 'a teammate holds a claim in that file; change it with the Edit tool' },
  cowork_cli: { cls: 'd', code: 'SHELL_COWORK_CLI', hint: 'the user runs /cowork verbs; use the cowork MCP tools' },
  worktree: { cls: 'e', code: 'WORKTREE_DENY', hint: 'worktree sessions are not coordinated by commonhold in v1' },
});

const g1 = (code: string, params: Record<string, string>): GateOutcome => ({ g: 'G1', code, params, form: 'other', record: null });

export interface ShellGateRequest { seat: Seat; agentId: string | null; sessionId: string; tool: ShellTool; toolUseId: string; command: string; background: boolean }

/** Advisory: (a) SHELL_GIT, (b) SHELL_FORMATTER, (c) SHELL_INPLACE when a literal target holds a foreign HELD claim
 *  (foreignHeldOnPath over RegionsPort.claimViewOf, X-20), (d) SHELL_COWORK_CLI, (e) WORKTREE_DENY (claude -w/--worktree)
 *  → G1 {class, hint}; in a wake-originated turn writesFiles() → G1 WAKE_TURN {mode} in both modes; otherwise the TXN
 *  opens (G2, or G3 under publish pause OFFLINE or AUTH). */
export async function evaluateShell(req: ShellGateRequest, ctx: DaemonCtx): Promise<GateOutcome | { g: 'G2' | 'G3'; note: CarrierItem | null; txn: Txn }> {
  const seatId = req.seat.seatId ?? '';
  ctx.leases.renewReads(seatId);                                         // every gate.shell run renews the seat's READ leases
  const segs = tokenize(req.command, req.tool);
  // 06 §3.9 last paragraph (R5-05, COO-25): a wake-originated turn runs no file-writing command, in both wake.turnEdits modes.
  if (req.seat.turn.origin === 'wake' && writesFiles(segs)) return g1('WAKE_TURN', { mode: ctx.prefs().wakeTurnEdits });
  const hits = classify(segs, { gitdir: ctx.repo.gitdir, root: ctx.repo.root, dataDir: ctx.repo.dataDir, platform: process.platform });
  const reader = { peer: ctx.seats.peerId(), seat: seatId };
  for (const h of hits) {
    if (h.cls === 'inplace' && !h.targets.some((t) => foreignHeldOnPath(ctx.bindings.regions, reader, t))) continue;
    const c = CLASS_OF[h.cls];
    const hint = h.cls === 'cowork_cli' && h.why === 'acting_verb' ? 'the user runs the /cowork verb; use the cowork MCP tools' : c.hint;
    return g1(c.code, { class: c.cls, hint });
  }
  // CCI-22: S_open = the newest snapshot before the reply, with the 20 ms stat scan; the claim view read at this Pre (X-20).
  const eng = ctx.engine;
  const scan = await scanTxnOpen(ctx.ports.fs, ctx.ports.clock, eng.snapshotEntries(), (p) => join(ctx.repo.root, p));
  const txn = ctx.leases.openTxn({ toolUseId: req.toolUseId, seatId, agentId: req.agentId, sessionId: req.sessionId, tool: req.tool, foldHeight: eng.foldedHeight(),
    sOpen: scan.sOpen, approximate: scan.approximate, background: req.background, csId: null, view: ctx.bindings.regions.claimView(),
    ...(scan.preDirty.size > 0 ? { preDirty: scan.preDirty } : {}) });
  const pause = eng.publishPause();
  return { g: pause === 'OFFLINE' || pause === 'AUTH' ? 'G3' : 'G2', note: null, txn };
}

/** The gate.shell step (PreToolUse of Bash|PowerShell|Monitor): G1 → the deny; G2/G3 → the TXN is open, no note. */
registerStep('gate.shell', async (r, d, ctx) => {
  const p = r.frame.payload;
  if (p.event !== 'PreToolUse' || p.gating !== 'shell') return;
  const h = r.frame.h;
  const out = await evaluateShell({ seat: r.seat, agentId: h.agent_id, sessionId: h.session_id, tool: p.tool_name, toolUseId: p.tool_use_id,
    command: p.command, background: p.run_in_background }, ctx);
  if (out.g === 'G1') {
    traceGate(ctx, r, p.tool_use_id, { g: 'G1', code: out.code });
    d.deny = { code: out.code, params: out.params, form: out.form };
    return;
  }
  traceGate(ctx, r, p.tool_use_id, { g: out.g });
  if (out.note !== null) d.items.push(out.note);
});
