// test/fakehost/scenarios.ts — Plan 5 Task 17 (A17-5): the per-OS FakeHost scenario list. Each scenario drives one FakeHost (its repo,
// plugin data, inbox and bundles already set up by the caller) and throws on the first broken expectation; the test files under
// test/fakehost/ hold the cells with their own setup and artifacts (R5-63).
//
// Ruling (Task 17): the list holds the scenarios whose test files exist — `nonlive` here. `faults`, `churn`, `doorbell`, `verbs`,
// `latency` and `plugin_data` need a real `daemon.js run --data-dir … --spawned` daemon per cell and are carried with their test files
// to the pre-release gate (see the Task 17 report), so the record is Partial until they land.
import { EVENTS, GATING_TOOLS, hookJson, preToolJson } from '../helpers/loaderRun.js';
import type { FakeHost } from './fakeHost.js';

export type ScenarioName = 'faults' | 'churn' | 'doorbell' | 'verbs' | 'latency' | 'nonlive' | 'plugin_data';

/** `nonlive` (06 #3): every event once in a repo without a live marker → exit 0 and no output bytes. */
async function nonlive(h: FakeHost): Promise<void> {
  const repo = h.opts.repo;
  for (const [i, event] of EVENTS.entries()) {
    const extra = event === 'PreToolUse' ? preToolJson(GATING_TOOLS[i % GATING_TOOLS.length]!, repo)
      : event === 'UserPromptExpansion' ? hookJson(event, repo, { prompt: '/cowork status', command_args: 'status' }) : {};
    const c = await h.hook(event, extra);
    if (c.exit !== 0 || c.stdout !== '' || c.stderr !== '') throw new Error(`nonlive: ${event} exit ${String(c.exit)} printed ${JSON.stringify(c.stdout + c.stderr)}`);
  }
}

export const SCENARIOS: Readonly<Partial<Record<ScenarioName, (h: FakeHost) => Promise<void>>>> = Object.freeze({ nonlive });
