// SEC-35 subset: the deterministic validators the fold and the data layer share.
// Every predicate is pure and decides on the string alone.

const MAX_PATH_BYTES = 4096;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/**
 * Syntactic part of `validPath` (SEC-35): repo-relative POSIX, NFC, non-empty components, no `.` or `..`
 * component, no leading `/`, no drive letter and no `:` (so no `C:/x`), no `\`, no NUL, at most
 * 4,096 UTF-8 bytes. Evaluable on the path string alone, so every peer classifies a path identically.
 * A `.` component is rejected (final review F14): join(workTree, ...p.split('/')) collapses it, so
 * `./.claude/settings.json` resolves onto the quarantined `.claude/settings.json` while passing the
 * quarantine classifier and stageable(); git trees cannot carry a `.` entry, so no tracked path changes class.
 */
export function validPathSyntax(p: string): boolean {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (p.includes('\0') || p.includes('\\') || p.includes(':') || p.startsWith('/')) return false;
  if (LONE_SURROGATE.test(p)) return false;
  if (Buffer.byteLength(p, 'utf8') > MAX_PATH_BYTES) return false;
  if (p.normalize('NFC') !== p) return false;
  for (const component of p.split('/')) {
    if (component.length === 0 || component === '.' || component === '..') return false;
  }
  return true;
}

export type IdKind = 'op' | 'ulid' | 'cs' | 'hex128' | 'claim';

const HEX128 = /^[0-9a-f]{32}$/;
/** Claim ids (R4-24): RFC 4648 base32, lowercase, unpadded, 16 characters of 10 random bytes — never Crockford base32c. */
const CLAIM_ID = /^[a-z2-7]{16}$/;
const SEQ = /^[1-9][0-9]*$/;
const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

function validOpId(s: string): boolean {
  const parts = s.split('/');
  return parts.length === 3 && HEX128.test(parts[0] ?? '') && HEX128.test(parts[1] ?? '') && SEQ.test(parts[2] ?? '');
}

/** `<seat_id>/<turn-seq>` or `<peer_id>/human/<n>`; ids are 128-bit lowercase hex, counters positive decimals. */
function validCsId(s: string): boolean {
  const parts = s.split('/');
  if (parts.length === 2) return HEX128.test(parts[0] ?? '') && SEQ.test(parts[1] ?? '');
  if (parts.length === 3) return HEX128.test(parts[0] ?? '') && parts[1] === 'human' && SEQ.test(parts[2] ?? '');
  return false;
}

/** The glossary §2/§7 id formats: op id, ULID, change-set id, 128-bit lowercase hex. */
export function validId(kind: IdKind, s: string): boolean {
  if (typeof s !== 'string') return false;
  switch (kind) {
    case 'op': return validOpId(s);
    case 'ulid': return ULID.test(s);
    case 'cs': return validCsId(s);
    case 'hex128': return HEX128.test(s);
    case 'claim': return CLAIM_ID.test(s);
  }
}

/** SEC-35's `validLabel`, per non-empty label field (R4-24): `[\\p{L}\\p{M}\\p{N}_.:#<>,$@[\\]()-]{1,200}`; '' is not checked. */
const LABEL_FIELD = /^[\p{L}\p{M}\p{N}_.:#<>,$@[\]()-]{1,200}$/u;

/** Every non-empty field of a claim label matches it (SEC-35, R4-24); '' passes (rendered as '?'). Fails only at render. */
export function validLabel(field: string): boolean {
  return typeof field === 'string' && (field === '' || LABEL_FIELD.test(field));
}

const NAME = /^[\p{L}\p{M}\p{N}_ .'-]{1,64}$/u;

/** `[\p{L}\p{M}\p{N}_ .'-]{1,64}`; otherwise renderers show `peer-<first 6 of peer_id>`. */
export function validName(s: string): boolean {
  return typeof s === 'string' && NAME.test(s);
}
