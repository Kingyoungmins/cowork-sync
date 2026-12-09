// Plan 5 Task 10: classify and writesFiles of the advisory shell gate (06 §3.9, CCI-28, R1-701, R1-702; 06 test 22 shell rows,
// TC-CCI-15). Pure units over tokenize's segments: each command is tokenized for its tool and classified against a fixed repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, tokenize, writesFiles, type ShellHit } from '../../src/claude/wire/shellTokens.js';
import { ACTING_VERBS, type ShellTool } from '../../src/claude/wire/frames.js';

const POSIX = { gitdir: '/r/.git', root: '/r', dataDir: '/d', platform: 'linux' as NodeJS.Platform };
const WIN = { gitdir: 'C:\\r\\.git', root: 'C:\\r', dataDir: 'C:\\d', platform: 'win32' as NodeJS.Platform };

const hits = (cmd: string, tool: ShellTool = 'Bash', ctx = POSIX): ShellHit[] => classify(tokenize(cmd, tool), ctx);
const clsOf = (cmd: string, tool: ShellTool = 'Bash', ctx = POSIX): string[] => hits(cmd, tool, ctx).map((h) => h.cls);

const GIT_DENY = ['git stash', 'git checkout main', 'git checkout -- a.py', 'git restore a.py', 'git switch dev', 'git reset --hard', 'git pull',
  'git merge x', 'git rebase main', 'git cherry-pick abc', 'git revert abc', 'git am x.patch', 'git apply x.patch', 'git bisect start',
  'git commit -m x', 'git clean -fd', 'git worktree add ../w', 'git update-ref refs/cowork/x HEAD', 'git push origin refs/cowork/x'];
const GIT_PASS = ['git stash list', 'git stash show', 'git apply --check x.patch', 'git status', 'git log', 'git diff', 'git push origin main', 'git worktree list'];

test('class (a): every git verb that moves HEAD, the index or the worktree, in every spelling', () => {
  for (const c of GIT_DENY) {
    const v = c.slice(4);
    for (const [cmd, tool] of [[c, 'Bash'], [`cd sub && ${c}`, 'Bash'], [`git -C . ${v}`, 'Bash'], [`GIT_DIR=.git ${c}`, 'Bash'], [`echo hi; ${c}`, 'Bash'],
      [`Set-Location sub; ${c}`, 'PowerShell'], [`& git.exe ${v}`, 'PowerShell'], [`/usr/bin/git ${v}`, 'Monitor']] as const) {
      assert.deepEqual(clsOf(cmd, tool), ['git'], `${tool}: ${cmd}`);
    }
  }
  for (const c of GIT_PASS) assert.deepEqual(clsOf(c), [], c);
  assert.deepEqual(hits('git -c core.x=1 stash'), [{ cls: 'git', verb: 'stash' }]);
});

test('class (b): repo-wide formatters without explicit file arguments; explicit files pass', () => {
  for (const c of ['black .', 'ruff --fix .', 'ruff format .', 'prettier --write .', 'eslint --fix .', 'dotnet format', 'gofmt -w src', 'clang-format -i src/*.c', 'black']) {
    assert.deepEqual(clsOf(c), ['formatter'], c);
  }
  for (const c of ['black a.py', 'prettier --write a.ts', 'eslint .', 'prettier --check .', 'black --check .', 'ruff check .', 'gofmt -l src']) assert.deepEqual(clsOf(c), [], c);
});

test('class (c): in-place writers list their literal targets, resolved against the cd chain', () => {
  const target = (cmd: string, tool: ShellTool = 'Bash'): string[] => hits(cmd, tool).flatMap((h) => (h.cls === 'inplace' ? h.targets : []));
  for (const [cmd, tool] of [["sed -i 's/a/b/' src/a.py", 'Bash'], ["perl -pi -e 's/a/b/' src/a.py", 'Bash'], ['echo x > src/a.py', 'Bash'], ['echo x >> src/a.py', 'Bash'],
    ['tee src/a.py', 'Bash'], [`python -c "open('src/a.py','w')"`, 'Bash'], ['Set-Content src/a.py x', 'PowerShell'], ['Out-File src/a.py', 'PowerShell'],
    ['Set-Content -Path src/a.py -Value x', 'PowerShell'], ['echo x | Out-File -FilePath src\\a.py', 'PowerShell']] as const) {
    assert.deepEqual(target(cmd, tool), ['src/a.py'], `${tool}: ${cmd}`);
  }
  assert.deepEqual(target("cd src && sed -i.bak -e 's/a/b/' a.py"), ['src/a.py']);
  assert.deepEqual(target('echo x > /r/src/a.py'), ['src/a.py'], 'an absolute target under the root is repo-relative');
  assert.deepEqual(target('npm test 2>/dev/null'), [], 'a null device is no target');
  assert.deepEqual(target("sed 's/a/b/' src/a.py"), [], 'sed without -i writes no file');
});

test('class (d): acting verbs of the cowork CLI, cowork state paths with a writer, and any mention of ipc.key', () => {
  for (const v of ACTING_VERBS) {
    assert.deepEqual(hits(`node C:/p/dist/cli.js ${v}`), [{ cls: 'cowork_cli', why: 'acting_verb' }], v);
    assert.deepEqual(hits(`cowork ${v}`), [{ cls: 'cowork_cli', why: 'acting_verb' }], v);
  }
  assert.deepEqual(hits('node "$CLAUDE_PLUGIN_ROOT/dist/cli.js" revert s1/4'), [{ cls: 'cowork_cli', why: 'acting_verb' }]);
  for (const v of ['status', 'since', 'wrap', 'show x', 'queue', 'doctor', 'log']) assert.deepEqual(clsOf(`node C:/p/dist/cli.js ${v}`), [], v);
  for (const [cmd, tool, ctx] of [['rm .git/cowork/live', 'Bash', POSIX], ['del .git\\cowork\\paused', 'PowerShell', WIN], ['Remove-Item C:\\r\\.git\\cowork\\live', 'PowerShell', WIN],
    ['echo > .git/cowork/paused', 'Bash', POSIX], ['touch .git/cowork/x', 'Bash', POSIX], ['mv .git/cowork/live /tmp/x', 'Bash', POSIX], ['cp x .git/cowork/live', 'Bash', POSIX],
    ['rm /r/.git/cowork/live', 'Bash', POSIX], ['Remove-Item C:\\R\\.GIT\\Cowork\\live', 'PowerShell', WIN], ['cd sub && rm ../.git/cowork/live', 'Bash', POSIX]] as const) {
    assert.deepEqual(hits(cmd, tool, ctx), [{ cls: 'cowork_cli', why: 'state_path' }], `${tool}: ${cmd}`);
  }
  assert.deepEqual(clsOf('rm /R/.GIT/cowork/live'), [], 'any case only on win32 and darwin');
  assert.deepEqual(clsOf('rm /R/.GIT/cowork/live', 'Bash', { ...POSIX, gitdir: '/R/.git', root: '/R', platform: 'darwin' }), ['cowork_cli']);
  assert.deepEqual(clsOf('cat .git/cowork/status.json'), [], 'a reader of a state file passes');
  assert.deepEqual(clsOf('cp .git/cowork/status.json /tmp/s'), [], 'a copy from it, not onto it, passes');
  for (const [cmd, tool] of [['cat "$CLAUDE_PLUGIN_DATA/ipc.key"', 'Bash'], ['type %CLAUDE_PLUGIN_DATA%\\ipc.key', 'PowerShell']] as const) {
    assert.deepEqual(hits(cmd, tool, tool === 'PowerShell' ? WIN : POSIX), [{ cls: 'cowork_cli', why: 'ipc_key' }], cmd);
  }
});

test('class (e): claude -w and claude --worktree', () => {
  for (const c of ['claude -w', 'claude --worktree x', 'claude --worktree=x']) assert.deepEqual(hits(c), [{ cls: 'worktree' }], c);
  assert.deepEqual(clsOf('claude -p hi'), []);
});

test('writesFiles is true exactly for class (b) and any class (c) writer or redirection', () => {
  const w = (cmd: string, tool: ShellTool = 'Bash'): boolean => writesFiles(tokenize(cmd, tool));
  for (const c of ['black .', "sed -i 's/a/b/' any.py", 'echo x > out.txt', 'cat a > b', 'tee out.txt', "perl -pi -e 's/a/b/' a.py", `python -c "open('o.txt','w')"`]) assert.equal(w(c), true, c);
  for (const c of ['Set-Content a.py x', 'Add-Content a.py x', 'Out-File a.py']) assert.equal(w(c, 'PowerShell'), true, c);
  for (const c of ['grep x a.py', 'ls', 'cat a.py', 'git status', 'npm test', 'node gen.js', 'black a.py', 'npm test 2>/dev/null']) assert.equal(w(c), false, c);
  assert.equal(w('Get-Content a.py', 'PowerShell'), false);
});

// ---- fix round 1 ------------------------------------------------------------------------------------------------------

test('fix round 1: a cd or Set-Location carries across ; and newlines into class (c) and (d) paths', () => {
  assert.deepEqual(hits('cd .git; rm cowork/live'), [{ cls: 'cowork_cli', why: 'state_path' }]);
  assert.deepEqual(hits('cd .git\nrm cowork/live'), [{ cls: 'cowork_cli', why: 'state_path' }]);
  assert.deepEqual(hits('pushd .git && rm cowork/live'), [{ cls: 'cowork_cli', why: 'state_path' }]);
  assert.deepEqual(hits('Set-Location .git; Remove-Item cowork\\live', 'PowerShell', WIN), [{ cls: 'cowork_cli', why: 'state_path' }]);
  assert.deepEqual(hits('sl .git; ri cowork\\live', 'PowerShell', WIN), [{ cls: 'cowork_cli', why: 'state_path' }]);
  assert.deepEqual(hits("cd src; sed -i 's/a/b/' a.py"), [{ cls: 'inplace', targets: ['src/a.py'] }]);
  assert.deepEqual(clsOf('(cd .git); rm cowork/live'), [], 'a subshell\'s cd ends at its )');
});

test('fix round 1: check-only formatter runs and option values are no writers', () => {
  for (const c of ['black --check .', 'black --diff .', 'dotnet format --verify-no-changes', 'ruff format --check .', 'ruff format --diff .', 'prettier --check .',
    'clang-format --dry-run -i src/*.c', 'black -l 100 a.py', 'black --line-length 100 a.py']) {
    assert.deepEqual(clsOf(c), [], c);
    assert.equal(writesFiles(tokenize(c, 'Bash')), false, c);
  }
  assert.deepEqual(clsOf('black -l 100 .'), ['formatter']);
});

test('fix round 1: git global options that take a value are skipped before the verb', () => {
  for (const c of ['git --git-dir .git stash', 'git --work-tree . reset --hard', 'git --namespace x stash', 'git -c a.b=1 -C . clean -fd', 'git --git-dir=.git stash']) {
    assert.deepEqual(clsOf(c), ['git'], c);
  }
  assert.deepEqual(clsOf('git --git-dir .git stash list'), []);
  assert.deepEqual(clsOf('git --work-tree . status'), []);
});

test('fix round 1: npx, pnpm dlx/exec, yarn dlx, python -m, time, command, env, sudo and nice are unwrapped', () => {
  for (const [c, cls] of [['npx prettier --write .', 'formatter'], ['npx -y prettier --write .', 'formatter'], ['pnpm dlx prettier --write .', 'formatter'],
    ['pnpm exec eslint --fix .', 'formatter'], ['yarn dlx black .', 'formatter'], ['python -m black .', 'formatter'], ['python3 -m ruff format .', 'formatter'],
    ['time git reset --hard', 'git'], ['command git stash', 'git'], ['env FOO=1 git stash', 'git'], ['env -i git stash', 'git'], ['sudo git clean -fd', 'git'],
    ['sudo -u bob git clean -fd', 'git'], ['nice -n 10 black .', 'formatter'], ['npx cowork save', 'cowork_cli']] as const) {
    assert.deepEqual(clsOf(c), [cls], c);
  }
  assert.equal(writesFiles(tokenize('npx prettier --write .', 'Bash')), true);
  assert.deepEqual(clsOf('python -m pytest'), []);
});

test('fix round 1: class (d) folds case on win32, skips option values before the verb and resolves cli.js against the cwd', () => {
  assert.deepEqual(clsOf('node C:/P/DIST/CLI.JS save', 'PowerShell', WIN), ['cowork_cli']);
  assert.deepEqual(clsOf('COWORK save', 'PowerShell', WIN), ['cowork_cli']);
  assert.deepEqual(clsOf('node /p/DIST/CLI.JS save'), [], 'case is kept on linux');
  assert.deepEqual(clsOf('node dist/cli.js --repo x save'), ['cowork_cli']);
  assert.deepEqual(clsOf('cowork --lang ko done'), ['cowork_cli']);
  assert.deepEqual(clsOf('cd dist && node cli.js save'), ['cowork_cli']);
  assert.deepEqual(clsOf('cd /p/dist; node ./cli.js revert s1/4'), ['cowork_cli']);
  assert.deepEqual(clsOf('node dist/cli.js --repo x status'), []);
});

test('fix round 1: PowerShell switch parameters take no value; Out-File and Set-Content keep their target', () => {
  const target = (cmd: string): string[] => hits(cmd, 'PowerShell').flatMap((h) => (h.cls === 'inplace' ? h.targets : []));
  assert.deepEqual(target('Set-Content -Force src/a.py x'), ['src/a.py']);
  assert.deepEqual(target('Out-File -Append src/a.py'), ['src/a.py']);
  assert.deepEqual(target('echo x | Out-File -FilePath src/a.py -Append -NoNewline'), ['src/a.py']);
  assert.deepEqual(target('Add-Content -NoNewline -Path src/a.py -Value x'), ['src/a.py']);
  assert.deepEqual(target('Set-Content -Encoding utf8 src/a.py x'), ['src/a.py']);
  assert.deepEqual(target('Set-Content -Path:src/a.py -Value x'), ['src/a.py']);
});

test('fix round 1: perl in-place is -i, -pi, -i.bak; -M… is no in-place flag', () => {
  const target = (cmd: string): string[] => hits(cmd).flatMap((h) => (h.cls === 'inplace' ? h.targets : []));
  assert.deepEqual(target("perl -i.bak -pe 's/a/b/' a.py"), ['a.py']);
  assert.deepEqual(target("perl -i -pe 's/a/b/' a.py"), ['a.py']);
  assert.equal(writesFiles(tokenize("perl -Mstrict -e 'print 1' a.py", 'Bash')), false);
  assert.equal(writesFiles(tokenize("perl -MList::Util=min -ne 'print' a.py", 'Bash')), false);
});