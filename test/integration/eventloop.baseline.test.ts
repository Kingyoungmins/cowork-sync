// Plan 5 Task 1B (the R-F2-9 carry of final-gate F2 #146) — the R5-32 event-loop baseline (OQ-18 (r3), BL2-21):
// the daemon loop's longest main-thread slice while Plan 2/3's loop applies six 1.3 MB BOM+CRLF files, measured and
// recorded to test-results/p5-eventloop-baseline.json. When maxMs > 20 the test prints `R5-32 FLAG <maxMs> ms` — no
// failure: 06 test 8's ≤ 20 ms gate is Task 10's, enforced there, not here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { Oid } from '../../src/git/oid.js';
import { seededRandom } from '../../src/ports/random.js';
import { liveOf } from '../helpers/incidentFixture.js';
import { makeEngines, remoteBoardTip, type EngineFixture } from '../helpers/engineFixture.js';
import { readWork } from '../helpers/coreFixture.js';
import { generateBigBomCrlf } from '../sim/fixtures/bigBomCrlf.js';

const T60 = { timeout: 60 * 60_000 };
const BIG = 26_436;   // the 1.3 MB BOM+CRLF fixture the Plan 2 exit measured

/** The fixture with row `row` (0-based, after the BOM) replaced; CRLF kept (apply.bomcrlf.test.ts's editor). */
function edited(base: Buffer, row: number, tag: string): Buffer {
  const text = base.subarray(3).toString('utf8');
  const rows = text.split('\r\n');
  rows[row] = `# teammate change ${tag}`;
  return Buffer.concat([base.subarray(0, 3), Buffer.from(rows.join('\r\n'), 'utf8')]);
}

test('R5-32: the longest main-thread slice while six 1.3 MB BOM+CRLF files are applied is measured and recorded', T60, async () => {
  const big = generateBigBomCrlf(BIG, seededRandom('p5-eventloop-baseline'));
  assert.ok(big.length > 1_200_000, 'about 1.3 MB');
  const files: Record<string, Buffer> = { 'README.md': Buffer.from('# big\n', 'utf8') };
  for (let i = 1; i <= 6; i++) files[`src/big${i}.py`] = big;
  const fx: EngineFixture = await makeEngines('p5-eventloop-baseline', { n: 2, autocrlf: [true, true], files });
  try {
    await fx.startAll();
    // P2 lands six team changes, each a different file, one row (line 40 = row 39 after the BOM) changed.
    for (let i = 1; i <= 6; i++) {
      await fx.pushTeamChange({ [`src/big${i}.py`]: edited(big, 39, `p5-el-${i}`) });
      fx.advance(10_000);
    }
    const h = monitorEventLoopDelay({ resolution: 1 });
    h.enable();
    // P1 runs rounds until all six are applied (each DISK_EQ to TIP — checked as: peer 0's working file holds the
    // live tree's blob bytes exactly and the writer is idle on the path; a mismatch would defer, not write).
    const paths = [1, 2, 3, 4, 5, 6].map((i) => `src/big${i}.py`);
    const atTip = async (): Promise<number> => {
      const p = fx.peers[0]!;
      await p.core.fetcher.fetch(true);
      const T = (await remoteBoardTip(fx)) as Oid;
      const live = await liveOf(p, T);
      const tree = await p.core.repo.readTreeMap((await p.core.repo.readCommit(live)).tree);
      let n = 0;
      for (const path of paths) {
        if (await p.core.writer.pathState(path) !== 'idle') continue;
        const e = tree.get(path);
        if (e === undefined) continue;
        const tipBytes = await p.core.repo.readBlob(e.oid);
        const disk = await readWork(p, path);
        if (disk !== null && disk.equals(tipBytes)) n++;
      }
      return n;
    };
    let applied = await atTip();
    for (let r = 0; r < 120 && applied < 6; r++) {
      await fx.rounds(1);
      applied = await atTip();
    }
    h.disable();
    assert.equal(applied, 6, 'all six team changes were applied');
    assert.ok(h.count >= 1, 'the histogram has at least one sample');
    const maxMs = h.max / 1e6;
    const p99Ms = h.percentile(99) / 1e6;
    const meanMs = h.mean / 1e6;
    const dir = join(import.meta.dirname, '..', '..', 'test-results');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'p5-eventloop-baseline.json'), JSON.stringify({ maxMs, p99Ms, meanMs }, null, 2) + '\n');
    if (maxMs > 20) console.log(`R5-32 FLAG ${maxMs} ms`);
  } finally {
    await fx.cleanup();
  }
});
