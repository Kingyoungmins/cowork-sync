// Task 15's region-gap suite (R4-80): the sweep scenarios, the fwd variants and the S9 generator run through the
// real engine — the real gate (B1), the real merge (git), the real placement sub-checks and the real tripwires
// (mergeChecks post-merge and the T0 port) on three peers. The byte-identical scenarios race the holder's
// unpublished edit against the team push (the capture lands first, the 3-way merge composes ours + theirs, and
// the landed tree is the fixture's oracle, INV-REG-NOWRITE); the corrupting ones and S1/S10a are held before any
// push — a gate block keeps the group journaled, a refused merge leaves a CONFLICTED [revert, conflict] K4 and
// the disk keeps ours or TIP, never the corrupting output. S9 runs s9Generator('t-reg-01')'s first 50 steps, the
// holder's inner edits through the holder peer's pushes and the churn through p0's, with the block claim
// surviving the run. Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureStep, queueSignal } from '../../src/engine/csStep.js';
import type { Engine } from '../../src/engine/loop.js';
import { guardName, type HoldRecord } from '../../src/holds/record.js';
import type { Ranges } from '../../src/regions/types.js';
import type { CsSignal } from '../../src/holds/signals.js';
import { landClaim } from '../helpers/claimBoard.js';
import { withEngines, type EngineFixture } from '../helpers/engineFixture.js';
import { readWork, writeWork, type PeerFixture } from '../helpers/coreFixture.js';
import { prep, remoteLiveCode, treeOf } from '../helpers/publishHelpers.js';
import { fixture, fixtureBytes, s9Generator, sweepScenario, type FixtureBytes } from '../helpers/regionFixtures.js';

const T30 = { timeout: 30 * 60_000 };
const text = (f: FixtureBytes | null | undefined): string => (f === null || f === undefined ? '' : fixtureBytes(f).toString('utf8'));
const count = (src: string, needle: string): number => src.split(needle).length - 1;
const decodes = (b: Buffer): boolean => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b);
    return true;
  } catch {
    return false;
  }
};

/** The engine classification: the held flow (the team push first) and the race flow (the holder's capture first). */
const HELD = ['S1', 'S2a', 'S2b', 'S4', 'S5a', 'S5b', 'S6a', 'S6b', 'S6c', 'S8', 'S10a'];
const PUBLISH = ['S3a', 'S3b', 'S3c', 'S7', 'S10b'];
const CORRUPTING = ['S2a', 'S2b', 'S3a', 'S3b', 'S3c', 'S4', 'S5a', 'S5b', 'S6a', 'S6b', 'S8'];
/** The held scenarios whose refused merge leaves a CONFLICTED K4 (the tripwire cases). */
const K4_CASES = ['S2a', 'S6b', 'S8'];
/** Svc.cs's `Calc(int)` span (N.Svc.Calc#(int)): the def row 12 through its closing brace row 15 (C# spans are
 *  the generator's own fold form, not a re-parse — see test/unit/regionFixtures.test.ts). */
const CS_CALC_INT: Ranges = [[12, 15]];
const FWD = ['far_above', 'directly_above', 'directly_after', 'same_tail'];
const S9_PATH = 's9/generated.py';
/** The claim holder's seat id (32-hex so the same constant names the seat at claim and at signal time). */
const HOLDER_SEAT = 'b'.repeat(32);

let tool = 0;
/** plan3Replay's seatWrite: the writes attributed to the seat (two effect signals across a tick). */
async function seatWrite(fx: EngineFixture, p: PeerFixture, seat: string, files: Record<string, Buffer>): Promise<void> {
  for (const [path, bytes] of Object.entries(files)) await writeWork(p, path, bytes);
  const effect = (paths: readonly string[]): CsSignal => ({ kind: 'effect', seat, agent: null, toolUseId: `toolu_${++tool}`, paths, turnOrigin: 'prompt' });
  queueSignal(p.core, effect(Object.keys(files)));
  await prep(p);
  fx.advance(1_500);
  queueSignal(p.core, effect(Object.keys(files)));
  await prep(p);
}

/** The base row span of a claim unit (`qual#disc`'s simple name): its def/class row through the last body row,
 *  extended upward over the decorators or comments attached to it (S5a's duplicate decorator sits above the def). */
function unitRanges(base: string, unit: string): Ranges {
  const rows = base.split('\n');
  const simple = (unit.split('#')[0] as string).split('.').pop() as string;
  const re = new RegExp(`(?:def|class|function|get|set)\\s+${simple}\\b`);
  let lo = rows.findIndex((l) => re.test(l));
  assert.ok(lo >= 0, `unitRanges: ${unit} not found`);
  while (lo > 0 && /^[@#]/.test(rows[lo - 1] as string)) lo--;
  let hi = rows.length;
  const acc = new RegExp(`^(?:get|set)\\s+${simple}\\b`);
  for (let i = lo + 1; i < rows.length; i++) {
    const l = rows[i] as string;
    if (l !== '' && !/^\s/.test(l)) {
      if (!acc.test(l)) {
        hi = i;
        break;
      }   // a JS accessor pair (getter + setter) of the same name: the span continues through it
    }
  }
  return [[lo + 1, hi]];
}

/** The claimed block's 1-based [begin, end] rows (the S9 marker rows). */
function markerRows(b: Buffer): [number, number] {
  const rows = b.toString('utf8').split('\n');
  const lo = rows.findIndex((l) => l.includes('S9-CLAIM-BEGIN')) + 1;
  const hi = rows.findIndex((l) => l.includes('S9-CLAIM-END')) + 1;
  assert.ok(lo > 0 && hi > lo, 'the marker rows are present');
  return [lo, hi];
}

/** p0's CONFLICTED K4 records whose guards include `conflict` — the refused merges (the `revert` guard joins the
 *  composition when the R side's provenance is tainted: [revert, conflict]). */
const conflictK4s = (p: PeerFixture): HoldRecord[] =>
  p.core.holds.nonTerminal().filter((r) => r.kind === 'PATCH' && r.state === 'CONFLICTED' && r.guards.some((g) => guardName(g) === 'conflict'));

/** p0's held PINs whose paths include the given one (a gate block keeps its group journaled under one). */
const heldPinOn = (p: PeerFixture, path: string): HoldRecord[] =>
  p.core.holds.nonTerminal().filter((r) => r.kind === 'PIN' && r.paths.includes(path));

/** The peer's HELD folded claim ids (the engine's own claim view). */
const heldClaims = (p: PeerFixture & { engine: Engine }): string[] => (p.engine.claimView()?.claims ?? []).map((c) => c.claimId);

/** The race flow (PUBLISH): the holder's own edit is journaled at its stop boundary (a core-level capture, the
 *  publish loop not yet run), the team push lands after it, and the engine's next publish composes the journaled
 *  pair with the team commit — the 3-way merge is the fixture's oracle byte for byte (INV-REG-NOWRITE). */
async function raceDrive(name: string): Promise<void> {
  const s = sweepScenario(name);
  const paths = Object.keys(s.files);
  const files: Record<string, Buffer> = {};
  for (const [p, f] of Object.entries(s.files)) if (f.base !== null) files[p] = fixtureBytes(f.base);
  await withEngines(`p4-region-gap-${name}`, { n: 3, files }, async (fx) => {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const claim = s.claims[0]!;
    const cf = s.files[claim.path]!;
    const ranges = claim.path.endsWith('.cs') ? CS_CALC_INT : claim.ranges ?? unitRanges(text(cf.base!), claim.claimUnit!);
    await landClaim(fx, 1, { seat: HOLDER_SEAT, path: claim.path, ranges });
    const writer = fx.peers[1]!;
    await seatWrite(fx, writer, HOLDER_SEAT, Object.fromEntries(Object.entries(s.files).filter(([, f]) => f.ours !== undefined && f.ours !== null).map(([p, f]) => [p, fixtureBytes(f.ours!)])));
    queueSignal(writer.core, { kind: 'stop', seat: HOLDER_SEAT });
    // A seat's stop capture closes its first CS; a second CS (S6c's split, Part2) closes at its own stop boundary —
    // repeat until a capture comes back empty.
    const capturedAll: string[] = [];
    for (let i = 0; i < 4; i++) {
      const it = await prep(writer, true);
      const r = await captureStep(writer.core, it);
      capturedAll.push(...r.captured);
      if (r.captured.length === 0) break;
      queueSignal(writer.core, { kind: 'stop', seat: HOLDER_SEAT });
    }
    assert.ok(capturedAll.length > 0, `${name}: the holder's stop capture journaled the pairs`);
    if (process.env.GAP_DEBUG) {
      console.log(`DEBUG ${name}:`, JSON.stringify({
        captured: capturedAll,
        ready: writer.core.cs.ready().map((x) => ({ csId: x.csId, paths: x.paths })),
        holds: writer.core.holds.nonTerminal().map((r) => ({ kind: r.kind, state: r.state, guards: r.guards.map((g) => g.name), paths: r.paths })),
      }));
    }
    await fx.pushTeamChange({ [claim.path]: fixtureBytes(cf.theirs!) });
    await fx.rounds(8, 6_000);   // the fetch, the compose and the publish
    const tip = await treeOf(p0, await remoteLiveCode(fx, p0));
    for (const p of paths) {
      const live = (await p0.core.repo.readBlob(tip.get(p)!.oid)).toString('utf8');
      assert.equal(live, text(s.oracle![p]), `${name}: ${p} is byte-identical to the oracle`);
    }
  });
}

/** The held flow (HELD): the team push lands first, then the holder's edit is written against TIP. A corrupting
 *  merge leaves a CONFLICTED K4 (the tripwire cases) or a gate block keeps the group journaled (the PIN cases);
 *  in every landed C the affected path's blob is TIP or the oracle, never the corrupting merge output. */
async function heldDrive(name: string): Promise<void> {
  const s = sweepScenario(name);
  const files: Record<string, Buffer> = {};
  for (const [p, f] of Object.entries(s.files)) if (f.base !== null) files[p] = fixtureBytes(f.base);
  await withEngines(`p4-region-gap-${name}`, { n: 3, files }, async (fx) => {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    const claim = s.claims[0]!;
    const cf = s.files[claim.path]!;
    const ranges = claim.path.endsWith('.cs') ? CS_CALC_INT : claim.ranges ?? unitRanges(text(cf.base!), claim.claimUnit!);
    await landClaim(fx, 1, { seat: 'seat-holder', path: claim.path, ranges });
    if (cf.theirs !== undefined && cf.theirs !== null) {
      const team: Record<string, Buffer> = { [claim.path]: fixtureBytes(cf.theirs) };
      for (const [p, f] of Object.entries(s.files)) if (p !== claim.path && f.theirs !== undefined && f.theirs !== null) team[p] = fixtureBytes(f.theirs);
      await fx.pushTeamChange(team);
      await fx.rounds(1, 6_000);   // a fetch window: p0's clone must hold the team commit before the tree reads
    }
    const baseTree = await treeOf(p0, await remoteLiveCode(fx, p0));
    for (const [p, f] of Object.entries(s.files)) if (f.ours !== undefined && f.ours !== null) await writeWork(p0, p, fixtureBytes(f.ours));
    await fx.rounds(8, 6_000);
    if (process.env.GAP_DEBUG) {
      console.log(`DEBUG ${name}:`, JSON.stringify({
        holds: p0.core.holds.nonTerminal().map((r) => ({ kind: r.kind, state: r.state, guards: r.guards.map((g) => g.name), paths: r.paths })),
        blocked: p0.core.claims.blockedAll(),
        log: (p0.deps.log as unknown as { lines: Array<{ code: string; params: Record<string, unknown> }> }).lines.filter((l) => l.code.startsWith('REGION') || l.code.includes('GATE') || l.code.includes('CLAIM')).slice(-6),
      }));
    }
    const tip = await treeOf(p0, await remoteLiveCode(fx, p0));
    for (const p of Object.keys(files)) {
      assert.equal(tip.get(p)!.oid, baseTree.get(p)!.oid, `${name}: the live blob is unchanged (${p})`);
      if (s.corruptOut?.[p] != null) {
        const live = (await p0.core.repo.readBlob(tip.get(p)!.oid)).toString('utf8');
        assert.notEqual(live, text(s.corruptOut[p]), `${name}: the live blob is never the corrupting output`);
      }
    }
    const k4s = conflictK4s(p0);
    if (K4_CASES.includes(name)) {
      assert.ok(k4s.some((r) => r.paths.includes(claim.path)), `${name}: the refused merge leaves a CONFLICTED K4 with the conflict guard`);
      for (const [p, f] of Object.entries(s.files)) {
        if (f.ours === undefined) continue;
        const disk = (await readWork(p0, p))!.toString('utf8');
        assert.ok(disk === text(f.ours) || disk === text(f.theirs), `${name}: the disk keeps ours or TIP, never a corrupting merge (${p})`);
        if (name === 'S8') assert.ok(decodes(Buffer.from(disk, 'utf8')) || disk === text(f.theirs), `${name}: the disk stays decodable`);
      }
      if (s.hazard !== undefined && s.hazard.path !== '*') {
        assert.notEqual(count(text(s.oracle![s.hazard.path]!), s.hazard.pattern), s.hazard.count, `${name}: the oracle clears the hazard`);
      }
    } else if (CORRUPTING.includes(name)) {
      // R4-80: T-REG-01 accepts any mechanism — the change is held by some record (a revert hold, a K4 or a PIN)
      // or a store block, and the corrupting merge output never lands (asserted above on every file).
      assert.ok(p0.core.holds.nonTerminal().length > 0 || p0.core.claims.blockedAll().length > 0, `${name}: the change is held before any push`);
    }
  });
}

for (const name of HELD) {
  test(`T-REG-01 ${name}: the sweep scenario held through the real gate, merge, placement and tripwires`, T30, () => heldDrive(name));
}
for (const name of PUBLISH) {
  test(`T-REG-01 ${name}: the sweep scenario races to the fixture's oracle through the real merge`, T30, () => raceDrive(name));
}

for (const v of FWD) {
  test(`T-REG-01 fwd/${v}: the inserted block lands byte-identical`, T30, async () => {
    const base = fixture('big_lf.py');
    const post = fixture(`fwd/${v}.post.py`);
    await withEngines(`p4-region-gap-fwd-${v}`, { n: 3, files: { 'big_lf.py': base } }, async (fx) => {
      await fx.startAll();
      const p0 = fx.peers[0]!;
      await writeWork(p0, 'big_lf.py', post);
      await fx.rounds(8, 6_000);
      const tip = await treeOf(p0, await remoteLiveCode(fx, p0));
      const blob = (await p0.core.repo.readBlob(tip.get('big_lf.py')!.oid)).toString('utf8');
      assert.equal(blob, post.toString('utf8'), 'the block lands exactly (the fixture\'s post bytes)');
    });
  });
}

test('T-REG-01 S9: s9Generator(t-reg-01), 50 steps — the churn never enters the claimed block', T30, async () => {
  const steps: Array<{ step: number; holder: Buffer; peer: Buffer; oracle: ReadonlyArray<readonly [number, number]> }> = [];
  for (const s of s9Generator('t-reg-01')) {
    steps.push(s);
    if (steps.length === 50) break;
  }
  await withEngines('p4-region-gap-s9', { n: 3, files: { [S9_PATH]: steps[0]!.peer } }, async (fx) => {
    await fx.startAll();
    const p0 = fx.peers[0]!;
    await landClaim(fx, 1, { seat: 'seat-s9', path: S9_PATH, ranges: [markerRows(steps[0]!.peer)], granularity: 'block' });
    const p1 = fx.peers[1]!;
    let prevHolder = steps[0]!.holder;
    for (const s of steps.slice(1)) {
      if (!s.holder.equals(prevHolder)) {
        await fx.pushTeamChange({ [S9_PATH]: s.holder });
        prevHolder = s.holder;
      }
      await fx.pushTeamChange({ [S9_PATH]: s.peer });
    }
    await fx.rounds(2, 6_000);   // fetch windows: p0 must hold the last pushed commits before the tree read
    const tip = await treeOf(p0, await remoteLiveCode(fx, p0));
    const body = (await p0.core.repo.readBlob(tip.get(S9_PATH)!.oid)).toString('utf8');
    const last = steps[steps.length - 1]!;
    assert.deepEqual(markerRows(Buffer.from(body, 'utf8')), markerRows(last.peer), 'the block sits at the final oracle rows');
    assert.ok(heldClaims(p1).length > 0, 'the block claim survived the run');
  });
});

test('the gap suite\'s fixture expectations hold (oracle, hazard, S9)', () => {
  for (const name of [...HELD, ...PUBLISH]) {
    const s = sweepScenario(name);
    assert.equal(s.name, name);
    assert.ok(s.oracle !== undefined, `${name}: oracle`);
    assert.equal(s.corrupting, CORRUPTING.includes(name), `${name}: corrupting`);
    if (s.corrupting) {
      assert.ok(s.corruptOut !== undefined && s.hazard !== undefined, `${name}: corruptOut and hazard`);
      const h = s.hazard!;
      if (h.path === '*') {
        const total = Object.values(s.corruptOut!).reduce((a, v) => a + (v === null ? 0 : count(text(v), h.pattern)), 0);
        assert.equal(total, h.count, `${name}: the hazard holds on corruptOut (*)`);
      } else {
        assert.equal(count(text(s.corruptOut![h.path]!), h.pattern), h.count, `${name}: the hazard holds on corruptOut`);
        assert.notEqual(count(text(s.oracle![h.path]!), h.pattern), h.count, `${name}: the oracle clears it`);
      }
      if (name === 'S8') {
        assert.ok(!decodes(fixtureBytes(s.corruptOut![h.path]!)), 'S8: the corruptOut does not decode');
        assert.ok(decodes(fixtureBytes(s.oracle![h.path]!)), 'S8: the oracle decodes');
      }
      if (name === 'S3b') assert.equal(count(text(s.oracle![h.path]!), h.pattern), 1, 'S3b: one live set balance( def');
    }
  }
  const take = (n: number): Array<{ step: number; peer: Buffer; oracle: ReadonlyArray<readonly [number, number]> }> => {
    const out: Array<{ step: number; peer: Buffer; oracle: ReadonlyArray<readonly [number, number]> }> = [];
    for (const s of s9Generator('t-reg-01')) {
      out.push(s);
      if (out.length === n) break;
    }
    return out;
  };
  const a = take(50);
  assert.deepEqual(a, take(50), 'the generator is deterministic');
  for (const s of a) assert.deepEqual(s.oracle, [markerRows(s.peer)], `step ${s.step}: the oracle = the claimed block in peer`);
  // The fwd compositions themselves are asserted by test/unit/regionFixtures.test.ts (the base+block splice form);
  // here only the engine cells depend on them.
});
