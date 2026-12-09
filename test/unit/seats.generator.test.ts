// Plan 5 Task 17 (BL2-16, R5-16, TST-03, Q-13, OQ-19 (r3)): the `seats` op generator draws only from ctx.random (same seed, same ops),
// covers every SeatsOpKind, and the fake seats' identities come from the peer's seededRandom(`${seed}/${peer}/seat`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomHex, seededRandom, type Random } from '../../src/ports/random.js';
import { PROFILES, SEATS_OP_KINDS, type SeatsOpKind } from '../sim/generators.js';
import type { SimContext } from '../sim/harness.js';
import { MarkerModel, markerRun } from '../sim/markers.js';
import { drawSeatIdentity, SeatRoster, seatsGenerator, seatsSetup, type SeatsSimOp } from '../sim/fakeSeats.js';

/** A context holding only what next() may read: the run's Random and the peer names (anything else would throw). */
function ctxOf(seed: string, counted?: { n: number }): SimContext {
  const base = seededRandom(seed);
  const random: Random = counted === undefined ? base : { bytes: (n: number) => { counted.n++; return base.bytes(n); } } as Random;
  return Object.freeze({ seed, random, peers: [{ name: 'p0' }, { name: 'p1' }, { name: 'p2' }] }) as unknown as SimContext;
}

function opsOf(seed: string, steps = PROFILES.seats.steps): Array<string | null> {
  const ctx = ctxOf(seed);
  const g = seatsGenerator(PROFILES.seats, new MarkerModel(markerRun(seed)));
  return Array.from({ length: steps }, (_, s) => {
    const op = g.next(ctx, s) as SeatsSimOp | null;
    return op === null ? null : `${op.peer} ${op.kind} ${JSON.stringify(op.spec)}`;
  });
}

test('seatsGenerator draws only from ctx.random and gives the same op sequence for the same seed', () => {
  assert.equal(PROFILES.seats.name, 'seats');
  assert.equal(PROFILES.seats.steps, 60);
  const a = opsOf('seats-smoke-0');
  assert.deepEqual(a, opsOf('seats-smoke-0'));
  assert.notDeepEqual(a, opsOf('seats-smoke-1'));
  // Every draw goes through ctx.random: a counting Random sees draws, and the same count twice.
  const c1 = { n: 0 };
  const c2 = { n: 0 };
  for (const c of [c1, c2]) {
    const ctx = ctxOf('seats-smoke-0', c);
    const g = seatsGenerator(PROFILES.seats, new MarkerModel(markerRun('seats-smoke-0')));
    for (let s = 0; s < 60; s++) g.next(ctx, s);
  }
  assert.ok(c1.n > 60);
  assert.equal(c1.n, c2.n);
  // Every kind appears over 20 seeds; ops run only on a peer's drawn seats (0–3 per peer, peer 0 at least 1).
  const seen = new Set<SeatsOpKind>();
  for (let i = 0; i < 20; i++) {
    const seed = `seats-gen-${i}`;
    const ctx = ctxOf(seed);
    const g = seatsGenerator(PROFILES.seats, new MarkerModel(markerRun(seed)));
    for (let s = 0; s < 60; s++) {
      const op = g.next(ctx, s) as SeatsSimOp | null;
      if (op === null || op.spec.params?.['all'] === true) continue;   // the S−1 cleanup op (next test)
      seen.add(op.spec.kind);
      const counts = g.seatCounts(ctx);
      assert.ok(counts[0]! >= 1 && counts.every((n) => n >= 0 && n <= 3), `seat counts ${JSON.stringify(counts)}`);
      assert.ok(op.spec.seat < counts[op.spec.peer]!, `${seed} step ${s}: seat ${op.spec.seat} of p${op.spec.peer} (${counts[op.spec.peer]} seats)`);
      assert.equal(op.peer, `p${op.spec.peer}`);
    }
  }
  assert.deepEqual([...seen].sort(), [...SEATS_OP_KINDS].sort());
  // seatsSetup's seatsPerPeer fixes every peer's count.
  const fixed = seatsSetup('seats-smoke-0', { seatsPerPeer: 3 });
  const ctx = ctxOf('seats-smoke-0');
  fixed.options.generator!.next(ctx, 0);
  assert.deepEqual((fixed.options.generator as ReturnType<typeof seatsGenerator>).seatCounts(ctx), [3, 3, 3]);
  assert.equal(fixed.tuple.ops, 60);
  assert.equal(fixed.tuple.peers, 3);
});

test('the last step of a seats run is one Stop of every open turn, drawn from nothing (forced cleanup before quiescence)', () => {
  // A seat's open change set is captured only at its turn's end (or an edit checkpoint); a turn left open at quiescence keeps a shell
  // write on disk and out of T* forever (the seats-smoke-0 INV-CONVERGE failure). The generator ends every turn at step S−1.
  for (const steps of [60, 12]) {
    const counted = { n: 0 };
    const ctx = ctxOf('seats-smoke-0', counted);
    const g = seatsGenerator({ ...PROFILES.seats, steps }, new MarkerModel(markerRun('seats-smoke-0')));
    for (let s = 0; s < steps - 1; s++) g.next(ctx, s);
    const before = counted.n;
    const last = g.next(ctx, steps - 1) as SeatsSimOp | null;
    assert.ok(last !== null, `step ${steps - 1} is the cleanup op`);
    assert.equal(last.kind, 'seat_stop');
    assert.equal(last.peer, '*');
    assert.deepEqual(last.spec.params, { all: true });
    assert.equal(counted.n, before, 'the cleanup step draws nothing');
  }
});

test("seat ids, doorbell nonces and handshake nonces come from the peer's seededRandom", () => {
  const r = seededRandom('seats-smoke-0/p0/seat');
  const expected = [0, 1, 2].map((seat) => drawSeatIdentity(r, 'p0', seat, 1));
  const roster = new SeatRoster('seats-smoke-0', 'p0');
  const got = [0, 1, 2].map((seat) => roster.identity(seat));
  assert.deepEqual(got, expected);
  assert.match(got[0]!.seatId, /^[0-9a-f]{32}$/);
  assert.equal(new Set(got.map((x) => x.seatId)).size, 3);
  // A seat started again after a kill draws its next identity from the same stream (life 2), never from real randomness.
  const again = roster.identity(0);
  assert.deepEqual(again, drawSeatIdentity(r, 'p0', 0, 2));
  // The handshake nonces and doorbell nonces a seat draws come from the same stream: the roster's Random continues it.
  assert.equal(randomHex(roster.random, 8), randomHex(r, 8));
});
