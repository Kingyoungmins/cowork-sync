// Plan 5 Task 1B (the R-F2-9 carry of final-gate F2 #146): the MutantId widen to the nine Plan 5 members beside
// Plan 2's and Plan 3's, ClaudeEnginePort/noClaude and EngineDeps.claude declared at every construction site
// (R2-L4, R5-02, X5-01 declaration half, X-114; 11 §3.9 M08 M26 M27 M37 M40 M41 M44 M45 M47).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MUTANT_IDS, isMutantId } from '../../tools/sim/seedProtocol.js';
import { noClaude, type ClaudeEnginePort, type EngineDeps, type MutantId } from '../../src/engine/deps.js';
import type { ClientMutantId, StatusHeartbeat } from '../../src/claude/wire/frames.js';
import type { StatusJson } from '../../src/engine/status.js';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };

test('MutantId accepts the nine Plan 5 members beside Plan 2\'s and Plan 3\'s (X-114)', T10, () => {
  const nine: MutantId[] = ['M08', 'M26', 'M27', 'M37', 'M40', 'M41', 'M44', 'M45', 'M47'];
  for (const m of nine) assert.ok(isMutantId(m), m);
  // Every MutantId is listed in the SIM registry (the exhaustiveness guard in seedProtocol.ts holds).
  assert.deepEqual(MUTANT_IDS.filter((m) => nine.includes(m)).sort(), [...nine].sort());
});

test('ClientMutantId is a subset of MutantId and StatusJson is assignable to StatusHeartbeat (A4-14, X5-45)', T10, () => {
  const subset: Equal<ClientMutantId, 'M08' | 'M26' | 'M27' | 'M45'> = true;
  void subset;
  const wireOk = (m: ClientMutantId): MutantId => m;      // every wire mutant is an engine mutant
  void wireOk;
  const status = (s: StatusJson): StatusHeartbeat => ({
    heartbeat_mono_ms: s.heartbeat_mono_ms, loop_period_ms: s.loop_period_ms, state: s.state,
  });
  void status;
  assert.ok(true);
});

test('noClaude keeps R5-55\'s neutral answers; EngineDeps carries the claude member', T10, () => {
  assert.equal(noClaude.txnOpen(), false);
  assert.deepEqual([...noClaude.deferred()], []);
  assert.deepEqual([...noClaude.recheck(['a'])], []);
  assert.deepEqual([...noClaude.fenced()], []);
  const before: readonly string[] = ['a'];
  assert.equal(noClaude.applied(before), undefined);
  assert.deepEqual(before, ['a']);
  // The port shape: exactly the five members (R5-55; the wire has no extra verb).
  const port: ClaudeEnginePort = noClaude;
  assert.equal(port.txnOpen(), false);
  // The deps member exists: a structural EngineDeps literal accepted with claude bound to noClaude.
  const withClaude = { claude: noClaude } satisfies Partial<EngineDeps>;
  assert.equal(withClaude['claude'], noClaude);
});
