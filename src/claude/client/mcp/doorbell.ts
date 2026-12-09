// src/claude/client/mcp/doorbell.ts — CCI-49, SEC-24, INV-TOKEN: the one file that names the messaging token (lint L-TOKEN, which scans src/**,
// test/** and tools/**). Plan 5 Task 2 created it with TOKEN_ENV only (A2-3); Task 14 adds Doorbell, the token's only reader.
import type { InboxPoster, PostResult } from '../../../ports/inbox.js';

/** A2-3: the only spelling of the name in the repository (09 test 22); the lint rule and every test that plants a canary token compose the name
 *  from this constant (env[TOKEN_ENV]). */
export const TOKEN_ENV = 'CLAUDE_CODE_MESSAGING_TOKEN' as const;

/** The session's own inbox socket (glossary §25 F3); hooks hash it for seat_key, the token stays here. */
const SOCKET_ENV = 'CLAUDE_CODE_MESSAGING_SOCKET';

/** 06 §3.16.4–§3.16.5 (R2-H15, R2-H16): reads the socket and the token once, in the constructor, from the MCP server's own environment, into this
 *  object's private memory only — never sent over IPC, never written. post() is called only with the text of a daemon `ring` frame. */
export class Doorbell {
  readonly messagingPresent: boolean;
  readonly #socket: string | null;
  readonly #token: string | null;
  readonly #inbox: InboxPoster;

  constructor(env: Readonly<Record<string, string | undefined>>, inbox: InboxPoster) {
    const socket = env[SOCKET_ENV];
    const token = env[TOKEN_ENV];
    this.#socket = typeof socket === 'string' && socket !== '' ? socket : null;
    this.#token = typeof token === 'string' ? token : null;
    this.messagingPresent = this.#socket !== null;
    this.#inbox = inbox;
  }

  /** Posts only text a daemon `ring` frame carried; text beginning with '/' → 'error', nothing posted (06 #38); only to its own session's socket;
   *  no socket or no token → 'error'. */
  post(text: string): Promise<PostResult> {
    if (text.startsWith('/') || this.#socket === null || this.#token === null) return Promise.resolve('error');
    return this.#inbox.post(this.#socket, this.#token, text);
  }
}
