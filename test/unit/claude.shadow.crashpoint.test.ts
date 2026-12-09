// test/unit/claude.shadow.crashpoint.test.ts — Plan 5 Task 11: L-CRASHPOINTS for deny.prerecord (11 §3.6, glossary §25.2 item 10):
// test/crashpoints.json lists it once, next to Plan 2's 14 names, and a source scan finds exactly one crashpoint('deny.prerecord') call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { lintCrashpoints } from '../../tools/lint/rules.js';
import { PLAN2_CRASHPOINTS } from '../helpers/plan2Crashpoints.js';

const REPO = fileURLToPath(new URL('../../', import.meta.url));

function sites(dir: string, out: Array<{ file: string; name: string }> = []): Array<{ file: string; name: string }> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) sites(full, out);
    else if (e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) {
      const file = relative(REPO, full).split('\\').join('/');
      if (file === 'src/ports/crashpoint.ts') continue;
      const sf = ts.createSourceFile(file, readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'crashpoint' && n.arguments[0] !== undefined && ts.isStringLiteral(n.arguments[0])) {
          out.push({ file, name: n.arguments[0].text });
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
  }
  return out;
}

test('L-CRASHPOINTS: test/crashpoints.json equals the set of call sites', () => {
  const all = sites(join(REPO, 'src'));
  const deny = all.filter((s) => s.name === 'deny.prerecord');
  assert.deepEqual(deny.map((s) => s.file), ['src/claude/daemon/shadow.ts'], 'exactly one crashpoint(\'deny.prerecord\') call');
  const catalogue = JSON.parse(readFileSync(join(REPO, 'test', 'crashpoints.json'), 'utf8')) as string[];
  assert.equal(catalogue.filter((n) => n === 'deny.prerecord').length, 1, 'listed once');
  for (const n of PLAN2_CRASHPOINTS) assert.ok(catalogue.includes(n), `${n} is listed next to it`);
  assert.deepEqual(lintCrashpoints(all.map((s) => s.name), catalogue), [], 'L-CRASHPOINTS is clean');
});
