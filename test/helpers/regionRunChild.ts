// A child process of test/integration/regionRuntimeStart.test.ts (Plan 4 Task 16, R4-78): it binds the PRODUCTION
// region pool (productionRegionDeps over a real build in <distDir>) and runs runDaemon on one clone —
//   refuse <distDir> <repo>    a dist whose grammars lack tree-sitter-c_sharp.wasm: the start refuses START_REGION_RUNTIME
//                              before any thread is spawned (loadRegionRuntime throws inside the factory)
//   run <distDir> <repo>       a full run stopped right after its start (the stop handler is what SIGINT calls): the
//                              drain closes the pool exactly once
// One JSON line on stdout. Returning from the top level with a live worker thread would keep the process alive, so the
// parent's "the child exited on its own" is the check that no thread remains. Test code only: git is never mocked.
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { runDaemon, type DaemonArgs, type DaemonIo, type DaemonRegionDeps } from '../../src/daemon/run.js';
import { productionRegionDeps } from '../../src/engine/regionDeps.js';
import { realFs } from '../../src/ports/fs.js';

const [mode, distDir, repo] = process.argv.slice(2);

function args(r: string): DaemonArgs {
  return { cmd: 'run', repo: r, branch: 'main', publish: null, name: 'Tester', remote: null, confirm: null, id: null, verb: null, dataDir: null, pluginRoot: null, spawned: false };
}

/** The daemon's environment: this process's, without proxies and ssh overrides (as daemon.cli.test.ts builds it). */
function daemonEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of Object.keys(env)) if (/^(https?_proxy|all_proxy|no_proxy|git_ssh_command|git_ssh|git_ssh_variant)$/i.test(k)) delete env[k];
  return env;
}

/** A DaemonIo recording every line; in the run mode the registered stop handler (SIGINT's) fires once the start line is printed. */
function io(lines: string[], stopOnStart: boolean): DaemonIo {
  let stop: (() => void) | null = null;
  return {
    out: (l) => {
      lines.push(l);
      if (stopOnStart && l.startsWith('started ')) stop?.();
    },
    err: (l) => lines.push(l),
    onStop: (cb) => {
      stop = cb;
    },
  };
}

if ((mode !== 'refuse' && mode !== 'run') || distDir === undefined || repo === undefined) {
  throw new Error(`usage: regionRunChild.ts refuse|run <distDir> <repo> (got ${process.argv.slice(2).join(' ')})`);
}
const lines: string[] = [];
let calls = 0;
let closes = 0;
let avail: string[] = [];
const factory: DaemonRegionDeps = async (o) => {
  calls += 1;
  const d = await productionRegionDeps({ ...o, fs: realFs, distDir });
  avail = [...d.workers.availability().values()];
  const close = d.workers.close.bind(d.workers);
  return {
    ...d,
    workers: {
      run: d.workers.run.bind(d.workers),
      availability: d.workers.availability.bind(d.workers),
      close: async () => {
        closes += 1;
        await close();
      },
    },
  };
};
const code = await runDaemon(args(realpathSync.native(repo)), daemonEnv(), io(lines, mode === 'run'), { regionDeps: factory });
process.stdout.write(`${JSON.stringify({ case: mode, code, calls, closes, avail, lines })}\n`);
