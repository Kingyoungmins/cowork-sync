// The claim board helper (Plan 4 Task 12; plan 1562–1566, contract addition 2): landClaim and landRelease stand
// in for Task 14's EMIT in Task 12's and Task 13's tests. A claim lands the production way — typed drafts in the
// peer's outbox (A-10), a board-only publish, the fold's own claim row (fold.ts applyClaimRow) — so every id,
// anchor and holder the gate later reads is the real folded record's.
// The seat naming: the fold keys a seat by seat_start's `seat_id` string and the claim row keeps `holder.seat`
// equal to it, while the CS-seat attribution (csAttribution) spells a seat as the 32-hex segment of `<seat>/<turn>`
// (seatOfCs). A claim of this helper therefore starts its seat under the seat's 32-hex id and claims with
// `holder.seat` = that id (REG-19's every-seat-is-the-holder check matches the attribution exactly); a human or
// recovered CS (`<peer>/human/<n>`) is the caller's `csId` choice. The friendly name is only the memo key.
import type { OpDraft } from '../../src/board/ops.js';
import { newClaimId } from '../../src/claims/store.js';
import { joinDraft } from '../../src/engine/core.js';
import { publishStep } from '../../src/engine/publish.js';
import { randomHex } from '../../src/ports/random.js';
import type { ClaimLabel } from '../../src/board/ops.js';
import type { Granularity, Ranges } from '../../src/regions/types.js';
import type { CoreFixture } from './coreFixture.js';
import { prep, remoteLiveCode, treeOf } from './publishHelpers.js';

/** One stable 32-hex seat id per (fixture, peer, name); `seat` may itself be a 32-hex id (used verbatim). */
const seatIds = new WeakMap<CoreFixture, Map<string, string>>();
/** The seats whose seat_start draft is already queued (once per seat, PRO-20), per fixture: `<peer>/<seat>`. */
const startedSeats = new WeakMap<CoreFixture, Set<string>>();
/** The peers whose join draft is already queued (once per peer), per fixture. */
const joinedPeers = new WeakMap<CoreFixture, Set<number>>();

/** Queues the peer's join draft (once per peer): the fixture's bootstrap lands only peer 0's join on the board,
 *  and the fold applies every op of a writer it has no peer record for as a generic no-op (fold.ts applyOp) —
 *  so any other peer's seat_start and claim need their own join landed first (this same board push carries it,
 *  before the seat_start and the claim, in queue order). */
/** The join draft the engine itself would queue (Task 16, PRO-48): the real fields, so reannounceJoin's comparison
 *  and the fold's own-op bookkeeping see the same announcement every real path writes. */
async function ensureJoin(f: CoreFixture, peer: number): Promise<void> {
  const p = f.peers[peer]!;
  let done = joinedPeers.get(f);
  if (done === undefined) {
    done = new Set<number>();
    joinedPeers.set(f, done);
  }
  if (!done.has(peer)) {
    done.add(peer);
    p.core.outbox.add((await joinDraft(p.core)) as OpDraft);
  }
}

/** Queues a seat_start for `seat` (once per seat) under a stable 32-hex seat id and returns it. */
function ensureSeat(f: CoreFixture, peer: number, seat: string): string {
  const p = f.peers[peer]!;
  let ids = seatIds.get(f);
  if (ids === undefined) {
    ids = new Map<string, string>();
    seatIds.set(f, ids);
  }
  const key = `${peer}/${seat}`;
  let seatId = ids.get(key);
  if (seatId === undefined) {
    seatId = /^[0-9a-f]{32}$/.test(seat) ? seat : randomHex(p.core.deps.ports.random, 16);
    ids.set(key, seatId);
  }
  let done = startedSeats.get(f);
  if (done === undefined) {
    done = new Set<string>();
    startedSeats.set(f, done);
  }
  if (!done.has(key)) {
    done.add(key);
    p.core.outbox.add({ type: 'seat_start', seat_id: seatId, permission_mode: 'default' });
  }
  return seatId;
}

/** Queues a typed claim draft anchored at the peer's current live-code tip (the claim's anchor is the LIVE tip,
 *  its base_blob the tip tree's blob at the path — PRO-17's anchor row, what the fold's resolver reads) and
 *  iterates the peer until the board-only push lands, then returns the claim_id (the fold's record id). `csId`
 *  defaults to the seat's own `<seatId>/1`. */
export async function landClaim(
  f: CoreFixture,
  peer: number,
  c: { seat: string; path: string; ranges: Ranges; granularity?: Granularity; csId?: string; label?: ClaimLabel; claimId?: string },
): Promise<string> {
  const p = f.peers[peer]!;
  const core = p.core;
  await ensureJoin(f, peer);
  const seatId = ensureSeat(f, peer, c.seat);
  await prep(p);
  const live = await remoteLiveCode(f, p);
  const tree = await treeOf(p, live);
  const base = tree.get(c.path)?.oid ?? null;
  const claimId = c.claimId ?? newClaimId(core.deps.ports.random);
  core.outbox.add({
    type: 'claim', claim_id: claimId, path: c.path, anchor: live, base_blob: base, ranges: c.ranges.map((r) => [r[0]!, r[1]!] as [number, number]),
    tombstones: [], granularity: c.granularity ?? 'symbol',
    label: c.label ?? { kind: '', qualname: '', simple: '', type: '', disc: '' },
    regionSpec: core.deps.regionSpec, cs_id: c.csId ?? `${seatId}/1`,
    holder: { peer: core.peerId, seat: seatId, agent: 'main' },
  });
  for (let i = 0; i < 40; i++) {
    if (core.outbox.size === 0) return claimId;
    f.advance(6_000);
    await publishStep(core, await prep(p));
  }
  throw new Error(`landClaim: the board push never landed (${core.outbox.size} draft(s) left)`);
}

/** Queues a typed release draft for `claimIds` and iterates the peer until the board-only push lands. */
export async function landRelease(f: CoreFixture, peer: number, claimIds: readonly string[], reason: 'explicit' | 'answer' | 'save' | 'seat_end' | 'stop' | 'reservation_transfer'): Promise<void> {
  const p = f.peers[peer]!;
  const core = p.core;
  await ensureJoin(f, peer);
  core.outbox.add({ type: 'release', claim_ids: [...claimIds], reason });
  for (let i = 0; i < 40; i++) {
    if (core.outbox.size === 0) return;
    f.advance(6_000);
    await publishStep(core, await prep(p));
  }
  throw new Error(`landRelease: the board push never landed (${core.outbox.size} draft(s) left)`);
}
