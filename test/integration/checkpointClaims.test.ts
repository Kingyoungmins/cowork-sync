// The publish-written checkpoint carries the claim fold every peer computes (F4-80; INV-PRO-FOLD / T-PRO-10 claim
// half: the fold from genesis equals the fold from each checkpoint; PRO-26, PRO-28; ruling R-F4-12 places the cell
// here). A board commit at a height h ≡ 0 (mod 256) written by publishStep carries checkpoint/state.json = the fold
// state after it; the writer must fold its own claim ops with the Folder's claim inputs (R4-26), as every reader
// does, or a reader's byte comparison fails (checkpoint_mismatch, VERSION_PAUSED) and a joiner that starts from the
// checkpoint folds a different claim state. Git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import { CHECKPOINT_EVERY, Folder } from '../../src/board/fold.js';
import type { Oid } from '../../src/git/oid.js';
import { landClaim } from '../helpers/claimBoard.js';
import { makeEngines } from '../helpers/engineFixture.js';
import { buf, prep } from '../helpers/publishHelpers.js';
import { tallBoard } from '../helpers/tallBoard.js';

// The 255-commit board and its folds take ~10 minutes on this PC (the first run of the cell: 18 min with the refold);
// the cell's own limit is 25 minutes (R3-55's 10-minute cell limit is exceeded by the fixture, not by a wait).
const T = { timeout: 25 * 60_000 };
const P = 'src/mod.py';
const PY = (): Buffer => buf(['def alpha():', '    return 1', '', 'def beta(x):', '    return x', ''].join('\n'));

test('a claim op in a publish at a checkpoint height: the checkpoint verifies on a reader and a joiner from it holds the claim (F4-80)', T, async () => {
  const fx = await makeEngines('checkpoint-claims', { n: 2, files: { [P]: PY() } });
  try {
    await fx.startAll();
    const p0 = fx.peers[0]!, p1 = fx.peers[1]!;
    // The board up to one below a checkpoint height, by a team writer (no claim ops of its own).
    const it = await prep(p0);
    await tallBoard(fx, p0, it, CHECKPOINT_EVERY - 1, new Map());
    await prep(p0);
    fx.advance(61_000);   // PRO-40: the sliding team guard after 255 landings revealed by one fetch
    const k = await landClaim(fx, 0, { seat: 'w1', path: P, ranges: [[1, 2]] });
    const tip = (await fx.remote.refs())[p0.core.refs.remoteBoard] as Oid;
    const landed = await readBoardCommit(p0.core.repo, tip);
    assert.equal((await p0.core.repo.firstParentCount(tip)) - 2, CHECKPOINT_EVERY, 'the claim landed at the checkpoint height');
    assert.ok(landed.checkpoint !== null, 'the publish wrote a checkpoint');
    await fx.rounds(2);
    // Every reader folds the commit with claim inputs: the claim is HELD and the checkpoint bytes match (PRO-28).
    for (const p of [p0, p1]) {
      assert.equal(p.core.leasedFold?.state.height, CHECKPOINT_EVERY, `${p.name} folded the checkpoint height`);
      assert.equal(p.core.leasedFold?.state.claims[k]?.state, 'HELD', `${p.name} folds the claim HELD`);
      assert.equal(p.core.folder.verification().checkpointMismatch, false, `${p.name}: no checkpoint_mismatch`);
    }
    // A joiner's fold starts from the newest trusted checkpoint (PRO-29) and holds the same claim.
    const joiner = new Folder(p1.core.repo, p1.core.peerId, null);
    joiner.claimInputsResolver = p1.core.folder.claimInputsResolver;
    const out = await joiner.foldTo(tip, null, p1.core.deps.regionSpec);
    assert.equal(out.newCommits.length, 0, 'the joiner started from the checkpoint at the tip');
    assert.equal(out.state.claims[k]?.state, 'HELD', 'the joiner from the checkpoint folds the claim HELD');
    assert.deepEqual(out.state, p1.core.leasedFold?.state, 'the fold from the checkpoint equals the reader\'s fold');
  } finally { await fx.cleanup(); }
});
