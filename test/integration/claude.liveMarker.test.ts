// Plan 5 Task 9: MarkerBackstop (06 §3.17.4 "Live marker vanished", CCI-53, R2-I5; 06 test 42 marker part) — the `live`
// marker this daemon owns comes back at once on fs.watch (realWatch) and at the next 30 s check without it, with one security
// event, one LIVE_MARKER_RESTORED health event and one notification; a removal the drain expects restores nothing; the cowork
// directory itself gone → the shutdown instead. Real files in a temp root on the real Fs port.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { MarkerBackstop, liveMarkerContent } from '../../src/claude/daemon/liveness.js';
import { realFs, realWatch } from '../../src/ports/fs.js';
import { recordingNotifier } from '../../src/ports/notifier.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import type { OpDraft } from '../../src/board/ops.js';
import { makeTempRoot } from '../helpers/tmp.js';

async function rig(label: string): Promise<{ ctx: DaemonCtx; marker: string; coworkDir: string; sec: string[]; ops: OpDraft[]; notifier: ReturnType<typeof recordingNotifier>; cleanup(): Promise<void> }> {
  const { root, cleanup } = await makeTempRoot(label);
  const coworkDir = join(root, '.git', 'cowork');
  await mkdir(coworkDir, { recursive: true });
  const marker = join(coworkDir, 'live');
  await writeFile(marker, liveMarkerContent(root));
  const sec: string[] = [];
  const ops: OpDraft[] = [];
  const notifier = recordingNotifier();
  const ctx = {
    repo: { root, gitdir: join(root, '.git'), coworkDir, dataDir: join(root, 'data'), endpointRoot: root },
    ports: { fs: realFs, notifier },
    security: { event: (code: string) => { sec.push(code); } },
    engine: { addOps: (d: readonly OpDraft[]) => { ops.push(...d); } },
  } as unknown as DaemonCtx;
  return { ctx, marker, coworkDir, sec, ops, notifier, cleanup };
}

const exists = async (p: string): Promise<boolean> => (await realFs.lstat(p)) !== null;

test('live marker deleted → back within 30 s (at once on fs.watch), one security event, one LIVE_MARKER_RESTORED health event, one notification; the drain\'s removal restores nothing', async () => {
  // With fs.watch delivering the change.
  const w = await rig('live-marker-watch');
  try {
    const before = await readFile(w.marker);
    let shutdowns = 0;
    const b = new MarkerBackstop(w.ctx, realWatch, async () => { shutdowns += 1; });
    b.start();
    await delay(50);
    await rm(w.marker);
    const until = Date.now() + 5_000;
    while (!(await exists(w.marker)) && Date.now() < until) await delay(10);
    assert.ok(await exists(w.marker), 'restored by the watch');
    await b.check();   // a concurrent 30 s check finds it present: nothing more
    assert.deepEqual(await readFile(w.marker), before, 'the same content (the canonical root)');
    assert.deepEqual(w.sec, ['LIVE_MARKER_RESTORED']);
    assert.deepEqual(w.ops, [{ type: 'event', cid: '', kind: 'health', refs: [], reason_code: 'LIVE_MARKER_RESTORED' }]);
    assert.deepEqual(w.notifier.calls.map((c) => [c.cls, c.code, c.params]), [['NT_LIVE_MARKER_RESTORED', 'LIVE_MARKER_RESTORED', { repo: (w.ctx.repo.root) }]]);
    assert.equal(shutdowns, 0);

    // The drain's removal (the SIGTERM stop of daemon.js run): expectRemoval(true) → nothing restored.
    b.expectRemoval(true);
    await rm(w.marker);
    await delay(300);
    assert.equal(await b.check(), 'ok');
    assert.equal(await exists(w.marker), false, 'the expected removal restores nothing');
    assert.equal(w.sec.length, 1);
    b.stop();
  } finally {
    await w.cleanup();
  }

  // Without a watch: the next 30 s check restores it; <gitdir>/cowork/ deleted → shutdown instead.
  const n = await rig('live-marker-poll');
  try {
    let shutdowns = 0;
    const b = new MarkerBackstop(n.ctx, () => { throw new Error('no watch on this volume'); }, async () => { shutdowns += 1; });
    b.start();
    await rm(n.marker);
    assert.equal(await exists(n.marker), false, 'nothing restores it before the check');
    assert.equal(await b.check(), 'restored');
    assert.equal(await exists(n.marker), true);
    assert.equal(await b.check(), 'ok');
    assert.deepEqual([n.sec.length, n.ops.length, n.notifier.calls.length], [1, 1, 1], 'once per restoration');
    await rm(n.coworkDir, { recursive: true, force: true });
    assert.equal(await b.check(), 'shutdown');
    assert.equal(shutdowns, 1);
    assert.equal(n.sec.length, 1, 'no restoration when the directory is gone');
  } finally {
    await n.cleanup();
  }
});
