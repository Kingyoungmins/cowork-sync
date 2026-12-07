// J-PROV closure on real clones (F4-01, F4-04; ruling R-F4-5, which supersedes R3-59; 05-holds HLD-25, §6 "Journal deleted ->
// rebuild"): a teammate row the join applied (the join apply's range (L_b, TIP]) stays protected in this peer's provenance journal
// after (a) a journal deleted and rebuilt, (b) a kill at apply.state inside the join's first apply and a restart, (c) a failed first
// advance followed by the stale reload or a restart, and (d) a span over the walk bound (CHAIN_MAX, lowered through the test seam),
// which is either covered or logged, never silently dropped. A teammate is the core fixture's synthetic writer. Git is never mocked.
// Ported from the f3-p5base audit probes (jprov.core.probe.test.ts, jprov.rebuild.probe.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { applyStep } from '../../src/engine/apply.js';
import { provRebuildFrom } from '../../src/engine/core.js';
import { restart } from '../../src/engine/restart.js';
import type { Oid } from '../../src/git/oid.js';
import { lineHash, setProvChainMaxForTest } from '../../src/holds/provenance.js';
import { KilledAt, setCrashHandler } from '../../src/ports/crashpoint.js';
import type { CoreFixture, PeerFixture } from '../helpers/coreFixture.js';
import { buf, LogRecorder, prep } from '../helpers/publishHelpers.js';
import { gitIn, restartCore, startOk, withStart } from '../helpers/startFixture.js';

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };
const A0 = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n';
const TEAM_OLD = lineHash(buf('TEAM_OLD = 1'));

/** The writers other than the peer itself whose journal entries list `hash` as added. */
const others = (p: PeerFixture, hash: string): string[] => p.core.prov.addedBy(hash).filter((w) => w !== p.core.peerId);
const journalFile = (p: PeerFixture): string => join(p.deps.paths.coworkDir, 'prov', `${p.core.refs.e}.jsonl`);

/** The laC of the oldest state-ref reflog entry (the join's StateStore.create: L_b). */
async function oldestLaC(p: PeerFixture): Promise<string> {
  const lines = (await gitIn(p, ['log', '-g', '--format=%P', p.core.refs.state])).split('\n').filter((l) => l.length > 0);
  return lines[lines.length - 1]!.split(' ')[0]!;
}

/** Peer 0 genesis, then the teammate lands TEAM_OLD; returns the TIP the joiner will join at. */
async function teamOldBeforeJoin(fx: CoreFixture, p0: PeerFixture): Promise<Oid> {
  await startOk(p0, 'genesis');
  return (await fx.pushTeamChange({ 'src/a.txt': buf(A0.replace('one\n', 'one\nTEAM_OLD = 1\n')) })).live;
}

test('F4-01 (a): a journal deleted after the join is rebuilt from L_b (the oldest reflog entry\'s laC), so the join apply range stays protected', T10, async () => {
  await withStart('f4-jprov-a', { n: 2 }, async (fx) => {
    const [p0, p1] = fx.peers as [PeerFixture, PeerFixture];
    const tip = await teamOldBeforeJoin(fx, p0);
    await startOk(p1, 'join');
    assert.equal(p1.core.view!.laC, tip, 'the first apply moved LA_C to TIP');
    assert.ok(others(p1, TEAM_OLD).length > 0, 'right after the join: TEAM_OLD protected');
    const lb = await oldestLaC(p1);
    assert.notEqual(lb, tip, 'L_b is not the join TIP');
    assert.equal(await provRebuildFrom(p1.core), lb, 'the rebuild bound is the oldest reflog entry\'s laC (R-F4-5)');
    // In-process reload, as restart.ts loads it.
    await rm(journalFile(p1));
    assert.equal(await p1.core.prov.load(p1.core.view!.laC, await provRebuildFrom(p1.core)), 'rebuilt');
    assert.ok(others(p1, TEAM_OLD).length > 0, 'after the journal rebuild: TEAM_OLD still protected');
    // And through a real restart (restart.ts:550).
    await rm(journalFile(p1));
    await restartCore(p1);
    await restart(p1.core);
    assert.ok(others(p1, TEAM_OLD).length > 0, 'after a deleted journal and a restart: TEAM_OLD still protected');
  });
});

test('F4-01 (b): a kill at apply.state inside the join\'s first apply, then a restart: the join apply range is journaled', T10, async () => {
  await withStart('f4-jprov-b', { n: 2 }, async (fx) => {
    const [p0, p1] = fx.peers as [PeerFixture, PeerFixture];
    const tip = await teamOldBeforeJoin(fx, p0);
    let fired = false;
    setCrashHandler((name) => {
      if (name === 'apply.state' && !fired) {
        fired = true;
        throw new KilledAt(name);
      }
    });
    try {
      await assert.rejects(startOk(p1, 'join'), (e: unknown) => e instanceof KilledAt);
    } finally {
      setCrashHandler(null);
    }
    assert.ok(fired, 'the kill fired inside the join first apply');
    await restartCore(p1);
    await restart(p1.core);
    assert.equal(p1.core.view!.laC, tip, 'the state CAS of the join apply had landed');
    assert.ok(others(p1, TEAM_OLD).length > 0, 'after the kill and the restart: TEAM_OLD protected');
  });
});

for (const after of ['next apply', 'restart'] as const) {
  test(`F4-01 (c): a failed first advance after the join is filled by the ${after === 'restart' ? 'restart\'s reload' : 'stale reload at the next LA_C move'}`, T10, async () => {
    await withStart(`f4-jprov-c-${after === 'restart' ? 'r' : 'n'}`, { n: 2 }, async (fx) => {
      const [p0, p1] = fx.peers as [PeerFixture, PeerFixture];
      const log = new LogRecorder();
      p1.deps.log = log;
      await teamOldBeforeJoin(fx, p0);
      // A disk-full append (not a crash) in the join's first advance: the apply succeeds, the advance fails (PROV_ADVANCE_FAILED).
      p1.fs.addRule({ op: 'appendFile', pathIncludes: `${p1.core.refs.e}.jsonl`, code: 'ENOSPC', times: 1 });
      await startOk(p1, 'join');
      assert.equal(log.lines.filter((l) => l.code === 'PROV_ADVANCE_FAILED').length, 1, 'the first advance failed');
      if (after === 'next apply') {
        const c2 = await fx.pushTeamChange({ 'src/b.txt': buf('alpha\nbeta\nTEAM2 = 2\n') });
        fx.advance(10_000);
        assert.ok((await applyStep(p1.core, await prep(p1))).ran);
        assert.equal(p1.core.view!.laC, c2.live);
        assert.ok(others(p1, lineHash(buf('TEAM2 = 2'))).length > 0, 'the next span is journaled');
        assert.ok(others(p1, TEAM_OLD).length > 0, 'after the stale reload: TEAM_OLD protected');
      } else {
        await restartCore(p1);
        await restart(p1.core);
        assert.ok(others(p1, TEAM_OLD).length > 0, 'after the restart: TEAM_OLD protected');
      }
    });
  });
}

test('F4-01 (d), F4-04: a join apply span over the walk bound is covered up to the bound and logged once (PROV_REBUILT why chain_max), never silently dropped', T10, async () => {
  setProvChainMaxForTest(2);
  try {
    await withStart('f4-jprov-d', { n: 2 }, async (fx) => {
      const [p0, p1] = fx.peers as [PeerFixture, PeerFixture];
      const log = new LogRecorder();
      p1.deps.log = log;
      await restartCore(p1);   // the journal of the fresh core writes to `log`
      await startOk(p0, 'genesis');
      let text = A0;
      for (const n of [1, 2, 3]) {
        text = text.replace('eight\n', `eight\nT${n} = ${n}\n`);
        await fx.pushTeamChange({ 'src/a.txt': buf(text) });
      }
      await startOk(p1, 'join');
      // The newest chainMax commits of (L_b, TIP] are journaled.
      assert.ok(others(p1, lineHash(buf('T3 = 3'))).length > 0, 'T3 (the newest commit) protected');
      assert.ok(others(p1, lineHash(buf('T2 = 2'))).length > 0, 'T2 protected');
      // The rest is not silent: one log line says the walk bound cut the span.
      const capped = log.lines.filter((l) => l.code === 'PROV_REBUILT' && l.params['why'] === 'chain_max');
      assert.equal(capped.length, 1, `one chain_max line: ${log.text()}`);
      assert.equal(capped[0]!.params['capped'], true);
    });
  } finally {
    setProvChainMaxForTest(null);
  }
});
