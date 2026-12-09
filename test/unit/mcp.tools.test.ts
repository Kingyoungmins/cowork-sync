// Plan 5 Task 14: the MCP tool schemas (glossary §15, CCI-47, CCI-67, R2-H4, R2-H7 (string only), R5-08, SEC-27, L-HUMAN-ONLY,
// L-MCP-SCHEMA, 06 #36, TC-F10-14 schema part).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_NAMES, toolSchemas, schemaChars, type McpToolSchema } from '../../src/claude/client/mcp/tools.js';
import { C } from '../../src/claude/wire/constants.js';
import { lintMcpSchema, MCP_DESCRIPTION_SENTENCE } from '../../tools/lint/p5rules.js';

type Obj = Record<string, unknown>;
const props = (s: McpToolSchema): Obj => ((s.inputSchema as Obj)['properties'] ?? {}) as Obj;
const prop = (s: McpToolSchema, k: string): Obj => props(s)[k] as Obj;
const byName = (name: string): McpToolSchema => {
  const s = toolSchemas('live').find((x) => x.name === name);
  assert.ok(s !== undefined, name);
  return s;
};

test('TOOL_NAMES is glossary §15\'s eight tools in order and no other', () => {
  assert.deepEqual([...TOOL_NAMES], [
    'cowork_status', 'cowork_show', 'cowork_request', 'cowork_respond', 'cowork_note', 'cowork_release', 'cowork_checkpoint', 'cowork_resolve',
  ]);
  for (const n of TOOL_NAMES) {
    for (const bad of ['save', 'stop', 'pause', 'resume', 'done', 'revert', 'discard', 'publish', 'config']) assert.ok(!n.includes(bad), `${n} names ${bad}`);
  }
  assert.deepEqual(toolSchemas('live').map((s) => s.name), [...TOOL_NAMES]);
});

test('every description carries the board sentence and cowork_show carries F10\'s clause with id: string', () => {
  for (const mode of ['live', 'nonlive', 'too_old'] as const) {
    for (const s of toolSchemas(mode)) assert.ok(s.description.includes(MCP_DESCRIPTION_SENTENCE), `${mode} ${s.name}`);
  }
  const show = byName('cowork_show');
  assert.ok(show.description.includes('a change-set id of this PC adds an undo diff'));
  assert.deepEqual(props(show), { id: { type: 'string' } });
  assert.deepEqual((show.inputSchema as Obj)['required'], ['id']);
});

test('the live schema stays ≤ 3,000 chars with the 80-char F05 reserve and with F05\'s clause merged', () => {
  const live = toolSchemas('live');
  assert.ok(schemaChars(live) + C.CAPS.F05_CLAUSE_RESERVE <= C.CAPS.SCHEMA_LIVE, `live ${schemaChars(live)}`);
  assert.deepEqual(lintMcpSchema(live, 'live'), []);
  const f05 = toolSchemas('live', {
    showClause: 'Also takes repo paths or globs (up to 20): other sessions\' held functions in them.',
    showIdSchema: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' }, maxItems: 20 }] },
  });
  assert.ok(schemaChars(f05) <= C.CAPS.SCHEMA_LIVE, `f05 ${schemaChars(f05)}`);
  const show = f05.find((s) => s.name === 'cowork_show')!;
  assert.ok(show.description.includes('Also takes repo paths or globs (up to 20)'));
  assert.ok(show.description.includes('a change-set id of this PC adds an undo diff'));
  assert.deepEqual(prop(show, 'id'), { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' }, maxItems: 20 }] });
});

test('nonlive and too_old advertise only cowork_status within 400 chars', () => {
  for (const mode of ['nonlive', 'too_old'] as const) {
    const s = toolSchemas(mode);
    assert.deepEqual(s.map((x) => x.name), ['cowork_status']);
    assert.ok(schemaChars(s) <= C.CAPS.SCHEMA_NONLIVE, `${mode} ${schemaChars(s)}`);
    assert.deepEqual(lintMcpSchema(s, mode), []);
  }
});

test('argument shapes follow glossary §15', () => {
  const req = byName('cowork_request');
  assert.deepEqual(prop(req, 'mode')['enum'], ['go_first', 'handoff']);
  assert.equal(prop(req, 'est_minutes')['type'], 'integer');
  assert.equal(prop(req, 'est_minutes')['minimum'], 1);
  assert.equal(prop(req, 'note')['maxLength'], 280);
  assert.deepEqual((req.inputSchema as Obj)['required'], ['rid', 'mode']);
  const resp = byName('cowork_respond');
  assert.deepEqual(prop(resp, 'verb')['enum'], ['accept', 'decline', 'later', 'release']);
  assert.equal(prop(resp, 'note')['maxLength'], 280);
  assert.equal(prop(byName('cowork_note'), 'text')['maxLength'], 280);
  assert.equal(prop(byName('cowork_release'), 'claim_id')['type'], 'string');
  const res = byName('cowork_resolve');
  assert.equal(prop(res, 'id')['type'], 'string');
  assert.equal(prop(res, 'mode')['const'], 'restore');
  assert.deepEqual(props(byName('cowork_status')), {});
  assert.deepEqual(props(byName('cowork_checkpoint')), {});
});
