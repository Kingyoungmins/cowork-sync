// The revert prediction (05 REV step 6; REG-35 and REG-36 F10 clauses; R4-46) — Task 5 declares RevertPrediction
// (type only); Task 12 adds predictRevert.
import type { Oid } from '../git/oid.js';
import type { TreeEntry } from '../git/repo.js';
import { hashRouteC } from '../data/blobRoutes.js';
import { readBoardCommit } from '../board/boardCommit.js';
import { editCheck } from '../regions/editCheckService.js';
import type { BlobRef } from '../regions/types.js';
import type { GateBlocked } from './types.js';
import type { EditCheckEntry, MergedPath } from '../regions/editCheck.js';
import { GateTipError, claimGateHost, gate, viewAtFold, type GateGroup, type GateHost } from './gate.js';
import type { ClaimHostView } from './host.js';

export interface RevertPrediction { readonly wouldHold: readonly GateBlocked[]; readonly wouldBreak: readonly EditCheckEntry[]; }

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The 0x0A split of a buffer (REG-01; the byte split of L-UTF8-WRITE). */
function splitBuf(b: Buffer): readonly Buffer[] {
  const rows: Buffer[] = [];
  let start = 0;
  while (start < b.length) {
    const nl = b.indexOf(0x0a, start);
    if (nl === -1) {
      rows.push(b.subarray(start));
      break;
    }
    rows.push(b.subarray(start, nl + 1));
    start = nl + 1;
  }
  return rows;
}

/** The synthetic human group the prediction gates under (R4-46): this PC's human pseudo-seat authors every hunk. */
const humanGroup = (self: string): string => `${self}/human/0`;

/**
 * F10 step 6 (05 REV; R4-46): the in-memory revert results (`revertInverse()`'s map, Plan 3 Task 17's kernel)
 * against the BUSY board whose tip is `tip` — `A = TIP` everywhere (BUSY), `TIP` elsewhere. Both halves run
 * against the FOLD AT `tip`: a `tip` other than the folded one (and no fold) throws GateTipError (contract
 * addition 4). (a) Algorithm GATE over the synthetic group `<self>/human/0` whose hunks are attributed to this
 * PC's human pseudo-seat (csAttribution's `<peer>/human/<n>` seat — claims of this PC's own seats are not
 * foreign, REG-19) → `wouldHold`. (b) the edit check in mode `'predict'` with `A` = the TIP tree, `R` = `TIP` =
 * M' (the TIP tree with every result path's buffer on top) and `cs.merged` = the buffers' handles (`{kind:
 * 'deleted'}` for ABSENT) → `wouldBreak`. The buffers are registered in the SnapshotStore under one owner
 * released when the call returns; their oids come from `hashRouteC(repo, bytes, false)` (no write, REG-35). The
 * prediction writes no object, record, `last_check`, capture or trace event (gate() emits none — TC-F10-14;
 * the emit lives in the capture path, not in editCheckService).
 */
export async function predictRevert(host: ClaimHostView, results: ReadonlyMap<string, Buffer | 'ABSENT'>, tip: Oid): Promise<RevertPrediction> {
  const f = host.fold();
  if (f === null || f.tip !== tip) throw new GateTipError(tip, f?.tip ?? null);
  const s = host.regions;
  // The BUSY pair is over the LIVE code tree of the folded board commit (its second parent's tree) — the same
  // A/TIP revertTrees() answers (core.ts); the board tip itself names the board commit, never the live tree.
  const bc = await readBoardCommit(host.repo, tip);
  const liveTree = (await host.repo.resolve(`${bc.liveCode}^{tree}`)) ?? bc.liveCode;
  const tipMap = await host.repo.readTreeMap(liveTree);
  const paths = [...results.keys()].sort(byCodeUnit);
  const owner = `revert-predict:${host.self}`;
  const R = new Map<string, TreeEntry>(tipMap);
  const overlay = new Map<string, BlobRef | 'ABSENT'>();
  const mem = new Map<Oid, { readonly p: string; readonly bytes: Buffer; readonly lines: readonly Buffer[] }>();
  try {
    for (const p of paths) {
      const b = results.get(p)!;
      if (typeof b === 'string') {   // 'ABSENT': the deletion form — R loses the path, M' = deleted
        overlay.set(p, 'ABSENT');
        R.delete(p);
        continue;
      }
      const oid = await hashRouteC(host.repo, b, false);   // computed in memory, never written (REG-35's F10 clause)
      s.deps.snapshots.register(p, oid, b, owner);
      overlay.set(p, { kind: 'disk', path: p, oid });
      R.set(p, { path: p, mode: tipMap.get(p)?.mode ?? '100644', oid });
      mem.set(oid, { p, bytes: b, lines: splitBuf(b) });
    }
    // (a) the gate half: the synthetic human group over the BUSY pair (A = TIP). The buffer rows are served from
    // memory (their oids name no git object — INV-REG-READ); their tables go through the snapshot handles.
    const base = claimGateHost(host);
    // The worker diff reads a buffer through its snapshot handle (its oid names no git object — INV-REG-READ).
    const handle = (ref: BlobRef | 'ABSENT'): BlobRef | 'ABSENT' => {
      const m = ref === 'ABSENT' ? undefined : mem.get(ref as Oid);
      return m === undefined ? ref : { kind: 'disk', path: m.p, oid: ref as Oid };
    };
    const h: GateHost = {
      ...base,
      hunks: async (from, to, path) => {
        try {
          return await s.hunks(handle(from), handle(to), { path });   // a prediction: the default map deadline
        } catch {
          return 'WHOLE_FILE';
        }
      },
      lines: (ref) => { const m = mem.get(ref as Oid); return m !== undefined ? m.lines : base.lines(ref); },
      load: async (ref, path) => { if (!mem.has(ref as Oid)) await base.load(ref, path); },
      table: async (ref, path) => {
        const m = mem.get(ref as Oid);
        return m !== undefined ? s.table({ kind: 'disk', path: m.p, oid: ref as Oid }, path, { epochBase: host.epochBase() }) : base.table(ref, path);
      },
      bytes: async (ref, path) => { const m = mem.get(ref as Oid); return m !== undefined ? m.bytes : base.bytes(ref, path); },
    };
    const group: GateGroup = { paths, csIds: [humanGroup(host.self)], A: tipMap, R };
    const g = await gate(h, [group], tip, viewAtFold(base));
    // (b) the edit-check half: no merge runs (2X-02) — M' IS the CS's candidate R, and the buffer handles are
    // its merged rows; the check reads the TIP tree as base and M' as ours/out.
    const mPrime = s.view(liveTree, overlay);
    const merged = new Map<string, Extract<MergedPath, { kind: 'blob' } | { kind: 'deleted' }>>();
    for (const p of paths) {
      const o = overlay.get(p)!;
      merged.set(p, typeof o === 'string' ? { kind: 'deleted' } : { kind: 'blob', ref: o });
    }
    const res = await editCheck(s, {
      A: s.view(liveTree), R: mPrime, TIP: s.view(liveTree),
      cs: {
        csId: '', paths, merged,
        candidate: new Map(paths.map((p) => [p, overlay.get(p)!])),
      },
      mode: 'predict', epochBase: host.epochBase(), skipChecks: host.flags.skipChecks,
    });
    return { wouldHold: g.blocked, wouldBreak: res.failed };
  } finally {
    s.deps.snapshots.release(owner);   // the buffers live for this call only (REG-36's F10 clause)
  }
}
