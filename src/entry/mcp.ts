// Entry point for dist/mcp.js (glossary §6): the session's stdio MCP server (06 §3.16.2; Plan 5 Task 14). `--version` prints the version;
// otherwise runMcpServer serves stdin/stdout until stdin ends (with an empty stdin that is at once: the no-argument run stays a no-op, exit 0).
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inboxFor, runMcpServer } from '../claude/client/mcp/server.js';
import { realClock } from '../ports/clock.js';
import { realFs, realWatchOrNone } from '../ports/fs.js';
import { realIpc } from '../ports/ipc.js';
import { realRandom } from '../ports/random.js';
import { realWinAcl } from '../sec/winAcl.js';
import { PLUGIN_VERSION } from '../version.js';

if (process.argv.slice(2).includes('--version')) {
  process.stdout.write(`commonhold mcp ${PLUGIN_VERSION}\n`);
} else {
  const env = process.env;
  const pluginRoot = env['CLAUDE_PLUGIN_ROOT'] || dirname(dirname(fileURLToPath(import.meta.url)));
  void runMcpServer({ stdin: process.stdin, stdout: process.stdout },
    { env, ppid: process.ppid, cwd: process.cwd(), pluginRoot, home: homedir(), platform: process.platform },
    {
      fs: realFs, ipc: realIpc, clock: realClock, random: realRandom,
      inbox: inboxFor(env),   // R5-64: realInbox; the M45 poster only in a test build with mutant M45 switched on
      // A14-1: Task 9's realWatch (A9-2, src/ports/fs.ts); a marker that cannot be watched leaves the 30 s re-check alone.
      watch: realWatchOrNone,
      acl: realWinAcl, uid: process.getuid?.() ?? null,
    }).then(() => process.exit(0), () => process.exit(0));
}
