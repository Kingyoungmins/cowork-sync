// src/claude/daemon/evidence.ts — the acting-verb evidence store (SEC-25, SEC-26, CCI-54, INV-HUMANONLY, R5-13, R5-14, R5-38; Task 15).
// Evidence comes only from a human-classified /cowork UserPromptExpansion: the hook frame's `evidence` record (the `evidence.expansion`
// step below) or, when the loader could not deliver it, the HMAC-tagged line the loader appended to <gitdir>/cowork/tmp/evidence.jsonl.
// A record is matched by (verb, args_sha256) only, ≤ 60 s Δmono after its mono_ns, once. The read-only `since` grant (X-02) is a
// separate list that never counts as evidence. Nothing here reads prompt text or arguments: only args_sha256 (SEC-26).
// Clocks: mono_ns is the loader's process.hrtime.bigint(), the machine clock, so every age, expiry and prune is measured on `now` (machineMonoMs
// in production, the same source as the heartbeats); ctx.ports.clock (the daemon clock, another origin) only paces the waits.
import { timingSafeEqual } from 'node:crypto';
import type { EvidenceRecord, ActingVerb } from '../wire/frames.js';
import { evidenceTag, NONCE_RE } from '../wire/hookInput.js';
import { C } from '../wire/constants.js';
import type { Seat } from './seats.js';
import type { DaemonCtx, HookRequest } from './ctx.js';
import { registerStep } from './pipeline.js';
import { machineMonoMs } from '../../ports/clock.js';

/** How often a waiting await/awaitGrant re-checks (and await re-reads the file): 09 §3.13 step 4's 50 ms. */
const RECHECK_MS = 50;
/** V-7: every mint's (verb, mono) stays answerable this long for mintedWithin, consumed or not; its prompt_id is refused as a duplicate as long
 *  (09 §2, INV-HUMANONLY: the loader's file copy of a delivered or consumed record never mints a second time). */
const MINT_MEMORY_MS = 120_000;
/** TC-SEC-07: an untagged line is accepted only for these verbs (written before ipc.key existed: /cowork start, doctor). They are also the only
 *  verbs a file line may mint for without a seat (they run before one exists): a seatless mint skips the wake check (SEC-25(b)). */
const UNTAGGED_VERBS: ReadonlySet<string> = new Set(['start', 'doctor']);
/** A mono_ns ahead of the machine clock by more than this is refused: the loader stamps it before the daemon reads it, on the same clock. */
const MONO_SKEW_MS = 1_000;

interface Rec { promptId: string; seatId: string | null; verb: string; args: string; mono: number; used: boolean; }
interface Grant { promptId: string; seatId: string | null; args: string; mono: number; used: boolean; }

const monoOf = (ns: string): number | null => (/^[0-9]{1,30}$/.test(ns) ? Number(BigInt(ns) / 1_000_000n) : null);
const hasNonce = (s: string): boolean => new RegExp(NONCE_RE.source).test(s);

export class EvidenceStore {
  private readonly records: Rec[] = [];
  private readonly grants: Grant[] = [];
  private readonly mints: Array<{ verb: string; mono: number; promptId: string }> = [];

  constructor(private readonly ctx: DaemonCtx, private readonly key: Buffer | null, private readonly now: () => number = machineMonoMs) {}

  /** From a human-classified /cowork UserPromptExpansion only (never a wake-classified one, never one carrying a cws- nonce, never a
   *  UserPromptSubmit); one per prompt_id. Additive (A15-9): `nonces` are the expansion's NONCE_RE matches the frame carries. */
  mint(seat: Seat, r: EvidenceRecord, nonces: readonly string[] = []): 'minted' | 'duplicate' | 'refused_wake' | 'refused_nonce' {
    return this.mintFrom(seat, r, nonces);
  }

  private mintFrom(seat: Seat | null, r: EvidenceRecord, nonces: readonly string[]): 'minted' | 'duplicate' | 'refused_wake' | 'refused_nonce' {
    const seatId = seat?.seatId ?? null;
    if (nonces.length > 0 || [r.prompt_id, r.verb, r.seat_key].some(hasNonce)) {
      this.traceEvidence(seatId, r.verb, r.prompt_id, 'refuse', 'nonce');
      return 'refused_nonce';
    }
    if (seat !== null && this.ctx.turns.classifyExpansion(seat, r.prompt_id, []) === 'wake') {
      this.traceEvidence(seatId, r.verb, r.prompt_id, 'refuse', 'wake');
      return 'refused_wake';
    }
    if (this.records.some((x) => x.promptId === r.prompt_id) || this.mints.some((m) => m.promptId === r.prompt_id)) return 'duplicate';
    const mono = monoOf(r.mono_ns);
    if (mono === null || mono - this.now() > MONO_SKEW_MS) {
      this.traceEvidence(seatId, r.verb, r.prompt_id, 'refuse', 'mono');
      return 'refused_nonce';
    }
    this.records.push({ promptId: r.prompt_id, seatId, verb: r.verb, args: r.args_sha256, mono, used: false });
    this.mints.push({ verb: r.verb, mono, promptId: r.prompt_id });
    const now = this.now();
    while (this.mints.length > 0 && now - this.mints[0]!.mono > MINT_MEMORY_MS) this.mints.shift();
    this.traceEvidence(seatId, r.verb, r.prompt_id, 'mint', null);
    return 'minted';
  }

  /** Reads <gitdir>/cowork/tmp/evidence.jsonl: a line whose HMAC-SHA256(ipc.key, "evidence" ‖ canonical line) verifies → minted; an untagged
   *  line only for start/doctor (written while ipc.key did not exist); a bad tag → discarded + SEC_EVIDENCE_TAG_INVALID. The file is moved
   *  aside before it is read (the loader's next append starts a new file), so every line leaves it: a minted one lives on in memory, where
   *  it is consumed or expires after 60 s. */
  async ingestFile(): Promise<void> {
    const fs = this.ctx.ports.fs;
    const file = `${this.ctx.repo.coworkDir}/tmp/evidence.jsonl`;   // the loader's own spelling (src/entry/hook.ts)
    const work = `${file}.ingest`;
    let buf: Buffer;
    try {
      await fs.rename(file, work);
      buf = await fs.readFile(work);
      await fs.unlink(work);
    } catch {
      return;   // no file (the common case), or the loader holds it open: the next 50 ms check reads it
    }
    for (const line of buf.toString('utf8').split('\n')) {
      if (line.trim() === '') continue;
      let o: Record<string, unknown>;
      try {
        o = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      const { tag, ...rest } = o;
      const r = rest as unknown as EvidenceRecord;
      if (typeof r.verb !== 'string' || typeof r.prompt_id !== 'string' || typeof r.args_sha256 !== 'string' || typeof r.mono_ns !== 'string'
        || typeof r.seat_key !== 'string' || r.used !== false || Object.keys(rest).length !== 6) continue;
      if (tag === undefined) {
        if (!UNTAGGED_VERBS.has(r.verb)) continue;
      } else if (typeof tag !== 'string' || this.key === null || !this.verifies(r, tag)) {
        this.ctx.security.event('SEC_EVIDENCE_TAG_INVALID', {});
        this.traceEvidence(null, r.verb, null, 'refuse', 'tag');
        continue;
      }
      const mono = monoOf(r.mono_ns);
      if (mono === null || this.now() - mono > C.EVIDENCE_MAX_AGE_MS) continue;   // expired: dropped
      const seat = this.ctx.seats.byKey(r.seat_key);
      if (seat === null && !UNTAGGED_VERBS.has(r.verb)) {
        this.traceEvidence(null, r.verb, r.prompt_id, 'refuse', 'seat');
        continue;
      }
      this.mintFrom(seat, r, []);
    }
  }

  private verifies(r: EvidenceRecord, tag: string): boolean {
    const want = Buffer.from(evidenceTag(this.key!, r), 'hex');
    const got = /^[0-9a-f]{64}$/.test(tag) ? Buffer.from(tag, 'hex') : Buffer.alloc(0);
    return got.length === want.length && timingSafeEqual(got, want);
  }

  /** P7 A5-2: an unused record with the same verb and args_sha256 minted ≤ maxAgeMs earlier (Δmono via mono_ns), waiting ≤ waitMs (ingesting
   *  the file every 50 ms); marks it used (single use). */
  async await(e: { verb: ActingVerb; argsSha256: string }, o: { maxAgeMs: number; waitMs: number }): Promise<{ ok: true; seatId: string | null } | { ok: false }> {
    const m = await this.match(e, o);
    if (!m.ok || !m.take()) return { ok: false };
    return { ok: true, seatId: m.seatId };
  }

  /** await without the consumption (review fix 4): the caller checks its own preconditions first, then take() marks the record used and
   *  traces `consume` — false if another request took it meanwhile. Call take() in the same synchronous step as the checks. */
  async match(e: { verb: ActingVerb; argsSha256: string }, o: { maxAgeMs: number; waitMs: number }): Promise<{ ok: true; seatId: string | null; take: () => boolean } | { ok: false }> {
    const clock = this.ctx.ports.clock;
    const start = clock.monoMs();
    for (;;) {
      await this.ingestFile();
      const now = this.now();
      this.expire(now);
      const hit = this.records.find((x) => !x.used && x.verb === e.verb && x.args === e.argsSha256 && now - x.mono <= o.maxAgeMs);
      if (hit !== undefined) {
        const take = (): boolean => {
          if (hit.used) return false;
          hit.used = true;
          this.traceEvidence(hit.seatId, hit.verb, hit.promptId, 'consume', null);
          return true;
        };
        return { ok: true, seatId: hit.seatId, take };
      }
      const left = start + o.waitMs - clock.monoMs();
      if (left <= 0) return { ok: false };
      await clock.sleep(Math.min(RECHECK_MS, left));
    }
  }

  /** X-02: the one read-only grant API of every plan; a human-classified /cowork since expansion records it; never evidence; renews no lease. */
  grant(seat: Seat, verb: 'since', argsSha256: string, promptId: string): void {
    if (verb !== 'since') return;
    if (this.ctx.turns.classifyExpansion(seat, promptId, []) === 'wake') {
      this.traceEvidence(seat.seatId, verb, promptId, 'refuse', 'wake');
      return;
    }
    if (this.grants.some((g) => g.promptId === promptId)) return;
    this.grants.push({ promptId, seatId: seat.seatId, args: argsSha256, mono: this.now(), used: false });
    this.traceEvidence(seat.seatId, verb, promptId, 'grant', null);
  }

  /** R5-57: an unused 'since' grant of argsSha256 minted ≤ maxAgeMs before it is matched, waiting ≤ waitMs and re-checking every 50 ms;
   *  true marks it used (single use). Its one caller is HumanActivity.sinceRan (Task 16). */
  async awaitGrant(verb: 'since', argsSha256: string, o: { maxAgeMs: number; waitMs: number }): Promise<boolean> {
    const clock = this.ctx.ports.clock;
    const start = clock.monoMs();
    for (;;) {
      const now = this.now();
      this.expire(now);
      const hit = verb === 'since' ? this.grants.find((g) => !g.used && g.args === argsSha256 && now - g.mono <= o.maxAgeMs) : undefined;
      if (hit !== undefined) {
        hit.used = true;
        this.traceEvidence(hit.seatId, verb, hit.promptId, 'consume', 'grant');
        return true;
      }
      const left = start + o.waitMs - clock.monoMs();
      if (left <= 0) return false;
      await clock.sleep(Math.min(RECHECK_MS, left));
    }
  }

  /** V-7 (Plan 7 X7-11): true iff a /cowork <verb> expansion was minted (used or not) within windowMs of atMonoMs (machine clock), Δmono both ways. Read-only. */
  mintedWithin(verb: ActingVerb, atMonoMs: number, windowMs: number): boolean {
    return this.mints.some((m) => m.verb === verb && Math.abs(m.mono - atMonoMs) <= windowMs);
  }

  /** Used records and records or grants older than 60 s leave memory (an unused one is traced `expire`). */
  private expire(now: number): void {
    for (let i = this.records.length - 1; i >= 0; i--) {
      const x = this.records[i]!;
      if (x.used || now - x.mono > C.EVIDENCE_MAX_AGE_MS) {
        if (!x.used) this.traceEvidence(x.seatId, x.verb, x.promptId, 'expire', null);
        this.records.splice(i, 1);
      }
    }
    for (let i = this.grants.length - 1; i >= 0; i--) {
      const g = this.grants[i]!;
      if (g.used || now - g.mono > C.GRANT_MAX_AGE_MS) this.grants.splice(i, 1);
    }
  }

  private traceEvidence(seat: string | null, verb: string, promptId: string | null, op: 'mint' | 'grant' | 'consume' | 'refuse' | 'expire', why: string | null): void {
    this.ctx.trace.emit({ kind: 'evidence', peer: this.ctx.seats.peerId(), seat, verb, promptId, op, why });
  }
}

/** `evidence.expansion` (UserPromptExpansion, after turn.expansion): the frame's evidence record is minted (the store re-checks the wake
 *  classification and the nonces); a `/cowork since` expansion records the read-only grant (X-02). status, wrap and every other verb
 *  without an evidence record record nothing. */
registerStep('evidence.expansion', (r: HookRequest, _d, ctx: DaemonCtx): Promise<void> => {
  const p = r.frame.payload;
  if (p.event !== 'UserPromptExpansion') return Promise.resolve();
  if (p.evidence !== null) ctx.evidence.mint(r.seat, p.evidence, p.nonces);
  else if (p.verb === 'since' && p.nonces.length === 0 && r.frame.h.prompt_id !== null) ctx.evidence.grant(r.seat, 'since', p.args_sha256, r.frame.h.prompt_id);
  return Promise.resolve();
});
