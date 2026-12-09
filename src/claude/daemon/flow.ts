// src/claude/daemon/flow.ts — the F14 flow/wrap request kinds and slash_shown (09 §3.11 rev 2.5, FEAT-F14-05/-08/-09, D1; R5-14, R5-53,
// R5-57, R5-58, X-01, X-57, X-74; Task 15). Every reply is built from the daemon's memory in one synchronous pass: no git process, no file
// read, no wait, no evidence or grant check (the daemon does not test who asked, X-01). last_check is read only here, from Plan 3's
// memory-only ChangeSets.lastCheck through the EngineView, and only into an all-paths `detail: 'flow'` reply and every wrap reply.
import type { FlowPort, WrapPort, FlowSelector, ClaudeFlowInputs, FlowEntryWire } from './claudeDaemon.js';
import type { LastCheckWire, SessionClientFrame, SessionServerFrame } from '../wire/frames.js';
import type { FlowResultFrame, WrapResultFrame } from '../wire/frames.js';
import { C } from '../wire/constants.js';
import type { LastCheck } from '../../holds/lastCheck.js';
import { validPathSyntax } from '../../sec/validators.js';
import { cap, sanitize } from '../../text/sanitize.js';
import type { ClaudeServer } from './server.js';
import type { DaemonCtx } from './ctx.js';

export type { FlowPort, WrapPort, FlowSelector, ClaudeFlowInputs, FlowEntryWire };

/** R5-53 (REAL): no flow entries until Plan 7 binds the stage table — every selector answers {entries: [], omitted: 0}. */
export const noFlowEntries: FlowPort = Object.freeze({
  entries: (_claude: ClaudeFlowInputs, _selector: FlowSelector, _max: number): { entries: FlowEntryWire[]; omitted: number } => ({ entries: [], omitted: 0 }),
});

/** R5-53 (REAL): no wrap rows until Plan 7 binds its wrapHandler. */
export const noWrap: WrapPort = Object.freeze({
  rows: async (_caller: { seatKey: string | null }): Promise<import('../../board/canonicalJson.js').Json> => ({}),
});

type Refused = { t: 'refused'; code: string };

/** X-11: the daemon half of the F14 inputs, from memory: the open seats (number, activity, PULL_MODE flag, full-read set, the newest apply
 *  into it), the defer tags, the TXN-open instant, the edit-check queues of the open seat change-sets and Plan 3's lastCheck/lastPass. */
export function claudeFlowInputs(ctx: DaemonCtx): ClaudeFlowInputs {
  const seats = ctx.seats.seats().filter((s) => s.activity !== 'ENDED').map((s) => ({
    seatId: s.seat_id, number: s.number, activity: s.activity, pullMode: s.flags.includes('PULL_MODE'),
    fullReadSet: [...ctx.readSets.fullReadSet(s.seat_id)].sort(), lastApplyIntoReadSetMono: ctx.readSets.lastApplyInto(s.seat_id),
  }));
  const numberOf = new Map(seats.map((s) => [s.seatId, s.number]));
  const editChecks = ctx.engine.openSeatCs().flatMap(({ csId, seatId }) => {
    const q = ctx.checkpoints.queueState(csId);
    return q.inFlight === null && q.waiting === null ? [] : [{ csId, seatNumber: numberOf.get(seatId) ?? 0, editN: q.editN, inFlight: q.inFlight, waiting: q.waiting }];
  });
  return {
    seats, defer: ctx.defer.tags(), txnOpenSinceMono: ctx.leases.txnOpenSinceMono(), editChecks,
    lastCheck: (csId) => ctx.engine.lastCheck(csId), lastPass: (csId) => ctx.engine.lastPass(csId),
  };
}

/** 10 §3.5.1 O10's second line for --json: the UI_FLOW_LAST_* code of a last_check and its typed params ({n}, {c}, {wpath}, {line}). */
export function lastCodeOf(l: LastCheck): { code: string; params: Record<string, string | number> } {
  const p: Record<string, string | number> = { n: l.edit_n };
  if (l.check !== undefined) p['c'] = l.check;
  if (l.path !== undefined) p['wpath'] = l.path;
  if (l.line !== undefined) p['line'] = l.line;
  switch (l.kind) {
    case 'fail': return { code: l.check === 4 || l.line === undefined ? 'UI_FLOW_LAST_FAIL_NOLINE' : 'UI_FLOW_LAST_FAIL', params: p };
    case 'conflict': return { code: 'UI_FLOW_LAST_CONFLICT', params: p };
    case 'incomplete': return { code: 'UI_FLOW_LAST_INCOMPLETE', params: p };
    case 'stale': return { code: 'UI_FLOW_LAST_STALE', params: p };
    case 'skipped': return { code: `UI_FLOW_LAST_SKIPPED_${(l.skip ?? 'batch').toUpperCase()}`, params: p };
  }
}

/** X-01: one slot per open seat CS that has a ChangeSets.lastCheck record (an array, possibly empty). */
function lastCheckSlots(ctx: DaemonCtx): LastCheckWire[] {
  const out: LastCheckWire[] = [];
  for (const { csId } of ctx.engine.openSeatCs()) {
    const l = ctx.engine.lastCheck(csId);
    if (l === null) continue;
    const { code, params } = lastCodeOf(l);
    out.push({ cs: csId, ...l, last_code: code, last_params: params });
  }
  return out;
}

/** T-F14-secret (daemon half): a teammate display name in an entry's params is sanitized for the terminal and capped (name, 20). */
function cleanEntry(e: FlowEntryWire): FlowEntryWire {
  const name = e.params['name'];
  return typeof name === 'string' ? { ...e, params: { ...e.params, name: cap(sanitize(name, 'terminal'), 'name') } } : e;
}

/** X-01: from the last iteration's memory; one FlowPort.entries call (≤ 2,000 entries + omitted); reply ≤ 1 MiB. A path selector failing
 *  validPathSyntax → refused FLOW_PATH_INVALID (R5-60; the return type widens to the refusal, A15-10). */
export async function handleFlow(f: Extract<SessionClientFrame, { t: 'flow' }>, ctx: DaemonCtx): Promise<FlowResultFrame | Refused> {
  const sel = f.selector;
  if ('path' in sel && !validPathSyntax(sel.path)) return { t: 'refused', code: 'FLOW_PATH_INVALID' };
  const got = ctx.bindings.flow.entries(claudeFlowInputs(ctx), sel, C.FLOW_MAX_ENTRIES);
  const entries = got.entries.slice(0, C.FLOW_MAX_ENTRIES).map(cleanEntry);
  const omitted = got.omitted + (got.entries.length - entries.length);
  const last = 'all' in sel && sel.detail === 'flow' ? lastCheckSlots(ctx) : null;
  return {
    t: 'flow_result', tip_height: ctx.engine.tipHeight(), fetched_age_ms: ctx.engine.lastStatus()?.last_fetch_age_ms ?? null,
    entries, omitted, last_check: last, last_withheld: last === null && entries.some((e) => e.stage === 'O10'),
  };
}

/** Read-only; needs and consumes no evidence; renews no lease; rows = await WrapPort.rows({seatKey}) (V-7, V-16) with the requesting
 *  connection's seat key (additive third argument, A15-10; null from a plain terminal); last_check always filled (X-01). */
export async function handleWrap(_f: Extract<SessionClientFrame, { t: 'wrap' }>, ctx: DaemonCtx, peer: { seatKey: string | null } = { seatKey: null }): Promise<WrapResultFrame> {
  const rows = await ctx.bindings.wrap.rows({ seatKey: peer.seatKey });
  return { t: 'wrap_result', rows: rows as WrapResultFrame['rows'], last_check: lastCheckSlots(ctx) };
}

/** R5-58: charges BudgetMeter.charge(seat, 'slash', chars) on the seat whose seat_key is f.seat_key (slashShown grows, injected unchanged);
 *  an unknown key is ignored; one-way (null: no reply frame). */
export async function handleSlashShown(f: Extract<SessionClientFrame, { t: 'slash_shown' }>, ctx: DaemonCtx): Promise<null> {
  const seat = ctx.seats.byKey(f.seat_key);
  if (seat !== null && seat.seatId !== null) ctx.meter.charge(seat.seatId, 'slash', f.chars);
  return null;
}

/** Binds the `flow`, `wrap` and `slash_shown` request kinds (one call in claudeDaemon.ts; X-57). */
export function registerFlowRequests(server: ClaudeServer, ctx: DaemonCtx): void {
  server.onRequest('flow', async (f: SessionClientFrame): Promise<SessionServerFrame | null> => (f.t === 'flow' ? handleFlow(f, ctx) : null));
  server.onRequest('wrap', async (f: SessionClientFrame, peer): Promise<SessionServerFrame | null> => (f.t === 'wrap' ? handleWrap(f, ctx, peer) : null));
  server.onRequest('slash_shown', async (f: SessionClientFrame): Promise<SessionServerFrame | null> => (f.t === 'slash_shown' ? handleSlashShown(f, ctx) : null));
}
