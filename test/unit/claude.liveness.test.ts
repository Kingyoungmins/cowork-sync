// Plan 5 Task 9: Liveness (06 §3.17.4, LIF-36, CCI-53, SEC-23 capability limits) — every 30 s: commonhold enabled in
// enabledPlugins across the settings layers, ipc.key present with its start-time hash, the runtime copy present; any failure
// runs the shutdown once. pluginEnabledFromSettings (A9-1) and keyHashOf read nothing beyond their one key / one hash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Liveness, MarkerBackstop, keyHashOf, livenessPluginId, pluginEnabledFromSettings, removalShutdown } from '../../src/claude/daemon/liveness.js';
import type { Engine } from '../../src/engine/loop.js';
import { realFs, realWatchOrNone, type Fs } from '../../src/ports/fs.js';
import type { DaemonCtx } from '../../src/claude/daemon/ctx.js';
import { makeTempRoot } from '../helpers/tmp.js';

const ctxOf = (lines: string[]): DaemonCtx => ({
  log: { write: (l: string, c: string, p?: unknown) => { lines.push(JSON.stringify([l, c, p])); } },
  security: { event: (c: string, p: unknown) => { lines.push(JSON.stringify([c, p])); } },
  trace: { emit: (e: unknown) => { lines.push(JSON.stringify(e)); } },
} as unknown as DaemonCtx);

test('Liveness: all three checks pass → ok; a disabled plugin, a missing or replaced ipc.key, or a missing runtime copy → shutdown, once', async () => {
  for (const fail of [null, 'plugin', 'key_missing', 'key_changed', 'runtime'] as const) {
    let shutdowns = 0;
    const st = { plugin: true, key: 'h1' as string | null, runtime: true };
    const l = new Liveness(ctxOf([]), {
      pluginEnabled: async () => st.plugin, keyHash: async () => st.key, runtimeExists: async () => st.runtime,
      shutdown: async () => { shutdowns += 1; },
    });
    assert.equal(await l.check(), 'ok', 'the start-time hash is taken');
    if (fail === 'plugin') st.plugin = false;
    if (fail === 'key_missing') st.key = null;
    if (fail === 'key_changed') st.key = 'h2';
    if (fail === 'runtime') st.runtime = false;
    const want = fail === null ? 'ok' : 'shutdown';
    assert.equal(await l.check(), want, String(fail));
    assert.equal(await l.check(), want, String(fail));
    assert.equal(shutdowns, fail === null ? 0 : 1, `${String(fail)}: the shutdown runs once`);
  }
});

test('no liveness path rejects: a throwing check provider, shutdown, marker lstat or writeFile, or a throwing removal iteration is logged, and the removal still finishes (review fix 2)', async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown): void => { unhandled.push(e); };
  process.on('unhandledRejection', onUnhandled);
  const eperm = (): Error => Object.assign(new Error('EPERM'), { code: 'EPERM' });
  try {
    // Liveness: a provider that throws is no answer (logged; the next check decides); a throwing shutdown is logged.
    const lines: string[] = [];
    let plugin: () => Promise<boolean> = async () => { throw eperm(); };
    const l = new Liveness(ctxOf(lines), { pluginEnabled: () => plugin(), keyHash: async () => 'h', runtimeExists: async () => true, shutdown: async () => { throw eperm(); } });
    assert.equal(await l.check(), 'ok', 'a failed read decides nothing');
    assert.ok(lines.some((x) => x.includes('DAEMON_INTERNAL_ERROR') && x.includes('liveness.check')), lines.join(' | '));
    plugin = async () => false;
    assert.equal(await l.check(), 'shutdown', 'a throwing shutdown still answers shutdown');
    assert.ok(lines.some((x) => x.includes('liveness.shutdown')), lines.join(' | '));

    // MarkerBackstop: lstat or writeFile throwing, from the watch callback and from check().
    const blines: string[] = [];
    let fail: 'lstat' | 'write' = 'lstat';
    let watchCb: (() => void) | null = null;
    const bctx = {
      ...ctxOf(blines),
      repo: { coworkDir: 'C:\\r\\.git\\cowork', root: 'C:\\r' },
      ports: {
        fs: {
          readFile: async () => Buffer.from('C:\\r\n'),
          lstat: async (p: string) => { if (fail === 'lstat') throw eperm(); return p.endsWith('live') ? null : ({} as never); },
          writeFile: async () => { throw eperm(); },
        },
        notifier: { raise: () => undefined },
      },
      engine: { addOps: () => undefined },
    } as unknown as DaemonCtx;
    const b = new MarkerBackstop(bctx, (_p, cb) => { watchCb = cb; return () => undefined; }, async () => undefined);
    b.start();
    watchCb!();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(await b.check(), 'ok', 'lstat failing: no decision');
    fail = 'write';
    assert.equal(await b.check(), 'ok', 'writeFile failing: logged, retried at the next check');
    assert.ok(blines.filter((x) => x.includes('live_marker.check')).length >= 2, blines.join(' | '));

    // removalShutdown: the iteration throws (cowork/ deleted) → logged; DAEMON_REMOVED and NT_PLUGIN_REMOVED still happen.
    const rlines: string[] = [];
    const raised: string[] = [];
    const rctx = {
      ...ctxOf(rlines),
      repo: { coworkDir: 'C:\\r\\.git\\cowork', root: 'C:\\r' },
      ports: { fs: { unlink: async () => { throw eperm(); } }, notifier: { raise: (cls: string) => { raised.push(cls); } }, clock: { monoMs: () => 0 } },
      seatLease: { forceIdle: () => undefined },
      seats: { peerId: () => 'p1', seats: () => [], bySeatId: () => null, end: async () => undefined },
      bindings: { regions: { releaseClaims: () => ({ drafts: [] }) } },
      engine: { addOps: () => undefined },
    } as unknown as DaemonCtx;
    const engine = { iterate: async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); } } as unknown as Engine;
    await removalShutdown(engine, rctx, async () => undefined);
    assert.ok(rlines.some((x) => x.includes('DAEMON_REMOVED')), rlines.join(' | '));
    assert.ok(rlines.some((x) => x.includes('DAEMON_INTERNAL_ERROR') && x.includes('removal.iterate')), rlines.join(' | '));
    assert.deepEqual(raised, ['NT_PLUGIN_REMOVED']);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(unhandled, [], 'no unhandled rejection');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('realWatchOrNone (the MCP server\'s marker watch, A14-1): a path that cannot be watched gives a no-op closer; a watched file\'s removal calls back', async () => {
  const { root, cleanup } = await makeTempRoot('watch-or-none');
  try {
    const close0 = realWatchOrNone(join(root, 'missing', 'live'), () => undefined);
    assert.equal(typeof close0, 'function');
    close0();
    const f = join(root, 'live');
    await writeFile(f, 'x\n');
    let calls = 0;
    const close = realWatchOrNone(f, () => { calls += 1; });
    await rm(f);
    for (let i = 0; i < 50 && calls === 0; i++) await new Promise((r) => setTimeout(r, 20));
    close();
    assert.ok(calls >= 1, 'the removal reached the callback');
  } finally {
    await cleanup();
  }
});

test('pluginEnabledFromSettings: the highest-precedence file naming the plugin decides; unnamed → enabled; a bad file is skipped', async () => {
  const files = new Map<string, string>();
  const fs = { readFile: async (p: string) => { const t = files.get(p); if (t === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return Buffer.from(t, 'utf8'); } } as unknown as Fs;
  const order = ['managed.json', 'local.json', 'project.json', 'user.json'];
  assert.equal(await pluginEnabledFromSettings(fs, order, 'commonhold@mkt'), true, 'no file names it');
  files.set('user.json', JSON.stringify({ enabledPlugins: { 'commonhold@mkt': false } }));
  assert.equal(await pluginEnabledFromSettings(fs, order, 'commonhold@mkt'), false, 'the user layer disables it');
  files.set('local.json', JSON.stringify({ enabledPlugins: { 'commonhold@mkt': true } }));
  assert.equal(await pluginEnabledFromSettings(fs, order, 'commonhold@mkt'), true, 'local outranks user');
  files.set('managed.json', '{not json');
  assert.equal(await pluginEnabledFromSettings(fs, order, 'commonhold@mkt'), true, 'a bad file is no answer');
  files.set('managed.json', `\u{FEFF}${JSON.stringify({ enabledPlugins: { 'commonhold@other': false, 'commonhold@mkt': false } })}`);
  assert.equal(await pluginEnabledFromSettings(fs, order, 'commonhold@mkt'), false, 'managed outranks all');
  assert.equal(await pluginEnabledFromSettings(fs, order, 'commonhold'), false, 'a bare plugin name matches any marketplace');
});

test('Liveness reads no token, key bytes or environment value beyond its three checks', async () => {
  const { root, cleanup } = await makeTempRoot('liveness-canary');
  // The messaging-token half: L-TOKEN keeps the variable's name out of every file but the doorbell module, so it is pinned by
  // construction — Liveness and its providers take no environment at all (files and a key path only); the canary below
  // stands in the key bytes and in every other key of the settings file.
  try {
    const canary = 'CANARY-7f3a9c';
    const keyBytes = Buffer.concat([Buffer.from(canary, 'utf8'), Buffer.alloc(32 - canary.length, 1)]);
    const keyFile = join(root, 'ipc.key');
    await writeFile(keyFile, keyBytes);
    const settings = join(root, 'settings.json');
    await writeFile(settings, JSON.stringify({ enabledPlugins: { 'commonhold@mkt': true }, env: { SECRET: canary }, apiKeyHelper: canary }));
    const runtime = join(root, 'runtime');
    await mkdir(runtime);
    const lines: string[] = [];
    const reads: string[] = [];
    const fs: Fs = { ...realFs, readFile: async (p: string) => { reads.push(p); return realFs.readFile(p); } } as Fs;
    const l = new Liveness(ctxOf(lines), {
      pluginEnabled: () => pluginEnabledFromSettings(fs, [settings], 'commonhold@mkt'),
      keyHash: () => keyHashOf(fs, keyFile),
      runtimeExists: async () => (await fs.lstat(runtime)) !== null,
      shutdown: async () => { lines.push('shutdown'); },
    });
    assert.equal(await l.check(), 'ok');
    const h = await keyHashOf(fs, keyFile);
    assert.equal(h, createHash('sha256').update(keyBytes).digest('hex'));
    assert.match(h!, /^[0-9a-f]{64}$/);
    await rm(keyFile);
    assert.equal(await keyHashOf(fs, keyFile), null);
    assert.equal(await l.check(), 'shutdown');
    assert.deepEqual([...new Set(reads)].sort(), [keyFile, settings].sort(), 'only the key file and the settings file are read');
    assert.ok(lines.every((x) => !x.includes(canary)), `no line carries the canary: ${lines.join(' | ')}`);
  } finally {
    await cleanup();
  }
});

test('livenessPluginId (the production binding): the settings key of the installed plugin root, so an enabledPlugins entry disabling it is seen', async () => {
  const root = '/home/me/.claude/plugins/cache/commonhold/commonhold/0.2.0-preview';
  assert.equal(livenessPluginId(root), 'commonhold@commonhold');
  assert.equal(livenessPluginId(null), 'commonhold', 'no plugin root: the bare plugin name, any marketplace');
  assert.equal(livenessPluginId('/not/a/plugin/root'), 'commonhold');
  const fs = { readFile: async () => Buffer.from(JSON.stringify({ enabledPlugins: { 'commonhold@commonhold': false } }), 'utf8') } as unknown as Fs;
  assert.equal(await pluginEnabledFromSettings(fs, ['user.json'], livenessPluginId(root)), false, 'the user disabled the installed plugin');
  assert.equal(await pluginEnabledFromSettings(fs, ['user.json'], livenessPluginId(null)), false);
});
