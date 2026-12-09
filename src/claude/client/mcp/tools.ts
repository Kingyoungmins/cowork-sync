// src/claude/client/mcp/tools.ts — the MCP tool schemas (CCI-47, CCI-67, glossary §15, R5-08, R5-59; 06 §3.16.3). Client tier: no daemon
// import (L-HOOK-THIN). The live set is the eight tools of glossary §15 in order; a non-live repo and a Claude Code below the floor see only
// cowork_status. L-MCP-SCHEMA measures these schemas (tools/lint/lint.ts): live ≤ 3,000 chars with F05's 80-char reserve, non-live ≤ 400.
import type { ToolName, WireJson } from '../../wire/frames.js';

/** Glossary §15: exactly these eight tools, in this order (L-HUMAN-ONLY: no save/stop/pause/done/revert/discard/publish/config tool). */
export const TOOL_NAMES: readonly ToolName[] = Object.freeze([
  'cowork_status', 'cowork_show', 'cowork_request', 'cowork_respond', 'cowork_note', 'cowork_release', 'cowork_checkpoint', 'cowork_resolve',
] as const);

export interface McpToolSchema { name: ToolName; description: string; inputSchema: WireJson; }

/** 06 §3.16.3, CCI-47: the sentence every description carries. */
const BOARD = 'files a record on the shared cowork board; this is not a message to another session.';
/** R5-59, CCI-67, TC-F10-14: F10's cowork_show clause (carried from Task 14 on). */
const F10_CLAUSE = 'A change-set id: author, commits, paths; a change-set id of this PC adds an undo diff.';

const obj = (properties: Record<string, WireJson>, required: string[] = []): WireJson =>
  (required.length === 0 ? { type: 'object', properties } : { type: 'object', properties, required });
const note: WireJson = { type: 'string', maxLength: 280 };

/** One builder per tool; `show` takes F05's clause and id schema when Plan 6 passes them (R5-08). */
function liveSchemas(ext?: { showClause?: string; showIdSchema?: WireJson }): McpToolSchema[] {
  const showClause = ext?.showClause === undefined ? '' : ` ${ext.showClause}`;
  return [
    { name: 'cowork_status', description: `Your seat's cowork state: freezes, claims, requests, held records. Reading it ${BOARD}`, inputSchema: obj({}) },
    { name: 'cowork_show', description: `Show a request (R… or full id), conflict (C…), claim or change-set. ${F10_CLAUSE}${showClause} Reading it ${BOARD}`,
      inputSchema: obj({ id: ext?.showIdSchema ?? { type: 'string' } }, ['id']) },
    { name: 'cowork_request', description: `Ask the holder of your held record to hand off or let you go first; ${BOARD}`,
      inputSchema: obj({ rid: { type: 'string' }, mode: { enum: ['go_first', 'handoff'] }, est_minutes: { type: 'integer', minimum: 1 }, note }, ['rid', 'mode']) },
    { name: 'cowork_respond', description: `Answer a request addressed to your seat; ${BOARD}`,
      inputSchema: obj({ rid: { type: 'string' }, verb: { enum: ['accept', 'decline', 'later', 'release'] }, note }, ['rid', 'verb']) },
    { name: 'cowork_note', description: `Attach a short note to your newest request or claim; ${BOARD}`, inputSchema: obj({ text: note }, ['text']) },
    { name: 'cowork_release', description: `Release one of your claims (claim id or "all"); ${BOARD}`, inputSchema: obj({ claim_id: { type: 'string' } }, ['claim_id']) },
    { name: 'cowork_checkpoint', description: `Mark your current edits as one change-set; returns its id; ${BOARD}`, inputSchema: obj({}) },
    { name: 'cowork_resolve', description: `Restore your own parked record onto disk; ${BOARD}`,
      inputSchema: obj({ id: { type: 'string' }, mode: { const: 'restore' } }, ['id', 'mode']) },
  ];
}

/** 'live' → the eight tools; 'nonlive' (repo not live, R2-H1 step 3) and 'too_old' (Claude Code below CC_FLOOR, R1-104) → cowork_status only. */
export function toolSchemas(mode: 'live' | 'nonlive' | 'too_old', ext?: { showClause?: string; showIdSchema?: WireJson }): McpToolSchema[] {
  if (mode === 'live') return liveSchemas(ext);
  const why = mode === 'too_old' ? 'Claude Code is older than cowork needs; this explains why' : 'cowork is not on in this repo; this explains how to start it';
  return [{ name: 'cowork_status', description: `${why}. Reading it ${BOARD}`, inputSchema: obj({}) }];
}

/** L-MCP-SCHEMA's measure: the serialized {name, description, inputSchema} of every schema, summed. */
export function schemaChars(s: readonly McpToolSchema[]): number {
  return s.reduce((n, x) => n + JSON.stringify({ name: x.name, description: x.description, inputSchema: x.inputSchema }).length, 0);
}
