// src/claude/daemon/attribJournal.ts — the apply journal and the ATTRIBUTION note (06 §3.13 items 1 and 3, CCI-43,
// R2-D1, R5-09; Task 12). Registers the step journal.attribution; subscribeJournal (the composition) feeds it from
// DeferSet.onApplied.
import { registerStep } from './pipeline.js';
import { lineArray } from '../../regions/lines.js';
import { hunks } from '../../regions/mapper.js';
import { ABSENT, type Oid } from '../../git/oid.js';
import { postState, type ReadSets } from './post.js';
import type { CarrierItem } from './carriers.js';
import type { DaemonCtx } from './ctx.js';
import type { AppliedPath } from '../../engine/deps.js';

/** One journaled apply. `claimId` (additive) names the claim a held-variant note is about (carriers.ts reads it as the
 *  slot's `claims` param, SlotExtraPort's heldAttribClaimIds). */
export interface ApplyRecord { path: string; rows: readonly [number, number]; label: string; name: string; held: boolean; mono: number; claimId?: string | null; }

const JOURNAL_CAP = 512;

export class ApplyJournal {
  private readonly records: ApplyRecord[] = [];
  private readonly replaced = new Map<string, number>();   // path → the newest writer replace (READ_REPLACED)
  /** The composition passes the daemon clock (replacedWithin's now); a test double without one reads 0. */
  constructor(private readonly now: () => number = () => 0) { }

  /** Every apply (from ClaudeEnginePort.applied + the engine's incoming CS writer and display name). Rows are kept in
   *  mono order (fix round 1, item 5), so attributionNote's early break never skips a row recorded out of order. */
  record(r: ApplyRecord): void {
    let i = this.records.length;
    while (i > 0 && this.records[i - 1]!.mono > r.mono) i--;
    this.records.splice(i, 0, r);
    if (this.records.length > JOURNAL_CAP) this.records.shift();
    const had = this.replaced.get(r.path);
    if (had === undefined || had < r.mono) this.replaced.set(r.path, r.mono);
  }

  /** A writer replace without rows (a deletion, a binary): READ_REPLACED's input only. */
  noteReplaced(path: string, mono: number): void {
    this.replaced.set(path, mono);
  }

  /** At most one coalesced ATTRIBUTION per PostToolUse for applies since the seat's previous tool call into its read set
   *  (a full read, or a ranged read overlapping ± ATTRIB_RANGE_SLACK_LINES): the newest one; ≤ 600 with the slot. */
  attributionNote(seatId: string, sinceMono: number, reads: ReadSets): CarrierItem | null {
    for (let i = this.records.length - 1; i >= 0; i--) {
      const r = this.records[i]!;
      if (r.mono <= sinceMono) break;
      if (!reads.overlaps(seatId, r.path, r.rows)) continue;
      const params: Record<string, string | number | null> = { path: r.path, lines: `${r.rows[0]}-${r.rows[1]}`, label: r.label, name: r.name, held: r.held ? 'true' : 'false' };
      if (r.held && r.claimId) params['claims'] = r.claimId;
      return { code: 'ATTRIBUTION', params, eventId: null, family: 'attribution', mandatory: false, slot: 'attribution', tier: 0 };
    }
    return null;
  }

  /** READ_REPLACED (2 s): the writer replaced the path within the last `ms`. */
  replacedWithin(path: string, ms: number): boolean {
    const at = this.replaced.get(path);
    return at !== undefined && this.now() - at <= ms;
  }
}

/** The changed rows of an apply (from → to, 1-based inclusive on the new side): the span of the line hunks; null when
 *  nothing line-shaped changed. */
export function appliedRows(from: Buffer | null, to: Buffer | null): readonly [number, number] | null {
  const hs = hunks(from === null ? [] : lineArray(from), to === null ? [] : lineArray(to));
  if (hs.length === 0) return null;
  const lo = hs[0]!.bLo;
  const hi = Math.max(lo, hs[hs.length - 1]!.bHi);
  return [lo, hi];
}

/** The composition's one subscription (DeferSet.onApplied): every applied path is journaled with its rows (the blob
 *  diff runs after the apply, off the engine's path), the writer's display name, the claim label (claimLabelText, `?`
 *  with noRegions, X-23) and whether that claim is still HELD; the read sets learn the apply instant. */
export function subscribeJournal(ctx: DaemonCtx): () => void {
  return ctx.defer.onApplied((detail: ReadonlyArray<AppliedPath>) => {
    const mono = ctx.ports.clock.monoMs();
    ctx.readSets.noteApplied(detail.map((d) => d.path));
    for (const d of detail) ctx.journal.noteReplaced(d.path, mono);
    void journalRows(ctx, detail).catch((e: unknown) => {
      ctx.log.write('error', 'DAEMON_INTERNAL_ERROR', { where: 'journal.attribution', error: e instanceof Error ? e.name : 'unknown' });
    });
  });
}

/** The rows are stamped when they arrive (after the blob reads), not at the apply: a row whose reads finish after the
 *  seat's next tool call still counts as "since" that call and rides the one after it (fix round 1, item 5). */
async function journalRows(ctx: DaemonCtx, detail: ReadonlyArray<AppliedPath>): Promise<void> {
  for (const d of detail) {
    if (d.writer === null) continue;                                     // not an incoming teammate change
    const read = async (o: typeof d.from): Promise<Buffer | null> => (o === ABSENT ? null : ctx.ports.git.readBlob(o as Oid));
    const rows = appliedRows(await read(d.from), await read(d.to));
    if (rows === null) continue;
    const claim = heldClaimOn(ctx, d.path, d.writer, rows);
    ctx.journal.record({ path: d.path, rows, label: claim === null ? '?' : claim.label, name: ctx.engine.displayName(d.writer), held: claim !== null,
      mono: ctx.ports.clock.monoMs(),
      claimId: claim?.claimId ?? null });
  }
}

/** The writer's claim on the path that is still HELD (folded) and overlaps the rows, if any. */
function heldClaimOn(ctx: DaemonCtx, path: string, writer: string, rows: readonly [number, number]): { claimId: string; label: string } | null {
  const view = ctx.bindings.regions.claimView();
  if (view === null) return null;
  for (const c of view.claims) {
    if (c.path !== path || c.holder.peer !== writer || (c.source as { kind?: unknown } | null)?.kind !== 'folded') continue;
    const spans = [...c.regionSpec.matchAll(/(\d+)-(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    if (c.granularity === 'file' || spans.length === 0 || spans.some((s) => rows[0] <= s[1] && rows[1] >= s[0])) {
      return { claimId: c.claimId, label: (c.label as { simple: string } | null)?.simple ?? '?' };
    }
  }
  return null;
}

/** journal.attribution (every PostToolUse): one ATTRIBUTION for the applies since the seat's previous tool call, in the
 *  attribution slot (≤ CAPS.POST_SLOT with a SlotExtraPort item); none under PULL_MODE (06 §3.16.1). */
registerStep('journal.attribution', (r, d, ctx) => {
  const seatId = r.seat.seatId ?? '';
  if (seatId === '' || r.frame.event !== 'PostToolUse') return Promise.resolve();
  const st = postState(ctx);
  const now = ctx.ports.clock.monoMs();
  const since = st.lastCall.get(seatId) ?? Number.NEGATIVE_INFINITY;
  st.lastCall.set(seatId, now);
  if (r.seat.flags?.has('PULL_MODE') === true) return Promise.resolve();
  const note = ctx.journal.attributionNote(seatId, since, ctx.readSets);
  if (note !== null) d.items.push(note);
  return Promise.resolve();
});
