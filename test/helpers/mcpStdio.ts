// test/helpers/mcpStdio.ts — Plan 5 Task 14: runMcpServer on PassThrough stdio with a JSON-RPC client (requests by id, notifications kept).
import { PassThrough } from 'node:stream';
import { runMcpServer, type McpDeps, type McpEnv } from '../../src/claude/client/mcp/server.js';

export interface McpStdio {
  rpc(method: string, params?: unknown): Promise<Record<string, unknown>>;
  notify(method: string, params?: unknown): void;
  notifications(): string[];
  /** Ends stdin (EOF); `done` resolves when runMcpServer does. */
  eof(): void;
  done: Promise<void>;
}

export function mcpStdio(env: McpEnv, deps: McpDeps): McpStdio {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const waiters = new Map<number, (m: Record<string, unknown>) => void>();
  const notes: string[] = [];
  let buf = '';
  stdout.on('data', (d: Buffer) => {
    buf += d.toString('utf8');
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const m = JSON.parse(buf.slice(0, i)) as Record<string, unknown>;
      buf = buf.slice(i + 1);
      if (typeof m['id'] === 'number' && waiters.has(m['id'])) { waiters.get(m['id'])!(m); waiters.delete(m['id']); } else if (typeof m['method'] === 'string') notes.push(m['method']);
    }
  });
  const done = runMcpServer({ stdin, stdout }, env, deps);
  let id = 0;
  return {
    rpc: (method, params) => new Promise((resolve) => {
      const n = ++id;
      waiters.set(n, resolve);
      stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, ...(params === undefined ? {} : { params }) })}\n`);
    }),
    notify: (method, params) => { stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) })}\n`); },
    notifications: () => [...notes],
    eof: () => { stdin.end(); },
    done,
  };
}

export const toolNames = (r: Record<string, unknown>): string[] =>
  ((r['result'] as { tools: Array<{ name: string }> }).tools).map((t) => t.name);
export const callResult = (r: Record<string, unknown>): { content: Array<{ type: string; text: string }>; structuredContent: Record<string, unknown>; isError: boolean } =>
  r['result'] as never;
