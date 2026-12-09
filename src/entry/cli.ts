// Entry point for dist/cli.js (glossary §6). `view …` runs the read-only viewer verb (12-visualizer §3.2, Plan 8a Task 11);
// `since …` the catch-up summary (10-product §3.9a, F04-a); `done` and `resolve <id> --publish|--discard|--park|--restore` send the human-only
// acting request to the daemon (R5-13, Plan 5 Task 15; the mode from 8a's outputMode, A15-6); `--version` prints the version; start, stop,
// status and help are the v0.1.0-preview verbs (src/cli/verbs.ts). Without arguments it prints nothing on stdout: the help on stderr in a
// terminal or a slash command, nothing at all in pipe mode.
import { homedir } from 'node:os';
import { linuxProcWalker, noProcWalker, parseActingArgv, runActingCli } from '../claude/client/cliClient.js';
import { realCoworkEnv } from '../cli/realEnv.js';
import { runCowork } from '../cli/verbs.js';
import { realClock } from '../ports/clock.js';
import { realFs, realRootProbe } from '../ports/fs.js';
import { realIpc } from '../ports/ipc.js';
import { realRandom } from '../ports/random.js';
import { realWinAcl } from '../sec/winAcl.js';
import { runSince } from '../since/cli.js';
import { PLUGIN_VERSION } from '../version.js';
import { outputMode, realCliEnv, runView } from '../viz/cli/view.js';

const argv = process.argv.slice(2);
if (argv[0] === 'view') {
  process.exitCode = await runView(argv.slice(1), realCliEnv());
} else if (argv[0] === 'since') {
  process.exitCode = await runSince(argv.slice(1), realCliEnv());
} else if (argv.includes('--version')) {
  process.stdout.write(`commonhold cli ${PLUGIN_VERSION}\n`);
} else if (parseActingArgv(argv) !== null) {
  const env = process.env;
  process.exitCode = await runActingCli({
    argv, mode: outputMode(process.stdout.isTTY === true, process.env), isTTYin: process.stdin.isTTY === true, env, cwd: process.cwd(),
    home: homedir(), ppid: process.ppid, probe: realRootProbe, procs: process.platform === 'linux' ? linuxProcWalker(realFs) : noProcWalker,
    deps: { fs: realFs, ipc: realIpc, clock: realClock, random: realRandom, platform: process.platform, uid: process.getuid?.() ?? null, acl: realWinAcl, env },
    out: (s) => { process.stdout.write(s); }, err: (s) => { process.stderr.write(s); },
  });
} else {
  process.exitCode = await runCowork(argv, realCoworkEnv());
}
