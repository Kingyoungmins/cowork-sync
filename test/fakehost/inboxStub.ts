// test/fakehost/inboxStub.ts — Plan 5 Task 17 (A17-5; 11 §3.2 InboxPoster row, glossary §25 F1, F2; R2-L1, R1-954): the Inbox stub
// with the measured host wire behaviour, on top of test/helpers/inboxSocket.ts's socket path rule.
//
// Wire: a connection must start with {"type":"auth","token":T} (T = the stub's token); a missing or wrong auth line closes the
// connection ≈ 2 ms after it. After the auth line, every {"type":"user","message":{"role":"user","content":<string>}} line is accepted;
// any other frame ({"type":"message",…}, plain text, a user frame without string content) is dropped silently. The stub never writes a
// byte back (bytesWritten() counts every write on its side; it stays 0).
//
// Modes: accept (deliver each accepted line), withhold (accept and hold: withheld() lists them, nothing is delivered), refuse (close the
// connection 5 ms after the user line, within the poster's 100 ms observation, and deliver nothing) and refuse_burst (deliver one
// accepted line, then refuse every line that arrives within burstMs — default 2,000 ms of real time — of the last delivered one).
//
// Delivery: `deliver(text)` gets the raw text; FakeHost binds it to HostTurns.inject, which fires UserPromptSubmit the way the host
// does — mid-turn: after the current tool result, in the same turn (same prompt_id); idle: a new turn with a new prompt_id.
//
// Contract additions (A17-5): the options take the expected `token` (minted when absent, readable as `.token`); `ready` resolves when the
// socket listens; `bytesWritten()`, `withheld()`, `lines()` and `setMode()` are test readers/controls.
import { createServer, type Server, type Socket } from 'node:net';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { inboxPath } from '../helpers/inboxSocket.js';

export type InboxStubMode = 'accept' | 'withhold' | 'refuse' | 'refuse_burst';

/** ≈ 2 ms (glossary §25 F2): the close after a missing or wrong auth line. */
const BAD_AUTH_CLOSE_MS = 2;
/** refuse: the close after the user line, well inside the poster's 100 ms observation. */
const REFUSE_CLOSE_MS = 5;

export class InboxStub {
  readonly socketPath: string;
  readonly token: string;
  readonly ready: Promise<void>;
  private mode: InboxStubMode;
  private readonly deliver: (text: string) => Promise<void>;
  private readonly burstMs: number;
  private readonly server: Server;
  private readonly conns = new Set<Socket>();
  private readonly held: string[] = [];
  private readonly seen: string[] = [];
  private written = 0;
  private lastDelivered: number | null = null;

  constructor(o: { mode: InboxStubMode; deliver: (text: string) => Promise<void>; token?: string; burstMs?: number }) {
    this.mode = o.mode;
    this.deliver = o.deliver;
    this.token = o.token ?? randomBytes(16).toString('hex');
    this.burstMs = o.burstMs ?? 2_000;
    this.socketPath = inboxPath();
    this.server = createServer((s) => { this.serve(s); });
    this.ready = new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.socketPath, () => resolve());
    });
  }

  setMode(mode: InboxStubMode): void { this.mode = mode; }
  /** Bytes the stub wrote on any connection (always 0: the host never answers in band). */
  bytesWritten(): number { return this.written; }
  /** The texts withheld in withhold mode, in arrival order. */
  withheld(): string[] { return [...this.held]; }
  /** Every line received, in order (raw, without the newline). */
  lines(): string[] { return [...this.seen]; }

  async close(): Promise<void> {
    for (const s of this.conns) s.destroy();
    await new Promise<void>((r) => this.server.close(() => r()));
    if (process.platform !== 'win32') rmSync(this.socketPath, { force: true });
  }

  private serve(s: Socket): void {
    this.conns.add(s);
    const write = s.write.bind(s);
    // Count (never expected) writes on our side of the connection.
    s.write = ((...args: Parameters<Socket['write']>): boolean => {
      const chunk = args[0];
      this.written += typeof chunk === 'string' ? Buffer.byteLength(chunk) : (chunk as Uint8Array).length;
      return write(...args);
    }) as Socket['write'];
    s.on('close', () => this.conns.delete(s));
    s.on('error', () => undefined);
    let buf = '';
    let authed = false;
    let closing = false;
    const closeIn = (ms: number): void => {
      if (closing) return;
      closing = true;
      setTimeout(() => s.destroy(), ms);
    };
    s.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        this.seen.push(line);
        if (closing) continue;
        const frame = parse(line);
        if (!authed) {
          if (frame?.['type'] === 'auth' && frame['token'] === this.token) authed = true;
          else closeIn(BAD_AUTH_CLOSE_MS);
          continue;
        }
        const text = userText(frame);
        if (text === null) continue;   // any other frame is dropped silently
        this.accept(text, closeIn);
      }
    });
  }

  private accept(text: string, closeIn: (ms: number) => void): void {
    switch (this.mode) {
      case 'withhold':
        this.held.push(text);
        return;
      case 'refuse':
        closeIn(REFUSE_CLOSE_MS);
        return;
      case 'refuse_burst': {
        const now = performance.now();
        if (this.lastDelivered !== null && now - this.lastDelivered < this.burstMs) {
          closeIn(REFUSE_CLOSE_MS);
          return;
        }
        this.lastDelivered = now;
        void this.deliver(text).catch(() => undefined);
        return;
      }
      case 'accept':
        void this.deliver(text).catch(() => undefined);
    }
  }
}

function parse(line: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(line);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function userText(f: Record<string, unknown> | null): string | null {
  if (f === null || f['type'] !== 'user') return null;
  const m = f['message'];
  if (typeof m !== 'object' || m === null) return null;
  const msg = m as Record<string, unknown>;
  return msg['role'] === 'user' && typeof msg['content'] === 'string' ? msg['content'] : null;
}

/** One UserPromptSubmit the host model fired for an injected text. */
export interface FiredPrompt { prompt_id: string; prompt: string; midTurn: boolean; }

/**
 * The host's turn model for injected prompts (11 §3.2 InboxPoster row): idle → a new turn with a new prompt_id; mid-turn outside a tool
 * call → at once, in the same turn; inside a tool call → queued and fired after the current tool result (toolEnd), in the same turn.
 */
export class HostTurns {
  private current: string | null = null;
  private inTool = false;
  private queued: string[] = [];

  constructor(private readonly fire: (p: FiredPrompt) => Promise<void>, private readonly newPromptId: () => string) {}

  state(): 'idle' | 'mid_turn' { return this.current === null ? 'idle' : 'mid_turn'; }
  promptId(): string | null { return this.current; }

  /** A typed prompt starts a turn; returns its prompt_id. */
  beginTurn(_prompt: string): string {
    this.current = this.newPromptId();
    return this.current;
  }

  endTurn(): void {
    this.current = null;
    this.inTool = false;
  }

  toolStart(): void { this.inTool = true; }

  /** The current tool result is in: every text injected during the call is fired now, in the same turn. */
  async toolEnd(): Promise<void> {
    this.inTool = false;
    const q = this.queued;
    this.queued = [];
    for (const t of q) await this.fire({ prompt_id: this.current as string, prompt: t, midTurn: true });
  }

  async inject(text: string): Promise<void> {
    if (this.current === null) {
      const id = this.beginTurn(text);
      await this.fire({ prompt_id: id, prompt: text, midTurn: false });
      return;
    }
    if (this.inTool) {
      this.queued.push(text);
      return;
    }
    await this.fire({ prompt_id: this.current, prompt: text, midTurn: true });
  }
}
