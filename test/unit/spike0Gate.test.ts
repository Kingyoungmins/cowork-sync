// Plan 5 Task 17 (R2-L6, TST-27, A17-3): spike0Gate maps the changed paths of a PR to the TST-27 host-dependent areas and
// fails SPIKE0_INCOMPLETE while an item one of those areas depends on is neither PASS nor FAIL-and-routed in docs/spikes/SPIKE-0.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spike0Gate } from '../../tools/ci/spike0-gate.js';

const report = (rows: Record<string, string>): string => [
  '# SPIKE-0',
  '',
  '| Item | Verdict | Notes |',
  '| --- | --- | --- |',
  ...Object.entries(rows).map(([item, verdict]) => `| ${item} | ${verdict} | - |`),
  '',
].join('\n');

test('a PR touching an area with an item that is not PASS or FAIL-and-routed fails SPIKE0_INCOMPLETE', () => {
  const doorbell = ['src/claude/client/mcp/doorbell.ts'];
  assert.deepEqual(spike0Gate(doorbell, report({ c: 'INCOMPLETE', d: 'PASS' })), { fail: 'SPIKE0_INCOMPLETE', items: ['c'] });
  assert.deepEqual(spike0Gate(doorbell, report({ c: 'PASS', d: 'FAIL-and-routed' })), { pass: true });
  // A plain FAIL (not routed) and NOT DONE do not satisfy TST-27; an item missing from the table is INCOMPLETE.
  assert.deepEqual(spike0Gate(doorbell, report({ c: 'FAIL', d: 'NOT DONE' })), { fail: 'SPIKE0_INCOMPLETE', items: ['c', 'd'] });
  assert.deepEqual(spike0Gate(doorbell, report({ d: 'PASS' })), { fail: 'SPIKE0_INCOMPLETE', items: ['c'] });
  // A change only under test/ (or any path outside the areas) passes whatever the report says.
  assert.deepEqual(spike0Gate(['test/unit/doorbell.test.ts', 'docs/spec/06-claude.md'], null), { pass: true });
  // No report file: every item the touched areas map to is INCOMPLETE.
  const all = ['src\\ports\\inbox.ts', 'src/claude/daemon/seatLease.ts', 'src/claude/daemon/acting.ts', 'src/claude/client/hookCore.ts'];
  assert.deepEqual(spike0Gate(all, null), { fail: 'SPIKE0_INCOMPLETE', items: ['c', 'd', 'e', 'g', 'k', 'j'] });
  assert.deepEqual(spike0Gate(all, report({ c: 'PASS', d: 'PASS', e: 'PASS', g: 'PASS', k: 'FAIL-and-routed', j: 'PASS' })), { pass: true });
});
