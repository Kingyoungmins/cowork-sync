// 05 P5 / INV-HLD-CLAIMFREE (Plan 4 Task 17; plan 2963–2965, R4-67, B3-06, HLD-06). Plan 3's hold/exp_a and
// hold/exp_bc scripts — Task 2's regenerated fixtures (`holdScenario`, the checked-in JSON under
// test/fixtures/regions/holds/) — run three ways: claims 'off' (the plain script), 'on' (a scripted seat of the
// claiming peer claims the unit the scripts edit: the claim op is queued through that seat's outbox and lands on
// the board — the seat's own CONFIRM route drafts only on edits, and exp_bc's claim precedes any seat edit, so
// the direct outbox draft, claimBoard.landClaim's route, is the one form every scenario shares), and 'racing'
// (a seeded team writer's teamOps claim and release ops interleaved with the scripts' pushes). B1 is bound to
// openGate in EVERY run (the gate is the one sanctioned claim input, HLD-06, and here it is the claim-free one),
// so the worlds differ only by the claim ops on the board and the hold machinery cannot see them: per peer, the
// S_pub value after every mask event and the registry record sequence — compared on (kind, paths, guards, h0,
// h1, state, residence); the ids and the bookkeeping fields are excluded because the claim worlds consume
// randomness the plain world does not — are deep-equal across the three. The second cell re-runs the
// claim-free halves of Plan 3's structural scan (test/unit/claimfree.test.ts owns the AST form, npm test) and
// pins the one admitted src/regions import shape of src/holds (L-CLAIMFREE-HOLDS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomHex, seededRandom } from '../../src/ports/random.js';
import type { OpDraft } from '../../src/board/ops.js';
import type { HoldBlobs, HoldRecord } from '../../src/holds/record.js';
import { newClaimId } from '../../src/claims/store.js';
import { fixtureBytes, holdScenario, type HoldScenario } from '../helpers/regionFixtures.js';
import { REFS, SIM_TIMEOUT, engineAt, okOrFail } from '../helpers/holdsScript.js';
import { holdsSetup } from '../sim/generators.js';
import { advanceClocks, retryTransientHolder, runSim, type OpGenerator, type Oracle, type SimContext, type SimOp, type SimOptions } from '../sim/harness.js';
import { readBlob, treeEntries } from '../sim/holdsView.js';
import { langOf, scriptedSimSeat, unitExtent, type ScriptedSimSeat } from '../sim/seats.js';
import { createTeamWriter, teamOps, type TeamWriter } from '../sim/teamWriter.js';

/** R3-55: every test of this file carries the node:test timeout (the runs are short; the label names the cap). */
const T10 = { timeout: 10 * 60_000 };

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** The unit every fixture scenario claims (the fixtures' README: A's seat claims foo in m.py). */
const FOO = 'def foo(x, z):';
/** A round of the scripted pacing (the quiescence loop period; generators' ROUND_MS). */
const ROUND_MS = 2_500;
/** The team writer's fixed commit wall clock (its commit dates are metadata the compared sequences never read). */
const TEAM_WALL = 1_700_000_000_000;

type World = 'off' | 'on' | 'racing';

/** The compared streams of one world: per peer, the S_pub value after every mask event and the record list after every hold event. */
interface P5Streams { masks: Map<string, string[]>; holds: Map<string, string[]>; }

interface P5State {
  /** The scripted seats, one per claiming peer, created at its claim step (ids survive no restarts here — crash rate 0). */
  readonly seats: Map<number, ScriptedSimSeat>;
  /** The racing world's team writer (created at its first op; its ops' ids need a seq above the drafts' span). */
  team: TeamWriter | null;
  readonly teamSeat: string;
  teamClaimId: string | null;
  /** The 'on' world's landed claim ids by fixture step index (the verify op reads them). */
  readonly claimIds: Map<number, string>;
}

type Entry = { kind: 'op'; op: string; at: number } | { kind: 'rounds'; n: number };

/** The scripted plan of one world: the fixture's steps with a pacing round after each, the racing world's team
 *  ops after the first publish (the claim) and the last stale save (the release), one settling tail. */
function p5Plan(sc: HoldScenario, world: World): Entry[] {
  const entries: Entry[] = [{ kind: 'rounds', n: 1 }];   // boot every engine on the genesis before the first write
  const firstPublish = sc.steps.findIndex((s) => s.kind === 'publish');
  const lastStale = sc.steps.reduce((at, s, i) => (s.kind === 'stale_save' ? i : at), -1);
  sc.steps.forEach((st, i) => {
    entries.push({ kind: 'op', op: st.kind, at: i });
    entries.push({ kind: 'rounds', n: ROUND_PACE });
    if (world === 'racing' && i === firstPublish) {
      entries.push({ kind: 'op', op: 'team_claim', at: i }, { kind: 'rounds', n: ROUND_PACE }, { kind: 'op', op: 'verify_claim', at: i });
    }
    if (world === 'racing' && i === lastStale) {
      entries.push({ kind: 'op', op: 'team_release', at: i }, { kind: 'rounds', n: ROUND_PACE }, { kind: 'op', op: 'verify_release', at: i });
    }
  });
  if (world === 'on') {
    const claimAt = sc.steps.findIndex((s) => s.kind === 'claim');
    // the verify rides the claim step's own pacing round: insert it after that round
    const at = entries.findIndex((e) => e.kind === 'op' && e.op === 'claim') + 1;
    entries.splice(at + 1, 0, { kind: 'op', op: 'verify_claim', at: claimAt });
  }
  entries.push({ kind: 'rounds', n: 8 });   // the settling tail: one round of CAS delay must not truncate a stream
  return entries;
}

/** The pacing round after every fixture step (the x05f scripts' shape: 12 rounds publish a captured edit). */
const ROUND_PACE = 12;

/** One world's run: the fixture's script through the harness with the collector as its only oracle. */
async function p5World(seed: string, sc: HoldScenario, world: World): Promise<P5Streams> {
  const s = holdsSetup(seed, { script: [] });
  const state: P5State = {
    seats: new Map(), team: null,
    teamSeat: randomHex(seededRandom(`${seed}/p5-team-seat`), 16), teamClaimId: null,
    claimIds: new Map(),
  };
  const plan = p5Plan(sc, world);
  const out: P5Streams = { masks: new Map(), holds: new Map() };
  const options: SimOptions = { ...s.options, generator: p5Generator(plan, sc, world, state) };
  delete (options as { quiescence?: unknown }).quiescence;
  const r = await runSim({ ...s.tuple, ops: plan.length }, s.factory, [collector(out)], options);
  okOrFail(r);
  return out;
}

// ---- the ops -------------------------------------------------------------------------------------------------------

const peerOf = (ctx: SimContext, i: number): PeerName => ctx.engines[i]!.peer;
type PeerName = SimContext['engines'][number]['peer'];

/** The remote's live-code tip (the anchor every claim op names; the engines' CAS keeps it the shared live tip). */
async function remoteCodeTip(ctx: SimContext): Promise<string> {
  const r = await ctx.git.run(['rev-parse', '--verify', `${REFS.remoteCode}^{commit}`], { class: 'local', cwd: ctx.remote.dir });
  if (r.code !== 0) throw new Error(`p5: no live code on the remote (${String(REFS.remoteCode)}): ${r.stderr.toString('utf8')}`);
  return r.stdout.toString('utf8').trim();
}

/** The [lo, hi] extent of the fixture's unit in `bytes`, as the claim op's ranges (empty when the anchor is gone). */
function rangesOf(bytes: Buffer, path: string): Array<[number, number]> {
  const [lo, hi] = unitExtent(bytes, FOO, 'symbol', langOf(path));
  return lo === 0 ? [] : [[lo, hi]];
}

const claimLabel = { kind: 'function', qualname: 'foo', simple: 'foo', type: 'def', disc: '' };

function p5Op(e: { op: string; at: number }, sc: HoldScenario, world: World, state: P5State): SimOp {
  const st = sc.steps[e.at]!;
  const peer = `p${st.peer}`;
  switch (e.op) {
    case 'edit':
    case 'stale_save': {   // the fixture's bytes are the whole file (a stale buffer save is the human's own act — never a seat effect)
      const bytes = fixtureBytes(st.bytes!);
      return {
        peer, kind: st.kind,
        run: async (ctx) => {
          const p = peerOf(ctx, st.peer);
          const abs = join(p.dir, ...st.path.split('/'));
          await retryTransientHolder(() => mkdir(dirname(abs), { recursive: true }));
          await retryTransientHolder(() => writeFile(abs, bytes));
          const clock = ctx.clocks.get(p.name);
          if (clock === undefined) throw new Error(`p5: no clock for ${p.name}`);
          const t = clock.wallMs() / 1_000;
          await retryTransientHolder(() => utimes(abs, t, t));
          return `${st.kind} ${st.path} (${bytes.length}B)`;
        },
      };
    }
    case 'publish':
      return { peer, kind: 'publish', run: async () => 'publish window' };
    case 'claim': {
      if (world !== 'on') return { peer, kind: 'claim', run: async () => (world === 'off' ? 'claims off — no claim' : 'claims racing — the team writer claims') };
      return {
        peer, kind: 'claim',
        run: async (ctx) => {
          const engine = engineAt(ctx, st.peer);
          const core = engine.core;
          let seat = state.seats.get(st.peer);
          if (seat === undefined) {
            seat = scriptedSimSeat(() => {
              const live = engineAt(ctx, st.peer);
              return { engine: live, core: live.core };
            });
            state.seats.set(st.peer, seat);
          }
          seat.start();
          const tip = await remoteCodeTip(ctx);
          const entry = (await treeEntries(ctx.git, ctx.remote.dir, `${tip}^{tree}`)).get(st.path);
          const bytes = entry === undefined ? null : await readBlob(ctx.git, ctx.remote.dir, entry.oid);
          const cid = newClaimId(core.deps.ports.random);
          state.claimIds.set(e.at, cid);
          core.outbox.add({
            type: 'claim', claim_id: cid, path: st.path, anchor: tip, base_blob: entry?.oid ?? null,
            ranges: bytes === null ? [] : rangesOf(bytes, st.path), tombstones: [], granularity: 'symbol',
            label: claimLabel, regionSpec: core.deps.regionSpec, cs_id: seat.csId,
            holder: { peer: core.peerId, seat: seat.seat, agent: 'main' },
          });
          return `claim ${st.path} ${FOO} (${cid})`;
        },
      };
    }
    case 'team_claim':
      return {
        peer: '*', kind: 'team_claim',
        run: async (ctx) => {
          state.team ??= await createTeamWriter(ctx, seededRandom(`${ctx.seed}/p5-team`));
          const w = state.team;
          w.seq = 50;   // teamOps' ids run base-n…base-1 below the bumped writer seq: a fresh writer needs the head start
          for (let a = 1; a <= 5; a++) {
            const tip = await remoteCodeTip(ctx);
            const entry = (await treeEntries(ctx.git, ctx.remote.dir, `${tip}^{tree}`)).get(st.path);
            const bytes = entry === undefined ? null : await readBlob(ctx.git, ctx.remote.dir, entry.oid);
            const cid = state.teamClaimId ??= newClaimId(seededRandom(`${ctx.seed}/p5-team-claim`));
            const drafts: readonly OpDraft[] = [
              { type: 'seat_start', seat_id: state.teamSeat, permission_mode: 'default' },
              {
                type: 'claim', claim_id: cid, path: st.path, anchor: tip, base_blob: entry?.oid ?? null,
                ranges: bytes === null ? [] : rangesOf(bytes, st.path), tombstones: [], granularity: 'symbol',
                label: claimLabel, regionSpec: engineAt(ctx, 0).core.deps.regionSpec, cs_id: `${state.teamSeat}/1`,
                holder: { peer: w.peer, seat: state.teamSeat, agent: 'main' },
              },
            ];
            try {
              await teamOps(ctx.git, ctx.remote.url, REFS, w, drafts, { wallMs: TEAM_WALL });
              return `team claim ${cid} at ${tip.slice(0, 7)}`;
            } catch (e) {
              if (a === 5) throw e;
              advanceClocks(ctx, ROUND_MS);   // a lost CAS: the next attempt refetches and rebuilds on the new tip
            }
          }
          throw new Error('p5: team_claim exhausted its retries');
        },
      };
    case 'team_release':
      return {
        peer: '*', kind: 'team_release',
        run: async (ctx) => {
          const cid = state.teamClaimId;
          if (cid === null || state.team === null) return 'team release — no claim was made';
          const w = state.team;
          for (let a = 1; a <= 5; a++) {
            try {
              await teamOps(ctx.git, ctx.remote.url, REFS, w, [
                { type: 'release', claim_ids: [cid], reason: 'explicit' },
                { type: 'seat_end', seat_id: state.teamSeat, permission_mode: 'default' },
              ], { wallMs: TEAM_WALL });
              return `team release ${cid}`;
            } catch (e) {
              if (a === 5) throw e;
              advanceClocks(ctx, ROUND_MS);
            }
          }
          throw new Error('p5: team_release exhausted its retries');
        },
      };
    case 'verify_claim':
      return {
        peer: '*', kind: 'verify_claim',
        run: async (ctx) => {
          const cid = e.op === 'verify_claim' ? (state.claimIds.get(e.at) ?? state.teamClaimId) : null;
          if (cid === null) return 'no claim to verify';
          const seen = [0, 1, 2].map((i) => engineAt(ctx, i).core.leasedFold?.state.claims[cid]).find((r) => r !== undefined && r.state === 'HELD');
          assert.ok(seen !== undefined, `the claim ${cid} is folded HELD on the board (a peer's leased fold has it)`);
          return `claim ${cid} is HELD`;
        },
      };
    case 'verify_release':
      return {
        peer: '*', kind: 'verify_release',
        run: async (ctx) => {
          const cid = state.teamClaimId;
          if (cid === null) return 'no claim to release';
          const stillHeld = [0, 1, 2].filter((i) => {
            const r = engineAt(ctx, i).core.leasedFold?.state.claims[cid];
            return r !== undefined && r.state === 'HELD';
          });
          assert.deepEqual(stillHeld, [], `the team claim ${cid} is released (no peer folds it HELD any more)`);
          return `claim ${cid} is released`;
        },
      };
    default:
      throw new Error(`p5: unknown plan op ${String(e.op)}`);
  }
}

function p5Generator(plan: readonly Entry[], sc: HoldScenario, world: World, state: P5State): OpGenerator {
  return {
    next(ctx: SimContext, step: number): SimOp | null {
      const e = plan[step];
      if (e === undefined) return null;
      if (e.kind === 'rounds') {
        return {
          peer: '*', kind: 'rounds',
          run: async (c) => {
            const byName = [...c.engines].sort((a, b) => (a.peer.name < b.peer.name ? -1 : a.peer.name > b.peer.name ? 1 : 0));
            for (let x = 0; x < e.n; x++) {
              advanceClocks(c, ROUND_MS);
              for (const eng of byName) await eng.step(c);
              await c.scheduler.runUntilIdle(10_000);
            }
            return `n=${e.n}`;
          },
        };
      }
      return p5Op(e, sc, world, state);
    },
  };
}

// ---- the collector -------------------------------------------------------------------------------------------------

/** One record as the comparison tuple: (kind, residence, state, paths, guards, h0, h1, s1, s2) — the ids, revs
 *  and the bookkeeping fields (offer, declines, origin, cs_ids, owner, displaced_by) excluded, the claim worlds
 *  consume randomness the plain world does not. */
function recTuple(r: HoldRecord): unknown[] {
  const side = (b: HoldBlobs, k: 'h0' | 'h1' | 's1' | 's2'): unknown => (b as Record<string, unknown>)[k] ?? null;
  return [
    r.kind, r.residence, r.state, [...r.paths],
    r.guards.map((g) => `${g.name}:${g.class}:${g.owner}`),
    side(r.blobs, 'h0'), side(r.blobs, 'h1'), side(r.blobs, 's1'), side(r.blobs, 's2'),
  ];
}

/** The peer's record list, in the registry's own order (core.holds.all()'s insertion order). */
async function snapRecords(ctx: SimContext, i: number): Promise<string> {
  return JSON.stringify((await engineAt(ctx, i).inspect()).holds.map(recTuple));
}

/** The peer's S_pub as `path mode oid` rows (its value after the mask event just seen). */
async function snapSPub(ctx: SimContext, i: number): Promise<string> {
  const m = (await engineAt(ctx, i).inspect()).sPub;
  if (m === null) return 'null';
  return JSON.stringify([...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, e]) => `${p} ${e.mode} ${e.oid}`));
}

/** Collects, per peer, the S_pub value after every mask event and the record list after every hold event; the
 *  streams are compared across the worlds after the runs (the collector itself never fails). */
function collector(out: P5Streams): Oracle {
  let next = 0;
  return {
    name: 'P5 collector',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const idToIdx = new Map<string, number>();
      for (const [id, name] of ctx.trace.names) {
        const m = /^p(\d+)$/.exec(name);
        if (m !== null) idToIdx.set(id, Number(m[1]));
      }
      const events = ctx.trace.events;
      for (; next < events.length; next++) {
        const e = events[next]!;
        const i = idToIdx.get(e.peer);
        if (i === undefined) continue;
        if (e.kind === 'hold') (out.holds.get(`p${i}`) ?? out.holds.set(`p${i}`, []).get(`p${i}`)!).push(await snapRecords(ctx, i));
        else if (e.kind === 'mask') (out.masks.get(`p${i}`) ?? out.masks.set(`p${i}`, []).get(`p${i}`)!).push(await snapSPub(ctx, i));
      }
      return null;
    },
  };
}

// ---- the worlds' cache and the tests --------------------------------------------------------------------------------

const cache = new Map<string, Promise<P5Streams>>();
const worldOf = (seed: string, sc: HoldScenario, w: World): Promise<P5Streams> => {
  const key = `${seed}/${w}`;
  let p = cache.get(key);
  if (p === undefined) {
    p = p5World(seed, sc, w);
    cache.set(key, p);
  }
  return p;
};

const SCENARIOS = ['exp_a', 'exp_bc_b1', 'exp_bc_b2', 'exp_bc_c1'] as const;

for (const name of SCENARIOS) {
  const seed = `p5-${name}`;
  test(`05 P5 ${name}, claims off: the plain script runs and its streams are the baseline`, { timeout: SIM_TIMEOUT }, async () => {
    const off = await worldOf(seed, holdScenario(name), 'off');
    assert.ok((off.holds.get('p0')?.length ?? 0) > 0, 'the revert record was created (hold events exist to compare)');
    assert.ok((off.masks.get('p0')?.length ?? 0) > 0, 'mask events exist to compare');
  });
  test(`05 P5 ${name}, claims on: the seat's claim on the edited unit moves no S_pub value and no record`, { timeout: SIM_TIMEOUT }, async () => {
    const off = await worldOf(seed, holdScenario(name), 'off');
    const on = await worldOf(seed, holdScenario(name), 'on');
    for (const peer of ['p0', 'p1', 'p2']) {
      assert.deepEqual(on.holds.get(peer), off.holds.get(peer), `${name}/${peer}: the record sequence differs with the seat's claim on the board`);
      assert.deepEqual(on.masks.get(peer), off.masks.get(peer), `${name}/${peer}: the S_pub sequence differs with the seat's claim on the board`);
    }
  });
  test(`05 P5 ${name}, racing: the team writer's claim and release move no S_pub value and no record`, { timeout: SIM_TIMEOUT }, async () => {
    const off = await worldOf(seed, holdScenario(name), 'off');
    const racing = await worldOf(seed, holdScenario(name), 'racing');
    for (const peer of ['p0', 'p1', 'p2']) {
      assert.deepEqual(racing.holds.get(peer), off.holds.get(peer), `${name}/${peer}: the record sequence differs under the racing claims`);
      assert.deepEqual(racing.masks.get(peer), off.masks.get(peer), `${name}/${peer}: the S_pub sequence differs under the racing claims`);
    }
  });
}

// ---- the structural cell (R4-67, L-CLAIMFREE-HOLDS) -----------------------------------------------------------------

test('no src/holds module imports src/claims, and only mask.ts (mapper) and ports.ts (editCheck, type-only) reach src/regions', T10, () => {
  // The identifier-level half of Plan 3's scan (no `.claims` read of the fold state) is claimfree.test.ts's AST
  // form and runs in npm test; this cell re-runs its import half over Plan 3's seven modules and pins the
  // regions-import shape over every src/holds module.
  const modules = [
    'src/holds/revert.ts', 'src/holds/mask.ts', 'src/holds/rebase.ts', 'src/holds/evaluate.ts', 'src/holds/provenance.ts',
    'src/engine/holdOps.ts', 'src/engine/detect.ts',
  ];
  for (const file of modules) {
    const text = readFileSync(join(ROOT, ...file.split('/')), 'utf8');
    const hits = [...text.matchAll(/from '([^']*claims[^']*)'/g)].map((m) => m[1]);
    assert.deepEqual(hits, [], `${file}: imports no src/claims module`);
  }
  const dir = join(ROOT, 'src', 'holds');
  const allowed = new Map([['mask.ts', new Set(['mapper'])], ['ports.ts', new Set(['editCheck'])]]);
  let maskMapper = false;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const text = readFileSync(join(dir, f), 'utf8');
    const hits = [...text.matchAll(/from '([^']*claims[^']*)'/g)].map((m) => m[1]);
    assert.deepEqual(hits, [], `${f}: imports no src/claims module`);
    const allowedHere = allowed.get(f) ?? new Set<string>();
    for (const m of text.matchAll(/import\s+(type\s+)?\{[^}]*\}\s+from\s+'\.\.\/regions\/([a-z]+)\.js'/g)) {
      const mod = m[2]!;
      assert.ok(allowedHere.has(mod), `${f}: src/regions/${mod}.js is not an admitted src/holds import (L-CLAIMFREE-HOLDS)`);
      if (f === 'ports.ts') assert.ok(m[1] !== undefined, `src/holds/ports.ts: the ${mod} import is type-only`);
      if (f === 'mask.ts' && mod === 'mapper') maskMapper = true;
    }
  }
  assert.ok(maskMapper, 'src/holds/mask.ts imports src/regions/mapper.js (the one run-time region import)');
});
