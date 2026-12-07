// The claims profile's M46_1 and M46_2 mutant cells (Plan 4 Task 17, TC-TST-02): skipping check n lets a
// check-n-failing edit be captured mid-turn. Every cell runs the scripted form twice — mutant on and mutant
// off, the same seed and script — the mutant-off run as the control. The cells' machinery (the recorder, the
// recipe and caller-seed ops, the scripts, the run) lives in ../sim/mutantsM46.ts, whose header carries the
// cell-shape notes; this file and sim.claims.mutants3.test.ts split the four cells so each tsx --test child
// process runs two of them — five heavy sims in one process trip a Node 24.22 native assertion
// (CleanupQueue::Add / DisposeIsolate, the promise destroy-tracking teardown) AFTER the tests have all
// passed, and no runner flag avoids it, so the per-process sim count is the only lever.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropArtifacts } from '../helpers/simOps.js';
import { runM46, type M46Facts } from '../sim/mutantsM46.js';

for (const n of [1, 2] as const) {
  test(`M46_${n}: the control's checkpoint check fails exactly [${n}] and nothing publishes; the mutant skips it and the state is captured and published mid-turn`, { timeout: 150 * 60_000 }, async () => {
    const off = await runM46(`claims-m46-${n}`, n, []);
    const on = await runM46(`claims-m46-${n}`, n, [`M46_${n}`]);
    try {
      // The verdict-only judgment, exactly as the bench judged: the script's only checkpoint settle is the
      // recipe CS's, so the FIRST edit_check is the judged one in both forms. (The seat-state csId lags the
      // settle's CS — the harness updates it lazily — so a pairing by f.csId mis-filters: the settle event
      // carries its own cs, which is also the CS the trailer check must count.)
      const judge = (f: M46Facts, side: string): M46Facts['editChecks'][number] => {
        assert.ok(
          f.editChecks.length > 0,
          `${side}: the checkpoint settle ran: ${JSON.stringify(f.editChecks)} (csId ${String(f.csId)})`,
        );
        return f.editChecks[0]!;
      };
      const o = judge(off.facts, 'the control');
      assert.equal(o.verdict, 'fail', `the control's settle failed: ${JSON.stringify(off.facts.editChecks)}`);
      assert.deepEqual([...o.checks], [n], `the control fails exactly check ${n}`);
      assert.equal(
        off.facts.trails.filter((t) => t.cs === o.cs && t.state === 'checkpoint').length,
        0,
        `the control's failing state was never captured or published: ${JSON.stringify(off.facts.trails)}`,
      );
      const m = judge(on.facts, 'the mutant');
      assert.equal(
        m.verdict, 'pass',
        `check ${n} skipped: the mutant's first settle passes: ${JSON.stringify(on.facts.editChecks)}`,
      );
      // The verdict-only judgment (the run-8/9/11 bench's finding): n=1 and n=2's forms carry the recipe bytes
      // nowhere in either form (both settle phases re-pin the recipe CS behind the t0 K7 PIN — a settled check
      // that fails keeps failing, and a passing one composes its group behind the pins) and the trailer shapes
      // differ per n — only the settle verdict is shared: off fails exactly [n], on passes.
    } finally {
      await dropArtifacts(off.r);
      await dropArtifacts(on.r);
    }
  });
}
