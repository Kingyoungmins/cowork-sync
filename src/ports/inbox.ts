// src/ports/inbox.ts — 11 §3.2 InboxPoster seam; used only by dist/mcp.js (Task 14; L-TOKEN: no daemon module loads it).
// 06 §3.16.5, glossary §25 F1 (MEASURED spike 02): auth line first, then exactly one user line with no session_id; the host never answers
// in band, so nothing is read back — the post only observes whether the connection is closed within DOORBELL_OBSERVE_MS.
import { createConnection } from 'node:net';
import { realClock, type Clock } from './clock.js';

export type PostResult = 'sent' | 'refused' | 'error';
/** 06 §3.16.5: connect to the socket, write {"type":"auth","token":T} first, then exactly one {"type":"user","message":{"role":"user","content":text}}
 *  line with no session_id, observe 100 ms on the caller's monotonic clock: still open → sent; closed → refused; connect/write failure → error. */
export interface InboxPoster { post(socket: string, token: string, text: string): Promise<PostResult>; }

/** 06 §3.16.5's observation window (C.DOORBELL_OBSERVE_MS; repeated here because src/ports imports no claude module). */
const OBSERVE_MS = 100;

/** R5-64: the M45 site — frame 'message' writes {"type":"message",…} instead of the user line; only src/entry/mcp.ts selects it, in a test build
 *  under COWORK_TEST_MUTANT=M45 (behind __COWORK_TEST_BUILD__, A4-11's pattern). Contract addition (A14-7): `clock` (default realClock) is the
 *  caller's monotonic clock the 100 ms observation is measured on (INV-CLOCK); the window is waited on that clock's sleep. */
export function createInbox(o: { frame: 'user' | 'message'; clock?: Clock }): InboxPoster {
  const clock = o.clock ?? realClock;
  return {
    post: (socket: string, token: string, text: string): Promise<PostResult> => new Promise<PostResult>((resolve) => {
      let settled = false;
      let connected = false;
      let closed = false;
      const sock = createConnection(socket);
      const finish = (r: PostResult): void => {
        if (settled) return;
        settled = true;
        sock.destroy();
        resolve(r);
      };
      sock.on('data', () => { /* the host never answers in band: bytes are dropped, never parsed */ });
      sock.on('error', () => { if (connected) closed = true; finish(connected ? 'refused' : 'error'); });
      sock.on('close', () => { closed = true; if (connected) finish('refused'); else finish('error'); });
      sock.on('end', () => { closed = true; finish('refused'); });
      sock.on('connect', () => {
        connected = true;
        const second = o.frame === 'user'
          ? { type: 'user', message: { role: 'user', content: text } }
          : { type: 'message', message: { role: 'user', content: text } };
        sock.write(`${JSON.stringify({ type: 'auth', token })}\n`);
        sock.write(`${JSON.stringify(second)}\n`, (err) => {
          if (err) { finish('error'); return; }
          const start = clock.monoMs();
          void (async () => {
            for (let left = OBSERVE_MS; left > 0 && !closed && !settled; left = start + OBSERVE_MS - clock.monoMs()) await clock.sleep(left);
            finish(closed ? 'refused' : 'sent');
          })();
        });
      });
    }),
  };
}

export const realInbox: InboxPoster = createInbox({ frame: 'user' });
