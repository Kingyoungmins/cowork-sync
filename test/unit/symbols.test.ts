// The symbol binding (Plan 4 Task 9; HLD-48 bullets 1–2, HLD-49 bullet 2, 05 §8 Q2; R4-50, R1-148, B3-04):
// referencesHeldOnly intersects the held record's symbol delta (its breaking changes plus added units, computed
// on (H0, H1) of the record, not on A) with the CS's referenced names; shadowDependency is HLD-48's two bullets
// over a SHADOW record (built with Plan 3's shadowRecord). Records go through the real registry over an engine
// core (the pinCs test harness); the binding writes nothing (REG-02, REG-35).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regionSymbols } from '../../src/claims/symbols.js';
import { claimHostOf } from '../../src/engine/claimHost.js';
import { pinCs, shadowRecord } from '../../src/holds/changesets.js';
import { noSymbols } from '../../src/holds/ports.js';
import { setBlob, type BlobMap } from '../../src/holds/record.js';
import { ABSENT } from '../../src/git/oid.js';
import { buf, prep, stateA, withCores } from '../helpers/publishHelpers.js';
import { looseObjectCount } from '../helpers/regionAsserts.js';
import type { TreeEntry, TreeMap } from '../../src/git/repo.js';

const T0 = { timeout: 10 * 60_000 };

const CS1 = '0123456789abcdef0123456789abcdef/human/1';
const FILES: Record<string, Buffer> = {
  'pricing.py': buf('def compute_price(amount):\n    return round(amount * 1.2, 2)\n'),
  'fmt.py': buf('def fmt(x):\n    return str(x)\n'),
};
const INVOICE_CS = 'from pricing import CURRENCY_DEFAULT\n\n\ndef invoice(qty):\n    return compute_price(qty, CURRENCY_DEFAULT)\n';
const INVOICE_OLD_CALL = 'def invoice(qty):\n    return compute_price(qty)\n';
const INVOICE_UNRELATED = 'def invoice(qty):\n    return fmt(qty) + round(qty, 0)\n';
const PRICING_H1 = "CURRENCY_DEFAULT = 'EUR'\n\n\ndef compute_price(amount, currency):\n    return round(amount * 1.2, 2)\n";

type Fx = Parameters<Parameters<typeof withCores>[2]>[0];

/** h1 map over pricing.py with the given bytes (other LIVE paths keep A). */
async function h1Pricing(f: Fx, bytes: Buffer): Promise<BlobMap> {
  const p = f.peers[0]!;
  const a = await stateA(p);
  const oid = await p.core.repo.hashBytes(bytes, true);
  const h1: BlobMap = {};
  setBlob(h1, 'pricing.py', oid);
  setBlob(h1, 'fmt.py', a.get('fmt.py')?.oid ?? ABSENT);
  return h1;
}

/** A one-file TreeMap with the hashed bytes. */
async function csOf(p: Fx['peers'][number], name: string, bytes: Buffer): Promise<TreeMap> {
  const oid = await p.core.repo.hashBytes(bytes, true);
  return new Map([[name, { path: name, mode: '100644' as const, oid }]]);
}


test('referencesHeldOnly: a CS referencing a name only the held record adds joins the bundle (05 I2 variant)', T0, async () => {
  await withCores('symbols-i2', { n: 1, files: FILES }, async (fx) => {
    const p = fx.peers[0]!;
    const it = await prep(p);
    const a = await stateA(p);
    const h1 = await h1Pricing(fx, buf(PRICING_H1));
    const held = await p.core.holds.hold(pinCs('claim:abcdefghij234567', [CS1], ['pricing.py'], a, h1, 'human', 'none'));
    const rec = p.core.holds.get(held)!;
    const sym = regionSymbols(claimHostOf(p.core));
    assert.equal(await sym.referencesHeldOnly(p.core.repo, rec, await csOf(p, 'invoice.py', buf(INVOICE_CS)), a), true, 'a from-import of the added name');
    assert.equal(await sym.referencesHeldOnly(p.core.repo, rec, await csOf(p, 'invoice.py', buf(INVOICE_OLD_CALL)), a), true, 'a call whose signature exists only in H1');
    assert.equal(await sym.referencesHeldOnly(p.core.repo, rec, await csOf(p, 'invoice.py', buf(INVOICE_UNRELATED)), a), false, 'only fmt and round');
    assert.equal(await noSymbols.referencesHeldOnly(p.core.repo, rec, await csOf(p, 'invoice.py', buf(INVOICE_CS)), a), false, 'noSymbols answers false');
  });
});

test('referencesHeldOnly reads the record’s delta on (H0, H1), not on A', T0, async () => {
  await withCores('symbols-h0', { n: 1, files: { 'pricing.py': buf(`CURRENCY_DEFAULT = 'EUR'

${FILES['pricing.py']!.toString('utf8')}`), 'fmt.py': FILES['fmt.py']! } }, async (fx) => {
    const p = fx.peers[0]!;
    const it = await prep(p);
    const a = await stateA(p);
    const h1 = await h1Pricing(fx, buf(PRICING_H1));
    const held = await p.core.holds.hold(pinCs('claim:abcdefghij234567', [CS1], ['pricing.py'], a, h1, 'human', 'none'));
    const rec = p.core.holds.get(held)!;
    assert.equal(await regionSymbols(claimHostOf(p.core)).referencesHeldOnly(p.core.repo, rec, await csOf(p, 'invoice.py', buf(INVOICE_CS)), a), true);
  });
});

test('shadowDependency bullet 1: the SHADOW’s H1 references a name the CS adds or whose signature it changes', T0, async () => {
  await withCores('symbols-shadow1', { n: 1, files: { 'orders.py': buf('def checkout(x):\n    return apply_discount(x) + fmt(x)\n'), 'pricing.py': FILES['pricing.py']!, 'fmt.py': FILES['fmt.py']! } }, async (fx) => {
    const p = fx.peers[0]!;
    const it = await prep(p);
    const a = await stateA(p);
    const ordersH0 = await p.core.repo.hashBytes(buf('def checkout(x):\n    return apply_discount(x) + fmt(x)\n'), true);
    const shadowH1 = await p.core.repo.hashBytes(buf('def checkout(x):\n    return apply_discount(x) + fmt(x, 3)\n'), true);
    const shadow = await p.core.holds.hold(shadowRecord('claim:abcdefghij234567', 'orders.py', ordersH0, shadowH1, 'human'));
    const srec = p.core.holds.get(shadow)!;
    const sym = regionSymbols(claimHostOf(p.core));
    const pricingBase = await csOf(p, 'pricing.py', buf('def other():\n    return 1\n'));
    assert.equal((await sym.shadowDependency?.(p.core.repo, srec, pricingBase, await csOf(p, 'pricing.py', buf('def apply_discount(x):\n    return x * 0.9\n')))) === true, true, 'CS adds the name the SHADOW calls');
    const fmtBase = await csOf(p, 'fmt.py', FILES['fmt.py']!);
    assert.equal((await sym.shadowDependency?.(p.core.repo, srec, fmtBase, await csOf(p, 'fmt.py', buf('def fmt(x, prec=2):\n    return str(round(x, prec))\n')))) === true, true, 'CS changes a signature the SHADOW calls');
    assert.equal(await sym.shadowDependency?.(p.core.repo, srec, pricingBase, await csOf(p, 'pricing.py', buf('def other2():\n    return 1\n'))), false, 'an unrelated CS');
  });
});

test('shadowDependency bullet 2: a breaking change with a call site inside the denied unit', T0, async () => {
  const base = 'def compute_price(qty):\n    return qty\n\n\ndef checkout():\n    return compute_price(2)\n\n\ndef report():\n    return 0\n';
  // The SHADOW's denied edit touches checkout's unit, so checkout is the denied unit and it calls compute_price;
  // the CS breaks compute_price's signature → bullet 2 holds. With the denied edit inside report (no call
  // site to a broken name in the denied unit) the answer is false.
  const h1Hit = base.replace('def checkout():\n    return compute_price(2)', 'def checkout():\n    # an edit inside checkout\n    return compute_price(2)');
  const h1Miss = base.replace('def report():\n    return 0', 'def report():\n    # an unrelated note\n    return 0');
  await withCores('symbols-shadow2', { n: 1, files: { 'orders.py': buf(base) } }, async (fx) => {
    const p = fx.peers[0]!;
    const it = await prep(p);
    const a = await stateA(p);
    const ordersH0 = a.get('orders.py')!.oid;
    const breaking = await csOf(p, 'orders.py', buf('def compute_price(qty, currency):\n    return qty\n'));
    const sym = regionSymbols(claimHostOf(p.core));
    const shadowHit = await p.core.holds.hold(shadowRecord('claim:abcdefghij234567', 'orders.py', ordersH0, await p.core.repo.hashBytes(buf(h1Hit), true), 'human'));
    assert.equal((await sym.shadowDependency?.(p.core.repo, p.core.holds.get(shadowHit)!, await csOf(p, 'orders.py', buf(base)), breaking)) === true, true, 'call inside the denied unit');
    const shadowMiss = await p.core.holds.hold(shadowRecord('claim:abcdefghij234567', 'orders.py', ordersH0, await p.core.repo.hashBytes(buf(h1Miss), true), 'human'));
    assert.equal(await sym.shadowDependency?.(p.core.repo, p.core.holds.get(shadowMiss)!, await csOf(p, 'orders.py', buf(base)), breaking), false, 'no denied-unit call site');
  });
});

test('the symbol binding writes nothing', T0, async () => {
  await withCores('symbols-nowrite', { n: 1, files: FILES }, async (fx) => {
    const p = fx.peers[0]!;
    const it = await prep(p);
    const a = await stateA(p);
    const h1 = await h1Pricing(fx, buf(PRICING_H1));
    const held = await p.core.holds.hold(pinCs('claim:abcdefghij234567', [CS1], ['pricing.py'], a, h1, 'human', 'none'));
    const rec = p.core.holds.get(held)!;
    const cs = await csOf(p, 'invoice.py', buf(INVOICE_CS));
    const before = await looseObjectCount(p.core.deps.paths.gitDir);
    await regionSymbols(claimHostOf(p.core)).referencesHeldOnly(p.core.repo, rec, cs, a);
    assert.equal(await looseObjectCount(p.core.deps.paths.gitDir), before, 'no loose object added (REG-02, REG-35)');
  });
});

test('F4-07, F4-60: referencesHeldOnly on a 50-path tree with one changed path parses that path only and maps it in the worker (RegionService.hunks), never by a main-thread diff', T0, async () => {
  await withCores('symbols-changed-only', { n: 1, files: FILES }, async (fx) => {
    const p = fx.peers[0]!;
    await prep(p);
    const a0 = await stateA(p);
    const h1 = await h1Pricing(fx, buf(PRICING_H1));
    const held = await p.core.holds.hold(pinCs('claim:abcdefghij234567', [CS1], ['pricing.py'], a0, h1, 'human', 'none'));
    const rec = p.core.holds.get(held)!;
    // A with 48 more Python files (fill_<i>.py), csR = A with fill_7.py changed to import the held name: 50 paths, one changed.
    const a = new Map<string, TreeEntry>();
    for (const [k, e] of a0) a.set(k, { path: k, mode: '100644', oid: e.oid });
    for (let i = 0; i < 48; i++) {
      const name = `fill_${i}.py`;
      a.set(name, { path: name, mode: '100644', oid: await p.core.repo.hashBytes(buf(`def fill_${i}(x):\n    return x + ${i}\n`), true) });
    }
    const csR = new Map(a);
    csR.set('fill_7.py', { path: 'fill_7.py', mode: '100644', oid: await p.core.repo.hashBytes(buf('from pricing import CURRENCY_DEFAULT\n\n\ndef fill_7(x):\n    return (x + 7, CURRENCY_DEFAULT)\n'), true) });
    assert.equal(csR.size, 50);
    const host = claimHostOf(p.core);
    const tablePaths: string[] = [];
    let workerHunks = 0;
    const regions = new Proxy(host.regions, {
      get(target, prop, recv) {
        const v = Reflect.get(target, prop, recv) as unknown;
        if (prop === 'table' && typeof v === 'function') {
          return (ref: unknown, path: string, o: unknown) => { tablePaths.push(path); return (v as (...a: unknown[]) => unknown).call(target, ref, path, o); };
        }
        if (prop === 'hunks' && typeof v === 'function') {
          return (...args: unknown[]) => { workerHunks += 1; return (v as (...a: unknown[]) => unknown).apply(target, args); };
        }
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const sym = regionSymbols({ ...host, regions });
    assert.equal(await sym.referencesHeldOnly(p.core.repo, rec, csR, a), true, 'the changed path imports the held name');
    const csSide = [...new Set(tablePaths)].filter((x) => !rec.paths.includes(x) && x !== 'fmt.py').sort();
    assert.deepEqual(csSide, ['fill_7.py'], 'only the changed path of csR is parsed');
    assert.equal(workerHunks, 1, 'its added rows come from the worker hunks of (A[p], csR[p])');
  });
});

// Fix round 1 (ROBUST review finding 2, R-F4-8 "block more, never less"): a table the region service cannot build in budget
// (RegionService.table answers NO_TABLE{budget} on a parse overrun, a worker crash or a missing object; uncached) is unknown, not
// "no names": referencesHeldOnly answers yes, so the CS joins the PIN instead of publishing alone.
test('fix round 1: referencesHeldOnly answers yes (join) when the CS side or the held side has no table for budget reasons', T0, async () => {
  await withCores('symbols-budget', { n: 1, files: FILES }, async (fx) => {
    const p = fx.peers[0]!;
    await prep(p);
    const a = await stateA(p);
    const h1 = await h1Pricing(fx, buf(PRICING_H1));
    const held = await p.core.holds.hold(pinCs('claim:abcdefghij234567', [CS1], ['pricing.py'], a, h1, 'human', 'none'));
    const rec = p.core.holds.get(held)!;
    const host = claimHostOf(p.core);
    const budgetFor = (bad: string): ReturnType<typeof regionSymbols> => regionSymbols({
      ...host,
      regions: new Proxy(host.regions, {
        get(target, prop, recv) {
          const v = Reflect.get(target, prop, recv) as unknown;
          if (prop === 'table' && typeof v === 'function') {
            return (ref: unknown, path: string, o: unknown) => (path === bad
              ? Promise.resolve({ kind: 'NO_TABLE', reason: 'budget', lineCount: null })
              : (v as (...x: unknown[]) => unknown).call(target, ref, path, o));
          }
          return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(target) : v;
        },
      }),
    });
    const cs = await csOf(p, 'invoice.py', buf(INVOICE_UNRELATED));
    assert.equal(await regionSymbols(host).referencesHeldOnly(p.core.repo, rec, cs, a), false, 'precondition: with tables, no reference');
    assert.equal(await budgetFor('invoice.py').referencesHeldOnly(p.core.repo, rec, cs, a), true, 'the CS path has no table (budget): join');
    assert.equal(await budgetFor('pricing.py').referencesHeldOnly(p.core.repo, rec, cs, a), true, 'the held H1 has no table (budget): join');
  });
});

// Fix round 2 (re-review N-2, R-F4-8): a grammar that is unavailable (a worker slot failed for good, a language that did not load)
// classes a grammar file as NO_TABLE{grammarless_small} (cached) or a grammarless block table, not as budget: still unknown, so
// referencesHeldOnly answers yes and the CS joins the PIN.
test('fix round 2: referencesHeldOnly answers yes (join) when the Python grammar is unavailable', T0, async () => {
  await withCores('symbols-grammar-unavailable', { n: 1, files: FILES }, async (fx) => {
    const p = fx.peers[0]!;
    await prep(p);
    const a = await stateA(p);
    const h1 = await h1Pricing(fx, buf(PRICING_H1));
    const held = await p.core.holds.hold(pinCs('claim:abcdefghij234567', [CS1], ['pricing.py'], a, h1, 'human', 'none'));
    const rec = p.core.holds.get(held)!;
    const host = claimHostOf(p.core);
    const cs = await csOf(p, 'invoice.py', buf(INVOICE_UNRELATED));
    assert.equal(await regionSymbols(host).referencesHeldOnly(p.core.repo, rec, cs, a), false, 'precondition: with the grammar, no reference');
    const regions = new Proxy(host.regions, {
      get(target, prop, recv) {
        const v = Reflect.get(target, prop, recv) as unknown;
        if (prop === 'availability') {
          return () => new Map([...(target.availability() as Map<string, string>)].map(([l]) => [l, l === 'python' ? 'unavailable' : 'ok']));
        }
        return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(target) : v;
      },
    });
    assert.equal(await regionSymbols({ ...host, regions }).referencesHeldOnly(p.core.repo, rec, cs, a), true, 'no Python grammar: join');
  });
});
