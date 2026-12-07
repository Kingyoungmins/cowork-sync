// Detection (01-engine §3.5 step 4 "D"; 05-holds HLD-27, HLD-28, HLD-30; ENG-14; rulings R3-36…R3-38, R3-50):
//
//   breakerTick   every detection tick: the mass-change breaker on the tick's dirty-set changes (paths only; a deletion's peer
//                 lines are read from the private index's blob); a trip enters FREEZE(MASS). Silent under mutant M33 (its one
//                 site), while MASS is set and while the post-resume batch is pending (massResumePending), so a formatter's
//                 paths never re-trip MASS after resume.
//   revertStep    every newly materialized S_disk, before any merge or capture: one delta per LIVE path the materialization
//                 re-added or removed (Materialized.prevMap → sDiskMap), observed ones dropped (ObservedWrites.take, the
//                 attribution port's Claude edits; HLD-26); a delta past an observed write is judged from the written blob
//                 (R3-EF4-13); a delta whose disk holds restore-marker rows is postponed with its base, which survives an
//                 apply and a restart (journal/keep/postponed, F4-05); revertDetector, holdReverts. A tick that materializes nothing has no
//                 new S_disk and runs none (glossary §26.1 W6). A binary revert PIN is HOLD_BINARY_WHOLE_FILE {hid, path} in
//                 the daemon log once per record and in status (05 §1 binary row; R3-70).
//   enterMass     HLD-30 entry: FREEZE(MASS), journal/keep/snap_pre_freeze = the last materialized S_disk before the tick, one
//                 event{kind: freeze, reason_code: MASS}, FROZEN, trace 'mass' — one state update.
//
// Nothing here reads claim state (HLD-06).
import { canonicalBytes, type Json } from '../board/canonicalJson.js';
import { hasRestoreMarkerRow, isBinaryBytes, rows, stripEnding } from '../data/rows.js';
import { ABSENT, isOid, type Oid, type OidOrAbsent } from '../git/oid.js';
import type { MktreeEntry, TreeEntry, TreeMap } from '../git/repo.js';
import type { BreakerInput } from '../holds/breaker.js';
import { blobHash, isNonTrivial, lineHash } from '../holds/provenance.js';
import { blobAt, heldSide } from '../holds/record.js';
import { holdReverts, revertDetector, type DetectorDelta, type TaintedPath } from '../holds/revert.js';
import {
  ensureAttrs, foldPatch, massResumePending, pathIsFiltered, pathIsText, pushStatesOf, raiseHoldCodes, SNAP_PRE_FREEZE, type EngineCore, type IterationCtx,
} from './core.js';
import { diffPaths } from './treeDiff.js';

// journal/keep/snap_pre_freeze (glossary §4, HLD-30, R3-38) and massResumePending, R3-38's "post-resume batch pending" flag: Task 8's
// names, defined in core.ts since Task 12a (the governor's allowedPending reads the predicate) and re-exported here and by resume.ts,
// the contract's home of the name. breakerTick's silence while it is true is Task 8's; iterate() materializing while it is true and
// publishStep skipping its code part until massResumeStep has run are Task 12a's.
export { massResumePending, SNAP_PRE_FREEZE } from './core.js';

/** A binary path by EPOCH_BASE attributes (not text and not filtered); revertDetector also sniffs the bytes (DAT-04). */
function binaryPath(core: EngineCore, p: string): boolean {
  return !pathIsText(core, p) && !pathIsFiltered(core, p);
}

/** Records whose HOLD_BINARY_WHOLE_FILE was logged, per core (once per record). */
const binaryLogged = new WeakMap<EngineCore, Set<string>>();

/**
 * The revert detector over `deltas` (the caller dropped observed ones), then holdReverts (HLD-07 attaches a repeat); a binary revert
 * PIN raises HOLD_BINARY_WHOLE_FILE once per record. Shared by revertStep and resume.ts's massResumeStep. The record ids.
 */
export async function revertRecords(
  core: EngineCore, it: IterationCtx, deltas: readonly DetectorDelta[], sDisk: TreeMap, forced: readonly TaintedPath[] = [],
): Promise<string[]> {
  if (deltas.length === 0 && forced.length === 0) return [];
  const resolved = core.holds.all().filter((r) => r.state === 'RESOLVED_PUBLISH');
  // Fix round 1 (ROBUST finding 1): revertStep may judge one path twice (a postponed base and the entry an apply moved); one
  // record per path, a PIN when either delta asks for one. Fix round 2 (re-review N-1): `forced` are paths a postponed judgement
  // already found tainted (the sticky bit); they are held like a tainted delta, H1 = taintOnlyH1(A, S_disk) as always, and
  // holdReverts drops one whose S_disk carries no tainted change against A (held === a).
  const byPath = new Map<string, TaintedPath>();
  const detected = deltas.length === 0 ? [] : await revertDetector(core.repo, deltas, core.prov, core.peerId, resolved, core.rebase, it.A);
  for (const t of [...detected, ...forced]) {
    const had = byPath.get(t.path);
    byPath.set(t.path, { path: t.path, pin: t.pin || (had?.pin ?? false) });
  }
  const tainted = [...byPath.values()];
  if (tainted.length === 0) return [];
  await ensureAttrs(core, it.epochBase, tainted.map((t) => t.path));
  const ids = await holdReverts(core.holds, core.repo, tainted, it.A, sDisk, core.prov, core.peerId);
  let logged = binaryLogged.get(core);
  if (logged === undefined) binaryLogged.set(core, (logged = new Set()));
  for (const id of ids) {
    const r = core.holds.get(id);
    if (r === undefined || r.kind !== 'PIN' || r.paths.length !== 1 || logged.has(id)) continue;
    const path = r.paths[0]!;
    if (blobAt(heldSide(r), path) === ABSENT) continue;   // a deletion PIN, not a binary one
    logged.add(id);
    raiseHoldCodes(core, [{ code: 'HOLD_BINARY_WHOLE_FILE', params: { hid: id, path } }]);
  }
  return ids;
}

/**
 * Every newly materialized S_disk, before any merge or capture: deltas from the private-index entries, observed ones dropped
 * (ObservedWrites, AttributionPort.observedEdit), revertDetector, holdReverts. EF4 round 2 R-2 (ruling R3-EF4-13, 05 §3.6 D2 step 1):
 * when an observed write (HLD-26 (b)) of p happened since its private-index entry and the delta does not land on it (the human edited
 * the written result before this materialization), the delta judged is diff(written blob, S_disk[p]): the write itself is observed,
 * only the change after it is judged — a conflicted restore's own marker rows are never a revert.
 * G2 #7 (DAT-46; 05 §3.4 item 3 "no record other than a marker companion ever takes a marker-bearing blob"; R3-EF4-24): a delta whose
 * new S_disk blob holds a restore-marker row — a resolution in progress inside a conflicted restore's rows, saved before the rows are
 * gone — is not judged yet. Judged now, a teammate row the human dropped inside the marker block made a `revert` record whose H1
 * carried the whole -U0 hunk with its marker rows (taintOnlyH1): local_only by R3-EF4-24, so p turned LOCAL_ONLY ('secret-like' in
 * status), MASK withheld it whole and PARK refused it for good, and no REBASE or reverse merge could ever end it. Its base (the written
 * blob, else the private-index entry) is kept for the next materialization instead (ObservedWrites.record), so the delta that removes
 * the rows is judged from that same base and the dropped teammate row is still a revert (INV-HLD-NOREVERT), with a marker-free H1.
 * Nothing of p publishes meanwhile: the `markers` record withholds it whole, and ENG-41 (k) refuses any blob with such a row.
 */
export async function revertStep(core: EngineCore, it: IterationCtx): Promise<string[]> {
  const mat = it.mat;
  if (mat === null) return [];
  // The paths this materialization re-added or removed: where its private-index edit changed the entry (prevMap → S_raw).
  const domain = diffPaths(mat.prevMap, mat.sRawMap);
  if (domain.length === 0) return [];
  await ensureAttrs(core, it.epochBase, domain);
  const deltas: DetectorDelta[] = [];
  const forced: TaintedPath[] = [];
  for (const p of domain) {
    if (it.scope(p).cls !== 'LIVE') continue;
    const indexed: OidOrAbsent = mat.prevMap.get(p)?.oid ?? ABSENT;
    const next: OidOrAbsent = mat.sDiskMap.get(p)?.oid ?? ABSENT;
    if (indexed === next) continue;
    // HLD-26: a delta landing exactly on an attributed local write (taken: it is observed once), or a Claude edit (Plan 5).
    const postponed = core.observed.isPostponed(p);
    const sticky = postponed && core.observed.isTainted(p);
    const written = core.observed.take(p);
    // Fix round 1 (ROBUST finding 1): a postponed base is not a write — a delta landing on it is still judged (a stale buffer that
    // saves the pre-marker base after an apply reverts the apply's teammate rows; see the moved-entry delta below).
    if ((!postponed && written === next) || core.deps.attribution.observedEdit(p)) continue;
    // R3-EF4-13: judged from the written blob when one was taken. It is an object a ref keeps: a restore's target is under the
    // registry's blobs/ (its inflight entry, an append-only chain), a collision take's is TIP's, a postponed base is kept by
    // journal/keep/postponed (F4-05). It is never older than the private-index entry: an apply that moved the entry forgot it
    // (R3-EF4-21, applyStep and the restart's decision) — except a postponed judgement's base (G2 #7 below, F4-05), which stays while
    // the moved entry still holds marker rows (an apply merged into the marker-bearing disk) and gives way to an entry moved to
    // marker-free bytes since (a TAKE_TIP displacement, a park: the disk the human edits next is that entry's).
    let base = written ?? indexed;
    if (postponed && base !== indexed && !(await restoreMarkerRowsIn(core, indexed))) base = indexed;
    const binary = binaryPath(core, p);
    // G2 #7: restore-marker rows on the disk — judged once they are gone, from this same base, kept across an apply and a restart.
    if (await restoreMarkerRowsIn(core, next)) {
      // Fix round 2 (re-review N-1, R3-EF4-21): a re-postponing step's own delta (the entry -> this still marker-bearing save, e.g.
      // the editor's pre-apply buffer autosaved after an apply merged a teammate row) is judged for taint now and remembered (the
      // sticky bit, journaled with the base): no later delta sees that removal again. Detection only; nothing is held while the rows
      // are on the disk (H1 never takes marker-bearing bytes).
      let tainted = sticky;
      if (!tainted && postponed) {
        const resolved = core.holds.all().filter((r) => r.state === 'RESOLVED_PUBLISH');
        tainted = (await revertDetector(core.repo, [{ path: p, prev: indexed, next, binary }], core.prov, core.peerId, resolved, core.rebase, it.A)).length > 0;
      }
      core.observed.record(p, base, 'postponed', tainted);
      continue;
    }
    if (base !== next) deltas.push({ path: p, prev: base, next, binary });
    // Fix round 1 (ROBUST finding 1, R3-EF4-21): the private-index entry differs from the postponed base at every later judgement (the
    // postponing materialization itself moved it to the marker-bearing save; an apply may have moved it again), so it is judged too:
    // an apply's own teammate rows (an added row dropped, a deleted row re-added) taint the path. The marker rows of that entry are
    // nobody's journaled rows, and the record's H1 is taintOnlyH1(A, S_disk), marker-free (re-review M-2: not only after an apply).
    if (postponed && base !== indexed) deltas.push({ path: p, prev: indexed, next, binary });
    if (sticky) forced.push({ path: p, pin: binary || next === ABSENT });
  }
  await journalPostponed(core);
  return revertRecords(core, it, deltas, mat.sDiskMap, forced);
}

/**
 * journal/keep/postponed (F4-05): the bases of the revert judgements G2 #7 postponed (ObservedWrites' postponed entries), so a restart
 * re-seeds them (reseedPostponed) and their blobs stay reachable from the state ref (a private-index-only base would otherwise be
 * pruned by gc). A tree of paths.json (canonical JSON {path: oid | "ABSENT"}) and one blob entry per present base. One keep-only state
 * transition when the set changed since the journaled one; none otherwise (the tree is rebuilt only while a set is postponed or one
 * is journaled).
 */
export const POSTPONED_KEEP = 'postponed';
const POSTPONED_FILE = 'paths.json';

async function journalPostponed(core: EngineCore): Promise<void> {
  const view = core.view;
  if (view === null) return;
  const want = core.observed.postponed();
  const have = view.keep.get(POSTPONED_KEEP);
  if (want.size === 0 && have === undefined) return;
  let tree: Oid | undefined;
  if (want.size > 0) {
    const obj: Record<string, Json> = {};
    const entries: MktreeEntry[] = [];
    const blobs = [...new Set([...want.values()].filter((o): o is Oid => o !== ABSENT))].sort();
    // Fix round 2: a tainted postponement is {base, tainted: true}; an untainted one stays the bare base (the round-1 format).
    for (const [p, o] of want) obj[p] = core.observed.isTainted(p) ? { base: o, tainted: true } : o;
    entries.push({ name: POSTPONED_FILE, mode: '100644', type: 'blob', oid: await core.repo.hashBytes(canonicalBytes(obj), true) });
    blobs.forEach((o, i) => entries.push({ name: `b${i}`, mode: '100644', type: 'blob', oid: o }));
    tree = await core.repo.mktree(entries);
  }
  if (tree === have) return;
  const keep = new Map(view.keep);
  if (tree === undefined) keep.delete(POSTPONED_KEEP);
  else keep.set(POSTPONED_KEEP, tree);
  const fp = foldPatch(core);
  await core.commit({ keep, ...(fp !== null ? { meta: { ...view.meta, ...fp.meta }, fold: fp.fold } : {}) });
}

/**
 * F4-05: a restart's re-seed of the postponed revert judgements from journal/keep/postponed (after the reseed from state:snap and
 * reseedRestoredWrites, like the restore's observed writes): each journaled (path, base) is recorded as postponed again, so the delta
 * that removes the marker rows is judged from the base before them. An unreadable tree re-seeds nothing (the safe-direction cost: the
 * delta is judged from the private-index entry, today's behaviour).
 */
export async function reseedPostponed(core: EngineCore): Promise<void> {
  const tree = core.view?.keep.get(POSTPONED_KEEP);
  if (tree === undefined) return;
  let v: unknown;
  try {
    const e = (await core.repo.readTreeMap(tree)).get(POSTPONED_FILE);
    if (e === undefined) return;
    v = JSON.parse((await core.repo.readBlob(e.oid)).toString('utf8'));
  } catch (err) {
    if (err instanceof SyntaxError) return;
    throw err;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return;
  for (const [p, o] of Object.entries(v)) {
    if (o === ABSENT || isOid(o)) core.observed.record(p, o as OidOrAbsent, 'postponed');
    else if (typeof o === 'object' && o !== null && !Array.isArray(o)) {
      const { base, tainted } = o as { base?: unknown; tainted?: unknown };
      if ((base === ABSENT || isOid(base)) && tainted === true) core.observed.record(p, base as OidOrAbsent, 'postponed', true);
    }
  }
}

/** The blob `o` holds a restore-marker row (DAT-46: hasRestoreMarkerRow, no binary gate); ABSENT holds none. One object read. */
async function restoreMarkerRowsIn(core: EngineCore, o: OidOrAbsent): Promise<boolean> {
  return o !== ABSENT && hasRestoreMarkerRow(await core.repo.readBlob(o));
}

/**
 * HLD-30 (b): the deleted file's last private-index blob (else A's) holds a non-trivial row another writer added within retention,
 * or is a whole version another writer wrote (the journal's whole-blob summary of a binary or over-cap path, provenance.ts).
 */
async function peerLinesIn(core: EngineCore, it: IterationCtx, p: string, index: () => Promise<ReadonlyMap<string, TreeEntry>>): Promise<boolean> {
  const e = (await index()).get(p) ?? it.A.get(p);
  if (e === undefined || (e.mode !== '100644' && e.mode !== '100755')) return false;
  const bytes = await core.repo.readBlob(e.oid);
  if (core.prov.addedBy(blobHash(bytes)).some((w) => w !== core.peerId)) return true;
  if (isBinaryBytes(bytes)) return false;   // the journal keeps no rows of a binary blob
  for (const r of rows(bytes)) {
    const line = stripEnding(r);
    if (isNonTrivial(line) && core.prov.addedBy(lineHash(line)).some((w) => w !== core.peerId)) return true;
  }
  return false;
}

/** Every detection tick: the breaker on the tick's dirty set (paths only); a trip enters MASS. */
export async function breakerTick(core: EngineCore, it: IterationCtx): Promise<'window' | 'peer_lines' | null> {
  // Mutant M33 (R3-50): no mass-change breaker — its one site.
  if (core.deps.testMutants.has('M33')) return null;
  const view = core.view;
  const tick = it.tick;
  if (view === null || tick === null || view.meta.freeze_reasons.includes('MASS') || massResumePending(core)) return null;
  const inputs: BreakerInput[] = [];
  for (const p of [...tick.changed].sort()) {
    const de = tick.dirty.get(p);
    if (de === undefined) continue;
    const id: OidOrAbsent = de.id ?? ABSENT;
    inputs.push({ path: p, deletion: de.kind === 'remove', observed: core.observed.peek(p, id) || core.deps.attribution.observedEdit(p) });
  }
  if (inputs.length === 0) return null;
  let indexMap: ReadonlyMap<string, TreeEntry> | null = null;
  const index = async (): Promise<ReadonlyMap<string, TreeEntry>> => (indexMap ??= await core.repo.listIndex(core.path(`${core.refs.e}.index`)));
  const why = await core.breaker.observe(inputs, it.A.size, (p) => peerLinesIn(core, it, p, index));
  if (why !== null) await enterMass(core, it, why);
  return why;
}

/**
 * HLD-30 entry: FREEZE(MASS), journal/keep/snap_pre_freeze = the last materialized S_disk tree, one event{kind: freeze,
 * reason_code: MASS}, FROZEN; trace 'mass'. One state update whose keep is view.keep plus snap_pre_freeze (a transition replaces
 * the whole keep set). "Before the tick": Snapshotter.last() unless this very iteration materialized it, else view.snap. The
 * iteration's freeze and push states follow, so nothing of it applies or publishes code afterwards. `o.paths` (the trace's count)
 * defaults to the paths of the breaker's last trip. A no-op while MASS is set.
 */
export async function enterMass(core: EngineCore, it: IterationCtx, why: 'window' | 'peer_lines', o: { paths?: number } = {}): Promise<void> {
  const view = core.view;
  if (view === null) throw new Error('enterMass: no state');
  if (view.meta.freeze_reasons.includes('MASS')) return;
  const last = core.snapshot.last();
  const pre: Oid = last !== null && last !== it.mat ? last.sDisk : view.snap;
  const keep = new Map(view.keep);
  keep.set(SNAP_PRE_FREEZE, pre);
  core.outbox.add({ type: 'event', cid: '', kind: 'freeze', refs: [], reason_code: 'MASS' });
  const fp = foldPatch(core);
  await core.commit({
    meta: { ...view.meta, ...(fp?.meta ?? {}), freeze_reasons: [...view.meta.freeze_reasons, 'MASS'], outbox: core.outbox.toJson() },
    keep, ...(fp !== null ? { fold: fp.fold } : {}),
  });
  it.freeze = [...core.view!.meta.freeze_reasons];
  it.pushStates = pushStatesOf(core, it.version);
  const paths = o.paths ?? core.breaker.lastTripPaths();
  // 01-engine §2's FROZEN with the reason (status and the daemon log, R-27); the human notice of HLD-30 is the status line.
  core.deps.log.write('warn', 'FROZEN', { reasons: 'MASS', why, paths });
  core.holdCode = { code: 'FROZEN', params: { reasons: ['MASS'], why, paths } };
  core.deps.trace.emit({ kind: 'mass', peer: core.peerId, entered: true, paths });
}
