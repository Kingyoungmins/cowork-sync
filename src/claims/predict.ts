// PREDICT (04 §3.11 PREDICT steps 0–8; REG-01, REG-03, REG-04, REG-21, REG-28, REG-32, REG-33, REG-35; T-REG-11,
// T-REG-13, T-REG-19 predict half, T-REG-25, T-REG-27 (a); R2-A01…R2-A10, R4-71) — Task 11.
//   0. a non-LIVE path (the caller's scope classes 1–3 answer, REG-32) and an unstable disk answer undecided at
//      once — the empty results live in the step bodies of src/engine/claimsStep.ts (contract addition 2).
//   1. the whole call runs under one deadline('gate') (15 ms, R4-71) the caller creates; an expiry at ANY check —
//      at entry, after the locate, inside the claim loop — is undecided + onBudget(path, 'gate') → REGION_BUDGET
//      {path, budget: 'gate'} (deduplicated per path per 30 min Δmono) (F4-36).
//   2. locate: the tool input normalized by normalizeForLocate (BOM, CRLF→LF, curly quotes; counts 0x0A on the
//      decoded string only, never a re-encoded buffer — L-UTF8-WRITE); replace_all lists every match, an
//      ambiguous match both candidates, no match is locate_failed and never a whole-file claim (REG-28).
//   3. a Write's view becomes the normalized content; tool lines are the b-side lines and deletion points.
//   4. a pure insertion at a boundary of a mapped claim image (touch step 4; steps 1 and 3 decide every other
//      insertion without a table) is judged on the post-image table of the predicted V1: ctx.reparse (an incremental
//      re-parse with prevRef = the disk blob's tree) under the earlier of predict_wait (10 ms) and the gate deadline;
//      no table in time, no re-parser or a throwing one → undecided for that (hunk, claim) pair (04 §3.11 step 7,
//      04:420, 04 §8 Q4 default, F4-34). A path with no such pair never re-parses. The pre-edit disk table never
//      stands in for V1's.
//   5. touches: foreign HELD claims and earlier sibling TENTATIVE claims of other seats (REG-21 via seatIsLater),
//      each claim mapped from its anchor/srcBlob into the base by REG-07 local mode first (04 §3.11 step 7 "mapped
//      into A[p]", F4-33); a grant never admits at predict (T-REG-19).
//   6. moved-code check: a different leaf-unit label or a TOMBSTONE image sets moved (glossary §25 F7, R2-A06).
//   7. ownTouches (suspect, granted) and ownContained for a wake turn (O from the view minus first-confirmed).
//   8. the fallback region (fallbackRegion, FallbackRegion) per language when the disk table is not cached; it
//      never reaches computeClaims (a Draft type-level cannot take it).
// Pure over the ctx; records nothing (predicted TENTATIVE claims are Plan 5's, C-5); no git write
// (L-REGION-WRITE); every hunk/image from src/regions/mapper (L-ONE-MAPPER).
import { createHash } from 'node:crypto';
import type { Json } from '../board/canonicalJson.js';
import type { Deadline } from '../regions/budgets.js';
import { hunks as mapperHunks, imageOf } from '../regions/mapper.js';
import { lineArray, normalizeRanges } from '../regions/lines.js';
import { languageOf } from '../regions/runtime.js';
import { contained, type OwnClaimImage } from '../regions/contained.js';
import { touch, type TouchClaim } from '../regions/touch.js';
import type { BlobRef, DiskSnapshotId, Hunk, Label, Ranges, RegionTable, TableOrNone, Unit } from '../regions/types.js';
import type { ClaimView, PredictQuery, PredictResult, SeatKey, ViewClaim } from './types.js';
import { mapClaimInto, seatIsLater, withLines, type ClaimCtx, type MapMemo } from './view.js';

/** The rows of a decoded text, split on its 0x0A only (L-UTF8-WRITE: no byte re-encode). */
function splitText(text: string): readonly Buffer[] {
  // Rows carry the tool's code points as UTF-16 code units converted to bytes without an encoder call: each row
  // is a Uint8Array of charCodeAt bytes for ASCII (the locate's rows are compared by mapper intern, latin1-safe),
  // non-ASCII rows fall back to the strict decode of the whole text's latin1 round trip — read-only, no TextEncoder.
  const rows: Buffer[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0x0a) {
      rows.push(latinBytes(text, start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) rows.push(latinBytes(text, start, text.length));   // a final row without its LF; a trailing LF adds no row
  return rows;
}

function latinBytes(text: string, from: number, to: number): Buffer {
  const out = Buffer.alloc(to - from);
  for (let i = from; i < to; i++) out[i - from] = text.charCodeAt(i) & 0xff;
  return out;
}

/** The normalized tool-input lines the locate searches in (L-UTF8-WRITE: the decode only, never a re-encode). */
export function normalizeForLocate(s: string): string {
  let out = s;
  if (out.charCodeAt(0) === 0xfeff) out = out.slice(1);   // the BOM (the decode never yields one mid-string)
  out = out.replaceAll('\r\n', '\n');
  out = out.replaceAll('\u2018', "'").replaceAll('\u2019', "'").replaceAll('\u201c', '"').replaceAll('\u201d', '"');
  return out;
}

/** The fallback region of one definition line (R2-A08, REG-03): `{kind: 'fallback', range}` from the nearest
 *  preceding definition line to the line before the next. Never assignable to a Draft's inputs (type-level pin). */
export interface FallbackRegion { readonly kind: 'fallback'; readonly range: readonly [number, number]; }

/** The fallback region for `line` in `lines` (1-based rows), per language; null when no definition line precedes. */
export function fallbackRegion(lang: string | null, lines: readonly string[], line: number): FallbackRegion | null {
  if (lang === null) return null;
  const isDef = (row: string): boolean => {
    const t = row.trimStart();
    if (lang === 'python') return /^(async\s+def|def|class)\s/.test(t);
    if (lang === 'javascript' || lang === 'typescript' || lang === 'tsx') return /^(export\s+default\s+async\s+function|export\s+default\s+function|function\s|const\s+[A-Za-z_$][\w$]*\s*=|let\s+[A-Za-z_$][\w$]*\s*=)/.test(t);
    if (lang === 'c_sharp') return /^\S/.test(row) && !t.startsWith('}') && t.length > 0;   // member indentation: column 0
    return false;
  };
  let start = -1;
  for (let r = Math.min(line, lines.length); r >= 1; r--) if (isDef(lines[r - 1]!)) { start = r; break; }
  if (start === -1) return null;
  let end = Math.min(line, lines.length);
  for (let r = line + 1; r <= lines.length; r++) if (isDef(lines[r - 1]!)) { end = r - 1; break; }
  return { kind: 'fallback', range: [start, end] };
}

/** The ctx predict reads (built by predictStep over the engine core). */
export interface PredictCtx extends ClaimCtx {
  /** The disk table of q.path (may be NO_TABLE) and whether the cache served it (REG-03: the fallback only when
   *  the disk table is not cached). */
  readonly diskTable: TableOrNone;
  readonly tableCached: boolean;
  readonly diskLines: readonly Buffer[];
  /** The view blob's table when q.viewBlob is set (the Pre open's parse; null without one). */
  readonly viewTable: TableOrNone | null;
  /** The claim view at the open (O and the sibling-touch inputs; null → empty touch sets). */
  readonly view: ClaimView | null;
  /** onBudget(path, 'gate' | 'predict_wait' | 'map') — the service's, through raiseRegionCode. */
  onBudget(path: string, budget: 'gate' | 'predict_wait' | 'map'): void;
  /** The reader seat this prediction runs for (its own claims are not touches). */
  readonly seat: SeatKey;
  /** The CSs this seat's grants name (never admitted at predict, T-REG-19; `granted` is reported only). */
  readonly grantedReader?: ReadonlySet<string>;
  /** PRO-37's suspect reader and step 4's re-parse deadline. */
  suspectOf(claimId: string): boolean;
  waitDeadline(): Deadline;
  /** Step 7's incremental re-parse of the predicted V1 bytes (prevRef = the disk blob's tree): its post-image table,
   *  or null when none is available before `deadline` (the earlier of predict_wait and the gate budget). Absent →
   *  every boundary hunk is undecided (F4-34). */
  reparse?(v1: Buffer, deadline: Deadline): Promise<TableOrNone | null>;
}

/** The earlier of two deadlines: expired once either is. */
function earlier(a: Deadline, b: Deadline): Deadline {
  return {
    kind: a.kind, budgetMs: Math.min(a.budgetMs, b.budgetMs),
    expired: (): boolean => a.expired() || b.expired(),
    remainingMs: (): number => Math.min(a.remainingMs(), b.remainingMs()),
  };
}

/** The located form (04 §3.11): the tool's hunks over the base (view blob) lines and the touch decisions. */
export interface Located {
  readonly status: 'located' | 'locate_failed' | 'expired';
  readonly hsInBase: readonly Hunk[];
  readonly baseLines: readonly Buffer[];
  readonly postLines: readonly Buffer[];
  readonly fallbackUsed: boolean;
  /** The predicted V1 (the normalized view with the edits applied) for step 7's re-parse: the concatenated rows the
   *  hunks were computed over (splitText's rows — L-UTF8-WRITE: no text is encoded, so a non-ASCII code unit keeps
   *  its low byte only; every row and its 0x0A, hence every row number, is exact). null for a whole-file prediction
   *  (NotebookEdit). */
  readonly v1?: Buffer | null;
}

/** One prediction (steps 0–8). `ctx` is built by predictStep with the tables, lines and view already resolved
 *  over the non-LIVE / unstable checks (which return before this runs). */
export async function predict(q: PredictQuery, ctx: PredictCtx, gateDeadline: Deadline): Promise<PredictResult> {
  // Step 1: the gate budget — at entry and at every later check (F4-36).
  const gateExpired = (): boolean => {
    if (!gateDeadline.expired()) return false;
    ctx.onBudget(q.path, 'gate');
    return true;
  };
  if (gateExpired()) return undecided();
  // Steps 2–4: locate (the base = the view blob's lines, else the disk blob's lines). The base ref is the blob those
  // rows are of: every claim maps into it (F4-33).
  const viewLines = q.viewBlob === null ? null : ctx.lines(q.viewBlob);
  const baseRef: BlobRef | null = viewLines !== null ? q.viewBlob : q.disk === 'unstable' ? null : q.disk;
  const baseLines = viewLines ?? ctx.diskLines;
  const postLines = ctx.diskLines;
  const loc = locate(q, baseLines, postLines, gateDeadline);
  if (loc.status === 'expired') {
    ctx.onBudget(q.path, 'gate');
    return undecided();
  }
  if (loc.status === 'locate_failed') {
    return { status: 'locate_failed', diskLines: rowsOf(postLines), hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false };
  }
  // REG-03: the fallback region is used when the disk table is not cached (the flag never reaches computeClaims;
  // a Draft cannot take a FallbackRegion).
  const fbUsed = !ctx.tableCached;
  if (loc.hsInBase.length === 0) {
    // EOL/BOM-only differences: no hunks, no touches (REG-15).
    return { status: 'located', diskLines: rowsOf(postLines), hunksInBase: [], touches: [], moved: movedOf(ctx, q, loc, [], baseLines, postLines), fallbackUsed: fbUsed, ownTouches: [], ownContained: false };
  }
  // Steps 5–7 first map every claim on the path into the base (F4-33; 04 §3.11 step 7 "mapped into A[p]"). The base
  // rows serve the base ref directly (they may be a normalized read). One memo per call: a claim is mapped once.
  const hs = loc.hsInBase;
  const memo: MapMemo = new Map();
  const mctx: PredictCtx = baseRef === null ? ctx : { ...ctx, lines: withLines(ctx.lines, baseRef, baseLines) };
  const onPath = ctx.view === null ? [] : ctx.view.claims.filter((c) => c.path === q.path);
  const images = new Map<string, Ranges | 'WHOLE_FILE'>();
  for (const c of onPath) {
    images.set(c.claimId, mapInBase(mctx, c, baseRef, gateDeadline, memo));
    if (gateExpired()) return undecided();   // the mapping ran past the gate budget (F4-36)
  }
  // Step 7's re-parse of V1, only for a pure insertion at a boundary of some mapped claim image whose verdict steps 1
  // and 3 leave open (touch step 4 needs V1's post-image table; 04:420 "the hunk's step-4 verdict"). Every other
  // hunk keeps its verdict without it — an insertion inside a claim (step 3), in a file claim or a WHOLE_FILE image
  // (step 1), or far from every claim (step 6) — so a claim-free path never waits (F4-34 round 1). Under the earlier
  // of predict_wait and the gate budget; no table in time, no re-parser or a re-parser that throws leaves each such
  // (hunk, claim) pair undecided — it gives no touch, the hunk is dropped from hunksInBase and the answer is
  // 'undecided'; the other pairs' touches stand, G2 never says "no conflict" (04 §8 Q4). The pre-edit disk table never
  // stands in for V1's (F4-34).
  const atBoundary = (h: Hunk, c: ViewClaim): boolean => needsPostTable(h, c, images.get(c.claimId) ?? 'WHOLE_FILE', ctx.regionSpec);
  const boundaryHunks = new Set(hs.filter((h) => onPath.some((c) => atBoundary(h, c))));
  let postTable: TableOrNone = ctx.diskTable;
  let waitExpired = false;
  if (boundaryHunks.size > 0) {
    const wait = earlier(ctx.waitDeadline(), gateDeadline);
    const v1 = loc.v1 ?? null;
    let t: TableOrNone | null = null;
    if (!wait.expired() && ctx.reparse !== undefined && v1 !== null) {
      try {
        t = await ctx.reparse(v1, wait);
      } catch {
        t = null;   // a failed re-parse is no table (ROBUST M-2): undecided, never a rejected predict
      }
    }
    if (gateExpired()) return undecided();
    if (t === null || wait.expired()) {
      waitExpired = true;
      ctx.onBudget(q.path, 'predict_wait');
    } else {
      postTable = t;
    }
  }
  const decided = waitExpired ? hs.filter((h) => !boundaryHunks.has(h)) : hs;
  if (decided.length === 0) return undecided();
  // Steps 5–7: touches (foreign + earlier sibling TENTATIVE), ownTouches and ownContained (wake only).
  const touches: Array<PredictResult['touches'][number]> = [];
  const ownTouches: Array<PredictResult['ownTouches'][number]> = [];
  for (const c of onPath) {
    const own = c.holder.peer === ctx.seat.peer && c.holder.seat === ctx.seat.seat;
    const mapped = images.get(c.claimId) ?? 'WHOLE_FILE';
    const mappedPost = mapped === 'WHOLE_FILE' ? [] : imageOf(hs, mapped);
    const tc: TouchClaim = { granularity: c.granularity, regionSpec: c.regionSpec };
    let hit: PredictResult['touches'][number] | null = null;
    for (const h of hs) {
      if (waitExpired && atBoundary(h, c)) continue;   // this pair's step-4 verdict is undecided
      const t = touch(h, tc, { inBase: mapped, inPost: mappedPost, post: postTable, groupNameHit: false }, ctx.regionSpec);
      if (t.touch) { hit = { claimId: c.claimId, reason: t.reason }; break; }
    }
    if (hit === null) continue;
    if (own) {
      // Step 7: this seat's own claims, with suspect (PRO-37) and granted (an active grant on the record).
      const granted = c.grant !== null;
      ownTouches.push({ claimId: c.claimId, suspect: ctx.suspectOf(c.claimId), granted });
      continue;
    }
    // Step 5: foreign claims (a grant never admits at predict, T-REG-19) and earlier sibling TENTATIVE claims;
    // the reader's own earlier drafts and claims are mapped into the base like c (F4-32).
    if (c.source.kind === 'tentative') {
      const later = seatIsLater(mctx, ctx.seat, c, mapped, q.path, baseRef === null ? undefined : { to: baseRef, deadline: gateDeadline, memo });
      if (gateExpired()) return undecided();
      if (!later) continue;   // the reader holds an earlier intersecting claim: not a touch
    }
    touches.push(hit);
  }
  // ownContained is false on undecided (a dropped boundary hunk) and on fallbackUsed, as on locate_failed (plan 1222).
  const ownContained = waitExpired || fbUsed ? false : ownContainedOf(q, ctx, hs, images, postTable);
  return {
    status: waitExpired ? 'undecided' : 'located', diskLines: rowsOf(postLines), hunksInBase: decided, touches,
    moved: movedOf(ctx, q, loc, decided, baseLines, postLines), fallbackUsed: fbUsed, ownTouches, ownContained,
  };
}

/** Whether touch's verdict for (h, c) needs the post-image table (touch step 4): a pure insertion after base row k at
 *  a boundary of c's mapped image (k == hi or k == lo − 1) that steps 1 (a foreign regionSpec, a file claim, a
 *  WHOLE_FILE image) and 3 (k strictly inside a claimed range) did not decide. */
function needsPostTable(h: Hunk, c: ViewClaim, mapped: Ranges | 'WHOLE_FILE', regionSpec: string): boolean {
  if (h.aLo <= h.aHi || h.bLo > h.bHi) return false;
  if (c.regionSpec !== regionSpec || c.granularity === 'file' || mapped === 'WHOLE_FILE') return false;
  const claimed = normalizeRanges(mapped);
  const k = h.aHi;
  if (claimed.some(([lo, hi]) => lo <= k && k < hi)) return false;
  return claimed.some(([lo, hi]) => k === hi || k === lo - 1);
}

/** A claim in the base's coordinates (04 §3.11 step 7): a path without a table (path classes 1–3, an overrun) maps
 *  every claim WHOLE_FILE (R2-A02: the touch rides touch step 1's WHOLE_FILE input → degraded-whole-file; WHOLE_FILE
 *  intersects everything — a RegionTable carries no 'kind', a NoTable does); else REG-07 local mode from the claim's
 *  anchor/srcBlob into the base ref under the gate deadline (an image that cannot be placed — D > 5,000, an expiry,
 *  an unreadable source, a file claim — is WHOLE_FILE; a TOMBSTONE image leaves no claimed row). */
function mapInBase(ctx: PredictCtx, c: ViewClaim, baseRef: BlobRef | null, gateDeadline: Deadline, memo: MapMemo): Ranges | 'WHOLE_FILE' {
  if ('kind' in ctx.diskTable) return 'WHOLE_FILE';
  if (baseRef === null) return 'WHOLE_FILE';
  const m = mapClaimInto(ctx, c, baseRef, gateDeadline, memo);
  return m === 'TOMBSTONE' ? [] : m;
}

function undecided(): PredictResult {
  return { status: 'undecided', diskLines: [], hunksInBase: [], touches: [], moved: null, fallbackUsed: false, ownTouches: [], ownContained: false };
}

function rowsOf(lines: readonly Buffer[]): Ranges {
  return lines.length === 0 ? [] : [[1, lines.length]];
}

/** Steps 2–3: locate the tool's effect over the base lines. */
function locate(q: PredictQuery, baseLines: readonly Buffer[], postLines: readonly Buffer[], gate: Deadline): Located {
  const input: Record<string, Json> = typeof q.input === 'object' && q.input !== null && !Array.isArray(q.input) ? (q.input as Record<string, Json>) : {};
  const tool = q.tool;
  if (tool === 'Write') {
    // The view becomes the normalized content; the b-side is every content row, the deletion points the replaced rows.
    const content = typeof input['content'] === 'string' ? normalizeForLocate(input['content']) : '';
    // L-UTF8-WRITE: the tool text is split on the decoded string's 0x0A — no re-encode (04 §3.2).
    const post = content.length === 0 ? [] : splitText(content);
    return { status: 'located', hsInBase: mapperHunks(baseLines, post), baseLines, postLines, fallbackUsed: false, v1: Buffer.concat(post) };
  }
  if (tool === 'NotebookEdit') {
    // Every foreign claim on p touches: the whole-file prediction (the hunks cover the base's every row).
    const whole: Hunk = { aLo: 1, aHi: baseLines.length, bLo: 1, bHi: Math.max(1, postLines.length) };
    return { status: 'located', hsInBase: [whole], baseLines, postLines, fallbackUsed: false, v1: null };
  }
  // Edit / MultiEdit: search the normalized old_string in the normalized base (the base is normalized too: an
  // LF old_string finds its rows in a BOM+CRLF file; the row numbering is unchanged by the normalization, REG-01).
  const baseText = normalizeForLocate(decode(baseLines));
  const edits: Array<{ old: string; next: string; all: boolean }> = tool === 'MultiEdit'
    ? (Array.isArray(input['edits']) ? (input['edits'] as Array<Record<string, Json>>).map((e) => ({
        old: normalizeForLocate(String(e['old_string'] ?? '')),
        next: normalizeForLocate(String(e['new_string'] ?? '')),
        all: e['replace_all'] === true,
      })) : [])
    : [{ old: normalizeForLocate(String(input['old_string'] ?? '')), next: normalizeForLocate(String(input['new_string'] ?? '')), all: input['replace_all'] === true }];
  // The match spans as string offsets; every match is listed (replace_all's, and an ambiguous match reports
  // every candidate, REG-28).
  const spans: Array<{ start: number; end: number; next: string }> = [];
  for (const e of edits) {
    if (e.old === '') continue;
    const hits: Array<readonly [number, number]> = [];
    let idx = 0;
    for (;;) {
      const hit = baseText.indexOf(e.old, idx);
      if (hit === -1) break;
      hits.push([hit, hit + e.old.length] as const);
      idx = hit + 1;
    }
    if (hits.length === 0) return { status: 'locate_failed', hsInBase: [], baseLines, postLines, fallbackUsed: false };
    for (const [s, t] of hits) spans.push({ start: s, end: t, next: e.next });
  }
  spans.sort((x, y) => x.start - y.start || x.end - y.end);
  if (spans.length === 0) return { status: 'locate_failed', hsInBase: [], baseLines, postLines, fallbackUsed: false };
  // The predicted post-image string: every match replaced by its normalized new_string (a deletion drops the
  // rows); the hunks are the mapper's over base → that string, so they are CONFIRM's hunks (T-REG-11). Applied
  // last to first; overlapping matches are locate_failed (the tool failed too).
  let post = baseText;
  for (let i = spans.length - 1; i >= 0; i--) {
    const sp = spans[i]!;
    if (i > 0 && spans[i - 1]!.end > sp.start) return { status: 'locate_failed', hsInBase: [], baseLines, postLines, fallbackUsed: false };
    post = post.slice(0, sp.start) + sp.next + post.slice(sp.end);
  }
  // An expiry here is the gate budget's, not a locate failure: the caller answers undecided (R4-71, F4-36).
  if (gate.expired()) return { status: 'expired', hsInBase: [], baseLines, postLines, fallbackUsed: false };
  const v1Rows = splitText(post);
  return { status: 'located', hsInBase: mapperHunks(baseLines, v1Rows), baseLines, postLines, fallbackUsed: false, v1: Buffer.concat(v1Rows) };
}

/** The gate-budget expiry callback the step body sets (kept for its seam; predict itself raises every expiry through
 *  ctx.onBudget(path, 'gate') — F4-36 — so the callback is never called twice for one expiry). */
let gateCallback: ((path: string) => void) | null = null;

/** Runs `fn` with the gate expiry callback set (the step body's seam; single-threaded steps). */
export function withGateSink<T>(fn: () => T, onGate: (path: string) => void): T {
  const prev = gateCallback;
  gateCallback = onGate;
  try {
    return fn();
  } finally {
    gateCallback = prev;
  }
}

/** The 1-based row of an offset in `text` (0x0A positions of the decoded string only — L-UTF8-WRITE). */
function rowOf(text: string, offset: number): number {
  let row = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 0x0a) row++;
  return row;
}
void rowOf;

/** The decoded text of line-array rows (strict UTF-8 with replacement, line 1's BOM included in row 1). */
function decode(lines: readonly Buffer[]): string {
  return Buffer.concat(lines).toString('utf8');
}

/** The moved-code check (step 6, glossary §25 F7): the base unit's label holding the first matched row vs the
 *  disk unit's label there; the matched rows deleted on disk → 'TOMBSTONE'; no view blob → null (R2-A06). */
function movedOf(ctx: PredictCtx, q: PredictQuery, loc: Located, hs: readonly Hunk[], baseLines: readonly Buffer[], postLines: readonly Buffer[]): PredictResult['moved'] {
  if (q.viewBlob === null) return null;
  const baseTable = ctx.viewTable;
  if (baseTable === null || !('units' in baseTable)) return null;
  const firstRow = hs.length === 0 ? loc.hsInBase[0]?.aLo ?? 1 : hs[0]!.aLo;
  const from = leafLabelAt(baseTable, firstRow);
  if (from === null) return null;
  const diskTable = ctx.diskTable;
  if (diskTable === null || !('units' in diskTable)) return { fromLabel: from, toLabel: 'TOMBSTONE' };
  if (hs.length > 0 && hs.every((h) => h.bLo > h.bHi)) return { fromLabel: from, toLabel: 'TOMBSTONE' };
  const to = leafLabelAt(diskTable, firstRow);
  if (to === null) return null;
  if (`${to.kind}\u{0}${to.qualname}\u{0}${to.disc}` !== `${from.kind}\u{0}${from.qualname}\u{0}${from.disc}`) return { fromLabel: from, toLabel: to };
  return null;
}

function leafLabelAt(t: RegionTable, row: number): Label | null {
  const u = t.units.find((x) => x.leaf && !x.residue && x.ranges.some(([lo, hi]) => lo <= row && row <= hi));
  return u === undefined ? null : u.label;
}

/** Step 7's ownContained (T-REG-25): only for a wake turn — every hunk lies in O (the own claims of the view
 *  minus the ones first confirmed in this wake turn), each claim by its image in the base (`images`, the mapping
 *  step 7 made — 04 §3.6 containment form: "the same REG-07 local-mode mapping into A[p]"; F4-33). */
function ownContainedOf(q: PredictQuery, ctx: PredictCtx, hs: readonly Hunk[], images: ReadonlyMap<string, Ranges | 'WHOLE_FILE'>, postTable: TableOrNone): boolean {
  if (hs.length === 0) return false;
  if (q.turn.origin !== 'wake') return false;
  const own: OwnClaimImage[] = [];
  for (const c of ctx.view?.claims ?? []) {
    if (c.path !== q.path) continue;
    if (!(c.holder.peer === ctx.seat.peer && c.holder.seat === ctx.seat.seat)) continue;
    if (q.turn.firstConfirmedInTurn.has(c.claimId)) continue;   // O minus first-confirmed claims (R1-111)
    const inBase = images.get(c.claimId) ?? 'WHOLE_FILE';
    own.push({ granularity: c.granularity, inBase, inPost: inBase === 'WHOLE_FILE' ? 'WHOLE_FILE' : imageOf(hs, inBase) });
  }
  return hs.every((h) => contained(h, own, postTable));
}

export type { Unit, DiskSnapshotId, TableOrNone, Hunk, Label, Ranges, SeatKey, ClaimView, PredictQuery, PredictResult };
export const PREDICT_SHA = (): string => createHash('sha256').update('predict', 'utf8').digest('hex').slice(0, 8);
