// test/integration/changesets.expect.test.ts — Plan 5 Task 13 (X-18, additive to Plan 3): the edit candidate's `expect` and
// `aAtSignal` (ChangeSets.signal(s, aNow?), verifyCandidate, A13-2), the settle and capture callbacks (Engine.onCandidateSettled,
// Engine.onCaptureTaken, A13-6), the trace variant capture_late (A13-8) and the mutant sites M37 (captureStep) and M47
// (settleCandidate). makeEngines({n: 2, ports: {editCheck: scriptedEditCheck(…)}}) on real clones, signals through
// EngineFixture.signal; git is never mocked. The verifyCandidate cell uses a bare ChangeSets (no git is reached).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Oid, OidOrAbsent } from '../../src/git/oid.js';
import type { TreeEntry } from '../../src/git/repo.js';
import { ChangeSets } from '../../src/holds/changesets.js';
import type { CsSignal } from '../../src/holds/signals.js';
import { readWork, writeWork, type PeerFixture } from '../helpers/coreFixture.js';
import { withEngines, type EngineFixture } from '../helpers/engineFixture.js';
import { remoteLiveFiles, roundsUntil, T10 } from '../helpers/loopHoldsFixture.js';
import { buf, setMutants } from '../helpers/publishHelpers.js';
import { scriptedEditCheck } from '../helpers/scriptedEditCheck.js';
import { VirtualClock } from '../sim/vclock.js';

const S = 'a'.repeat(32);
const CS = `${S}/1`;
const FILES: Record<string, Buffer> = { 'README.md': buf('# expect\n'), 'src/calc.py': buf('def one():\n    return 1\n'), 'src/util.py': buf('X = 1\n') };
const GOOD = 'def one():\n    return 1\n\ndef added():\n    return 1\n';
const BROKEN = 'def one():\n    return 1\n\ndef broken(:\n';

type Peer = EngineFixture['peers'][number];
let tool = 0;
const effect = (paths: readonly string[]): CsSignal => ({ kind: 'effect', seat: S, agent: null, toolUseId: `toolu_${++tool}`, paths, turnOrigin: 'prompt' });
const oidOf = (p: PeerFixture, text: string): Promise<Oid> => p.core.repo.hashBytes(Buffer.from(text, 'utf8'), false);

async function started(fx: EngineFixture): Promise<Peer> {
  await fx.startAll();
  await fx.rounds(2);
  return fx.peers[0]!;
}

function listen(p: Peer): { settled: unknown[][]; taken: unknown[][] } {
  const settled: unknown[][] = [];
  const taken: unknown[][] = [];
  p.engine.onCandidateSettled((...a) => settled.push(a));
  p.engine.onCaptureTaken((...a) => taken.push(a));
  return { settled, taken };
}

/** The seat edits src/calc.py and announces it (effect, then the edit checkpoint with `expect`). */
async function edit(fx: EngineFixture, p: Peer, text: string, candSeq: number, expect?: Record<string, OidOrAbsent>): Promise<void> {
  await writeWork(p, 'src/calc.py', text);
  await fx.signal(0, effect(['src/calc.py']));
  const e = expect ?? { 'src/calc.py': await oidOf(p, text) };
  await fx.signal(0, { kind: 'checkpoint', seat: S, source: 'edit', candSeq, paths: ['src/calc.py'], expect: e });
}

async function readyText(p: Peer): Promise<string | null> {
  const pair = p.core.view!.ready.find((x) => x.csId === CS);
  if (pair === undefined) return null;
  const e = (await p.core.repo.readTreeMap(pair.R)).get('src/calc.py');
  return e === undefined ? null : (await p.core.repo.readBlob(e.oid)).toString('utf8');
}

test('an edit candidate whose materialized S_disk equals expect is checked and, passing, becomes the CS\'s ready pair', T10, async () => {
  const ec = scriptedEditCheck(['R1']);
  await withEngines('cse-pass', { n: 2, files: FILES, ports: { editCheck: ec } }, async (fx) => {
    const p = await started(fx);
    const l = listen(p);
    await edit(fx, p, GOOD, 1);
    assert.equal(ec.calls.length, 1);
    assert.equal(await readyText(p), GOOD, 'the out-of-cycle iteration\'s ready pair carries the edited bytes');
    assert.deepEqual(l.settled, [[CS, 1, 'pass', null]]);
  });
});

test('a candidate whose S_disk differs from expect is dropped with why expect and never checked', T10, async () => {
  const ec = scriptedEditCheck(['R1']);
  await withEngines('cse-expect', { n: 2, files: FILES, ports: { editCheck: ec } }, async (fx) => {
    const p = await started(fx);
    const l = listen(p);
    const before = p.core.view!.ready.length;
    // The identity was taken of GOOD; the disk holds a later save by the time the candidate is materialized.
    await edit(fx, p, `${GOOD}# saved later\n`, 1, { 'src/calc.py': await oidOf(p, GOOD) });
    assert.equal(ec.calls.length, 0, 'never checked');
    assert.deepEqual(l.settled, [[CS, 1, 'dropped', 'expect']]);
    assert.equal(p.core.view!.ready.length, before, 'the ready pairs unchanged');
  });
});

test('an apply on a CS path between the trigger and the candidate drops it with why base_moved (verifyCandidate)', () => {
  // Fix round 1: skip 5 is an apply (HLD-41), counted by the per-path apply generation; A at signal vs A now also moved at this
  // CS's own publish (a false base_moved), so the A-map comparison was replaced (contract change, see the report).
  const cs = new ChangeSets('0123456789abcdef0123456789abcdef', new VirtualClock());
  const te = (oid: string): TreeEntry => ({ path: '', mode: '100644', oid: oid as Oid });
  const disk = new Map([['src/util.py', te('1'.repeat(40))], ['src/calc.py', te('4'.repeat(40))]]);
  const change = { path: 'src/util.py', aOld: te('1'.repeat(40)), aNew: te('3'.repeat(40)), written: 'clean' as const, sDiskBefore: null, writtenEntry: null };
  cs.signal(effect(['src/calc.py', 'src/util.py']));
  const sig = (n: number, expect?: Record<string, OidOrAbsent>): CsSignal => ({ kind: 'checkpoint', seat: S, source: 'edit', candSeq: n, paths: ['src/calc.py', 'src/util.py'], ...(expect !== undefined ? { expect } : {}) });
  cs.signal(sig(1));
  cs.noteApplied([change]);
  assert.equal(cs.verifyCandidate(CS, 1, disk, new Map()), 'base_moved');
  assert.deepEqual(cs.pendingCandidates(), [], 'the stale candidate is dropped');
  cs.signal(sig(2, { 'src/calc.py': '4'.repeat(40) as OidOrAbsent, 'src/util.py': '1'.repeat(40) as OidOrAbsent }));
  assert.equal(cs.verifyCandidate(CS, 2, disk, new Map()), 'ok');
  assert.equal(cs.pendingCandidates().length, 1, 'a verified candidate stays for candidate()');
  cs.signal(sig(3, { 'src/calc.py': '5'.repeat(40) as OidOrAbsent, 'src/util.py': '1'.repeat(40) as OidOrAbsent }));
  assert.equal(cs.verifyCandidate(CS, 3, disk, new Map()), 'expect');
  assert.equal(cs.verifyCandidate(CS, 3, disk, new Map()), 'ok', 'an unknown candSeq is left to candidate()');
});

test('a closing, green or tool capture that differs from its expect is captured from S_disk and reported late; one that matches is on time; one without expect is late', T10, async () => {
  const ec = scriptedEditCheck([]);
  await withEngines('cse-late', { n: 2, files: FILES, ports: { editCheck: ec } }, async (fx) => {
    const p = await started(fx);
    const l = listen(p);
    await writeWork(p, 'src/calc.py', GOOD);
    await fx.signal(0, effect(['src/calc.py']));
    await fx.signal(0, { kind: 'checkpoint', seat: S, source: 'green', candSeq: 1, paths: ['src/calc.py'], expect: { 'src/calc.py': await oidOf(p, GOOD) } });
    assert.deepEqual(l.taken, [[CS, 1, false]], 'a matching green capture is on time');
    const later = `${GOOD}# later\n`;
    await writeWork(p, 'src/calc.py', later);
    await fx.signal(0, effect(['src/calc.py']));
    const from = fx.trace.events.length;
    await fx.signal(0, { kind: 'checkpoint', seat: S, source: 'tool', candSeq: 2, paths: ['src/calc.py'], expect: { 'src/calc.py': await oidOf(p, GOOD) } });
    assert.deepEqual(l.taken[1], [CS, 2, true], 'a differing tool capture is late');
    assert.equal(await readyText(p), later, 'the ready pair carries the materialized bytes');
    assert.deepEqual(fx.trace.events.slice(from).filter((e) => e.kind === 'capture_late').map((e) => (e.kind === 'capture_late' ? [e.cs, e.candSeq] : null)), [[CS, 2]]);
    await fx.signal(0, { kind: 'stop', seat: S });
    assert.equal(l.taken.length, 3);
    assert.equal(l.taken[2]![0], CS);
    assert.equal(l.taken[2]![2], true, 'a closing capture without expect is late');
    assert.equal(fx.trace.events.slice(from).filter((e) => e.kind === 'capture_late').length, 1, 'no capture_late trace without an expect (Plan 3 traces unchanged)');
  });
});

test('M37 site: with M37 a pending edit candidate is journaled as the ready pair without running the edit check', T10, async () => {
  const ec = scriptedEditCheck(['R1']);
  await withEngines('cse-m37', { n: 2, files: FILES, ports: { editCheck: ec } }, async (fx) => {
    const p = await started(fx);
    await edit(fx, p, BROKEN, 1);
    assert.equal(ec.calls.length, 1);
    assert.equal(await readyText(p), null, 'without M37 the failing candidate leaves no ready pair');
    setMutants(p, ['M37']);
    await edit(fx, p, `${BROKEN}# again\n`, 2);
    assert.equal(ec.calls.length, 1, 'with M37 the edit check never ran');
    assert.equal(await readyText(p), `${BROKEN}# again\n`, 'with M37 the failing candidate is the ready pair');
  });
});

test('M47 site: with M47 a failing check withdraws the CS\'s last passing ready pair', T10, async () => {
  const ec = scriptedEditCheck(['R1']);
  await withEngines('cse-m47', { n: 2, files: FILES, ports: { editCheck: ec } }, async (fx) => {
    const p = await started(fx);
    await edit(fx, p, GOOD, 1);
    assert.equal(await readyText(p), GOOD);
    await edit(fx, p, BROKEN, 2);
    assert.equal(await readyText(p), GOOD, 'without M47 the ready pair keeps cand 1\'s content');
    fx.advance(6_000);
    await roundsUntil(fx, async () => (await remoteLiveFiles(fx, p)).get('src/calc.py') === GOOD, 'without M47 cand 1 publishes at the next window', 6);
    const good2 = `${GOOD}\ndef two():\n    return 2\n`;
    await edit(fx, p, good2, 3);
    assert.equal(await readyText(p), good2);
    setMutants(p, ['M47']);
    await edit(fx, p, `${BROKEN}# again\n`, 4);
    assert.equal(await readyText(p), null, 'with M47 the CS has no ready pair');
    fx.advance(6_000);
    await fx.rounds(4);
    assert.equal((await remoteLiveFiles(fx, p)).get('src/calc.py'), GOOD, 'with M47 nothing publishes');
  });
});

test('this CS\'s own publish between two edit candidates is no base move: the second candidate is checked and passes', T10, async () => {
  const ec = scriptedEditCheck(['R1']);
  await withEngines('cse-ownpub', { n: 2, files: FILES, ports: { editCheck: ec } }, async (fx) => {
    const p = await started(fx);
    const l = listen(p);
    await edit(fx, p, GOOD, 1);
    fx.advance(6_000);
    await roundsUntil(fx, async () => (await remoteLiveFiles(fx, p)).get('src/calc.py') === GOOD, 'cand 1 published (A moved by this CS)', 6);
    const good2 = `${GOOD}\ndef two():\n    return 2\n`;
    await edit(fx, p, good2, 2);
    assert.deepEqual(l.settled, [[CS, 1, 'pass', null], [CS, 2, 'pass', null]]);
    assert.equal(await readyText(p), good2);
  });
});

test('a teammate\'s change applied to a candidate path after the trigger drops the candidate with why base_moved', T10, async () => {
  const ec = scriptedEditCheck(['R1']);
  await withEngines('cse-apply', { n: 2, files: FILES, ports: { editCheck: ec } }, async (fx) => {
    const p = await started(fx);
    const q = fx.peers[1]!;
    const l = listen(p);
    await writeWork(p, 'src/calc.py', GOOD);
    await fx.signal(0, effect(['src/calc.py', 'src/util.py']));
    const atTrigger = p.core.cs.applyGens(['src/calc.py', 'src/util.py']);   // the daemon takes it at the trigger
    await writeWork(q, 'src/util.py', 'X = 2\n');
    fx.advance(21_000);                                                       // P1's human CS closes; it publishes, P0 applies it
    await roundsUntil(fx, async () => (await readWork(p, 'src/util.py'))?.toString('utf8') === 'X = 2\n', 'P0 applied P1\'s change', 16);
    const expect = { 'src/calc.py': await oidOf(p, GOOD), 'src/util.py': await oidOf(p, 'X = 2\n') };
    await fx.signal(0, { kind: 'checkpoint', seat: S, source: 'edit', candSeq: 1, paths: ['src/calc.py', 'src/util.py'], expect, aGen: atTrigger });
    assert.deepEqual(l.settled, [[CS, 1, 'dropped', 'base_moved']]);
    assert.equal(ec.calls.length, 0, 'never checked');
  });
});
