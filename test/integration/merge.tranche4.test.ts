// The merge group's publish cells: the empty-commit guard of the publish build (F4-72, the a4-merge defence; 02 §3.1:
// a board commit carries ops or code) and tranche 4's publish/apply changes (F4-58 (c), (d); t17-sim#6). Real clones of
// a file:// remote; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publishStep } from '../../src/engine/publish.js';
import { buf, prep, pushCalls, remoteBoard, treeOf, withCores } from '../helpers/publishHelpers.js';

const T10 = { timeout: 10 * 60_000 };

// F4-72 (t13-t14#2): an initiating claim slot EMIT cannot fill (its draft's path is absent from the live tip: the
// draft holds locally only, REG-09) keeps pendingAllowed true; when the second take places no op and OUT == tree(TIP)
// the build must report 'nothing' instead of pushing an empty board commit every window.
test('publish: an unfillable initiating slot with OUT == tree(TIP) pushes nothing, window after window (F4-72)', T10, async () => {
  await withCores('p4-publish-empty-slot', { n: 1, files: { 'src/a.py': buf('a = 1\n') } }, async (fx) => {
    const p0 = fx.peers[0]!;
    const it0 = await prep(p0);
    const blob = (await treeOf(p0, it0.tip)).get('src/a.py')!.oid;
    const claimId = p0.core.claims.newClaimId();
    p0.core.claims.putDraft({
      claimId, seat: { peer: p0.core.peerId, seat: 'a'.repeat(32) }, agent: 'main', csId: `${'a'.repeat(32)}/1`, path: 'src/gone.py',
      srcBlob: blob, srcRanges: [[1, 1]], granularity: 'block', label: { kind: '', qualname: '', simple: '', type: '', disc: '' },
    });
    p0.core.outbox.addClaimSlot(claimId);   // initiating (R4-35's default)
    const board = await remoteBoard(fx, p0);
    const pushes = pushCalls(p0);
    for (let w = 0; w < 3; w++) {
      fx.advance(120_000);
      const r = await publishStep(p0.core, await prep(p0));
      assert.equal(r.outcome, 'nothing', `window ${w}: ${JSON.stringify({ outcome: r.outcome, why: r.why })}`);
    }
    assert.equal(pushCalls(p0), pushes, 'no push attempt');
    assert.equal(await remoteBoard(fx, p0), board, 'no board commit');
  });
});
