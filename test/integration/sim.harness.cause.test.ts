// F4-162 (a4-exit): a seed that throws is recorded by the exit run as an ERROR line whose message is the thrown error's stack
// (tools/sim/run-shard.ts runSeed). runSim wraps the engine's or fixture's error in `runSim(<seed>): <message>; artifacts kept in
// <dir>` with the original as `cause` (Plan 1 Task 13), but an Error's stack never includes its cause. So the hosted exit run's three
// harness errors (exit-holds-251/478/777, `cat-file` of a missing object) all named the wrapper line in test/sim/harness.ts and never
// the call that read the missing object, and no one could classify them further. The wrapper's stack must carry the cause's stack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { removeKeptRoot } from '../helpers/tmp.js';
import type { EngineFactory } from '../sim/harness.js';
import { runSim } from '../sim/harness.js';

/** The same expression tools/sim/run-shard.ts uses to find the kept artifacts in a thrown runSim error's message. */
const KEPT = /; artifacts kept in (.+)$/s;

/** A named throw site, so the test can look for it in the recorded stack. */
function readMissingObjectForTest(): never {
  throw new Error('git cat-file blob 0000000000000000000000000000000000000000 failed (128): fatal: Not a valid object name');
}

test('a thrown fixture error keeps its own stack in the runSim error the exit run records: the stack names the throw site after "Caused by:", while the message and the kept-artifacts path stay as before', async () => {
  const thrower: EngineFactory = (_ctx, peer) => ({
    peer,
    async step(ctx) { if (ctx.opLog.length >= 3) readMissingObjectForTest(); },
  });
  let dir: string | undefined;
  await assert.rejects(runSim({ seed: 'harness-cause', peers: 1, ops: 5 }, thrower, []), (e: Error) => {
    assert.match(e.message, /^runSim\(harness-cause\): git cat-file blob 0{40} failed \(128\): fatal: Not a valid object name; artifacts kept in /);
    dir = KEPT.exec(e.message)?.[1];
    assert.ok(e.cause instanceof Error, 'the original error is the cause');
    // run-shard records `e.stack ?? e.message` as the ERROR line's message: it must name where the original error was thrown.
    const recorded = e.stack ?? e.message;
    assert.match(recorded, /\nCaused by: Error: git cat-file blob 0{40} failed \(128\)/, `the recorded stack holds the cause: ${recorded}`);
    assert.match(recorded, /Caused by:[\s\S]*\bat readMissingObjectForTest\b/, `the recorded stack names the throw site: ${recorded}`);
    return true;
  });
  try {
    assert.ok(dir !== undefined && existsSync(join(dir, 'op-log.jsonl')), `the kept-artifacts path still parses from the message: ${String(dir)}`);
  } finally {
    if (dir !== undefined) await removeKeptRoot(dir);
  }
});
