// Plan 5 Task 9: diedWithHost (CCI-51 doctor condition, R2-I2; 06 §3.17.2, 06 test 43 died-with-host part) — the previous
// daemon ended without its final status write and its last heartbeat lies ≤ 5 s after the last SessionEnd its log recorded,
// with no seat hook logged after that SessionEnd (both on that daemon's own monotonic clock).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diedWithHost, readPrevDaemonLog } from '../../src/claude/daemon/liveness.js';
import type { StatusJson } from '../../src/engine/status.js';

const status = (over: Partial<StatusJson>): StatusJson => ({
  v: 1, state: 'ok', freeze_reasons: [], publish_pause: null as never, branch: 'main', peer_id: 'p', plugin_version: '0.6.0',
  heartbeat_mono_ms: 0, loop_period_ms: 2_500, last_fetch_age_ms: null, last_push_age_ms: null,
  pending: { cs_ready: 0, cs_open: 0, holds_active: 0, holds_local_only: 0, incoming: 0, not_converged: [] },
  claims_held: 0, requests_in: 0, requests_out: 0, adopt: { state: 'current', reasons: [] }, message_code: null, message_params: {}, ...over,
});

test('killed ≤ 5 s after SessionEnd → DAEMON_DIED_WITH_HOST; a crash 60 s later → none', () => {
  const se = [{ code: 'SESSION_END', mono: 100_000 }];
  assert.equal(diedWithHost(se, status({ heartbeat_mono_ms: 104_999 })), true);
  assert.equal(diedWithHost(se, status({ heartbeat_mono_ms: 105_001 })), false);
  assert.equal(diedWithHost(se, status({ heartbeat_mono_ms: 160_000 })), false, 'a crash 60 s later');
  assert.equal(diedWithHost([...se, { code: 'SEAT_HOOK', mono: 101_000 }], status({ heartbeat_mono_ms: 104_999 })), false, 'a hook after the SessionEnd');
  assert.equal(diedWithHost(se, status({ state: 'down', heartbeat_mono_ms: 104_999 })), false, 'a clean exit wrote down');
  assert.equal(diedWithHost([], status({ heartbeat_mono_ms: 104_999 })), false, 'no SESSION_END line');
  assert.equal(diedWithHost(se, null), false, 'no status.json');
  // The last SessionEnd (in log order) decides: an earlier one followed by a hook, then a later one with the heartbeat inside its window.
  assert.equal(diedWithHost([{ code: 'SESSION_END', mono: 50_000 }, { code: 'SEAT_HOOK', mono: 60_000 }, ...se], status({ heartbeat_mono_ms: 102_000 })), true);
  assert.equal(diedWithHost([...se, { code: 'SESSION_END', mono: 200_000 }], status({ heartbeat_mono_ms: 104_999 })), false, 'the newest SessionEnd is the reference');
});

test('readPrevDaemonLog keeps only the last daemon\'s SESSION_END and SEAT_HOOK lines with a numeric mono; a bad line is skipped', () => {
  const text = [
    JSON.stringify({ t: 0, level: 'info', code: 'SESSION_END', params: { seat: 'old', mono: 9_000_000 } }),
    JSON.stringify({ t: 1, level: 'info', code: 'DAEMON_START', params: { pid: 1 } }),
    JSON.stringify({ t: 2, level: 'info', code: 'SESSION_END', params: { seat: 'a', mono: 100_000 } }),
    '{not json',
    JSON.stringify({ t: 3, level: 'info', code: 'SEAT_HOOK', params: { seat: 'a', mono: 'x' } }),
    JSON.stringify({ t: 4, level: 'info', code: 'SEAT_HOOK', params: { seat: 'a', mono: 101_000 } }),
    '',
  ].join('\n');
  assert.deepEqual(readPrevDaemonLog(Buffer.from(text, 'utf8')), [{ code: 'SESSION_END', mono: 100_000 }, { code: 'SEAT_HOOK', mono: 101_000 }]);
});
