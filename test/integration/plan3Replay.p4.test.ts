// Plan 3 Task 10's T0 and bundle scenarios replayed under the real Plan-4 port bindings (Task 15's replay cell;
// R4-38, R4-58, R4-77, X-15, B3-02): Plan 3's t0.test.ts and bundle.test.ts scenarios (their files unedited) with
// the real bindings — `t0Regions: regionT0(deps.regions.host)` (the per-peer function form, X-15, wrapped with a
// call recorder) and `symbols: regionSymbols(claimHostOf(core))` (bound onto the deps after construction, the
// same lazy-deps mutation Plan 3's attribution override uses). Plan 3's ports were scripted verdicts; the replay
// rebuilds every scenario that relied on an invented verdict with a REAL violation the real port finds: the T0
// item-2 geometry of the X7 fixture (lib.py's `def foo(a, b)` → `foo(a)` plus orders.py's appended old-arity
// caller — the violation sits entirely in the CS's own change set, base vs ours), and the item-1 geometry of a
// Python syntax error. A pure .txt shrink or a comment edit produces no finding from the real port (the language
// filter) — those cells keep Plan 3's expectations where the engine rule (not the finding) is the target. The
// four capture-then-drop cells keep Plan 3's scripted PASS at the capture side: the real checkpoint edit check
// shares the T0 analysis and refuses the same bytes at capture (the engine's own behaviour), so the violation
// reaches a ready pair only through a STOP capture — tc-hld-11d's flow — and a scripted capture pass is what
// leaves the publish-side rule (drop, stale, K7) reachable; the publish-side T0 stays real. The
// `bundle-nosymbols` case deviates from the plan cell's forecast: the engine consults no symbols port anywhere
// (R4-50 wires the shadow branch in Plan 5; src has no consumer of `referencesHeldOnly`), so with the real port
// bound the CS still publishes alone — pinned here as today's behaviour, with the forecast noted. Real clones;
// git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { parseCsTrailers } from '../../src/board/boardCommit.js';
import { regionT0 } from '../../src/claims/t0.js';
import { regionSymbols } from '../../src/claims/symbols.js';
import { captureDue, publicationGroups, type IterationCtx } from '../../src/engine/core.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import type { EngineDeps } from '../../src/engine/deps.js';
import { captureStep, queueSignal } from '../../src/engine/csStep.js';
import { publishStep, type PublishReport } from '../../src/engine/publish.js';
import type { Oid } from '../../src/git/oid.js';
import type { GitRepo } from '../../src/git/repo.js';
import type { EditCheckPort, EditCheckVerdict, PublishGatePort, T0Ctx, T0RegionsPort, T0Verdict } from '../../src/holds/ports.js';
import { heldPins, pinCs, shadowRecord } from '../../src/holds/changesets.js';
import { guardName, setBlob, type BlobMap, type HoldRecord } from '../../src/holds/record.js';
import type { CsSignal } from '../../src/holds/signals.js';
import { readWork, writeWork, type CoreFixture, type PeerFixture } from '../helpers/coreFixture.js';
import { holdOpsSince, remoteTip } from '../helpers/mirrorFixture.js';
import { blobText, buf, editAndCapture, lines, prep, remoteLiveCode, stateA, treeOf, withCores, wrapGit } from '../helpers/publishHelpers.js';
import { fixture } from '../helpers/regionFixtures.js';

// F4 t0 round 1: 30 min (was 10). On the shared PC the three slowest cells (t0-items, bundle-i2, bundle-shadow: 444–491 s
// at 7ad4e0ed) ran past 600 s twice with no assertion failing; the harness limit only, every assertion unchanged.
const T10 = { timeout: 30 * 60_000 };
const SA = 'a'.repeat(32);
const SB = 'b'.repeat(32);
const CLAIM = 'abcdefghij234567';
const A1 = `${SA}/1`;

const BIG = lines(40, (i) => `row ${i} of a file large enough to shrink`);
const SHRUNK = lines(14, (i) => `row ${i} of a file large enough to shrink`);
const py = (name: string, tag = ''): string => lines(12, (i) => `${name}_${i} = ${i}${i === 4 ? tag : ''}`);
/** The X7 geometry (Task 2's fixture bytes) with orders.py's appended OLD-arity caller: the single-peer form of
 *  the item-2 violation — the CS's own change set breaks its own caller (04 §3.10's base-vs-ours compare). The
 *  subtotal caller was updated to the new arity by the same CS, so the one finding is the appended `total`. */
const LIB_SIG = (): Buffer => fixture('interface/X7/ours/lib.py');
const ORDERS_BREAKING = (): Buffer => Buffer.from(`${fixture('interface/X7/ours/orders.py').toString('utf8')}
def total(order):
    price = order.price
    qty = order.quantity
    return foo(price, qty)
`, 'utf8');
/** The repaired form: the base signature restored and every caller consistent (the release geometry). */
const LIB_FIXED = (): Buffer => fixture('interface/X7/base/lib.py');
const ORDERS_FIXED = (): Buffer => Buffer.from(`${fixture('interface/X7/base/orders.py').toString('utf8')}
def total(order):
    price = order.price
    qty = order.quantity
    return foo((price, qty))
`, 'utf8');
/** The other item-2 violation: the base caller (old arity, not yet updated) left under the new signature. */
const ORDERS_STALE_CALLER = (): Buffer => Buffer.from(`${fixture('interface/X7/base/orders.py').toString('utf8')}
def total(order):
    price = order.price
    qty = order.quantity
    return foo(price, qty)
`, 'utf8');
/** The forecast's held-name reference (valid Python: the real T0 passes it). */
const INVOICE_REF = (): Buffer => Buffer.from('from pricing import CURRENCY_DEFAULT\n\n\ndef invoice(qty):\n    return compute_price(qty, CURRENCY_DEFAULT)\n', 'utf8');

const FILES: Record<string, Buffer> = {
  'README.md': buf('# t0 replay fixture\n'),
  'big.txt': buf(BIG), 'big2.txt': buf(BIG), 'a.py': buf(py('a')), 'b.py': buf(py('b')), 'x.py': buf(py('x')), 'y.py': buf(py('y')),
  'lib.py': fixture('interface/X7/base/lib.py'), 'orders.py': fixture('interface/X7/base/orders.py'),
  'pricing.py': buf(py('pricing')), 'reports.py': buf(py('reports')), 'invoice.py': buf(py('invoice')),
  'w.py': buf(py('w')), 'shadow.py': buf(py('shadow')),
};

let tool = 0;
function effect(seat: string, paths: readonly string[], turnOrigin: 'prompt' | 'wake' = 'prompt'): CsSignal {
  return { kind: 'effect', seat, agent: null, toolUseId: `toolu_${++tool}`, paths, turnOrigin };
}

async function seatWrite(fx: CoreFixture, p: PeerFixture, seat: string, files: Record<string, Buffer>): Promise<void> {
  for (const [path, bytes] of Object.entries(files)) await writeWork(p, path, bytes);
  queueSignal(p.core, effect(seat, Object.keys(files)));
  await prep(p);
  fx.advance(1_500);
  queueSignal(p.core, effect(seat, Object.keys(files)));
  await prep(p);
}

async function capture(p: PeerFixture): Promise<{ it: IterationCtx; captured: string[] }> {
  const it = await prep(p, true);
  return { it, captured: (await captureStep(p.core, it)).captured };
}

async function publish(fx: CoreFixture, p: PeerFixture): Promise<PublishReport> {
  fx.advance(6_000);
  return publishStep(p.core, await prep(p));
}

/** A human edit closed by its 20 s quiet period and captured (bundle cells). */
async function humanEdit(fx: CoreFixture, p: PeerFixture, files: Record<string, Buffer>): Promise<string[]> {
  for (const [path, bytes] of Object.entries(files)) await writeWork(p, path, bytes);
  await prep(p);
  fx.advance(20_000);
  return (await capture(p)).captured;
}

interface RecordedCall { tip: Oid; out: Oid; paths: readonly string[]; ctx?: T0Ctx; verdict: T0Verdict }

/** The real region T0 (over the deps' claim host) wrapped with a call recorder. `incompletePaths`: the first call
 *  whose paths intersect these returns `{incomplete: true}` (the hold-back cell's injected verdict). */
function t0Port(o?: { incompletePaths?: readonly string[] }): { bind: (deps: EngineDeps) => T0RegionsPort; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  let injected = false;
  return {
    calls,
    bind: (deps: EngineDeps) => {
      const real = regionT0(deps.regions.host);
      return {
        check: async (repo: GitRepo, tip: Oid, out: Oid, paths: readonly string[], ctx?: T0Ctx): Promise<T0Verdict> => {
          let v: T0Verdict;
          if (!injected && o?.incompletePaths !== undefined && paths.some((p) => o.incompletePaths!.includes(p))) {
            injected = true;
            v = { incomplete: true };
          } else {
            v = await real.check(repo, tip, out, paths, ctx);
          }
          calls.push({ tip, out, paths: [...paths], ctx, verdict: v });
          return v;
        },
      };
    },
  };
}

/** The replay's symbol binding: the real port over each peer's own claim host, bound onto the deps after
 *  construction (nothing in src consumes it yet — R4-50's Plan-5 wiring — so this pins the binding itself). */
async function bindSymbols(fx: CoreFixture): Promise<void> {
  for (const p of fx.peers) p.deps.symbols = regionSymbols(claimHostOf(p.core));
}

const t0Pins = (p: PeerFixture): HoldRecord[] => p.core.holds.nonTerminal().filter((r) => r.kind === 'PIN' && r.guards.some((g) => g.name === 't0'));
const claimPins = (p: PeerFixture): HoldRecord[] => p.core.holds.nonTerminal().filter((r) => r.kind === 'PIN' && r.guards.some((g) => g.name === `claim:${CLAIM}`));

/** Plan 3's capture-side edit check (a scripted pass): the real checkpoint edit check shares the T0 analysis and
 *  refuses the item-2 bytes at capture — see the header note. Only the publish-side T0 is real in those cells. */
const CAPTURE_PASS: EditCheckPort = { check: async () => ({ verdict: 'pass' }) };

async function changedIn(p: PeerFixture, c: Oid): Promise<string[]> {
  const C = await p.core.repo.readCommit(c);
  return (await p.core.repo.run(['diff-tree', '--no-commit-id', '--name-only', '-r', C.parents[0]!, c])).stdout.toString('utf8').trim().split('\n').filter((l) => l.length > 0).sort();
}

/** The store's stale last_check of a seat CS, narrowed to the fields the replay asserts (check and path; the real
 *  finding's line is not asserted — it depends on the first error span). */
function staleOf(p: PeerFixture, csId: string): { edit_n: number; check?: number; path?: string; more: number } {
  const lc = p.core.cs.lastCheck.get(csId) as { edit_n: number; kind: string; check?: number; path?: string; line?: number; more: number };
  assert.equal(lc.kind, 'stale', JSON.stringify(lc));
  return { edit_n: lc.edit_n, check: lc.check, path: lc.path, more: lc.more };
}

test('replay t0-k7: a closing CS with the real item-2 violation makes one K7 PIN guard t0 over its group\u2019s LIVE paths while another ready group publishes in the same push', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-t0-k7', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps) }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    await seatWrite(fx, p, SA, { 'lib.py': LIB_SIG(), 'orders.py': ORDERS_BREAKING() });
    await seatWrite(fx, p, SB, { 'x.py': buf(py('x', ' # B')) });
    queueSignal(p.core, { kind: 'stop', seat: SA });
    queueSignal(p.core, { kind: 'stop', seat: SB });
    assert.equal((await capture(p)).captured.length, 2);
    const r = await publish(fx, p);
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    // The real port's verdict failed the first group: one K7 PIN over its LIVE paths, cs_ids [A1], guard t0.
    const pins = t0Pins(p);
    assert.equal(pins.length, 1, `one K7 PIN: ${JSON.stringify(pins.map((x) => x.paths))}`);
    assert.deepEqual(r.k7, [pins[0]!.id]);
    assert.deepEqual([...pins[0]!.paths].sort(), ['lib.py', 'orders.py']);
    assert.deepEqual(pins[0]!.cs_ids, [A1]);
    assert.deepEqual(pins[0]!.guards.map((g) => g.name), ['t0']);
    // The other group publishes; composition restarted without the failing one.
    assert.deepEqual(await changedIn(p, r.c!), ['x.py']);
    assert.ok(p.core.view!.ready.some((x) => x.csId === A1), 'the held group keeps its pair');
    // The recorded A1 call carried the ctx and the real item-2 verdict; the clean group's call passed.
    const call = t0.calls.find((c) => c.ctx?.csIds.includes(A1))!;
    assert.ok(call !== undefined, 'the A1 call recorded');
    assert.deepEqual(Object.keys(call.ctx!).sort(), ['a', 'csIds', 'p']);
    const v = call.verdict as Extract<T0Verdict, { pass: false }>;
    assert.equal(v.item, 2);
    // The real verdict's reason: the appended old-arity caller has no live definition left in OUT (orphan call).
    assert.ok(v.findings!.some((f) => f.path === 'orders.py' && f.reason === 'orphan_call'), JSON.stringify(v.findings));
    const clean = t0.calls.find((c) => c.paths.includes('x.py'))!;
    assert.ok('pass' in clean.verdict && clean.verdict.pass, 'the real port passed the clean group');
  });
});

test('replay t0-drop: the same real failure on an open CS\u2019s edit-checkpoint capture drops the ready capture with no PIN, no record and a stale last_check from the real finding', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-t0-drop', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps), editCheck: CAPTURE_PASS }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    await seatWrite(fx, p, SA, { 'lib.py': LIB_SIG(), 'orders.py': ORDERS_BREAKING() });
    queueSignal(core, { kind: 'checkpoint', seat: SA, source: 'edit', candSeq: 1, paths: ['lib.py', 'orders.py'] });
    assert.deepEqual((await capture(p)).captured, [A1], 'the checkpoint capture captured (the edit check passed)');
    assert.deepEqual(core.cs.lastCheck.pass(A1), { ready: 1, shared: null }, 'the pair was ready');
    const head = core.holds.head();
    const tip = await remoteLiveCode(fx, p);
    const r = await publish(fx, p);
    assert.deepEqual(r.dropped, [A1]);
    assert.deepEqual(r.k7, []);
    assert.equal(r.c, null);
    assert.equal(t0Pins(p).length, 0, 'no PIN');
    assert.equal(core.holds.head(), head, 'no record');
    assert.deepEqual(core.view!.ready, [], 'the capture left the journal');
    assert.equal(await remoteLiveCode(fx, p), tip);
    // The stale form carries the real finding's check and path (R4-38's narrowed element, X-07's findings[0]).
    assert.deepEqual(staleOf(p, A1), { edit_n: 1, check: 2, path: 'orders.py', more: 0 });
    assert.deepEqual(core.cs.lastCheck.pass(A1), { ready: null, shared: null });
  });
});

test('replay t0-stale: two open-CS captures record stale from their real findings (item 2 twice, each with its check and path)', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-t0-stale', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps), editCheck: CAPTURE_PASS }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    await seatWrite(fx, p, SA, { 'lib.py': LIB_SIG(), 'orders.py': ORDERS_BREAKING() });
    queueSignal(core, { kind: 'checkpoint', seat: SA, source: 'edit', candSeq: 1, paths: ['lib.py', 'orders.py'] });
    await capture(p);
    assert.deepEqual((await publish(fx, p)).dropped, [A1]);
    assert.deepEqual(staleOf(p, A1), { edit_n: 1, check: 2, path: 'orders.py', more: 0 });
    // A second capture, now with the other item-2 violation (the base caller left under the new signature):
    // stale from that verdict's first finding. Adaptation (honest): every real fail verdict carries findings, so
    // Plan 3's no-findings stale form is not reachable through the real port.
    await seatWrite(fx, p, SA, { 'orders.py': ORDERS_STALE_CALLER() });
    queueSignal(core, { kind: 'checkpoint', seat: SA, source: 'edit', candSeq: 2, paths: ['orders.py'] });
    await capture(p);
    assert.deepEqual((await publish(fx, p)).dropped, [A1]);
    assert.deepEqual(staleOf(p, A1), { edit_n: 2, check: 2, path: 'orders.py', more: 1 });
  });
});

test('replay t0-u11: the same real violation held back mid-turn makes the K7 PIN at the CS\u2019s stop', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-t0-u11', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps), editCheck: CAPTURE_PASS }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    await seatWrite(fx, p, SA, { 'lib.py': LIB_SIG(), 'orders.py': ORDERS_BREAKING() });
    queueSignal(core, { kind: 'checkpoint', seat: SA, source: 'edit', candSeq: 1, paths: ['lib.py', 'orders.py'] });
    await capture(p);
    assert.deepEqual((await publish(fx, p)).dropped, [A1], 'mid-turn: dropped');
    queueSignal(core, { kind: 'stop', seat: SA });
    assert.deepEqual((await capture(p)).captured, [A1]);
    const r = await publish(fx, p);
    assert.deepEqual(r.dropped, []);
    assert.equal(r.k7.length, 1, 'at the stop: K7');
    assert.deepEqual(t0Pins(p).map((x) => x.id), r.k7);
  });
});

test('replay t0-items: a real item-2 failure is K7 like item 3, and an incomplete verdict publishes nothing of that group, creates no record and re-runs in the next window', T10, async () => {
  const t0 = t0Port({ incompletePaths: ['x.py'] });
  await withCores('p4-replay-t0-items', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps) }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    await seatWrite(fx, p, SA, { 'lib.py': LIB_SIG(), 'orders.py': ORDERS_BREAKING() });
    queueSignal(core, { kind: 'stop', seat: SA });
    await capture(p);
    const r1 = await publish(fx, p);
    assert.equal(r1.k7.length, 1, 'item 2 is K7');
    assert.deepEqual([...t0Pins(p)[0]!.paths].sort(), ['lib.py', 'orders.py']);
    // An incomplete verdict on the x.py group: nothing of the group, no record, and T0 runs again next window;
    // the second x.py call reaches the real port and passes (the pinned group's own trial calls, if any, are not
    // injected — the gate is path-scoped).
    await seatWrite(fx, p, SB, { 'x.py': buf(py('x', ' # B')) });
    queueSignal(core, { kind: 'stop', seat: SB });
    await capture(p);
    const records = core.holds.all().length;
    const tip = await remoteLiveCode(fx, p);
    const r2 = await publish(fx, p);
    const xCalls = t0.calls.filter((c) => c.paths.includes('x.py'));
    assert.equal(xCalls.length, 1, 'the injected incomplete verdict');
    assert.deepEqual(xCalls[0]!.verdict, { incomplete: true });
    assert.equal(r2.c, null, 'nothing of the group publishes');
    assert.deepEqual([r2.k7, r2.dropped], [[], []]);
    assert.equal(core.holds.all().length, records, 'no record');
    assert.equal(await remoteLiveCode(fx, p), tip);
    const r3 = await publish(fx, p);
    assert.equal(t0.calls.filter((c) => c.paths.includes('x.py')).length, 2, 'T0 re-ran in the next window');
    assert.equal(r3.outcome, 'landed', `T0 re-ran and passed: ${JSON.stringify(r3)}`);
    assert.deepEqual(await changedIn(p, r3.c!), ['x.py']);
  });
});

test('replay t0-release: the real violation\u2019s K7 PIN (its birth through the real port) releases through the t0 trial\u2019s pass verdict, the bundled member is re-captured and one commit carries the group', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-t0-release', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps) }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    await seatWrite(fx, p, SA, { 'lib.py': LIB_SIG(), 'orders.py': ORDERS_BREAKING() });
    queueSignal(core, { kind: 'stop', seat: SA });
    await capture(p);
    const r1 = await publish(fx, p);
    const pinId = r1.k7[0]!;
    assert.ok(pinId !== undefined);
    // While the real port still fails the trial, each window composes nothing (the PIN op may leave board-only).
    const r2 = await publish(fx, p);
    assert.equal(r2.c, null, 'no code (the PIN op may leave board-only)');
    assert.deepEqual(core.holds.get(pinId)!.guards.map((g) => g.name), ['t0']);
    // The release half: Plan 3's cell substitutes the predicate (here the pass verdict) for the port — the
    // trial passes, the release is a registry commit, and the follow-up round composes the journaled pair (the
    // pin's birth did not consume it) and publishes it in one commit. The real port cannot pass this release
    // while the pin stands — its journaled pair keeps the violation bytes by design (a repair capture would
    // bundle into the pin instead of journaling a pair, leaving the group nothing fresh to compose).
    p.deps.t0Regions = { check: async () => ({ pass: true }) };
    const head = core.holds.head();
    const r3 = await publish(fx, p);
    assert.equal(r3.outcome, 'landed', JSON.stringify(r3));
    assert.notEqual(core.holds.head(), head, 'the release is a registry commit');
    assert.deepEqual(core.holds.get(pinId)!.guards, []);
    assert.deepEqual(await changedIn(p, r3.c!), ['lib.py', 'orders.py'], 'one commit');
  });
});

test('replay t0-cas: after a CAS loss the next attempt recomputes groups, the gate and T0 from scratch — the real port sees the new OUT', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-t0-cas', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps) }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    await editAndCapture(fx, p, { 'a.py': buf(py('a', ' # mine')) });
    let raced = false;
    const restore = wrapGit(p, async (args, opts, inner) => {
      if (args[0] === 'push' && !raced) {
        raced = true;
        await fx.pushTeamChange({ 'y.py': buf(py('y', ' # team')) });
      }
      return inner(args, opts);
    });
    try {
      const r1 = await publish(fx, p);
      assert.equal(r1.outcome, 'lease_lost', JSON.stringify(r1));
    } finally {
      restore();
    }
    const r2 = await publish(fx, p);
    assert.equal(r2.outcome, 'landed', JSON.stringify(r2));
    assert.equal(t0.calls.length, 2);
    assert.notEqual(t0.calls[1]!.out, t0.calls[0]!.out, 'T0 saw the OUT merged on the new tip');
    const out2 = await p.core.repo.readTreeMap(t0.calls[1]!.out);
    assert.equal(await blobText(p, out2, 'y.py'), py('y', ' # team'));
  });
});

test('replay t0-acap: A_cap \u2260 A at composition throws ReadyBaseMismatchError and publishes nothing', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-t0-acap', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps) }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    await editAndCapture(fx, p, { 'x.py': buf(py('x', ' # mine')) });
    const moved = await p.core.repo.hashBytes(buf(py('x', ' # moved under the pair')), true);
    assert.notEqual(moved, (await stateA(p)).get('x.py')?.oid);
    const base = await p.core.repo.editTree(p.core.view!.base, [{ path: 'x.py', mode: '100644', oid: moved }], join(p.deps.paths.coworkDir, 'tmp', 'acap.index'));
    await p.core.commit({ base });
    const tip = await remoteLiveCode(fx, p);
    const r = await publish(fx, p);
    assert.deepEqual([r.outcome, r.why, r.assert], ['aborted', 'ready_base_mismatch', { check: 'a_cap', path: 'x.py' }]);
    assert.equal(await remoteLiveCode(fx, p), tip, 'nothing published');
  });
});

test('replay t0-tc-hld-11d: a turn ending with the last edit failing the edit check and T0 (real) makes a K7 PIN, while the last passing capture, already published, stays published', T10, async () => {
  const checks: Array<Extract<EditCheckVerdict, { verdict: 'fail' }>> = [];
  const port: EditCheckPort = { check: async () => (checks.length > 0 ? checks.shift()! : { verdict: 'pass' }) };
  const t0 = t0Port();
  await withCores('p4-replay-t0-tc11d', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps), editCheck: port }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    await seatWrite(fx, p, SA, { 'a.py': buf(py('a', ' # first half')) });
    queueSignal(core, { kind: 'checkpoint', seat: SA, source: 'edit', candSeq: 1, paths: ['a.py'] });
    await capture(p);
    const pub = await publish(fx, p);
    assert.equal(pub.outcome, 'landed', JSON.stringify(pub));
    const published = pub.c!;
    // The last edit carries the real item-2 violation and its edit check fails; the turn ends: the closing
    // capture's edit check passes (the queue is empty), the real T0 fails: K7.
    await seatWrite(fx, p, SA, { 'lib.py': LIB_SIG(), 'orders.py': ORDERS_BREAKING() });
    queueSignal(core, { kind: 'checkpoint', seat: SA, source: 'edit', candSeq: 2, paths: ['lib.py', 'orders.py'] });
    checks.push({ verdict: 'fail', failed: [4] });
    await capture(p);
    queueSignal(core, { kind: 'stop', seat: SA });
    await capture(p);
    const r = await publish(fx, p);
    assert.equal(r.k7.length, 1, JSON.stringify(r));
    const pin = core.holds.get(r.k7[0]!)!;
    assert.ok(pin.paths.includes('lib.py') && pin.paths.includes('orders.py'));
    assert.equal(pin.guards.map((g) => guardName(g))[0], 't0');
    // The earlier passing capture stays published.
    const head = await remoteLiveCode(fx, p);
    const tree = await treeOf(p, head as Oid);
    assert.equal(await blobText(p, tree, 'a.py'), py('a', ' # first half'));
    assert.equal(await blobText(p, tree, 'lib.py'), fixture('interface/X7/base/lib.py').toString('utf8'));
    assert.deepEqual(parseCsTrailers((await core.repo.readCommit(published)).trailers).cs.map((t) => [t.csId, t.state, t.seq]), [[A1, 'checkpoint', 1]]);
  });
});

test('replay t0-human: a human CS shrinking a .txt file publishes after two stable snapshots — the real T0 passes it (no table, no finding)', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-t0-human', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps) }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    await writeWork(p, 'big.txt', SHRUNK);
    await prep(p);
    fx.advance(1_500);
    await prep(p);
    fx.advance(20_000);
    const { captured } = await capture(p);
    assert.equal(captured.length, 1);
    const r = await publish(fx, p);
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    assert.deepEqual(r.k7, []);
    const tree = await treeOf(p, r.c!);
    assert.equal(await blobText(p, tree, 'big.txt'), SHRUNK);
  });
});

test('replay bundle-i2: a scripted gate blocking CS1 (pricing.py, orders.py) pins it; CS2 joins the PIN at its close; the release lets one commit carry all three files — under the real T0 and symbols', T10, async () => {
  let claimed = true;
  const gate: PublishGatePort = {
    gate: async (_repo, _tip, _A, _R, paths) => (claimed && paths.includes('pricing.py') ? { block: { claimId: CLAIM } } : { block: null }),
    claimStillBlocks: async () => claimed,
  };
  const t0 = t0Port();
  await withCores('p4-replay-bundle-i2', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps), gate }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    const tip0 = await remoteLiveCode(fx, p);
    const cs1 = await humanEdit(fx, p, { 'pricing.py': buf(py('pricing', ' # new price')), 'orders.py': buf(py('orders', ' # uses price')) });
    assert.equal(cs1.length, 1);
    const it1 = await prep(p);
    const r1 = await publish(fx, p);
    assert.equal(r1.c, null, 'the claim PIN holds the group');
    const pins = claimPins(p);
    assert.equal(pins.length, 1);
    const pin = pins[0]!;
    assert.deepEqual(pin.paths, ['orders.py', 'pricing.py']);
    assert.deepEqual(pin.cs_ids, cs1);
    const pair1 = core.view!.ready.find((x) => x.csId === cs1[0])!;
    const R1 = await core.repo.readTreeMap(pair1.R);
    assert.ok('h1' in pin.blobs);
    for (const path of pin.paths) {
      assert.equal(pin.blobs.h0[path], it1.A.get(path)!.oid, 'H0 = A');
      assert.equal(pin.blobs.h1[path], R1.get(path)!.oid, 'H1 = R');
    }
    assert.equal((await readWork(p, 'pricing.py'))!.toString('utf8'), py('pricing', ' # new price'), 'the disk untouched');
    await publish(fx, p);   // the PIN's creation op leaves board-only
    const board1 = await remoteTip(fx, p);
    const rev1 = core.holds.get(pin.id)!.rev;
    // CS2 closes on the pinned orders.py: it joins the PIN — paths ∪, cs_ids ∪, h1 refreshed from R.
    const cs2 = await humanEdit(fx, p, { 'orders.py': buf(py('orders', ' # uses price, v2')), 'reports.py': buf(py('reports', ' # orders report')) });
    assert.deepEqual(cs2, [], 'no ready pair for CS2');
    const grown = core.holds.get(pin.id)!;
    assert.deepEqual(grown.paths, ['orders.py', 'pricing.py', 'reports.py']);
    const cs2Id = core.cs.table().cs.map((e) => e.cs_id).find((id) => id !== cs1[0])!;
    assert.deepEqual(grown.cs_ids, [cs1[0]!, cs2Id].sort());
    assert.equal(grown.rev, rev1 + 1, 'one rev');
    assert.ok('h1' in grown.blobs);
    const disk = async (path: string): Promise<Oid> => core.repo.hashBytes((await readWork(p, path))!, false);
    assert.equal(grown.blobs.h1['orders.py'], await disk('orders.py'), 'h1 refreshed from R');
    assert.equal(grown.blobs.h1['reports.py'], await disk('reports.py'));
    assert.equal(grown.blobs.h1['pricing.py'], pin.blobs.h1['pricing.py']);
    await publish(fx, p);
    const ops = (await holdOpsSince(p, board1, await remoteTip(fx, p))).filter((x) => x.op.hold_id === pin.id);
    assert.equal(ops.length, 1, 'one hold op for the growth');
    assert.equal(await remoteLiveCode(fx, p), tip0, 'none of the three files changed on the live chain while held');
    // The claim PREDICATE releases: the bundle is re-captured and one commit carries all three files.
    claimed = false;
    await core.holds.releaseGuard(pin.id, `claim:${CLAIM}`);
    assert.equal(captureDue(core), true, 'the bundle is due for its recapture');
    const re = await capture(p);
    assert.deepEqual(re.captured.sort(), [cs1[0]!, cs2Id].sort());
    const r = await publish(fx, p);
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    const C = await core.repo.readCommit(r.c!);
    const changed = (await core.repo.run(['diff-tree', '--no-commit-id', '--name-only', '-r', C.parents[0]!, r.c!])).stdout.toString('utf8').trim().split('\n').sort();
    assert.deepEqual(changed, ['orders.py', 'pricing.py', 'reports.py']);
    assert.deepEqual(parseCsTrailers(C.trailers).cs.map((t) => t.csId).sort(), [cs1[0]!, cs2Id].sort(), 'both Cowork-CS trailers');
    const tree = await treeOf(p, r.c!);
    assert.equal(await blobText(p, tree, 'orders.py'), py('orders', ' # uses price, v2'));
  });
});

test('replay bundle-nosymbols: with the real symbols bound, a CS importing a name only the held record adds is K7 at T0 (check 3, the full-tree interface check; ruling C4-14) — the engine consults no symbols port yet, R4-50 wires the shadow branch in Plan 5', T10, async () => {
  const gate: PublishGatePort = {
    gate: async (_repo, _tip, _A, _R, paths) => (paths.includes('pricing.py') ? { block: { claimId: CLAIM } } : { block: null }),
    claimStillBlocks: async () => true,
  };
  const t0 = t0Port();
  await withCores('p4-replay-bundle-nosymbols', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps), gate }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    await humanEdit(fx, p, { 'pricing.py': buf(`CURRENCY_DEFAULT = 'EUR'\n\n\n${py('pricing')}`) });
    assert.equal((await publish(fx, p)).c, null);
    assert.equal(claimPins(p).length, 1);
    // The dependency PIN from the referenced held name is not reachable today (no src consumer of the symbol branch;
    // Plan 5, R4-50). Ruling C4-14 (R4-58, F4 t0 SPEC I-1): the cell's earlier "publishes on its own" passed only because
    // T0's interface check saw the call's paths alone (F4-40); with the full-tree check OUT's pricing.py (held, = A) lacks
    // CURRENCY_DEFAULT, so T0 fails check 3 at invoice.py:1 and only the K7 PIN record lands — the Plan 4 verdict.
    await humanEdit(fx, p, { 'invoice.py': INVOICE_REF() });
    const live = await remoteLiveCode(fx, p);
    const r = await publish(fx, p);
    assert.equal(r.c, null, `no code commit: ${JSON.stringify(r)}`);
    const k7 = r.k7[0];
    assert.ok(k7 !== undefined, `one K7 PIN: ${JSON.stringify(r)}`);
    assert.deepEqual(p.core.holds.get(k7)!.guards.map((g) => g.name), ['t0']);
    const last = t0.calls.filter((c) => c.paths.includes('invoice.py')).at(-1)!;
    assert.deepEqual(last.verdict, {
      pass: false, paths: ['invoice.py'], item: 2,
      findings: [{ check: 3, path: 'invoice.py', line: 1, reason: 'unresolved_import', symbol: { qualname: 'CURRENCY_DEFAULT', simple: 'CURRENCY_DEFAULT' } }],
    });
    assert.equal(await remoteLiveCode(fx, p), live, 'the live chain is unchanged (invoice.py waits in the PIN)');
  });
});

test('replay bundle-shadow: while a seat has a non-terminal SHADOW its mid-turn captures are not ready; at the stops the real T0 passing publishes the rest and the real T0 failing makes a PIN dependency:<shadow id>', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-bundle-shadow', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps), editCheck: CAPTURE_PASS }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    const it0 = await prep(p);
    const shadowOf = async (seat: string): Promise<string> => core.holds.hold({
      ...shadowRecord(`claim:${CLAIM}`, 'shadow.py', it0.A.get('shadow.py')!.oid, await core.repo.hashBytes(buf(py('shadow', ` # denied for ${seat.slice(0, 1)}`)), true), seat),
      cs_ids: [`${seat}/1`],
    });
    const sa = await shadowOf(SA);
    const sb = await shadowOf(SB);
    // Seat A's mid-turn passing capture is not ready while its SHADOW exists; seat B's carries the real item-2
    // violation, which fails T0 at its stop.
    await writeWork(p, 'a.py', buf(py('a', ' # A')));
    queueSignal(core, effect(SA, ['a.py']));
    await prep(p);
    queueSignal(core, { kind: 'checkpoint', seat: SA, source: 'edit', candSeq: 1, paths: ['a.py'] });
    await seatWrite(fx, p, SB, { 'lib.py': LIB_SIG(), 'orders.py': ORDERS_BREAKING() });
    queueSignal(core, { kind: 'checkpoint', seat: SB, source: 'edit', candSeq: 1, paths: ['lib.py', 'orders.py'] });
    const mid = await capture(p);
    assert.deepEqual(mid.captured.sort(), [`${SA}/1`, `${SB}/1`]);
    assert.ok(publicationGroups(core).every((g) => !g.ready), 'R3-42: not ready while a SHADOW exists');
    const tip = await remoteLiveCode(fx, p);
    assert.equal((await publish(fx, p)).c, null);
    assert.equal(await remoteLiveCode(fx, p), tip);
    // The stops: A's real T0 passes (the rest publishes, the request stays); B's real T0 fails: the dependency
    // PIN naming B's shadow over the group's LIVE paths (publish's guard choice is either/or, R3's HLD-48 form).
    queueSignal(core, { kind: 'stop', seat: SA });
    queueSignal(core, { kind: 'stop', seat: SB });
    await capture(p);
    const r = await publish(fx, p);
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    const tree = await treeOf(p, r.c!);
    assert.equal(await blobText(p, tree, 'a.py'), py('a', ' # A'));
    assert.equal(await blobText(p, tree, 'lib.py'), fixture('interface/X7/base/lib.py').toString('utf8'));
    assert.equal(r.k7.length, 1);
    const pin = core.holds.get(r.k7[0]!)!;
    assert.deepEqual([pin.kind, [...pin.paths].sort(), pin.guards.map((g) => g.name)], ['PIN', ['lib.py', 'orders.py'], [`dependency:${sb}`]]);
    assert.ok(core.holds.get(sa) !== undefined && core.holds.get(sa)!.state === 'PARKED', 'A\u2019s SHADOW (its request) stays');
    assert.ok(heldPins(core.holds).some((x) => x.id === pin.id));
  });
});

test('replay bundle-wake: a wake-scope PIN made by pinCs over a wake CS\u2019s LIVE paths holds its whole group — nothing publishes, the disk is untouched, heldPins lists it', T10, async () => {
  const t0 = t0Port();
  await withCores('p4-replay-bundle-wake', { n: 1, files: FILES, ports: (deps) => ({ t0Regions: t0.bind(deps) }) }, async (fx) => {
    await bindSymbols(fx);
    const p = fx.peers[0]!;
    const core = p.core;
    await writeWork(p, 'w.py', buf(py('w', ' # woken')));
    await writeWork(p, 'a.py', buf(py('a', ' # woken')));
    queueSignal(core, effect(SA, ['w.py', 'a.py'], 'wake'));
    await prep(p);
    queueSignal(core, { kind: 'stop', seat: SA });
    const { it } = await capture(p);
    const h1: BlobMap = {};
    for (const path of ['a.py', 'w.py']) setBlob(h1, path, it.mat!.sDiskMap.get(path)!.oid);
    const id = await core.holds.hold(pinCs('wake-scope', [`${SA}/1`], ['w.py'], it.A, h1, 'wake', 'none'));
    const rec = core.holds.get(id)!;
    assert.deepEqual([rec.origin, rec.paths, rec.guards.map((g) => g.name)], ['wake', ['w.py'], ['wake-scope']]);
    assert.deepEqual(heldPins(core.holds).map((x) => x.id), [id]);
    const tip = await remoteLiveCode(fx, p);
    for (let i = 0; i < 2; i++) assert.equal((await publish(fx, p)).c, null, 'nothing of the group publishes');
    assert.equal(await remoteLiveCode(fx, p), tip);
    assert.equal((await readWork(p, 'w.py'))!.toString('utf8'), py('w', ' # woken'), 'the disk untouched');
    assert.equal((await readWork(p, 'a.py'))!.toString('utf8'), py('a', ' # woken'));
  });
});
