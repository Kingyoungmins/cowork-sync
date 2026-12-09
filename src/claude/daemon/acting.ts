// src/claude/daemon/acting.ts — the human-only acting verbs (SEC-25 steps 3–7, R5-13, R5-60, A15-2, A15-3, X-58, X-59; Task 15).
// Every acting request goes through ActingVerbRegistry.handle (L-HUMAN-ONLY): the evidence gate first (route (a) a tty caller without a
// claude ancestor, else route (b) an unused UserPromptExpansion record ≤ 60 s old, waited for ≤ 3 s), then the registry lookup, then the
// verb's precheck (its params, an attached engine) before the record is consumed, then one human-lease renewal and the handler; acceptance
// is traced once the handler has returned. A refusal names the slash command to retype, built here from the verb and the frame's structured
// params; argument text never reaches the daemon (SEC-26). No Plan 5 handler has a preview or confirm step (LIF-02 is Plan 7's, R2-J4).
import type { Json } from '../../board/canonicalJson.js';
import type { WireJson } from '../../claude/wire/frames.js';
import type { Params } from './claudeDaemon.js';
import type { ActingVerb, SessionClientFrame, SessionServerFrame } from '../wire/frames.js';
import { C } from '../wire/constants.js';
import type { Engine } from '../../engine/loop.js';
import type { ResolveResult, ResolveVerb } from '../../engine/resolve.js';
import type { ClaudeServer } from './server.js';
import type { DaemonCtx } from './ctx.js';

/** X-58: the result widens additively with data; Plan 5's handlers leave data absent. */
export type ActingHandler = (params: Json, o: { seatId: string | null }) => Promise<{ ok: boolean; code: string; params: Params; data?: WireJson }>;

/** Review fix 4: a verb's preconditions, checked after the evidence gate and before the record is consumed; a refusal answers as is. */
export type ActingPrecheck = (params: Json) => { code: string; params: Params } | null;

type ActingFrame = Extract<SessionClientFrame, { t: 'acting' }>;
type ActingResult = Extract<SessionServerFrame, { t: 'acting_result' }>;

/** Ruling (Task 15): Plan 2's Engine.done() returns nothing and no spec code names its success, so the done handler answers CS_DONE
 *  (flagged for a registry entry with Plan 5's other new codes, SE5-08; Plan 7 Task 11's doneHandler replaces it, X-59). */
export const DONE_CODE = 'CS_DONE';
/** The resolve verbs the CLI dispatch line sends (R5-13; --handoff is Plan 6's). */
export const PLAN5_RESOLVE_VERBS: readonly ResolveVerb[] = Object.freeze(['publish', 'discard', 'park', 'restore'] as const);
/** A hold id that may appear in a retype command: the ULID alphabet, nothing a shell or a terminal would read. */
const HOLD_ID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** A15-3: the slash form to retype — /cowork resolve <id> --<verb> for well-formed resolve params, else /cowork <verb>. */
export function retypeCommand(verb: string, params: WireJson): string {
  if (verb === 'resolve' && typeof params === 'object' && params !== null && !Array.isArray(params)) {
    const p = params as Record<string, unknown>;
    if (typeof p['id'] === 'string' && HOLD_ID_RE.test(p['id']) && PLAN5_RESOLVE_VERBS.includes(p['verb'] as ResolveVerb)) {
      return `/cowork resolve ${p['id']} --${p['verb'] as string}`;
    }
  }
  return `/cowork ${verb}`;
}

export class ActingVerbRegistry {
  private readonly handlers = new Map<string, { h: ActingHandler; pre: ActingPrecheck | undefined }>();

  constructor(private readonly ctx: DaemonCtx) {}

  /** Plan 7 registers the verbs other than done and resolve (X5-29); throws on a duplicate verb. `pre` (additive) runs before the evidence
   *  is consumed. */
  register(verb: ActingVerb, h: ActingHandler, pre?: ActingPrecheck): void {
    if (this.handlers.has(verb)) throw new Error(`ActingVerbRegistry.register: ${verb} is already registered`);
    this.handlers.set(verb, { h, pre });
  }

  /** The evidence gate (A15-2, R5-60), then the lookup (RF_UNKNOWN_VERB in every build, the evidence consumed), then the precheck (a refusal
   *  keeps the record and renews nothing), then the consumption, one renewal (X-58) and the handler; a throwing handler traces no acceptance. */
  async handle(f: ActingFrame): Promise<ActingResult> {
    let route: 'tty' | 'evidence' | null = f.tty && !f.ancestry_has_claude ? 'tty' : null;
    let seatId: string | null = null;
    let take: (() => boolean) | null = null;
    if (route === null) {
      const ev = await this.ctx.evidence.match({ verb: f.verb as ActingVerb, argsSha256: f.args_sha256 },
        { maxAgeMs: C.EVIDENCE_MAX_AGE_MS, waitMs: C.CLI_EVIDENCE_WAIT_MS });
      if (ev.ok) {
        route = 'evidence';
        seatId = ev.seatId;
        take = ev.take;
      }
    }
    const traced = (accepted: boolean): void => { this.ctx.trace.emit({ kind: 'acting', peer: this.ctx.seats.peerId(), verb: f.verb, accepted, route }); };
    const notHuman: ActingResult = { t: 'acting_result', ok: false, code: 'SEC_REFUSE_NOT_HUMAN', params: { cmd: retypeCommand(f.verb, f.params) } };
    if (route === null) {
      traced(false);
      return notHuman;
    }
    const entry = this.handlers.get(f.verb);
    if (entry === undefined) {
      if (take !== null && !take()) route = null;
      traced(route !== null);
      return route === null ? notHuman : { t: 'acting_result', ok: false, code: 'RF_UNKNOWN_VERB', params: { verb: f.verb } };
    }
    const refusal = entry.pre?.(f.params as Json) ?? null;
    if (refusal !== null) {
      traced(false);
      return { t: 'acting_result', ok: false, code: refusal.code, params: refusal.params };
    }
    if (take !== null && !take()) {   // another request consumed the record meanwhile
      route = null;
      traced(false);
      return notHuman;
    }
    this.ctx.seatLease.renewHuman();
    let r: Awaited<ReturnType<ActingHandler>>;
    try {
      r = await entry.h(f.params as Json, { seatId });
    } catch (e) {
      traced(false);
      throw e;
    }
    traced(true);
    return r.data === undefined
      ? { t: 'acting_result', ok: r.ok, code: r.code, params: r.params }
      : { t: 'acting_result', ok: r.ok, code: r.code, params: r.params, data: r.data };
  }
}

/** Binds the `acting` request kind (one call in claudeDaemon.ts). */
export function registerActingRequests(server: ClaudeServer, ctx: DaemonCtx): void {
  server.onRequest('acting', async (f: SessionClientFrame): Promise<SessionServerFrame | null> => (f.t === 'acting' ? ctx.acting.handle(f) : null));
}

/** A resolve result as an acting result: done → its code with {hid, created}; a refusal → its code and params (scalars only); a lock →
 *  LOCKED {hid, paths}; a seat-actor refusal (never for actor 'human') → RESTORE_NOT_ALLOWED {hid}. */
function resolveResult(id: string, r: ResolveResult): { ok: boolean; code: string; params: Params } {
  switch (r.kind) {
    case 'done': return { ok: true, code: r.code, params: { hid: r.id, created: r.created } };
    case 'refused': {
      const params: Record<string, string | number | null> = {};
      for (const [k, v] of Object.entries(r.params)) params[k] = typeof v === 'string' || typeof v === 'number' || v === null ? v : JSON.stringify(v);
      return { ok: false, code: r.code, params };
    }
    case 'locked': return { ok: false, code: 'LOCKED', params: { hid: id, paths: r.paths.join(',') } };
    case 'claude_refused': return { ok: false, code: 'RESTORE_NOT_ALLOWED', params: { hid: id } };
  }
}

/** resolve's structured params, or null when the id is not a hold id or the verb not a Plan 5 resolve verb. */
function resolveParams(params: Json): { id: string; verb: ResolveVerb } | null {
  const p = typeof params === 'object' && params !== null && !Array.isArray(params) ? params as Record<string, Json> : {};
  const id = p['id'];
  const verb = p['verb'];
  return typeof id === 'string' && HOLD_ID_RE.test(id) && PLAN5_RESOLVE_VERBS.includes(verb as ResolveVerb) ? { id, verb: verb as ResolveVerb } : null;
}

/** done → Engine.done(); resolve <id> --publish|--discard|--park|--restore → Engine.resolve(id, verb, {humanEvidence: true, actor: 'human'}).
 *  Review fix 4: the prechecks answer RF_UNKNOWN_VERB {verb: 'resolve'} for malformed resolve params and DAEMON_DOWN while `ready()` is
 *  false (no engine attached), before the evidence is consumed. X-59: Plan 7 Task 11 deletes these two r.register lines in the commit that
 *  registers its doneHandler/resolveHandler. */
export function registerPlan5Verbs(r: ActingVerbRegistry, engine: Pick<Engine, 'done' | 'resolve'>, ready: () => boolean = () => true): void {
  const down = { code: 'DAEMON_DOWN', params: {} };
  r.register('done', async () => {
    engine.done();
    return { ok: true, code: DONE_CODE, params: {} };
  }, () => (ready() ? null : down));
  r.register('resolve', async (params) => {
    const p = resolveParams(params);
    if (p === null) return { ok: false, code: 'RF_UNKNOWN_VERB', params: { verb: 'resolve' } };
    return resolveResult(p.id, await engine.resolve(p.id, p.verb, { humanEvidence: true, actor: 'human' }));
  }, (params) => (resolveParams(params) === null ? { code: 'RF_UNKNOWN_VERB', params: { verb: 'resolve' } } : ready() ? null : down));
}
