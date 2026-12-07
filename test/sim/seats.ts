// The claims profile's scripted seats (Plan 4 Task 17, plan 2904–2971, X-119: the path stays Plan 4's —
// Plan 5's SIM seats are test/sim/fakeSeats.ts). ClaimsModel is the generator's ground truth of what the
// scripted seats did — the marker authorship ledger (every generated edit carries one fresh CWM_ marker,
// TST-08, so authority is content-addressable: the oracles map a TIP row to its marker and read the author
// here, never from an engine verdict) and the claim registry its ops drew (a seat's confirmed edit drafts a
// claim on the unit it edited through Engine.seatEffect's CONFIRM, Algorithm CLAIM; seat_end releases the
// seat's claims, PRO-20). A claim's identity is its anchor signature — the seed row's first bytes, kept
// marker- and rename-tolerant by updating the entry when a rename op runs — and the unit's extent is
// recomputed in the current bytes at every use (the seed frame never moves a base — Plan 7).
//
// scriptedSimSeat drives the real engine the way the host does (the Plan 4 Task 11 binding): start/edit/end
// are the scripted seat's PRO-20 bookkeeping through Engine.seatEffect (the op writes the bytes on the
// peer's disk first, with the virtual wall clock as mtime); `hookFree` WRITES NOTHING — it announces the
// already-written effect through Engine.signal (CCI-27's `effect`); `checkpoint(paths)` sends Plan 3's
// checkpoint{source: 'edit', candSeq, paths} with candSeq from 1 per seat CS (R4-82). The seat id is drawn
// once (32-hex from the first boot's core random, R4-25) and survives engine restarts: every call resolves
// the live engine through `get`.
import type { Engine } from '../../src/engine/loop.js';
import type { EngineCore } from '../../src/engine/core.js';
import type { ConfirmResult, TurnContext } from '../../src/claims/types.js';
import type { Granularity } from '../../src/regions/types.js';
import { ABSENT, type Oid } from '../../src/git/oid.js';
import { randomHex } from '../../src/ports/random.js';
import { testSnapshot } from '../helpers/regionRuntime.js';

/** The marker grammar of the claims runs (the same contract holds: every /CWM_<run>_<n>_<peer>/ match). */
const TOKEN_RE = /^[0-9A-Za-z]+$/;
const MARKER_RE = /^CWM_[0-9A-Za-z]+_[0-9]+_[0-9A-Za-z]+$/;

/** What one of the model's markers says about the row(s) that carry it. `seat: null` is the peer's human. */
export interface MarkerAuthor { peer: string; seat: string | null; path: string; unit: string; }

/** One claim the model's ops drew: the seat edits into a claim on the unit its `anchor` row starts. */
export interface ModelClaim { peer: string; seat: string; path: string; unit: string; anchor: string; granularity: Granularity; }

/** The file language of a claims path (the unit extents are shaped per language). */
export type ClaimsLang = 'python' | 'csharp' | 'markdown';

export const langOf = (path: string): ClaimsLang =>
  path.endsWith('.py') ? 'python' : path.endsWith('.cs') ? 'csharp' : 'markdown';

/**
 * The unit's 1-based inclusive extent in the current bytes (0, 0 when the anchor is gone — a stale claim):
 * a `symbol` runs from the anchor row to its body's end (python: the first blank row; csharp: the row that
 * is exactly `}`; one-line defs end at themselves); a `block` is that, plus the decorator/comment rows
 * directly above the anchor (python `#`/`@`), and for markdown from the `## ` heading to the row before the
 * next `## ` heading.
 */
export function unitExtent(bytes: Buffer, anchor: string, granularity: Granularity, lang: ClaimsLang): [number, number] {
  const rows = bytes.toString('latin1').split('\n').map((l) => l.replace(/\r$/, ''));
  const at = rows.findIndex((l) => l.startsWith(anchor));
  if (at < 0) return [0, 0];
  let lo = at;
  if (granularity === 'block' && lang === 'python') {
    while (lo > 0 && /^[#@]/.test(rows[lo - 1]!.trimStart())) lo -= 1;
  }
  let hi = at;
  const bodyEnd = (): boolean => {
    const t = rows[hi]!.trim();
    if (lang === 'csharp') return t === '}';
    if (lang === 'markdown') return t.startsWith('## ');
    return t === '';
  };
  while (hi + 1 < rows.length && !bodyEnd()) hi += 1;
  if (lang === 'markdown') {
    while (hi + 1 < rows.length && rows[hi + 1]!.trim() !== '' && !rows[hi + 1]!.startsWith('## ')) hi += 1;
    if (rows[hi + 1] === undefined) hi = rows.length - 1;
  }
  return [lo + 1, hi + 1];
}

/**
 * The generator's ground truth for a claims run (R4-59): the marker authorship ledger and the claim registry
 * its ops drew. One instance per run — a claims run never shares its run token with a MarkerModel (the
 * claims profile composes no holds ops, so the two minters never meet).
 */
export class ClaimsModel {
  readonly run: string;
  private n = 0;
  private readonly markers = new Map<string, MarkerAuthor>();
  private readonly claims = new Map<string, ModelClaim>();
  private readonly released = new Set<string>();

  constructor(run: string) {
    if (!TOKEN_RE.test(run)) throw new Error(`ClaimsModel: the run must match [0-9A-Za-z]+ (markerRun(seed)), got ${JSON.stringify(run)}`);
    this.run = run;
  }

  /** CWM_<run>_<n>_<peer>, n counting this run's markers from 1 across authors (TST-08's fresh marker per edit). */
  mint(peer: string): string {
    if (!TOKEN_RE.test(peer)) throw new Error(`ClaimsModel.mint: the peer must match [0-9A-Za-z]+, got ${JSON.stringify(peer)}`);
    this.n += 1;
    return `CWM_${this.run}_${this.n}_${peer}`;
  }

  /** Registers the marker's authorship (the op that wrote the bytes calls this; the ledger is the model's). */
  placeMarker(marker: string, a: MarkerAuthor): void {
    if (!MARKER_RE.test(marker)) throw new Error(`ClaimsModel.placeMarker: not a marker: ${JSON.stringify(marker)}`);
    this.markers.set(marker, a);
  }

  /** The marker's author, or null (an unknown marker is not one of this run's). */
  authorOf(marker: string): MarkerAuthor | null {
    return this.markers.get(marker) ?? null;
  }

  /** TST-08's seat attribution (M21): pins the marker to the acting seat after the fact — the op that wrote
   *  the row did not draft a claim through this call (a held confirm, a race window) but the row still belongs
   *  to that seat, and the fence's per-seat judgement (REG-19) reads the seat through the model. */
  pinMarkerSeat(marker: string, seat: string): void {
    const a = this.markers.get(marker);
    if (a !== undefined && a.seat === null) this.markers.set(marker, { ...a, seat });
  }

  static key(peer: string, seat: string, path: string, unit: string): string {
    return `${peer}|${seat}|${path}|${unit}`;
  }

  /** Records the claim the op drew: the seat edits into a claim on `unit` (Algorithm CLAIM's draft). */
  claim(c: ModelClaim): void {
    this.claims.set(ClaimsModel.key(c.peer, c.seat, c.path, c.unit), c);
    this.released.delete(ClaimsModel.key(c.peer, c.seat, c.path, c.unit));
  }

  /** PRO-20: seat_end releases the seat's claims. */
  releaseSeat(peer: string, seat: string): void {
    for (const [k, c] of this.claims) {
      if (c.peer === peer && c.seat === seat) {
        this.claims.delete(k);
        this.released.add(k);
      }
    }
  }

  /** The CONFIRM removed the claim (a delete_unit edit of the seat's own HELD claim). */
  removeClaim(peer: string, seat: string, path: string, unit: string): void {
    const k = ClaimsModel.key(peer, seat, path, unit);
    this.claims.delete(k);
    this.released.add(k);
  }

  /** The seat's HELD claims (the model's registry; the engine's records are testClaimState's). */
  claimsOf(peer: string, seat: string): ModelClaim[] {
    return [...this.claims.values()].filter((c) => c.peer === peer && c.seat === seat);
  }

  /** Every HELD claim of the model, for the oracles' model-side walks. */
  allClaims(): ModelClaim[] {
    return [...this.claims.values()];
  }

  /** Whether the seat holds the claim (held = drawn and not released). */
  holds(peer: string, seat: string, path: string, unit: string): boolean {
    const k = ClaimsModel.key(peer, seat, path, unit);
    return this.claims.has(k) && !this.released.has(k);
  }

  /** A rename/move op: the claim follows its unit's new name or file (the rows are recomputed at use). Pass
   *  `to.anchor` when the def row's text changed with the name — the model's anchor must name a row of the
   *  renamed form or every extent read of the claim (the fence's scope) comes up empty. */
  renameClaim(peer: string, seat: string, path: string, unit: string, to: { path?: string; unit?: string; anchor?: string }): void {
    const from = ClaimsModel.key(peer, seat, path, unit);
    const c = this.claims.get(from);
    if (c === undefined) return;
    this.claims.delete(from);
    const next: ModelClaim = { ...c, path: to.path ?? path, unit: to.unit ?? unit, anchor: to.anchor ?? c.anchor };
    this.claims.set(ClaimsModel.key(peer, seat, next.path, next.unit), next);
  }
}

/** The scripted SIM seat of the claims profile (X-119): PRO-20 bookkeeping through Engine.seatEffect, the edit
 *  itself announced as an `effect` CS signal (the host's PostToolUse signal.emit — the seat CS it opens or
 *  extends, HLD-34, is what a later checkpoint{source:'edit'} attaches its candidate to, R4-82), the hook-free
 *  effect announced through Engine.signal alone (the op writes the bytes first), the edit checkpoint signalled
 *  with a per-seat candSeq. The seat id is drawn once and survives engine restarts. */
export interface ScriptedSimSeat {
  readonly seat: string;
  readonly csId: string;
  start(): void;
  /** The hooked edit (Engine.seatEffect — Plan 4 Task 11's binding; the op wrote the disk bytes already). */
  edit(path: string, bytes: Buffer, o?: { turn?: TurnContext; csId?: string }): Promise<ConfirmResult>;
  /** The hook-free write's announce (CCI-27): Engine.signal's `effect` for the already-written bytes. */
  hookFree(path: string, o?: { agent?: string | null; toolUseId?: string; turnOrigin?: 'prompt' | 'wake' }): Promise<void>;
  /** Plan 3's edit-checkpoint signal: candSeq from 1 per seat CS (R4-82). */
  checkpoint(paths: readonly string[]): Promise<void>;
  /** The seat's turn end: the `stop` boundary closes the seat's open CS and lifts its holds per R4-34. */
  turnEnd(): Promise<void>;
  /** seat_end: the engine signal (the seat's open CS closes, PRO-20) + the outbox bookkeeping op + the release
   *  of the seat's folded claims; the boundary's out-of-cycle iteration publishes the op with the closing capture. */
  end(): Promise<void>;
}

/** Builds one scripted SIM seat over a peer's engine — `get` resolves the LIVE engine/core at every call, so
 *  the seat survives restarts with its one seat id (drawn from the first boot's core random). */
export function scriptedSimSeat(get: () => { engine: Engine; core: EngineCore }, o?: { agent?: string }): ScriptedSimSeat {
  const agent = o?.agent ?? 'main';
  let seat: string | null = null;
  let started = false;
  let ended = false;
  let candSeq = 0;
  let hookSeq = 0;
  let editSeq = 0;
  const id = (): string => {
    if (seat === null) seat = randomHex(get().core.deps.ports.random, 16);
    return seat;
  };
  const start = (): void => {
    if (!started && !ended) {
      started = true;
      get().core.outbox.add({ type: 'seat_start', seat_id: id(), permission_mode: 'default' });
    }
  };
  return {
    get seat(): string { return id(); },
    get csId(): string { return `${id()}/1`; },
    start,
    edit: async (path, bytes, eo) => {
      if (ended) throw new Error(`scriptedSimSeat ${id()}: edit after end`);
      start();
      const core = get().core;
      const tip = core.revertTreesNow();
      const entry = tip?.TIP.get(path);
      const pre: Oid | 'ABSENT' = entry === undefined ? ABSENT : entry.oid;
      const post = testSnapshot(core.regions.deps.snapshots, path, bytes, 'scripted');
      const turn: TurnContext = eo?.turn ?? { origin: 'prompt', firstConfirmedInTurn: new Set<string>() };
      const r = await get().engine.seatEffect({ seat: id(), agent, csId: eo?.csId ?? `${id()}/1`, path, pre, post, turn });
      // The host's PostToolUse signal.emit (pipeline.ts): the effect joins or opens the seat's open CS (HLD-34)
      // — the CS a later checkpoint{source:'edit'} attaches its candidate to (checkpointCs, R4-82). The signal's
      // agent is null (the seat's own main-turn effect — production main-turn hooks carry no agent), so the
      // seat's `stop` closes the CS the effects opened (seatOpen(seat, null), HLD-34's parent CS).
      editSeq += 1;
      await get().engine.signal({
        kind: 'effect', seat: id(), agent: null, toolUseId: `sim-${id().slice(0, 8)}-edit-${editSeq}`, paths: [path], turnOrigin: 'prompt',
      });
      return r;
    },
    hookFree: async (path, ho) => {
      if (ended) throw new Error(`scriptedSimSeat ${id()}: hookFree after end`);
      hookSeq += 1;
      // The default agent is null (the seat's own main-turn effect — the same shape edit()'s announce uses): a seat
      // CS formed on it is closed by the seat's `stop` (seatOpen(seat, null), HLD-34), so the write reaches a publish
      // window at the turn's end and B1 can hold it. An 'agent' call joins the parent CS instead (HLD-34).
      await get().engine.signal({
        kind: 'effect', seat: id(), agent: ho?.agent ?? null,
        toolUseId: ho?.toolUseId ?? `sim-${id().slice(0, 8)}-${hookSeq}`, paths: [path], turnOrigin: ho?.turnOrigin ?? 'prompt',
      });
    },
    checkpoint: async (paths) => {
      if (ended) throw new Error(`scriptedSimSeat ${id()}: checkpoint after end`);
      candSeq += 1;
      await get().engine.signal({ kind: 'checkpoint', seat: id(), source: 'edit', candSeq, paths: [...paths] });
    },
    turnEnd: async () => {
      if (ended) throw new Error(`scriptedSimSeat ${id()}: turnEnd after end`);
      await get().engine.signal({ kind: 'stop', seat: id() });
    },
    end: async (): Promise<void> => {
      if (ended) return;
      ended = true;
      const core = get().core;
      core.outbox.add({ type: 'seat_end', seat_id: id(), permission_mode: 'default' });
      const fold = core.leasedFold?.state.claims ?? {};
      const folded = Object.entries(fold)
        .filter(([, c]) => c.holder.peer === core.peerId && c.holder.seat === id() && c.state === 'HELD')
        .map(([cid]) => cid);
      if (folded.length > 0) core.outbox.add({ type: 'release', claim_ids: folded, reason: 'seat_end' });
      for (const d of [...core.claims.drafts()]) {
        if (d.seat.peer === core.peerId && d.seat.seat === id()) core.claims.discard(d.claimId);
      }
      // The signal the real daemon sends at a seat end (X-22): the CS table closes the seat's open CS (due) and
      // the boundary's out-of-cycle iteration publishes the op with the closing capture — without it an ended
      // seat's last window never publishes and its CS stays open at the exit (INV-CONVERGE).
      await get().engine.signal({ kind: 'seat_end', seat: id() });
    },
  };
}
