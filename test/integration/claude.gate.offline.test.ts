// Plan 5 Task 10 (integration): G3 under OFFLINE (06 test 14, CCI-15, R1-405, glossary 짠25.2 item 4, A10-6). The remote is renamed away; once
// the engine's publish pause is OFFLINE every Edit answers G3 and carries no OFFLINE note of its own. The seat's first hook of the episode
// carries Task 7's OFFLINE transition pair once, its first hook at offline_for_s ??600 the repeat once, and later G3s carry none. The leases
// keep their TENTATIVE predictions and no claim op is drafted while offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { seatHarness } from '../helpers/seatHarness.js';
import type { StatusJson } from '../../src/engine/status.js';
import type { PeerFixture } from '../helpers/coreFixture.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';

const T10 = { timeout: 10 * 60_000 };

async function waitFor(cond: () => boolean, what: string, capMs = 30_000): Promise<void> {
  const end = Date.now() + capMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`waitFor timed out after ${capMs} ms: ${what}`);
    await new Promise<void>((r) => { setTimeout(r, 5).unref(); });
  }
}
const untilPrinted = (ctx: DaemonCtx): Promise<void> => waitFor(() => ctx.events.sizes().unprinted === 0, 'the reply batch was printed');
async function statusOf(p: PeerFixture): Promise<StatusJson> {
  return JSON.parse((await readFile(join(p.deps.paths.coworkDir, 'status.json'))).toString('utf8')) as StatusJson;
}
const offlineLines = (s: string | null | undefined): number => (s ?? '').split('\n').filter((l) => l.includes('OFFLINE')).length;

test('G3 under OFFLINE: OFFLINE text once per episode, again at 10 min; claims stay TENTATIVE', T10, async () => {
  const h = await seatHarness({ peers: 1 });
  try {
    const fx = h.engines;
    await fx.startAll();
    await fx.rounds(2);
    const p = fx.peers[0]!;
    const ctx = h.daemons[0]!.ctx;
    const seat = h.fakeSeat(0);
    await seat.hello();
    await seat.hook('SessionStart', { source: 'startup', session_id: 'a1' });
    await untilPrinted(ctx);
    const away = `${fx.remote.dir}.away`;
    await rename(fx.remote.dir, away);
    try {
      let s: StatusJson | null = null;
      for (let i = 0; i < 40; i++) {
        await h.advance(10_000);
        await p.engine.iterate();
        s = await statusOf(p);
        if (s.publish_pause === 'OFFLINE') break;
      }
      assert.ok(s !== null && s.publish_pause === 'OFFLINE', 'the engine paused publishing: OFFLINE');
      const outboxBefore = h.outboxOf(0).drafts().length;
      const edit = async (id: string): Promise<{ text: string; system: string | null }> => {
        const r = await seat.hook('PreToolUse', { tool_name: 'Edit', tool_use_id: id });
        assert.equal(r.exit, 0, `${id}: a G3 is no deny`);
        await untilPrinted(ctx);
        const lease = ctx.leases.inflight(id);
        assert.ok(lease !== null, `${id}: the G3 took its INFLIGHT lease`);
        assert.ok(lease.tentative !== null, `${id}: the lease keeps its TENTATIVE prediction`);
        return { text: r.reply?.text ?? '', system: r.reply?.system ?? null };
      };
      const first = await edit('e1');
      assert.deepEqual([offlineLines(first.text), offlineLines(first.system)], [1, 1], 'the first hook of the episode carries the OFFLINE pair once');
      const second = await edit('e2');
      assert.deepEqual([offlineLines(second.text), offlineLines(second.system)], [0, 0], 'later G3s carry none (no OFFLINE note of the gate\'s own)');
      for (let i = 0; i < 12; i++) {
        await h.advance(60_000);
        await p.engine.iterate();
      }
      const repeat = await edit('e3');
      assert.equal(offlineLines(repeat.text), 1, 'the first hook at offline_for_s ??600 carries the repeat once');
      const after = await edit('e4');
      assert.deepEqual([offlineLines(after.text), offlineLines(after.system)], [0, 0]);
      const hooks = h.trace.events.filter((e) => e.kind === 'hook' && (e as { event: string }).event === 'PreToolUse').map((e) => (e as { outcome: string }).outcome);
      assert.deepEqual(hooks.slice(-4), ['g3', 'g3', 'g3', 'g3']);
      assert.equal(h.outboxOf(0).drafts().length, outboxBefore, 'no claim op is drafted while offline');
    } finally {
      await rename(away, fx.remote.dir);
    }
  } finally {
    await h.cleanup();
  }
});
