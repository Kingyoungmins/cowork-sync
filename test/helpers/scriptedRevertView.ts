// test/helpers/scriptedRevertView.ts — Plan 5 Task 14: a RevertViewPort double serving the TC-F10-12 fixture CS `s1/4` of this peer: `a.ts`
// in-file text (a -U3 diff current → reverted), `n.ts` created (undo deletes: human), `o.ts` deleted (undo re-creates: human), one kept hunk in
// `a.ts`, `b.ts` skipped TEAMMATE_LINE. Options: extra diff lines for a.ts (a canary), a 300-file CS, CHANGED_NOW for a.ts, a delay (one-at-a-time
// cells), and the other kinds by id: `peer2/1` notown, `amb/1` ambiguous (7 candidates), `open/1` summary_only, anything else unknown.
import type { RevertView } from '../../src/holds/revertCs.js';
import type { RevertViewPort } from '../../src/claude/daemon/undoView.js';

export const FIXTURE_CS = 's1/4';
export const A_DIFF = '@@ -1,4 +1,4 @@\n line1\n-new2\n+old2\n line3\n line4\n';

export function scriptedRevertView(o: { aExtra?: string[]; many?: number; keptMany?: number; changedNow?: boolean; delayMs?: number; log?: string[] } = {}): RevertViewPort {
  return {
    async view(cs: string): Promise<RevertView> {
      o.log?.push(`start ${cs}`);
      if (o.delayMs !== undefined) await new Promise((r) => setTimeout(r, o.delayMs));
      o.log?.push(`end ${cs}`);
      const none = { paths: [], kept: [] };
      if (cs === 'peer2/1') return { kind: 'notown', summary: { cs, writer: 'Bob' }, ...none };
      if (cs === 'amb/1') return { kind: 'ambiguous', summary: { cs }, ...none, candidates: ['amb1/1', 'amb1/2', 'amb1/3', 'amb1/4', 'amb1/5', 'amb1/6', 'amb1/7'] };
      if (cs === 'open/1') return { kind: 'summary_only', summary: { cs, reason: 'open' }, ...none };
      if (cs !== FIXTURE_CS) return { kind: 'unknown', summary: { cs }, ...none };
      const aDiff = A_DIFF + (o.aExtra ?? []).map((l) => `${l}\n`).join('');
      const paths: Array<RevertView['paths'][number]> = o.many !== undefined
        ? Array.from({ length: o.many }, (_, i) => ({ path: `big/f${String(i).padStart(3, '0')}.ts`, diff: `@@ -1,1 +1,1 @@\n-${'x'.repeat(40)}${i}\n+${'y'.repeat(40)}${i}\n` }))
        : [
          o.changedNow === true ? { path: 'a.ts', skip: 'CHANGED_NOW' as const } : { path: 'a.ts', diff: aDiff },
          { path: 'b.ts', skip: 'TEAMMATE_LINE' as const }, { path: 'n.ts', human: 'created' }, { path: 'o.ts', human: 'deleted' },
        ];
      return { kind: 'view', summary: { cs, commits: 2, paths: paths.length, kept: 1, skipped: 1, origin: 'claude' }, paths,
        kept: o.keptMany !== undefined ? Array.from({ length: o.keptMany }, (_, i) => ({ path: `kept/k${String(i).padStart(3, '0')}.ts`, line: i + 1 })) : [{ path: 'a.ts', line: 9 }] };
    },
  };
}
