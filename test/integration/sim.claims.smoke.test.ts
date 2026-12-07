// The `claims` profile's smoke tests (Plan 4 Task 17; 11-testing §3.4, §3.9 TST-07; rulings R4-59, R4-60, R2-N08, 2Q-16, 3Q-12,
// X-112, R3-55): claimsSetup composes the profile (3 peers per CLAIMS_PEER_PROFILE, two scripted seats each on p0 and p1,
// PROFILES.claims.steps = 60, the seedFilesClaims frame); claimsGenerator draws every ClaimsOpKind within 400 draws using only
// ctx.random; exitOracles(ns, {holds: {markers}, claims: {model}}) composes Plan 2's six, Plan 3's eleven and the seven Plan 4
// oracles (X-112); a full claims seed passes all of them and quiesces with zero push attempts in the 40 extra rounds (R1-153,
// R2-N02, INV-CONVERGE); tools/sim/run-seeds.ts --profile claims runs the same composition through run-shard (R4-59) and a
// failing seed exits 1 with its rerun command. Real git against file:// bare remotes; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seededRandom, type Random } from '../../src/ports/random.js';
import { RELEASE_NAMESPACE } from '../../src/engine/refs.js';
import type { GitRunner } from '../../src/git/runner.js';
import { dropArtifacts, observing } from '../helpers/simOps.js';
import {
  CLAIMS_EDIT_KINDS, CLAIMS_PEER_PROFILE, CLAIMS_SEATS_PER_PEER, PROFILES, claimsGenerator, claimsSetup, seedFilesClaims,
} from '../sim/generators.js';
import { holdTimersSettled, runSim, type SimContext } from '../sim/harness.js';
import { MarkerModel, markerRun } from '../sim/markers.js';
import { exitOracles } from '../sim/oracles.js';
import type { PeerClone } from '../sim/peers.js';
import type { BareRemote } from '../sim/remote.js';
import { ClaimsModel } from '../sim/seats.js';
import { TraceRecorder } from '../sim/traceRecorder.js';
import { VirtualClock } from '../sim/vclock.js';
import { VirtualScheduler } from '../sim/vscheduler.js';
import type { SeedLine, SeedsReport } from '../../tools/sim/seedProtocol.js';

const PLAN2_SIX = ['INV-FF', 'INV-OID', 'INV-FIRSTPARENT', 'INV-BASE', 'INV-PUSHED-IS-MERGE', 'INV-CONVERGE'];
const PLAN3_ELEVEN = ['INV-MASK', 'INV-GROUP', 'O-READY', 'O-AND', 'O-OFFDISK', 'O-LIVE-RECORD', 'O-ATOMIC-PUB', 'INV-NOSILENT', 'INV-NOLOSS', 'INV-SECRET-HELD', 'O-RELEASED-ENDS'];
const PLAN4_SEVEN = ['INV-FENCE', 'O-REG-MAP', 'O-REG-FOLD', 'O-REG-TRIPWIRE', 'O-REG-NOLABEL', 'O-REG-COORD', 'INV-REG-NOWRITE', 'INV-REG-EDITCHECK'];
const ALL_EXIT = [...PLAN2_SIX, ...PLAN3_ELEVEN, ...PLAN4_SEVEN];

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const RUN_SEEDS = fileURLToPath(new URL('../../tools/sim/run-seeds.ts', import.meta.url));

function runSeeds(args: string[]): { code: number | null; stdout: string; stderr: string } {
  // cwd = repo root so `--import tsx` resolves from this repo's node_modules (Node >= 20.6).
  const r = spawnSync(process.execPath, ['--import', 'tsx', RUN_SEEDS, ...args], {
    cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const readReport = (file: string): SeedsReport => JSON.parse(readFileSync(file, 'utf8')) as SeedsReport;

/** A SimContext stub for generator draws: only random, peers, clocks and seed may be read (the harness's own inputs). */
function stubCtx(random: Random, peers = 3): { ctx: SimContext; read: Set<string> } {
  const names = Array.from({ length: peers }, (_, i) => `p${i}`);
  const clones = names.map((name, i): PeerClone => ({
    name, dir: `/nowhere/${name}`, filterCountFile: '', canary: '', opts: { name, autocrlf: i % 2 === 1, withFilter: false },
  }));
  const base: SimContext = {
    root: '/nowhere', remote: {} as BareRemote, peers: clones, git: {} as GitRunner, random,
    clocks: new Map(names.map((n) => [n, new VirtualClock()] as const)), scheduler: new VirtualScheduler(new VirtualClock(), seededRandom('s')),
    opLog: [], seed: 'g', engines: [], trace: new TraceRecorder(), phase: 'ops', quiescence: null,
  };
  const read = new Set<string>();
  const allowed = new Set(['random', 'peers', 'clocks', 'seed']);
  const ctx = new Proxy(base, {
    get(t, prop, recv) {
      if (typeof prop === 'string') {
        read.add(prop);
        if (!allowed.has(prop)) throw new Error(`claimsGenerator.next read ctx.${String(prop)}`);
      }
      return Reflect.get(t, prop, recv) as unknown;
    },
  });
  return { ctx, read };
}

// ---- the composition (R4-59; X-112) --------------------------------------------------------------------------------------------------

test('claimsSetup composes the claims profile of R4-59: 3 peers per CLAIMS_PEER_PROFILE (p1 autocrlf), CLAIMS_SEATS_PER_PEER seats on p0 and p1 and none on p2, PROFILES.claims.steps 60, the seedFilesClaims frame', () => {
  const s = claimsSetup('claims-comp-0');
  assert.deepEqual(s.tuple, { seed: 'claims-comp-0', peers: 3, ops: PROFILES.claims.steps });
  assert.equal(s.tuple.ops, 60);
  assert.deepEqual(s.options.peerProfile, CLAIMS_PEER_PROFILE);
  assert.deepEqual(s.options.crash, { rate: 0.02 });
  assert.equal(s.options.settled, holdTimersSettled);
  assert.ok(s.model instanceof ClaimsModel, 'the run carries its ClaimsModel');
  const frame = seedFilesClaims(seededRandom('claims-comp-0/files'));
  const files = s.options.seedFiles;
  assert.ok(files !== undefined, 'the composition carries the seed frame');
  assert.deepEqual(Object.keys(files).sort(), Object.keys(frame).sort());
  assert.ok((files['src/big.py'] as Buffer).length > 0, 'src/big.py in the frame');
  assert.ok((files['src/legacy.cs'] as Buffer).length > 0, 'src/legacy.cs in the frame');
  assert.deepEqual(Object.keys(files).sort(), ['README.md', 'notes.md', 'notes.txt', 'notes_long.md', 'src/Svc.Part2.cs', 'src/Svc.cs', 'src/big.py', 'src/legacy.cs']);
});

test('exitOracles(ns, {holds: {markers}, claims: {model}}) composes the six of Plan 2, the eleven of Plan 3 and the seven claims oracles in the exit list order (X-112); the claims key alone drops the Plan 3 tail, the holds key alone drops the Plan 4 tail; every call builds its own oracles', () => {
  const names = (os: ReadonlyArray<{ name: string }>): string[] => os.map((o) => o.name);
  const model = new ClaimsModel('x');
  const both = exitOracles(RELEASE_NAMESPACE, { holds: { markers: new MarkerModel('x') }, claims: { model } });
  assert.deepEqual(names(both), ALL_EXIT);
  assert.deepEqual(names(exitOracles(RELEASE_NAMESPACE, { claims: { model } })), [...PLAN2_SIX, ...PLAN4_SEVEN]);
  assert.deepEqual(names(exitOracles(RELEASE_NAMESPACE, { holds: { markers: new MarkerModel('x') } })), [...PLAN2_SIX, ...PLAN3_ELEVEN]);
  const again = exitOracles(RELEASE_NAMESPACE, { claims: { model } });
  assert.ok(both.every((o, i) => o !== again[i]), 'every call builds its own oracles');
});

// ---- the generator's draws (R4-59, R2-N08, 3Q-12) ------------------------------------------------------------------------------------

test('claimsGenerator.next draws every ClaimsOpKind within 400 draws of a SimContext stub with seededRandom("g"), using only ctx.random (an engineWeight draw is a null op)', () => {
  const gen = claimsGenerator(PROFILES.claims, new ClaimsModel('g'));
  const realRandom = Math.random;
  Math.random = () => assert.fail('Math.random called by the claims generator');
  const seen = new Set<string>();
  const reads = new Set<string>();
  try {
    outer: for (let run = 0; run < 8; run++) {
      const { ctx, read } = stubCtx(seededRandom(`g/${run}`));
      for (let step = 0; step < 60; step++) {
        for (const c of ctx.clocks.values()) c.advance(1_000 + (step * 1_013) % 4_001);
        const op = gen.next(ctx, step);
        if (op === null) seen.add('<engine>');
        else seen.add(op.kind);
        for (const r of read) reads.add(r);
        if (seen.size === CLAIMS_EDIT_KINDS.length + 1) break outer;
      }
    }
  } finally {
    Math.random = realRandom;
  }
  for (const k of CLAIMS_EDIT_KINDS) assert.ok(seen.has(k), `kind ${k} drawn (${JSON.stringify([...seen])})`);
  assert.ok(seen.has('<engine>'), 'the engineWeight draw is a null op (an engine step)');
  assert.deepEqual([...reads].sort(), ['clocks', 'peers', 'random', 'seed'], `only the harness's own inputs read: ${[...reads].join(',')}`);
});

// ---- the live run (X-112; R1-153, R2-N02, R2-L17 shape, INV-CONVERGE) -----------------------------------------------------------------

test('claims-smoke-0 passes every exit oracle and quiesces with zero push attempts in the 40 extra rounds', { timeout: 75 * 60_000 }, async () => {
  const s = claimsSetup('claims-smoke-0');
  // The runner's shape: Plan 3's ten over an empty MarkerModel (the claims profile composes no holds markers) with the seven.
  const markers = new MarkerModel(markerRun('claims-smoke-0'));
  const obs = observing(exitOracles(RELEASE_NAMESPACE, { holds: { markers }, claims: { model: s.model } }));
  const r = await runSim(s.tuple, s.factory, obs.oracles, s.options);
  const fired = JSON.stringify(Object.fromEntries(obs.fired));
  try {
    assert.ok(r.ok, `${JSON.stringify(r.failure)}; oracles fired: ${fired}`);
    assert.deepEqual([...obs.fired.keys()], [], `every exit oracle stays green: ${fired}`);
    assert.equal(r.quiescence?.pushAttemptsInExtra, 0, 'zero push attempts in the 40 extra rounds');
    assert.equal(r.quiescence?.boardChangedInExtra, false);
  } finally {
    if (r.ok) await dropArtifacts(r);   // a failed run keeps its artifacts for the post-mortem
  }
});

// ---- the runner (R4-59, R2-N08) --------------------------------------------------------------------------------------------------------

test('run-seeds --profile claims: 3 seeds pass with report lines {profile: claims, peers, steps: 60, kills, kinds}; --mutant M21 runs green through the mutant plumbing (its INV-FENCE kill is scripted in claims.mutants.test.ts, TC-TST-02 form)', { timeout: 90 * 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cowork-claims-cli-'));
  try {
    const report = join(dir, 'lines.json');
    const ok = runSeeds(['--profile', 'claims', '--seeds', '3', '--prefix', 'cli-', '--parallel', '3', '--report', report]);
    assert.equal(ok.code, 0, ok.stdout + ok.stderr);
    for (const seed of ['cli-claims-0', 'cli-claims-1', 'cli-claims-2']) assert.match(ok.stdout, new RegExp(`^sim:seeds ok ${seed} \\d+ms$`, 'm'));
    assert.match(ok.stdout, /^sim:seeds: 3 seeds, 0 failures \(profile claims, peers 3, steps 60, 3 shards\)$/m);
    const lines = readReport(report).results;
    assert.equal(lines.length, 3);
    for (const l of lines as SeedLine[]) {
      assert.equal(l.ok, true, `the seed passed: ${JSON.stringify(l)}`);
      assert.equal(l.profile, 'claims');
      assert.equal(l.peers, 3);
      assert.equal(l.steps, 60);
      assert.equal(typeof l.kills, 'number', `kills present: ${JSON.stringify(l)}`);
      assert.ok(l.kinds !== undefined && Object.keys(l.kinds).length > 0, `kinds present: ${JSON.stringify(l)}`);
    }
    // `--mutant M21` must reach the engines through the CLI plumbing (run-seeds → run-shard → RealEngineOptions.testMutants)
    // while the seeded runs stay green: on random seeds M21 (a same-peer foreignness swap) rarely manifests, which is why
    // its INV-FENCE kill is the scripted case of test/sim/claims.mutants.test.ts (R4-62, TC-TST-02).
    const m21 = runSeeds(['--profile', 'claims', '--seeds', '3', '--prefix', 'cli-', '--parallel', '3', '--mutant', 'M21']);
    assert.equal(m21.code, 0, `the mutant run passes: ${m21.stdout}${m21.stderr}`);
    assert.match(m21.stdout, /^sim:seeds: 3 seeds, 0 failures \(profile claims, peers 3, steps 60, 3 shards\)$/m, m21.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
