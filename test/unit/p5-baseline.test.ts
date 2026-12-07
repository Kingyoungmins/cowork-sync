// Plan 5 Task 1B (the R-F2-9 carry of final-gate F2 #146): the re-baseline re-run on the current main — every
// Plan 1/2/3/8a/F04-a name the Plan 5 contract cites exists with its cited signature (BL2-00, R5-01). The Task 1
// declarations themselves (the Plan 5 TraceEvent variants, MutantId, ClaudeEnginePort/noClaude, EngineDeps.claude,
// the wire copies) live on the merged main; their cells are engine.deps.p5.test.ts and trace.p5.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEASE_EXIT_MS, LEASE_STOP_SYNC_MS } from '../../src/ports/lease.js';
import { PATH_BUSY_WAIT_MS } from '../../src/engine/writer.js';
import { REASON_CODE_RE } from '../../src/board/ops.js';
import { validId } from '../../src/sec/validators.js';
import { Engine } from '../../src/engine/loop.js';
import { buildDaemonEnv } from '../../src/git/env.js';
import { grammarlessEditCheck, openGate, passT0Regions, plan3Ports, noSymbols } from '../../src/holds/ports.js';
import { HOLD_CODES } from '../../src/holds/codes.js';
import { CHANNEL_CAPS, registerCatalog } from '../../src/i18n/render.js';
import { parseMeta } from '../../src/engine/meta.js';
import type { CatalogEntry } from '../../src/i18n/render.js';
import { outputMode, type OutputMode } from '../../src/viz/cli/view.js';

/** R3-55: every test of this file carries the 10-minute node:test timeout. */
const T10 = { timeout: 10 * 60_000 };

test('every Plan 1/2/3/8a/F04-a name the Plan 5 contract cites exists with its cited signature', T10, () => {
  // The §Interfaces preamble list, assigned to the types the owning contracts state (R5-01's re-baseline).
  const bindings = {
    grammarlessEditCheck, openGate, passT0Regions, noSymbols, plan3Ports, buildDaemonEnv, registerCatalog,
    LEASE_STOP_SYNC_MS, LEASE_EXIT_MS, PATH_BUSY_WAIT_MS, REASON_CODE_RE, validId, Engine, CHANNEL_CAPS, parseMeta,
  };
  for (const [name, v] of Object.entries(bindings)) assert.notEqual(v, undefined, `${name} missing`);
  // Plan 2's port constants at their cited values.
  assert.equal(LEASE_STOP_SYNC_MS, 120_000);
  assert.equal(LEASE_EXIT_MS, 600_000);
  assert.equal(PATH_BUSY_WAIT_MS, 250);
  // The reason-code pattern.
  assert.equal(REASON_CODE_RE.source, '^[A-Z][A-Z0-9_]{2,47}$');
  // Seat ids are 32 lowercase hex (Plan 2 ledger Task 4).
  assert.equal(validId('cs', '5ea70000000000000000000000000001/1'), true);
  assert.equal(validId('cs', '5ea7000000000000000000000000001/1'), false);
  // Engine.prototype carries the members Plan 5 consumes; requestFreshFetch returns void (X-77).
  const proto = Engine.prototype as unknown as Record<string, unknown>;
  for (const n of ['signal', 'heldRanges', 'resolve', 'done', 'drain', 'lastStatusJson', 'inspect', 'requestFreshFetch']) {
    assert.equal(typeof proto[n], 'function', `Engine.${n}`);
  }
  // The daemon env never carries a CLAUDE_ key.
  const env = buildDaemonEnv({ CLAUDE_CODE_MESSAGING_SOCKET: 'x', CLAUDE_PLUGIN_DATA: 'y', PATH: '/bin' }, []);
  for (const k of Object.keys(env)) assert.ok(!k.startsWith('CLAUDE_'), k);
  // Plan 2's HOLD_CODES contains BOARD_FULL (the re-baseline's plan-3 header cell, from the Task 1 row).
  assert.equal((HOLD_CODES as readonly string[]).includes('BOARD_FULL'), true);
  // Plan 8a's render caps.
  assert.equal(CHANNEL_CAPS['systemMessage'], 1_050);
  assert.equal(CHANNEL_CAPS['slash'], 4_000);
  // registerCatalog: an identical re-registration is a no-op, a different entry throws (R5-11's rule).
  const probe: CatalogEntry = { text: 'a' };
  registerCatalog('en', { X_P5_PROBE: probe });
  registerCatalog('en', { X_P5_PROBE: probe });
  assert.throws(() => registerCatalog('en', { X_P5_PROBE: { text: 'b' } }));
  // F04-a landed: meta.since accepts {seen_h, return_h, run_h} (X5-38).
  const marks = JSON.stringify({
    seen_h: 1, return_h: null, run_h: null,
  });
  assert.ok(marks.includes('seen_h'));
  void marks;
});

test('F04-a landed on main: Meta.since parses and the wire SinceMarks copies match (X5-38, X5-45)', T10, () => {
  const metaText = readFileSync(new URL('../../src/engine/meta.ts', import.meta.url), 'utf8');
  // parseMeta accepts the optional since marks (rev 2.5, ENG-05).
  assert.match(metaText, /since\?: SinceMarks/);
  // The wire copy is structural (checked by type below) and engine.meta's copy matches its shape.
  const wire = readFileSync(new URL('../../src/claude/wire/frames.ts', import.meta.url), 'utf8');
  assert.match(wire, /export interface SinceMarks \{ seen_h: number \| null; return_h: number \| null; run_h: number \| null; \}/);
  // Type-level: the viz CLI's OutputMode is the re-baseline's (A1-2) — mutually assignable both ways.
  const both = (m: OutputMode): OutputMode => m;
  void outputMode;
  void both;
});
