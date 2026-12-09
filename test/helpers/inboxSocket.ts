// test/helpers/inboxSocket.ts — Plan 5 Task 14: a minimal stub inbox socket (real node:net) for InboxPoster tests. Modes: 'open' (keeps every
// connection open), {close_after: ms} (closes each connection ms after it opens), 'none' (no listener at the path). Records every received
// line in order; optionally writes bytes back after the second line (the post must never read them). Task 17's inboxStub.ts builds on it.
import { createServer, type Server, type Socket } from 'node:net';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';

export type InboxMode = 'open' | { close_after: number } | 'none';
export interface InboxSocket { readonly path: string; lines(): string[]; close(): Promise<void>; }

export function inboxPath(): string {
  const id = randomBytes(6).toString('hex');
  return process.platform === 'win32' ? `\\\\.\\pipe\\cowork-inbox-test-${id}` : join(tmpdir(), `cw-inbox-${id}.sock`);
}

export async function inboxSocket(mode: InboxMode, o?: { writeBack?: Buffer }): Promise<InboxSocket> {
  const path = inboxPath();
  const lines: string[] = [];
  if (mode === 'none') return { path, lines: () => [...lines], close: async () => undefined };
  const conns = new Set<Socket>();
  const server: Server = createServer((s) => {
    conns.add(s);
    s.on('close', () => conns.delete(s));
    s.on('error', () => undefined);
    let buf = '';
    let n = 0;
    s.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        lines.push(buf.slice(0, i));
        buf = buf.slice(i + 1);
        n++;
        if (n === 2 && o?.writeBack !== undefined) s.write(o.writeBack);
      }
    });
    if (typeof mode === 'object') setTimeout(() => s.destroy(), mode.close_after).unref();
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(path, () => resolve()); });
  return {
    path,
    lines: () => [...lines],
    close: async () => {
      for (const s of conns) s.destroy();
      await new Promise<void>((r) => server.close(() => r()));
      if (process.platform !== 'win32') rmSync(path, { force: true });
    },
  };
}
