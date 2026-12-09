// test/fixtures/displayIdCollision.ts — Plan 5 Task 14: two pinned ULIDs whose request display ids (`R` + base32c(sha256(hold_id))[0:8],
// glossary §3) collide, so AMBIGUOUS_ID is reachable in a cell. Found by the birthday search below (2,934,928 tries; ~2 s), kept so the pair can
// be re-derived: `node -e "<birthdaySearch source>"` or import birthdaySearch and call it.
import { createHash } from 'node:crypto';
import { base32c } from '../../src/board/ids.js';

export const COLLIDING_ULIDS = ['01JTEST0000000000000015FNN', '01JTEST000000000000002SJ4G'] as const;
export const COLLIDING_DISPLAY = 'RA5A850EN';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const display = (id: string): string => `R${base32c(createHash('sha256').update(id, 'utf8').digest()).slice(0, 8)}`;

/** The search that found the pair: ULIDs `01JTEST000` + a 16-char Crockford counter, until two display ids are equal. */
export function birthdaySearch(): { a: string; b: string; display: string } {
  const seen = new Map<string, string>();
  for (let n = 0; ; n++) {
    let s = '';
    for (let i = 0, m = n; i < 16; i++, m = Math.floor(m / 32)) s = CROCKFORD[m % 32]! + s;
    const u = `01JTEST000${s}`;
    const d = display(u);
    const p = seen.get(d);
    if (p !== undefined) return { a: p, b: u, display: d };
    seen.set(d, u);
  }
}
