// tools/ci/spike0-gate.ts — Plan 5 Task 17 (R2-L6, TST-27, A17-3): the SPIKE0_INCOMPLETE status check.
//
// 11-testing TST-27: a PR that implements a host-dependent area must not merge until every SPIKE-0 item that area depends on is PASS or
// FAIL-and-routed in the committed report docs/spikes/SPIKE-0.md. spike0Gate maps the PR's changed paths to the TST-27 areas (A17-3's
// path-to-item map below), reads the item status table of the report and fails with the items that are not satisfied. A path outside
// the map (tests, docs, any other source file) asks for nothing. No report (null) means every mapped item is INCOMPLETE.
//
// The report's item status table: every markdown table row whose first cell is an item id (a…k, i-a, i-b) and whose second cell is its
// verdict (PASS, FAIL-and-routed, FAIL, INCOMPLETE, NOT DONE; 11-testing §2 "SPIKE-0 report"). Only PASS and FAIL-and-routed satisfy
// TST-27; an item missing from the table is INCOMPLETE. Task 18 wires this file as a CI status check.
//
// Usage: tsx tools/ci/spike0-gate.ts <changed path>... — reads docs/spikes/SPIKE-0.md from the repository root, prints the verdict and
// exits 1 on SPIKE0_INCOMPLETE.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Spike0Verdict = { pass: true } | { fail: 'SPIKE0_INCOMPLETE'; items: string[] };

/** A17-3: the TST-27 areas Plan 5 implements, each with the items it depends on (in TST-27's area order). */
const AREAS: ReadonlyArray<{ area: string; items: readonly string[]; paths: readonly string[] }> = [
  { area: 'doorbell and inbox wiring', items: ['c', 'd'], paths: ['src/ports/inbox.ts', 'src/claude/client/mcp/doorbell.ts', 'src/claude/daemon/ring.ts'] },
  { area: 'daemon spawn and lifetime', items: ['e'], paths: ['src/claude/client/spawn.ts', 'src/claude/daemon/liveness.ts', 'src/claude/daemon/seatLease.ts'] },
  {
    area: 'human-verb evidence and slash-mode detection', items: ['g', 'k'],
    paths: ['src/entry/hook.ts', 'src/claude/daemon/evidence.ts', 'src/claude/daemon/acting.ts', 'src/claude/client/cliClient.ts'],
  },
  { area: 'hook latency gates', items: ['j'], paths: ['src/claude/daemon/gate.ts', 'src/claude/client/hookCore.ts'] },
];

const ITEM = /^(?:[a-hjk]|i-a|i-b)$/;
const SATISFIED: ReadonlySet<string> = new Set(['PASS', 'FAIL-and-routed']);

/** The verdict of every item the report's table names (the first row naming an item wins). */
function verdicts(reportText: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of reportText.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('|')) continue;
    const cells = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim().replace(/^`(.*)`$/, '$1').replace(/^\*\*(.*)\*\*$/, '$1'));
    const [item, verdict] = cells;
    if (item === undefined || verdict === undefined || !ITEM.test(item) || out.has(item)) continue;
    out.set(item, verdict);
  }
  return out;
}

export function spike0Gate(changed: readonly string[], reportText: string | null): Spike0Verdict {
  const norm = new Set(changed.map((p) => p.replace(/\\/g, '/').replace(/^\.\//, '')));
  const needed: string[] = [];
  for (const a of AREAS) {
    if (!a.paths.some((p) => norm.has(p))) continue;
    for (const i of a.items) if (!needed.includes(i)) needed.push(i);
  }
  const table = reportText === null ? new Map<string, string>() : verdicts(reportText);
  const items = needed.filter((i) => !SATISFIED.has(table.get(i) ?? 'INCOMPLETE'));
  return items.length === 0 ? { pass: true } : { fail: 'SPIKE0_INCOMPLETE', items };
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  let reportText: string | null = null;
  try {
    reportText = readFileSync(resolve(repo, 'docs', 'spikes', 'SPIKE-0.md'), 'utf8');
  } catch {
    reportText = null;
  }
  const v = spike0Gate(process.argv.slice(2), reportText);
  if ('pass' in v) {
    process.stdout.write('spike0-gate: pass\n');
  } else {
    process.stdout.write(`spike0-gate: ${v.fail} items ${v.items.join(', ')}\n`);
    process.exitCode = 1;
  }
}
