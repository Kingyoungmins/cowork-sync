// Plan 5 Task 14: the Doorbell (CCI-49, SEC-24, INV-CCI-TOKEN, R2-H15, R2-H16, 06 #38). The token's name is never spelled here: every
// env key is TOKEN_ENV (09 test 22, L-TOKEN).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Doorbell, TOKEN_ENV } from '../../src/claude/client/mcp/doorbell.js';
import type { InboxPoster, PostResult } from '../../src/ports/inbox.js';
import { validateFrame } from '../../src/claude/wire/schema.js';

const SOCKET = 'CLAUDE_CODE_MESSAGING_SOCKET';
const spy = (): InboxPoster & { calls: Array<[string, string, string]> } => {
  const calls: Array<[string, string, string]> = [];
  return { calls, post: async (s: string, t: string, x: string): Promise<PostResult> => { calls.push([s, t, x]); return 'sent'; } };
};

test('Doorbell reads the socket and token once, from its own env, into memory', async () => {
  const reads: string[] = [];
  const raw: Record<string, string | undefined> = { [SOCKET]: 'sock-1', [TOKEN_ENV]: 'COWORK_CANARY_TOKEN_u1' };
  const env = new Proxy(raw, { get: (o, k) => { if (typeof k === 'string') reads.push(k); return o[k as string]; } });
  const inbox = spy();
  const d = new Doorbell(env, inbox);
  assert.equal(reads.filter((k) => k === TOKEN_ENV).length, 1);
  assert.equal(d.messagingPresent, true);
  await d.post('a');
  await d.post('b');
  assert.equal(reads.filter((k) => k === TOKEN_ENV).length, 1, 'no read after the constructor');
  assert.deepEqual(inbox.calls.map((c) => c[1]), ['COWORK_CANARY_TOKEN_u1', 'COWORK_CANARY_TOKEN_u1']);
  assert.equal(new Doorbell({ [TOKEN_ENV]: 'x' }, spy()).messagingPresent, false);
  assert.equal(new Doorbell({ [SOCKET]: '' }, spy()).messagingPresent, false);
});

test('a text beginning with / is never posted', async () => {
  const inbox = spy();
  const d = new Doorbell({ [SOCKET]: 'sock-1', [TOKEN_ENV]: 't' }, inbox);
  assert.equal(await d.post('/cowork save x'), 'error');
  assert.equal(inbox.calls.length, 0);
  assert.equal(await d.post(' /cowork save x'), 'sent');
  assert.equal(inbox.calls.length, 1);
  assert.equal(await new Doorbell({}, inbox).post('hi'), 'error', 'no socket: nothing posted');
  assert.equal(inbox.calls.length, 1);
});

test('the poster gets only this session\'s socket', async () => {
  const inbox = spy();
  const d = new Doorbell({ [SOCKET]: 'own-socket', [TOKEN_ENV]: 't', OTHER_SOCKET: 'x' }, inbox);
  for (const t of ['a', 'b', 'c']) await d.post(t);
  assert.deepEqual(inbox.calls.map((c) => c[0]), ['own-socket', 'own-socket', 'own-socket']);
  // The ring frame carries no socket or token field: a frame with either is refused by the schema.
  const ring = { t: 'ring', event_ids: ['e1'], text: 'x', nonce: 'cws-0123456789abcdef' };
  assert.equal(validateFrame('session', 's2c', ring) !== null, true);
  assert.equal(validateFrame('session', 's2c', { ...ring, socket: 'own-socket' }), null);
  assert.equal(validateFrame('session', 's2c', { ...ring, token: 't' }), null);
});
