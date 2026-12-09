// src/claude/daemon/undoView.ts — the undo view (CCI-68, FEAT-F10-10, 05 Algorithm REV view mode, glossary §29.7 Revert row; Task 14).
// plan3RevertView delegates to Plan 3 Task 17's revertView (merged: src/holds/revertCs.ts, X-09); undoView renders a RevertView as the
// cowork_show text: no object, no file, nothing written or sent (F10-04).
import { revertView, type RevertView } from '../../holds/revertCs.js';
import type { EngineCore } from '../../engine/core.js';
import { renderClaude } from '../../i18n/claude.js';
import { claudeLang, resolveHumanLang } from '../../i18n/locale.js';
import { C } from '../wire/constants.js';
import type { ClaudeLang, Params } from './claudeDaemon.js';
import type { DaemonCtx } from './ctx.js';

/** X-09: RevertView is declared by Plan 3 Task 17 in src/holds/revertCs.ts and imported here — undoView.ts declares no local copy. */
export type { RevertView };

/** Plan 3's revertView (X5-14, X-09); no object, no file; Plan 6's CoordHost.undo is this port (X-55). */
export interface RevertViewPort { view(csId: string): Promise<RevertView>; }

/** A14-2 (X-09): Plan 3 Task 17 has merged, so the binding delegates in one line to revertView(core, csId) (R5-59's summary-only stopgap is
 *  not needed). */
export const plan3RevertView: (core: EngineCore) => RevertViewPort = (core: EngineCore) => ({ view: (csId: string) => revertView(core, csId) });

/** 10-product §3.9a / 06 §3.16.3 undo view secret scan: the text a hit line is replaced by. */
export const REDACTED = '[redacted: secret-scan]';

const langOf = (ctx: DaemonCtx): ClaudeLang =>
  claudeLang(resolveHumanLang({ user: ctx.prefs().language, team: ctx.engine.teamLanguage(), osLocale: ctx.osLocale ?? null }).lang);
const line = (id: string, p: Params, lang: ClaudeLang): string => renderClaude(id, p, lang);
const s = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** The CS summary line: author, origin, commits, paths (06 §3.16.3 "for a cs_id: author, origin, commits, paths"). */
function summaryLine(v: RevertView, csId: string, lang: ClaudeLang): string {
  const sm = (typeof v.summary === 'object' && v.summary !== null && !Array.isArray(v.summary) ? v.summary : {}) as Record<string, unknown>;
  return line('T-SHOW.cs', {
    cs: s(sm['cs']) || csId, author: s(sm['writer']) || s(sm['author']) || 'this PC', origin: s(sm['origin']),
    commits: typeof sm['commits'] === 'number' ? sm['commits'] : null, paths: typeof sm['paths'] === 'number' ? sm['paths'] : null,
    ...(typeof sm['reason'] === 'string' ? { reason: sm['reason'] } : {}),
  }, lang);
}

/** Per-ctx state: the 30 s guard per (seat, cs_id) and the one-at-a-time chain (REV view jobs at background priority, CCI-68). */
interface ViewState { guard: Map<string, { mono: number; digest: string; paths: readonly string[] }>; chain: Promise<unknown>; }
const states = new WeakMap<DaemonCtx, ViewState>();
const stateOf = (ctx: DaemonCtx): ViewState => {
  let st = states.get(ctx);
  if (st === undefined) { st = { guard: new Map(), chain: Promise.resolve() }; states.set(ctx, st); }
  return st;
};

/** TIP and the materialized blobs of the view's paths (the guard's digest, CCI-68). */
const digestOf = (ctx: DaemonCtx, paths: readonly string[]): string =>
  JSON.stringify([ctx.engine.tipHeight(), ctx.engine.foldedHeight(), paths.map((p) => ctx.engine.materializedOid(p))]);

/**
 * T-SHOW_UNDO.head, per path a -U3 stored-form diff current → reverted (or one .human line), the .kept and .skip lines, .foot; > 8,000 → whole
 * paths dropped from the end with .trunc; another peer's CS → summary and .notown; every diff line through NoteScanPort ('status'; a hit →
 * [redacted: secret-scan]; unavailable → no diff lines); one view at a time; SHOW_NO_CHANGE for the same (seat, cs_id) within 30 s while TIP and
 * the materialized blobs of its paths are unchanged. An unknown id answers the text 'UNKNOWN_ID', an ambiguous one 'AMBIGUOUS_ID <ids>' (≤ 5
 * candidates), which cowork_show maps to its refusals.
 */
export function undoView(seatId: string, csId: string, ctx: DaemonCtx): Promise<string> {
  const st = stateOf(ctx);
  const run = st.chain.then(() => renderView(seatId, csId, ctx, st));
  st.chain = run.catch(() => undefined);
  return run;
}

async function renderView(seatId: string, csId: string, ctx: DaemonCtx, st: ViewState): Promise<string> {
  const lang = langOf(ctx);
  const key = `${seatId}\u0000${csId}`;
  const now = ctx.ports.clock.monoMs();
  const last = st.guard.get(key);
  if (last !== undefined && now - last.mono < C.SHOW_THROTTLE_MS && digestOf(ctx, last.paths) === last.digest) return line('SHOW_NO_CHANGE', {}, lang);
  const v = await ctx.bindings.revertView.view(csId);
  if (v.kind === 'unknown') return 'UNKNOWN_ID';
  if (v.kind === 'ambiguous') return `AMBIGUOUS_ID ${(v.candidates ?? []).slice(0, 5).join(', ')}`;
  const head = [summaryLine(v, csId, lang)];
  if (v.kind === 'notown') return [...head, line('T-SHOW_UNDO.notown', { cs: csId }, lang)].join('\n');
  if (v.kind === 'summary_only') return head.join('\n');
  const scan = ctx.bindings.noteScan;
  const probe = await scan.scan('', 'status');
  const blocks: string[] = [];
  for (const p of v.paths) {
    if (p.diff !== undefined) {
      if (!probe.available) continue;                             // R5-42, OQ-11 (r2): no scanner → no diff lines
      const out: string[] = [`--- ${p.path}`];
      for (const l of p.diff.split('\n')) {
        if (l === '') continue;
        out.push((await scan.scan(l, 'status')).hit ? REDACTED : l);
      }
      blocks.push(out.join('\n'));
    } else if (p.human !== undefined) {
      blocks.push(line('T-SHOW_UNDO.human', { path: p.path, why: p.human, cs: csId }, lang));
    }
  }
  const tail = [
    ...v.kept.map((k) => line('T-SHOW_UNDO.kept', { path: k.path, line: k.line }, lang)),
    ...v.paths.filter((p) => p.skip !== undefined).map((p) => line('T-SHOW_UNDO.skip', { path: p.path, REVSKIP: p.skip ?? '' }, lang)),
  ];
  const foot = line('T-SHOW_UNDO.foot', { cs: csId }, lang);
  const top = [...head, line('T-SHOW_UNDO.head', { cs: csId }, lang)];
  // Over 8,000: whole paths from the end (never mid-diff), then whole kept/skip lines from the end, each counted in T-SHOW_UNDO.trunc; the
  // foot always stays last. If the head alone still passes the cap, its lines are dropped whole from the end too.
  const assemble = (headN: number, n: number, t: number): string => {
    const dropped = (blocks.length - n) + (tail.length - t);
    return [...top.slice(0, headN), ...blocks.slice(0, n), ...tail.slice(0, t), ...(dropped > 0 ? [line('T-SHOW_UNDO.trunc', { n: dropped }, lang)] : []), foot].join('\n');
  };
  let n = blocks.length;
  let t = tail.length;
  let h = top.length;
  let text = assemble(h, n, t);
  while (text.length > C.CAPS.SHOW && n > 0) { n--; text = assemble(h, n, t); }
  while (text.length > C.CAPS.SHOW && t > 0) { t--; text = assemble(h, n, t); }
  while (text.length > C.CAPS.SHOW && h > 0) { h--; text = assemble(h, n, t); }
  const paths = v.paths.map((p) => p.path);
  st.guard.set(`${seatId}\u0000${csId}`, { mono: ctx.ports.clock.monoMs(), digest: digestOf(ctx, paths), paths });
  return text;
}
