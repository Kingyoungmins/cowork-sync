// Plan 5 Task 10 (integration): the edit gate over a real engine (06 §3.5.2 row 8, BL2-06, ENG-38, R5-30, C17, OQ-27 (r3)). The gate frame
// runs with the production EngineView of a makeEngines peer (Writer.pathState: the one permitted wait, ≤ 250 ms on the engine clock) while a
// teammate's apply to the same path is held at yieldPoint('apply.beforePhase2'); the rest of the ctx is the unit double (test/helpers/gateCtx.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep } from '../../src/engine/apply.js';
import { evaluateEdit } from '../../src/claude/daemon/gate.js';
import { engineView } from '../../src/claude/daemon/engineView.js';
import { makeEngines } from '../helpers/engineFixture.js';
import { buf, prep } from '../helpers/publishHelpers.js';
import { until } from '../helpers/claudeRig.js';
import { gateCtx, editReq } from '../helpers/gateCtx.js';
import { C } from '../../src/claude/wire/constants.js';
import { PATH_BUSY_WAIT_MS } from '../../src/engine/writer.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import { spawnSync } from 'node:child_process';
import { seatHarness } from '../helpers/seatHarness.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { handleEditPost } from '../../src/claude/daemon/post.js';
import { notSharedPaths } from '../../src/claude/daemon/mcpTools.js';
import { editLease, postCtx, postReq } from '../helpers/postCtx.js';

const T10 = { timeout: 10 * 60_000 };
const F = 'src/a.ts';

test('PATH_BUSY when a write group on the path does not finish within 250 ms', T10, async () => {
  const fx = await makeEngines('p5-gate-busy', { n: 2, files: { [F]: buf('one\n') } });
  try {
    await fx.startAll();
    const pa = fx.peers[0]!;
    const view = engineView(pa.engine, pa.core);
    // Fix round 1: the race is the engine's, on the engine clock. Two virtual timers run on pa.clock: the teammate's group parks at
    // yieldPoint('apply.beforePhase2') for holdMs, and the writer's PATH_BUSY_WAIT_MS sleep (VirtualClock.sleep would advance and resolve
    // at once, so the 250 ms race would always be lost). The test is only the scheduler: it moves the clock in 10 ms steps, fires each
    // timer that falls due, and after one fires lets the work it freed run to its next stop (the group to its end, or the gate to its
    // answer) before the clock moves on. Which timer falls due first decides the answer.
    const hold = async (holdMs: number): Promise<{ g: string; code: string | null; waitedMs: number }> => {
      const timers: Array<{ at: number; fire: () => void }> = [];
      const timer = (ms: number): Promise<void> => new Promise<void>((r) => { timers.push({ at: pa.clock.monoMs() + ms, fire: r }); });
      const fireDue = (): number => {
        const due = timers.filter((t) => t.at <= pa.clock.monoMs()).sort((a, b) => a.at - b.at);
        for (const t of due) { timers.splice(timers.indexOf(t), 1); t.fire(); }
        return due.length;
      };
      let reached = false;
      fx.scheduler.onYield = async (name) => {
        if (name !== 'apply.beforePhase2' || reached) return;
        reached = true;
        await timer(holdMs);
      };
      const clk = (pa.core.writer as unknown as { d: { clock: { sleep: (ms: number) => Promise<void> } } }).d.clock;
      const virtualSleep = clk.sleep.bind(clk);
      let waitArmed = false;
      clk.sleep = (ms: number): Promise<void> => {
        if (ms !== PATH_BUSY_WAIT_MS || waitArmed) return virtualSleep(ms);
        waitArmed = true;
        return timer(ms);
      };
      try {
        const applying = applyStep(pa.core, await prep(pa, true));
        const applyDone = applying.then(() => undefined, () => undefined);
        await until(() => reached, 'the apply parks at apply.beforePhase2');
        const d = gateCtx();
        const ctx = { ...d.ctx, engine: view } as DaemonCtx;
        const t0 = pa.clock.monoMs();
        let answered = false;
        const answer = evaluateEdit(editReq(F), ctx, () => false);
        const answerDone = answer.then(() => { answered = true; }, () => { answered = true; });
        await until(() => waitArmed || answered, 'the gate reaches row 8');
        while (!answered && pa.clock.monoMs() - t0 < 1_000) {
          pa.clock.advance(10);
          if (fireDue() > 0) await Promise.race([applyDone, answerDone]);
        }
        const o = await answer;
        const waitedMs = pa.clock.monoMs() - t0;
        while (timers.length > 0) { pa.clock.advance(10); fireDue(); }   // the hold runs out (300 ms) when the group was still parked
        fx.scheduler.onYield = null;
        await applying;
        return { g: o.g, code: o.g === 'G1' ? o.code : null, waitedMs };
      } finally {
        fx.scheduler.onYield = null;
        delete (clk as { sleep?: unknown }).sleep;   // back to VirtualClock.prototype.sleep
      }
    };
    await fx.pushTeamChange({ [F]: buf('two\n') });
    fx.advance(10_000);
    const busy = await hold(300);
    assert.equal(busy.g, 'G1');
    assert.equal(busy.code, 'PATH_BUSY');
    assert.ok(busy.waitedMs <= C.WRITER_GATE_WAIT_MS, `answered after ≤ 250 ms of waiting (${busy.waitedMs} ms on the engine clock)`);
    await fx.pushTeamChange({ [F]: buf('three\n') });
    fx.advance(10_000);
    const finished = await hold(200);
    assert.equal(finished.g, 'G2', `the group finished within the wait: G2 (${JSON.stringify(finished)})`);
    assert.ok(finished.waitedMs >= 200 && finished.waitedMs < C.WRITER_GATE_WAIT_MS, `answered when the group ended (${finished.waitedMs} ms)`);
    // 'pending': F's group was deferred ('locked' in meta.pending, the writer's pending set). The real EngineView answers it from memory:
    // G2, the reason read from meta.pending, and no git call (a spy over the peer's runner counts them).
    const writer = pa.core.writer as unknown as { pendingPaths: Set<string> };
    const meta = pa.core.view!.meta as { pending: Record<string, string> };
    writer.pendingPaths.add(F);
    meta.pending[F] = 'locked';
    const repo = pa.core.repo as unknown as { runner: { run: (...a: unknown[]) => unknown } };
    const realRunner = repo.runner;
    let gitCalls = 0;
    repo.runner = new Proxy(realRunner, {
      get: (t, k) => {
        const v = Reflect.get(t, k) as unknown;
        if (k === 'run') return (...a: unknown[]) => { gitCalls++; return t.run(...a); };
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
    try {
      const d = gateCtx();
      const ctx = { ...d.ctx, engine: view } as DaemonCtx;
      assert.equal(await view.pathState(F), 'pending');
      assert.equal((await evaluateEdit(editReq(F), ctx, () => false)).g, 'G2');
      assert.equal(view.pendingReason(F), 'locked');
      assert.equal(gitCalls, 0, 'the pending answer makes no git call');
    } finally {
      repo.runner = realRunner;
      writer.pendingPaths.delete(F);
      delete meta.pending[F];
    }
  } finally {
    fx.scheduler.onYield = null;
    await fx.cleanup();
  }
});

test('a Write, Edit or NotebookEdit of a new path over the real EngineView gets its row 5/6/14 decision, never a throw (new-file Write fix)', T10, async () => {
  // The SIM seats smoke: every Write to join(root, 'seat', '<peer>-s<n>.txt') was denied with no `hook` trace row, so evaluateEdit threw
  // (G4). Each case runs the gate over the real EngineView of a started peer; a throw is captured as the answer so the cell names it.
  const fx = await makeEngines('p5-gate-newfile', { n: 1, files: { [F]: buf('one\n') } });
  try {
    await fx.startAll();
    await fx.rounds(2);
    const pa = fx.peers[0]!;
    const view = engineView(pa.engine, pa.core);
    const ask = async (path: string, o: Partial<Parameters<typeof editReq>[1]> = {}): Promise<{ g: string; code: string | null; note: unknown; error: string | null }> => {
      const d = gateCtx();
      const ctx = { ...d.ctx, engine: view } as DaemonCtx;
      try {
        const out = await evaluateEdit(editReq(path, { toolUseId: `tu-${path}-${String(o.toolName ?? 'Edit')}`, ...o }), ctx, () => false);
        return { g: out.g, code: out.g === 'G1' ? out.code : null, note: out.g === 'G1' ? null : out.note, error: null };
      } catch (e) {
        return { g: 'throw', code: null, note: null, error: e instanceof Error ? e.message : String(e) };
      }
    };
    const write = (content: string): Partial<Parameters<typeof editReq>[1]> => ({ toolName: 'Write', input: { content } });
    for (const [path, o] of [
      ['seat/p1-s1.txt', write('hello\n')],                                   // the smoke's path: parent dir absent
      ['src/new.ts', write('export const x = 1;\n')],                          // parent dir present
      ['deep/never/made/new.md', write('# x\n')],                              // several missing ancestors
      ['seat/p1-s2.txt', {}],                                                  // Edit of a new path (Claude Code refuses it later; the gate must not throw)
      ['nb/new.ipynb', { toolName: 'NotebookEdit', input: { notebook: { new_source: 'x', edit_mode: 'insert', cell_type: 'code' } } }],
    ] as const) {
      const a = await ask(path, o as Partial<Parameters<typeof editReq>[1]>);
      assert.deepEqual(a, { g: 'G2', code: null, note: null, error: null }, `${path} (${String((o as { toolName?: string }).toolName ?? 'Edit')}): G2, no note`);
    }
    // Row 5 for a new path D6 refuses (secret-like name; U10 > 1 MiB by the Write's content): G2 with the NOT_SHARED note, reason = the
    // scope class (06 §3.5.2 row 5); the unit cell over the same EngineView names the D6 reasons.
    for (const [path, content] of [['.env', 'A=1\n'], ['big.txt', 'x'.repeat(1_048_577)]] as const) {
      const a = await ask(path, write(content));
      assert.equal(a.error, null, `${path}: no throw`);
      assert.equal(a.g, 'G2', `${path}: G2`);
      const note = a.note as { code?: string; params?: { path?: string; reason?: string } } | null;
      assert.deepEqual({ code: note?.code, path: note?.params?.path, reason: note?.params?.reason }, { code: 'NOT_SHARED', path, reason: 'NOT_ADMITTED' }, path);
    }
    // Row 6 still owns a non-portable new name (row 5 does not take D6's portability row): G1 PORTABILITY.
    const nul = await ask('NUL.txt', write('x\n'));
    assert.deepEqual({ g: nul.g, code: nul.code, error: nul.error }, { g: 'G1', code: 'PORTABILITY', error: null });
  } finally {
    await fx.cleanup();
  }
});

test('new-file fix round 1: an ignored, ignored-dir, attribute-off or never-listed new path is never LIVE over the real EngineView (gate, Post, MCP); a listed one is', T10, async () => {
  // Review of f9486736: round 0 classed a new path LIVE when its ignore status and attributes were unknown, so a Write of a gitignored
  // config/database.yml took a TENTATIVE claim at the gate, a claim and a confirmation at the Post, and could enter a PIN record.
  const files = { [F]: buf('one\n'), '.gitignore': buf('config/database.yml\nbuild/\n'), '.gitattributes': buf('gen/** cowork-sync=off\n') };
  const fx = await makeEngines('p5-gate-newfile-r1', { n: 1, files });
  try {
    await fx.startAll();
    const pa = fx.peers[0]!;
    const put = (p: string, b: string): void => {
      const abs = join(pa.deps.paths.workTree, ...p.split('/'));
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, b);
    };
    put('src/listed.ts', 'export const y = 2;\n');
    put('config/database.yml', 'password: x\n');
    put('build/out.js', 'x\n');
    put('gen/x.ts', 'x\n');
    fx.advance(10_000);
    await fx.rounds(3);
    const view = engineView(pa.engine, pa.core);
    const PENDING = { cls: 'NOT_ADMITTED', reason: null, pending: true };
    for (const p of ['config/database.yml', 'build/out.js', 'build/deep/never.js', 'gen/y.ts', 'src/never.ts']) assert.deepEqual(view.scopeOf(p), PENDING, p);
    assert.deepEqual(view.scopeOf('gen/x.ts'), { cls: 'NOT_ADMITTED', reason: 'generated' }, 'the tick refused it by its attribute');
    assert.equal(view.scopeOf('src/listed.ts').cls, 'LIVE', 'listed and admitted by a tick');
    // Gate: G2 with no note (the path may still be shared), no predict and so no TENTATIVE claim, the INFLIGHT lease taken.
    for (const p of ['config/database.yml', 'build/out.js', 'gen/y.ts', 'src/never.ts']) {
      const d = gateCtx();
      const out = await evaluateEdit(editReq(p, { toolUseId: `tu-${p}`, toolName: 'Write', input: { content: 'x\n' } }), { ...d.ctx, engine: view } as DaemonCtx, () => false);
      assert.deepEqual({ g: out.g, note: out.g === 'G1' ? 'G1' : out.note, predicts: d.predicts.length, lease: d.leases.inflight(`tu-${p}`) !== null },
        { g: 'G2', note: null, predicts: 0, lease: true }, p);
    }
    // Post: no claim, no record, no blob of the ignored file.
    const pd = postCtx();
    editLease(pd, 'config/database.yml', null, { toolUseId: 'tu-post' });
    pd.set.file('config/database.yml', 'password: x\n');
    await handleEditPost(postReq({ path: 'config/database.yml', toolUseId: 'tu-post' }), { ...pd.ctx, engine: view } as DaemonCtx);
    assert.deepEqual({ effects: pd.effects.length, records: pd.records.length, hashed: pd.hashes.some((h) => h.path === 'config/database.yml') },
      { effects: 0, records: 0, hashed: false }, 'Post');
    // MCP not-shared list: the attribute-off file is listed; neither the ignored file (git lists it not) nor a fresh file the next tick
    // will admit (pending) nor the admitted one.
    put('src/fresh.ts', 'export const z = 3;\n');
    const ns = await notSharedPaths({ engine: view } as unknown as DaemonCtx);
    assert.deepEqual(['gen/x.ts', 'src/fresh.ts', 'src/listed.ts', 'config/database.yml'].map((p) => ns.includes(p)), [true, false, false, false], JSON.stringify(ns));
  } finally {
    await fx.cleanup();
  }
});

test('new-file fix round 1: with no A in memory (before the first state) scopeOf still throws, so the gate fails closed (G4)', T10, async () => {
  const fx = await makeEngines('p5-gate-newfile-r1a', { n: 1, files: { [F]: buf('one\n') } });
  try {
    const pa = fx.peers[0]!;
    const view = engineView(pa.engine, pa.core);
    assert.throws(() => view.scopeOf('seat/new.txt'));
    const d = gateCtx();
    await assert.rejects(evaluateEdit(editReq('seat/new.txt', { toolName: 'Write', input: { content: 'x\n' } }), { ...d.ctx, engine: view } as DaemonCtx, () => false));
  } finally {
    await fx.cleanup();
  }
});

test('row 7 through the composition: attach reads core.symlinks once, and the bound EngineView answers it (fix round 1)', T10, async () => {
  // (Unset is not a case here: Git for Windows' system config sets core.symlinks=false. readSymlinks' parsing has its unit cell.)
  for (const [value, expected] of [['false', false], ['true', true]] as const) {
    const h = await seatHarness({ peers: 1, noAttach: true });
    try {
      const dir = h.engines.peers[0]!.clone.dir;
      assert.equal(spawnSync('git', ['-C', dir, 'config', 'core.symlinks', value]).status, 0);
      await h.attachAll();
      assert.equal(h.daemons[0]!.ctx.engine.symlinksEnabled(), expected, `core.symlinks=${String(value)}`);
    } finally {
      await h.cleanup();
    }
  }
});
