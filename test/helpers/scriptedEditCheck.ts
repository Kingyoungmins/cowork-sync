// test/helpers/scriptedEditCheck.ts — Plan 5 Task 13: a test-only EditCheckPort double (the plan's Notes). It reads the
// candidate's R blobs of the CS paths test-side and fails
//   R1 check 1 while any CS path's R holds a line `def broken(:`;
//   R2 check 2 while a CS path's R defines `def renamed_fn(` and any CS path of R or any file of TIP still holds `old_fn(`;
// and answers Plan 3's verdict with `entries` ({check, path, line, reason}, X-08; reasons from Plan 4's closed
// EditCheckReason: the plan's error_node / undefined_name are new_error_node / incompatible_caller there, check 2 per 04 §3.20). Options: `stallMs(i)` (per call index, on
// the given clock) and a call log {cs, a, r, tip, paths}. R4 (grammarlessEditCheck's size clause) is not scripted here: the
// cells that need it bind Plan 3's grammarlessEditCheck themselves.
import type { Oid } from '../../src/git/oid.js';
import type { GitRepo } from '../../src/git/repo.js';
import type { EditCheckEntry, EditCheckPort, EditCheckVerdict } from '../../src/holds/ports.js';
import type { Clock } from '../../src/ports/clock.js';

export type Rule = 'R1' | 'R2';
export interface EditCheckCall { cs: string | null; a: Oid; r: Oid; tip: Oid; paths: readonly string[] }

async function textAt(repo: GitRepo, tree: Oid, path: string): Promise<string | null> {
  const e = (await repo.readTreeMap(tree)).get(path);
  return e === undefined ? null : (await repo.readBlob(e.oid)).toString('utf8');
}

const lineOf = (text: string, needle: string): number => text.split('\n').findIndex((l) => l.includes(needle)) + 1;

export function scriptedEditCheck(rules: readonly Rule[], o: { stallMs?: (i: number) => number; clock?: Clock } = {}): EditCheckPort & { calls: EditCheckCall[] } {
  const calls: EditCheckCall[] = [];
  return {
    calls,
    async check(repo, a, r, tip, csPaths, opts): Promise<EditCheckVerdict> {
      const i = calls.length;
      calls.push({ cs: opts?.csId ?? null, a, r, tip, paths: [...csPaths] });
      const stall = o.stallMs?.(i) ?? 0;
      if (stall > 0) await (o.clock ?? { sleep: (ms: number) => new Promise<void>((res) => setTimeout(res, ms)) }).sleep(stall);
      const entries: Array<EditCheckEntry & { check: 1 | 2 | 3 | 4 }> = [];
      const texts = new Map<string, string>();
      for (const p of [...csPaths].sort()) {
        const t = await textAt(repo, r, p);
        if (t !== null) texts.set(p, t);
      }
      if (rules.includes('R1')) {
        for (const [p, t] of texts) if (t.includes('def broken(:')) entries.push({ check: 1, path: p, line: lineOf(t, 'def broken(:'), reason: 'new_error_node' });
      }
      if (rules.includes('R2') && [...texts.values()].some((t) => t.includes('def renamed_fn('))) {
        const tipFiles = new Map<string, string>();
        for (const [p, e] of await repo.readTreeMap(tip)) if (p.endsWith('.py')) tipFiles.set(p, (await repo.readBlob(e.oid)).toString('utf8'));
        for (const [p, t] of [...texts, ...[...tipFiles].filter(([q]) => !texts.has(q))]) {
          if (t.includes('old_fn(')) entries.push({ check: 2, path: p, line: lineOf(t, 'old_fn('), reason: 'incompatible_caller' });
        }
      }
      if (entries.length === 0) return { verdict: 'pass' };
      return { verdict: 'fail', failed: [...new Set(entries.map((e) => e.check))].sort(), entries };
    },
  };
}
