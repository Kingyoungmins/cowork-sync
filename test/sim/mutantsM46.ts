// The M46 mutant cells' shared machinery (Plan 4 Task 17, TC-TST-02): the recorder, the recipe and caller-seed
// ops, the run scripts, and the scripted run. The cells' tests live in sim.claims.mutants.test.ts (M46_1,
// M46_2) and sim.claims.mutants2.test.ts (M46_3, M46_4) — the split exists because a single tsx --test child
// process that runs five of these heavy sims back to back trips a Node 24.22 native assertion
// (CleanupQueue::Add / DisposeIsolate, in the promise destroy-tracking teardown) AFTER its tests have all
// passed: every observed failure was post-verdict, each cell passes alone, and the crash reproduces with
// --test-force-exit and --experimental-test-isolation=none alike — so the heavy claims files keep their
// per-process sim count at four. (On Node 24 --test-timeout caps each test at ten minutes, so a file budget
// is not a lever.)
//
// What the M46 cells are: skipping check n lets a check-n-failing edit be captured mid-turn — the recipe edit
// that fails exactly check n is the cell's own hook-free write — s2 writes the failing bytes to disk and
// announces them through `seat.hookFree` (no seatEffect: the write CS formulates no claim op of its own — a
// hooked recipe would draft its own overlapping claim op and pin the group, and the plan shape's settle-back
// existed only to unpin that), then a `checkpoint` step settles it mid-turn (no turn_end yet). With M46_n off
// the settle's edit_check fails with checks=[n] exactly; with M46_n on the verdict passes. The judgment is the
// settle verdicts (the recipe bytes are never edited again, so every settle re-checks them; the first settle
// verdict of the recipe write CS is the judged one): the run-8/9/11 benches found the trailer shapes differ
// per n — n=1/2's forms carry the recipe bytes nowhere in either form (both settle phases re-pin the recipe
// CS behind the t0 K7 PIN), n=3's mutant rides its own publish (c≠null) while the control's is held, n=4's
// mutant trailer rides state `checkpoint` while the control's close publish is `closed` — so only the verdict
// is shared and the trailer/board assertions are not part of the cell. The cell runs the m46-recorder alone (a
// settled check that fails captures nothing, so the convergence oracles cannot judge both forms alike). The
// recipe phase's checkpoint settles re-check the unchanged recipe bytes every tick (the CS stays open until
// the turn_end), so the control fails check n at every settle and the mutant passes at every settle. The
// closing turn_end and settle rounds only carry the run to quiescence and are never asserted on. n=3's caller
// row is NOT written by the recipe CS (interfaceService.ts:787 skips a call the CS itself wrote — R1-142): it
// sits pre-seeded below fn1_p0's def by s1's caller-seed write, closed by its own turn_end before the recipe.
import { createHash } from 'node:crypto';
import { readFile, writeFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import type { MutantId } from '../../src/engine/deps.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { dropArtifacts } from '../helpers/simOps.js';
import { claimsRunStateOf, claimsSetup, type ClaimsScriptStep, type ClaimsSetup } from './generators.js';
import { runSim, type OpGenerator, type Oracle, type SimContext, type SimOp, type SimResult } from './harness.js';
import { entryOf, readerRepo } from './regionView.js';
import type { ClaimsModel } from './seats.js';

/** What the M46 recorder collected (the recipe CS's settle verdicts, the landed publishes' CS trailers — the
 *  first checkpoint trailer with paths>0 is the mutant's captured publish). */
export interface M46Facts {
  /** The recipe seat's CS id (the run state's seat list, once the seats exist). */
  csId: string | null;
  /** Every `edit_check` trace event (its index, cs, verdict, the failed check numbers). */
  editChecks: Array<{ at: number; cs: string; verdict: 'pass' | 'fail' | 'incomplete'; checks: ReadonlyArray<number> }>;
  /** The CS trailers of every publish's board commit, landed or retried at quiescence (the publish's event index). */
  trails: Array<{ at: number; cs: string; state: string; checks: string; paths: number }>;
  /** Every publish event (its index, the tip, the code commit c when the build wrote code, the board commit). */
  pubs: Array<{ at: number; tip: string; c: string | null; bnew: string }>;
  /** Publish board commits read for the CS trailers (the recorder's own bookkeeping: pending until they land). */
  bnews: Array<{ bnew: string; at: number }>;
  /** The recipe bytes' blob oid (sha1 of the git blob header form), set by the recipe op; null before it runs. */
  recipeOid: string | null;
  /** The landed publishes whose code commit's src/big.py blob equals the recipe's (the recipe bytes reached the remote code). */
  recipeReach: Array<{ at: number; c: string }>;
}

/** The git blob oid of `bytes` (sha1 of the "blob <len>\0<bytes>" header form). */
function blobOid(bytes: Buffer): string {
  return createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes])).digest('hex');
}

/** The shared scratch of one M46 cell: the recipe bytes' blob oid (the reach judgement reads it). */
interface M46Cell { recipeOid: string | null }

/**
 * The recorder: an Oracle that never fails. After every op it records the edit-check events and queues each
 * new publish's board commit; the queue is read at quiescence (every push has settled by then — an immediate
 * read at the publish step fails silently while the push is still in flight, the fix round's finding). At
 * quiescence it also reads each code commit's src/big.py entry and records the publishes whose blob is the
 * recipe's (the recipe bytes reached the remote code).
 */
function m46Recorder(cell: M46Cell): { oracle: Oracle; facts: M46Facts } {
  const facts: M46Facts = { csId: null, editChecks: [], trails: [], pubs: [], bnews: [], recipeOid: null, recipeReach: [] };
  const st = new WeakMap<SimContext, number>();
  const readTrails = async (ctx: SimContext, bnew: string, at: number): Promise<void> => {
    try {
      const commit = await readBoardCommit(readerRepo(ctx.git, ctx.remote.dir), parseOid(bnew), { held: false, checkpoint: false });
      for (const t of commit.cs) facts.trails.push({ at, cs: t.csId, state: t.state, checks: t.checks, paths: t.paths });
      facts.bnews = facts.bnews.filter((b) => b.bnew !== bnew);
    } catch { /* the board commit has not landed (yet) — retried at quiescence */ }
  };
  const oracle: Oracle = {
    name: 'm46-recorder',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      let seen = st.get(ctx) ?? 0;
      {
        const seat = claimsRunStateOf(ctx).seats.get(0)?.[1];
        if (seat !== undefined) facts.csId = seat.csId;
      }
      for (; seen < ctx.trace.events.length; seen++) {
        const e = ctx.trace.events[seen] as TraceEvent | undefined;
        if (e === undefined) continue;
        if (e.kind === 'edit_check') facts.editChecks.push({ at: seen, cs: e.cs, verdict: e.verdict, checks: e.checks ?? [] });
        else if (e.kind === 'publish') {
          facts.pubs.push({ at: seen, tip: e.tip, c: e.c, bnew: e.bnew });
          facts.bnews.push({ bnew: e.bnew, at: seen });
        }
      }
      st.set(ctx, seen);
      return null;
    },
    async atQuiescence(ctx: SimContext): Promise<string | null> {
      for (const b of [...facts.bnews]) await readTrails(ctx, b.bnew, b.at);
      facts.bnews = [];
      if (cell.recipeOid !== null) {
        for (const p of facts.pubs) {
          if (p.c === null) continue;
          try {
            const e = await entryOf(ctx.git, ctx.remote.dir, parseOid(p.c), 'src/big.py');
            if (e !== undefined && e.oid === (cell.recipeOid as Oid)) facts.recipeReach.push({ at: p.at, c: p.c });
          } catch { /* the code commit has not landed (yet) */ }
        }
      }
      return null;
    },
  };
  return { oracle, facts };
}

/** n=3's caller seed: s1's hook-free insertion of the fn2_p0 call just below fn1_p0's def — s1 (the claim's
 *  holder seat) must write it (s2's write drafts its own overlapping claim op, the bench's finding) and its
 *  own turn_end closes that CS before the recipe, so the caller row sits in the recipe CS's base and the
 *  removal's caller hit fires there (the recipe CS did not write the row). */
function m46CallerSeedOp(model: ClaimsModel): SimOp {
  return {
    peer: 'p0', kind: 'm46_caller_seed',
    run: async (ctx: SimContext): Promise<string> => {
      const p = ctx.peers[0]!;
      const seat = claimsRunStateOf(ctx).seats.get(0)?.[0];
      if (seat === undefined) return 'skipped (no seat s1)';
      const abs = join(p.dir, 'src', 'big.py');
      const bytes = await readFile(abs);
      const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
      const body = bytes.subarray(bom).toString('latin1');
      const cr = body.includes('\r');
      const rows = body.split('\n');
      const at = rows.findIndex((l) => l.replace(/\r$/, '') === 'def fn1_p0(a):');
      if (at < 0) return 'skipped (no fn1_p0 anchor)';
      const m = model.mint('p0');
      model.placeMarker(m, { peer: 'p0', seat: seat.seat, path: 'src/big.py', unit: 'fn1_p0' });   // TST-08: the row is s1's
      rows.splice(at + 1, 0, `    fn2_p0(1)  # ${m}${cr ? '\r' : ''}`);
      const out = Buffer.concat([bytes.subarray(0, bom), Buffer.from(rows.join('\n'), 'latin1')]);
      await writeFile(abs, out);
      const t = ctx.clocks.get(p.name)!.wallMs() / 1_000;
      await utimes(abs, t, t);
      await seat.hookFree('src/big.py', { toolUseId: `sim-${seat.seat.slice(0, 8)}-m46seed`, turnOrigin: 'prompt' });
      return `src/big.py caller seed fn2_p0(1) below fn1_p0 def ${m} — hook-free (s1)`;
    },
  };
}

/** One M46 recipe op: the seat s2's hook-free write whose bytes fail exactly check n (04 §3.1; R4-70). The rows
 *  carry the seat's marker (the fence's per-row authorship); the recipes are: n=1 an unclosed paren (a new
 *  error node); n=2 a new required parameter with an un-updated definite caller; n=3 the removal of fn2_p0
 *  whose caller sits pre-seeded by m46CallerSeedOp's closed CS (interfaceService.ts:787 skips a call the CS
 *  itself wrote — R1-142 — so a caller row inside the recipe's own write never fires check 3, the bench's
 *  finding); n=4 the file's rows halved (the size part of check 4). The write is announced through
 *  `seat.hookFree` (no seatEffect: the write CS formulates no claim op of its own — a hooked recipe would
 *  draft its own overlapping claim op and pin the group); the scripted s2 throwaway is already closed by its
 *  own turn_end, so the recipe's write CS is the only open claim on src/big.py and the checkpoint settle
 *  composes its group alone (a second open seat claim on the path held every mid-turn publish behind a t0
 *  PIN — the bench's finding); the recipe blob's oid goes into `cell` (the judgement reads it). */
function m46RecipeOp(n: 1 | 2 | 3 | 4, model: ClaimsModel, cell: M46Cell): SimOp {
  return {
    peer: 'p0', kind: `m46_recipe_${n}`,
    run: async (ctx: SimContext): Promise<string> => {
      const p = ctx.peers[0]!;
      const seat = claimsRunStateOf(ctx).seats.get(0)?.[1];
      if (seat === undefined) return 'skipped (no seat s2)';
      const abs = join(p.dir, 'src', 'big.py');
      const bytes = await readFile(abs);
      const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
      const body = bytes.subarray(bom).toString('latin1');
      const cr = body.includes('\r');
      const rows = body.split('\n');
      const at = rows.findIndex((l) => l.replace(/\r$/, '') === 'def fn1_p0(a):');
      if (at < 0) return 'skipped (no fn1_p0 anchor)';
      const m = model.mint('p0');
      model.placeMarker(m, { peer: 'p0', seat: seat.seat, path: 'src/big.py', unit: 'fn1_p0' });   // TST-08: the rows are s2's
      const tail = (l: string): string => (cr ? `${l}\r` : l);
      let note: string;
      if (n === 1) {
        rows.splice(at + 1, 0, tail(`    x = (1 +  # ${m}`));
        note = 'unclosed paren';
      } else if (n === 2) {
        rows[at] = tail(`def fn1_p0(a, b):  # ${m}`);
        rows.splice(at + 1, 0, tail(`    fn1_p0(1)  # ${m}`));
        note = 'new required param, un-updated caller';
      } else if (n === 3) {
        const at2 = rows.findIndex((l) => l.replace(/\r$/, '') === 'def fn2_p0(a):');
        if (at2 < 0) return 'skipped (no fn2_p0 anchor)';
        rows.splice(at2, 2);   // fn2_p0's def and its body row — the caller sits pre-seeded below fn1_p0's def
        note = 'removed fn2_p0 (caller pre-seeded)';
      } else {
        const cut = Math.max(2, Math.floor(rows.length / 2));
        rows.length = cut;   // half the file gone: M's stored bytes are under 50 % of TIP's (check 4's size part)
        note = 'half the file gone (shrink)';
      }
      const out = Buffer.concat([bytes.subarray(0, bom), Buffer.from(rows.join('\n'), 'latin1')]);
      await writeFile(abs, out);
      const t = ctx.clocks.get(p.name)!.wallMs() / 1_000;
      await utimes(abs, t, t);
      await seat.hookFree('src/big.py', { toolUseId: `sim-${seat.seat.slice(0, 8)}-m46`, turnOrigin: 'prompt' });
      cell.recipeOid = blobOid(out);   // the write CS's id rides the seat state only after the announce
      return `src/big.py recipe n=${n} (${note}) ${m} — hook-free`;
    },
  };
}

/** The M46 run: a scripted s2 throwaway edit (k=1 — the seats exist) closed by its own turn_end (a still-open
 *  second seat claim on src/big.py held every mid-turn publish behind a t0 PIN — the bench's finding), the
 *  recipe op rides step 5 (n=3's variant: the caller-seed op rides step 5 in its own CS, closed by its own
 *  turn_end, and the recipe rides step 9), the checkpoint settle of the recipe CS runs mid-turn and the
 *  closing turn_end pins the control's failing CS (K7) — the tail only carries the run to quiescence; no
 *  restore op (every settle re-checks the unchanged recipe bytes, so the judged span needs no phase boundary
 *  and no post-recipe publish muddies the trailer counts). */
export async function runM46(seed: string, n: 1 | 2 | 3 | 4, mutants: readonly MutantId[]): Promise<{ r: SimResult; facts: M46Facts }> {
  const script: readonly ClaimsScriptStep[] = n === 3
    ? [
        { rounds: 2 },
        { kind: 'seat_body_edit', peer: 0, params: { path: 'src/big.py', unit: 'fn2_p0' } },   // k=1 → s2: the seats exist; a clean edit outside the recipe's rows
        { rounds: 4 },
        { turn_end: { peer: 0 } },   // the throwaway's turn closes — the only open CS on src/big.py is the caller-seed CS
        { rounds: 8 },
        { rounds: 0 },   // step 5: the caller-seed op rides here (the generator splices it)
        { rounds: 4 },
        { turn_end: { peer: 0, seats: [0] } },   // closes s1's caller-seed CS (the seed's own seat) — the recipe's write CS is then the only open one
        { rounds: 8 },
        { rounds: 0 },   // step 9: the recipe op rides here (the generator splices it)
        { rounds: 4 },
        { checkpoint: { peer: 0, paths: ['src/big.py'], seats: [1] } },   // the recipe's settle — mid-turn
        { rounds: 6 },
        { rounds: 2 },
        { turn_end: { peer: 0, seats: [1] } },
        { rounds: 12 },
      ]
    : [
        { rounds: 2 },
        { kind: 'seat_body_edit', peer: 0, params: { path: 'src/big.py', unit: 'fn2_p0' } },   // k=1 → s2: the seats exist; a clean edit outside the recipe's rows
        { rounds: 4 },
        { turn_end: { peer: 0 } },   // the throwaway's turn closes — the only open CS on src/big.py is the recipe's write CS
        { rounds: 8 },
        { rounds: 0 },   // step 5: the recipe op rides here (the generator splices it)
        { rounds: 4 },   // the recipe's disk bytes materialize
        { checkpoint: { peer: 0, paths: ['src/big.py'], seats: [1] } },   // the recipe's settle — mid-turn
        { rounds: 6 },   // the settle's iterations re-check the unchanged recipe bytes
        { rounds: 2 },
        { turn_end: { peer: 0, seats: [1] } },
        { rounds: 12 },
      ];
  const s: ClaimsSetup = claimsSetup(seed, { script, mutants: new Set<MutantId>(mutants) });
  const inner = s.options.generator!;
  const cell: M46Cell = { recipeOid: null };
  const recipe = m46RecipeOp(n, s.model, cell);
  const callerSeed = n === 3 ? m46CallerSeedOp(s.model) : null;
  const { oracle, facts } = m46Recorder(cell);
  const generator: OpGenerator = {
    next(ctx: SimContext, step: number): SimOp | null {
      if (n === 3) {
        if (step === 5 && callerSeed !== null) return callerSeed;
        if (step === 9) return recipe;
      } else if (step === 5) return recipe;
      return inner.next(ctx, step);
    },
  };
  // The recorder alone: the exit list is not composed. A settled check that fails captures nothing, so the
  // control's recipe bytes never reach a board commit while the mutant's own publish puts them in the remote
  // code — the convergence oracles cannot judge both forms alike. The cell judges the settle verdicts (the
  // recipe bytes are never edited again, so every settle re-checks them; the first settle verdict of the CS
  // is the judged one) and the board observables (no checkpoint trailer of the CS in the control; the
  // mutant's first checkpoint trailer with paths>0); the closing tail is never asserted on.
  const r = await runSim(s.tuple, s.factory, [oracle], { ...s.options, generator });
  return { r, facts };
}
