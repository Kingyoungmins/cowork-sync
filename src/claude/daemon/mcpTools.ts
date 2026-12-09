// src/claude/daemon/mcpTools.ts — the cowork MCP tools (CCI-47, CCI-48, CCI-67, CCI-68, 06 §3.16.3, SEC-27, R5-08, R5-10, R5-41, R5-42; Task 14).
// handleTool runs in the daemon on behalf of the calling seat: it validates the arguments, resolves ids, refuses with a non-error result, maps
// the queued reason (A14-4) and calls the CoordToolsPort member (Plan 5's outboxCoord until Plan 6's bindClaude). No handler saves, stops,
// pauses, discards, publishes a hold, moves a branch, changes config or answers for another seat: the only engine write an MCP tool reaches is
// EngineView.restore (cowork_resolve's 'restore'), inside a synthetic INFLIGHT lease of the calling seat.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Json } from '../../board/canonicalJson.js';
import { base32c } from '../../board/ids.js';
import type { OpDraft } from '../../board/ops.js';
import type { FreezeReason } from '../../engine/meta.js';
import type { ResolveResult } from '../../engine/resolve.js';
import { guardName, isTerminal, type HoldRecord } from '../../holds/record.js';
import { lineArray } from '../../regions/lines.js';
import { hunks } from '../../regions/mapper.js';
import type { Hunk } from '../../regions/types.js';
import { renderClaude } from '../../i18n/claude.js';
import { claudeLang, resolveHumanLang } from '../../i18n/locale.js';
import { validId } from '../../sec/validators.js';
import { sanitize } from '../../text/sanitize.js';
import { C } from '../wire/constants.js';
import type { SessionClientFrame, SessionServerFrame, ToolName as WireToolName } from '../wire/frames.js';
import type { ToolCtx, ToolResult, CoordToolsPort, NoteScanPort, ClaudeLang, Params } from './claudeDaemon.js';
import type { DaemonCtx } from './ctx.js';
import { shortRead, type DiskSnapshot } from './hookRead.js';
import type { Seat } from './seats.js';
import { captureIdentity } from './signals.js';
import type { ClaudeServer } from './server.js';
import { undoView } from './undoView.js';
import { confirmedInTurn } from './turnConfirmed.js';

export type { ToolCtx, ToolResult, CoordToolsPort, NoteScanPort };

/** X-39: the frame-level result of one MCP tool call; never isError; refusals {ok:false, code, text}; ≤ 400 chars except
 *  cowork_show ≤ 8,000 (count line on truncation). */
export interface McpToolResult { text: string; structured: Json; }

/** The ToolName set of glossary §15's eight MCP tools (L-HUMAN-ONLY). */
export type ToolName = WireToolName;

// ---- small helpers ---------------------------------------------------------------------------------------------------------------

type Obj = Record<string, Json>;
const isObj = (v: Json): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (a: Obj, k: string): string | null => (typeof a[k] === 'string' ? a[k] as string : null);

function langOf(ctx: DaemonCtx): ClaudeLang {
  // X-53: the daemon's once-read OS locale, as carriers.ts's claudeLangOf.
  return claudeLang(resolveHumanLang({ user: ctx.prefs().language, team: ctx.engine.teamLanguage(), osLocale: ctx.osLocale ?? null }).lang);
}

const refusal = (code: string, params: Params, lang: ClaudeLang): ToolResult => ({ ok: false, code, text: renderClaude(code, params, lang) });

/** The request display id (glossary §3): `R` + base32c(sha256(hold_id))[0:8]. */
export function requestDisplayId(holdId: string): string {
  return `R${base32c(createHash('sha256').update(holdId, 'utf8').digest()).slice(0, 8)}`;
}

/** Caps a text at `cap` chars; a cut text ends with a count line of the dropped chars (06 §3.16.2). */
function capText(text: string, cap: number): string {
  if (text.length <= cap) return text;
  const tail = (n: number): string => `\n… ${n} more chars`;
  let keep = cap - tail(text.length).length;
  if (keep < 0) keep = 0;
  return text.slice(0, keep) + tail(text.length - keep);
}

/** handleTool's one mapping of a ToolResult onto the frame result (X-39): sanitized text, ≤ 400 chars (cowork_show ≤ 8,000), never isError. */
function toMcp(r: ToolResult, name: ToolName, extra?: Obj): McpToolResult {
  const cap = name === 'cowork_show' ? C.CAPS.SHOW : C.CAPS.TOOL;
  const text = capText(sanitize(r.text, 'claude'), cap);
  const structured: Obj = r.ok ? { ok: true, ...(r.queued !== undefined ? { queued: r.queued } : {}), ...(extra ?? {}) } : { ok: false, code: r.code, text };
  return { text, structured };
}

// ---- record resolution (glossary §3 display ids; 06 §3.16.3) -----------------------------------------------------------------------

type Resolved = { rec: HoldRecord } | { foreign: true } | { code: 'UNKNOWN_ID' | 'AMBIGUOUS_ID'; candidates?: string[] };

/** A full ULID or an `R` + 8 display id → this peer's record; a record of another peer's fold → foreign; two records sharing the display id →
 *  AMBIGUOUS_ID (acting tools refuse it, glossary §3). */
function resolveRecord(id: string, ctx: DaemonCtx): Resolved {
  const reg = ctx.engine.registry();
  if (validId('ulid', id)) {
    const r = reg.get(id);
    if (r !== undefined) return { rec: r };
    return Object.hasOwn(ctx.engine.fold().holds, id) ? { foreign: true } : { code: 'UNKNOWN_ID' };
  }
  if (!/^R[0-9A-HJKMNP-TV-Z]{8}$/.test(id)) return { code: 'UNKNOWN_ID' };
  const own = reg.all().filter((r) => requestDisplayId(r.id) === id);
  const foreign = Object.keys(ctx.engine.fold().holds).filter((h) => reg.get(h) === undefined && requestDisplayId(h) === id);
  const n = own.length + foreign.length;
  if (n === 0) return { code: 'UNKNOWN_ID' };
  if (n > 1) return { code: 'AMBIGUOUS_ID', candidates: [...own.map((r) => r.id), ...foreign].sort() };
  return own.length === 1 ? { rec: own[0]! } : { foreign: true };
}

const ownedBy = (r: HoldRecord, seat: string): boolean => r.origin === seat || r.origin.startsWith(`${seat}/`);
const carries = (r: HoldRecord, g: string): boolean => r.guards.some((x) => guardName(x) === g);

/** The distinct holder seats of the claims the record's paths intersect (COO- §3.2; the claim view, X-20). */
function holderSeats(r: HoldRecord, ctx: DaemonCtx): Array<{ peer: string; seat: string }> {
  const view = ctx.bindings.regions.claimView();
  if (view === null) return [];
  const seen = new Map<string, { peer: string; seat: string }>();
  for (const c of view.claims) if (r.paths.includes(c.path)) seen.set(`${c.holder.peer}/${c.holder.seat}`, { peer: c.holder.peer, seat: c.holder.seat });
  return [...seen.values()];
}

// ---- A14-4: the queued value (06 §3.14.4 `{queued: <code>}` row, §3.16.2) -----------------------------------------------------------

/** Glossary §8 order. */
const FREEZE_ORDER: readonly FreezeReason[] = ['EPOCH', 'MASS', 'PAUSED', 'INCIDENT', 'CONFIG', 'NOHOOKS'];
type OpKind = 'request' | 'note' | 'answer' | 'release';

/** The reason this op is held now, or null when it publishes: request and note are held by any FREEZE reason (the first in glossary §8
 *  order); every op is held by INCIDENT; under a VERSION publish pause request, note and answer{accept} are held (VERSION_PAUSED) — the
 *  regionSpec-only allowed set (06 §3.16.2; the EngineView shows no pause form, so a proto pause is read as its regionSpec subset, Ruling). */
export function queuedReason(op: OpKind, verb: string | null, ctx: DaemonCtx): string | null {
  const set = new Set(ctx.engine.freezeReasons());
  const frozen = FREEZE_ORDER.filter((r) => set.has(r));
  if (frozen.includes('INCIDENT')) return 'INCIDENT';
  if ((op === 'request' || op === 'note') && frozen.length > 0) return frozen[0]!;
  if (ctx.engine.publishPause() === 'VERSION' && (op === 'request' || op === 'note' || (op === 'answer' && verb === 'accept'))) return 'VERSION_PAUSED';
  return null;
}

// ---- handleTool ------------------------------------------------------------------------------------------------------------------------

const MODES: ReadonlySet<string> = new Set(['go_first', 'handoff']);
const VERBS: ReadonlySet<string> = new Set(['accept', 'decline', 'later', 'release']);

/** A note's checks (COO-19, R5-42): ≤ 280 chars, the async NoteScanPort ('note'): unavailable → NOTE_SCAN_UNAVAILABLE, a hit →
 *  NOTE_SECRET_HIT (never trimmed); else the sanitized text. A text over 280 is outside the schema (maxLength 280, glossary §15): no scan ran,
 *  so it is not NOTE_SECRET_HIT; it answers the handler's out-of-schema refusal, UNKNOWN_ID (Ruling: §3.16.3 has no length code; the MCP
 *  server answers such a call with JSON-RPC -32602 before any frame). */
async function checkNote(text: string, ctx: DaemonCtx, lang: ClaudeLang): Promise<{ ok: string } | ToolResult> {
  if ([...text].length > C.CAPS.NOTE) return refusal('UNKNOWN_ID', {}, lang);   // code points, as the schema's maxLength; never trimmed
  const s = await ctx.bindings.noteScan.scan(text, 'note');
  if (!s.available) return refusal('NOTE_SCAN_UNAVAILABLE', {}, lang);
  if (s.hit) return refusal('NOTE_SECRET_HIT', {}, lang);
  return { ok: sanitize(text, 'claude') };
}

const withQueued = (r: ToolResult, q: string | null): ToolResult => (r.ok && q !== null ? { ...r, queued: q } : r);

/**
 * One MCP tool call of `seat` (06 §3.16.3). Arguments outside the schema answer UNKNOWN_ID for an id-taking tool, else the tool's own
 * argument refusal; every result is a non-error result (CCI-48).
 */
export async function handleTool(seat: Seat, name: ToolName, args: Json, ctx: DaemonCtx): Promise<McpToolResult> {
  const seatId = seat.seatId ?? '';
  ctx.health.onMcpToolCall(seatId);   // Task 9 (TC-CCI-13's NO_HOOKS trigger): SeatHealth decides at the 10 s deadline
  const lang = langOf(ctx);
  const c: ToolCtx = { seat: seatId, agent: '', turnOrigin: seat.turn.origin, lang };
  const a: Obj = isObj(args) ? args : {};
  const port = ctx.bindings.coordTools;
  switch (name) {
    case 'cowork_status':
      return toMcp(await port.status(c), name);
    case 'cowork_show': {
      const id = str(a, 'id');
      if (id === null) return toMcp(refusal('UNKNOWN_ID', {}, lang), name);
      return toMcp(await port.show(c, { id }), name);
    }
    case 'cowork_request': {
      const rid = str(a, 'rid');
      const mode = str(a, 'mode');
      if (rid === null) return toMcp(refusal('UNKNOWN_ID', {}, lang), name);
      if (mode === null || !MODES.has(mode)) return toMcp(refusal('UNKNOWN_ID', { id: rid }, lang), name);
      const est = a['est_minutes'];
      if (est !== undefined && !(typeof est === 'number' && Number.isInteger(est) && est >= 1)) return toMcp(refusal('UNKNOWN_ID', { id: rid }, lang), name);
      const r = resolveRecord(rid, ctx);
      if ('code' in r) return toMcp(refusal(r.code, { id: rid }, lang), name);
      if ('foreign' in r) return toMcp(refusal('NOT_OWN_RECORD', { id: rid }, lang), name);
      const rec = r.rec;
      // 06 §3.16.3: a PATCH/PIN record whose origin is this seat (an INCOMING record is a teammate's change, never this seat's own: Ruling).
      if (!ownedBy(rec, seatId) || (rec.kind !== 'PATCH' && rec.kind !== 'PIN')) return toMcp(refusal('NOT_OWN_RECORD', { id: rid }, lang), name);
      if (isTerminal(rec)) return toMcp(refusal('TERMINAL_RECORD', { id: rid }, lang), name);
      if (carries(rec, 'quarantine-review')) return toMcp(refusal('QUARANTINE_HUMAN_ONLY', { id: rid }, lang), name);
      // Exactly one holder seat, both modes (R2-H9). ≥ 2 is MULTI_HOLDER; 0 has no code of its own in §3.16.3, so it answers the one
      // holder-count refusal the table lists (Ruling) and files nothing.
      if (holderSeats(rec, ctx).length !== 1) return toMcp(refusal('MULTI_HOLDER', { id: rid }, lang), name);
      let note: string | undefined;
      if (typeof a['note'] === 'string') {
        const n = await checkNote(a['note'], ctx, lang);
        if (!('ok' in n) || typeof n.ok !== 'string') return toMcp(n as ToolResult, name);
        note = n.ok;
      }
      const q = queuedReason('request', null, ctx);
      const res = await port.request(c, { rid: rec.id, mode: mode as 'go_first' | 'handoff', ...(est !== undefined ? { est_minutes: est as number } : {}), ...(note !== undefined ? { note } : {}) });
      return toMcp(withQueued(res, q), name);
    }
    case 'cowork_respond': {
      const rid = str(a, 'rid');
      const verb = str(a, 'verb');
      if (rid === null || verb === null || !VERBS.has(verb)) return toMcp(refusal('UNKNOWN_ID', { id: rid ?? '' }, lang), name);
      let note: string | undefined;
      if (typeof a['note'] === 'string') {
        const n = await checkNote(a['note'], ctx, lang);
        if (!('ok' in n) || typeof n.ok !== 'string') return toMcp(n as ToolResult, name);
        note = n.ok;
      }
      const q = queuedReason('answer', verb, ctx);
      return toMcp(withQueued(await port.respond(c, { rid, verb: verb as 'accept' | 'decline' | 'later' | 'release', ...(note !== undefined ? { note } : {}) }), q), name);
    }
    case 'cowork_note': {
      const text = str(a, 'text');
      if (text === null) return toMcp(refusal('UNKNOWN_ID', {}, lang), name);   // outside the schema (text required): not a scan hit
      const n = await checkNote(text, ctx, lang);
      if (!('ok' in n) || typeof n.ok !== 'string') return toMcp(n as ToolResult, name);
      const q = queuedReason('note', null, ctx);
      return toMcp(withQueued(await port.note(c, { text: n.ok }), q), name);
    }
    case 'cowork_release': {
      const claimId = str(a, 'claim_id');
      if (claimId === null) return toMcp(refusal('NOT_OWN_CLAIM', {}, lang), name);
      return toMcp(withQueued(await port.release(c, { claim_id: claimId }), queuedReason('release', null, ctx)), name);
    }
    case 'cowork_checkpoint':
      return checkpointTool(seat, ctx, lang);
    case 'cowork_resolve': {
      const id = str(a, 'id');
      if (id === null || a['mode'] !== 'restore') return toMcp(refusal('UNKNOWN_ID', { id: id ?? '' }, lang), name);
      return toMcp(await restoreTool(seat, id, ctx, lang), name);
    }
  }
  return toMcp(refusal('UNKNOWN_ID', {}, lang), name);
}

/** cowork_checkpoint (06 §3.12.1, R2-H13, A14-6 as amended by A13-11): checkpoint{source: tool} with the identity expect when it was captured in
 *  time; {cs_id, paths, captured: true | 'late'} — 'late' when the identity missed its bound (no wait) or awaitCapture answered 'late'. */
async function checkpointTool(seat: Seat, ctx: DaemonCtx, lang: ClaudeLang): Promise<McpToolResult> {
  const seatId = seat.seatId ?? '';
  const csId = ctx.engine.openCsOf(seatId, null);
  if (csId === null) {
    const r: ToolResult = { ok: true, text: renderClaude('T-CHECKPOINT', { cs: '', paths: 0 }, lang) };
    return toMcp(r, 'cowork_checkpoint', { cs_id: null, paths: [], captured: true });
  }
  const paths = [...ctx.engine.csPaths(csId)];
  const candSeq = ctx.signals.nextCandSeq(csId);
  const expect = await captureIdentity(seatId, paths, new Map(), ctx, C.CAPTURE_BOUND_MS);
  const base = { kind: 'checkpoint' as const, seat: seatId, source: 'tool' as const, candSeq, paths };
  void ctx.signals.send(expect === null ? base : { ...base, expect });
  const captured: true | 'late' = expect === null ? 'late' : await ctx.checkpoints.awaitCapture(csId, candSeq, C.RING_RESULT_WAIT_MS);
  const r: ToolResult = { ok: true, text: renderClaude('T-CHECKPOINT', { cs: csId, paths: paths.length }, lang) };
  return toMcp(r, 'cowork_checkpoint', { cs_id: csId, paths, captured });
}

/** R5-41 (OQ-12 r2, OQ-16 r3): Plan 3's restore reasons → 06 §3.16.3's MCP codes. */
const RESTORE_REASON: Readonly<Record<string, string>> = Object.freeze({
  not_owner: 'NOT_OWN_RECORD', binary: 'RESTORE_BINARY_HUMAN_ONLY', quarantine: 'QUARANTINE_HUMAN_ONLY',
});

/** cowork_resolve(id, 'restore') (R2-H14, BL2-20, BL3-08): the record, the §3.5.2 claim evaluation as an Edit of its paths by this seat (a
 *  foreign touch → CLAIM_HELD_DENY, nothing written), the write through Engine.resolve inside a synthetic INFLIGHT lease per path, the
 *  wake-scope backstop in a wake turn, then the result. */
async function restoreTool(seat: Seat, id: string, ctx: DaemonCtx, lang: ClaudeLang): Promise<ToolResult> {
  const seatId = seat.seatId ?? '';
  const r = resolveRecord(id, ctx);
  if ('code' in r) return refusal(r.code, { id }, lang);
  if ('foreign' in r) return refusal('NOT_OWN_RECORD', { id }, lang);
  const rec = r.rec;
  if (!ownedBy(rec, seatId)) return refusal('NOT_OWN_RECORD', { id }, lang);
  if (isTerminal(rec)) return refusal('TERMINAL_RECORD', { id }, lang);   // Engine.resolve answers a terminal record HOLD_ALREADY_RESOLVED before HLD-59
  // §3.5.2 row 13 as an Edit by this seat: a foreign claim touched by the restore's paths refuses with the K1 code, before any write.
  // (touches are foreign by definition: the seat's own are ownTouches). Plan 4's predict reads the disk itself (disk 'unstable': no snapshot here).
  for (const path of rec.paths) {
    const p = await ctx.bindings.regions.predict({ seat: seatId, agent: '', tool: 'Write', input: { file_path: path }, path, disk: 'unstable', viewBlob: null,
      turn: { origin: ctx.turns.originOf(seatId), firstConfirmedInTurn: confirmedInTurn(ctx, seat) } });   // fix round 2 (item 4)
    if (p.touches.length > 0) return refusal('CLAIM_HELD_DENY', { path }, lang);
  }
  // 06 §3.8.2a: in a wake-originated turn the restore write's authoritative hunks (disk before → disk after) pass the backstop: the bytes
  // before are read here, inside no lease yet and before any write.
  const before = ctx.turns.originOf(seatId) === 'wake' ? await diskBytes(ctx, rec.paths) : null;
  const leases = rec.paths.map((path, i) => ctx.leases.acquireInflight({
    toolUseId: `restore:${rec.id}:${i}`, seatId, agentId: null, sessionId: '', path, foldHeight: ctx.engine.foldedHeight(), pre: null,
    approximate: false, synthetic: true, preHeld: null, view: null, tentative: null,
  }));
  let res: ResolveResult;
  try {
    res = await ctx.engine.restore(rec.id, { seat: seatId, agent: null });
  } finally {
    for (const l of leases) ctx.leases.release(l.toolUseId, 'synthetic_done');
  }
  switch (res.kind) {
    case 'claude_refused':
      if (res.reason === 'state') return refusal(isTerminal(rec) ? 'TERMINAL_RECORD' : 'RESTORE_NOT_ALLOWED', { id }, lang);
      return refusal(RESTORE_REASON[res.reason] ?? 'RESTORE_NOT_ALLOWED', { id }, lang);
    case 'locked':
      return refusal('PATH_BUSY', { path: res.paths[0] ?? '' }, lang);
    case 'refused':
      return refusal(res.code, { id }, lang);
    case 'done': {
      // The write is an ordinary local edit of the seat's open CS (06 §3.16.3): one attributed effect naming the record's paths, under the
      // synthetic lease's key (CCI-27; never split below one tool_use).
      const wake = ctx.turns.originOf(seatId) === 'wake';
      void ctx.signals.send({ kind: 'effect', seat: seatId, agent: null, toolUseId: `restore:${rec.id}`, paths: [...rec.paths], turnOrigin: wake ? 'wake' : 'prompt' });
      if (wake) {
        const csId = ctx.engine.openCsOf(seatId, null) ?? '';
        const blobs = rec.blobs as Partial<Record<'h1' | 's2', Readonly<Record<string, string>>>>;
        const after = await diskBytes(ctx, rec.paths);
        const snaps: DiskSnapshot[] = [];
        const changes: Array<{ path: string; hunks: readonly Hunk[]; post: DiskSnapshot; h1: 'ABSENT'; localOnly: boolean }> = [];
        try {
          for (const path of rec.paths) {
            const a = after.get(path)!;
            const post = await ctx.reads.take(path, a.read);   // route (b), no object written (A8-1)
            snaps.push(post);
            const pre = before?.get(path)?.bytes ?? null;
            const h1 = (blobs.h1?.[path] ?? blobs.s2?.[path] ?? 'ABSENT') as 'ABSENT';
            changes.push({ path, hunks: hunks(pre === null ? [] : lineArray(pre), a.bytes === null ? [] : lineArray(a.bytes)), post, h1, localOnly: rec.local_only });
          }
          await ctx.bindings.wakeScope.backstop(seatId, csId, changes, 'restore');
        } finally {
          for (const sn of snaps) void Promise.resolve(ctx.reads.release(sn)).catch(() => undefined);
        }
      }
      return { ok: true, text: renderClaude(res.code, { id: requestDisplayId(rec.id) }, lang) };
    }
  }
}

/** The clone's bytes of each path (shortRead; missing or unreadable → null bytes), with the read for a DiskSnapshot. */
async function diskBytes(ctx: DaemonCtx, paths: readonly string[]): Promise<Map<string, { bytes: Buffer | null; read: Awaited<ReturnType<typeof shortRead>> }>> {
  const out = new Map<string, { bytes: Buffer | null; read: Awaited<ReturnType<typeof shortRead>> }>();
  for (const p of paths) {
    const read = await shortRead(ctx.ports.fs, join(ctx.repo.root, ...p.split('/'))).catch(() => ({ kind: 'unreadable' as const }));
    out.set(p, { bytes: read.kind === 'ok' || read.kind === 'unstable' ? read.bytes : null, read });
  }
  return out;
}

// ---- registerMcpRequests ------------------------------------------------------------------------------------------------------------

/** Binds the `tool` request kind on the server (Task 14; one call in claudeDaemon.ts): the calling seat is the connection's seat_key's seat;
 *  a connection with no seat answers a DAEMON_DOWN refusal. `ring_result` is the server's own dispatch case (Task 5 routes it to
 *  Ringer.onResult before any onRequest handler), so no handler is bound for it here (Ruling A14-10). */
export function registerMcpRequests(server: ClaudeServer, ctx: DaemonCtx): void {
  server.onRequest('tool', async (f: SessionClientFrame, peer: { seatKey: string | null }): Promise<SessionServerFrame | null> => {
    if (f.t !== 'tool') return null;
    const seat = peer.seatKey === null ? null : ctx.seats.byKey(peer.seatKey);
    const r: McpToolResult = seat === null
      ? { text: renderClaude('DAEMON_DOWN', {}, langOf(ctx)), structured: { ok: false, code: 'DAEMON_DOWN' } }
      : await handleTool(seat, f.name, f.args as Json, ctx);
    return { t: 'tool_result', call_id: f.call_id, text: r.text, structured: r.structured as never };
  });
}

// ---- outboxCoord: Plan 5's CoordToolsPort (R5-10, X-39) ----------------------------------------------------------------------------

/** 30 s polling guards (CCI-68, R2-H5; F05-10: Plan 6 adds its (seat, path set) key on the same mechanism). */
export class PollGuard {
  private readonly last = new Map<string, { mono: number; digest: string }>();
  constructor(private readonly ms: number) {}
  /** true when `key` had a full result within ms whose digest equals `digest` (the caller answers NO_CHANGE); otherwise records it. */
  same(key: string, digest: string, now: number): boolean {
    const l = this.last.get(key);
    if (l !== undefined && now - l.mono < this.ms && l.digest === digest) return true;
    this.last.set(key, { mono: now, digest });
    return false;
  }
  peek(key: string): { mono: number; digest: string } | undefined { return this.last.get(key); }
  set(key: string, digest: string, now: number): void { this.last.set(key, { mono: now, digest }); }
}
const statusGuards = new WeakMap<DaemonCtx, PollGuard>();
const guardOf = (ctx: DaemonCtx): PollGuard => {
  let g = statusGuards.get(ctx);
  if (g === undefined) { g = new PollGuard(C.STATUS_THROTTLE_MS); statusGuards.set(ctx, g); }
  return g;
};

/** The seat's cowork_status view (06 §3.16.3): wiring/flags, freeze reasons, publish pause, own claims, requests in/out, held records of this
 *  seat, not-shared paths (≤ 50 + count), budget use. */
export function statusView(c: ToolCtx, ctx: DaemonCtx, notShared: readonly string[]): Obj {
  const w = ctx.seats.seatWiring(c.seat);
  const claims = ctx.bindings.regions.claimViewOf({ peer: ctx.engine.peer(), seat: c.seat }).filter((x) => x.holder.seat === c.seat).map((x) => x.claimId);
  const held = ctx.engine.registry().nonTerminal().filter((r) => ownedBy(r, c.seat)).map((r) => requestDisplayId(r.id));
  const u = ctx.meter.usage(c.seat);
  const shown = notShared.slice(0, C.CAPS.STATUS_NOT_SHARED);
  const { requestsIn, requestsOut } = requestRows(c.seat, ctx);
  return {
    wiring: w.display, flags: [...w.flags], freeze: [...ctx.engine.freezeReasons()], pause: ctx.engine.publishPause(),
    claims: [...new Set(claims)], requests_in: requestsIn, requests_out: requestsOut, held,
    not_shared: shown, ...(notShared.length > shown.length ? { not_shared_more: notShared.length - shown.length } : {}),
    budget: { injected: u.injected, reminders: u.reminders, doorbells: u.doorbells, pull_mode: u.pullMode },
  };
}

/** When this daemon first saw each request (`<req_id>|<to seat>`): the local age of one it did not file (INV-CLOCK: local monotonic only). */
const firstSeen = new WeakMap<DaemonCtx, Map<string, number>>();

/** 06 §3.16.3 "requests in/out with state and local age": in = the non-terminal requests addressed to the seat (state = the request's
 *  status, else open); out = the seat's own (state = its record's offer, else open); age_s = whole seconds of local monotonic time since this
 *  daemon filed or first saw it. */
function requestRows(seat: string, ctx: DaemonCtx): { requestsIn: Obj[]; requestsOut: Obj[] } {
  let seen = firstSeen.get(ctx);
  if (seen === undefined) { seen = new Map(); firstSeen.set(ctx, seen); }
  const now = ctx.ports.clock.monoMs();
  const folded = (ctx.engine.fold() as { requests?: Record<string, Json> }).requests ?? {};
  const statusOf = (reqId: string): string => {
    for (const v of Object.values(folded)) if (isObj(v) && v['req_id'] === reqId && typeof v['status'] === 'string') return v['status'];
    return 'open';
  };
  const own = new Map(filedOf(ctx).map((q) => [`${q.rid}|${q.to.seat}`, q.mono]));
  const ageOf = (q: BoardRequest): number => {
    const k = `${q.reqId}|${q.to.seat}`;
    let t = own.get(k) ?? seen!.get(k);
    if (t === undefined) { t = now; seen!.set(k, t); }
    return Math.floor((now - t) / 1_000);
  };
  const reg = ctx.engine.registry();
  const inRows = new Map<string, Obj>();
  const outRows = new Map<string, Obj>();
  for (const q of requestsOf(ctx)) {
    if (addressedTo(q, seat, ctx) && !inRows.has(q.reqId)) inRows.set(q.reqId, { id: requestDisplayId(q.reqId), mode: q.mode, state: statusOf(q.reqId), age_s: ageOf(q) });
    if (q.fromSeat === seat && !outRows.has(q.reqId)) {
      const rec = reg.get(q.reqId);
      if (rec !== undefined && isTerminal(rec)) continue;
      outRows.set(q.reqId, { id: requestDisplayId(q.reqId), mode: q.mode, state: rec?.offer ?? 'open', age_s: ageOf(q) });
    }
  }
  return { requestsIn: [...inRows.values()], requestsOut: [...outRows.values()] };
}

/** The state digest of a status view: everything but the local ages, which grow on their own (the 30 s guard compares state, CCI-68). */
function statusDigest(v: Obj): string {
  const strip = (rows: Json | undefined): Json => (Array.isArray(rows) ? rows.map((r) => (isObj(r) ? { ...r, age_s: 0 } : r)) : rows ?? null);
  return JSON.stringify({ ...v, requests_in: strip(v['requests_in']), requests_out: strip(v['requests_out']) });
}

/** The status text: one compact line per field, the not-shared list "and k more" (≤ 400 chars after the cap). */
function statusText(v: Obj): string {
  const list = (k: string): string => (Array.isArray(v[k]) ? (v[k] as Json[]).join(', ') : '');
  const reqs = (k: string): string => {
    const rows = Array.isArray(v[k]) ? (v[k] as Json[]).filter(isObj) : [];
    return rows.length === 0 ? 'none' : rows.map((r) => `${String(r['id'])} (${String(r['mode'])}, ${String(r['state'])}, ${String(r['age_s'])}s)`).join(', ');
  };
  const more = typeof v['not_shared_more'] === 'number' ? ` and ${v['not_shared_more']} more` : '';
  return [`wiring ${String(v['wiring'])}${list('flags') === '' ? '' : ` (${list('flags')})`}`,
    `freeze ${list('freeze') || 'none'}; pause ${v['pause'] === null ? 'none' : String(v['pause'])}`,
    `claims ${list('claims') || 'none'}; requests in ${reqs('requests_in')}; out ${reqs('requests_out')}; held ${list('held') || 'none'}`,
    `not shared ${list('not_shared') || 'none'}${more}`,
    `budget ${JSON.stringify(v['budget'])}`].join('\n');
}

/** cowork_status's not-shared list: A and the untracked listing, less LIVE paths (exported for the new-file fix's cell). */
export async function notSharedPaths(ctx: DaemonCtx): Promise<string[]> {
  const paths = new Set<string>(ctx.engine.A().keys());
  for (const p of await ctx.engine.untracked().catch(() => [] as readonly string[])) paths.add(p);
  // New-file fix round 1: a pending new path (listed here, so not ignored, but not admitted by a tick yet) is not called not shared.
  return [...paths].filter((p) => {
    const s = ctx.engine.scopeOf(p);
    return s.cls !== 'LIVE' && s.pending !== true;
  }).sort();
}

/** A request this daemon filed through outboxCoord.request: the requester seat, the one holder it was addressed to, the local mono of the filing. */
interface Filed { rid: string; seat: string; mode: 'go_first' | 'handoff'; to: { peer: string; seat: string }; mono: number; }
/** Requests this daemon filed (the fold folds request ops only from Plan 6 on: until then a request of this peer's sibling seat is known here). */
const filed = new WeakMap<DaemonCtx, Filed[]>();
const filedOf = (ctx: DaemonCtx): Filed[] => {
  let l = filed.get(ctx);
  if (l === undefined) { l = []; filed.set(ctx, l); }
  return l;
};

/** One non-terminal request (glossary §7): req_id, mode, the addressed holder (to_holder) and the requester seat (from). */
interface BoardRequest { reqId: string; mode: 'go_first' | 'handoff' | null; to: { peer: string | null; seat: string }; fromSeat: string | null; }

/** The non-terminal requests this daemon knows: the fold's (02 §3.3 `requests`, keyed `<req_id>|…`; another daemon's filings) and its own. */
function requestsOf(ctx: DaemonCtx): BoardRequest[] {
  const out: BoardRequest[] = [];
  const folded = (ctx.engine.fold() as { requests?: Record<string, Json> }).requests ?? {};
  for (const v of Object.values(folded)) {
    if (!isObj(v) || Object.hasOwn(v, 'terminal_height') || typeof v['req_id'] !== 'string') continue;
    const to = v['to_holder'];
    if (!isObj(to) || typeof to['seat'] !== 'string') continue;
    const from = v['from'];
    const mode = v['mode'] === 'go_first' || v['mode'] === 'handoff' ? v['mode'] : null;
    out.push({ reqId: v['req_id'], mode, to: { peer: typeof to['peer'] === 'string' ? to['peer'] : null, seat: to['seat'] },
      fromSeat: isObj(from) && typeof from['seat'] === 'string' ? from['seat'] : null });
  }
  for (const q of filedOf(ctx)) out.push({ reqId: q.rid, mode: q.mode, to: q.to, fromSeat: q.seat });
  return out;
}

/** A request addressed to `seat` of this peer (06 §3.16.3 cowork_respond: to_holder.seat is the calling seat). */
const addressedTo = (q: BoardRequest, seat: string, ctx: DaemonCtx): boolean => q.to.seat === seat && (q.to.peer === null || q.to.peer === ctx.engine.peer());

/** A request id (full ULID or `R` + 8 display id, glossary §3) → its req_id among the known requests; two req_ids sharing the display id →
 *  AMBIGUOUS_ID (acting tools refuse it). */
function resolveRequest(id: string, all: readonly BoardRequest[]): { reqId: string } | { code: 'UNKNOWN_ID' | 'AMBIGUOUS_ID'; ids: string[] } {
  const ids = [...new Set(all.map((q) => q.reqId))];
  const hit = validId('ulid', id) ? ids.filter((r) => r === id) : /^R[0-9A-HJKMNP-TV-Z]{8}$/.test(id) ? ids.filter((r) => requestDisplayId(r) === id) : [];
  if (hit.length === 0) return { code: 'UNKNOWN_ID', ids: [] };
  if (hit.length > 1) return { code: 'AMBIGUOUS_ID', ids: hit.sort() };
  return { reqId: hit[0]! };
}

/** The newest non-terminal request of the seat (requester side: one this daemon filed for the seat, its record still non-terminal); else the newest HELD claim of the seat; else null (glossary §24 default 10, COO-19). */
function noteTarget(c: ToolCtx, ctx: DaemonCtx): string | null {
  const reg = ctx.engine.registry();
  const reqs = filedOf(ctx).filter((q) => q.seat === c.seat && reg.get(q.rid) !== undefined && !isTerminal(reg.get(q.rid)!));
  if (reqs.length > 0) return reqs[reqs.length - 1]!.rid;
  const claims = ctx.bindings.regions.claimViewOf({ peer: ctx.engine.peer(), seat: c.seat }).filter((x) => x.holder.seat === c.seat);
  return claims.length > 0 ? claims[claims.length - 1]!.claimId : null;
}

/** R5-10 (as renamed by X-39): Plan 5's default binding until Plan 6's bindClaude replaces it — request/respond/note draft exactly the glossary §7
 *  op (request with origin claude|wake, answer with by: claude, note with its target) with code-only text; release → RegionsPort.releaseClaims
 *  with why mapped to NOT_OWN_CLAIM/RELEASE_UNLANDED; show → Plan 5's cowork_show body (ids, undo view); status → Plan 5's cowork_status body. */
export const outboxCoord: (ctx: DaemonCtx) => CoordToolsPort = (ctx: DaemonCtx) => {
  const add = (d: Record<string, Json>): void => { ctx.engine.addOps([d as unknown as OpDraft]); };
  const ok = (code: string, params: Params, lang: ClaudeLang): ToolResult => ({ ok: true, text: renderClaude(code, params, lang) });
  return {
    async request(c, a) {
      const rec = ctx.engine.registry().get(a.rid);
      if (rec === undefined) return refusal('UNKNOWN_ID', { id: a.rid }, c.lang);
      const holders = holderSeats(rec, ctx);
      if (holders.length !== 1) return refusal('MULTI_HOLDER', { id: requestDisplayId(rec.id) }, c.lang);   // exactly one holder seat (06 §3.16.3)
      const to = { peer: holders[0]!.peer, seat: holders[0]!.seat };
      filedOf(ctx).push({ rid: rec.id, seat: c.seat, mode: a.mode, to, mono: ctx.ports.clock.monoMs() });
      add({
        type: 'request', req_id: rec.id, path: rec.paths[0] ?? '', paths: [...rec.paths], mode: a.mode,
        to_holder: to,
        origin: c.turnOrigin === 'wake' ? 'wake' : 'claude', seat: c.seat,
        ...(a.est_minutes !== undefined ? { est_minutes: a.est_minutes } : {}), ...(a.note !== undefined ? { note: a.note } : {}),
      });
      return ok('T-REQUEST', { id: requestDisplayId(rec.id), mode: a.mode }, c.lang);
    },
    async respond(c, a) {
      // 06 §3.16.3: the id resolves among the known requests (the fold's and this daemon's own); only one addressed to the calling seat is
      // answered (NOT_ADDRESSED_TO_SEAT otherwise); its mode decides the verb — accept on a go_first request is `grant` (glossary §7).
      const all = requestsOf(ctx);
      const r = resolveRequest(a.rid, all);
      if ('code' in r) return refusal(r.code, r.code === 'AMBIGUOUS_ID' ? { ids: r.ids.join(', ') } : { id: a.rid }, c.lang);
      const mine = all.filter((q) => q.reqId === r.reqId && addressedTo(q, c.seat, ctx));
      if (mine.length === 0) return refusal('NOT_ADDRESSED_TO_SEAT', { id: a.rid }, c.lang);
      const mode = mine[mine.length - 1]!.mode;
      const verb = a.verb === 'accept' && mode === 'go_first' ? 'grant' : a.verb;
      add({ type: 'answer', req_id: r.reqId, to_holder: { seat: c.seat }, verb, by: 'claude', reason_code: 'CLAUDE_ANSWER', ...(a.note !== undefined ? { note: a.note } : {}) });
      return ok('T-ANSWER', { id: requestDisplayId(r.reqId), verb }, c.lang);
    },
    async note(c, a) {
      const target = noteTarget(c, ctx);
      add({ type: 'note', target, text: a.text, seat: c.seat });
      return ok('T-NOTE', { target: target ?? '' }, c.lang);
    },
    async release(c, a) {
      const target: readonly string[] | 'all' = a.claim_id === 'all' ? 'all' : [a.claim_id];
      const out = ctx.bindings.regions.releaseClaims({ peer: ctx.engine.peer(), seat: c.seat }, 'explicit', target);
      const why = out.refused[0]?.why;
      if (why === 'unlanded') return refusal('RELEASE_UNLANDED', { claim: out.refused[0]!.claimId }, c.lang);
      if (why === 'not_own') return refusal('NOT_OWN_CLAIM', { claim: out.refused[0]!.claimId }, c.lang);
      // Plan 4's one emitter (X-22): its drafts carry the release op; no second emitter here.
      return ok('T-RELEASE', { n: out.drafts.length }, c.lang);
    },
    async show(c, a) {
      const id = typeof a.id === 'string' ? a.id : null;
      if (id === null) return refusal('UNKNOWN_ID', {}, c.lang);   // Plan 5's binding takes one string (R5-08); Plan 6 widens
      return showBody(c, id, ctx);
    },
    async status(c) {
      const v = statusView(c, ctx, await notSharedPaths(ctx));
      const digest = statusDigest(v);
      if (guardOf(ctx).same(c.seat, digest, ctx.ports.clock.monoMs())) return { ok: true, text: renderClaude('STATUS_NO_CHANGE', {}, c.lang) };
      return { ok: true, text: statusText(v) };
    },
  };
};

/** A change-set id or label: `<seat_hex>/<n>`, `<peer_hex>/human/<n>`, a label `s1/4`, optionally `@<epoch8>`. */
const CS_LIKE = /^[0-9A-Za-z]+(\/human)?\/[1-9][0-9]*(@[0-9a-f]{8})?$/;

/** cowork_show(id) for one string (R2-H6, F05-10, R2-H7 string only): ids first — a request display id or ULID, `C<cid>` (the fold's event
 *  under cid = H(winner, loser), glossary §3), a claim id, a cs id — else UNKNOWN_ID (Plan 6 adds the path view). */
async function showBody(c: ToolCtx, id: string, ctx: DaemonCtx): Promise<ToolResult> {
  const recordView = (r: HoldRecord): ToolResult => ({ ok: true, text: [
    `${requestDisplayId(r.id)} ${r.id}: ${r.kind} ${r.state}${r.residence === null ? '' : ` ${r.residence}`}, offer ${r.offer}`,
    `paths ${r.paths.join(', ')}`, `guards ${r.guards.map(guardName).join(', ') || 'none'}`, `origin ${r.origin}`].join('\n') });
  if (/^R[0-9A-HJKMNP-TV-Z]{8}$/.test(id) || validId('ulid', id)) {
    const r = resolveRecord(id, ctx);
    if ('rec' in r) return recordView(r.rec);
    if ('foreign' in r) {
      // Another peer's record: its board fields are teammate data, shown only inside the T-NOTE block (06 §3.16.3 "teammate notes inside
      // the delimited block", COO-29), sanitized and cut to the note cap.
      const holds = ctx.engine.fold().holds;
      const hid = validId('ulid', id) ? id : (Object.keys(holds).find((h) => requestDisplayId(h) === id) ?? '');
      const f = holds[hid];
      if (f === undefined) return { ok: true, text: id };
      const owner = typeof f.owner === 'string' ? f.owner : '';
      const note = [...sanitize(JSON.stringify(f), 'claude')].slice(0, C.CAPS.NOTE).join('');
      return { ok: true, text: `${requestDisplayId(hid)} ${hid}:\n${renderClaude('T-NOTE', { name: owner === '' ? '' : ctx.engine.displayName(owner), note }, c.lang)}` };
    }
    if (r.code === 'AMBIGUOUS_ID') return { ok: true, text: renderClaude('AMBIGUOUS_ID', { ids: (r.candidates ?? []).join(', ') }, c.lang) };
    return refusal('UNKNOWN_ID', { id }, c.lang);
  }
  if (/^C[0-9A-HJKMNP-TV-Z]{8}$/.test(id)) {
    // Glossary §3: cid = H(winner op id, loser op id) (a non-conflict event: H(event op id, kind)), the key the fold keeps each event under.
    const e = ctx.engine.fold().events[id.slice(1)];
    if (e === undefined) return refusal('UNKNOWN_ID', { id }, c.lang);
    return { ok: true, text: [`${id}: ${e.kind} ${e.reason_code}, board height ${e.height}`, `refs ${e.refs.join(', ') || 'none'}`].join('\n') };
  }
  if (validId('claim', id)) {
    const cl = ctx.bindings.regions.claimView()?.claims.find((x) => x.claimId === id);
    if (cl !== undefined) return { ok: true, text: `claim ${cl.claimId}: ${cl.path}, holder ${cl.holder.peer === ctx.engine.peer() ? 'this PC' : ctx.engine.displayName(cl.holder.peer)} seat ${cl.holder.seat}` };
  }
  if (CS_LIKE.test(id) || validId('cs', id)) {
    const text = await undoView(c.seat, id, ctx);
    if (text.startsWith('UNKNOWN_ID')) return refusal('UNKNOWN_ID', { id }, c.lang);
    if (text.startsWith('AMBIGUOUS_ID ')) return refusal('AMBIGUOUS_ID', { ids: text.slice('AMBIGUOUS_ID '.length) }, c.lang);
    return { ok: true, text };
  }
  return refusal('UNKNOWN_ID', { id }, c.lang);
}

/** X-51 (REAL, R5-42): the scanner is Plan 7's alone — until then notes are unavailable. available false → notes
 *  NOTE_SCAN_UNAVAILABLE, undo view without diff lines; notes are refused until Plan 7 lands (pre-release only, D4). */
export const unavailableScan: NoteScanPort = Object.freeze({
  scan: async (_text: string, _kind: 'note' | 'status'): Promise<{ available: boolean; hit: boolean }> => ({ available: false, hit: false }),
});

/** Test builds (X-51, REAL): hit iff COWORK_CANARY_[A-Za-z0-9_]+. */
export const canaryScan: NoteScanPort = Object.freeze({
  scan: async (text: string, _kind: 'note' | 'status'): Promise<{ available: boolean; hit: boolean }> => ({ available: true, hit: /COWORK_CANARY_[A-Za-z0-9_]+/.test(text) }),
});
