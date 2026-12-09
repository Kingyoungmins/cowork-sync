// test/integration/engine.freshFetch.test.ts — Plan 5 Task 11 (A11-3; X5-07 as ruled by X-77; ENG-13 (a), BL2-07 (a)):
// Engine.freshFetch(): Promise<void> beside Plan 2's landed requestFreshFetch(): void, which stays unchanged.
// Fix round 1 (Ruling, the spec over the plan's X5-07 line): a request during a fetch JOINS it (06 §3.6.3 "starts (or joins)", ENG-13,
// 01-engine test 48 "starts none of its own"): that fetch completes after the request arrived, so its fold resolves the request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEngines } from '../helpers/engineFixture.js';
import type { Engine } from '../../src/engine/loop.js';

/** Type-level: the landed requestFreshFetch still returns void (Plan 6's createCoordinator keeps calling it), freshFetch a Promise. */
type Is<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const voidStays: Is<ReturnType<Engine['requestFreshFetch']>, void> = true;
const promiseAdded: Is<ReturnType<Engine['freshFetch']>, Promise<void>> = true;
void voidStays;
void promiseAdded;

const settledFlag = (p: Promise<void>): { done: boolean } => {
  const s = { done: false };
  void p.then(() => { s.done = true; });
  return s;
};
const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

test('freshFetch joins a fetch in flight (none of its own) and resolves after its fold; a rejected flight re-arms; an aborted waiter is removed; requestFreshFetch stays void', async () => {
  const fx = await makeEngines('fresh-fetch', { n: 1 });
  try {
    await fx.startAll();
    const p = fx.peers[0]!;
    const e = p.engine;
    const fetcher = p.core.fetcher as unknown as { impl: (...a: unknown[]) => Promise<unknown>; url: string; inFlight(): boolean };
    const real = fetcher.impl;
    // Hold the next fetch in flight.
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    fetcher.impl = async (...a: unknown[]) => { await gate; return real(...a); };
    fx.advance(2_500);
    e.requestFreshFetch();
    const it1 = e.iterate();
    for (let i = 0; i < 6_000 && !fetcher.inFlight(); i++) await new Promise((r) => { setTimeout(r, 5).unref(); });   // the iteration's git work before its fetch
    assert.ok(fetcher.inFlight(), 'a fetch is in flight');
    // Two concurrent callers while that fetch is in flight.
    const f1 = settledFlag(e.freshFetch());
    const f2 = settledFlag(e.freshFetch());
    fetcher.impl = real;
    release();
    await it1;
    await tick();
    assert.equal(f1.done, true, 'the fetch in flight completed after the request: its fold resolves it');
    assert.equal(f2.done, true, 'two concurrent callers share that fetch');
    assert.equal((e as unknown as { freshRequested: boolean }).freshRequested, false, 'the join starts no fetch of its own');
    // A call with nothing in flight: the next fetch counts.
    const f3 = settledFlag(e.freshFetch());
    fx.advance(2_500);
    await e.iterate();
    await tick();
    assert.equal(f3.done, true);
    // A joined flight that rejects (a local failure, not a network answer): the request is not stuck; the next iteration fetches for it.
    {
      let rel!: () => void;
      const g = new Promise<void>((r) => { rel = r; });
      fetcher.impl = async () => { await g; throw new Error('local failure'); };
      fx.advance(2_500);
      e.requestFreshFetch();
      const it = e.iterate().catch(() => undefined);
      for (let i = 0; i < 6_000 && !fetcher.inFlight(); i++) await new Promise((r) => { setTimeout(r, 5).unref(); });
      const f5 = settledFlag(e.freshFetch());
      fetcher.impl = real;
      rel();
      await it;
      await tick();
      assert.equal(f5.done, false, 'a rejected flight resolves nothing');
      await e.iterate();
      await tick();
      assert.equal(f5.done, true, 'the next iteration fetched for it (no skip left stuck)');
    }
    // A waiter whose caller timed out (aborted) is removed.
    {
      const ac = new AbortController();
      void e.freshFetch(ac.signal);
      ac.abort();
      assert.equal((e as unknown as { freshWaiters: unknown[] }).freshWaiters.length, 0, 'the timed-out waiter is gone');
    }
    // The remote unreachable: the promise stays pending (the caller's own 5 s timer decides).
    fetcher.url = 'file:///nonexistent/cowork-remote.git';
    const f4 = settledFlag(e.freshFetch());
    for (let i = 0; i < 3; i++) {
      fx.advance(2_500);
      await e.iterate();
    }
    await tick();
    assert.equal(f4.done, false, 'an unreachable remote resolves nothing');
  } finally {
    await fx.cleanup();
  }
});
