import { ABSENT } from '../git/oid.js';
import type { Oid } from '../git/oid.js';
import type { GitRepo, TreeEntry } from '../git/repo.js';
import { mergeFile } from '../git/merge.js';
import { hashRouteC } from '../data/blobRoutes.js';
import type { EditCheckOpts, EditCheckPort, EditCheckVerdict } from '../holds/ports.js';
import type { ClaimHostView } from './host.js';
import type { MergedPath } from '../regions/editCheck.js';
import { editCheck } from '../regions/editCheckService.js';
import type { BlobRef } from '../regions/types.js';

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sameEntry = (a: TreeEntry | undefined, b: TreeEntry | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.oid === b.oid && a.mode === b.mode);

interface Queued {
  readonly repo: GitRepo;
  readonly a: Oid; readonly r: Oid; readonly tip: Oid;
  readonly csPaths: readonly string[];
  readonly opts: EditCheckOpts | undefined;
  resolve: (v: EditCheckVerdict) => void;
  reject: (e: unknown) => void;
}

interface Slot { running: Promise<void> | null; waiting: Queued | null; }

export function regionEditCheck(host: ClaimHostView): EditCheckPort {
  const queues = new Map<string, Slot>();
  let seq = 0;

  /** One full check, no queue: resolve the trees, compute M and the candidate, run editCheck, map the verdict. */
  async function once(repo: GitRepo, a: Oid, r: Oid, tip: Oid, csPaths: readonly string[], opts: EditCheckOpts | undefined): Promise<EditCheckVerdict> {
    const s = host.regions;
    const owner = `edit-check:${opts?.csId ?? 'direct'}:${++seq}`;
    const tree = async (o: Oid): Promise<Oid> => (await repo.resolve(`${o}^{tree}`)) ?? o;
    const [aTree, rTree, tipTree] = await Promise.all([tree(a), tree(r), tree(tip)]);
    const [A, R, TIP] = await Promise.all([repo.readTreeMap(aTree), repo.readTreeMap(rTree), repo.readTreeMap(tipTree)]);
    const live = [...new Set(csPaths)].sort(byCodeUnit).filter((p) => host.scope(p) === 'LIVE' && !sameEntry(R.get(p), A.get(p)));
    if (live.length === 0) return { verdict: 'pass' };
    const attrs = await s.deps.attrs(host.epochBase(), live);
    const merged = new Map<string, MergedPath>();
    const candidate = new Map<string, BlobRef | 'ABSENT'>();
    try {
      for (const p of live) {
        const re = R.get(p);
        candidate.set(p, re === undefined ? 'ABSENT' : re.oid);
        const ae = A.get(p);
        const te = TIP.get(p);
        if (sameEntry(te, ae)) {                                       // TIP[p] = A[p] ⇒ M[p] is R[p] itself (R4-41)
          merged.set(p, re === undefined ? { kind: 'deleted' } : { kind: 'blob', ref: re.oid });
          continue;
        }
        if (sameEntry(re, te)) {                                       // R[p] = TIP[p] ⇒ R wins, no merge runs
          merged.set(p, re === undefined ? { kind: 'deleted' } : { kind: 'blob', ref: re.oid });
          continue;
        }
        if (re === undefined || te === undefined) { merged.set(p, { kind: 'conflicted' }); continue; }   // delete/modify, modify/delete
        const at = attrs.get(p);
        if ((at !== undefined && (at.binary || at.filter !== null)) || (ae !== undefined && re.mode !== ae.mode && te.mode !== ae.mode && re.mode !== te.mode)) {
          merged.set(p, { kind: 'conflicted' });                       // binary or filtered both sides; modes both changed differently
          continue;
        }
        const mf = await mergeFile(repo, re.oid, ae === undefined ? ABSENT : ae.oid, te.oid);
        if (mf.rc < 0) { merged.set(p, { kind: 'not_supplied' }); continue; }   // rc ≥ 128 or an unreadable side (NOT_RUN)
        if (mf.rc > 0) { merged.set(p, { kind: 'conflicted' }); continue; }     // rc 1…127: conflicts (add/add different content included)
        const oid = await hashRouteC(repo, mf.out, false);             // computed in memory, never written (REG-35)
        merged.set(p, { kind: 'blob', ref: s.deps.snapshots.register(p, oid, mf.out, owner) });
      }
      const res = await editCheck(s, {
        A: s.view(aTree), R: s.view(rTree), TIP: s.view(tipTree),
        cs: { csId: opts?.csId ?? '', paths: live, merged, candidate },
        mode: opts?.mode ?? 'checkpoint',
        epochBase: host.epochBase(),
        skipChecks: host.flags.skipChecks,
      });
      if (res.incomplete) {
        // X-30: the one perf-count record, for a job abandoned at its own 1× deadline only (F4-47: a parse overrun, a missing
        // blob or the caller grep's own stop is an incomplete, not an edit-check overrun)
        if (res.overrun === true) host.log.write('info', 'EDIT_CHECK_OVERRUN', { cs_id: opts?.csId ?? '' });
        return { verdict: 'incomplete', entries: res.failed };
      }
      if (res.failed.length > 0) {
        const failed = [...new Set(res.failed.flatMap((e) => (e.check === undefined ? [] : [e.check])))].sort((x, y) => x - y);
        return { verdict: 'fail', failed, entries: res.failed };
      }
      return { verdict: 'pass' };
    } finally {
      s.deps.snapshots.release(owner);                                 // the merged M bytes live for this call only
    }
  }

  /** The one dispatcher per CS: start the waiting call when the slot is free, delete the queue when done. */
  function pump(csId: string): void {
    const q = queues.get(csId);
    if (q === undefined || q.running !== null) return;
    const next = q.waiting;
    q.waiting = null;
    if (next === null) { queues.delete(csId); return; }
    q.running = once(next.repo, next.a, next.r, next.tip, next.csPaths, next.opts)
      .then(next.resolve, next.reject)                                  // a rejected job rejects its caller, never an Error-as-verdict
      .finally(() => { q.running = null; pump(csId); });
  }

  return Object.freeze({
    async check(repo: GitRepo, a: Oid, r: Oid, tip: Oid, csPaths: readonly string[], opts?: EditCheckOpts): Promise<EditCheckVerdict> {
      const csId = opts?.csId;
      if (csId === undefined) return once(repo, a, r, tip, csPaths, opts);   // never queued or replaced (contract addition 4)
      let q = queues.get(csId);
      if (q === undefined) { q = { running: null, waiting: null }; queues.set(csId, q); }
      return new Promise<EditCheckVerdict>((resolve, reject) => {
        if (q.running === null) {
          q.running = once(repo, a, r, tip, csPaths, opts)
            .then(resolve, reject)                                      // a rejected job rejects its caller
            .finally(() => { q.running = null; pump(csId); });
        } else {
          const me: Queued = { repo, a, r, tip, csPaths, opts, resolve, reject };
          const older = q.waiting;
          q.waiting = me;
          if (older !== null) older.resolve({ verdict: 'incomplete', entries: [] });   // the replaced waiting call
        }
      });
    },
  });
}
