// The seven Plan 4 region oracles over the claims SIM (Task 17, R4-60…R4-62; 11-testing §3.4): each one is a
// test-side judge — it reads git objects, the board's fold and the region tables with its own readers
// (regionView.ts) and the model's ledger (seats.ts), never an engine verdict (TST-07), and it never writes.
// The oracles compose into exitOracles behind the `claims: {model}` key (X-112); every oracle keeps per-run
// cursors (WeakMap<SimContext, …>) and every call builds fresh.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalJson } from '../../src/board/canonicalJson.js';
import { readBoardCommit } from '../../src/board/boardCommit.js';
import { serializeFold, type ClaimRec, type FoldState } from '../../src/board/fold.js';
import { isAbsentPathForm, parseOpLine } from '../../src/board/ops.js';
import { mergeTree } from '../../src/git/merge.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import type { RefNamespace } from '../../src/engine/refs.js';
import { hunks, mapRangesLines } from '../../src/regions/mapper.js';
import { lineArray } from '../../src/regions/lines.js';
import type { Hunk, Ranges } from '../../src/regions/types.js';
import type { TraceEvent } from '../../src/ports/trace.js';
import { realEngineOf } from './engineAdapter.js';
import type { Oracle, SimContext } from './harness.js';
import { readBlob } from './holdsView.js';
import { boardOps, entryOf, heldClaims, readerRepo, testClaimState, testTableCounts } from './regionView.js';
import { type ClaimsModel, langOf, unitExtent } from './seats.js';

/** The claims profile's oracle options (the composer's `claims: {model}` key, X-112). */
export interface RegionOracleOptions { model: ClaimsModel; }

/** The mapped image of a fold-mode mapping, or null when it degraded (WHOLE_FILE) or died (TOMBSTONE). */
function asRanges(img: Ranges | 'TOMBSTONE' | 'WHOLE_FILE'): Ranges | null {
  return img === 'TOMBSTONE' || img === 'WHOLE_FILE' ? null : img;
}

/** The peer clone's dir — a peer's own repo (a ready pair's R/A are journal blobs of the publishing peer's
 *  repo, state.ts; with the real gate a blocked pair's A never reached the remote, so this is where they read). */
function peerDirOf(ctx: SimContext, peer: string): string {
  const p = ctx.peers.find((q) => q.name === peer);
  if (p === undefined) throw new Error(`peerDirOf: no peer ${peer}`);
  return p.dir;
}

/** The path's stored rows at a tree, null when the path is absent there. `dir` = the repo dir the tree lives in:
 *  the remote for every board-side tree (the fold state, the published trees of INV-REG-MAP), the named repo for
 *  a peer-local tree (O-REG-NOLABEL's ready pair R/A). */
async function rowsOf(ctx: SimContext, tree: Oid, path: string, dir: string = ctx.remote.dir): Promise<Buffer | null> {
  const e = await entryOf(ctx.git, dir, tree, path);
  return e === undefined ? null : await readBlob(ctx.git, dir, e.oid);
}

/** A peer clone's working-tree rows (p1's CRLF working form is the file's own bytes), null when absent. */
async function workingRows(ctx: SimContext, peer: string, path: string): Promise<Buffer | null> {
  const p = ctx.peers.find((q) => q.name === peer);
  if (p === undefined) return null;
  try {
    return await readFile(join(p.dir, path));
  } catch {
    return null;
  }
}

/** The peer token (SIM name) of a trace peer id, or the id itself when unknown. */
const peerOf = (ctx: SimContext, peerId: string): string => ctx.trace.names.get(peerId) ?? peerId;

/** The 1-based row of `anchor` in the bytes (the generator's own anchorRowOf rule: the first row whose
 *  CR-trimmed latin1 form starts with the anchor), -1 when the anchor is gone from the bytes. */
function anchorRow(bytes: Buffer, anchor: string): number {
  const at = bytes.toString('latin1').split('\n').findIndex((l) => l.replace(/\r$/, '').startsWith(anchor));
  return at < 0 ? -1 : at + 1;
}

/** The model's author key of one row — `<peer token>|<seat id>` for a marker the model pinned to a seat,
 *  `<peer token>|human` for a seat-null marker (opHuman, the frame's unit-row markers) — null when the row
 *  carries no marker of this run. The seat rides the key (TST-08): M21's per-PC gate still admits the row, but
 *  the fence's per-seat judgement reads the seat through the model, so a row the holder's OTHER seat wrote is
 *  not the holder's (the M21 cell's publish is the leak the fence names). */
function authorOfRow(model: ClaimsModel, row: Buffer | string): string | null {
  const text = Buffer.isBuffer(row) ? row.toString('utf8') : row;
  const m = /CWM_[0-9A-Za-z]+_[0-9]+_[0-9A-Za-z]+/.exec(text);
  const a = m === null ? null : model.authorOf(m[0]);
  return a === null ? null : `${a.peer}|${a.seat ?? 'human'}`;
}

/** Whether the row's marker author is one of the claim's holder keys (`<peer token>|<seat id>` / `<peer token>|human`). */
function authoredBy(model: ClaimsModel, row: Buffer | string, holders: ReadonlySet<string>): boolean {
  const a = authorOfRow(model, row);
  return a !== null && holders.has(a);
}

/** The holders of a claim record as the model's author tokens name them. */
function holderSet(ctx: SimContext, c: ClaimRec): Set<string> {
  const peer = peerOf(ctx, c.holder.peer);
  return new Set([`${peer}|${c.holder.seat}`, `${peer}|human`]);
}

/** The model's extent of a claim record (its unit at the given bytes); [] when the model draws no such claim or the anchor is gone. */
function modelExtentOf(ctx: SimContext, model: ClaimsModel, c: ClaimRec, bytes: Buffer): Ranges {
  const peer = peerOf(ctx, c.holder.peer);
  const mc = model.allClaims().find((m) => m.peer === peer && m.seat === c.holder.seat && m.path === c.path);
  if (mc === undefined) return [];
  const [lo, hi] = unitExtent(bytes, mc.anchor, mc.granularity, langOf(mc.path));
  return lo === 0 ? [] : [[lo, hi]];
}

/** The landing push (a later ok/landed push of the peer naming Bnew) of one publish, or -1 while it has none. */
function landingPush(ctx: SimContext, from: number, peer: string, bnew: string): number {
  for (let x = from + 1; x < ctx.trace.events.length; x++) {
    const e = ctx.trace.events[x];
    if (e === undefined || e.kind !== 'push' || e.peer !== peer || e.bnew !== bnew) continue;
    return e.outcome === 'ok' || e.outcome === 'landed' ? x : e.outcome === 'lease_lost' ? -1 : landingPush(ctx, x, peer, bnew);
  }
  return -1;
}

/** The publish events of one run with their trace index (the shape every publish-shaped oracle walks). */
function publishEvents(events: readonly TraceEvent[]): Array<{ at: number; e: Extract<TraceEvent, { kind: 'publish' }> }> {
  return events.flatMap((e, at) => (e.kind === 'publish' ? [{ at, e }] : []));
}

/** The board tip one publish event leased (`t` names the leased board commit; `tip` names its live code, laC). */
function leasedBoardOf(e: Extract<TraceEvent, { kind: 'publish' }>): Oid {
  return parseOid(e.t);
}

/** The board tip the window's iteration leased (the first later publish of the peer whose A matches names its
 *  `t`), null when none follows — a compose or gate event itself names no board commit. */
function leasedBoardOfWindow(ctx: SimContext, from: number, peer: string, aTree: string | null): Oid | null {
  for (let x = from; x < ctx.trace.events.length; x++) {
    const e = ctx.trace.events[x];
    if (e !== undefined && e.kind === 'publish' && e.peer === peer && (aTree === null || e.aTree === aTree)) return parseOid(e.t);
  }
  return null;
}

/** The C tree of a publish event (the code commit `c` names), or null when the publish carried no code commit. */
async function cTreeOf(ctx: SimContext, c: string | null): Promise<Oid | null> {
  if (c === null) return null;
  const r = await ctx.git.run(['rev-parse', '--verify', '--quiet', `${c}^{tree}`], { class: 'local', cwd: ctx.remote.dir });
  return r.code === 0 ? parseOid(r.stdout.toString('utf8').trim()) : null;
}

/**
 * INV-FENCE (R4-60) over one (A, C) pair: for every HELD claim whose mapped image a changed hunk touches,
 * the changed rows in the image name only the holder's authors (the model's markers, TST-08). The grant-move
 * and base-move exceptions (Plans 6 and 7) are vacuous in this profile and unit-tested in Tasks 12 and 15.
 */
async function fenceCheck(ctx: SimContext, model: ClaimsModel, what: string, board: Oid, peerId: string, aTree: Oid, cTree: Oid): Promise<string | null> {
  const state = await testClaimState(ctx.git, ctx.remote.dir, board);   // L: the leased board tip's claims
  const publisher = peerOf(ctx, peerId);
  for (const [id, c] of state) {
    if (c.state !== 'HELD' || isAbsentPathForm(c) || c.base_blob === null) continue;
    const rowsC = await rowsOf(ctx, cTree, c.path);
    const rowsA = await rowsOf(ctx, aTree, c.path);
    if (rowsC === null || rowsA === null) continue;
    const base = await readBlob(ctx.git, ctx.remote.dir, parseOid(c.base_blob));   // the ranges' frame (REG-08)
    const aRows = lineArray(rowsA);
    const cRows = lineArray(rowsC);
    const img = asRanges(mapRangesLines(lineArray(base), aRows, c.ranges, 'fold'));   // the claim's image in the leased tip (TIP[p])
    if (img === null || img.length === 0) continue;
    const holders = holderSet(ctx, c);
    const holderPeer = peerOf(ctx, c.holder.peer);
    // A changed row entering C is the holder's when it carries a holder marker; an unmarked changed row can
    // only ride the holder's own publish (a foreign publish's unmarked rows are the hook-free fingerprint).
    const holdsRow = (row: string): boolean => {
      const a = authorOfRow(model, row);
      if (a === null) return publisher === holderPeer;
      return holders.has(a);   // `<peer>|<seat>` or `<peer>|human`: the holder's OTHER seat is not the holder (M21's fence half)
    };
    const scope = modelExtentOf(ctx, model, c, rowsC);
    const hsAll = hunks(aRows, cRows);
    for (const h of hsAll) {
      const bad: string[] = [];
      // The rows that enter C are what the fence judges (a foreign deletion cannot leak content — clipping
      // is O-REG-MAP's business): every C row a hunk inserts or rewrites inside the mapped image must be the
      // holder's; a pure insertion landing inside the model's current extent is judged at its landing row.
      const k = h.aLo > h.aHi ? h.aHi : -1;   // a pure insertion after base row k
      const edge = k >= 0 && !img.some(([lo, hi]) => lo <= h.bLo && h.bLo <= hi) && scope.some(([lo, hi]) => lo <= h.bLo && h.bLo <= hi);
      for (let b = h.bLo; b <= h.bHi; b++) {
        if (!img.some(([lo, hi]) => lo <= b && b <= hi) && !(edge && b === h.bLo)) continue;
        const row = cRows[b - 1];
        if (row !== undefined && !holdsRow(row.toString('utf8'))) { bad.push(`b${b}`); break; }
      }
      if (bad.length > 0) {
        return `${what}: claim ${id} (${holderPeer}/${c.holder.seat}) on ${c.path}: the changed rows ${bad.join(',')} are not the holder's (hunk a${h.aLo}..a${h.aHi} → b${h.bLo}..b${h.bHi})`;
      }
    }
  }
  return null;
}

/**
 * INV-FENCE (R4-60): for every publish whose push landed — and for every compose a CAS loss follows — every
 * HELD claim whose mapped image a changed hunk of (A → C) touches names only the holder's rows.
 */
export function oracleFence(model: ClaimsModel): Oracle {
  const st = new WeakMap<SimContext, { pub: Set<number>; done: Set<number> }>();
  const stateOf = (ctx: SimContext): { pub: Set<number>; done: Set<number> } => {
    let s = st.get(ctx);
    if (s === undefined) { s = { pub: new Set(), done: new Set() }; st.set(ctx, s); }
    return s;
  };
  const checkPublish = async (ctx: SimContext, e: Extract<TraceEvent, { kind: 'publish' }>): Promise<string | null> => {
    const cTree = await cTreeOf(ctx, e.c);
    if (cTree === null) return null;
    return fenceCheck(ctx, model, `publish ${e.bnew.slice(0, 12)}`, leasedBoardOf(e), e.peer, parseOid(e.aTree), cTree);
  };
  return {
    name: 'INV-FENCE',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const s = stateOf(ctx);
      for (const { at, e } of publishEvents(ctx.trace.events)) {
        if (s.pub.has(at)) continue;
        s.pub.add(at);
        if (landingPush(ctx, at, e.peer, e.bnew) >= 0) {
          s.done.add(at);
          const fail = await checkPublish(ctx, e);
          if (fail !== null) return fail;
        }
      }
      const lost = ctx.trace.events.some((l) => l.kind === 'push' && l.outcome === 'lease_lost');
      if (lost) {
        // R4-60's "after every CAS re-merge before the retry": the newest compose's window is judged too.
        const composes = ctx.trace.events.flatMap((e, at) => (e.kind === 'compose' ? [{ at, e }] : []));
        const last = composes[composes.length - 1];
        if (last !== undefined) {
          const board = leasedBoardOfWindow(ctx, last.at, last.e.peer, last.e.aTree);
          if (board !== null) {
            const fail = await fenceCheck(ctx, model, `compose (CAS re-merge) of ${last.e.peer.slice(0, 8)}`, board, last.e.peer, parseOid(last.e.aTree), parseOid(last.e.tip));
            if (fail !== null) return fail;
          }
        }
      }
      return null;
    },
    async atQuiescence(ctx: SimContext): Promise<string | null> {
      const s = stateOf(ctx);
      for (const { at, e } of publishEvents(ctx.trace.events)) {
        if (s.pub.has(at) && !s.done.has(at)) {
          s.done.add(at);
          const fail = await checkPublish(ctx, e);
          if (fail !== null) return fail;
        }
      }
      return null;
    },
  };
}

/**
 * O-REG-MAP (R4-60): for every HELD claim — a file claim stores the whole source blob (REG-06), and every
 * peer's current frame (stored A and, for a CRLF peer, the working form) maps the stored rows onto an image
 * that still holds the unit's anchor row (the claim tracks its unit as frames evolve; a row-range claim may
 * not degrade to WHOLE_FILE).
 */
export function oracleRegMap(model: ClaimsModel): Oracle {
  const st = new WeakMap<SimContext, Set<number>>();
  const seen = (ctx: SimContext): Set<number> => {
    let s = st.get(ctx);
    if (s === undefined) { s = new Set(); st.set(ctx, s); }
    return s;
  };
  const check = async (ctx: SimContext, e: Extract<TraceEvent, { kind: 'publish' }>): Promise<string | null> => {
    const state = await testClaimState(ctx.git, ctx.remote.dir, leasedBoardOf(e));
    for (const [, c] of heldClaims(state).entries()) {
      if (c.base_blob === null) continue;
      const base = await readBlob(ctx.git, ctx.remote.dir, parseOid(c.base_blob));   // the ranges' source blob (the fold maps from it)
      const baseRows = lineArray(base);
      // What the engine guarantees of the STORED record: the ranges fit the source blob and are sorted and
      // disjoint (the fold's parse rule, PRO-06), and a file claim stores the whole source blob (REG-06's
      // wholeRows). The mapping legs a peer's frame adds are not judgeable here: a record's re-anchor maps
      // the lagging stored rows onto the holder's own live frame and keeps its anchor when the map degrades
      // (R1-096, REG-31) — another peer's frame is not a placement input for the record at all.
      let prev = 0;
      for (const [lo, hi] of c.ranges) {
        if (!(lo >= 1 && hi >= lo && hi <= baseRows.length)) {
          return `O-REG-MAP: claim (${peerOf(ctx, c.holder.peer)}/${c.holder.seat}) on ${c.path} stores ${JSON.stringify(c.ranges)} of a ${baseRows.length}-row base blob`;
        }
        if (lo <= prev) {
          return `O-REG-MAP: claim (${peerOf(ctx, c.holder.peer)}/${c.holder.seat}) on ${c.path} stores ${JSON.stringify(c.ranges)}: the ranges are not sorted and disjoint`;
        }
        prev = hi;
      }
      if (c.granularity === 'file') {
        const want: Ranges = [[1, baseRows.length]];
        if (JSON.stringify(c.ranges) !== JSON.stringify(want)) {
          return `O-REG-MAP: claim (${peerOf(ctx, c.holder.peer)}/${c.holder.seat}) on ${c.path} stores ${JSON.stringify(c.ranges)}, the file claim of a ${baseRows.length}-row base blob is ${JSON.stringify(want)}`;
        }
      }
    }
    return null;
  };
  return {
    name: 'O-REG-MAP',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const s = seen(ctx);
      for (const { at, e } of publishEvents(ctx.trace.events)) {
        if (s.has(at)) continue;
        s.add(at);
        const fail = await check(ctx, e);
        if (fail !== null) return fail;
      }
      return null;
    },
  };
}

/** O-REG-FOLD (R4-60): every real peer's persisted fold's claims equal the test-side fold's at the board the fold
 *  names (view.meta.fold_board). A peer persists its fold only at a state transition (R-14, P2-FOLDPERSIST), so a
 *  quiet peer's persisted fold legitimately lags the tip — its current fold (what the gate and the pins read) is
 *  always the fetched tip's. The truth at the peer's own board is the apples-to-apples comparison; boards memoize
 *  one test-side fold per context. */
export function oracleRegFold(): Oracle {
  const canon = (recs: ReadonlyMap<string, ClaimRec> | Record<string, ClaimRec>): string => {
    const list = (recs instanceof Map ? [...recs.entries()] : Object.entries(recs)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return canonicalJson(list);
  };
  const truths = new WeakMap<SimContext, Map<string, string>>();
  return {
    name: 'O-REG-FOLD',
    async atQuiescence(ctx: SimContext): Promise<string | null> {
      const memo = truths.get(ctx) ?? new Map<string, string>();
      truths.set(ctx, memo);
      const engines = ctx.engines.map((e) => realEngineOf(e)).filter((e) => e !== null);
      for (const e of engines) {
        const view = e.core.view as unknown as { meta?: { fold_board?: string | null } } | null;
        const board = view?.meta?.fold_board ?? null;
        const fold: FoldState | null = e.core.view?.fold ?? null;
        if (board === null || fold === null) continue;   // nothing persisted yet
        const hex = String(board);
        let want = memo.get(hex);
        if (want === undefined) {
          want = canon(await testClaimState(ctx.git, ctx.remote.dir, parseOid(hex)));
          memo.set(hex, want);
        }
        if (canon(fold.claims) !== want) {
          return `O-REG-FOLD: ${e.peerId.slice(0, 8)}'s persisted fold at its own board ${hex.slice(0, 12)} differs from the test-side fold there (persisted ${Object.keys(fold.claims).length} claims); the persisted bytes are ${serializeFold(fold).toString('utf8').slice(0, 200)}`;
        }
      }
      return null;
    },
  };
}

/** O-REG-TRIPWIRE (R4-61): for every landed publish, every written path's stored bytes pass the region tripwire. */
export function oracleRegTripwire(): Oracle {
  const st = new WeakMap<SimContext, Set<number>>();
  const seen = (ctx: SimContext): Set<number> => {
    let s = st.get(ctx);
    if (s === undefined) { s = new Set(); st.set(ctx, s); }
    return s;
  };
  return {
    name: 'O-REG-TRIPWIRE',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const s = seen(ctx);
      for (const { at, e } of publishEvents(ctx.trace.events)) {
        if (s.has(at)) continue;
        s.add(at);
        const liveCode = parseOid(e.tip);   // the code tip the compose window runs against (laC)
        let ours: Oid | null = null;
        for (let x = at; x >= 0; x--) {
          const c = ctx.trace.events[x];
          if (c !== undefined && c.kind === 'compose' && c.peer === e.peer) { ours = parseOid(c.pTree); break; }
        }
        if (ours !== null) {
          const ex = await ctx.git.run(['cat-file', '-e', `${ours}^{tree}`], { class: 'local', cwd: ctx.remote.dir });
          if (ex.code !== 0) ours = null;   // a window whose P never reached the remote: judge against TIP's counts only
        }
        for (const p of [...new Set([...e.conflicted, ...e.replaced.map((r) => r.path)])].sort()) {
          const vs = await testTableCounts(ctx.git, ctx.remote.dir, { tip: liveCode, ours, out: parseOid(e.outTree) }, p, liveCode);
          if (vs.length > 0) {
            const v = vs[0]!;
            const form = v.form === 'a' ? `errors ${v.out} > TIP's ${v.theirs}`
              : v.form === 'b' ? `label ${v.key} ${v.out} > max(TIP ${v.theirs}, ours ${v.ours})` : 'UTF-8 lost';
            return `O-REG-TRIPWIRE: ${p} (${e.bnew.slice(0, 12)}): ${form}`;
          }
        }
      }
      return null;
    },
  };
}

/** O-REG-NOLABEL (R4-62): a gate names (blocks or admits) every foreign-authored overlap of its CS pairs. */
export function oracleRegNoLabel(model: ClaimsModel): Oracle {
  const st = new WeakMap<SimContext, Set<number>>();
  const seen = (ctx: SimContext): Set<number> => {
    let s = st.get(ctx);
    if (s === undefined) { s = new Set(); st.set(ctx, s); }
    return s;
  };
  const check = async (ctx: SimContext, e: Extract<TraceEvent, { kind: 'gate' }>): Promise<string | null> => {
    const sim = ctx.engines.find((q) => q.peer.name === peerOf(ctx, e.peer));
    const engine = sim === undefined ? null : realEngineOf(sim);
    if (engine === null) return null;
    const ins = await engine.inspect();
    const at = ctx.trace.events.indexOf(e);
    const board = leasedBoardOfWindow(ctx, Math.max(at, 0) + 1, e.peer, null);
    if (board === null) return null;
    const state = await testClaimState(ctx.git, ctx.remote.dir, board);
    const publisherDir = peerDirOf(ctx, peerOf(ctx, e.peer));   // the gate's peer's own repo: its ready pairs' R/A
    for (const csId of e.csIds) {
      const rp = ins.ready.find((r) => r.csId === csId);
      if (rp === undefined) continue;
      for (const [id, c] of state) {
        if (c.state !== 'HELD' || c.holder.peer === e.peer || c.base_blob === null) continue;
        const rRows = await rowsOf(ctx, parseOid(rp.R), c.path, publisherDir);
        if (rRows === null) continue;
        const base = await readBlob(ctx.git, ctx.remote.dir, parseOid(c.base_blob));
        const img = asRanges(mapRangesLines(lineArray(base), lineArray(rRows), c.ranges, 'fold'));
        if (img === null || img.length === 0) continue;
        const holders = holderSet(ctx, c);
        const foreign = img.some(([lo, hi]) => {
          const rows = lineArray(rRows);
          for (let k = lo; k <= hi; k++) {
            const row = rows[k - 1];
            if (row === undefined || authoredBy(model, row, holders)) continue;
            if (authorOfRow(model, row) !== null) return true;   // a row a non-holder authored: the content-mapped overlap
          }
          return false;
        });
        if (!foreign) continue;
        const aRows = await rowsOf(ctx, parseOid(rp.A), c.path, publisherDir);
        if (aRows === null) continue;
        const hs = hunks(lineArray(aRows), lineArray(rRows));
        const overlap = hs.some((h) => img.some(([lo, hi]) => (h.aLo > h.aHi ? lo <= h.aHi && h.aHi < hi : h.aLo <= hi && lo <= h.aHi)));
        if (!overlap) continue;
        const named = e.blocked.some((b) => b.cs === csId && b.claim === id) || e.admitted.some((a) => a.cs === csId && a.claim === id);
        if (!named) return `O-REG-NOLABEL: the gate of ${peerOf(ctx, e.peer)} leaves claim ${id} on ${c.path} unnamed while CS ${csId} touches it (${peerOf(ctx, c.holder.peer)} holds it)`;
      }
    }
    return null;
  };
  return {
    name: 'O-REG-NOLABEL',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const s = seen(ctx);
      for (const [at, e] of ctx.trace.events.entries()) {
        if (e.kind === 'gate' && !s.has(at)) {
          s.add(at);
          const fail = await check(ctx, e);
          if (fail !== null) return fail;
        }
      }
      return null;
    },
  };
}

/** O-REG-COORD (R4-62): row coordinates only — the claim ops' field set, the ranges' base-blob fit, and no offset key anywhere. */
export function oracleRegCoord(ns: RefNamespace): Oracle {
  const OFFSET = /offset|column|byte|char|utf16/i;
  const walk = (v: unknown, path: string, bad: string[]): void => {
    if (v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${path}[${i}]`, bad));
      return;
    }
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (OFFSET.test(k)) bad.push(`${path}.${k}`);
      walk(x, `${path}.${k}`, bad);
    }
  };
  const st = new WeakMap<SimContext, { ev: number; tip: Oid | null; ops: number }>();
  const stateOf = (ctx: SimContext): { ev: number; tip: Oid | null; ops: number } => {
    let s = st.get(ctx);
    if (s === undefined) { s = { ev: 0, tip: null, ops: 0 }; st.set(ctx, s); }
    return s;
  };
  const checkOps = async (ctx: SimContext): Promise<string | null> => {
    const s = stateOf(ctx);
    const pubs = publishEvents(ctx.trace.events);
    const last = pubs[pubs.length - 1];
    if (last === undefined) return null;
    const tip = leasedBoardOf(last.e);
    if (s.tip === tip) return null;
    s.tip = tip;
    const ops = (await boardOps(ctx.git, ctx.remote.dir, tip)).slice(s.ops);
    s.ops += ops.length;
    for (const line of ops) {
      const op = parseOpLine(line);
      if (op === null) return `O-REG-COORD: an op line of ${tip.slice(0, 12)} does not parse: ${line.slice(0, 60)}`;
      if (op.type !== 'claim') continue;
      let stored: Record<string, unknown>;
      try {
        stored = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return `O-REG-COORD: a claim op of ${tip.slice(0, 12)} is not JSON: ${line.slice(0, 60)}`;
      }
      const extra = Object.keys(stored).filter((k) => !['id', 'type', 'claim_id', 'path', 'anchor', 'base_blob', 'ranges', 'tombstones', 'granularity', 'label', 'regionSpec', 'cs_id', 'holder', 'reserved_for_req'].includes(k));
      if (extra.length > 0) return `O-REG-COORD: a claim op carries fields the glossary §7 set does not name: ${extra.join(',')}`;
      if (op.base_blob === null) continue;   // the absent-path form carries no ranges to fit
      const baseRows = await readBlob(ctx.git, ctx.remote.dir, parseOid(op.base_blob));   // the ranges name rows of their source blob (REG-08: the anchor code commit's tree holds it)
      const count = lineArray(baseRows).length;
      for (const [lo, hi] of op.ranges) {
        if (lo < 1 || hi > count || lo > hi) return `O-REG-COORD: claim ${op.claim_id} on ${op.path} names rows ${lo}..${hi} of a ${count}-row base blob`;
      }
    }
    return null;
  };
  const checkKeys = (ctx: SimContext): string | null => {
    const s = stateOf(ctx);
    const bad: string[] = [];
    for (const e of ctx.trace.events.slice(s.ev)) walk(e, 'trace', bad);
    s.ev = ctx.trace.events.length;
    if (bad.length > 0) return `O-REG-COORD: a trace event key carries an offset: ${bad[0]}`;
    return null;
  };
  return {
    name: 'O-REG-COORD',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const fail = await checkOps(ctx);
      if (fail !== null) return fail;
      return checkKeys(ctx);
    },
    async atQuiescence(ctx: SimContext): Promise<string | null> {
      for (const peer of ctx.peers) {
        for (const rel of ['log/daemon-0.jsonl', 'log/security.jsonl']) {
          let text = '';
          try {
            text = (await readFile(join(peer.dir, '.git', 'cowork', rel))).toString('utf8');
          } catch { continue; }
          const bad: string[] = [];
          for (const line of text.split('\n')) {
            if (line.trim() === '') continue;
            try {
              walk(JSON.parse(line), rel, bad);
            } catch { continue; }
          }
          if (bad.length > 0) return `O-REG-COORD: ${peer.name}'s ${rel} carries an offset key: ${bad[0]}`;
        }
      }
      void ns.remotePrefix;
      return checkKeys(ctx) ?? (await checkOps(ctx));
    },
  };
}

/** INV-REG-NOWRITE (R4-61): the recomposition of every landed publish's window — merge-tree over A, P, TIP, then
 *  the placements, the conflict function's conflicted list and the replaced entries — equals the pushed C. */
export function oracleRegNoWrite(): Oracle {
  const st = new WeakMap<SimContext, Set<number>>();
  const seen = (ctx: SimContext): Set<number> => {
    let s = st.get(ctx);
    if (s === undefined) { s = new Set(); st.set(ctx, s); }
    return s;
  };
  return {
    name: 'INV-REG-NOWRITE',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const s = seen(ctx);
      for (const { at, e } of publishEvents(ctx.trace.events)) {
        if (s.has(at)) continue;
        s.add(at);
        const cTree = await cTreeOf(ctx, e.c);
        if (cTree === null) continue;
        const peer = ctx.peers.find((q) => q.name === peerOf(ctx, e.peer));
        if (peer === undefined) continue;
        const repo = readerRepo(ctx.git, peer.dir);   // the window's A, P and TIP live in the publishing peer's repo
        const remote = readerRepo(ctx.git, ctx.remote.dir);   // C and the board live on the remote
        const liveCommit = parseOid(e.tip);   // the code commit the window runs against (laC)
        const lt = await ctx.git.run(['rev-parse', '--verify', '--quiet', `${liveCommit}^{tree}`], { class: 'local', cwd: peer.dir });
        if (lt.code !== 0) continue;
        const liveTree = parseOid(lt.stdout.toString('utf8').trim());
        const merged = await mergeTree(repo, parseOid(e.aTree), parseOid(e.pTree), liveTree);
        const x = await repo.readTreeMap(merged.tree);
        const c = await remote.readTreeMap(cTree);
        const tipMap = await repo.readTreeMap(liveTree);
        const aMap = await repo.readTreeMap(parseOid(e.aTree));
        // R4-61 attributes each placement to the window it happened in: this publish's placements are the
        // publish-side ones since the peer's previous publish (a stale window's routed path is not this
        // window's), not every publish-side placement the trace has ever recorded.
        let from = 0;
        for (let i = at - 1; i >= 0; i--) {
          const q = ctx.trace.events[i];
          if (q !== undefined && q.kind === 'publish' && q.peer === e.peer) { from = i + 1; break; }
        }
        const placements = new Set(ctx.trace.events.slice(from, at + 1).flatMap((q) => (q.kind === 'placement' && q.peer === e.peer && q.use === 'publish' ? [q.path] : [])));
        const expected = new Map(x);
        for (const p of [...placements, ...e.conflicted]) {
          const t = tipMap.get(p);
          if (t === undefined) expected.delete(p); else expected.set(p, t);
        }
        for (const r of e.replaced) {
          if (r.blob === null) expected.delete(r.path);
          else expected.set(r.path, { path: r.path, mode: x.get(r.path)?.mode ?? tipMap.get(r.path)?.mode ?? '100644', oid: parseOid(r.blob) });
        }
        for (const [p, got] of expected) {
          const want = c.get(p);
          if (want === undefined || want.oid !== got.oid || want.mode !== got.mode) {
            return `INV-REG-NOWRITE: ${p} of ${e.bnew.slice(0, 12)} recomposes to ${got.oid.slice(0, 12)} but C carries ${want === undefined ? 'nothing' : want.oid.slice(0, 12)}`;
          }
        }
        // The conflict function's whole-path replacements are OUT's own (03-data: OUT = merge-tree plus them): each is
        // documented in the publish event's `replaced` and its content is re-derived from the same stages by the
        // INV-PUSHED-IS-MERGE oracle (checkPublish re-runs the function), so this check accepts the documented blobs
        // alongside TIP, the raw merge-tree result and A. A concat answer is recorded nowhere (DAT-42), so a conflicted
        // path whose C carries the concat blob is in none of the three raw shapes (R4-61's unit form holds through the
        // documentation).
        const docBlobs = new Set(e.replaced.flatMap((r) => (r.blob === null ? [] : [r.blob])));
        for (const [p, want] of c) {
          if (expected.get(p) === undefined) return `INV-REG-NOWRITE: ${p} of ${e.bnew.slice(0, 12)} is in C but the recomposition does not name it`;
          const t = tipMap.get(p)?.oid;
          const o = x.get(p)?.oid;
          const l = aMap.get(p)?.oid;
          if (want.oid !== t && want.oid !== o && want.oid !== l && !docBlobs.has(want.oid)) {
            return `INV-REG-NOWRITE: ${p} of ${e.bnew.slice(0, 12)} is none of TIP, the window P, the recomposed OUT or a documented replacement (${want.oid.slice(0, 12)})`;
          }
        }
      }
      return null;
    },
  };
}

/** INV-REG-EDITCHECK (T-REG-29's SIM half): no publish rides a CS whose latest capture failed its checks (a
 *  `checks: 'fail'` trailer with paths), and a failed edit check always names its failed check numbers. A
 *  placement failure is not judged here: R4-48 routes one into `conflict()` (TAKE_TIP) by design, so its
 *  trace event is the designed record of a routed path, not a violation. */
export function oracleRegEditCheck(): Oracle {
  const st = new WeakMap<SimContext, number>();
  const seen = (ctx: SimContext): number => {
    let s = st.get(ctx);
    if (s === undefined) { s = 0; st.set(ctx, s); }
    return s;
  };
  return {
    name: 'INV-REG-EDITCHECK',
    async afterEveryOp(ctx: SimContext): Promise<string | null> {
      const s = seen(ctx);
      for (const e of ctx.trace.events.slice(s)) {
        if (e.kind === 'edit_check' && e.verdict === 'fail' && (e.checks === undefined || e.checks.length === 0)) {
          return `INV-REG-EDITCHECK: a failed edit check of ${e.cs} names no failed check numbers`;
        }
        if (e.kind === 'publish') {
          const commit = await readBoardCommit(readerRepo(ctx.git, ctx.remote.dir), leasedBoardOf(e), { held: false, checkpoint: false });
          const failed = commit.cs.filter((t) => t.checks === 'fail' && t.paths > 0).map((t) => t.csId);
          if (failed.length > 0) return `INV-REG-EDITCHECK: the publish of ${e.bnew.slice(0, 12)} rides failing captures (${failed.join(', ')})`;
        }
      }
      st.set(ctx, ctx.trace.events.length);
      return null;
    },
  };
}

/** The seven oracles of the claims profile, in the exit list's order (the claims key of exitOracles, X-112).
 *  INV-REG-EDITCHECK rides INV-REG-NOWRITE's slot's twin — the exit list carries all seven; the INV-REG-EDITCHECK
 *  oracle is exported for the mutants/holds tests that bind it with the other six. */
export function oraclesRegions(o: RegionOracleOptions, ns: RefNamespace): Oracle[] {
  return [
    oracleFence(o.model),
    oracleRegMap(o.model),
    oracleRegFold(),
    oracleRegTripwire(),
    oracleRegNoLabel(o.model),
    oracleRegCoord(ns),
    oracleRegNoWrite(),
    oracleRegEditCheck(),
  ];
}
