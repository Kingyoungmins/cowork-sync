// HLD-49 bullet 2 wired (F4-07; 05-holds HLD-49 (05-holds.md:749-752), R4-50, Plan 4 plan :2304-2305; 05 §8 Q2): a later CS on
// this peer whose added lines reference a name whose definition exists only in a held PIN's record joins that PIN as a bundle at its
// close — its cs_id in the record, its path among the record's paths, no ready pair, nothing of it published alone — through
// SymbolPort.referencesHeldOnly (plan4Ports' regionSymbols, the core fixture's binding). A scripted PublishGatePort stands in for B1
// (as bundle.test.ts). Real clones; git is never mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureStep } from '../../src/engine/csStep.js';
import { publishStep, type PublishReport } from '../../src/engine/publish.js';
import type { PublishGatePort } from '../../src/holds/ports.js';
import type { HoldRecord } from '../../src/holds/record.js';
import { writeWork, type CoreFixture, type PeerFixture } from '../helpers/coreFixture.js';
import { blobText, buf, prep, remoteLiveCode, treeOf, withCores } from '../helpers/publishHelpers.js';

const T10 = { timeout: 10 * 60_000 };
const CLAIM = 'abcdefghij234567';
const PRICING = 'def compute_price(amount):\n    return round(amount * 1.2, 2)\n';
const PRICING_H1 = `CURRENCY_DEFAULT = 'EUR'\n\n\n${PRICING}`;
const INVOICE = 'def invoice(qty):\n    return qty\n';
const INVOICE_USES = 'from pricing import CURRENCY_DEFAULT\n\n\ndef invoice(qty):\n    return (qty, CURRENCY_DEFAULT)\n';
const INVOICE_UNRELATED = 'def invoice(qty):\n    return round(qty, 0)\n';
const FILES: Record<string, Buffer> = {
  'README.md': buf('# hld-49 bundle fixture\n'),
  'pricing.py': buf(PRICING),
  'invoice.py': buf(INVOICE),
};

async function publish(fx: CoreFixture, p: PeerFixture): Promise<PublishReport> {
  fx.advance(6_000);
  return publishStep(p.core, await prep(p));
}

/** A human edit closed by its 20 s quiet period and captured: the cs_ids of the ready pairs it journaled. */
async function humanEdit(fx: CoreFixture, p: PeerFixture, files: Record<string, string>): Promise<string[]> {
  for (const [path, text] of Object.entries(files)) await writeWork(p, path, text);
  await prep(p);
  fx.advance(20_000);
  const it = await prep(p, true);
  return (await captureStep(p.core, it)).captured;
}

const claimPins = (p: PeerFixture): HoldRecord[] => p.core.holds.nonTerminal().filter((r) => r.kind === 'PIN' && r.guards.some((g) => g.name === `claim:${CLAIM}`));

/** A gate blocking any publish of pricing.py on CLAIM: CS1's edit of it becomes a held claim PIN. */
const gate: PublishGatePort = {
  gate: async (_repo, _tip, _A, _R, paths) => (paths.includes('pricing.py') ? { block: { claimId: CLAIM } } : { block: null }),
  claimStillBlocks: async () => true,
};

test('HLD-49 bullet 2: a CS on a path outside the held PIN whose added lines import a name only the PIN\'s H1 defines joins that PIN at its close; nothing of it publishes alone', T10, async () => {
  await withCores('hld49-symbol-join', { n: 1, files: FILES, ports: { gate } }, async (fx) => {
    const p = fx.peers[0]!;
    const core = p.core;
    const tip0 = await remoteLiveCode(fx, p);
    const cs1 = await humanEdit(fx, p, { 'pricing.py': PRICING_H1 });
    assert.equal(cs1.length, 1);
    assert.equal((await publish(fx, p)).c, null, 'the claim PIN holds CS1');
    const pins = claimPins(p);
    assert.equal(pins.length, 1);
    const pin = pins[0]!;
    assert.deepEqual(pin.paths, ['pricing.py']);
    await publish(fx, p);   // the PIN's creation op leaves board-only
    const rev1 = core.holds.get(pin.id)!.rev;
    // CS2 adds `from pricing import CURRENCY_DEFAULT` to invoice.py, a path the PIN does not hold.
    const cs2 = await humanEdit(fx, p, { 'invoice.py': INVOICE_USES });
    assert.deepEqual(cs2, [], 'CS2 journals no ready pair: it joined the PIN');
    const grown = core.holds.get(pin.id)!;
    const cs2Id = core.cs.table().cs.map((e) => e.cs_id).find((id) => id !== cs1[0])!;
    assert.ok(cs2Id !== undefined, 'CS2 has a cs_id');
    assert.deepEqual(grown.cs_ids, [cs1[0]!, cs2Id].sort(), 'its cs_id is in the record');
    assert.deepEqual(grown.paths, ['invoice.py', 'pricing.py'], 'its path is among the record\'s paths');
    assert.equal(grown.rev, rev1 + 1, 'one transition of the PIN');
    assert.equal(core.view!.ready.some((x) => x.csId === cs2Id), false, 'no ready pair for CS2');
    for (let i = 0; i < 2; i++) await publish(fx, p);
    assert.equal(await remoteLiveCode(fx, p), tip0, 'nothing of CS2 (nor CS1) reached the live chain while the PIN is held');
  });
});

test('HLD-49 bullet 2 negative: a CS on a path outside the held PIN that references no name the PIN adds or reshapes publishes on its own', T10, async () => {
  await withCores('hld49-symbol-nojoin', { n: 1, files: FILES, ports: { gate } }, async (fx) => {
    const p = fx.peers[0]!;
    await humanEdit(fx, p, { 'pricing.py': PRICING_H1 });
    assert.equal((await publish(fx, p)).c, null);
    assert.equal(claimPins(p).length, 1);
    const cs2 = await humanEdit(fx, p, { 'invoice.py': INVOICE_UNRELATED });
    assert.equal(cs2.length, 1, 'CS2 journals its own ready pair');
    const r = await publish(fx, p);
    assert.equal(r.outcome, 'landed', JSON.stringify(r));
    const tree = await treeOf(p, r.c!);
    assert.equal(await blobText(p, tree, 'invoice.py'), INVOICE_UNRELATED);
    assert.equal(await blobText(p, tree, 'pricing.py'), PRICING, 'the held file stays A');
  });
});
