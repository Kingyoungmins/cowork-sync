// src/claude/wire/shellTokens.ts — CCI-28 (Task 1: tokenize; Task 10: classify, writesFiles). The advisory shell gate's tokenizer: pure,
// best effort (it never runs or expands anything), and conservative where a shell would differ (parentheses split segments).
import { ACTING_VERBS, type ShellTool } from './frames.js';

export interface ShellSegment { argv: string[]; redirects: Array<{ op: '>' | '>>'; target: string }>; cwd: string | null; gitC: string | null; }

type Sep = ';' | '\n' | '&&' | '||' | '|' | '&' | '(' | ')' | 'end';
type Token =
  | { kind: 'word'; text: string }
  | { kind: 'sep'; sep: Sep }
  | { kind: 'redir'; op: '>' | '>>'; target: string }
  | { kind: 'skip' };   // an input redirection or a descriptor duplication: no file is written

const BLANK = (c: string): boolean => c === ' ' || c === '\t' || c === '\r';
const ENDS_WORD = (c: string): boolean => BLANK(c) || c === '\n' || ';&|()<>'.includes(c);

/** A PowerShell here-string starting at i (`@'` or `@"`, then only blanks to the end of the line): its content (the lines after the header up
 *  to the first line starting `'@` / `"@`, quotes inside being content) and the index after the terminator; an unterminated one runs to the
 *  end of the input (PowerShell refuses to parse it, so nothing after it runs). null when i starts no here-string. */
function readHereString(s: string, i: number): { text: string; end: number } | null {
  const q = s[i + 1];
  if (s[i] !== '@' || (q !== "'" && q !== '"')) return null;
  let h = i + 2;
  while (h < s.length && BLANK(s[h] as string)) h++;
  if (s[h] !== '\n') return null;
  const close = s.indexOf(`\n${q}@`, h);
  const body = s.slice(h + 1, close < 0 ? s.length : close);
  return { text: body.endsWith('\r') ? body.slice(0, -1) : body, end: close < 0 ? s.length : close + 3 };
}

/** One word starting at i (quotes per shell): the text and the index after it. */
function readWord(s: string, i: number, ps: boolean): { text: string; end: number } {
  let text = '';
  if (ps) {
    const here = readHereString(s, i);
    if (here !== null) {
      text = here.text;
      i = here.end;
    }
  }
  while (i < s.length && !ENDS_WORD(s[i] as string)) {
    const c = s[i] as string;
    if (!ps && c === '\\') {
      if (s[i + 1] === '\n') { i += 2; continue; }   // line continuation
      if (i + 1 < s.length) text += s[i + 1];
      i += 2;
      continue;
    }
    if (ps && c === '`') {
      if (i + 1 < s.length) text += s[i + 1];
      i += 2;
      continue;
    }
    if (c === "'") {
      i++;
      for (; i < s.length; i++) {
        if (s[i] === "'") {
          if (ps && s[i + 1] === "'") { text += "'"; i++; continue; }   // '' is one quote in PowerShell
          break;
        }
        text += s[i];
      }
      i++;
      continue;
    }
    if (c === '"') {
      i++;
      for (; i < s.length && s[i] !== '"'; i++) {
        const d = s[i] as string;
        if (!ps && d === '\\' && i + 1 < s.length && '$`"\\\n'.includes(s[i + 1] as string)) {
          i++;
          if (s[i] !== '\n') text += s[i];
        } else if (ps && d === '`' && i + 1 < s.length) {
          i++;
          const e = s[i] as string;
          text += e === 'n' ? '\n' : e === 't' ? '\t' : e === '0' ? '' : e;
        } else {
          text += d;
        }
      }
      i++;
      continue;
    }
    text += c;
    i++;
  }
  return { text, end: i };
}

interface HereDoc { delim: string; tabs: boolean }

/** Skips the bodies of the pending here-documents, in order, from i (the start of the line after the command line): each runs through the
 *  first line equal to its delimiter (leading tabs removed for <<-, a trailing \r ignored); an unterminated one runs to the end, as in Bash. */
function skipHereDocs(s: string, i: number, pending: readonly HereDoc[]): number {
  for (const h of pending) {
    while (i < s.length) {
      const nl = s.indexOf('\n', i);
      let line = s.slice(i, nl < 0 ? s.length : nl);
      i = nl < 0 ? s.length : nl + 1;
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (h.tabs) line = line.replace(/^\t+/, '');
      if (line === h.delim) break;
    }
  }
  return i;
}

function lex(s: string, ps: boolean): Token[] {
  const out: Token[] = [];
  const hereDocs: HereDoc[] = [];   // bodies pending until the next unquoted newline (Bash, Monitor)
  let depth = 0;                    // open parentheses
  let arith = -1;                   // the depth an arithmetic (( … )) opened at, else -1: a << inside it is a shift, not a here-document
  let i = 0;
  while (i < s.length) {
    const c = s[i] as string;
    if (BLANK(c)) { i++; continue; }
    if (c === '#') {   // a comment runs to the end of the line
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      out.push({ kind: 'sep', sep: c });
      i = skipHereDocs(s, i + 1, hereDocs);
      hereDocs.length = 0;
      continue;
    }
    if (c === '(') {
      if (arith < 0 && s[i + 1] === '(') arith = depth;
      depth++;
    } else if (c === ')') {
      if (depth > 0) depth--;
      if (arith >= 0 && depth <= arith) arith = -1;
    }
    if (c === ';' || c === '(' || c === ')') { out.push({ kind: 'sep', sep: c }); i++; continue; }
    if (c === '|') {
      if (s[i + 1] === '|') { out.push({ kind: 'sep', sep: '||' }); i += 2; } else { out.push({ kind: 'sep', sep: '|' }); i++; }
      continue;
    }
    if (c === '&' && s[i + 1] === '&') { out.push({ kind: 'sep', sep: '&&' }); i += 2; continue; }
    // A redirection: an optional descriptor prefix (digits, Bash's &, PowerShell's *), then > >> >| or < forms.
    let j = i;
    if (c === '&' || c === '*') j = i + 1;
    else while (j < s.length && s[j]! >= '0' && s[j]! <= '9') j++;
    if (s[j] === '>' || (s[j] === '<' && (j === i || c !== '&'))) {
      if (c === '*' && !ps) { /* a glob word, not a prefix */ } else if (!ps && arith < 0 && s[j] === '<' && s[j + 1] === '<' && s[j + 2] !== '<') {
        // A here-document (<< or <<-, not the <<< here-string): the delimiter word (quotes removed) is read now and the body is skipped
        // at the next newline, so its lines are never commands; the rest of this line (a redirect, a pipe, a chain) stays the command's.
        let k = j + 2;
        const tabs = s[k] === '-';
        if (tabs) k++;
        while (k < s.length && BLANK(s[k] as string)) k++;
        const delim = readWord(s, k, ps);
        if (delim.end > k) hereDocs.push({ delim: delim.text, tabs });
        out.push({ kind: 'skip' });
        i = delim.end;
        continue;
      } else {
        const input = s[j] === '<';
        let k = j + 1;
        let append = false;
        if (!input && s[k] === '>') { append = true; k++; } else if (!input && s[k] === '|') k++;
        while (input && (s[k] === '<')) k++;
        if (s[k] === '&') {   // a descriptor duplication (2>&1, >&2, <&0): no file
          k++;
          while (k < s.length && /[0-9-]/.test(s[k] as string)) k++;
          out.push({ kind: 'skip' });
          i = k;
          continue;
        }
        while (k < s.length && BLANK(s[k] as string)) k++;
        const target = readWord(s, k, ps);
        out.push(input ? { kind: 'skip' } : { kind: 'redir', op: append ? '>>' : '>', target: target.text });
        i = target.end;
        continue;
      }
    }
    if (c === '&') { out.push({ kind: 'sep', sep: '&' }); i++; continue; }
    const w = readWord(s, i, ps);
    if (w.end === i) { i++; continue; }   // a lone operator character readWord stops at (unreachable for the forms above)
    out.push({ kind: 'word', text: w.text });
    i = w.end;
  }
  return out;
}

/** PowerShell's common aliases and cmdlet names (any case) → the cmdlet name. */
const PS_NAMES: ReadonlyMap<string, string> = (() => {
  const m = new Map<string, string>();
  const add = (cmdlet: string, ...aliases: string[]): void => {
    for (const a of [cmdlet, ...aliases]) m.set(a.toLowerCase(), cmdlet);
  };
  add('Set-Content', 'sc');
  add('Add-Content', 'ac');
  add('Clear-Content', 'clc');
  add('Get-Content', 'gc', 'cat', 'type');
  add('Remove-Item', 'ri', 'rm', 'rmdir', 'del', 'erase', 'rd');
  add('Copy-Item', 'cp', 'copy', 'cpi');
  add('Move-Item', 'mv', 'move', 'mi');
  add('New-Item', 'ni', 'md', 'mkdir');
  add('Rename-Item', 'ren', 'rni');
  add('Write-Output', 'echo', 'write');
  add('Get-ChildItem', 'ls', 'dir', 'gci');
  add('Set-Location', 'cd', 'sl', 'chdir');
  add('Push-Location', 'pushd');
  add('Pop-Location', 'popd');
  add('Tee-Object', 'tee');
  add('Out-File');
  add('Set-Item', 'si');
  add('Set-ItemProperty', 'sp');
  add('Get-Item', 'gi');
  add('Invoke-WebRequest', 'iwr', 'curl', 'wget');
  return m;
})();

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const isAbsoluteDir = (d: string): boolean => /^(?:[/\\~]|[A-Za-z]:)/.test(d);
const compose = (base: string | null, dir: string): string => (base === null || isAbsoluteDir(dir) ? dir : `${base}/${dir}`);

/** git's global options that take their value as the next word (the `--opt=value` spelling is one word). */
export const GIT_VALUE_OPTS: ReadonlySet<string> = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix']);

type CwdChange = { kind: 'cd' | 'push'; dir: string } | { kind: 'pop' };

/** The working-directory change a segment makes: Bash `cd d`, `pushd d`, `popd`; PowerShell Set-Location / Push-Location with a positional
 *  directory or `-Path` / `-LiteralPath d`, and Pop-Location. Any other form (no argument, `cd -`, options) changes nothing we can follow. */
function cwdChange(argv: readonly string[], ps: boolean): CwdChange | null {
  const name = argv[0];
  if (ps) {
    if (name === 'Pop-Location') return argv.length === 1 ? { kind: 'pop' } : null;
    if (name !== 'Set-Location' && name !== 'Push-Location') return null;
    const rest = argv.slice(1);
    const kind = name === 'Set-Location' ? 'cd' : 'push';
    if (rest.length === 1 && !(rest[0] as string).startsWith('-')) return { kind, dir: rest[0] as string };
    if (rest.length === 2 && /^-(?:path|literalpath)$/i.test(rest[0] as string)) return { kind, dir: rest[1] as string };
    const glued = rest.length === 1 ? /^-(?:path|literalpath):(.+)$/i.exec(rest[0] as string) : null;
    return glued !== null ? { kind, dir: glued[1] as string } : null;
  }
  if (name === 'popd') return argv.length === 1 ? { kind: 'pop' } : null;
  if ((name === 'cd' || name === 'pushd') && argv.length === 2 && !(argv[1] as string).startsWith('-')) {
    return { kind: name === 'cd' ? 'cd' : 'push', dir: argv[1] as string };
  }
  return null;
}

/** Split on ; && || | & ( ) and newlines; strip environment-variable prefixes (Bash, Monitor); honour `git -C <dir>` (consumed, composed into
 *  gitC); normalize PowerShell aliases. A `cd <dir>` (Bash `cd`, `pushd`, `popd`; PowerShell Set-Location, Push-Location, Pop-Location in
 *  any alias) is consumed and applies to every later command of the line, after ; && || or a newline, as in a real shell (fix round 1); a
 *  subshell's change ends at its `)`, and one ended by `&` or `|` (a background job, a pipeline stage) changes nothing. There is no cwd
 *  across tool calls: a line starts at the repo root (Ruling, Task 10 fix round 1).
 *  A here-document's body (Bash, Monitor: << and <<-, outside an arithmetic (( … ))) is skipped and a PowerShell here-string (@'…'@, @"…"@)
 *  is one word: file content written through them is never read as commands. */
export function tokenize(command: string, tool: ShellTool): ShellSegment[] {
  const ps = tool === 'PowerShell';
  const out: ShellSegment[] = [];
  let argv: string[] = [];
  let redirects: ShellSegment['redirects'] = [];
  let chainCwd: string | null = null;
  const parens: Array<string | null> = [];
  const dirStack: Array<string | null> = [];
  const finish = (sep: Sep): void => {
    if (!ps) while (argv.length > 0 && ASSIGNMENT.test(argv[0] as string)) argv.shift();
    if (ps && argv.length > 0) argv[0] = PS_NAMES.get((argv[0] as string).toLowerCase()) ?? (argv[0] as string);
    const change = redirects.length === 0 ? cwdChange(argv, ps) : null;
    if (change !== null) {
      if (sep !== '&' && sep !== '|') {
        if (change.kind === 'pop') chainCwd = dirStack.length > 0 ? (dirStack.pop() as string | null) : chainCwd;
        else {
          if (change.kind === 'push') dirStack.push(chainCwd);
          chainCwd = compose(chainCwd, change.dir);
        }
      }
    } else if (argv.length > 0 || redirects.length > 0) {
      let gitC: string | null = null;
      if (argv.length > 0 && /^git(?:\.exe)?$/i.test(argv[0] as string)) {
        const kept = [argv[0] as string];
        let k = 1;
        for (; k < argv.length; k++) {
          const a = argv[k] as string;
          if (a === '-C' && k + 1 < argv.length) { gitC = compose(gitC, argv[++k] as string); continue; }
          if (!a.startsWith('-')) break;
          kept.push(a);
          if (GIT_VALUE_OPTS.has(a) && k + 1 < argv.length) kept.push(argv[++k] as string);
        }
        argv = [...kept, ...argv.slice(k)];
      }
      out.push({ argv, redirects, cwd: chainCwd, gitC });
    }
    if (sep === '(') parens.push(chainCwd);
    else if (sep === ')' && parens.length > 0) chainCwd = parens.pop() as string | null;
    argv = [];
    redirects = [];
  };
  for (const t of lex(command, ps)) {
    if (t.kind === 'word') argv.push(t.text);
    else if (t.kind === 'redir') redirects.push({ op: t.op, target: t.target });
    else if (t.kind === 'sep') finish(t.sep);
  }
  finish('end');
  return out;
}

export type ShellHit =
  | { cls: 'git'; verb: string } | { cls: 'formatter'; tool: string } | { cls: 'inplace'; targets: string[] }
  | { cls: 'cowork_cli'; why: 'acting_verb' | 'state_path' | 'ipc_key' } | { cls: 'worktree' };

/** Class (d)'s cowork-CLI token table (CCI-28): one row per acting verb of glossary §15 with the hint the deny names. It admits named
 *  exception rows `{cli, hint}`; Plan 8b adds `{cli: 'view', hint: '/cowork view'}` as an 8b edit with the Plan 5 reviewer. */
export const SHELL_COWORK_CLI: ReadonlyArray<{ cli: string; hint: string }> = Object.freeze(ACTING_VERBS.map((v) => Object.freeze({ cli: v, hint: `/cowork ${v}` })));

/** The command name of argv[0]: the last path component, lower case, without a Windows executable suffix. */
function commandName(a: string): string {
  const s = a.replace(/\\/g, '/');
  return s.slice(s.lastIndexOf('/') + 1).replace(/\.(?:exe|cmd|bat|ps1)$/i, '').toLowerCase();
}

const isOption = (a: string): boolean => a.startsWith('-') && a.length > 1;
const NO_VALUED: ReadonlySet<string> = new Set();
/** The positional words of args; an option named in `valued` (written without `=`) takes the next word as its value, which is skipped. */
const positionals = (args: readonly string[], valued: ReadonlySet<string> = NO_VALUED): string[] => {
  const out: string[] = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k] as string;
    if (!isOption(a)) out.push(a);
    else if (valued.has(a)) k++;
  }
  return out;
};

/** One wrapper per row: the command names that run the rest of argv, and the options of theirs that take the next word as a value. */
const WRAPPERS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['npx', new Set(['-p', '--package', '-c', '--call'])], ['bunx', new Set(['-p', '--package'])],
  ['time', new Set(['-f', '--format', '-o', '--output'])], ['command', NO_VALUED], ['nohup', NO_VALUED], ['exec', new Set(['-a'])],
  ['env', new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string'])],
  ['sudo', new Set(['-u', '--user', '-g', '--group', '-C', '--close-from', '-D', '--chdir', '-h', '--host', '-p', '--prompt', '-r', '--role', '-t', '--type', '-U', '--other-user'])],
  ['nice', new Set(['-n', '--adjustment'])],
]);

/** argv with its runners removed (fix round 1): npx/bunx, `pnpm dlx|exec`, `yarn dlx|exec`, `python -m`, time, command, env (and its VAR=x),
 *  sudo, nice, nohup, exec, each with its own options, any number deep. `python -m black .` classifies as `black .`. */
function unwrap(argv: readonly string[]): string[] {
  let a = [...argv];
  for (let depth = 0; depth < 8 && a.length > 0; depth++) {
    const name = commandName(a[0] as string);
    const valued = WRAPPERS.get(name);
    let k = 1;
    if (valued !== undefined) {
      for (; k < a.length; k++) {
        const w = a[k] as string;
        if (w === '--') { k++; break; }
        if (name === 'env' && ASSIGNMENT.test(w)) continue;
        if (name === 'nice' && /^-\d+$/.test(w)) continue;
        if (!isOption(w)) break;
        if (valued.has(w)) k++;
      }
    } else if ((name === 'pnpm' || name === 'yarn') && (a[1] === 'dlx' || a[1] === 'exec')) {
      k = 2;
    } else if (/^(?:python|python3|py)$/.test(name) && a[1] === '-m' && a.length > 2) {
      k = 2;
    } else {
      break;
    }
    a = a.slice(k);
  }
  return a;
}

/** Class (a): the verb (options before it skipped, with the value of each option of GIT_VALUE_OPTS) and whether it moves HEAD, the index or
 *  the worktree (06 §3.9 table row (a)). */
function gitHit(seg: ShellSegment): ShellHit | null {
  if (seg.argv.length === 0 || commandName(seg.argv[0] as string) !== 'git') return null;
  const args = seg.argv.slice(1);
  let i = 0;
  while (i < args.length && isOption(args[i] as string)) i += GIT_VALUE_OPTS.has(args[i] as string) ? 2 : 1;
  const verb = args[i];
  if (verb === undefined) return null;
  const rest = args.slice(i + 1);
  let deny: boolean;
  switch (verb) {
    case 'stash': deny = rest[0] !== 'list' && rest[0] !== 'show'; break;
    case 'checkout': deny = rest.length > 0; break;
    case 'apply': deny = !rest.includes('--check'); break;
    case 'worktree': deny = rest[0] === 'add'; break;
    case 'update-ref': case 'push': deny = rest.some((a) => a.includes('refs/cowork')); break;
    case 'restore': case 'switch': case 'reset': case 'pull': case 'merge': case 'rebase': case 'cherry-pick': case 'revert': case 'am':
    case 'bisect': case 'commit': case 'clean':
      deny = true; break;
    default: deny = false;
  }
  return deny ? { cls: 'git', verb } : null;
}

/** A positional a formatter treats as more than one named file: `.`, a directory-like name (no extension, a trailing slash) or a glob. */
function repoWide(files: readonly string[]): boolean {
  if (files.length === 0) return true;
  return files.some((p) => {
    const s = p.replace(/\\/g, '/');
    if (s === '.' || s === '..' || s.endsWith('/') || /[*?[]/.test(s)) return true;
    const last = s.slice(s.lastIndexOf('/') + 1);
    return !/\.[^.]+$/.test(last);
  });
}

/** Per formatter, its options that take the next word as a value (fix round 1: `black -l 100 a.py` names one file, not `100` and it). */
const FORMATTER_VALUED: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['black', new Set(['-l', '--line-length', '-t', '--target-version', '--config', '--include', '--exclude', '--extend-exclude', '--force-exclude',
    '--required-version', '--python-cell-magics', '-W', '--workers', '--stdin-filename'])],
  ['ruff', new Set(['--config', '--line-length', '--target-version', '--select', '--ignore', '--extend-select', '--extend-ignore', '--exclude',
    '--extend-exclude', '--output-format', '--stdin-filename', '--cache-dir', '--range'])],
  ['prettier', new Set(['--config', '--ignore-path', '--plugin', '--parser', '--log-level', '--cache-location', '--stdin-filepath'])],
  ['eslint', new Set(['-c', '--config', '--ext', '--rule', '-f', '--format', '-o', '--output-file', '--ignore-pattern', '--parser', '--plugin',
    '--env', '--global', '--max-warnings', '--cache-location', '--resolve-plugins-relative-to', '--rulesdir'])],
  ['clang-format', new Set(['--style', '--assume-filename', '--lines', '--offset', '--length', '--fallback-style'])],
]);

/** Class (b): a repo-wide formatter or fixer run without explicit file arguments (06 §3.9 table row (b)); a check-only run (black/ruff format
 *  --check or --diff, prettier --check, dotnet format --verify-no-changes, clang-format --dry-run or -n) writes nothing and is no hit. */
function formatterHit(seg: ShellSegment): ShellHit | null {
  if (seg.argv.length === 0) return null;
  const tool = commandName(seg.argv[0] as string);
  const args = seg.argv.slice(1);
  const pos = positionals(args, FORMATTER_VALUED.get(tool));
  const has = (...flags: string[]): boolean => args.some((a) => flags.includes(a));
  let wide = false;
  switch (tool) {
    case 'black': wide = !has('--check', '--diff') && repoWide(pos); break;
    case 'ruff': {
      const sub = pos[0];
      const sub1 = sub === 'check' || sub === 'format';
      wide = (has('--fix') || sub === 'format') && !has('--check', '--diff') && repoWide(sub1 ? pos.slice(1) : pos);
      break;
    }
    case 'prettier': wide = has('--write', '-w') && !has('--check', '-c', '--list-different', '-l') && repoWide(pos); break;
    case 'eslint': wide = has('--fix') && repoWide(pos); break;
    case 'dotnet': wide = pos[0] === 'format' && !has('--verify-no-changes'); break;
    case 'gofmt': wide = has('-w') && repoWide(pos); break;
    case 'clang-format': wide = has('-i') && !has('--dry-run', '-n') && repoWide(pos); break;
    default: wide = false;
  }
  return wide ? { cls: 'formatter', tool } : null;
}

const NULL_DEVICES = new Set(['/dev/null', 'nul', '$null']);

/** sed's in-place flag: -i (with an optional suffix, -i.bak) alone or after sed's value-less flags (-ni, -Ei); after -e or -f the rest of the
 *  word is their value, so `-ei` is no in-place flag. */
const SED_INPLACE = /^-[nErsuz]*i/;
/** perl's -i (with an optional backup suffix) alone or after value-less switches (-pi, -lpi, -i.bak); -M…, -I…, -m… carry a value and are no
 *  in-place flag (fix round 1). */
const PERL_INPLACE = /^-[pnaslwTtUWX0-9]*i/;

/** The value parameters of the content cmdlets and the common parameters (any unambiguous prefix of three letters or more, any case); every
 *  other parameter of theirs is a switch (-Append, -Force, -NoNewline, -NoClobber, -PassThru, -WhatIf, -Confirm, -AsByteStream). */
const PS_VALUE_PARAMS = ['value', 'encoding', 'width', 'inputobject', 'stream', 'filter', 'include', 'exclude', 'credential', 'delimiter',
  'erroraction', 'warningaction', 'informationaction', 'errorvariable', 'warningvariable', 'informationvariable', 'outvariable', 'outbuffer',
  'pipelinevariable'];
function psTakesValue(param: string): boolean {
  if (param.includes(':')) return false;   // -Value:x is one word
  const p = param.slice(1).toLowerCase();
  return p.length >= 3 ? PS_VALUE_PARAMS.some((v) => v.startsWith(p)) : PS_VALUE_PARAMS.includes(p);
}

/** Class (c): whether the segment is an in-place writer or carries a redirection (06 §3.9 table row (c)), and its literal targets as typed. */
function writerOf(seg: ShellSegment): { writer: boolean; targets: string[] } {
  const targets: string[] = [];
  let writer = false;
  for (const r of seg.redirects) {
    if (NULL_DEVICES.has(r.target.toLowerCase())) continue;
    writer = true;
    targets.push(r.target);
  }
  if (seg.argv.length === 0) return { writer, targets };
  const name = commandName(seg.argv[0] as string);
  const args = seg.argv.slice(1);
  if (name === 'sed' && args.some((a) => a === '--in-place' || a.startsWith('--in-place=') || SED_INPLACE.test(a))) {
    writer = true;
    let scriptGiven = false;
    const files: string[] = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k] as string;
      if (a === '-e' || a === '-f' || a === '--expression' || a === '--file') { scriptGiven = true; k++; continue; }
      if (!isOption(a)) files.push(a);
    }
    targets.push(...(scriptGiven ? files : files.slice(1)));
  } else if (name === 'perl' && args.some((a) => PERL_INPLACE.test(a))) {
    writer = true;
    let scriptGiven = false;
    const files: string[] = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k] as string;
      if (/^-[a-zA-Z]*e$/.test(a)) { scriptGiven = true; k++; continue; }
      if (!isOption(a)) files.push(a);
    }
    targets.push(...(scriptGiven ? files : files.slice(1)));
  } else if (name === 'tee' || name === 'tee-object') {
    writer = true;
    targets.push(...positionals(args));
  } else if (/^(?:python|python3|py)$/.test(name)) {
    const k = args.indexOf('-c');
    const code = k >= 0 ? args[k + 1] : undefined;
    if (code !== undefined) {
      for (const m of code.matchAll(/open\(\s*(['"])(.+?)\1\s*,\s*(['"])([^'"]*)\3/g)) {
        if (!/[wax+]/.test(m[4] as string)) continue;
        writer = true;
        targets.push(m[2] as string);
      }
    }
  } else if (name === 'set-content' || name === 'add-content' || name === 'out-file' || name === 'clear-content') {
    writer = true;
    let named: string | null = null;
    const pos: string[] = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k] as string;
      const glued = /^-(?:path|filepath|literalpath|pspath|lp):(.+)$/i.exec(a);
      if (glued !== null) { named = glued[1] as string; continue; }
      if (/^-(?:path|filepath|literalpath|pspath|lp)$/i.test(a)) { named = args[k + 1] ?? null; k++; continue; }
      if (isOption(a)) { if (psTakesValue(a)) k++; continue; }   // -Value x, -Encoding utf8 take a value; -Append, -Force, -NoNewline do not
      pos.push(a);
    }
    const t = named ?? pos[0];
    if (t !== undefined) targets.push(t);
  }
  return { writer, targets };
}

const STATE_WRITERS = new Set(['rm', 'del', 'erase', 'rmdir', 'rd', 'remove-item', 'mv', 'move', 'move-item', 'rename-item', 'cp', 'copy', 'copy-item',
  'touch', 'new-item', 'ni', 'set-content', 'add-content', 'out-file', 'clear-content', 'tee', 'tee-object', 'truncate']);
const COPIERS = new Set(['cp', 'copy', 'copy-item']);

const isAbsolute = (p: string): boolean => p.startsWith('/') || /^[A-Za-z]:\//.test(p);

/** POSIX-normalizes `.` and `..` components (a leading `..` past the start is kept). */
function normalizePosix(p: string): string {
  const abs = p.startsWith('/');
  const out: string[] = [];
  for (const c of p.split('/')) {
    if (c === '' || c === '.') continue;
    if (c === '..' && out.length > 0 && out[out.length - 1] !== '..') { out.pop(); continue; }
    out.push(c);
  }
  return (abs ? '/' : '') + out.join('/');
}

interface PathCtx { root: string; gitdir: string; fold: boolean }

/** A token as a path: slashes unified; relative ones resolved against the segment's cd chain and kept relative to the root; an absolute one
 *  under the root made repo-relative; any other absolute one kept absolute. Case is folded on win32 and darwin. */
function resolveToken(token: string, cwd: string | null, pc: PathCtx): string {
  let t = token.replace(/\\/g, '/');
  if (!isAbsolute(t) && cwd !== null) t = `${cwd.replace(/\\/g, '/')}/${t}`;
  t = normalizePosix(t);
  const root = normalizePosix(pc.root.replace(/\\/g, '/'));
  const fold = (s: string): string => (pc.fold ? s.toLowerCase() : s);
  if (isAbsolute(t) && fold(t).startsWith(`${fold(root)}/`)) t = t.slice(root.length + 1);
  return t;
}

/** A path under `<gitdir>/cowork/` in any spelling: relative `.git/cowork/…`, the absolute gitdir, either slash, any case on win32/darwin. */
function isStatePath(token: string, cwd: string | null, pc: PathCtx): boolean {
  const fold = (s: string): string => (pc.fold ? s.toLowerCase() : s);
  const t = fold(resolveToken(token, cwd, pc));
  const git = fold(resolveToken(pc.gitdir, null, pc));
  const dir = `${git}/cowork`;
  return t === dir || t.startsWith(`${dir}/`);
}

/** Class (d): an acting verb after `dist/cli.js` or `cowork`, a cowork state path named with a remover/mover/creator/writer (or a redirection
 *  onto it), any mention of ipc.key (06 §3.9 table row (d)). */
function coworkCliHit(seg: ShellSegment, pc: PathCtx): ShellHit | null {
  const words = [...seg.argv, ...seg.redirects.map((r) => r.target)];
  if (words.some((w) => w.toLowerCase().includes('ipc.key'))) return { cls: 'cowork_cli', why: 'ipc_key' };
  const argv = seg.argv;
  const fold = (s: string): string => (pc.fold ? s.toLowerCase() : s);
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k] as string;
    const resolved = fold(resolveToken(a, seg.cwd, pc));   // `cd dist && node cli.js` names dist/cli.js (fix round 1)
    const cli = resolved === 'dist/cli.js' || resolved.endsWith('/dist/cli.js') || fold(a.replace(/\\/g, '/')).endsWith('dist/cli.js');
    if (!(cli || (k === 0 && commandName(a) === 'cowork'))) continue;
    // The verb is the first positional, or the one after it when that first one follows a `--opt` written without `=` (its value: `--repo x
    // save`); the CLI's own flag table is not consulted, so either candidate being an acting verb is a hit.
    const rest = argv.slice(k + 1);
    const p = rest.findIndex((w) => !isOption(w));
    const candidates = p < 0 ? [] : p > 0 && (rest[p - 1] as string).startsWith('--') && !(rest[p - 1] as string).includes('=')
      ? [rest[p], positionals(rest.slice(p + 1))[0]] : [rest[p]];
    if (candidates.some((v) => v !== undefined && SHELL_COWORK_CLI.some((r) => r.cli === fold(v)))) return { cls: 'cowork_cli', why: 'acting_verb' };
  }
  if (seg.redirects.some((r) => isStatePath(r.target, seg.cwd, pc))) return { cls: 'cowork_cli', why: 'state_path' };
  if (argv.length === 0) return null;
  const name = commandName(argv[0] as string);
  const sedInPlace = name === 'sed' && writerOf(seg).writer;
  if (!STATE_WRITERS.has(name) && !sedInPlace) return null;
  const pos = positionals(argv.slice(1));
  const named = COPIERS.has(name) ? pos.slice(-1) : pos;
  return named.some((p) => isStatePath(p, seg.cwd, pc)) ? { cls: 'cowork_cli', why: 'state_path' } : null;
}

/** Class (e): `claude -w`, `claude --worktree`. */
function worktreeHit(seg: ShellSegment): ShellHit | null {
  if (seg.argv.length === 0 || commandName(seg.argv[0] as string) !== 'claude') return null;
  return seg.argv.slice(1).some((a) => a === '-w' || a === '--worktree' || a.startsWith('--worktree=')) ? { cls: 'worktree' } : null;
}

/** Classes (a)–(e) of 06 §3.9 per segment, in segment order; (c) lists the literal targets, repo-relative where they resolve under the root
 *  (the daemon checks them against the claim view); read-only CLI verbs and `cat .git/cowork/status.json` are no hit. A segment gives at most
 *  one hit: (d), (e), (a), (b), then (c). */
export function classify(segs: readonly ShellSegment[], ctx: { gitdir: string; root: string; dataDir: string; platform: NodeJS.Platform }): ShellHit[] {
  const pc: PathCtx = { root: ctx.root, gitdir: ctx.gitdir, fold: ctx.platform === 'win32' || ctx.platform === 'darwin' };
  const out: ShellHit[] = [];
  for (const s of segs) {
    const seg: ShellSegment = { ...s, argv: unwrap(s.argv) };
    const hit = coworkCliHit(seg, pc) ?? worktreeHit(seg) ?? gitHit(seg) ?? formatterHit(seg);
    if (hit !== null) { out.push(hit); continue; }
    const w = writerOf(seg);
    if (w.targets.length > 0) out.push({ cls: 'inplace', targets: w.targets.map((t) => resolveToken(t, seg.cwd, pc)) });
  }
  return out;
}

/** 06 §3.9 last paragraph: class (b), or any class (c) writer or redirection whatever its target (the wake-turn rule, R5-05). */
export function writesFiles(segs: readonly ShellSegment[]): boolean {
  return segs.some((s0) => {
    const s: ShellSegment = { ...s0, argv: unwrap(s0.argv) };
    return formatterHit(s) !== null || writerOf(s).writer;
  });
}
