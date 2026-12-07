// The claim view's tombstone blobs (view.ts:67, C4-16 / F4-12; 04 §3.5 "each tombstone keeping its own anchor"): a
// folded record's tombstone carries its anchor commit, and a reader maps its rows from that commit's blob at the
// claim's path. claimView answers that blob when its ClaimCtx can resolve `<anchor>:<path>`; an unresolved one keeps
// the commit oid (no line array is ever found for it, so a reader maps it WHOLE_FILE — never a missed block).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialFoldState, type ClaimRec } from '../../src/board/fold.js';
import { genesisProtocol } from '../../src/board/protocol.js';
import type { PeerId } from '../../src/board/ids.js';
import { parseOid, type Oid } from '../../src/git/oid.js';
import { claimView } from '../../src/claims/view.js';
import type { ClaimStore } from '../../src/claims/store.js';

const P1 = '03333333333333333333333333333333' as PeerId;
const C = parseOid('7'.repeat(40));      // the tombstone's anchor: a live-code commit
const X = parseOid('a'.repeat(40));      // C:src/m.py
const BASE = parseOid('b'.repeat(40));   // the record's current base blob

test('view.ts:67: a folded tombstone’s anchorBlob is the blob at anchor:path, not the commit oid (C4-16)', () => {
  const state = initialFoldState(genesisProtocol(12, 'rs-1'));
  const rec: ClaimRec = {
    path: 'src/m.py', anchor: parseOid('9'.repeat(40)), base_blob: BASE, ranges: [], tombstones: [{ anchor: C, ranges: [[5, 7]] }],
    granularity: 'symbol', label: { kind: 'function', qualname: 'b', simple: 'b', type: '', disc: '' }, regionSpec: 'rs-1', cs_id: 't1/1',
    holder: { peer: P1, epoch: 'e'.repeat(32), seat: 't1', agent: 'main' }, op_id: `${P1}/${'e'.repeat(32)}/3`, state: 'HELD',
  };
  state.claims['kaaaaaaaaaaaaaab'] = rec;
  const store = { drafts: () => [] } as unknown as ClaimStore;
  const base = { tip: parseOid('c'.repeat(40)), state, order: new Map(), store, self: P1, regionSpec: 'rs-1', lines: () => null };
  const resolved = claimView({ ...base, tombstoneBlob: (a: Oid, p: string) => (a === C && p === 'src/m.py' ? X : null) })!;
  const src = resolved.claims[0]!.source;
  assert.ok(src.kind === 'folded');
  assert.deepEqual(src.tombstones, [{ anchor: C, anchorBlob: X, ranges: [[5, 7]] }], 'the resolved blob');
  const unknown = claimView(base)!.claims[0]!.source;
  assert.ok(unknown.kind === 'folded');
  assert.deepEqual(unknown.tombstones, [{ anchor: C, anchorBlob: C, ranges: [[5, 7]] }], 'unresolved: the commit oid stays (a reader maps it WHOLE_FILE)');
});
