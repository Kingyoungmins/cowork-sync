// The claims profile's exit-oracle tests over the real bindings (Plan 4 Task 17; X-112, R3-55, R4-60…R4-62):
// every run composes exitOracles(ns, {claims: {model}}) — Plan 2's six and the eight region oracles — with a
// test-side facts recorder (factsOracle) that judges nothing itself: it reads the run's trace (the edit-check
// events, the hold guards, the applies, the landed publishes with the per-path blob sequences they pushed —
// the WHAT of T-REG-29) and, at quiescence, the board: every peer's persisted fold against the test-side fold
// at the same board tip, every HELD claim's image in its holder's frame, the emitted claim ids and paths, and
// a planted DiskSnapshotId read through the peer's readGuard (INV-REG-READ's plant). The random seeds are the
// battery; the scripted ones bind T-REG-12 (a hook-free write into a held unit is claim-guarded) and T-REG-29
// (the forced-fail checkpoint checks change only when, never what; the ten-passing-edits form reports the
// receiver-apply latency to the run report instead of gating it — the publish p95 ≤ 40 s soak gate is Plan 7's,
// Table C C-18). The T29 runs filter O-REG-FOLD: a checkpoint-mode peer folds against its lagging fold_board,
// which the truth-comparing oracle would call a divergence. npm test runs every listed seed once; `npm run
// test:sim` is the full form (R3-55). Real git against file:// bare remotes; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropArtifacts } from '../helpers/simOps.js';
import { testSnapshot } from '../helpers/regionRuntime.js';
import { ReadGuardError } from '../helpers/regionAsserts.js';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import type { ClaimRec, FoldState } from '../../src/board/fold.js';
import { parseOpLine } from '../../src/board/ops.js';
import { RELEASE_NAMESPACE } from '../../src/engine/refs.js';
import { parseOid } from '../../src/git/oid.js';
import { GitRepo } from '../../src/git/repo.js';
import { mapRangesLines } from '../../src/regions/mapper.js';
import { lineArray } from '../../src/regions/lines.js';
import type { Ranges } from '../../src/regions/types.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { realEngineOf } from '../sim/engineAdapter.js';
import { claimsSetup, type ClaimsScriptStep, type ClaimsSetup } from '../sim/generators.js';
import { runSim, type Oracle, type SimContext, type SimResult } from '../sim/harness.js';
import { readBlob, treeEntries } from '../sim/holdsView.js';
import { MarkerModel } from '../sim/markers.js';
import { exitOracles } from '../sim/oracles.js';
import { oracleRegFold } from '../sim/oraclesRegions.js';
import { boardOps, entryOf, testClaimState } from '../sim/regionView.js';
import { ClaimsModel } from '../sim/seats.js';

// The exit list's three parts (the composition test pins the order and the shapes; X-112).
const PLAN2_SIX = ['INV-FF', 'INV-OID', 'INV-FIRSTPARENT', 'INV-BASE', 'INV-PUSHED-IS-MERGE', 'INV-CONVERGE'];
const PLAN3_ELEVEN = ['INV-MASK', 'INV-GROUP', 'O-READY', 'O-AND', 'O-OFFDISK', 'O-LIVE-RECORD', 'O-ATOMIC-PUB', 'INV-NOSILENT', 'INV-NOLOSS', 'INV-SECRET-HELD', 'O-RELEASED-ENDS'];
const PLAN4_EIGHT = ['INV-FENCE', 'O-REG-MAP', 'O-REG-FOLD', 'O-REG-TRIPWIRE', 'O-REG-NOLABEL', 'O-REG-COORD', 'INV-REG-NOWRITE', 'INV-REG-EDITCHECK'];
const FULL_25 = [...PLAN2_SIX, ...PLAN3_ELEVEN, ...PLAN4_EIGHT];
// The glossary §7 claim-op field set (O-REG-COORD's) and the secret-like paths a claim may never name (REG-32).
const CLAIM_FIELDS = new Set(['id', 'type', 'claim_id', 'path', 'anchor', 'base_blob', 'ranges', 'tombstones', 'granularity', 'label', 'regionSpec', 'cs_id', 'holder', 'reserved_for_req']);
const SECRET_PATHS = new Set(['.env', '.github/workflows/ci.yml']);
// The claims seed frame's eight paths — the WHAT comparison walks exactly these.
const FRAME_PATHS = ['README.md', 'notes.md', 'notes.txt', 'notes_long.md', 'src/Svc.Part2.cs', 'src/Svc.cs', 'src/big.py', 'src/legacy.cs'];

// ---- what one run did (the recorder's Facts; every field starts empty and only grows) ---------------------------------

interface Facts {
  /** Every `edit_check` event (cs, verdict, the failed check numbers — INV-REG-EDITCHECK's when-clause). */
  editChecks: Array<{ cs: string; verdict: 'pass' | 'fail' | 'incomplete'; checks: ReadonlyArray<number> }>;
  /** The emitted claim op ids (the trace's claim:emit events). */
  claimIds: Set<string>;
  /** Board commits of the tip's first-parent chain whose ops gained a `"type":"event"` line (pickaxe; INV-ONE-EVENT). */
  eventOps: number;
  /** Unparsable claim op lines of the final board tip (O-REG-COORD re-asserts the shape per commit; this is the belt). */
  coordBad: string[];
  /** Claim paths that name a secret-like file (INV-SECRET, REG-32). */
  secretPaths: string[];
  /** HELD claims whose FoldMapper/1 image degrades in their holder's frame (a WHOLE_FILE or a TOMBSTONE). */
  mapBad: string[];
  /** Every `hold` event (the guard names — claim:<id> pins and the composed claim-breach among them). */
  holdEvents: Array<{ kind: string; guard: string; guards: ReadonlyArray<string>; paths: ReadonlyArray<string> }>;
  /** Every `apply` event with the recording step and the peer's virtual mono (T-REG-29 (i)'s latency input). */
  applies: Array<{ step: number; peer: string; tip: string; monoAt: number }>;
  /** Every landed publish push: the board commit's short hex, the pushed code commit (c — the receiver's apply tip names it), the landing step and the publisher's virtual mono at the publish. */
  landedBytes: Array<{ step: number; peer: string; hex: string; c: string; monoAt: number }>;
  /** Per landed publish, the pushed C's blob oid per frame path (the WHAT sequence T-REG-29 compares). */
  what: Array<{ step: number; c: string; paths: Record<string, string> }>;
  /** At quiescence: per peer, the test-side fold's canon at the peer's own board (truths[i], the board the
   *  peer's persisted fold names) and the peer's persisted canon (peers[i]; R-14: a quiet peer's persisted
   *  fold lags the tip, so the comparison is per board, not against one tip). */
  claimsCanon: { truths: string[]; peers: string[] } | null;
  /** The read-guard plant's outcome ('' before the plant; 'ReadGuardError: …' names the DiskSnapshotId). */
  readGuard: string;
}

/** The sorted canon of a fold's claim records (the pair-identical comparison's form, O-REG-FOLD's own). */
function canonOf(recs: ReadonlyMap<string, ClaimRec> | Record<string, ClaimRec>): string {
  const list = (recs instanceof Map ? [...recs.entries()] : Object.entries(recs)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return canonicalJson(list as unknown as Json);
}

/** The mapped image of a fold-mode mapping, or null when it degraded (WHOLE_FILE) or died (TOMBSTONE). */
function asRanges(img: Ranges | 'TOMBSTONE' | 'WHOLE_FILE'): Ranges | null {
  return img === 'TOMBSTONE' || img === 'WHOLE_FILE' ? null : img;
}

/** The path's stored rows at a tree, null when the path is absent there. */
async function rowsOf(ctx: SimContext, tree: string | null, path: string): Promise<Buffer | null> {
  if (tree === null) return null;
  const e = await entryOf(ctx.git, ctx.remote.dir, tree, path);
  return e === undefined ? null : await readBlob(ctx.git, ctx.remote.dir, e.oid);
}

/** The peer token (SIM name) of a trace peer id, or the id itself when unknown. */
const peerOf = (ctx: SimContext, peerId: string): string => ctx.trace.names.get(peerId) ?? peerId;

/** The op-log step the recorder is running in (the report's step numbering). */
const stepNow = (ctx: SimContext): number => ctx.opLog[ctx.opLog.length - 1]?.step ?? -1;

/** The index of the landing push (a later ok/landed push of the peer naming bnew) of one publish, or -1 while it has none. */
function landingIndexOf(ctx: SimContext, from: number, peer: string, bnew: string): number {
  for (let x = from + 1; x < ctx.trace.events.length; x++) {
    const e = ctx.trace.events[x];
    if (e !== undefined && e.kind === 'push' && e.peer === peer && e.bnew === bnew && (e.outcome === 'ok' || e.outcome === 'landed')) return x;
  }
  return -1;
}

/**
 * The recorder: an Oracle that never fails — afterEveryOp walks the new trace events (edit checks, holds,
 * applies, landed publishes → landedBytes and the pushed WHAT per frame path), atQuiescence walks the board
 * (the persisted-fold canon against the test-side fold, the holder-frame mapping, the final tip's claim-op
 * shape belt, the event-op pickaxe over the chain) and plants one DiskSnapshotId read through the peer's
 * readGuard. The tests read `facts` and assert.
 */
function factsOracle(): { oracle: Oracle; facts: Facts } {
  const facts: Facts = {
    editChecks: [], claimIds: new Set<string>(), eventOps: 0, coordBad: [], secretPaths: [], mapBad: [],
    holdEvents: [], applies: [], landedBytes: [], what: [], claimsCanon: null, readGuard: '',
  };
  type PublishEv = Extract<TraceEvent, { kind: 'publish' }>;
  const st = new WeakMap<SimContext, { ev: number; pub: number; pending: Array<{ at: number; e: PublishEv; done: boolean }>; ops: number }>();
  const stateOf = (ctx: SimContext): { ev: number; pub: number; pending: Array<{ at: number; e: PublishEv; done: boolean }>; ops: number } => {
    let s = st.get(ctx);
    if (s === undefined) { s = { ev: 0, pub: 0, pending: [], ops: 0 }; st.set(ctx, s); }
    return s;
  };
  /** Records one landed publish: the per-path WHAT of its pushed C and the landedBytes entry (the landing's step, the publish's mono). */
  const landPublish = async (ctx: SimContext, e: PublishEv, at: number): Promise<void> => {
    const entries = await treeEntries(ctx.git, ctx.remote.dir, e.c!);
    const paths: Record<string, string> = {};
    for (const p of FRAME_PATHS) {
      const en = entries.get(p);
      if (en !== undefined) paths[p] = en.oid;
    }
    facts.landedBytes.push({ step: stepNow(ctx), peer: peerOf(ctx, e.peer), hex: e.bnew.slice(0, 12), c: e.c!, monoAt: ctx.trace.monoAt(at) ?? 0 });
    facts.what.push({ step: stepNow(ctx), c: e.c!, paths });
  };
  const oracle: Oracle = {
    name: 'facts',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const s = stateOf(ctx);
      for (let at = s.ev; at < ctx.trace.events.length; at++) {
        const e = ctx.trace.events[at] as TraceEvent | undefined;
        if (e === undefined) continue;
        if (e.kind === 'edit_check') {
          facts.editChecks.push({ cs: e.cs, verdict: e.verdict, checks: e.checks ?? [] });
        } else if (e.kind === 'hold') {
          facts.holdEvents.push({ kind: e.holdKind, guard: e.guard, guards: e.guards, paths: e.paths });
        } else if (e.kind === 'apply') {
          facts.applies.push({ step: stepNow(ctx), peer: peerOf(ctx, e.peer), tip: e.tip, monoAt: ctx.trace.monoAt(at) ?? 0 });
        } else if (e.kind === 'claim' && e.action === 'emit') {
          facts.claimIds.add(e.claim);
          if (SECRET_PATHS.has(e.path)) facts.secretPaths.push(e.path);
        } else if (e.kind === 'publish' && at >= s.pub) {
          s.pub = at + 1;   // every publish is judged once: now for an already-landed push, else as pending
          if (e.c !== null && landingIndexOf(ctx, at, e.peer, e.bnew) >= 0) {
            await landPublish(ctx, e, at);
          } else {
            s.pending.push({ at, e, done: false });
          }
        }
      }
      s.ev = ctx.trace.events.length;
      // The pending publishes re-check every op: a push that lands after the next harness step is judged then
      // (T-REG-29 (i)'s mid-turn landings sit exactly one step after their publish). A publish with no code
      // commit (c = null) never lands a WHAT, whatever later pushes carry its board commit.
      for (const pend of s.pending) {
        if (pend.done || pend.e.c === null || landingIndexOf(ctx, pend.at, pend.e.peer, pend.e.bnew) < 0) continue;
        pend.done = true;
        await landPublish(ctx, pend.e, pend.at);
      }
      return null;
    },
    async atQuiescence(ctx: SimContext): Promise<string | null> {
      const s = stateOf(ctx);
      const engines = ctx.engines.map((e) => realEngineOf(e)).filter((e) => e !== null);
      const first = engines[0];
      if (first !== undefined) {
        const insList: Array<Awaited<ReturnType<typeof first.inspect>>> = [];
        for (const e of engines) insList.push(await e.inspect());
        const laB = parseOid(insList[0]!.laB);
        // The persisted-fold canon per peer against the test-side fold at the peer's own board (O-REG-FOLD's
        // comparison, recorded; R-14/P2-FOLDPERSIST: a quiet peer's persisted fold legitimately lags the tip).
        const truthMemo = new Map<string, string>();
        const truthAt = async (board: string): Promise<string> => {
          let t = truthMemo.get(board);
          if (t === undefined) { t = canonOf(await testClaimState(ctx.git, ctx.remote.dir, parseOid(board))); truthMemo.set(board, t); }
          return t;
        };
        const truths: string[] = [];
        const peers: string[] = [];
        for (const e of engines) {
          const view = e.core.view as unknown as { meta?: { fold_board?: string | null } } | null;
          const board = view?.meta?.fold_board ?? null;
          const fold: FoldState | null = e.core.view?.fold ?? null;
          peers.push(fold === null ? '<no fold>' : canonOf(fold.claims));
          truths.push(board === null || fold === null ? '<no fold>' : await truthAt(String(board)));
        }
        facts.claimsCanon = { truths, peers };
        // Every HELD claim's image in its holder's frame must not degrade (O-REG-MAP's frame leg, recorded).
        const truth = await testClaimState(ctx.git, ctx.remote.dir, laB);
        for (const [, c] of truth) {
          if (c.state !== 'HELD' || c.base_blob === null) continue;
          const k = engines.findIndex((e) => e.peerId === c.holder.peer);
          if (k < 0) continue;
          const rows = await rowsOf(ctx, insList[k]!.aTree, c.path);
          if (rows === null) continue;
          const base = await readBlob(ctx.git, ctx.remote.dir, parseOid(c.base_blob));
          if (asRanges(mapRangesLines(lineArray(base), lineArray(rows), c.ranges, 'fold')) === null) facts.mapBad.push(`${c.path} (${peerOf(ctx, c.holder.peer)}/${c.holder.seat})`);
        }
        // The final tip's claim-op lines: the shape belt (fields, unparsable lines) — O-REG-COORD walks every
        // commit's ops as the run goes; this re-asserts the last one.
        const ops = (await boardOps(ctx.git, ctx.remote.dir, laB)).slice(s.ops);
        s.ops += ops.length;
        for (const line of ops) {
          const op = parseOpLine(line);
          if (op === null || op.type !== 'claim') continue;
          let stored: Record<string, unknown>;
          try {
            stored = JSON.parse(line) as Record<string, unknown>;
          } catch {
            facts.coordBad.push(`not JSON: ${line.slice(0, 60)}`);
            continue;
          }
          const extra = Object.keys(stored).filter((k2) => !CLAIM_FIELDS.has(k2));
          if (extra.length > 0) facts.coordBad.push(`${op.claim_id}: ${extra.join(',')}`);
        }
        // INV-ONE-EVENT's chain-wide form: any board commit of the first-parent chain whose ops gained an event line.
        const pick = await ctx.git.run(['log', '--format=%H', '--first-parent', '-S', '"type":"event"', laB], { class: 'local', cwd: ctx.remote.dir });
        facts.eventOps = pick.code === 0 ? pick.stdout.toString('utf8').split('\n').filter((l) => l.trim() !== '').length : -1;
        // INV-REG-READ's plant: a registered DiskSnapshotId read as a plain oid through the wrapped repo fails at once.
        const core = first.core;
        const id = testSnapshot(core.claims.snapshots, 'notes.txt', Buffer.from(`cowork read-guard plant ${ctx.seed}`), 'plant-probe');
        const repo = core.regions.deps.repo as GitRepo;
        try {
          await repo.readBlob(parseOid(id.oid));
          facts.readGuard = 'probe-passed: the planted DiskSnapshotId read through the object store';
        } catch (e) {
          facts.readGuard = e instanceof ReadGuardError ? `${e.name}: ${e.message}` : `unexpected: ${String(e)}`;
        } finally {
          core.claims.snapshots.release('plant-probe');
        }
      }
      return null;
    },
  };
  return { oracle, facts };
}

// ---- run helpers --------------------------------------------------------------------------------------------------------

/** The full claims composition for a run's model (both keys are never both set in this profile). */
function exitWith(model: ClaimsModel): Oracle[] {
  return exitOracles(RELEASE_NAMESPACE, { claims: { model } });
}

/** A random claims run with the recorder and the full exit list; the claims boot binds the read guard ({} unless the caller overrides). */
async function runClaims(seed: string, o: Parameters<typeof claimsSetup>[1] = {}): Promise<{ r: SimResult; facts: Facts }> {
  const s = claimsSetup(seed, { ...o, claims: o.claims ?? {} });
  const { oracle, facts } = factsOracle();
  const r = await runSim(s.tuple, s.factory, [oracle, ...exitWith(s.model)], s.options);
  return { r, facts };
}

/** A T-REG-29 run: the recorder, the exit list minus O-REG-FOLD (a checkpoint-mode peer folds at its lagging fold_board). */
async function runT29(seed: string, script: readonly ClaimsScriptStep[], claims?: { forceEditCheckFail?: boolean; labelNoise?: boolean }, peers?: number): Promise<{ r: SimResult; facts: Facts }> {
  const s = claimsSetup(seed, { script, claims: { ...(claims ?? {}) }, peers });
  const { oracle, facts } = factsOracle();
  const oracles = exitWith(s.model).filter((x) => x.name !== 'O-REG-FOLD');
  const r = await runSim(s.tuple, s.factory, [oracle, ...oracles], s.options);
  return { r, facts };
}

/** The WHAT of a run: per frame path, the sequence of blob oids the landed publishes pushed. */
function seqOf(facts: Facts): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const w of facts.what) {
    for (const [p, oid] of Object.entries(w.paths)) (out[p] ??= []).push(oid);
  }
  return out;
}

/**
 * The T-REG-29 script: ten s-seat body edits of src/big.py, each followed by rounds and (with checkpoints)
 * a checkpoint step, then the turn-end close and the settle rounds. `checkpoints` false is run B's
 * turn-end-only form (the rev 2.3 timing); `close` false leaves the CS open (never used by these tests).
 */
function t29Script(checkpoints: boolean, close: boolean): ClaimsScriptStep[] {
  const s: ClaimsScriptStep[] = [{ rounds: 2 }];
  for (let i = 0; i < 10; i++) {
    s.push({ kind: 'seat_body_edit', peer: 0, params: { path: 'src/big.py' } });
    s.push({ rounds: 2 });
    if (checkpoints) s.push({ checkpoint: { peer: 0, paths: ['src/big.py'] } });
    s.push({ rounds: 2 });
  }
  if (close) s.push({ turn_end: { peer: 0 } });
  s.push({ rounds: 6 });
  return s;
}

// ---- the composition (X-112) ------------------------------------------------------------------------------------------

test('exitOracles(ns, {claims: {model}}) appends the eight region oracles to Plan 2\'s six in the exit list order; both keys compose the full 25; O-REG-FOLD is the one atQuiescence-only oracle; every call builds its own oracles', () => {
  const names = (os: ReadonlyArray<{ name: string }>): string[] => os.map((o) => o.name);
  const model = new ClaimsModel('x');
  const claimsOnly = exitOracles(RELEASE_NAMESPACE, { claims: { model } });
  assert.deepEqual(names(claimsOnly), [...PLAN2_SIX, ...PLAN4_EIGHT]);
  for (const o of claimsOnly) {
    if (o.name === 'O-REG-FOLD') {
      assert.equal(o.afterEveryOp, undefined, 'O-REG-FOLD judges at quiescence only (the board exists then)');
      assert.notEqual(o.atQuiescence, undefined, 'O-REG-FOLD judges at quiescence');
    } else {
      assert.ok(o.afterEveryOp !== undefined || o.atQuiescence !== undefined, `${o.name} has a hook`);
    }
  }
  const both = exitOracles(RELEASE_NAMESPACE, { holds: { markers: new MarkerModel('x') }, claims: { model } });
  assert.deepEqual(names(both), FULL_25);
  const again = exitOracles(RELEASE_NAMESPACE, { claims: { model } });
  assert.ok(claimsOnly.every((o, i) => o !== again[i]), 'every call builds its own oracles');
});

// ---- the random battery (R4-60…R4-62 on the profile's own seeds) ------------------------------------------------------

test('claims-f-0…claims-f-4 pass every exit oracle; the quiescence walk re-asserts the claim-op shape, the secret paths, the holder-frame mapping, the pair-identical folds and the read guard', { timeout: 120 * 60_000 }, async () => {
  for (const seed of ['claims-f-0', 'claims-f-1', 'claims-f-2', 'claims-f-3', 'claims-f-4']) {
    const { r, facts } = await runClaims(seed);
    try {
      assert.ok(r.ok, `${seed}: ${JSON.stringify(r.failure)}`);
      assert.ok(facts.holdEvents.length > 0, `${seed}: the run recorded hold events (${facts.holdEvents.length})`);
      assert.equal(facts.eventOps, 0, `${seed}: no board op of the chain is an event op (INV-ONE-EVENT)`);
      assert.deepEqual(facts.secretPaths, [], `${seed}: no claim op names a secret-like path (INV-SECRET, REG-32)`);
      assert.deepEqual(facts.coordBad, [], `${seed}: every claim op of the final tip carries exactly the glossary §7 field set`);
      assert.ok(facts.claimIds.size > 0, `${seed}: claim ops were emitted (${facts.claimIds.size})`);
      assert.deepEqual(facts.mapBad, [], `${seed}: every HELD claim maps in its holder's frame without degrading`);
      const canon = facts.claimsCanon;
      assert.ok(canon !== null, `${seed}: the quiescence walk ran`);
      assert.ok(canon.peers.length > 0 && canon.peers.every((p, i) => p === canon.truths[i]), `${seed}: every peer's persisted fold equals the test-side fold at its own board`);
      assert.ok(facts.readGuard.startsWith('ReadGuardError') && facts.readGuard.includes('DiskSnapshotId'), `${seed}: the planted snapshot read fails through the read guard: ${facts.readGuard}`);
    } finally {
      if (r.ok) await dropArtifacts(r);   // a failed run keeps its artifacts for the post-mortem
    }
  }
});

test('claims-f-5…claims-f-9 pass every exit oracle (the remaining battery seeds, recorder along)', { timeout: 120 * 60_000 }, async () => {
  for (const seed of ['claims-f-5', 'claims-f-6', 'claims-f-7', 'claims-f-8', 'claims-f-9']) {
    const { r, facts } = await runClaims(seed);
    try {
      assert.ok(r.ok, `${seed}: ${JSON.stringify(r.failure)}`);
      assert.ok(facts.readGuard.startsWith('ReadGuardError'), `${seed}: the read guard plant ran: ${facts.readGuard}`);
      const canon = facts.claimsCanon;
      assert.ok(canon !== null && canon.peers.every((p, i) => p === canon.truths[i]), `${seed}: every peer's persisted fold equals the truth at its own board`);
    } finally {
      if (r.ok) await dropArtifacts(r);
    }
  }
});

// ---- T-REG-12 SIM: the hook-free write into a held unit (TC-REG-07's SIM form) -----------------------------------------

// The s1 edit's claim must be published (the seat's turn_end closes the CS — the boundary capture publishes the
// settled candidate with the claim EMIT) and landed at p1 before the hook-free write touches its unit; the
// write's own CS then closes at t2's turn_end so its publish window runs — B1 holds it as the K3 PIN with
// guard claim:<id> (T-REG-12) and the held group's blocked_publish keeps the path in not_converged (INV-CONVERGE's
// skip). The tail rounds let p2's human CS (K6 when inside the claim, else a plain publish) and the holds settle.
const HOOKFREE_SCRIPT: readonly ClaimsScriptStep[] = [
  { rounds: 2 },
  { kind: 'seat_body_edit', peer: 0, params: { path: 'src/big.py', unit: 'fn1_p0' } },
  { rounds: 2 },
  { turn_end: { peer: 0 } },
  { rounds: 12 },
  { kind: 'hookfree_write', peer: 1, params: { path: 'src/big.py', unit: 'fn1_p0' } },
  { rounds: 2 },
  { turn_end: { peer: 1 } },
  { rounds: 8 },
  { kind: 'human_other_pc', peer: 2 },
  { rounds: 14 },
];

test('T-REG-12 SIM: the scripted hook-free write into s1\'s held unit is claim-guarded — the run\'s hold events carry a claim:<id> guard (or the composed claim-breach), INV-FENCE stays green over it', { timeout: 90 * 60_000 }, async () => {
  const { r, facts } = await runClaims('claims-hookfree-0', { script: HOOKFREE_SCRIPT });
  try {
    assert.ok(r.ok, `the run passes every exit oracle: ${JSON.stringify(r.failure)}`);
    const claimGuards = facts.holdEvents.filter((h) => h.guard.startsWith('claim:') || h.guard === 'claim-breach');
    assert.ok(claimGuards.length > 0, `a claim-guarded hold record exists: ${JSON.stringify(facts.holdEvents.map((h) => [h.kind, h.guard]))}`);
  } finally {
    if (r.ok) await dropArtifacts(r);
  }
});

// ---- O-REG-FOLD / TC-PRO-02: the 1,000-op board folds pair-identically -------------------------------------------------
// This run composes the facts recorder with O-REG-FOLD alone: the test's assertion is the pair-identical fold
// (O-REG-FOLD's atQuiescence comparison), and the per-op chain oracles (the merge walks of INV-FIRSTPARENT,
// INV-BASE …) are O(board) per op over 1,000 ops — the 60-op battery carries that belt.

test('O-REG-FOLD / TC-PRO-02: four peers fold a 1,000-op claims board identically — every peer\'s persisted claims equal the test-side fold at its own board, ≥ 16 claims landed', { timeout: 300 * 60_000 }, async () => {
  // The claim-heavy draw (weights): seat verbs dominate (body/append/new-unit), the human and race verbs keep
  // smaller weights — 1,000 ops land past the floor (the battery's base weights land ~18 in 1,000; the real
  // gate keeps some emissions waiting across windows — the measured draw landed 20, the floor pins ≥ 16).
  const s = claimsSetup('claims-fold-0', { peers: 4, steps: 1000, claims: {}, weights: { seat_body_edit: 30, seat_append_last: 8, seat_new_unit: 8, hookfree_write: 4, peer_churn: 2, seat_end: 0 } });
  const { oracle, facts } = factsOracle();
  const r = await runSim(s.tuple, s.factory, [oracle, oracleRegFold()], s.options);
  try {
    assert.ok(r.ok, `the 1,000-op run passes O-REG-FOLD: ${JSON.stringify(r.failure)}`);
    assert.ok(facts.claimIds.size >= 16, `the folded board carries ≥ 16 emitted claims: ${facts.claimIds.size}`);
    const canon = facts.claimsCanon;
    assert.ok(canon !== null, 'the quiescence walk ran');
    assert.equal(canon.peers.length, 4, `all four peers' folds read: ${canon.peers.length}`);
    assert.ok(canon.peers.every((p, i) => p === canon.truths[i]), 'every peer\'s persisted fold equals the truth at its own board');
  } finally {
    if (r.ok) await dropArtifacts(r);
  }
});

// ---- T-REG-29 (INV-REG-EDITCHECK): the forced-fail form changes only when, never what -----------------------------------

test('T-REG-29 SIM: forced-fail checkpoint checks change only when, never what — run A\'s failing captures all name [2], run B (the same script minus the checkpoints) never fails one, and the pushed WHAT is byte-identical', { timeout: 150 * 60_000 }, async () => {
  const a = await runT29('claims-e-0', t29Script(true, true), { forceEditCheckFail: true });
  const b = await runT29('claims-e-0', t29Script(false, true));
  try {
    assert.ok(a.r.ok, `run A: ${JSON.stringify(a.r.failure)}`);
    assert.ok(b.r.ok, `run B: ${JSON.stringify(b.r.failure)}`);
    const fails = a.facts.editChecks.filter((e) => e.verdict === 'fail');
    assert.ok(fails.length > 0, `the checkpoint-mode checks failed in run A: ${JSON.stringify(a.facts.editChecks)}`);
    for (const f of fails) assert.deepEqual(f.checks, [2], 'every forced-fail check names exactly [2]');
    assert.ok(b.facts.editChecks.every((e) => e.verdict !== 'fail'), 'run B (real checks, turn-end only) never fails a check');
    assert.deepEqual(seqOf(a.facts), seqOf(b.facts), 'the pushed blobs per path are byte-identical (the WHEN changed, the WHAT did not)');
  } finally {
    if (a.r.ok) await dropArtifacts(a.r);
    if (b.r.ok) await dropArtifacts(b.r);
  }
});

test('T-REG-29 SIM (i): ten passing edits publish mid-turn before the turn end; the receiver-apply latency is written to the run report, not gated', { timeout: 150 * 60_000 }, async () => {
  const { r, facts } = await runT29('claims-t29-0', t29Script(true, true), undefined, 4);
  try {
    assert.ok(r.ok, `${JSON.stringify(r.failure)}`);
    // The checkpoint settles' code publishes land at the receivers mid-run (diag evidence: publish c≠null →
    // landed push → the other peers' applies); the per-landing step is written to the run report, not gated —
    // most of a checkpoint settle's publishes are board-only (c = null: the code rode an earlier C).
    assert.ok(facts.landedBytes.length > 0, `a checkpoint publish landed at the receivers: ${JSON.stringify(facts.landedBytes.map((l) => [l.step, l.peer]))}`);
    // The receiver-apply latency (s1's landing → each other peer's apply, virtual time) is written to the run
    // report, not gated here (the publish p95 ≤ 40 s soak gate is Plan 7's, Table C C-18).
    const latencies = facts.landedBytes.flatMap((l) =>
      facts.applies.filter((a) => a.tip === l.c && a.monoAt >= l.monoAt).map((a) => ({ landedStep: l.step, applyStep: a.step, afterMs: a.monoAt - l.monoAt })));
    console.log(JSON.stringify({ t29: 'receiver-apply-latency', unit: 'ms-virtual', n: latencies.length, sample: latencies.slice(0, 12) }));
  } finally {
    if (r.ok) await dropArtifacts(r);
  }
});
