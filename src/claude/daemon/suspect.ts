// src/claude/daemon/suspect.ts — the SUSPECT self-guard (PRO-37, CCI-17, R5-06; 06 §3.6.3). Task 11: suspectNow decides from
// memory (EngineView.ownAnchors); refreshForSuspect extends the loader's deadline once, before any await, and waits ≤ 5 s
// for a fetch that started after the request and its fold (Engine.freshFetch, A11-3 / X5-07 as ruled by X-77).
import { C } from '../wire/constants.js';
import { ownStaleness, SUSPEND_GAP_THRESHOLD_MS, type Anchor, type Clock } from '../../ports/clock.js';
import type { EngineView } from './engineView.js';

/** PRO-37 holder self-guard: own last fetch or push older than this (by max(Δwall, Δmono)) makes this PC suspect. */
export const SUSPECT_STALE_MS = 60_000;

/** The newer of the own fetch and push anchors (by mono), or null when neither exists. */
function newestAnchor(a: { lastFetch: Anchor | null; lastPush: Anchor | null }): Anchor | null {
  if (a.lastFetch === null) return a.lastPush;
  if (a.lastPush === null) return a.lastFetch;
  return a.lastPush.mono > a.lastFetch.mono ? a.lastPush : a.lastFetch;
}

/** This PC's own staleness in ms (max(Δwall, Δmono) since the newest own fetch or push), null when it never fetched or pushed. */
export function ownStalenessMs(engine: Pick<EngineView, 'ownAnchors'>, clock: Clock): number | null {
  const a = newestAnchor(engine.ownAnchors());
  return a === null ? null : ownStaleness(clock, a);
}

/** Own last fetch or push older than 60 s by max(Δwall, Δmono), or a suspend gap > 5 s. */
export function suspectNow(engine: Pick<EngineView, 'ownAnchors'>, clock: Clock): boolean {
  const a = engine.ownAnchors();
  if (a.suspendGapMs > SUSPEND_GAP_THRESHOLD_MS) return true;
  const newest = newestAnchor(a);
  return newest === null || ownStaleness(clock, newest) > SUSPECT_STALE_MS;
}

/** Sends extend{7000} within 100 ms (synchronously, before the first await), starts or joins a fetch (Engine.freshFetch(),
 *  A11-3 / X5-07 as ruled by X-77; the landed requestFreshFetch(): void is unchanged), and waits ≤ 5 s for a fetch completed
 *  after this request and its fold. Contract change (widening): the engine is anything with freshFetch — the Engine, or the
 *  EngineView that forwards it (the gate holds the view, not the Engine). */
export function refreshForSuspect(engine: { freshFetch(signal?: AbortSignal): Promise<void> }, extend: (ms: number) => boolean, clock: Clock): Promise<'fresh' | 'timeout'> {
  extend(C.SUSPECT_DEADLINE_MAX_MS);
  const ac = new AbortController();
  const fetched = engine.freshFetch(ac.signal).then(() => 'fresh' as const, () => 'timeout' as const);
  const timer = clock.sleep(C.SUSPECT_FETCH_WAIT_MS).then(() => 'timeout' as const);
  // Fix round 1: at the timeout the engine's waiter is removed (the abort), so no waiter outlives its request.
  return Promise.race([fetched, timer]).then((r) => { if (r === 'timeout') ac.abort(); return r; });
}
