// Plan 5 Task 14: realInbox against the stub inbox socket (real node:net, real clock) — 06 #38, R2-H16, 11 §3.2 InboxPoster row, R5-64 (M45).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInbox, realInbox, type InboxPoster } from '../../src/ports/inbox.js';
import { inboxFor } from '../../src/claude/client/mcp/server.js';
import { realClock } from '../../src/ports/clock.js';
import { inboxSocket } from '../helpers/inboxSocket.js';

const settle = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const AUTH = '{"type":"auth","token":"COWORK_CANARY_TOKEN_1"}';

/** 06 §3.16.5: exactly the auth line, then exactly one user line, and no session_id anywhere. */
function authThenUser(lines: readonly string[], text: string): boolean {
  return lines.length === 2 && lines[0] === AUTH && lines[1] === JSON.stringify({ type: 'user', message: { role: 'user', content: text } })
    && !lines.some((l) => l.includes('session_id'));
}

async function postOnce(poster: InboxPoster, text: string): Promise<{ r: string; lines: string[] }> {
  const s = await inboxSocket('open');
  try {
    const r = await poster.post(s.path, 'COWORK_CANARY_TOKEN_1', text);
    await settle(20);
    return { r, lines: s.lines() };
  } finally {
    await s.close();
  }
}

test('auth first, then exactly one user line with no session_id', async () => {
  const { r, lines } = await postOnce(realInbox, 'hello');
  assert.equal(r, 'sent');
  assert.deepEqual(lines, [AUTH, '{"type":"user","message":{"role":"user","content":"hello"}}']);
  assert.ok(authThenUser(lines, 'hello'));
});

test('open 100 ms → sent; closed within 100 ms → refused; no listener → error', async () => {
  const open = await inboxSocket('open');
  const t0 = realClock.monoMs();
  assert.equal(await createInbox({ frame: 'user', clock: realClock }).post(open.path, 't', 'x'), 'sent');
  assert.ok(realClock.monoMs() - t0 >= 100, 'sent only after the 100 ms observation');
  await open.close();
  const closing = await inboxSocket({ close_after: 30 });
  assert.equal(await realInbox.post(closing.path, 't', 'x'), 'refused');
  await closing.close();
  const none = await inboxSocket('none');
  assert.equal(await realInbox.post(none.path, 't', 'x'), 'error');
});

test('the post never reads a byte back', async () => {
  const s = await inboxSocket('open', { writeBack: Buffer.from('ab\ncd') });
  try {
    assert.equal(await realInbox.post(s.path, 't', 'x'), 'sent');
  } finally {
    await s.close();
  }
});

test('M45 site: createInbox({frame: \'message\'}) writes a message frame, and the auth-then-user assertion fails', async () => {
  const mutant = await postOnce(createInbox({ frame: 'message' }), 'hello');
  assert.equal(JSON.parse(mutant.lines[1]!).type, 'message');
  assert.equal(authThenUser(mutant.lines, 'hello'), false, 'the assertion kills M45');
  assert.equal(authThenUser((await postOnce(realInbox, 'hello')).lines, 'hello'), true);
  // dist/mcp.js's selection (src/entry/mcp.ts calls inboxFor): M45 only under the variable in a test build, realInbox without it.
  assert.equal(inboxFor({}), realInbox);
  const selected = inboxFor({ COWORK_TEST_MUTANT: 'M45' });
  assert.notEqual(selected, realInbox);
  assert.equal(JSON.parse((await postOnce(selected, 'hello')).lines[1]!).type, 'message');
});
