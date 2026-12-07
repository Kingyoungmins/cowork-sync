// versionSkew (Plan 4 Task 16 C-2, plan cells at 2884–2905): the version-skew cells of the real regionSpec
// wiring. Written de-risk-first — the two restart/fold cells (the plan's third and fourth) before the long
// multi-peer scenarios (T-REG-16, T-PRO-30), which land in this file as they are built. The engine's status
// shape is the implemented one: `VERSION_PAUSED` params `{form, cause}` (src/engine/status.ts:148); the
// `waiting_for` display list of 02-protocol §3.9's example is not implemented yet and is not asserted.
// Git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, type Json } from '../../src/board/canonicalJson.js';
import { Folder, type FoldState, type OwnClaimRejection } from '../../src/board/fold.js';
import { claimInputsResolver } from '../../src/claims/foldInputs.js';
import { regionSpecId } from '../../src/engine/deps.js';
import { publishStep, type PublishReport } from '../../src/engine/publish.js';
import type { Oid } from '../../src/git/oid.js';
import { GitRepo } from '../../src/git/repo.js';
import { randomHex, seededRandom } from '../../src/ports/random.js';
import type { PeerFixture } from '../helpers/coreFixture.js';
import { generateBoard, foldAll, honestCheckpoints, importBoard } from '../helpers/foldBoard.js';
import { T10 } from '../helpers/loopHoldsFixture.js';
import { prep, withCores } from '../helpers/publishHelpers.js';
import { unitService } from '../helpers/regionUnitService.js';
import { fixtureContext, makeRepoFixture } from '../helpers/repoFixture.js';
import { gitIn, restartCore, startOk } from '../helpers/startFixture.js';

/** The peer's whole outbox as a restart persists it (entries in order, allocated op ids kept). */
type Entry = { draft: { type: string; regionSpec?: string; plugin_version?: string; plugin_sha?: string }; op: unknown };
function outboxOf(p: PeerFixture): Entry[] {
  return (p.core.outbox.toJson() as unknown as { entries: Entry[] }).entries;
}

test('join is re-announced once per change', T10, async () => {
  await withCores('version-skew-reannounce', { n: 2 }, async (fx) => {
    const pa = fx.peers[0]!;
    const pb = fx.peers[1]!;
    /** One publish of p after the lease window opens (the manual drain: the same channel the engine's iterate pushes
     *  through). A restart builds a fresh core, so its governor has observed no tip yet: prep's fetch sets the anchor
     *  and the first attempt waits the full window (PRO-40) — the run loop answers that by trying again on the next
     *  iteration, which this bounded retry mirrors (the tip is quiet here, so the second attempt is inside the window).
     *  Returns the iteration too: a quiet tip commits no state, so a peer's view.fold stays at its last state commit
     *  while its fold (the fetched tip's, prepareIteration's) is the current one. */
    const drain = async (p: PeerFixture): Promise<{ r: PublishReport; fold: FoldState }> => {
      for (let i = 0; i < 4; i++) {
        fx.advance(11_000);
        const it = await prep(p);
        const r = await publishStep(p.core, it);
        if (!(r.outcome === 'skipped' && r.why === 'window')) return { r, fold: it.fold };
      }
      throw new Error('drain: the publish never left the governor window');
    };
    await drain(pa);
    await drain(pb);

    // An unchanged restart queues none (the fold's own record already carries the current announcement).
    await restartCore(pa);
    await startOk(pa, 'restart');
    assert.deepEqual(outboxOf(pa), [], 'an unchanged restart queues none');

    /** One upgrade cycle: change one PRO-48 field, restart — exactly one same-epoch join draft, which lands
     *  board-only while the peer is paused (r.c === null: no live commit left, the version_board_only gate) —
     *  and the outbox is empty again. */
    const cycle = async (what: string, change: () => void | Promise<void>): Promise<void> => {
      await change();
      await restartCore(pa);
      await startOk(pa, 'restart');
      const q = outboxOf(pa);
      assert.equal(q.length, 1, `${what}: exactly one queued op: ${JSON.stringify(q)}`);
      assert.equal(q[0]!.draft.type, 'join', `${what}: the queued op is the join`);
      const { r } = await drain(pa);
      assert.equal(r.outcome, 'landed', `${what}: the re-announced join landed: ${JSON.stringify(r)}`);
      assert.equal(r.c, null, `${what}: the push was board-only (the peer stays paused)`);
      assert.deepEqual(outboxOf(pa), [], `${what}: the outbox drained`);
      pbFolds.push((await drain(pb)).fold);
    };

    const XP = regionSpecId(['FoldMapper/2', 'extent-convention/1', 'label-convention/1']);
    const pbFolds: FoldState[] = [];   // the last cycle's pb fold (drain returns the fetched tip's)
    await cycle('regionSpec', () => {
      pa.deps.regionSpec = XP;
    });
    const epoch0 = pa.core.view!.meta.epoch;
    await cycle('plugin_version', () => {
      pa.deps.pluginVersion = '0.9.9-test';
    });
    await cycle('plugin_sha', () => {
      pa.deps.pluginSha = 'a'.repeat(64);
    });
    await cycle('config_fingerprint', async () => {
      await gitIn(pa, ['config', 'core.autocrlf', 'true']);
    });
    assert.equal(pa.core.view!.meta.epoch, epoch0, 'no new epoch across the re-announcements (PRO-48)');
    assert.equal(pbFolds[pbFolds.length - 1]?.peers[pa.core.peerId]?.regionSpec, XP, 'the re-announced regionSpec folded for the team (pb\u2019s fold at the fetched tip)');
  });
});

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const A = 'a'.repeat(40);   // the fake liveCode of the no-resolver honest fold (the claims are no-ops there)

test('claim validity in the fold ignores regionSpec', T10, async () => {
  const f = await makeRepoFixture('version-skew-fold');
  try {
    const repo = new GitRepo(f.runner, f.paths, fixtureContext);
    const svc = await unitService({ repo });
    // The probe import: its first board commit's last parent is the board's live commit; its README.md blob is
    // the anchor the claim ops name (the resolver resolves (live tree, README.md) → it, so REG-08's base_blob
    // row lands the valid ops). The ritual is fold.claim.test.ts's.
    const probe = await importBoard(repo, 'refs/cowork-test/vs-probe', generateBoard('version-skew-fold', 224), honestCheckpoints(foldAll(generateBoard('version-skew-fold', 224), 'p0', A as Oid)));
    const commitBody = (await repo.run(['cat-file', 'commit', probe.oids[0]!])).stdout.toString('utf8');
    const live = commitBody.split('\n').filter((l) => l.startsWith('parent')).map((l) => l.slice(7).trim()).slice(-1)[0]!;
    const liveRoot = (await repo.run(['rev-parse', `${live}^{tree}`])).stdout.toString('utf8').trim();
    const ls = await repo.run(['ls-tree', liveRoot]);
    const row = ls.stdout.toString('utf8').split('\n').find((l) => l.includes('README.md'))!;
    const blob = row.slice(12, row.indexOf('\t')).trim();

    // The board and the spliced peer: the genesis peer (its join, caps and ritual stay at height 0) with a
    // dedicated seat — every generated seat of the board ends somewhere and the fold refuses a claim op of a
    // seat that is not live ('validator'), so the splice opens its own seat and never ends it.
    const gen = generateBoard('version-skew-fold', 224);
    const w0 = gen.commits[0]!.writer!;
    const pid = w0.peer;
    const epoch = w0.epoch;
    const seat = 'd0'.repeat(16);

    // 200 claim ops of that seat, disjoint ranges of README.md; the last five deliberately base_blob-invalid.
    // Sequencing: the fold records the WRITER seq (last_seq := max(last_seq, w.seq)), so an op seq must clear the
    // previous commit's writer seq — the ops step 3 apart (seq 101+3i, the writer one above it). The splice
    // removes the peer's every other op of the epoch (a left-behind op at or below the recorded last_seq would
    // turn the spliced rows 'generic', step 3b); a commit emptied by the removal becomes writerless.
    const N = 200;
    const drawn = Array.from({ length: N }, () => randomHex(seededRandom('rs'), 32));   // 64 hex per op
    const cidOf = (i: number): string => `c${ALPHABET[i % 26]}${'b'.repeat(13)}${ALPHABET[(i / 26) | 0]}`;
    const claimLineOf = (i: number, rs: string): string => canonicalJson({
      id: `${pid}/${epoch}/${101 + i * 3}`, type: 'claim', claim_id: cidOf(i), path: 'README.md', anchor: liveRoot,
      base_blob: i < N - 5 ? blob : 'c'.repeat(40),
      ranges: [[2 * i + 1, 2 * i + 2]], tombstones: [], granularity: 'block',
      label: { kind: 'function', qualname: `u${i}`, simple: `u${i}`, type: 'fn', disc: '' },
      regionSpec: rs, cs_id: `${seat}/1`, holder: { peer: pid, seat, agent: 'main' },
    } as unknown as Json);

    const splice = (rsOf: (i: number) => string): void => {
      const notOurs = (l: string): boolean => {
        if (!l.startsWith('{')) return true;
        let o: { id?: string };
        try { o = JSON.parse(l) as typeof o; } catch { return true; }
        return !(typeof o.id === 'string' && o.id.startsWith(`${pid}/${epoch}/`));
      };
      for (const [h, c] of gen.commits.entries()) {
        if (h === 0) continue;   // the genesis join, caps and ritual stay untouched
        const i = h - 4;
        if (i >= 0 && i < N) {
          const start = i === 0 ? [JSON.stringify({ id: `${pid}/${epoch}/100`, type: 'seat_start', seat_id: seat, permission_mode: 'default' })] : [];
          c.lines = [...start, claimLineOf(i, rsOf(i))];
          c.writer = { peer: pid, epoch, seq: 102 + i * 3 };
        } else {
          c.lines = c.lines.filter(notOurs);
          if (c.lines.length === 0) c.writer = null;
        }
      }
    };

    const X = 'f'.repeat(64);
    const run = async (rsOf: (i: number) => string, prefix: string): Promise<{ claims: FoldState['claims']; rej: string[] }> => {
      splice(rsOf);
      const states = foldAll(gen, pid, A as Oid);
      const { oids } = await importBoard(repo, prefix, gen, honestCheckpoints(states));
      const folder = new Folder(repo, pid);
      folder.claimInputsResolver = claimInputsResolver(repo, svc.s);
      const out = await folder.foldTo(oids[oids.length - 1]!, null, X);
      return {
        claims: out.state.claims,
        rej: (out.ownRejections as OwnClaimRejection[]).filter((r) => r.type === 'claim').map((r) => `${r.claimId ?? ''}/${r.claimReason ?? ''}`),
      };
    };

    const withDrawn = await run((i) => drawn[i]!, 'refs/cowork-test/vs-a');
    const withX = await run(() => X, 'refs/cowork-test/vs-x');
    assert.equal(Object.keys(withDrawn.claims).length, N - 5, `the ${N - 5} valid claims landed under the drawn regionSpecs: ${JSON.stringify(withDrawn.rej)}`);
    assert.equal(Object.keys(withX.claims).length, N - 5, `the same under X: ${JSON.stringify(withX.rej)}`);
    assert.equal(withDrawn.rej.length, 5, 'the five invalid ops rejected');
    assert.deepEqual(withX.rej, withDrawn.rej, 'identical validity verdicts');
    for (const [id, recA] of Object.entries(withDrawn.claims)) {
      const recX = withX.claims[id];
      assert.ok(recX !== undefined, `record ${id} exists under X`);
      const { regionSpec: ra, ...restA } = recA;
      const { regionSpec: rx, ...restX } = recX;
      assert.deepEqual(restX, restA, `record ${id} equals except the regionSpec`);
      assert.equal(rx, X);
      assert.notEqual(ra, X, 'the drawn regionSpec differs from X');
    }
  } finally {
    await f.cleanup();
  }
});

// Cells 1–2 (T-REG-16's two-daemon scenario, T-PRO-30's four-peer flip) land above as they are built.
