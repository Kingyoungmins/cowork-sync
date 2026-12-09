// src/claude/daemon/shadow.ts — the K1 deny pre-records (CCI-18, CCI-19, HLD-47, REG-30, INV-CCI-RECORD-FIRST,
// INV-ONE-EVENT; 06 §3.6.6). Task 11: record first — the tmp record is written exclusively and fsynced before the G1
// reply (prerecord, crashpoint deny.prerecord), converted into the HLD-47 SHADOW after it (convert), and every leftover
// of a dead daemon is converted at attach before anything else (convertLeftovers, step 7). The working-tree-form bytes
// live only in <gitdir>/cowork/tmp/deny-<id>-<seq>.bin; no record carries tool_input, old_string/new_string or prompt text.
import { join } from 'node:path';
import { canonicalBytes, type Json } from '../../board/canonicalJson.js';
import { crashpoint } from '../../ports/crashpoint.js';
import { ulid } from '../../ports/random.js';
import { hashRouteBStdin, isFilterFailure } from '../../data/blobRoutes.js';
import { shadowRecord } from '../../holds/changesets.js';
import type { HoldRegistry } from '../../holds/registry.js';
import { blobAt, isTerminal, setBlob, type BlobMap, type HoldRecord } from '../../holds/record.js';
import { ABSENT, type OidOrAbsent } from '../../git/oid.js';
import type { GitRepo } from '../../git/repo.js';
import type { ShortRead } from './hookRead.js';
import type { EditInput, EditTool } from '../wire/frames.js';
import type { Seat } from './seats.js';
import type { DaemonCtx } from './ctx.js';
import { registerTicker } from './pipeline.js';

/** A11-1: the deny tmp record's meta line. */
export interface DenyFileMeta { v: 1; id: string; seq: number; seat_id: string; agent_id: string | null; claim_id: string; claim_ids: string[]; path: string; base_len: number | null; post_len: number; }

/** A11-1: <coworkDir>/tmp/deny-<id>-<seq>.bin */
export function denyRecordPath(coworkDir: string, id: string, seq: number): string {
  return join(coworkDir, 'tmp', `deny-${id}-${seq}.bin`);
}

/** A decoded tmp record and its file name. */
interface DenyFile { name: string; meta: DenyFileMeta; base: Buffer | null; post: Buffer; }

const errName = (e: unknown): string => (e instanceof Error ? e.name : 'unknown');

const DENY_FILE = /^deny-([0-9A-HJKMNP-TV-Z]{26})-([1-9][0-9]*)\.bin$/;

/** Fix round 2 (item 2): a tmp record that cannot be decoded is quarantined only once it is older than this (by its mtime against the
 *  wall clock); a younger one may still be being written by a concurrent prerecord. Ruling: not a spec constant (06 names none); a
 *  prerecord's write and fsync take milliseconds, so a minute leaves a wide margin for a slow disk. */
export const DENY_WRITE_WINDOW_MS = 60_000;

/** Fix round 3 (item 2): a deferred record is retried by the `shadows` ticker after DENY_RETRY_FIRST_MS, then after each doubled step, at
 *  most DENY_RETRY_MAX times (1 + 2 + … + 32 s ≈ 63 s, past DENY_WRITE_WINDOW_MS); after that the next deny of its id or the next attach
 *  converts it. Ruling: not spec constants (06 names none). */
export const DENY_RETRY_FIRST_MS = 1_000;
export const DENY_RETRY_MAX = 6;

/** The tool of an EditInput by its shape (prerecord's signature carries the input only). */
export function toolOfInput(input: EditInput): EditTool {
  if (input.edits !== undefined) return 'MultiEdit';
  if (input.notebook !== undefined) return 'NotebookEdit';
  if (input.content !== undefined && input.old_string === undefined) return 'Write';
  return 'Edit';
}

// ---- A11-2: the tool input on 06 §3.5.3's normalized view ----------------------------------------------------------

const BOM = '﻿';
const QUOTES: Readonly<Record<string, string>> = { '‘': "'", '’': "'", '“': '"', '”': '"' };
const normQuotes = (s: string): string => s.replace(/[‘’“”]/g, (c) => QUOTES[c]!);

/** The normalized view of raw text (BOM stripped, CRLF → LF, curly quotes folded) and map[i] = the raw index of normalized
 *  index i (map[n.length] = raw.length), so a normalized range [s, e) is the raw range [map[s], map[e]). */
function normalize(raw: string): { n: string; map: number[] } {
  let i = raw.startsWith(BOM) ? 1 : 0;
  let n = '';
  const map: number[] = [];
  while (i < raw.length) {
    const c = raw[i]!;
    map.push(i);
    if (c === '\r' && raw[i + 1] === '\n') { n += '\n'; i += 2; continue; }
    n += QUOTES[c] ?? c;
    i += 1;
  }
  map.push(raw.length);
  return { n, map };
}

/** One Edit on raw text: every match with replace_all, else the one match (none or several → null: Claude Code refuses
 *  the Edit). new_string takes the file's line ending (CRLF when the raw text has one). */
function editOnce(raw: string, oldS: string, newS: string, all: boolean): string | null {
  if (oldS.length === 0) return raw.length === 0 || raw === BOM ? raw + newS : null;
  const { n, map } = normalize(raw);
  const needle = normQuotes(oldS.replace(/\r\n/g, '\n'));
  const hits: number[] = [];
  for (let at = n.indexOf(needle); at >= 0; at = n.indexOf(needle, at + needle.length)) hits.push(at);
  if (hits.length === 0 || (!all && hits.length > 1)) return null;
  const crlf = raw.includes('\r\n');
  const ins = crlf ? newS.replace(/\r?\n/g, '\r\n') : newS;
  let out = '';
  let from = 0;
  for (const h of hits) {
    out += raw.slice(from, map[h]!) + ins;
    from = map[h + needle.length]!;
  }
  return out + raw.slice(from);
}

/** ipynb `source`: a string or a list of lines (each but the last ending in \n). */
function sourceLines(s: string): string[] {
  const parts = s.split(/(?<=\n)/);
  return parts.length === 1 && parts[0] === '' ? [] : parts;
}

function notebookEdit(base: Buffer, nb: NonNullable<EditInput['notebook']>): Buffer | null {
  let doc: { cells?: Array<Record<string, unknown>> } & Record<string, unknown>;
  try {
    doc = JSON.parse(base.toString('utf8')) as typeof doc;
  } catch {
    return null;
  }
  if (!Array.isArray(doc.cells)) return null;
  const cells = [...doc.cells];
  const mode = nb.edit_mode ?? 'replace';
  const at = nb.cell_id === undefined ? -1 : cells.findIndex((c) => c['id'] === nb.cell_id);
  if (mode === 'insert') {
    const cell: Record<string, unknown> = { cell_type: nb.cell_type ?? 'code', metadata: {}, source: sourceLines(nb.new_source ?? '') };
    if (cell['cell_type'] === 'code') { cell['outputs'] = []; cell['execution_count'] = null; }
    cells.splice(at + 1, 0, cell);
  } else {
    if (at < 0) return null;
    if (mode === 'delete') cells.splice(at, 1);
    else cells[at] = { ...cells[at], source: sourceLines(nb.new_source ?? ''), ...(nb.cell_type === undefined ? {} : { cell_type: nb.cell_type }) };
  }
  return Buffer.from(`${JSON.stringify({ ...doc, cells }, null, 1)}\n`, 'utf8');
}

/** A11-2, pure: the tool input applied on 06 §3.5.3's normalized view of base (BOM, CRLF, quote folding), mapped back to
 *  raw bytes; Write → content; NotebookEdit → the notebook JSON with that cell's source replaced; an old_string that does
 *  not match → null. */
export function applyToolInput(tool: EditTool, input: EditInput, base: Buffer): Buffer | null {
  if (tool === 'Write') return input.content === undefined ? null : Buffer.from(input.content, 'utf8');
  if (tool === 'NotebookEdit') return input.notebook === undefined ? null : notebookEdit(base, input.notebook);
  const edits = tool === 'MultiEdit' ? input.edits ?? [] : [{ old_string: input.old_string ?? '', new_string: input.new_string ?? '', replace_all: input.replace_all }];
  if (edits.length === 0) return null;
  let raw: string | null = base.toString('utf8');
  for (const e of edits) {
    raw = editOnce(raw, e.old_string, e.new_string, e.replace_all === true);
    if (raw === null) return null;
  }
  return Buffer.from(raw, 'utf8');
}

// ---- the tmp record ------------------------------------------------------------------------------------------------

function encodeDenyFile(meta: DenyFileMeta, base: Buffer | null, post: Buffer): Buffer {
  return Buffer.concat([canonicalBytes(meta as unknown as Json), Buffer.from('\n'), ...(base === null ? [] : [base]), post]);
}

function decodeDenyFile(b: Buffer): { meta: DenyFileMeta; base: Buffer | null; post: Buffer } | null {
  const nl = b.indexOf(0x0a);
  if (nl < 0) return null;
  let meta: DenyFileMeta;
  try {
    meta = JSON.parse(b.subarray(0, nl).toString('utf8')) as DenyFileMeta;
  } catch {
    return null;
  }
  if (meta.v !== 1 || typeof meta.id !== 'string' || typeof meta.path !== 'string' || typeof meta.post_len !== 'number') return null;
  const baseLen = meta.base_len ?? 0;
  if (nl + 1 + baseLen + meta.post_len !== b.length) return null;
  const base = meta.base_len === null ? null : b.subarray(nl + 1, nl + 1 + baseLen);
  return { meta, base, post: b.subarray(nl + 1 + baseLen) };
}

/** convert's outcome: quarantined = the record could not be decoded or converted (logged, moved to tmp/quarantine/). */
export type ConvertOutcome = 'converted' | 'local_only' | 'quarantined' | 'deferred';   // deferred (fix round 2): the files stay for a later convert

/** The per-key memory of one open shadow key (seat, claim, path): lost at a daemon restart (this task's Notes). */
interface KeyMemory { id: string; post: Buffer; turn: string; repeat: number; seq: number; }

/** The turn identity of the T1/T1R and escalation counters: seat.turn.promptId, a fallback (b) wake turn's start instant. */
export function turnKeyOf(seat: Seat): string {
  const t = seat.turn as Seat['turn'] & { wakeTurnStartMono?: number | null };
  return t.promptId ?? `wake@${t.wakeTurnStartMono ?? 'none'}`;
}

export class ShadowRecorder {
  private readonly keys = new Map<string, KeyMemory>();
  private readonly seqs = new Map<string, number>();                     // id → the last seq written
  private readonly converting = new Map<string, Promise<ConvertOutcome>>();
  /** Fix round 2 (item 3): pre-recorded id → the new id its ended SHADOW is created under (minted once, by currentId or the convert). */
  private readonly renamed = new Map<string, string>();
  /** Fix round 3 (item 2): the deferred ids the `shadows` ticker retries: the registry they convert into, the retries made, the next due time. */
  private readonly deferred = new Map<string, { bound: { holds: HoldRegistry; repo: GitRepo } | undefined; tries: number; dueMono: number }>();
  private readonly keyLocks = new Map<string, Promise<unknown>>();       // fix round 1: prerecord serialized per shadow key

  constructor(private readonly ctx: DaemonCtx) {}

  private tmpDir(): string {
    return join(this.ctx.repo.coworkDir, 'tmp');
  }

  /** The registry: a convertLeftovers caller's core (attach runs it before EngineView is bound), else EngineView.registry(). */
  private registry(bound?: { holds: HoldRegistry }): HoldRegistry {
    return bound?.holds ?? this.ctx.engine.registry();
  }

  /** The non-terminal SHADOW of key (seat, claim, path) in the registry (a daemon restart lost the key's memory). */
  private existingShadow(seatId: string, claimId: string, path: string): HoldRecord | null {
    const reg = this.registry();
    const hit = reg.byPath(path).find((r) => !isTerminal(r) && r.kind === 'PATCH' && r.paths.length === 1
      && (r.origin === seatId || r.origin.startsWith(`${seatId}/`)) && r.guards.some((g) => g.name === `claim:${claimId}`));
    return hit ?? null;
  }

  /** Shadow key (seat_id, claim_id, path), claim_id = the earliest intersected foreign claim; base = the current disk bytes at
   *  the first deny, post-image = the previous post-image with this tool_input applied (applyToolInput; chained denials compose;
   *  a retry the previous post-image already holds keeps it); writes denyRecordPath(coworkDir, id, seq) exclusively (0600,
   *  fsync) and calls crashpoint('deny.prerecord') before returning. id = the future hold_id (minted at the first deny of the
   *  key); repeat = 1-based count on this key in this turn; newRecord = the first deny of the key (INV-ONE-EVENT). null: no
   *  buildable post-image (the gate answers G2; 06 §3.5.3). */
  prerecord(seat: Seat, agentId: string | null, path: string, claimId: string, claimIds: readonly string[], input: EditInput, disk: ShortRead):
    Promise<{ id: string; repeat: number; newRecord: boolean } | null> {
    // Fix round 1 (CCI-19, INV-ONE-EVENT): one shadow key at a time, so concurrent denies from the seat's subagents mint one id and
    // the later post-image composes over the earlier one (the key memory is read and written across the awaits below).
    const key = `${seat.seatId ?? ''}\0${claimId}\0${path}`;
    const prev = this.keyLocks.get(key) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(() => this.prerecordNow(seat, agentId, path, claimId, claimIds, input, disk, key));
    this.keyLocks.set(key, run);
    void run.finally(() => { if (this.keyLocks.get(key) === run) this.keyLocks.delete(key); }).catch(() => undefined);
    return run;
  }

  private async prerecordNow(seat: Seat, agentId: string | null, path: string, claimId: string, claimIds: readonly string[], input: EditInput, disk: ShortRead,
    key: string): Promise<{ id: string; repeat: number; newRecord: boolean } | null> {
    const seatId = seat.seatId ?? '';
    if (disk.kind === 'unreadable') return null;
    const current = disk.kind === 'missing' ? Buffer.alloc(0) : disk.bytes;
    const turn = turnKeyOf(seat);
    const tool = toolOfInput(input);
    let mem = this.keys.get(key);
    if (mem !== undefined) {                                              // the key's SHADOW ended (released, dropped): a new record
      const rec = this.registry().get(mem.id);
      if (rec !== undefined && isTerminal(rec)) {
        this.keys.delete(key);
        mem = undefined;
      }
    }
    let id: string;
    let base: Buffer | null;
    let prev: Buffer;
    let newRecord = false;
    if (mem !== undefined) {
      id = mem.id;
      base = null;
      prev = mem.post;
    } else {
      const existing = this.existingShadow(seatId, claimId, path);
      if (existing !== null) {                                            // restart: compose over the current disk bytes, keep h0
        id = existing.id;
        base = null;
      } else {
        id = ulid(this.ctx.ports.random, this.ctx.ports.clock);
        base = current;
        newRecord = true;
      }
      prev = current;
    }
    const post = applyToolInput(tool, input, prev) ?? (mem !== undefined && applyToolInput(tool, input, current) !== null ? mem.post : null);
    if (post === null) return null;
    const repeat = mem !== undefined && mem.turn === turn ? mem.repeat + 1 : 1;
    await this.ctx.ports.fs.mkdirp(this.tmpDir(), 0o700);
    let seq = Math.max(mem?.seq ?? 0, this.seqs.get(id) ?? 0);
    for (;;) {
      seq += 1;
      const meta: DenyFileMeta = { v: 1, id, seq, seat_id: seatId, agent_id: agentId, claim_id: claimId, claim_ids: [...claimIds], path,
        base_len: base === null ? null : base.length, post_len: post.length };
      try {
        await this.ctx.ports.fs.writeFileExclusive(denyRecordPath(this.ctx.repo.coworkDir, id, seq), encodeDenyFile(meta, base, post), 0o600);
        break;
      } catch (e) {
        if ((e as { code?: unknown }).code !== 'EEXIST') throw e;
      }
    }
    await this.ctx.ports.fs.fsyncDir?.(this.tmpDir());                    // fix round 1: the new directory entry is durable before the reply
    this.seqs.set(id, seq);
    this.keys.set(key, { id, post, turn, repeat, seq });
    this.ctx.trace.emit({ kind: 'deny_record', peer: this.ctx.seats.peerId(), seat: seatId, id, phase: 'prerecord' });
    crashpoint('deny.prerecord');                                         // 06 §3.6.6 step 3: after the fsync, before the reply
    return { id, repeat, newRecord };
  }

  /** After the reply: both blobs through the clean path (hashRouteBStdin(…, write: true)) → the HLD-47 PATCH (SHADOW, OFF_DISK
   *  PARKED, offer pending_leftover, guard claim:<id>, origin <seat_id>[/<agent_id>]) created with the pre-recorded id, or its h1
   *  replaced; a required-filter failure → guards [claim:<id>, filter-failure] and no h1 (local_only, A11-4); every deny-<id>-*.bin
   *  this conversion read is deleted. Serialized per id. Fix round 3: `attach` (convertLeftovers) quarantines an undecodable file at
   *  once; `retry` (the shadows ticker) continues the id's backoff, any other call starts it over. */
  convert(id: string, bound?: { holds: HoldRegistry; repo: GitRepo }, o: { attach?: boolean; retry?: boolean } = {}): Promise<ConvertOutcome> {
    const prev = this.converting.get(id) ?? Promise.resolve('converted' as const);
    const next = prev.catch(() => 'converted' as const).then(async () => {
      const out = await this.convertNow(id, bound, o.attach === true);
      this.noteDeferred(id, bound, out, o.retry === true);
      return out;
    });
    this.converting.set(id, next);
    void next.finally(() => { if (this.converting.get(id) === next) this.converting.delete(id); }).catch(() => undefined);
    return next;
  }

  /** Fix round 3 (item 2): a deferred id is due again after DENY_RETRY_FIRST_MS, then after each doubled step, at most DENY_RETRY_MAX
   *  retries; any other outcome ends its backoff. */
  private noteDeferred(id: string, bound: { holds: HoldRegistry; repo: GitRepo } | undefined, out: ConvertOutcome, retry: boolean): void {
    if (out !== 'deferred') { this.deferred.delete(id); return; }
    const tries = retry ? (this.deferred.get(id)?.tries ?? 0) + 1 : 0;
    if (tries >= DENY_RETRY_MAX) { this.deferred.delete(id); return; }   // the next deny of the id or the next attach converts it
    this.deferred.set(id, { bound, tries, dueMono: this.ctx.ports.clock.monoMs() + DENY_RETRY_FIRST_MS * 2 ** tries });
  }

  /** Fix round 3 (item 2): the `shadows` ticker's run: every deferred id that is due is converted again (no new deny needed). */
  async retryDeferred(): Promise<void> {
    const now = this.ctx.ports.clock.monoMs();
    const due = [...this.deferred].filter(([, e]) => e.dueMono <= now);
    for (const [id, e] of due) await this.convert(id, e.bound, { retry: true }).catch(() => 'deferred' as const);
  }

  /** Fix round 2 (item 3): the id the SHADOW of pre-recorded id will carry: the id itself while its record is live or not yet created; a
   *  new id, minted once, when the record has ended (HoldRegistry.presetId refuses a taken id). Renames the TurnItems entries. */
  currentId(id: string, bound?: { holds: HoldRegistry; repo: GitRepo }): string {
    const done = this.renamed.get(id);
    if (done !== undefined) return done;
    const rec = this.registry(bound).get(id);
    if (rec === undefined || !isTerminal(rec)) return id;
    const next = ulid(this.ctx.ports.random, this.ctx.ports.clock);
    this.renamed.set(id, next);
    this.ctx.items.renameId(id, next);
    return next;
  }

  /** Never throws, never blocks attach, never loses a still-valid record (INV-NOLOSS; fix round 2, item 2). A conversion that throws (a
   *  git spawn error, a registry CAS error), a file that cannot be read now (EBUSY) or a file that does not decode yet (a prerecord still
   *  writing it) leaves every file of the id in place, logged (DENY_RECORD_KEPT), for the next convert (the shadows ticker's retry, the
   *  next deny's, or attach's). Only a file that does not decode and is older than DENY_WRITE_WINDOW_MS is quarantined
   *  (DENY_RECORD_QUARANTINED); at attach (fix round 3, item 1) no prerecord can be running, so such a file is a dead partial write
   *  (a kill -9 during the write) and is quarantined at once. */
  private async convertNow(id: string, bound: { holds: HoldRegistry; repo: GitRepo } | undefined, attach: boolean): Promise<ConvertOutcome> {
    const kept = (name: string, reason: string): ConvertOutcome => {
      this.ctx.log.write('warn', 'DENY_RECORD_KEPT', { name, reason });
      return 'deferred';
    };
    let names: string[];
    try {
      names = (await this.listTmp()).filter((n) => DENY_FILE.exec(n)?.[1] === id);
    } catch (e) {
      return kept(`deny-${id}-*`, errName(e));
    }
    const fs = this.ctx.ports.fs;
    const files: DenyFile[] = [];
    let wait: { name: string; reason: string } | null = null;
    for (const name of names) {
      const abs = join(this.tmpDir(), name);
      let bytes: Buffer;
      try {
        bytes = await fs.readFile(abs);
      } catch (e) {
        if ((e as { code?: unknown }).code === 'ENOENT') continue;           // converted or quarantined meanwhile
        const code = (e as { code?: unknown }).code;
        wait ??= { name, reason: typeof code === 'string' ? code : errName(e) };
        continue;
      }
      const d = decodeDenyFile(bytes);
      if (d !== null && d.meta.id === id) { files.push({ name, ...d }); continue; }
      const st = attach ? null : await fs.lstat(abs).catch(() => null);
      const old = attach || (st !== null && Number(st.mtimeNs / 1_000_000n) <= this.ctx.ports.clock.wallMs() - DENY_WRITE_WINDOW_MS);
      if (old) await this.quarantine(name, 'undecodable');
      else wait ??= { name, reason: 'undecodable_in_write_window' };
    }
    if (wait !== null) return kept(wait.name, wait.reason);             // the id's readable files wait with it (no conversion from a partial set)
    try {
      return await this.convertFiles(id, files, bound);
    } catch (e) {
      return kept(`deny-${id}-*`, errName(e));
    }
  }

  /** Moves tmp/<name> to tmp/quarantine/<name> (out of the leftover scan, kept for the doctor), else deletes it; logs either way. */
  private async quarantine(name: string, reason: string): Promise<void> {
    const fs = this.ctx.ports.fs;
    const dir = join(this.tmpDir(), 'quarantine');
    try {
      await fs.mkdirp(dir, 0o700);
      await fs.rename(join(this.tmpDir(), name), join(dir, name));
    } catch {
      await fs.unlink(join(this.tmpDir(), name)).catch(() => undefined);
    }
    this.ctx.log.write('warn', 'DENY_RECORD_QUARANTINED', { name, reason });
  }

  private async convertFiles(id: string, files: DenyFile[], bound?: { holds: HoldRegistry; repo: GitRepo }): Promise<ConvertOutcome> {
    const fs = this.ctx.ports.fs;
    files.sort((a, b) => a.meta.seq - b.meta.seq);
    const last = files[files.length - 1];
    const reg = this.registry(bound);
    if (last === undefined) return reg.get(id)?.local_only === true ? 'local_only' : 'converted';
    const { path, claim_id: claimId, seat_id: seatId, agent_id: agentId } = last.meta;
    const repo = bound?.repo ?? this.ctx.ports.git;
    const baseBytes = files.find((f) => f.base !== null)?.base ?? null;
    const existing = reg.get(id);
    // Fix round 1: the SHADOW ended (a fold released its claim, a drop) between the prerecord and this conversion → a new record with a
    // new id (h0: the first deny's base, else the A entry), never the ended id (HoldRegistry.presetId refuses a taken id).
    const ended = existing !== undefined && isTerminal(existing);
    const live = existing !== undefined && !ended ? existing : null;
    const target = ended ? this.currentId(id, bound) : id;              // fix round 2 (item 3): the id the reply named, if it named one
    const h0Hash = baseBytes === null ? null : await hashRouteBStdin(repo, baseBytes, path, true);
    const h1Hash = await hashRouteBStdin(repo, last.post, path, true);
    const failed = isFilterFailure(h1Hash) || (h0Hash !== null && isFilterFailure(h0Hash));
    // h0: the hashed base; else (a repeat after the record exists) the record's own; a base whose clean filter failed (or none at
    // all) names the A entry the gate saw (Ruling: the record's base without hashing the working-tree bytes).
    const aOid = (): OidOrAbsent => {
      try {
        return (this.ctx.engine?.A?.().get(path)?.oid as OidOrAbsent | undefined) ?? ABSENT;
      } catch {
        return ABSENT;                                                    // attach: EngineView is not bound yet
      }
    };
    const liveH0 = live !== null && 'h0' in live.blobs ? live.blobs.h0 : null;
    const liveH1 = live !== null && 'h1' in live.blobs ? live.blobs.h1 : null;
    const h0: OidOrAbsent = h0Hash !== null && !isFilterFailure(h0Hash) ? h0Hash : (liveH0 === null ? undefined : blobAt(liveH0, path)) ?? aOid();
    const guard = `claim:${claimId}`;
    if (live === null) {
      const birth = shadowRecord(guard, path, h0, failed ? ABSENT : (h1Hash as OidOrAbsent), agentId === null ? seatId : `${seatId}/${agentId}`);
      const blobs = failed && 'h0' in birth.blobs ? { h0: birth.blobs.h0, h1: {} as BlobMap } : birth.blobs;
      await reg.holdOutcome({ ...birth, blobs, id: target, ...(failed ? { guards: ['filter-failure'] } : {}) });
    } else if (failed) {
      if (!live.guards.some((g) => g.name === 'filter-failure')) await reg.addGuard(id, 'filter-failure');
      if (liveH0 !== null && Object.keys(liveH1 ?? {}).length > 0) await reg.transition(id, { blobs: { h0: liveH0, h1: {} } });
    } else if (liveH0 !== null && (liveH1 === null ? undefined : blobAt(liveH1, path)) !== h1Hash) {
      const h1: BlobMap = {};
      setBlob(h1, path, h1Hash as OidOrAbsent);
      await reg.transition(id, { blobs: { h0: liveH0, h1 } });
    }
    if (target !== id) for (const m of this.keys.values()) if (m.id === id) m.id = target;   // the key's next deny composes onto the new record
    this.renamed.delete(id);
    for (const f of files) await fs.unlink(join(this.tmpDir(), f.name)).catch(() => undefined);
    const out = failed || reg.get(target)?.local_only === true ? 'local_only' : 'converted';
    this.ctx.trace.emit({ kind: 'deny_record', peer: this.ctx.seats.peerId(), seat: seatId, id: target, phase: out === 'local_only' ? 'local_only' : 'converted' });
    return out;
  }

  private async listTmp(): Promise<string[]> {
    try {
      return (await this.ctx.ports.fs.readdir(this.tmpDir())).filter((n) => DENY_FILE.test(n));
    } catch (e) {
      if ((e as { code?: unknown }).code === 'ENOENT') return [];
      throw e;
    }
  }

  /** Daemon start (06 §3.6.6 step 7): every surviving tmp/deny-*.bin is converted before anything else; attach passes its core
   *  (EngineView is not bound yet at the first attach). Resolves the number of records converted. */
  async convertLeftovers(bound?: { holds: HoldRegistry; repo: GitRepo }): Promise<number> {
    let names: string[];
    try {
      names = await this.listTmp();
    } catch (e) {
      this.ctx.log.write('warn', 'DENY_RECORD_QUARANTINED', { name: 'tmp/', reason: errName(e) });   // never blocks attach
      return 0;
    }
    const ids = [...new Set(names.map((n) => DENY_FILE.exec(n)![1]!))].sort();
    for (const id of ids) await this.convert(id, bound, { attach: true }).catch(() => 'quarantined' as const);
    return ids.length;
  }
}

// Fix round 3 (item 2): the 1 s housekeeping tick retries the deferred deny records (DENY_RETRY_FIRST_MS, doubled, DENY_RETRY_MAX times).
registerTicker('shadows', (ctx: DaemonCtx): Promise<void> => ctx.shadows.retryDeferred());
