// The claim-fold inputs (04 §3.3 inputs, §3.9 step 2; ruling R4-26) — Task 8. The resolver Folder.foldTo injects:
// it resolves claimFoldNeeds(prev, c)'s named tree entries and blob line arrays and answers every overlap pair with
// one fold_overlap worker job per commit (FoldMapper/1 in fold mode, no time cap, REG-23). One readBlobs per commit
// (R4-26) and one entry read per tree (F4-21). Board ops are untrusted input (09-security §238): the needs name only the carrying commit's live code for
// own-path reads (PRO-17's anchor row makes any other anchor invalid, F4-10), a tombstone anchor is read only when it
// is a commit and an ancestor of that live code (else 'ABSENT', contract addition 3), and only blobs of the pairs
// overlapPairsOf asks are read. A missing object the live chain reaches throws FoldObjectMissingError {oid} (never
// guessed — R4-26, REG-35) and the fold does not advance past the previous commit. src/claims may not import
// src/engine (R4-02): it receives the read side through the ClaimInputsResolver interface of src/board/fold.ts.
import { lineArray } from '../regions/lines.js';
import { overlapPairsOf, type ClaimNeed, type ClaimSide } from './overlapPairs.js';
import type { OverlapClaim } from '../regions/foldOverlap.js';
import { parseOid, type Oid } from '../git/oid.js';
import type { GitRepo } from '../git/repo.js';
import { claimFoldNeeds, type FoldState, type ClaimFoldInputs, type ClaimInputsResolver, type ClaimFoldNeeds } from '../board/fold.js';
import type { BoardDraft } from '../board/boardCommit.js';
import type { RegionService } from '../regions/service.js';

/** The error a missing object raises (R4-26): the fold does not advance and prepareIteration ends the iteration. */
export class FoldObjectMissingError extends Error {
  constructor(readonly oid: Oid) {
    super(`fold inputs: object ${oid} is missing`);
    this.name = 'FoldObjectMissingError';
  }
}

/**
 * The needs of one commit's claim ops, computed here against the shapes fold.ts exports (claimFoldNeeds returns
 * the tree entries, anchors and pairs of R4-26). The pairs are built as ClaimSides: each side carries the identity
 * and the unresolved tombstones overlapPairsOf resolves.
 */
export function claimFoldNeedsOf(prev: FoldState, c: BoardDraft): ClaimNeed {
  const n: ClaimFoldNeeds = claimFoldNeeds(prev, c);
  const pairs = n.pairs as ReadonlyArray<readonly [ClaimSide, ClaimSide]>;
  return { treeEntries: n.trees as ReadonlyArray<readonly [string, string]>, anchors: n.anchors, pairs };
}

/** A gitlink (mode 160000) names a commit of another repository, never a blob a claim can map: it reads as absent. */
const GITLINK = '160000';

/** The resolver over the read side of one repo and the region service (Task 5's): the only construction of fold inputs. */
export function claimInputsResolver(repo: GitRepo, regions: RegionService): ClaimInputsResolver {
  // `<anchor>><live>` → whether the anchor commit is an ancestor of that live code: commits never change, so the
  // answer holds for every later fold (ROBUST review M-3). Bounded; the oldest answers are forgotten first.
  const ancestry = new Map<string, boolean>();
  const ancestorOf = async (a: string, live: Oid): Promise<boolean> => {
    const key = `${a}>${live}`;
    let ok = ancestry.get(key);
    if (ok === undefined) {
      ok = await repo.isAncestor(a as Oid, live);
      ancestry.set(key, ok);
      if (ancestry.size > ANCESTRY_CACHE) ancestry.delete(ancestry.keys().next().value as string);
    }
    return ok;
  };
  return {
    async resolve(prev: FoldState, c: BoardDraft): Promise<ClaimFoldInputs> {
      const needs = claimFoldNeedsOf(prev, c);
      const entries = new Map<string, { blob: Oid; mode: string }>();
      const anchors = new Map<Oid, readonly string[]>();
      if (needs.treeEntries.length === 0) return { entries, lines: new Map(), anchors, answers: [] };
      const live = c.liveCode;
      // The tree reads (F4-21; ROBUST review C-1): only the named (tree, path) entries, by literal-pathspec ls-tree per
      // tree, its paths split so that each command line stays far below the Windows limit counted as Windows quotes it
      // (a '"' becomes '\"'; a spawn past 32,767 characters would fail on Windows peers only and stop their fold on
      // that commit — the F4-10 class). No full-tree listing, no tree map kept. The live code is read first: its own
      // miss is FoldObjectMissingError. A tree other than the live code is read only when it is a commit and an
      // ancestor of the live code (contract addition 3; else 'ABSENT'); the ancestry answer of two present commits never
      // changes, so it is kept per (anchor, live code) across commits (ROBUST review M-3).
      const byTree = new Map<string, string[]>();
      for (const [tree, path] of needs.treeEntries) {
        const list = byTree.get(tree) ?? [];
        list.push(path);
        byTree.set(tree, list);
      }
      const read = async (tree: string): Promise<void> => {
        for (const [path, e] of await treeEntries(repo, tree as Oid, byTree.get(tree) ?? [])) entries.set(`${tree}:${path}`, e);
      };
      await read(live);
      // C4-33: every other tree's and anchor's object type in one stdin batch (`cat-file --batch-check`), never one
      // `cat-file -t` per distinct anchor; only a commit is then checked for ancestry.
      const others = [...new Set([...byTree.keys(), ...needs.anchors])].filter((t) => t !== live);
      const types = others.length === 0 ? new Map<string, string>() : await repo.objectTypes(others);
      const reach = new Map<string, boolean>([[live, true]]);
      const readable = async (t: string): Promise<boolean> => {
        let ok = reach.get(t);
        if (ok === undefined) {
          ok = types.get(t) === 'commit' && (await ancestorOf(t, live));
          reach.set(t, ok);
        }
        return ok;
      };
      for (const tree of byTree.keys()) {
        if (tree !== live && (await readable(tree))) await read(tree);
      }
      // The anchor trees' class-5 reads (SEC-35's tree part): per readable tombstone anchor, the named paths it holds.
      for (const a of needs.anchors) {
        if (!(await readable(a))) continue;
        anchors.set(a as Oid, (byTree.get(a) ?? []).filter((p) => entries.has(`${a}:${p}`)));   // C4-35 (a): the byTree lookup
      }
      // The pairs overlapPairsOf asks (contract addition 8), and only their blobs: one readBlobs per commit (R4-26).
      const kept = overlapPairsOf(needs, prev, entries);
      const blobSet = [...blobsOfPairs(kept)];
      let blobs: Buffer[] = [];
      if (blobSet.length > 0) {
        try {
          blobs = await repo.readBlobs(blobSet);
        } catch (e) {
          for (const b of blobSet) {
            if (!(await repo.hasObject(b, 'blob'))) throw new FoldObjectMissingError(b);
          }
          throw e;
        }
      }
      const lines = new Map<Oid, readonly Buffer[]>();
      blobSet.forEach((b, i) => lines.set(b, lineArray(blobs[i] as Buffer)));
      // The overlap answers: one fold_overlap worker job per commit (R4-26). Fold mode takes no deadline (REG-23) —
      // the deadline input stays null. Fail-closed (review round 1): a crashed, deadline or error-shaped job must not
      // answer false (an overlapped claim would fold HELD); the throw stops the fold at the previous commit (R4-26's
      // rule — the resolver's error propagates, FoldObjectMissingError included, and the caller keeps its fold). The
      // answers are one per needs.pairs element (fold.ts's contract): overlapPairsOf names the needs indices of the
      // pairs it asks, false elsewhere — a pair not asked (a side that folds invalid first) never answers true.
      const answers: boolean[] = needs.pairs.map(() => false);
      if (kept.length > 0) {
        const r = await regions.deps.workers.run(
          { kind: 'fold_overlap', pairs: kept.map(({ c1, c2 }) => ({ c1, c2 })), lines }, 'bg', null,
        );
        if (r.kind !== 'ok') throw new Error(`fold inputs: the fold_overlap job did not answer (${r.kind})`);
        const vals = r.value as boolean[];
        // A short (or long) answer array is a worker-side defect, never silently consumed (missing answers
        // would read as undefined, i.e. no overlap — fail-open).
        if (vals.length !== kept.length) {
          throw new Error(`fold inputs: ${vals.length} answers for ${kept.length} fold_overlap pairs`);
        }
        kept.forEach(({ index }, i) => { answers[index] = vals[i]!; });
      }
      return { entries, lines, anchors, answers };
    },
  };
}

/**
 * The distinct blobs the asked pairs map from or into: each side object once (sides are shared across pairs, so this
 * is linear in sides × tombstones, never pairs × tombstones — re-review N-1).
 */
export function blobsOfPairs(kept: ReadonlyArray<{ readonly c1: OverlapClaim; readonly c2: OverlapClaim }>): Set<Oid> {
  const sides = new Set<OverlapClaim>();
  for (const { c1, c2 } of kept) {
    sides.add(c1);
    sides.add(c2);
  }
  const out = new Set<Oid>();
  for (const s of sides) {
    if (s.anchorBlob !== null) out.add(s.anchorBlob);
    for (const t of s.tombstones) out.add(t.anchorBlob);
  }
  return out;
}
/** The (anchor, live code) ancestry answers kept across commits. */
const ANCESTRY_CACHE = 4_096;

/**
 * The quoted path characters one ls-tree call may carry: Windows quotes an argument holding a space, tab or '"' and
 * doubles each '"' (at most 2·len + 3 characters a path). The rest of the command line is git's path, the runner's
 * forced options with the repository root (twice), and the EPOCH_BASE filter drivers — filters.ts caps those at 8,192
 * raw bytes, which Windows quoting can double to about 15,200 characters (re-review N-3) — so the paths keep 8,000:
 * the largest single path (4,096 bytes, about 8,195 quoted) still fits alone, and the line stays near 25,000 even
 * under a 460-character root and the largest driver set.
 */
const ARGV_QUOTED_BUDGET = 8_000;
const quotedLength = (p: string): number => 2 * p.length + 3;

/**
 * The entries of `paths` in `tree`: one `ls-tree -z --full-tree <tree> -- <paths>` per chunk of at most
 * ARGV_QUOTED_BUDGET quoted characters (a path is at most 4,096 bytes, so one always fits), literal pathspecs (a claim
 * path is never a glob, 09-security §238), exact path matches only; a gitlink or a directory reads as absent. A tree
 * object the repository lacks is FoldObjectMissingError {tree}.
 */
async function treeEntries(repo: GitRepo, tree: Oid, paths: readonly string[]): Promise<Map<string, { blob: Oid; mode: string }>> {
  const out = new Map<string, { blob: Oid; mode: string }>();
  const wanted = new Set(paths);
  const chunks: string[][] = [];
  let chunk: string[] = [];
  let size = 0;
  for (const p of wanted) {
    if (chunk.length > 0 && size + quotedLength(p) > ARGV_QUOTED_BUDGET) {
      chunks.push(chunk);
      chunk = [];
      size = 0;
    }
    chunk.push(p);
    size += quotedLength(p) + 1;
  }
  if (chunk.length > 0) chunks.push(chunk);
  for (const ps of chunks) {
    let stdout: Buffer;
    try {
      stdout = (await repo.run(['ls-tree', '-z', '--full-tree', tree, '--', ...ps], { literalPathspecs: true })).stdout;
    } catch (e) {
      if (await repo.hasObject(tree, 'commit')) throw e;
      throw new FoldObjectMissingError(tree);
    }
    for (const rec of stdout.toString('utf8').split('\0')) {
      const tab = rec.indexOf('\t');
      if (tab < 0) continue;
      const [mode, type, oid] = rec.slice(0, tab).split(' ');
      const path = rec.slice(tab + 1);
      if (type !== 'blob' || mode === undefined || oid === undefined || mode === GITLINK || !wanted.has(path)) continue;
      out.set(path, { blob: parseOid(oid), mode });
    }
  }
  return out;
}