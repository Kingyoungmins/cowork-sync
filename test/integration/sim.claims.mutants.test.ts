// The claims profile's mutant tests (Plan 4 Task 17, TC-TST-02; 11-testing §3.9; R4-62, R4-70): every cell runs
// the scripted form twice — mutant on and mutant off, the same seed and script — the mutant-off run as the
// control. The expected oracle sits first in the exit list (the harness judges in list order, so it wins the
// tie at the step that carries both the gate and the publish events).
// This file carries M21 and M22. The M46 cells live in sim.claims.mutants2.test.ts (M46_1, M46_2) and
// sim.claims.mutants3.test.ts (M46_3, M46_4), with their shared machinery in ../sim/mutantsM46.ts. The split
// keeps each tsx --test child process at four heavy sims: five in one process trip a Node 24.22 native
// assertion (CleanupQueue::Add / DisposeIsolate, the promise destroy-tracking teardown) AFTER the tests have
// all passed — every cell passes alone, the assertion failure is post-verdict, and no runner flag
// (--test-force-exit, --experimental-test-isolation=none) avoids it, so the per-process sim count is the only
// lever (see ../sim/mutantsM46.ts for the M46 cells' own shape notes).
// - M21 (`isForeign` per PC, gate.ts): the cell's form is the plan's (s1 claims fn1_p0, s2 — the same peer's
//   other seat — hook-free writes inside it, T-REG-12's shape): s2's throwaway keeps the seat rotation on s1
//   for the claim edit (seatFor's h.k % live.length), the claim's turn_end lands it, then the cell's own
//   hook-free write — an insertion just below the `def fn1_p0(a):` row with a fresh s2 marker (the generic
//   `hookfree_write` verb appends at the unit's tail: past the claim's image the mapped touch degrades to a
//   boundary test and its rewritten tail line still carries the holder's earlier marker, so the fence's
//   changed-row judgement sees neither the seat nor the row — the inside insert fixes both), announced through
//   `seat.hookFree` (no seatEffect: the write CS formulates no claim op of its own). s2's turn_end closes its
//   write CS so the publish window runs: with M21 the s2 row is not foreign and the CS publishes → INV-FENCE
//   fails naming the s2 row in s1's claim; with M21 off the gate holds the CS at B1 (the K3 PIN guard
//   claim:<id>, whose blocked_publish survives the turn end, T-REG-12's shape) and nothing publishes.
// - M22 (the gate maps the claim by label, view.ts mapByLabel): the plan cell's own shape (T-REG-04 (ii)) —
//   s2's seat edit drafts the claim (label fn1_p1 over the old rows), the HUMAN rename (script index 2,
//   spliced; opHuman's form — no claim op, no hook) replaces the def row fn1_p1 → fn1r4_p1 on the holder
//   peer's disk with no signal and the draft's image maps 1:1 onto the renamed rows, and the turn's turn_end
//   pushes BOTH in one window (the benches: an already-landed record re-shields its renamed rows through
//   MASK — the rename rides a content-identical push — and a rename without an open turn is absorbed by the
//   next turn_end's boot snapshot; only the draft+rename one-push shape puts the rename in the code commit).
//   The requester edit rides script index 8, mid-turn: p0's seat s2 first opens the peer's turn on fn5_p1
//   [28,30] (the LAST unit — an fn5_p0 claim at [13,15] touches the insert's boundary hunk and blocks the
//   human group in the mutant too; the seat edit's pull lands the rename on p0's disk, the frame's own pull),
//   then the HUMAN p0 inserts one row below the renamed def row (no seat, no claim op, no signal — a seat's
//   write formulates its own claim op whose draft precheck maps by CONTENT and blocks the write in BOTH
//   forms; a write with no open turn is clobbered by the turn_end BOOT's pull) and the `checkpoint` settle
//   captures the CS state: with M22 off the settle gate's content map finds the insert inside the holder's
//   claim and holds the CS (insert-inside, the K3 PIN); with M22 on the label map finds no fn1_p1 unit in
//   R's post table, the touch is unseen and the compose publishes → O-REG-NOLABEL names the unnamed HELD
//   claim (the verified kill; the fence would follow at the publish).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import type { MutantId } from '../../src/engine/deps.js';
import { RELEASE_NAMESPACE } from '../../src/engine/refs.js';
import { dropArtifacts } from '../helpers/simOps.js';
import { claimsRunStateOf, claimsSetup, type ClaimsScriptStep } from '../sim/generators.js';
import { runSim, type Oracle, type SimContext, type SimOp, type SimResult } from '../sim/harness.js';
import { exitOracles } from '../sim/oracles.js';
import type { ClaimsModel } from '../sim/seats.js';

/** The full claims composition for a run's model (X-112), optionally minus O-REG-FOLD (the checkpoint-mode runs). */
function oraclesFor(model: ClaimsModel, noFold: boolean): Oracle[] {
  const all = exitOracles(RELEASE_NAMESPACE, { claims: { model } });
  return noFold ? all.filter((o) => o.name !== 'O-REG-FOLD') : all;
}

// ---- M21: isForeign per PC (the same peer's seat is foreign to its own claim) -------------------------------------------

// Verb ops consume the shared op counter (h.k is pre-incremented, seatFor takes live[h.k % live.length]): k=1 →
// s2's throwaway on fn2_p0, k=2 → s1's claim edit on fn1_p0; the turn_end closes both CSs and lands the claim
// (the publish EMITs it). The cell's own hook-free write rides step 6 (the generator splices it): an insertion
// just below the `def fn1_p0(a):` row with a fresh s2 marker — the generic `hookfree_write` verb appends at the
// unit's tail, where the mapped touch degrades to a boundary test and its rewritten tail line still carries the
// holder's earlier marker (the first-markers-wins row judgement), so the cell uses its own inside insert — and
// it is announced through `seat.hookFree` (no seatEffect: the write CS formulates no claim op of its own,
// nothing overlaps s1's claim). The op never touches h.k, so s2's turn_end (seats [1]) closes its write CS and
// the publish window runs: with M21 the s2 row is not foreign and the publish lands (INV-FENCE judges it), with
// M21 off the gate holds it.
const M21_SCRIPT: readonly ClaimsScriptStep[] = [
  { rounds: 2 },
  { kind: 'seat_body_edit', peer: 0, params: { path: 'src/big.py', unit: 'fn2_p0' } },
  { kind: 'seat_body_edit', peer: 0, params: { path: 'src/big.py', unit: 'fn1_p0' } },
  { rounds: 4 },
  { turn_end: { peer: 0 } },
  { rounds: 12 },
  { rounds: 0 },   // step 6: the hook-free write op rides here (the generator splices it)
  { rounds: 2 },
  { turn_end: { peer: 0, seats: [1] } },
  { rounds: 12 },
];

/** The M21 cell's hook-free write: s2's insertion just below the def row of fn1_p0 (inside the claim's image)
 *  with a fresh s2 marker, announced through `seat.hookFree` — the disk write lands first, the signal after. */
function m21WriteOp(model: ClaimsModel): SimOp {
  return {
    peer: 'p0', kind: 'm21_hookfree_insert',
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
      model.placeMarker(m, { peer: 'p0', seat: seat.seat, path: 'src/big.py', unit: 'fn1_p0' });   // TST-08: the row is s2's
      rows.splice(at + 1, 0, `    return 0  # ${m}${cr ? '\r' : ''}`);
      const out = Buffer.concat([bytes.subarray(0, bom), Buffer.from(rows.join('\n'), 'latin1')]);
      await writeFile(abs, out);
      const t = ctx.clocks.get(p.name)!.wallMs() / 1_000;
      await utimes(abs, t, t);
      await seat.hookFree('src/big.py', { toolUseId: `sim-${seat.seat.slice(0, 8)}-m21`, turnOrigin: 'prompt' });
      return `src/big.py m21 hook-free insert below fn1_p0 def ${m}`;
    },
  };
}

test('M21 fails INV-FENCE: s2\'s hook-free row inside s1\'s claim publishes (per-PC foreignness); the control holds the CS at B1', { timeout: 90 * 60_000 }, async () => {
  const run = async (mutants: readonly MutantId[]): Promise<SimResult> => {
    const s = claimsSetup('claims-m21-0', { script: M21_SCRIPT, mutants: new Set<MutantId>(mutants) });
    const inner = s.options.generator!;
    const write = m21WriteOp(s.model);
    return runSim(s.tuple, s.factory, oraclesFor(s.model, false), {
      ...s.options,
      generator: { next: (ctx: SimContext, step: number) => (step === 6 ? write : inner.next(ctx, step)) },
    });
  };
  const on = await run(['M21']);
  const off = await run([]);
  try {
    assert.ok(!on.ok, 'the mutant run fails an oracle');
    assert.equal(on.failure!.oracle, 'INV-FENCE', `the failing oracle is INV-FENCE: ${JSON.stringify(on.failure)}`);
    assert.match(
      on.failure!.message,
      /on src\/big\.py: the changed rows .+ are not the holder's/,
      `INV-FENCE names the row and the claim: ${on.failure!.message}`,
    );
    assert.ok(off.ok, `the control passes every oracle: ${JSON.stringify(off.failure)}`);
  } finally {
    if (off.ok) await dropArtifacts(off);
  }
});

// ---- M22: the gate maps the claim by label (a rename behind the preserved label goes unseen) -----------------------------

// The plan cell's own shape (T-REG-04 (ii)): the claim is a DRAFT when the rename rides — s2's seat edit
// drafts the claim (label fn1_p1 over the old rows), the HUMAN rename op (script index 2, the generator
// splices it) replaces the def row on the holder peer's disk with no signal (opHuman's form — no claim op,
// no hook; the def row is replaced, no row inserted: the draft's image maps 1:1 onto the renamed rows), and
// the turn's turn_end pushes BOTH in one window. The record must not land before the rename (the bench's
// finding): an already-landed record re-shields its renamed rows through MASK — the first settled CS's ops
// land its base ops in the board commit and every later CS of the record composes against them (aTree =
// pTree = outTree: the rename rides a content-identical push) — while a draft's op and the rename share the
// push's code commit (c≠null) with no shield. The write CS then formulates its own claim op (a seat's write
// — even hook-free — does; the bench's finding), whose draft phase runs the claimPrecheck: with M22 off the
// content mapping (mapClaimInto over the CS's own base) finds the overlap with the holder's claim and blocks
// the write (CLAIM_OVERLAP, the K3 PIN guard claim:<id>) — the control holds; with M22 on the precheck's M22
// branch maps by the old label, no unit in the write CS's renamed base carries fn1_p1, no overlap is found
// and the write rides — the CS publishes; the gate's M22 branch maps by label into the post table (R's
// units), finds no fn1_p1 unit, sees no touch and publishes too (blocked:[]) — O-REG-NOLABEL fails at that
// gate event (the HELD claim's content image still overlaps the changed rows: the fence still maps by
// content) and INV-FENCE at the publish. The requester's op materializes the remote tip's src/big.py into
// the working file first (the SIM frame never syncs the working file — the engine's pull cycle touches the
// git layer and the board only: the run-13 finding), then inserts.
const M22_SCRIPT: readonly ClaimsScriptStep[] = [
  { rounds: 2 },
  { kind: 'seat_body_edit', peer: 1, params: { path: 'src/big.py', unit: 'fn1_p1' } },   // k=1 → p1 s2: the DRAFT claim (label fn1_p1, the old rows) — the turn stays OPEN
  { rounds: 0 },   // script index 2: the HUMAN rename op rides here (the same turn — the draft and the rename ride ONE push: no record exists at its mask yet, so the rename is not shielded)
  { rounds: 2 },
  { turn_end: { peer: 1 } },                     // index 4: the push carries the draft op (label fn1_p1) WITH the rename code (c≠null) — the record lands over the renamed image
  { rounds: 12 },
  { kind: 'seat_body_edit', peer: 0, params: { path: 'src/big.py', unit: 'fn5_p1' } },   // k=2 → p0 s2: OPENS p0's turn on fn5_p1 [28,30] — the LAST unit, 11 rows from the insert's hunk at 16 (an fn5_p0 claim at [13,15] touched the insert's boundary hunk and blocked the human group in the mutant too, the run-24 finding); its edit's pull lands the rename on p0's disk (the run-20 finding)
  { rounds: 2 },
  { rounds: 0 },   // script index 8: the HUMAN p0 insert op rides here (mid-turn — no BOOT pull in between, so the bytes are not clobbered: the run-23 finding)
  { rounds: 2 },
  { checkpoint: { peer: 0, paths: ['src/big.py'], seats: [1] } },   // index 10: the settle — s2's CS compose captures M_disk (the markers + THE INSERT): its gate's hunks are THE INSERT ONLY (A already carries the rename and the markers) — M22 on → the label fn1_p1 is absent from R's units → no touch → the compose publishes (c≠null) → O-REG-NOLABEL; off → the content map finds the insert inside the record's image → the CS is held (the K3 PIN)
  { rounds: 6 },                                 // the settle's iterations
  { rounds: 2 },
  { turn_end: { peer: 0 } },                     // index 13: p0's turn closes — the tail only carries the run to quiescence
  { rounds: 12 },
];

/** The M22 cell's rename: the holder peer's HUMAN replaces the def row's name (fn1_p1 → fn1r4_p1) on its own
 *  disk and signals NOTHING (opHuman's form — no claim op, no hook): the bytes are absorbed by the holder's
 *  OPEN turn and ride the draft's push. The def row is REPLACED (no row inserted: the draft's image maps 1:1
 *  onto the renamed rows). The model's claim registry is renamed with it — the honest ground truth (the human
 *  renamed the unit): the INV-FENCE oracle judges the overlap through the model's unit extents
 *  (modelExtentOf), which would go empty and silent at the renamed body otherwise. */
function m22RenameOp(model: ClaimsModel): SimOp {
  return {
    peer: 'p1', kind: 'm22_human_rename',
    run: async (ctx: SimContext): Promise<string> => {
      const p = ctx.peers.find((q) => q.name === 'p1');
      if (p === undefined) return 'skipped (no p1)';
      const abs = join(p.dir, 'src', 'big.py');
      const bytes = await readFile(abs);
      const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
      const body = bytes.subarray(bom).toString('latin1');
      const rows = body.split('\n');
      const at = rows.findIndex((l) => l.replace(/\r$/, '') === 'def fn1_p1(a):');
      if (at < 0) return 'skipped (no fn1_p1 anchor on p1\'s disk)';
      rows[at] = `def fn1r4_p1(a):${rows[at].endsWith('\r') ? '\r' : ''}`;
      const out = Buffer.concat([bytes.subarray(0, bom), Buffer.from(rows.join('\n'), 'latin1')]);
      for (const c of model.allClaims()) if (c.path === 'src/big.py' && c.unit === 'fn1_p1') model.renameClaim(c.peer, c.seat, 'src/big.py', 'fn1_p1', { unit: 'fn1r4_p1', anchor: 'def fn1r4_p1(a):' });
      await writeFile(abs, out);
      const t = ctx.clocks.get(p.name)!.wallMs() / 1_000;
      await utimes(abs, t, t);
      return `p1 src/big.py human rename fn1_p1 -> fn1r4_p1 (no signal, row count kept)`;
    },
  };
}

/** The M22 cell's requester write (the 15th shape, the verified discriminator): the HUMAN peer p0 inserts one
 *  row just below the RENAMED def row on p0's disk (the frame's fn5_p1 seat edit pulled the rename before
 *  this) and signals NOTHING — the bytes ride p0's OPEN seat turn (s2's fn5_p1 claim-edit opened it). No
 *  seat, no claim op: a seat's write — even hook-free — formulates its own claim op whose draft precheck maps
 *  by CONTENT and blocks the write in BOTH forms (the instrumentation's finding), so the human's insert is
 *  what reaches the settle gate. With M22 off the gate's content map finds the insert inside the holder's
 *  claim and holds the CS (insert-inside, the K3 PIN); with M22 on the label map finds no fn1_p1 unit in R's
 *  post table, no touch is seen and the CS publishes — the merged code carries the human row and the settle
 *  gate left the HELD claim unnamed (O-REG-NOLABEL names it, the verified kill). */
function m22WriteOp(model: ClaimsModel): SimOp {
  return {
    peer: 'p0', kind: 'm22_requester_insert',
    run: async (ctx: SimContext): Promise<string> => {
      const p = ctx.peers[0]!;
      const abs = join(p.dir, 'src', 'big.py');
      const bytes = await readFile(abs);
      const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
      const body = bytes.subarray(bom).toString('latin1');
      const cr = body.includes('\r');
      const rows = body.split('\n');
      const at = rows.findIndex((l) => l.replace(/\r$/, '').startsWith('def fn1r4_p1('));
      if (at < 0) return 'skipped (no fn1r4_p1 anchor on p0\'s disk — the pull has not landed the rename)';
      const m = model.mint('p0');
      model.placeMarker(m, { peer: 'p0', seat: null, path: 'src/big.py', unit: 'fn1r4_p1' });
      rows.splice(at + 1, 0, `    return 1  # ${m}${cr ? '\r' : ''}`);
      const out = Buffer.concat([bytes.subarray(0, bom), Buffer.from(rows.join('\n'), 'latin1')]);
      await writeFile(abs, out);
      const t = ctx.clocks.get(p.name)!.wallMs() / 1_000;
      await utimes(abs, t, t);
      return `p0 src/big.py human insert below fn1r4_p1 def ${m}`;
    },
  };
}

test('M22 fails O-REG-NOLABEL and INV-FENCE: the renamed claim mapped by its label is unseen and the foreign write publishes; the control is precheck-blocked and held', { timeout: 90 * 60_000 }, async () => {
  const run = async (mutants: readonly MutantId[]): Promise<SimResult> => {
    const s = claimsSetup('claims-m22-0', { script: M22_SCRIPT, mutants: new Set<MutantId>(mutants) });
    const inner = s.options.generator!;
    const rename = m22RenameOp(s.model);
    const write = m22WriteOp(s.model);
    return runSim(s.tuple, s.factory, oraclesFor(s.model, false), {
      ...s.options,
      generator: { next: (ctx: SimContext, step: number) => (step === 2 ? rename : step === 8 ? write : inner.next(ctx, step)) },
    });
  };
  const on = await run(['M22']);
  const off = await run([]);
  try {
    assert.ok(!on.ok, 'the mutant run fails an oracle');
    assert.equal(on.failure!.oracle, 'O-REG-NOLABEL', `the failing oracle is O-REG-NOLABEL: ${JSON.stringify(on.failure)}`);
    assert.match(
      on.failure!.message,
      /leaves claim \S+ on src\/big\.py unnamed/,
      `the settle gate left the holder's claim unnamed: ${on.failure!.message}`,
    );
    assert.ok(off.ok, `the control passes every oracle: ${JSON.stringify(off.failure)}`);
  } finally {
    if (off.ok) await dropArtifacts(off);
  }
});
