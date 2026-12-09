// Plan 5 Task 17 (R2-L1, R1-954; 11 §3.2 InboxPoster row): the Inbox stub has the measured host wire behaviour (glossary §25 F1, F2):
// it accepts only an auth line with the right token followed by user lines, drops every other frame, closes ≈ 2 ms after a missing or
// wrong auth line, never writes a byte back, and delivers an accepted frame through the host turn model (mid-turn after the current tool
// result, idle as a new turn with a new prompt_id); withhold, refuse and refuse-burst modes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConnection, type Socket } from 'node:net';
import { performance } from 'node:perf_hooks';
import { createInbox } from '../../src/ports/inbox.js';
import { HostTurns, InboxStub, type FiredPrompt } from '../fakehost/inboxStub.js';

const userLine = (text: string): string => `${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`;
const authLine = (token: string): string => `${JSON.stringify({ type: 'auth', token })}\n`;
const tick = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/** A raw client: what it received back and when its connection closed (performance.now()). */
async function raw(path: string): Promise<{ sock: Socket; received: () => number; closedAt: () => number | null }> {
  const sock = createConnection(path);
  let received = 0;
  let closedAt: number | null = null;
  sock.on('data', (d: Buffer) => { received += d.length; });
  sock.on('error', () => undefined);
  sock.on('close', () => { closedAt = performance.now(); });
  await new Promise<void>((r) => sock.once('connect', () => r()));
  return { sock, received: () => received, closedAt: () => closedAt };
}

test('the stub accepts only auth then user lines, drops other frames, closes ≈ 2 ms after a missing or wrong auth, and never writes back', async () => {
  const delivered: string[] = [];
  const stub = new InboxStub({ mode: 'accept', token: 'T-good', deliver: async (t) => { delivered.push(t); } });
  await stub.ready;
  try {
    // 100 frames on one authenticated connection: user lines delivered, a message frame and plain text dropped, 0 bytes back.
    const c = await raw(stub.socketPath);
    c.sock.write(authLine('T-good'));
    for (let i = 0; i < 99; i++) {
      if (i % 3 === 0) c.sock.write(userLine(`u${i}`));
      else if (i % 3 === 1) c.sock.write(`${JSON.stringify({ type: 'message', message: { role: 'user', content: `m${i}` } })}\n`);
      else c.sock.write(`plain text ${i}\n`);
    }
    for (let k = 0; k < 200 && delivered.length < 33; k++) await tick(5);
    assert.deepEqual(delivered, Array.from({ length: 33 }, (_, j) => `u${3 * j}`));
    assert.equal(c.closedAt(), null, 'dropped frames do not close an authenticated connection');
    assert.equal(c.received(), 0);
    assert.equal(stub.bytesWritten(), 0);
    c.sock.destroy();
    // A wrong token and a missing auth line: closed within 10 ms of the bad line, nothing delivered.
    for (const first of [authLine('T-bad'), userLine('no auth')]) {
      const b = await raw(stub.socketPath);
      const at = performance.now();
      b.sock.write(first);
      b.sock.write(userLine('after a bad first line'));
      for (let k = 0; k < 100 && b.closedAt() === null; k++) await tick(1);
      const closed = b.closedAt();
      assert.notEqual(closed, null);
      assert.ok((closed as number) - at < 10, `closed ${(closed as number) - at} ms after the bad line`);
      assert.equal(b.received(), 0);
    }
    assert.equal(delivered.length, 33);
    assert.equal(stub.bytesWritten(), 0);
  } finally {
    await stub.close();
  }
});

test('an accepted frame is delivered as a UserPromptSubmit with the raw text: mid-turn after the current tool result, idle as a new turn with a new prompt_id', async () => {
  const fired: FiredPrompt[] = [];
  let n = 0;
  const turns = new HostTurns(async (p) => { fired.push(p); }, () => `prompt-${++n}`);
  const stub = new InboxStub({ mode: 'accept', token: 'T', deliver: (t) => turns.inject(t) });
  await stub.ready;
  const poster = createInbox({ frame: 'user' });
  try {
    // Idle: a new turn with a new prompt_id, the raw text as the prompt.
    assert.equal(await poster.post(stub.socketPath, 'T', 'ring  "one"\n'), 'sent');
    assert.deepEqual(fired, [{ prompt_id: 'prompt-1', prompt: 'ring  "one"\n', midTurn: false }]);
    assert.equal(turns.state(), 'mid_turn');
    turns.endTurn();
    // Mid-turn inside a tool call: nothing until the tool result, then in the same turn (same prompt_id).
    const pid = turns.beginTurn('a human prompt');
    turns.toolStart();
    assert.equal(await poster.post(stub.socketPath, 'T', 'ring two'), 'sent');
    assert.equal(fired.length, 1, 'held until the current tool result');
    await turns.toolEnd();
    assert.deepEqual(fired[1], { prompt_id: pid, prompt: 'ring two', midTurn: true });
    turns.endTurn();
    assert.equal(turns.state(), 'idle');
  } finally {
    await stub.close();
  }
});

test('withhold, refuse (close within 100 ms) and refuse-burst modes', async () => {
  const delivered: string[] = [];
  const poster = createInbox({ frame: 'user' });
  // withhold: the post sees an open connection (sent) and nothing is delivered until released.
  const hold = new InboxStub({ mode: 'withhold', token: 'T', deliver: async (t) => { delivered.push(t); } });
  await hold.ready;
  try {
    assert.equal(await poster.post(hold.socketPath, 'T', 'held'), 'sent');
    await tick(20);
    assert.equal(delivered.length, 0);
    assert.deepEqual(hold.withheld(), ['held']);
  } finally {
    await hold.close();
  }
  // refuse: closed within 100 ms of the user line (the post reads refused), nothing delivered.
  const refuse = new InboxStub({ mode: 'refuse', token: 'T', deliver: async (t) => { delivered.push(t); } });
  await refuse.ready;
  try {
    const c = await raw(refuse.socketPath);
    const at = performance.now();
    c.sock.write(authLine('T'));
    c.sock.write(userLine('refused'));
    for (let k = 0; k < 200 && c.closedAt() === null; k++) await tick(1);
    assert.ok(c.closedAt() !== null && (c.closedAt() as number) - at < 100);
    assert.equal(await poster.post(refuse.socketPath, 'T', 'refused too'), 'refused');
    assert.equal(delivered.length, 0);
  } finally {
    await refuse.close();
  }
  // refuse_burst: 5 posts in a burst, posts 2–5 refused; the first one delivered.
  const burst = new InboxStub({ mode: 'refuse_burst', token: 'T', deliver: async (t) => { delivered.push(t); } });
  await burst.ready;
  try {
    const results: string[] = [];
    for (let i = 1; i <= 5; i++) results.push(await poster.post(burst.socketPath, 'T', `b${i}`));
    assert.deepEqual(results, ['sent', 'refused', 'refused', 'refused', 'refused']);
    assert.deepEqual(delivered, ['b1']);
    assert.equal(burst.bytesWritten(), 0);
  } finally {
    await burst.close();
  }
});
