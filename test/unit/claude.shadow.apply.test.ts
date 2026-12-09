// test/unit/claude.shadow.apply.test.ts — Plan 5 Task 11: the shadow post-image (applyToolInput, A11-2) and the deny tmp record's
// name (denyRecordPath, A11-1). 06 test 10 Plan 5 half, CCI-14, R1-403, R1-409 step 2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyToolInput, denyRecordPath } from '../../src/claude/daemon/shadow.js';

const BOM = '﻿';
/** T9: nine numbered lines (`1` … `9`), LF. */
const T9 = Array.from({ length: 9 }, (_, i) => `${i + 1}\n`).join('');
const T9crlf = BOM + T9.replace(/\n/g, '\r\n');

test('06 test 10 Plan 5 half: the shadow post-image is the tool input applied on the normalized view, mapped back to raw bytes', () => {
  // BOM + CRLF: an LF old_string matches; BOM and CRLF are kept, line 2 becomes two\r\n.
  const out = applyToolInput('Edit', { old_string: '2\n', new_string: 'two\n' }, Buffer.from(T9crlf, 'utf8'));
  assert.ok(out !== null);
  const s = out.toString('utf8');
  assert.ok(s.startsWith(BOM), 'the BOM is kept');
  assert.equal(s, T9crlf.replace('\r\n2\r\n', '\r\ntwo\r\n'));
  assert.equal(s.split('\r\n')[1], 'two');
  // Straight vs curly quotes: ’ on disk, ' in old_string.
  const q = applyToolInput('Edit', { old_string: "it's", new_string: 'it is' }, Buffer.from('say it’s fine\n', 'utf8'));
  assert.equal(q?.toString('utf8'), 'say it is fine\n');
  const dq = applyToolInput('Edit', { old_string: '"a"', new_string: '"b"' }, Buffer.from('x = “a”\n', 'utf8'));
  assert.equal(dq?.toString('utf8'), 'x = "b"\n');
  // replace_all across 5 functions changes all 5.
  const five = Array.from({ length: 5 }, (_, i) => `function f${i}() { return old(); }\n`).join('');
  const all = applyToolInput('Edit', { old_string: 'old()', new_string: 'neu()', replace_all: true }, Buffer.from(five, 'utf8'));
  assert.equal(all?.toString('utf8'), five.replace(/old\(\)/g, 'neu()'));
  assert.equal((all?.toString('utf8').match(/neu\(\)/g) ?? []).length, 5);
  // Without replace_all a repeated old_string is no unique match (Claude Code refuses the Edit): null.
  assert.equal(applyToolInput('Edit', { old_string: 'old()', new_string: 'neu()' }, Buffer.from(five, 'utf8')), null);
  // A MultiEdit chain of 3 edits applied in order (the second edit matches text the first produced).
  const chain = applyToolInput('MultiEdit', { edits: [
    { old_string: '2\n', new_string: 'two\n' }, { old_string: 'two\n3', new_string: 'two\nthree' }, { old_string: '9\n', new_string: 'nine\n' },
  ] }, Buffer.from(T9, 'utf8'));
  assert.equal(chain?.toString('utf8'), T9.replace('2\n3', 'two\nthree').replace('9\n', 'nine\n'));
  // Write → the content bytes.
  assert.equal(applyToolInput('Write', { content: 'whole\nnew\n' }, Buffer.from(T9, 'utf8'))?.toString('utf8'), 'whole\nnew\n');
  // NotebookEdit → the notebook JSON with that cell's source replaced (whole file).
  const nb = { cells: [{ id: 'c1', cell_type: 'code', source: ['x = 1\n'], metadata: {}, outputs: [] }, { id: 'c2', cell_type: 'markdown', source: ['# t\n'], metadata: {} }],
    metadata: {}, nbformat: 4, nbformat_minor: 5 };
  const nbOut = applyToolInput('NotebookEdit', { notebook: { cell_id: 'c2', new_source: '# title\nmore' } }, Buffer.from(JSON.stringify(nb), 'utf8'));
  assert.ok(nbOut !== null);
  const parsed = JSON.parse(nbOut.toString('utf8')) as typeof nb;
  assert.deepEqual(parsed.cells[1]!.source, ['# title\n', 'more']);
  assert.deepEqual(parsed.cells[0], nb.cells[0], 'the other cell is unchanged');
  assert.equal(applyToolInput('NotebookEdit', { notebook: { cell_id: 'nope', new_source: 'x' } }, Buffer.from(JSON.stringify(nb), 'utf8')), null);
  // An old_string that does not match → null (no deny: the gate answers G2).
  assert.equal(applyToolInput('Edit', { old_string: 'absent', new_string: 'x' }, Buffer.from(T9, 'utf8')), null);
  assert.equal(applyToolInput('MultiEdit', { edits: [{ old_string: '2\n', new_string: 'two\n' }, { old_string: 'absent', new_string: 'x' }] }, Buffer.from(T9, 'utf8')), null);
});

test('chained denials compose', () => {
  const base = Buffer.from(T9, 'utf8');
  const d1 = applyToolInput('Edit', { old_string: '2\n', new_string: 'two\n' }, base)!;
  const d2 = applyToolInput('Edit', { old_string: '6\n', new_string: 'six\n' }, d1)!;
  const d3 = applyToolInput('Edit', { old_string: '8\n', new_string: 'eight\n' }, d2)!;
  assert.equal(d3.toString('utf8'), T9.replace('2\n', 'two\n').replace('6\n', 'six\n').replace('8\n', 'eight\n'));
  assert.equal(base.toString('utf8'), T9, 'the base stays T9');
});

test('denyRecordPath names <coworkDir>/tmp/deny-<id>-<seq>.bin', () => {
  assert.equal(denyRecordPath('/r/.git/cowork', '01ARZ3NDEKTSV4RRFFQ69G5FAV', 1).replace(/\\/g, '/'), '/r/.git/cowork/tmp/deny-01ARZ3NDEKTSV4RRFFQ69G5FAV-1.bin');
  assert.equal(denyRecordPath('/r/.git/cowork', 'X', 12).replace(/\\/g, '/'), '/r/.git/cowork/tmp/deny-X-12.bin');
});
