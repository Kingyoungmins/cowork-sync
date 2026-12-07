// src/entry/core.ts
import { pathToFileURL } from "node:url";

// src/version.ts
var PLUGIN_VERSION = "0.2.0-preview";

// src/claude/client/hookCore.ts
import { createHash as createHash3 } from "node:crypto";
import { join as join5, posix as posix6, win32 as win325 } from "node:path";

// src/claude/wire/constants.ts
function deepFreeze(o) {
  for (const v of Object.values(o)) if (typeof v === "object" && v !== null) deepFreeze(v);
  return Object.freeze(o);
}
var C = deepFreeze({
  LOADER_DEADLINE_MS: 1500,
  LOADER_DEADLINE_SESSION_START_MS: 3e3,
  SUSPECT_DEADLINE_MAX_MS: 7e3,
  // 06 §3.4.4, CCI-10
  SUSPECT_EXTEND_WITHIN_MS: 100,
  SUSPECT_FETCH_WAIT_MS: 5e3,
  // CCI-17
  HOOK_TIMEOUT_S: 10,
  SESSION_END_TIMEOUT_S: 2,
  RETRY_SPACING_MS: 50,
  // glossary §13, 09 §3.11
  GATE_DAEMON_P95_MS: 15,
  GATE_E2E_P95_MS: 100,
  NONLIVE_E2E_P95_MS: 80,
  EVENT_LOOP_BLOCK_MS: 20,
  WRITER_GATE_WAIT_MS: 250,
  // CCI-12, §26.2 item 4
  CONFIRM_P95_MS: 250,
  CAPTURE_BOUND_MS: 150,
  CANDIDATE_BOUND_MS: 150,
  EDIT_CHECK_MAX_MS: 500,
  // CCI-25, CCI-36, CCI-56
  INFLIGHT_BACKSTOP_MS: 12e4,
  READ_LEASE_MS: 12e4,
  READ_LEASE_RENEWALS: 3,
  READ_LEASE_HARD_CAP_MS: 3e5,
  TXN_CAP_MS: 12e4,
  FORMATTER_GRACE_MS: 3e3,
  TXN_DIRTY_STAT_BOUND_MS: 20,
  // CCI-20…CCI-22, 06 §3.8.3
  PREIMAGE_CAP_BYTES: 67108864,
  DENY_PRERECORD_FSYNC_MS: 5,
  SHRINK_SECOND_READ_MS: 300,
  // CCI-18, CCI-55, W2
  ATTRIB_RANGE_SLACK_LINES: 20,
  READ_REPLACED_WINDOW_MS: 2e3,
  REPEAT_DENY_ESCALATE_AT: 3,
  OFFLINE_NOTICE_AGAIN_MS: 6e5,
  EXPIRED_LEASES_DOCTOR_PER_SEAT_HOUR: 5,
  DEGRADED_SET_WINDOW_MS: 18e5,
  DEGRADED_SILENCE_MS: 6e4,
  DEGRADED_RECOVERY_PAIRS: 3,
  // CCI-34
  NOHOOKS_WINDOW_MS: 1e4,
  NOHOOKS_UNMATCHED: 3,
  NOHOOKS_UNMATCHED_WINDOW_MS: 6e5,
  // CCI-35
  MCP_PAIRING_MS: 3e3,
  MCP_HEARTBEAT_MS: 15e3,
  SEAT_HEARTBEAT_VALID_MS: 45e3,
  CLAUDE_PID_CHECK_MS: 5e3,
  MCP_EXIT_AFTER_EOF_MS: 1e3,
  PLUGIN_CHECK_MS: 3e4,
  DIED_WITH_HOST_WINDOW_MS: 5e3,
  HUMAN_LEASE_MS: 36e5,
  HUMAN_LEASE_MAX_MIN: 480,
  PENDING_WAKE_EXPIRY_MS: 6e4,
  WAKE_QUIET_BEFORE_POST_MS: 6e4,
  RING_RESULT_WAIT_MS: 5e3,
  DOORBELL_OBSERVE_MS: 100,
  EVIDENCE_MAX_AGE_MS: 6e4,
  CLI_EVIDENCE_WAIT_MS: 3e3,
  GRANT_MAX_AGE_MS: 6e4,
  // SEC-25, R5-14
  READSET_APPLY_SPACING_MS: 12e4,
  MID_TURN_TRAFFIC_MS: 6e4,
  IDLE_CLOSE_MS: 6e5,
  NUDGE_AFTER_MS: 3e5,
  SEAT_HOUR_MS: 36e5,
  INJECTED_CHARS_PER_SEAT_HOUR: 2e4,
  REMINDERS_PER_SEAT_HOUR: 15,
  REMINDER_CHARS_PER_SEAT_HOUR: 2e4,
  CLAIM_AHEAD_SHARE_CHARS: 5e3,
  CLAIMS_AHEAD_MAIN_THREAD_MS: 5,
  // CCI-46, CCI-61, CCI-62
  STATUS_THROTTLE_MS: 3e4,
  SHOW_THROTTLE_MS: 3e4,
  RETURN_GAP_MS: 18e5,
  RECAP_RANGE_CAP_HEIGHTS: 5e3,
  FRAME_MAX_BYTES: 1048576,
  FLOW_MAX_ENTRIES: 2e3,
  HANDSHAKE_NONCE_BYTES: 16,
  IPC_KEY_BYTES: 32,
  HANDSHAKE_FAIL_NOTIFY_AT: 5,
  HANDSHAKE_FAIL_WINDOW_MS: 6e4,
  SECURITY_NOTIFY_SPACING_MS: 18e5,
  SOCKET_PATH_MAX_BYTES: 100,
  LOADER_MAX_LINES: 150,
  ANCESTRY_MAX_LEVELS: 16,
  CC_FLOOR: "2.1.270",
  NODE_FLOOR_MAJOR: 20,
  CAPS: {
    // 06 §3.14.1, glossary §19, §29.6
    START: 2500,
    RULES: 1e3,
    DIGEST: 1500,
    UPS_DELTA: 1500,
    UPS_SYSTEM: 1050,
    T1: 1050,
    DENY: 800,
    T1R: 300,
    G2G3: 800,
    POST_EVENT: 1e3,
    POST_SLOT: 600,
    K2: 1e3,
    STOP: 1200,
    DOORBELL: 1500,
    TOOL: 400,
    SHOW: 8e3,
    NOTE: 280,
    T_SINCE: 300,
    PREVIEW: 2e3,
    SCHEMA_LIVE: 3e3,
    SCHEMA_NONLIVE: 400,
    F05_CLAUSE_RESERVE: 80,
    STATUS_NOT_SHARED: 50,
    SHOW_IDS: 20
  }
});

// src/claude/wire/ndjson.ts
var FrameTooLarge = class extends Error {
};
var MAX_DEPTH = 64;
function isPlainObject(v) {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}
function write(v, out, open, depth) {
  if (v === null) {
    out.push("null");
    return;
  }
  switch (typeof v) {
    case "boolean":
      out.push(v ? "true" : "false");
      return;
    case "number":
      if (!Number.isFinite(v)) throw new TypeError(`canonicalJsonLine: non-finite number ${String(v)}`);
      out.push(JSON.stringify(v));
      return;
    case "string":
      out.push(JSON.stringify(v));
      return;
    case "object":
      break;
    default:
      throw new TypeError(`canonicalJsonLine: ${typeof v} is not JSON`);
  }
  const o = v;
  if (depth > MAX_DEPTH) throw new TypeError(`canonicalJsonLine: nesting deeper than ${MAX_DEPTH}`);
  if (open.has(o)) throw new TypeError("canonicalJsonLine: cyclic value");
  open.add(o);
  if (Array.isArray(o)) {
    const arr = o;
    out.push("[");
    for (let i = 0; i < arr.length; i++) {
      if (!(i in arr)) throw new TypeError(`canonicalJsonLine: sparse array hole at index ${i}`);
      if (i > 0) out.push(",");
      write(arr[i], out, open, depth + 1);
    }
    out.push("]");
  } else {
    if (!isPlainObject(o)) throw new TypeError("canonicalJsonLine: not a plain object");
    const rec = o;
    const keys = Object.keys(rec).filter((k) => rec[k] !== void 0).sort();
    out.push("{");
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (i > 0) out.push(",");
      out.push(JSON.stringify(k), ":");
      write(rec[k], out, open, depth + 1);
    }
    out.push("}");
  }
  open.delete(o);
}
function canonicalJsonLine(v) {
  const out = [];
  write(v, out, /* @__PURE__ */ new Set(), 1);
  return out.join("");
}
function encodeFrame(f) {
  return Buffer.from(canonicalJsonLine(f) + "\n", "utf8");
}
var LineReader = class {
  parts = [];
  size = 0;
  push(chunk) {
    const lines = [];
    let start = 0;
    for (let nl = chunk.indexOf(10, start); nl >= 0; nl = chunk.indexOf(10, start)) {
      const piece = chunk.subarray(start, nl);
      this.check(piece.length);
      lines.push((this.size === 0 ? piece : Buffer.concat([...this.parts, piece], this.size + piece.length)).toString("utf8"));
      this.parts = [];
      this.size = 0;
      start = nl + 1;
    }
    const rest = chunk.subarray(start);
    this.check(rest.length);
    if (rest.length > 0) {
      this.parts.push(Buffer.from(rest));
      this.size += rest.length;
    }
    return lines;
  }
  check(more) {
    if (this.size + more > C.FRAME_MAX_BYTES) throw new FrameTooLarge(`frame over ${C.FRAME_MAX_BYTES} bytes`);
  }
};

// src/claude/wire/frames.ts
var HOOK_EVENTS = Object.freeze([
  "SessionStart",
  "UserPromptSubmit",
  "UserPromptExpansion",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PostToolBatch",
  "Stop",
  "StopFailure",
  "SubagentStart",
  "SubagentStop",
  "SessionEnd",
  "PermissionDenied",
  "Notification"
]);
var HOOK_REGISTRATIONS = Object.freeze([
  { event: "SessionStart", matcher: "startup|resume|clear|compact|fork", timeout: 10 },
  { event: "UserPromptSubmit", matcher: null, timeout: 10 },
  { event: "UserPromptExpansion", matcher: "cowork|cowork-sync:cowork", timeout: 10 },
  { event: "PreToolUse", matcher: "^(Edit|Write|MultiEdit|NotebookEdit)$", timeout: 10 },
  { event: "PreToolUse", matcher: "^(Bash|PowerShell|Monitor)$", timeout: 10 },
  { event: "PreToolUse", matcher: "^(Agent|EnterWorktree)$", timeout: 10 },
  { event: "PostToolUse", matcher: ".*", timeout: 10 },
  { event: "PostToolUseFailure", matcher: ".*", timeout: 10 },
  { event: "PostToolBatch", matcher: null, timeout: 10 },
  { event: "Stop", matcher: null, timeout: 10 },
  { event: "StopFailure", matcher: null, timeout: 10 },
  { event: "SubagentStart", matcher: null, timeout: 10 },
  { event: "SubagentStop", matcher: null, timeout: 10 },
  { event: "SessionEnd", matcher: null, timeout: 2 },
  { event: "PermissionDenied", matcher: ".*", timeout: 10 },
  { event: "Notification", matcher: "idle_prompt|permission_prompt", timeout: 10 }
].map((r) => Object.freeze(r)));
var HOOK_PROTO = 1;
var ACTING_VERBS = Object.freeze([
  "start",
  "stop",
  "pause",
  "resume",
  "save",
  "done",
  "resolve",
  "review",
  "revert",
  "release",
  "recover",
  "uninstall"
]);
var READ_ONLY_GRANT_VERBS = Object.freeze(["since"]);

// src/claude/wire/schema.ts
var isRecord = (v) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
var own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function obj(required2, optional = {}) {
  return (v) => {
    if (!isRecord(v)) return false;
    for (const k of Object.keys(v)) if (!own(required2, k) && !own(optional, k)) return false;
    for (const [k, check] of Object.entries(required2)) if (!own(v, k) || !check(v[k])) return false;
    for (const [k, check] of Object.entries(optional)) if (own(v, k) && !check(v[k])) return false;
    return true;
  };
}
var lit = (...values) => (v) => values.includes(v);
var str = (v) => typeof v === "string";
var bool = (v) => typeof v === "boolean";
var int = (v) => Number.isSafeInteger(v);
var nonNegInt = (v) => Number.isSafeInteger(v) && v >= 0;
var nonNegNum = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
var re = (r) => (v) => typeof v === "string" && r.test(v);
var nullable = (c) => (v) => v === null || c(v);
var arrOf = (c, max = Infinity) => (v) => Array.isArray(v) && v.length <= max && v.every((x, i) => i in v && c(x));
var recordOf = (c) => (v) => isRecord(v) && Object.values(v).every(c);
var and = (...cs) => (v) => cs.every((c) => c(v));
function wireJsonAt(v, depth) {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (depth > MAX_DEPTH) return false;
  if (Array.isArray(v)) return v.every((x, i) => i in v && wireJsonAt(x, depth + 1));
  return isRecord(v) && Object.values(v).every((x) => wireJsonAt(x, depth + 1));
}
var wireJson = (v) => wireJsonAt(v, 1);
var params = recordOf((x) => x === null || typeof x === "string" || typeof x === "number" && Number.isFinite(x));
var HEX64 = re(/^[0-9a-f]{64}$/);
var SEAT_KEY = re(/^(?:[0-9a-f]{64}|[1-9][0-9]{0,9})$/);
var SEAT_ID = re(/^[0-9a-f]{32}$/);
var NONCE = re(/^cws-[0-9a-f]{16}$/);
var B64 = (bytes) => re(new RegExp(`^[A-Za-z0-9+/]{${4 * Math.floor(bytes / 3)}}${["", "[A-Za-z0-9+/]{2}==", "[A-Za-z0-9+/]{3}="][bytes % 3]}$`));
var NONCE_B64 = B64(C.HANDSHAKE_NONCE_BYTES);
var MAC_B64 = B64(32);
var PATH_TEXT = (v) => typeof v === "string" && v.length > 0 && !v.includes(String.fromCharCode(0));
var REPO_PATH = and(PATH_TEXT, (v) => !v.includes("\\") && !v.startsWith("/"));
var MODE = lit("tty", "pipe", "slash");
var EDIT_TOOL = lit("Edit", "Write", "MultiEdit", "NotebookEdit");
var SHELL_TOOL = lit("Bash", "PowerShell", "Monitor");
var TOOL_NAME = lit("cowork_status", "cowork_show", "cowork_request", "cowork_respond", "cowork_note", "cowork_release", "cowork_checkpoint", "cowork_resolve");
var HOOK_EVENT = lit(
  "SessionStart",
  "UserPromptSubmit",
  "UserPromptExpansion",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PostToolBatch",
  "PermissionDenied",
  "Stop",
  "StopFailure",
  "SubagentStart",
  "SubagentStop",
  "SessionEnd",
  "Notification"
);
var PLUGIN_SEMVER = re(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
var HEADER = obj({
  seat_key: SEAT_KEY,
  claude_pid: nonNegInt,
  session_id: str,
  prompt_id: nullable(str),
  agent_id: nullable(str),
  agent_type: nullable(str),
  permission_mode: str,
  repo_root: str,
  plugin_version: PLUGIN_SEMVER,
  hook_proto: nonNegInt
});
var EDIT_INPUT = obj({}, {
  old_string: str,
  new_string: str,
  replace_all: bool,
  content: str,
  edits: arrOf(obj({ old_string: str, new_string: str }, { replace_all: bool })),
  notebook: obj({}, { cell_id: str, new_source: str, cell_type: str, edit_mode: str })
});
var READ_INFO = obj({ offset: nullable(nonNegInt), limit: nullable(nonNegInt), full: bool, enoent: bool, size: nullable(nonNegInt) });
var EVIDENCE = obj({ seat_key: SEAT_KEY, prompt_id: str, verb: str, args_sha256: HEX64, mono_ns: re(/^(?:0|[1-9][0-9]*)$/), used: lit(false) });
var POLICY_HIT = obj({ setting: str, file: str, scope: lit("managed", "user", "project", "local"), value: str });
var PAYLOADS = {
  SessionStart: [obj({
    event: str,
    source: lit("startup", "resume", "clear", "compact", "fork"),
    transcript_path: nullable(str),
    messaging_present: bool,
    static_policy_hits: arrOf(POLICY_HIT)
  })],
  UserPromptSubmit: [obj({ event: str, nonces: arrOf(NONCE) })],
  UserPromptExpansion: [obj({
    event: str,
    command_name: lit("cowork", "cowork-sync:cowork"),
    verb: str,
    command_source: nullable(str),
    args_sha256: HEX64,
    nonces: arrOf(NONCE),
    evidence: nullable(EVIDENCE)
  })],
  PreToolUse: [
    obj({ event: str, gating: lit("edit"), tool_name: EDIT_TOOL, tool_use_id: str, path: REPO_PATH, tool_input: EDIT_INPUT }),
    obj({ event: str, gating: lit("shell"), tool_name: SHELL_TOOL, tool_use_id: str, command: str, run_in_background: bool })
  ],
  PostToolUse: [obj({
    event: str,
    tool_name: str,
    tool_use_id: str,
    path: nullable(REPO_PATH),
    read: nullable(READ_INFO),
    exit_status: nullable(int),
    command: nullable(str)
  })],
  PostToolUseFailure: [obj({ event: str, tool_name: str, tool_use_id: str, command: nullable(str) })],
  PermissionDenied: [obj({ event: str, tool_name: str, tool_use_id: str, command: nullable(str) })],
  PostToolBatch: [obj({ event: str, tool_use_ids: arrOf(str) })],
  Stop: [obj({ event: str, stop_hook_active: bool, background_tasks_running: nonNegInt, ids_in_last_message: nullable(arrOf(str)) })],
  SubagentStop: [obj({ event: str, stop_hook_active: bool, background_tasks_running: nonNegInt, ids_in_last_message: nullable(arrOf(str)) })],
  StopFailure: [obj({ event: str, reason: nullable(str) })],
  SessionEnd: [obj({ event: str, reason: nullable(str) })],
  SubagentStart: [obj({ event: str, agent_id: str, agent_type: nullable(str), cwd: str })],
  Notification: [obj({ event: str, type: lit("idle_prompt", "permission_prompt") })]
};
var HOOK = (v) => {
  if (!obj({ t: str, event: HOOK_EVENT, h: HEADER, payload: isRecord })(v)) return false;
  const f = v;
  return f.payload["event"] === f.event && (PAYLOADS[f.event] ?? []).some((c) => c(f.payload));
};
var callerFields = (verbOk) => ({ mode: MODE, tty: bool, ancestry_has_claude: bool, verb: verbOk, args_sha256: HEX64 });
var LAST_CHECK = obj(
  { cs: str, edit_n: nonNegInt, kind: str, more: nonNegInt },
  { check: nonNegInt, path: str, line: nonNegInt, skip: str, last_code: str, last_params: params }
);
var FLOW_ENTRY = obj({ path: str, dir: lit("out", "in"), stage: str, code: str, params });
var SINCE_MARKS = obj({ seen_h: nullable(nonNegInt), return_h: nullable(nonNegInt), run_h: nullable(nonNegInt) });
var registry = /* @__PURE__ */ new Map();
var keyOf = (phase, dir, t) => `${phase} ${dir} ${t}`;
function builtIn(phase, dir, t, required2, optional = {}) {
  registry.set(keyOf(phase, dir, t), obj({ t: lit(t), ...required2 }, optional));
}
builtIn("handshake", "c2s", "hello", { v: lit(1), n1: NONCE_B64 });
builtIn("handshake", "c2s", "cli", { p: MAC_B64 });
builtIn("handshake", "s2c", "srv", { n2: NONCE_B64, p: MAC_B64 });
registry.set(keyOf("session", "c2s", "hook"), HOOK);
builtIn("session", "c2s", "printed", { batch_id: str });
builtIn("session", "c2s", "hello", {
  seat_id: SEAT_ID,
  seat_key: SEAT_KEY,
  claude_pid: nonNegInt,
  cc_version: nullable(str),
  plugin_version: PLUGIN_SEMVER,
  hook_proto: nonNegInt,
  messaging_present: bool
});
builtIn("session", "c2s", "heartbeat", {});
builtIn("session", "c2s", "seat_end", {});
builtIn("session", "c2s", "ring_result", { nonce: NONCE, result: lit("sent", "refused", "error") });
builtIn("session", "c2s", "tool", { call_id: str, name: TOOL_NAME, args: wireJson });
builtIn("session", "c2s", "acting", { params: wireJson, ...callerFields(lit(...ACTING_VERBS)) });
builtIn("session", "c2s", "flow", { selector: (v) => obj({ all: lit(true), detail: lit("section", "flow") })(v) || obj({ path: PATH_TEXT })(v) });
builtIn("session", "c2s", "wrap", {});
builtIn("session", "c2s", "since_query", {});
builtIn("session", "c2s", "since_ran", { to: nonNegInt, ...callerFields(lit(...READ_ONLY_GRANT_VERBS)) });
builtIn("session", "c2s", "slash_shown", { seat_key: SEAT_KEY, chars: nonNegInt });
builtIn("session", "s2c", "reply", {
  batch_id: str,
  decision: lit("deny", "block", "context", "none"),
  text: str,
  system: nullable(str),
  events: arrOf(str),
  cursor: nonNegInt
});
builtIn("session", "s2c", "extend", { deadline_ms: (v) => Number.isSafeInteger(v) && v >= 1 && v <= C.SUSPECT_DEADLINE_MAX_MS });
builtIn("session", "s2c", "ring", { event_ids: arrOf(str), text: (v) => typeof v === "string" && v.length <= C.CAPS.DOORBELL, nonce: NONCE });
builtIn("session", "s2c", "tool_result", { call_id: str, text: str, structured: wireJson });
builtIn("session", "s2c", "acting_result", { ok: bool, code: str, params }, { data: wireJson });
builtIn("session", "s2c", "flow_result", {
  tip_height: nonNegInt,
  fetched_age_ms: nullable(nonNegNum),
  entries: arrOf(FLOW_ENTRY, C.FLOW_MAX_ENTRIES),
  omitted: nonNegInt,
  last_check: nullable(arrOf(LAST_CHECK)),
  last_withheld: bool
});
builtIn("session", "s2c", "wrap_result", { rows: wireJson, last_check: arrOf(LAST_CHECK) });
builtIn("session", "s2c", "since_result", {
  marks: nullable(SINCE_MARKS),
  records: arrOf(obj({ id: str, paths: arrOf(str), state: str, offer: str })),
  labels: recordOf(str)
});
builtIn("session", "s2c", "refused", { code: str });
function validateFrame(phase, dir, v) {
  if (!isRecord(v) || !own(v, "t") || typeof v["t"] !== "string") return null;
  const check = registry.get(keyOf(phase, dir, v["t"]));
  return check !== void 0 && check(v) ? v : null;
}

// src/sec/endpoint.ts
import { createHmac } from "node:crypto";
import { posix } from "node:path";
var SOCKET_PATH_MAX_BYTES = 100;
var SOCK_NAME = `${"0".repeat(24)}.sock`;
var S_IFMT = 61440;
var S_IFDIR = 16384;
function endpointName(key2, endpointRoot2, platform, socketDir2) {
  const k = createHmac("sha256", key2).update(Buffer.from(`endpoint:${endpointRoot2}`, "utf8")).digest();
  if (platform === "win32") return `\\\\.\\pipe\\cowork-${k.subarray(0, 16).toString("hex")}`;
  if (socketDir2 === null) throw new TypeError("endpointName: a POSIX endpoint needs its socket directory");
  return posix.join(socketDir2, `${k.subarray(0, 12).toString("hex")}.sock`);
}
async function socketDir(env, uid, fs, sockName) {
  const refuse = { ok: false, code: "SEC_REFUSE_SOCKET_PATH" };
  const xdg = env["XDG_RUNTIME_DIR"];
  const candidates = [];
  if (xdg !== void 0 && xdg !== "" && xdg.startsWith("/")) candidates.push([xdg, posix.join(xdg, "cowork-sync")]);
  candidates.push(["/tmp", `/tmp/cws-${uid}`]);
  for (const [parent, dir] of candidates) {
    if (Buffer.byteLength(posix.join(dir, sockName), "utf8") > SOCKET_PATH_MAX_BYTES) continue;
    const up = await fs.stat(parent).catch(() => null);
    if (up === null || !up.isDirectory) continue;
    try {
      await fs.mkdirp(dir, 448);
    } catch {
    }
    const s = await fs.lstat(dir).catch(() => null);
    const ok2 = s !== null && s.isDirectory && !s.isSymbolicLink && s.uid === uid && (s.mode & S_IFMT) === S_IFDIR && (s.mode & 511) === 448;
    return ok2 ? { ok: true, dir } : refuse;
  }
  return refuse;
}

// src/sec/handshake.ts
import { createHmac as createHmac2, timingSafeEqual } from "node:crypto";

// src/ports/clock.ts
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
var realClock = {
  monoMs: () => performance.now(),
  wallMs: () => Date.now(),
  sleep: async (ms) => {
    await delay(Math.max(0, ms));
  }
};
function machineMonoMs() {
  return Number(process.hrtime.bigint() / 1000n) / 1e3;
}

// src/sec/handshake.ts
var NONCE_BYTES = 16;
var MAX_FRAME_BYTES = 1048576;
var MAC_BYTES = 32;
var HandshakeFailed = class extends Error {
  code = "SEC_IPC_HANDSHAKE_FAILED";
  constructor() {
    super("SEC_IPC_HANDSHAKE_FAILED");
  }
};
Object.defineProperty(HandshakeFailed.prototype, "name", { value: "HandshakeFailed" });
function proof(key2, label, a, b, endpoint) {
  return createHmac2("sha256", key2).update(Buffer.from(label, "utf8")).update(a).update(b).update(Buffer.from(endpoint, "utf8")).digest();
}
function exactB64(v, n) {
  if (typeof v !== "string") return null;
  const b = Buffer.from(v, "base64");
  return b.length === n && b.toString("base64") === v ? b : null;
}
function shaped(line, t, keys) {
  let v;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v;
  const own5 = Object.keys(o);
  if (own5.length !== keys.length || !keys.every((k) => own5.includes(k)) || o["t"] !== t) return null;
  return o;
}
var handshakeLine = (o) => Buffer.from(`${JSON.stringify(o)}
`, "utf8");
function session(c, codec, dir) {
  let frameCb = null;
  const queued = [];
  const closeCbs = [];
  let isClosed = false;
  let dead = false;
  const abort = () => {
    if (dead) return;
    dead = true;
    queued.length = 0;
    c.destroy();
  };
  const conn = Object.freeze({
    send(f) {
      if (dead) return;
      const b = codec.encode(f);
      const size = b.length > 0 && b[b.length - 1] === 10 ? b.length - 1 : b.length;
      if (size > MAX_FRAME_BYTES) throw new RangeError("SecureConn.send: a frame over 1 MiB");
      c.write(b);
    },
    onFrame(cb) {
      frameCb = cb;
      for (const f of queued.splice(0)) cb(f);
    },
    onClose(cb) {
      if (isClosed) queueMicrotask(cb);
      else closeCbs.push(cb);
    },
    close() {
      if (dead) return;
      dead = true;
      c.end();
    }
  });
  return {
    conn,
    line(l) {
      if (dead) return;
      let v;
      try {
        v = JSON.parse(l);
      } catch {
        abort();
        return;
      }
      const f = codec.validate(dir, v);
      if (f === null) {
        abort();
        return;
      }
      if (frameCb === null) queued.push(f);
      else frameCb(f);
    },
    abort,
    closed() {
      if (isClosed) return;
      isClosed = true;
      dead = true;
      for (const cb of closeCbs.splice(0)) cb();
    }
  };
}
function clientHandshake(c, key2, endpoint, random, timeoutMs, codec, o) {
  const clock = o?.clock ?? realClock;
  return new Promise((resolve, reject) => {
    const reader = codec.reader();
    const n1 = Buffer.from(random.bytes(NONCE_BYTES));
    let phase = "srv";
    let sess = null;
    const report = (why) => {
      try {
        o?.onFail?.(why);
      } catch {
      }
    };
    const fail2 = (why) => {
      if (phase !== "srv") return;
      phase = "failed";
      report(why);
      c.destroy();
      reject(new HandshakeFailed());
    };
    c.onClose(() => {
      if (phase === "srv") {
        phase = "failed";
        report("closed");
        reject(new HandshakeFailed());
      }
      sess?.closed();
    });
    c.onData((chunk) => {
      if (phase === "failed") return;
      let lines;
      try {
        lines = reader.push(chunk);
      } catch {
        if (sess !== null) sess.abort();
        else fail2("shape");
        return;
      }
      for (const l of lines) {
        if (sess !== null) {
          sess.line(l);
          continue;
        }
        const srv = shaped(l, "srv", ["t", "n2", "p"]);
        const n2 = srv === null ? null : exactB64(srv["n2"], NONCE_BYTES);
        const p = n2 === null ? null : exactB64(srv?.["p"], MAC_BYTES);
        if (n2 === null || p === null) {
          fail2("shape");
          return;
        }
        if (!timingSafeEqual(p, proof(key2, "srv", n1, n2, endpoint))) {
          fail2("mac");
          return;
        }
        c.write(handshakeLine({ t: "cli", p: proof(key2, "cli", n2, n1, endpoint).toString("base64") }));
        phase = "session";
        sess = session(c, codec, "s2c");
        resolve(sess.conn);
      }
    });
    c.write(handshakeLine({ t: "hello", v: 1, n1: n1.toString("base64") }));
    void clock.sleep(timeoutMs).then(() => fail2("timeout"));
  });
}

// src/sec/ipcKey.ts
import { posix as posix2, win32 } from "node:path";

// src/ports/fs.ts
import { lstatSync, promises as fsp, readFileSync, realpathSync } from "node:fs";
function errnoCode(e) {
  const c = typeof e === "object" && e !== null ? e.code : void 0;
  return typeof c === "string" ? c : void 0;
}
function hasCode(e, code) {
  return typeof e === "object" && e !== null && e.code === code;
}
function byCodeUnit(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
var realFs = {
  // One open + whole-file read + close. On Windows libuv opens with share-all
  // (read|write|delete), so an editor's save is never blocked by a held handle
  // beyond this single call (glossary §26.1 W1, W3).
  async readFile(p) {
    return fsp.readFile(p);
  },
  async writeFile(p, data) {
    if (!Buffer.isBuffer(data)) {
      throw new TypeError(`Fs.writeFile requires a Buffer (got ${typeof data}) for ${p}`);
    }
    await fsp.writeFile(p, data);
  },
  async rename(from, to) {
    await fsp.rename(from, to);
  },
  async link(existing, newPath) {
    await fsp.link(existing, newPath);
  },
  async unlink(p) {
    await fsp.unlink(p);
  },
  async stat(p) {
    try {
      const s = await fsp.stat(p);
      return { size: s.size, mtimeMs: s.mtimeMs, isFile: s.isFile(), isDirectory: s.isDirectory() };
    } catch (e) {
      if (hasCode(e, "ENOENT")) return null;
      throw e;
    }
  },
  async mkdirp(p, mode) {
    await fsp.mkdir(p, mode === void 0 ? { recursive: true } : { recursive: true, mode });
  },
  async lstat(p) {
    try {
      const s = await fsp.lstat(p, { bigint: true });
      return {
        size: Number(s.size),
        mtimeNs: s.mtimeNs,
        ino: s.ino,
        dev: s.dev,
        mode: Number(s.mode),
        isFile: s.isFile(),
        isDirectory: s.isDirectory(),
        isSymbolicLink: s.isSymbolicLink(),
        uid: Number(s.uid),
        ctimeNs: s.ctimeNs
      };
    } catch (e) {
      if (hasCode(e, "ENOENT") || hasCode(e, "ENOTDIR")) return null;
      throw e;
    }
  },
  async writeFileExclusive(p, data, mode) {
    if (!Buffer.isBuffer(data)) {
      throw new TypeError(`Fs.writeFileExclusive requires a Buffer (got ${typeof data}) for ${p}`);
    }
    const h = await fsp.open(p, "wx", mode);
    try {
      await h.writeFile(data);
      await h.sync();
    } finally {
      await h.close();
    }
  },
  async rmdir(p) {
    await fsp.rmdir(p);
  },
  async appendFile(p, data) {
    if (!Buffer.isBuffer(data)) {
      throw new TypeError(`Fs.appendFile requires a Buffer (got ${typeof data}) for ${p}`);
    }
    await fsp.appendFile(p, data);
  },
  async realpath(p) {
    return fsp.realpath(p);
  },
  async freeBytes(dir) {
    try {
      const s = await fsp.statfs(dir);
      return Number(s.bavail) * Number(s.bsize);
    } catch (e) {
      if (typeof e === "object" && e !== null && e.code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM") {
        return null;
      }
      throw e;
    }
  },
  async chmod(p, mode) {
    await fsp.chmod(p, mode);
  },
  async readdir(p) {
    const names = await fsp.readdir(p);
    return names.sort(byCodeUnit);
  },
  async rmrf(p) {
    await fsp.rm(p, { recursive: true, force: true, maxRetries: 3 });
  }
};
var realRootProbe = {
  realpathNative: (p) => realpathSync.native(p),
  exists: (p) => {
    try {
      return lstatSync(p, { throwIfNoEntry: false }) !== void 0;
    } catch {
      return false;
    }
  },
  readText: (p) => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return null;
    }
  },
  isDir: (p) => {
    try {
      return lstatSync(p, { throwIfNoEntry: false })?.isDirectory() === true;
    } catch {
      return false;
    }
  }
};

// src/sec/sddl.ts
var BUILTIN_ADMINISTRATORS = "S-1-5-32-544";
var LOCAL_SYSTEM = "S-1-5-18";
var ALLOWED_SYSTEM_SIDS = [LOCAL_SYSTEM, BUILTIN_ADMINISTRATORS];
var SID_RE = /^S-1-[0-9]+(?:-[0-9]+)+$/;
var ALIAS_RE = /^[A-Z]{2}$/;
var ALIASES = {
  SY: LOCAL_SYSTEM,
  BA: BUILTIN_ADMINISTRATORS,
  WD: "S-1-1-0",
  AU: "S-1-5-11",
  BU: "S-1-5-32-545",
  BG: "S-1-5-32-546",
  IU: "S-1-5-4",
  NU: "S-1-5-2",
  AN: "S-1-5-7",
  LS: "S-1-5-19",
  NS: "S-1-5-20",
  CO: "S-1-3-0",
  CG: "S-1-3-1",
  OW: "S-1-3-4"
};
var CREATOR_OWNER = "S-1-3-0";
var OWNER_RIGHTS = "S-1-3-4";
var ACE_FLAG_RE = /^(?:CI|OI|NP|IO|ID|SA|FA|TP|CR)*$/;
var RIGHTS_RE = /^(?:0[xX][0-9A-Fa-f]+|[0-9]+|(?:[A-Z]{2})+)$/;
var SID_TOKEN_RE = /^(?:S-1-[0-9]+(?:-[0-9]+)+|[A-Z]{2})/;
var ACL_FLAGS_RE = /^(?:NO_ACCESS_CONTROL|AI|AR|P)*/;
function sidOf(token) {
  if (SID_RE.test(token)) return token;
  if (ALIAS_RE.test(token)) return ALIASES[token] ?? token;
  return null;
}
function sections(sddl) {
  const out = {};
  const seen = /* @__PURE__ */ new Set();
  let i = 0;
  while (i < sddl.length) {
    const tag = sddl[i];
    if (!"OGDS".includes(tag) || sddl[i + 1] !== ":" || seen.has(tag)) return null;
    seen.add(tag);
    i += 2;
    if (tag === "O" || tag === "G") {
      const m = SID_TOKEN_RE.exec(sddl.slice(i));
      if (m === null) return null;
      if (tag === "O") out.owner = m[0];
      else out.group = m[0];
      i += m[0].length;
      continue;
    }
    const flags = ACL_FLAGS_RE.exec(sddl.slice(i))[0];
    i += flags.length;
    const aces = [];
    while (sddl[i] === "(") {
      let depth = 0;
      let j = i;
      for (; j < sddl.length; j += 1) {
        if (sddl[j] === "(") depth += 1;
        else if (sddl[j] === ")" && --depth === 0) break;
      }
      if (j >= sddl.length) return null;
      aces.push(sddl.slice(i + 1, j));
      i = j + 1;
    }
    if (tag === "D") out.dacl = { flags, aces };
    else out.sacl = { flags, aces };
  }
  return out;
}
function parseSddlAces(sddl) {
  const s = sections(sddl);
  if (s === null || s.dacl === void 0 || s.dacl.flags.includes("NO_ACCESS_CONTROL")) return null;
  const owner = s.owner === void 0 ? null : sidOf(s.owner);
  if (s.group !== void 0 && sidOf(s.group) === null) return null;
  const aces = s.dacl.aces;
  const allow = [];
  const allowInherited = [];
  const deny = [];
  for (const ace of aces) {
    const f = ace.split(";");
    if (f.length !== 6) return null;
    const [type, aceFlags, rights, objectGuid, inheritGuid, sidToken] = f;
    if (type !== "A" && type !== "D") return null;
    if (!ACE_FLAG_RE.test(aceFlags) || aceFlags.length % 2 !== 0 || !RIGHTS_RE.test(rights) || objectGuid !== "" || inheritGuid !== "") return null;
    const sid = sidOf(sidToken);
    if (sid === null) return null;
    if (type === "D") {
      deny.push(sid);
      continue;
    }
    const flags = aceFlags.match(/../g) ?? [];
    const inheritOnly = flags.includes("IO");
    allow.push(inheritOnly && sid === CREATOR_OWNER ? "CO" : inheritOnly && sid === OWNER_RIGHTS ? "OW" : sid);
    allowInherited.push(flags.includes("ID"));
  }
  return { owner, allow, deny, allowInherited };
}
function parseSddl(sddl) {
  const s = parseSddlAces(sddl);
  return s === null ? null : { owner: s.owner, allow: s.allow, deny: s.deny };
}
function asUser(sid, user) {
  const rid = user.slice(user.lastIndexOf("-") + 1);
  return sid === "LA" && rid === "500" || sid === "LG" && rid === "501" ? user : sid;
}
function ownerOk(owner, user) {
  const o = asUser(owner, user);
  return o === user || o === BUILTIN_ADMINISTRATORS;
}
var admittedSids = (user) => /* @__PURE__ */ new Set([user, ...ALLOWED_SYSTEM_SIDS, "CO", "OW"]);
function sddlUserOnly(s, userSid) {
  const user = userSid.toUpperCase();
  if (!ownerOk(s.owner, user)) return false;
  const allow = s.allow.map((sid) => asUser(sid, user));
  if (!allow.includes(user)) return false;
  const admitted = admittedSids(user);
  return allow.every((sid) => sid !== null && admitted.has(sid));
}

// src/sec/ipcKey.ts
var KEY_BYTES = 32;
var KEY_FILE = "ipc.key";
var STAMP_FILE = "ipc.key.acl";
var REFUSE = Object.freeze({ ok: false, code: "SEC_REFUSE_IPC_ACL" });
var NO_KEY = Object.freeze({ ok: false, code: null });
var pathOf = (platform) => platform === "win32" ? win32 : posix2;
var missing = (e) => errnoCode(e) === "ENOENT" || errnoCode(e) === "ENOTDIR";
function stampOf(st) {
  if (st.ctimeNs === void 0) return null;
  return Buffer.from(JSON.stringify({ ctimeNs: String(st.ctimeNs), dev: String(st.dev), ino: String(st.ino), mtimeNs: String(st.mtimeNs), size: String(st.size) }), "utf8");
}
async function readKeyBytes(fs, keyPath, st) {
  if (st.size !== KEY_BYTES) return NO_KEY;
  let bytes;
  try {
    bytes = await fs.readFile(keyPath);
  } catch (e) {
    return missing(e) ? NO_KEY : REFUSE;
  }
  return bytes.length === KEY_BYTES ? { ok: true, key: bytes } : NO_KEY;
}
async function posixVerified(keyPath, st, d) {
  if (d.uid === null || st.uid !== d.uid || (st.mode & 63) !== 0) return false;
  const parent = await d.fs.lstat(posix2.dirname(keyPath));
  return parent !== null && parent.isDirectory && (parent.mode & 18) === 0;
}
var BROAD = Object.freeze({ kind: "broad" });
var NO_VERDICT = Object.freeze({ kind: "error" });
function boundOf(remainingMs) {
  if (remainingMs === void 0) return {};
  const ms = remainingMs();
  return ms > 0 ? { timeoutMs: ms } : null;
}
async function win32Verdict(keyPath, acl, sid, remainingMs) {
  const b = boundOf(remainingMs);
  if (b === null) return NO_VERDICT;
  try {
    const [user, sddl] = await Promise.all([sid ?? acl.currentUserSid(b), acl.readSddl(keyPath, b)]);
    const parsed = parseSddl(sddl);
    if (parsed === null) return NO_VERDICT;
    return sddlUserOnly(parsed, user) ? { kind: "pass", sid: user } : BROAD;
  } catch {
    return NO_VERDICT;
  }
}
async function writeStamp(dataDir, identity, sid, d) {
  const P = pathOf(d.platform);
  const tmp = P.join(dataDir, `${STAMP_FILE}.${hex(d, 8)}.tmp`);
  try {
    await d.fs.writeFileExclusive(tmp, identity, 384);
  } catch {
    return;
  }
  try {
    await d.acl.restrictToUser(tmp, sid);
    await d.fs.rename(tmp, P.join(dataDir, STAMP_FILE));
  } catch {
    await d.fs.unlink(tmp).catch(() => {
    });
  }
}
async function readIpcKey(dataDir, d, o) {
  return readKey(dataDir, d, o?.stamp ?? "ignore", null, o?.remainingMs);
}
async function readKey(dataDir, d, mode, sid, remainingMs) {
  const P = pathOf(d.platform);
  const keyPath = P.join(dataDir, KEY_FILE);
  const stampPath = P.join(dataDir, STAMP_FILE);
  const refused = async () => {
    if (d.platform === "win32" && mode !== "ignore") await d.fs.unlink(stampPath).catch(() => {
    });
    return REFUSE;
  };
  try {
    const st = await d.fs.lstat(keyPath);
    if (st === null) return NO_KEY;
    if (st.isSymbolicLink || !st.isFile) return await refused();
    if (d.platform !== "win32") return await posixVerified(keyPath, st, d) ? await readKeyBytes(d.fs, keyPath, st) : REFUSE;
    const identity = stampOf(st);
    if (mode === "use" && identity !== null) {
      const saved = await d.fs.readFile(stampPath).catch(() => null);
      if (saved !== null && saved.equals(identity)) return await readKeyBytes(d.fs, keyPath, st);
    }
    const v = await win32Verdict(keyPath, d.acl, sid, remainingMs);
    if (v.kind === "broad") return await refused();
    if (v.kind === "error") return REFUSE;
    const r = await readKeyBytes(d.fs, keyPath, st);
    if (r.ok && mode === "write" && identity !== null) await writeStamp(dataDir, identity, v.sid, d);
    return r;
  } catch (e) {
    return missing(e) ? NO_KEY : REFUSE;
  }
}
var hex = (d, n) => Buffer.from(d.random.bytes(n)).toString("hex");

// src/claude/client/ipcClient.ts
var Deadline = class {
  /** P5-EC-3: the constructor clock, on which every wait of a session runs. */
  clock;
  start;
  end;
  extended = false;
  constructor(clock, startMono, ms) {
    this.clock = clock;
    this.start = startMono;
    this.end = startMono + ms;
  }
  remainingMs() {
    return Math.max(0, this.end - this.clock.monoMs());
  }
  expired() {
    return this.remainingMs() <= 0;
  }
  /** Once per deadline, ms an integer in [1, C.SUSPECT_DEADLINE_MAX_MS]: the deadline becomes start + ms (never lowered); false otherwise. */
  extendTo(ms) {
    if (this.extended || !Number.isSafeInteger(ms) || ms < 1 || ms > C.SUSPECT_DEADLINE_MAX_MS) return false;
    this.extended = true;
    this.end = Math.max(this.end, this.start + ms);
    return true;
  }
};
var wireCodec = {
  reader: () => new LineReader(),
  encode: encodeFrame,
  validate: (dir, v) => validateFrame("session", dir, v)
};
async function sleepUntil(deadline, at2) {
  for (let left = at2 - deadline.clock.monoMs(); left > 0 && !deadline.expired(); left = at2 - deadline.clock.monoMs()) {
    await deadline.clock.sleep(Math.min(left, deadline.remainingMs()));
  }
}
async function openSession(repo, d, deadline) {
  if (repo.dataDir === "") return null;
  const k = await readIpcKey(
    repo.dataDir,
    { fs: d.fs, random: d.random, platform: d.platform, uid: d.uid, acl: d.acl },
    { stamp: "use", remainingMs: () => deadline.remainingMs() }
  );
  if (!k.ok) return null;
  let dir = null;
  if (d.platform !== "win32") {
    if (d.uid === null) return null;
    const s = await socketDir(d.env, d.uid, d.fs, SOCK_NAME);
    if (!s.ok) return null;
    dir = s.dir;
  }
  const endpoint = endpointName(k.key, repo.endpointRoot, d.platform, dir);
  const start = deadline.clock.monoMs();
  for (let attempt = 1; !deadline.expired(); attempt++) {
    try {
      const conn = await d.ipc.connect(endpoint, deadline.remainingMs());
      return await clientHandshake(
        conn,
        k.key,
        endpoint,
        d.random,
        deadline.remainingMs(),
        wireCodec,
        d.onHandshakeFail === void 0 ? { clock: deadline.clock } : { clock: deadline.clock, onFail: d.onHandshakeFail }
      );
    } catch {
    }
    await sleepUntil(deadline, start + attempt * C.RETRY_SPACING_MS);
  }
  return null;
}
var POLL_MS = 50;
function request(conn, f, deadline) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    conn.onFrame((g) => {
      const s = g;
      if (s.t === "extend") deadline.extendTo(s.deadline_ms);
      else if (s.t !== "ring") finish(s);
    });
    conn.onClose(() => finish("timeout"));
    conn.send(f);
    void (async () => {
      while (!done && !deadline.expired()) await deadline.clock.sleep(Math.min(deadline.remainingMs(), POLL_MS));
      finish("timeout");
    })();
  });
}

// src/i18n/claude/en/seed.ts
var CLAUDE_SEED_EN = {
  "G4": { text: "cowork-sync is not running on this PC, so edits in this live repo are paused. It restarts automatically; if not, the user can run /cowork doctor or /cowork pause." },
  "PAUSED": { text: "cowork-sync is paused for this repo by the user; edits are not coordinated." },
  "T-HOOK_LOAD_FAIL": { text: "[cowork-sync] This edit was not made: cowork-sync's hook code ({v}) failed to load on this PC, so edits in this live repo are paused. This user can run /cowork doctor, or /cowork pause to continue without coordination.", params: { v: "text" } },
  "T-SINCE": { text: "cowork-sync: since this user's last activity on this PC (#{from}): {s} saves and {c} shared change-sets by {k} teammates{touch}. The user can see the summary with /cowork since.", params: { from: "n", s: "n", c: "n", k: "n", touch: "text" } },
  "T-SINCE.touch": { text: "; {path} (recently changed here) was changed by teammate {name}", params: { path: "path", name: "name" } }
};

// src/i18n/claude/ko/seed.ts
var CLAUDE_SEED_KO = {
  "G4": { text: "이 PC에서 cowork-sync 가 실행 중이 아니어서 이 라이브 저장소의 편집이 멈췄습니다. 자동으로 다시 시작되며, 그렇지 않으면 사용자가 /cowork doctor 나 /cowork pause 를 실행할 수 있습니다." },
  "PAUSED": { text: "이 저장소의 cowork-sync 는 사용자가 일시 중지했습니다. 편집은 조율되지 않습니다." },
  "T-HOOK_LOAD_FAIL": { text: "[cowork-sync] 편집이 적용되지 않았습니다: 이 PC에서 cowork-sync 훅 코드({v})를 불러오지 못해 이 라이브 저장소의 편집이 멈췄습니다. 이 사용자는 /cowork doctor 를 실행하거나, /cowork pause 로 조율 없이 계속할 수 있습니다.", params: { v: "text" } },
  "T-SINCE": { text: "cowork-sync: 이 PC에서 사용자가 마지막으로 활동한 뒤(#{from}) 저장 {s}회, 팀원 {k}명이 공유한 변경 {c}건{touch}. 사용자는 /cowork since 로 요약을 볼 수 있습니다.", params: { from: "n", s: "n", c: "n", k: "n", touch: "text" } },
  "T-SINCE.touch": { text: "; {path}(최근 이 PC에서 작업)를 팀원 {name} 쪽에서 변경", params: { path: "path", name: "name" } }
};

// src/claude/text/claudeText.ts
var TEMPLATE_OF = Object.freeze({
  G4_DOWN: "G4",
  DAEMON_DOWN: "G4",
  HOOK_LOAD_FAIL: "T-HOOK_LOAD_FAIL",
  PAUSED_LINE: "PAUSED",
  SINCE_POINTER: "T-SINCE"
});
function claudeTemplateOf(code) {
  return Object.prototype.hasOwnProperty.call(TEMPLATE_OF, code) ? TEMPLATE_OF[code] : code;
}
function loaderLang(userLanguage, osLocale) {
  if (userLanguage !== null) return userLanguage === "ko" ? "ko" : "en";
  return osLocale !== null && /^ko(?:$|[-_.@])/i.test(osLocale) ? "ko" : "en";
}
var loaderText = (id) => Object.freeze({ en: CLAUDE_SEED_EN[id].text, ko: CLAUDE_SEED_KO[id].text });
var LOADER_TEXTS = Object.freeze({ G4: loaderText("G4"), PAUSED: loaderText("PAUSED"), HOOK_LOAD_FAIL: loaderText("T-HOOK_LOAD_FAIL") });

// src/claude/client/output.ts
var SILENT = /* @__PURE__ */ new Set(["SubagentStop", "StopFailure", "SessionEnd", "PostToolBatch", "PermissionDenied", "Notification", "UserPromptExpansion"]);
var NOTHING = Object.freeze({ exit: 0, stdout: "", stderr: "" });
var ok = (o) => o === null || Object.keys(o).length === 0 ? NOTHING : { exit: 0, stdout: JSON.stringify(o), stderr: "" };
var withSystem = (o, system) => system === null ? o : { ...o, systemMessage: system };
var context = (event, text) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });
function encodeOutput(event, r) {
  if ("g4" in r) return event === "PreToolUse" ? { exit: 2, stdout: "", stderr: LOADER_TEXTS.G4[r.lang] } : NOTHING;
  if (SILENT.has(event)) return NOTHING;
  const { decision, text, system } = r;
  switch (event) {
    case "PreToolUse": {
      if (decision === "deny" || decision === "block") return { exit: 2, stdout: "", stderr: text };
      if (decision === "none") return ok(withSystem({}, system));
      const out = context(event, text);
      if (process.env["COWORK_TEST_MUTANT"] === "M26") {
        out["hookSpecificOutput"][["permission", "Decision"].join("")] = "allow";
      }
      return ok(withSystem(out, system));
    }
    case "PostToolUse":
      if (decision === "block") return ok(withSystem({ decision: "block", reason: text }, system));
      return ok(withSystem(decision === "none" ? {} : context(event, text), system));
    case "PostToolUseFailure":
      return ok(decision === "none" ? null : context(event, text));
    case "Stop":
      return ok(decision === "block" ? { decision: "block", reason: text } : null);
    default:
      return ok(withSystem(decision === "none" ? {} : context(event, text), system));
  }
}

// src/claude/client/policy.ts
import * as nodePath from "node:path";

// src/data/canonRoot.ts
import { posix as posix3, win32 as win322 } from "node:path";
function stripTrailing(p, path) {
  const root = path.parse(p).root;
  let s = p;
  while (s.length > root.length && (s.endsWith("/") || path === win322 && s.endsWith("\\"))) s = s.slice(0, -1);
  return s;
}
var UNRESOLVABLE = /* @__PURE__ */ new Set(["ENOENT", "ENOTDIR", "ELOOP"]);
function resolvedOrNull(p, probe2) {
  if (!probe2.exists(p)) return null;
  try {
    return probe2.realpathNative(p);
  } catch (e) {
    const code = typeof e === "object" && e !== null ? e.code : void 0;
    if (typeof code === "string" && UNRESOLVABLE.has(code)) return null;
    throw e;
  }
}
function canonRoot(p, probe2, platform) {
  const path = platform === "win32" ? win322 : posix3;
  let cur = stripTrailing(platform === "win32" ? p.replace(/\//g, "\\") : p, path);
  const rest = [];
  let resolved = resolvedOrNull(cur, probe2);
  while (resolved === null) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    rest.unshift(path.basename(cur));
    cur = parent;
    resolved = resolvedOrNull(cur, probe2);
  }
  const base = resolved ?? cur;
  let out = rest.length === 0 ? base : path.join(base, ...rest);
  if (platform === "win32") out = out.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, d) => `${d.toLowerCase()}:`);
  return out.normalize("NFC");
}
var foldsCase = (platform) => platform === "win32" || platform === "darwin";
function sameRoot(a, b, platform) {
  return foldsCase(platform) ? a.toLowerCase() === b.toLowerCase() : a === b;
}
function endpointRoot(commonGitdir, probe2, platform) {
  const c = canonRoot(commonGitdir, probe2, platform);
  return foldsCase(platform) ? c.toLowerCase() : c;
}

// src/data/pluginDataDir.ts
import { dirname, posix as posix4, win32 as win323 } from "node:path";
import { fileURLToPath } from "node:url";
var pathOf2 = (platform) => platform === "win32" ? win323 : posix4;
function isUncOrDevice(p) {
  const sep = (c) => c === "/" || c === "\\";
  if (p.length >= 2 && sep(p[0]) && sep(p[1])) return true;
  return p === "/dev" || p.startsWith("/dev/");
}
function envValue(env, name, platform) {
  if (env[name] !== void 0 || platform !== "win32") return env[name];
  const key2 = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key2 === void 0 ? void 0 : env[key2];
}
function absolutePath(p, platform) {
  if (p === "" || isUncOrDevice(p)) return false;
  return platform === "win32" ? /^[A-Za-z]:[\\/]/.test(p) : p.startsWith("/");
}
function pluginIdOf(pluginRoot) {
  if (!/^(?:[\\/]|[A-Za-z]:[\\/])/.test(pluginRoot)) return null;
  const parts = pluginRoot.split(/[\\/]+/).filter((c) => c !== "");
  if (parts.length < 5) return null;
  const [plugins, cache, marketplace, plugin, version] = parts.slice(-5);
  if (plugins !== "plugins" || cache !== "cache") return null;
  if ([marketplace, plugin, version].some((c) => c === "." || c === "..")) return null;
  return `${plugin}-${marketplace}`.replace(/[^A-Za-z0-9_-]/gu, "-");
}
function bundlePluginRoot() {
  try {
    return dirname(dirname(fileURLToPath(import.meta.url)));
  } catch {
    return null;
  }
}
function effectivePluginRoot(env, platform, pluginRoot) {
  if (pluginRoot !== void 0) return pluginRoot;
  const fromEnv = envValue(env, "CLAUDE_PLUGIN_ROOT", platform);
  return fromEnv !== void 0 && fromEnv !== "" ? fromEnv : bundlePluginRoot();
}
function claudeConfigDir(env, home, platform) {
  const config = envValue(env, "CLAUDE_CONFIG_DIR", platform);
  return config !== void 0 && absolutePath(config, platform) ? config : pathOf2(platform).join(home, ".claude");
}
function pluginDataDir(env, home, platform, pluginRoot) {
  const root = effectivePluginRoot(env, platform, pluginRoot);
  const id = root === null ? null : pluginIdOf(root);
  if (id === null) throw new Error("pluginDataDir: no plugin id is derivable from the plugin root");
  return pathOf2(platform).join(claudeConfigDir(env, home, platform), "plugins", "data", id);
}
function withoutTrailingSeparator(p, platform) {
  const min = platform === "win32" && /^[A-Za-z]:[\\/]/.test(p) ? 3 : 1;
  let end = p.length;
  while (end > min && (p[end - 1] === "/" || platform === "win32" && p[end - 1] === "\\")) end -= 1;
  return p.slice(0, end);
}
function canonicalDir(p, platform) {
  return withoutTrailingSeparator(pathOf2(platform).normalize(p), platform);
}
function resolveDataDir(env, home, platform, pluginRoot) {
  const given = envValue(env, "CLAUDE_PLUGIN_DATA", platform);
  if (given !== void 0 && given !== "" && !absolutePath(given, platform)) return null;
  if (given === void 0 || given === "") {
    const root = effectivePluginRoot(env, platform, pluginRoot);
    if (root === null || pluginIdOf(root) === null) return null;
  }
  const dir = canonicalDir(given !== void 0 && given !== "" ? given : pluginDataDir(env, home, platform, pluginRoot), platform);
  return absolutePath(dir, platform) ? dir : null;
}

// src/claude/client/spawn.ts
import { spawn as childSpawn } from "node:child_process";
import { join } from "node:path";

// src/git/env.ts
var FORCED_ENV = Object.freeze({
  LC_ALL: "C",
  LANGUAGE: "",
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
  SSH_ASKPASS_REQUIRE: "never",
  GIT_OPTIONAL_LOCKS: "0"
});
var BASE_ALLOW_NAMES = ["PATH", "SYSTEMROOT", "COMSPEC", "USERPROFILE", "HOME", "TEMP", "TMP", "TMPDIR", "LANG"];
var BASE_ALLOW_PREFIXES = ["LC_"];
var TRANSPORT_ALLOW_NAMES = [
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "HOMEDRIVE",
  "HOMEPATH",
  "PATHEXT",
  "WINDIR",
  "SYSTEMDRIVE",
  "DBUS_SESSION_BUS_ADDRESS",
  "SSH_AUTH_SOCK",
  "SSH_AGENT_PID",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "GIT_SSH_COMMAND",
  "GIT_SSH",
  "GIT_SSH_VARIANT",
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_SYSTEM",
  "GIT_CONFIG_NOSYSTEM"
];
var TRANSPORT_ALLOW_PREFIXES = ["XDG_", "GCM_"];
var NEVER_NAMES = [
  "NODE_OPTIONS",
  "NODE_PATH",
  "SSH_ASKPASS",
  "GIT_ASKPASS",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_NAMESPACE",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_EXEC_PATH",
  "GIT_EXTERNAL_DIFF",
  "GIT_EDITOR",
  "GIT_ATTR_SOURCE",
  "GIT_REPLACE_REF_BASE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_SHALLOW_FILE",
  "GIT_CONFIG",
  // Ruling P2-GRAFTS: buildGitInvocation sets its own GIT_GRAFT_FILE (a path that never exists).
  "GIT_GRAFT_FILE"
];
var NEVER_PREFIXES = [
  "CLAUDE_",
  "ELECTRON_",
  "VSCODE_",
  "GIT_CONFIG_KEY_",
  "GIT_CONFIG_VALUE_",
  "GIT_TRACE",
  "GIT_AUTHOR_",
  "GIT_COMMITTER_"
];
var ALLOW_NAMES = /* @__PURE__ */ new Set([...BASE_ALLOW_NAMES, ...TRANSPORT_ALLOW_NAMES]);
var ALLOW_PREFIXES = [...BASE_ALLOW_PREFIXES, ...TRANSPORT_ALLOW_PREFIXES];
var NEVER = new Set(NEVER_NAMES);
var FORCED_UPPER = new Set(Object.keys(FORCED_ENV).map((k) => k.toUpperCase()));
function isNever(upper) {
  return NEVER.has(upper) || NEVER_PREFIXES.some((p) => upper.startsWith(p));
}
function isAllowlisted(upper) {
  return ALLOW_NAMES.has(upper) || ALLOW_PREFIXES.some((p) => upper.startsWith(p));
}
function isUsableName(name) {
  return name.length > 0 && !name.includes("=") && !name.includes("\0");
}
function sortedCopy(env) {
  const out = {};
  for (const k of Object.keys(env).sort()) {
    const v = env[k];
    if (v !== void 0) out[k] = v;
  }
  return out;
}
function buildDaemonEnv(source, passthrough) {
  const passUpper = new Set(passthrough.map((n) => n.toUpperCase()));
  const out = {};
  for (const name of Object.keys(source)) {
    const value = source[name];
    if (value === void 0 || value.includes("\0") || !isUsableName(name)) continue;
    const upper = name.toUpperCase();
    if (isNever(upper) || FORCED_UPPER.has(upper)) continue;
    if (!isAllowlisted(upper) && !passUpper.has(upper)) continue;
    out[name] = value;
  }
  for (const [name, value] of Object.entries(FORCED_ENV)) out[name] = value;
  return sortedCopy(out);
}

// src/ports/random.ts
import { createHash, randomBytes } from "node:crypto";
function checkCount(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`Random.bytes: n must be an integer >= 0, got ${n}`);
}
var realRandom = {
  bytes(n) {
    checkCount(n);
    return new Uint8Array(randomBytes(n));
  }
};
function randomHex(r, nBytes) {
  return Buffer.from(r.bytes(nBytes)).toString("hex");
}
var ULID_TIME_MAX = 2 ** 48 - 1;

// src/claude/client/spawn.ts
function createSpawner(spawn) {
  return {
    spawn(argv, env, cwd) {
      const child = spawn(argv[0], argv.slice(1), { detached: true, stdio: "ignore", windowsHide: true, env, cwd });
      child.on("error", () => {
      });
      child.unref();
    }
  };
}
var realSpawner = createSpawner(childSpawn);
function wholeEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (v !== void 0) out[k] = v;
  return out;
}
async function spawnDaemon(o, d) {
  const runtime = join(d.dataDir, "runtime", d.version, "daemon.js");
  const copy = await d.fs.stat(runtime).catch(() => null);
  const script = copy !== null && copy.isFile ? runtime : join(d.pluginRoot, "dist", "daemon.js");
  const env = d.env["COWORK_TEST_MUTANT"] === "M27" ? wholeEnv(d.env) : buildDaemonEnv({ ...d.env }, [...d.passthrough]);
  d.spawner.spawn([process.execPath, script, "run", "--repo", o.repoRoot, "--branch", o.branch, "--data-dir", d.dataDir, "--plugin-root", d.pluginRoot, "--spawned"], env, o.repoRoot);
}
var COPIED = ["daemon.js", "worker.js"];
async function copyRuntime(pluginRoot, dataDir, version, fs, random) {
  const runtime = join(dataDir, "runtime");
  const target = join(runtime, version);
  const present = async () => (await fs.stat(target).catch(() => null))?.isDirectory === true;
  let tmp = null;
  try {
    const names = await fs.readdir(runtime).catch((e) => {
      if (errnoCode(e) === "ENOENT") return [];
      throw e;
    });
    for (const name of names) if (name.startsWith(".tmp-")) await fs.rmrf(join(runtime, name));
    if (await present()) return "present";
    const dist = join(pluginRoot, "dist");
    const wasm = (await fs.readdir(join(dist, "grammars"))).filter((n) => n.endsWith(".wasm"));
    tmp = join(runtime, `.tmp-${version}-${randomHex(random, 8)}`);
    await fs.mkdirp(join(tmp, "grammars"), 448);
    for (const name of COPIED) await fs.writeFile(join(tmp, name), await fs.readFile(join(dist, name)));
    for (const name of wasm) await fs.writeFile(join(tmp, "grammars", name), await fs.readFile(join(dist, "grammars", name)));
    try {
      await fs.rename(tmp, target);
    } catch (e) {
      if (await present()) return "present";
      throw e;
    }
    tmp = null;
    return "copied";
  } catch {
    return "failed";
  } finally {
    if (tmp !== null) await fs.rmrf(tmp).catch(() => {
    });
  }
}
async function headBranch(gitdir, fs) {
  try {
    const first = (await fs.readFile(join(gitdir, "HEAD"))).toString("utf8").split(/\r?\n/)[0] ?? "";
    const m = /^ref: refs\/heads\/(.+)$/.exec(first.trimEnd());
    return m === null ? null : m[1];
  } catch {
    return null;
  }
}

// src/claude/client/policy.ts
function settingsLayers(repoRoot, home, env, platform) {
  const P = platform === "win32" ? nodePath.win32 : nodePath.posix;
  return [
    { file: P.join(claudeConfigDir(env, home, platform), "settings.json"), scope: "user" },
    { file: P.join(repoRoot, ".claude", "settings.json"), scope: "project" },
    { file: P.join(repoRoot, ".claude", "settings.local.json"), scope: "local" }
  ];
}
var isRecord2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
async function readSettings(fs, file) {
  try {
    const v = JSON.parse((await fs.readFile(file)).toString("utf8").replace(/^\u{FEFF}/u, ""));
    return isRecord2(v) ? v : null;
  } catch {
    return null;
  }
}
async function enabledPluginIds(layers, fs) {
  const out = /* @__PURE__ */ new Set();
  for (const l of layers) {
    const ep = (await readSettings(fs, l.file))?.["enabledPlugins"];
    if (isRecord2(ep)) {
      for (const [id, on] of Object.entries(ep)) if (on === true) out.add(id);
    }
  }
  return [...out];
}
var isCoworkSync = (id) => id.startsWith("cowork-sync@");
function managedFile(platform) {
  if (platform === "win32") return "C:\\Program Files\\ClaudeCode\\managed-settings.json";
  return platform === "darwin" ? "/Library/Application Support/ClaudeCode/managed-settings.json" : "/etc/claude-code/managed-settings.json";
}
var REPORTED = [
  "disableAllHooks",
  "allowManagedHooksOnly",
  "deniedMcpServers",
  "allowManagedMcpServersOnly",
  "crossSessionInbound",
  "strictKnownMarketplaces",
  "enabledPlugins",
  "statusLine"
];
var valueText = (v) => typeof v === "object" && v !== null ? "set" : String(v);
function hitsOf(o, file, scope) {
  const out = [];
  for (const setting of REPORTED) {
    if (!Object.prototype.hasOwnProperty.call(o, setting)) continue;
    const v = o[setting];
    if (setting === "statusLine" && scope !== "managed") continue;
    if (setting === "enabledPlugins") {
      if (isRecord2(v)) {
        for (const [id, on] of Object.entries(v)) if (isCoworkSync(id) && on === false) out.push({ setting, file, scope, value: "false" });
      }
      continue;
    }
    out.push({ setting, file, scope, value: valueText(v) });
  }
  return out;
}
async function staticPolicyCheck(repoRoot, d) {
  const P = d.platform === "win32" ? nodePath.win32 : nodePath.posix;
  const managed = managedFile(d.platform);
  const dropIns = P.join(P.dirname(managed), "managed-settings.d");
  const names = (await d.fs.readdir(dropIns).catch(() => [])).filter((n) => n.endsWith(".json")).sort();
  const files = [
    { file: managed, scope: "managed" },
    ...names.map((n) => ({ file: P.join(dropIns, n), scope: "managed" })),
    ...settingsLayers(repoRoot, d.home, d.env, d.platform)
  ];
  const out = [];
  for (const f of files) {
    const o = await readSettings(d.fs, f.file);
    if (o !== null) out.push(...hitsOf(o, f.file, f.scope));
  }
  return out;
}

// src/claude/client/worktree.ts
import { join as join3 } from "node:path";
function semver(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v);
  return m === null ? null : { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null };
}
function semverLess(a, b) {
  const x = semver(a);
  const y = semver(b);
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] < y.n[i];
  if (x.pre === y.pre) return false;
  return x.pre !== null && (y.pre === null || x.pre < y.pre);
}
var plainName = (s) => s !== "" && s !== "." && s !== ".." && !/[\\/]/.test(s);
async function agentDefRoots(repoRoot, home, fs, env, platform) {
  const config = claudeConfigDir(env, home, platform);
  const plugins = [];
  for (const id of await enabledPluginIds(settingsLayers(repoRoot, home, env, platform), fs)) {
    const at2 = id.lastIndexOf("@");
    const plugin = id.slice(0, at2);
    const marketplace = id.slice(at2 + 1);
    if (at2 <= 0 || !plainName(plugin) || !plainName(marketplace)) continue;
    const dir = join3(config, "plugins", "cache", marketplace, plugin);
    const versions = (await fs.readdir(dir).catch(() => [])).filter((v) => semver(v) !== null);
    const newest = versions.reduce((best, v) => best === null || semverLess(best, v) ? v : best, null);
    if (newest !== null) plugins.push(join3(dir, newest, "agents"));
  }
  return { user: join3(config, "agents"), repo: join3(repoRoot, ".claude", "agents"), plugins };
}
function isolationOf(text) {
  const lines = text.replace(/^\u{FEFF}/u, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") return null;
    const m = /^isolation[ \t]*:[ \t]*(.*?)[ \t]*$/.exec(line);
    if (m === null) continue;
    const value = m[1].replace(/[ \t]+#.*$/, "");
    return value.replace(/^(["'])(.*)\1$/, "$2");
  }
  return null;
}
async function definition(type, roots, fs) {
  if (!plainName(type)) return null;
  const local = type.includes(":") ? type.slice(type.lastIndexOf(":") + 1) : null;
  const candidates = [roots.repo, roots.user, ...roots.plugins].map((d) => join3(d, `${type}.md`));
  if (local !== null && plainName(local)) candidates.push(...roots.plugins.map((d) => join3(d, `${local}.md`)));
  for (const file of candidates) {
    const text = await fs.readFile(file).then((b) => b.toString("utf8"), () => null);
    if (text !== null) return text;
  }
  return null;
}
async function worktreeDenied(toolName, toolInput, roots, fs) {
  if (toolName === "EnterWorktree") return true;
  if (toolName !== "Agent" || typeof toolInput !== "object" || toolInput === null || Array.isArray(toolInput)) return false;
  if (toolInput["isolation"] === "worktree") return true;
  const type = toolInput["subagent_type"];
  if (typeof type !== "string") return false;
  const text = await definition(type, roots, fs);
  return text !== null && isolationOf(text) === "worktree";
}

// src/claude/wire/hookInput.ts
import { createHash as createHash2, createHmac as createHmac3 } from "node:crypto";
var HookInputError = class extends Error {
};
var isRec = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var own2 = (o, k) => Object.prototype.hasOwnProperty.call(o, k) ? o[k] : void 0;
var fail = (what) => {
  throw new HookInputError(`hook input: ${what}`);
};
var sha256hex = (s) => createHash2("sha256").update(s, "utf8").digest("hex");
function optStr(o, k) {
  const v = own2(o, k);
  if (v === void 0 || v === null) return null;
  return typeof v === "string" ? v : fail(`${k} is not a string`);
}
function parseHookInput(event, json) {
  if (!isRec(json)) return fail("not an object");
  const named = own2(json, "hook_event_name");
  if (named !== void 0 && named !== event) fail("hook_event_name differs from the event");
  const session2 = own2(json, "session_id");
  const cwd = own2(json, "cwd");
  if (typeof session2 !== "string") fail("session_id");
  if (typeof cwd !== "string") fail("cwd");
  const mode = own2(json, "permission_mode");
  if (mode !== void 0 && typeof mode !== "string") fail("permission_mode");
  const toolInput = own2(json, "tool_input");
  const toolResponse = own2(json, "tool_response");
  return {
    event,
    session_id: session2,
    prompt_id: optStr(json, "prompt_id"),
    transcript_path: optStr(json, "transcript_path"),
    cwd,
    permission_mode: mode ?? "",
    agent_id: optStr(json, "agent_id"),
    agent_type: optStr(json, "agent_type"),
    tool_name: optStr(json, "tool_name"),
    tool_use_id: optStr(json, "tool_use_id"),
    tool_input: toolInput === void 0 ? null : toolInput,
    tool_response: toolResponse === void 0 ? null : toolResponse,
    fields: Object.freeze({ ...json })
  };
}
var EDIT_TOOLS = /* @__PURE__ */ new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
var SHELL_TOOLS = /* @__PURE__ */ new Set(["Bash", "PowerShell", "Monitor"]);
var AGENT_TOOLS = /* @__PURE__ */ new Set(["Agent", "EnterWorktree"]);
function gatingClass(event, toolName) {
  if (event !== "PreToolUse" || toolName === null) return null;
  if (EDIT_TOOLS.has(toolName)) return "edit";
  if (SHELL_TOOLS.has(toolName)) return "shell";
  return AGENT_TOOLS.has(toolName) ? "agent" : null;
}
var NONCE_RE = /cws-[0-9a-f]{16}/g;
function nonces(text) {
  return [...new Set(Array.from(text.matchAll(NONCE_RE), (m) => m[0]))];
}
var BLANK = /[ \t\n]/;
function shellWords(s) {
  const words = [];
  let cur = "";
  let inWord = false;
  const end = () => {
    if (inWord) words.push(cur);
    cur = "";
    inWord = false;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (BLANK.test(c)) {
      end();
      continue;
    }
    if (c === "#" && !inWord) {
      while (i + 1 < s.length && s[i + 1] !== "\n") i++;
      continue;
    }
    if (c === "\\") {
      if (i + 1 < s.length) {
        i++;
        if (s[i] === "\n") continue;
        cur += s[i];
      } else {
        cur += c;
      }
      inWord = true;
      continue;
    }
    if (c === "'") {
      const close = s.indexOf("'", i + 1);
      cur += close < 0 ? s.slice(i + 1) : s.slice(i + 1, close);
      i = close < 0 ? s.length : close;
      inWord = true;
      continue;
    }
    if (c === '"') {
      inWord = true;
      for (i++; i < s.length && s[i] !== '"'; i++) {
        if (s[i] === "\\" && i + 1 < s.length && '$`"\\\n'.includes(s[i + 1])) {
          i++;
          if (s[i] !== "\n") cur += s[i];
        } else {
          cur += s[i];
        }
      }
      continue;
    }
    cur += c;
    inWord = true;
  }
  end();
  return words;
}
function normArgs(input) {
  const words = typeof input === "string" ? shellWords(input) : [...input];
  const argsNorm = words.slice(1).map((w) => JSON.stringify(w.replace(/\s+/g, " "))).join(" ");
  return { verb: words[0] ?? "", argsNorm, argsSha256: sha256hex(argsNorm) };
}
var HOST_FIELDS = Object.freeze({
  exitStatus: Object.freeze(["exit_code", "exitCode"]),
  backgroundTasks: "background_tasks_running",
  lastMessage: "last_assistant_message",
  notificationType: "notification_type",
  readTruncated: "truncated",
  readEnoent: "enoent",
  readSize: "file.numLines"
});
var COWORK_ID_RE = /\b(?:[0-9A-HJKMNP-TV-Z]{26}|R[0-9a-z]{8}|C[0-9a-z]{16}|[0-9a-f]{32}\/[1-9][0-9]{0,9})\b/g;
function idsInText(text) {
  const out = /* @__PURE__ */ new Set();
  for (const token of text.split(/[\s`'"()[\],;]+/u)) {
    for (const m of token.matchAll(COWORK_ID_RE)) out.add(m[0]);
    const t = token.replace(/[.:]+$/, "");
    if (t !== "" && t.length <= 200 && (t.includes("/") || t.includes(".")) && !new RegExp("\\p{Cc}", "u").test(t)) out.add(t);
  }
  return [...out];
}
function seatKeyOf(env, ppid) {
  const socket = env["CLAUDE_CODE_MESSAGING_SOCKET"];
  return typeof socket === "string" && socket !== "" ? sha256hex(socket) : String(ppid);
}
var ACTING = new Set(ACTING_VERBS);
function repoRelative(target, root) {
  if (target === null) return null;
  const t = target.normalize("NFC").split("/");
  const r = root.normalize("NFC").split("/");
  while (r.length > 1 && r[r.length - 1] === "") r.pop();
  if (t.length <= r.length) return null;
  for (let k = 0; k < r.length; k++) if (!sameRoot(t[k], r[k], process.platform)) return null;
  const rest = t.slice(r.length);
  return rest.some((c) => c === "" || c === "." || c === "..") ? null : rest.join("/");
}
function at(o, dotted) {
  let v = o;
  for (const k of dotted.split(".")) v = isRec(v) ? own2(v, k) : void 0;
  return v;
}
var nonNegInt2 = (v) => Number.isSafeInteger(v) && v >= 0 ? v : null;
var required = (v, what) => v === null ? fail(`${what} missing`) : v;
function editInput(ti) {
  const out = {};
  const s = (k) => {
    const v = own2(ti, k);
    if (v !== void 0) out[k] = typeof v === "string" ? v : fail(`tool_input.${k}`);
  };
  s("old_string");
  s("new_string");
  s("content");
  const ra = own2(ti, "replace_all");
  if (ra !== void 0) out.replace_all = typeof ra === "boolean" ? ra : fail("tool_input.replace_all");
  const edits = own2(ti, "edits");
  if (edits !== void 0) {
    if (!Array.isArray(edits)) fail("tool_input.edits");
    out.edits = edits.map((e) => {
      if (!isRec(e) || typeof own2(e, "old_string") !== "string" || typeof own2(e, "new_string") !== "string") return fail("tool_input.edits[]");
      const ra2 = own2(e, "replace_all");
      if (ra2 !== void 0 && typeof ra2 !== "boolean") fail("tool_input.edits[].replace_all");
      return { old_string: e["old_string"], new_string: e["new_string"], ...ra2 === void 0 ? {} : { replace_all: ra2 } };
    });
  }
  const nb = {};
  for (const k of ["cell_id", "new_source", "cell_type", "edit_mode"]) {
    const v = own2(ti, k);
    if (v !== void 0) nb[k] = typeof v === "string" ? v : fail(`tool_input.${k}`);
  }
  if (Object.keys(nb).length > 0) out.notebook = nb;
  return out;
}
var shellCommand = (i) => {
  if (i.tool_name !== "Bash" && i.tool_name !== "PowerShell") return null;
  const c = isRec(i.tool_input) ? own2(i.tool_input, "command") : void 0;
  return typeof c === "string" ? c : null;
};
function readInfo(i) {
  if (i.tool_name !== "Read") return null;
  const ti = isRec(i.tool_input) ? i.tool_input : {};
  const offset = nonNegInt2(own2(ti, "offset"));
  const limit = nonNegInt2(own2(ti, "limit"));
  const truncated = at(i.tool_response, HOST_FIELDS.readTruncated) === true;
  return {
    offset,
    limit,
    full: offset === null && limit === null && !truncated,
    enoent: at(i.tool_response, HOST_FIELDS.readEnoent) === true,
    size: nonNegInt2(at(i.tool_response, HOST_FIELDS.readSize))
  };
}
function exitStatus(i) {
  for (const name of HOST_FIELDS.exitStatus) {
    const v = at(i.tool_response, name);
    if (Number.isSafeInteger(v)) return v;
  }
  return null;
}
var SOURCES = /* @__PURE__ */ new Set(["startup", "resume", "clear", "compact", "fork"]);
function buildPayload(i, repo, extra) {
  const f = i.fields;
  switch (i.event) {
    case "SessionStart": {
      const source = f["source"];
      if (typeof source !== "string" || !SOURCES.has(source)) return fail("SessionStart source");
      return {
        event: "SessionStart",
        source,
        transcript_path: i.transcript_path,
        messaging_present: extra.messaging_present,
        static_policy_hits: extra.static_policy_hits
      };
    }
    case "UserPromptSubmit":
      return { event: "UserPromptSubmit", nonces: typeof f["prompt"] === "string" ? nonces(f["prompt"]) : [] };
    case "UserPromptExpansion": {
      const name = f["command_name"];
      if (name !== "cowork" && name !== "cowork-sync:cowork") return fail("command_name");
      const args = f["command_args"];
      const { verb, argsSha256 } = normArgs(typeof args === "string" ? args : "");
      const source = f["command_source"];
      return {
        event: "UserPromptExpansion",
        command_name: name,
        verb,
        command_source: typeof source === "string" ? source : null,
        args_sha256: argsSha256,
        nonces: typeof f["prompt"] === "string" ? nonces(f["prompt"]) : [],
        evidence: extra.evidence
      };
    }
    case "PreToolUse": {
      const gating = gatingClass("PreToolUse", i.tool_name);
      const id = required(i.tool_use_id, "tool_use_id");
      if (!isRec(i.tool_input)) return fail("tool_input");
      if (gating === "edit") {
        const path = repoRelative(extra.target, repo.root);
        if (path === null) return fail("edit target outside the repo");
        return { event: "PreToolUse", gating: "edit", tool_name: i.tool_name, tool_use_id: id, path, tool_input: editInput(i.tool_input) };
      }
      if (gating === "shell") {
        const command = own2(i.tool_input, "command");
        if (typeof command !== "string") return fail("tool_input.command");
        return {
          event: "PreToolUse",
          gating: "shell",
          tool_name: i.tool_name,
          tool_use_id: id,
          command,
          run_in_background: own2(i.tool_input, "run_in_background") === true
        };
      }
      return fail("no payload for this PreToolUse");
    }
    case "PostToolUse":
      return {
        event: "PostToolUse",
        tool_name: required(i.tool_name, "tool_name"),
        tool_use_id: required(i.tool_use_id, "tool_use_id"),
        path: repoRelative(extra.target, repo.root),
        read: readInfo(i),
        exit_status: exitStatus(i),
        command: shellCommand(i)
      };
    case "PostToolUseFailure":
    case "PermissionDenied":
      return { event: i.event, tool_name: required(i.tool_name, "tool_name"), tool_use_id: required(i.tool_use_id, "tool_use_id"), command: shellCommand(i) };
    case "PostToolBatch": {
      const ids = f["tool_use_ids"];
      if (ids !== void 0 && !(Array.isArray(ids) && ids.every((x) => typeof x === "string"))) return fail("tool_use_ids");
      return { event: "PostToolBatch", tool_use_ids: ids === void 0 ? [] : [...ids] };
    }
    case "Stop":
    case "SubagentStop": {
      const last = f[HOST_FIELDS.lastMessage];
      return {
        event: i.event,
        stop_hook_active: f["stop_hook_active"] === true,
        background_tasks_running: nonNegInt2(f[HOST_FIELDS.backgroundTasks]) ?? 0,
        ids_in_last_message: typeof last === "string" ? idsInText(last) : null
      };
    }
    case "StopFailure":
    case "SessionEnd":
      return { event: i.event, reason: typeof f["reason"] === "string" ? f["reason"] : null };
    case "SubagentStart":
      return { event: "SubagentStart", agent_id: required(i.agent_id, "agent_id"), agent_type: i.agent_type, cwd: i.cwd };
    case "Notification": {
      const type = f[HOST_FIELDS.notificationType];
      if (type !== "idle_prompt" && type !== "permission_prompt") return fail("notification_type");
      return { event: "Notification", type };
    }
    default:
      return fail("unknown event");
  }
}

// src/text/sanitize.ts
var LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
var LINE_BREAK = /\r\n|[\r\n\u{85}\u{2028}\u{2029}]/gu;
var STRIPPED = /(?!\n)[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u{E0000}-\u{E007F}]/gu;
var ESCAPE_INTRODUCER = /[\u{1B}\u{90}\u{98}\u{9B}\u{9D}\u{9E}\u{9F}]/u;
var COMMAND_TOKENS = /^(?:\s*\/\S*)+\s*/u;
var BARE_SCHEMES = "javascript|vbscript|data|blob|file|mailto";
var URL_BARE = new RegExp(String.raw`(?<![A-Za-z0-9])(?:${BARE_SCHEMES}):\S*`, "giu");
var URL_SCHEME = /(?<![A-Za-z0-9+.-])[A-Za-z0-9+.-]*:\/\/\S*/gu;
var DASH_RUN = /[-\u{2010}-\u{2015}\u{2212}\u{FE58}\u{FE63}\u{FF0D}]{3,}/gu;
var LINK_REMOVED = "[link removed]";
var FULLWIDTH_LT = "＜";
var FULLWIDTH_GT = "＞";
var EM_DASH = "—";
var ESC = 27;
var BEL = 7;
var C1_ST = 156;
function skipCsi(s, j) {
  while (j < s.length && s.charCodeAt(j) >= 48 && s.charCodeAt(j) <= 63) j++;
  while (j < s.length && s.charCodeAt(j) >= 32 && s.charCodeAt(j) <= 47) j++;
  if (j < s.length && s.charCodeAt(j) >= 64 && s.charCodeAt(j) <= 126) j++;
  return j;
}
function skipString(s, j) {
  while (j < s.length) {
    const c = s.charCodeAt(j);
    if (c === BEL || c === C1_ST) return j + 1;
    if (c === ESC) return s.charCodeAt(j + 1) === 92 ? j + 2 : j;
    j++;
  }
  return j;
}
function stripEscapes(s) {
  if (!ESCAPE_INTRODUCER.test(s)) return s;
  const parts = [];
  let start = 0;
  let i = 0;
  while (i < s.length) {
    const c = s.charCodeAt(i);
    let next = -1;
    if (c === ESC) {
      const d = s.charCodeAt(i + 1);
      if (d === 91) next = skipCsi(s, i + 2);
      else if (d === 93 || d === 80 || d === 88 || d === 94 || d === 95) next = skipString(s, i + 2);
      else {
        let j = i + 1;
        while (j < s.length && s.charCodeAt(j) >= 32 && s.charCodeAt(j) <= 47) j++;
        next = j < s.length && s.charCodeAt(j) >= 48 && s.charCodeAt(j) <= 126 ? j + 1 : i + 1;
      }
    } else if (c === 155) next = skipCsi(s, i + 1);
    else if (c === 157 || c === 144 || c === 152 || c === 158 || c === 159) next = skipString(s, i + 1);
    if (next < 0) {
      i++;
      continue;
    }
    parts.push(s.slice(start, i));
    i = next;
    start = next;
  }
  parts.push(s.slice(start));
  return parts.join("");
}
function sanitize(text, channel) {
  let s = stripEscapes(text.replace(LONE_SURROGATE, ""));
  s = s.replace(LINE_BREAK, "\n").replace(STRIPPED, "").normalize("NFC");
  const sep = channel === "claude" ? "\n" : channel === "notification" || channel === "viz" ? " " : "";
  s = s.split("\n").map((line) => line.replace(COMMAND_TOKENS, "")).join(sep);
  s = s.normalize("NFC");
  s = s.replace(/</g, FULLWIDTH_LT).replace(/>/g, FULLWIDTH_GT);
  s = s.replace(URL_BARE, LINK_REMOVED).replace(URL_SCHEME, LINK_REMOVED);
  if (channel === "notification" || channel === "viz") s = s.replace(DASH_RUN, EM_DASH);
  return s;
}
var VIZ_CAPS = Object.freeze({
  name: 20,
  label: 80,
  path: 80,
  note: 280,
  branch: 80,
  room: 40,
  card: 400,
  tooltip: 200,
  plaque: 16,
  caption: 120,
  version: 20
});
var NAME_RAW_MAX = 64;
var VIZ_RAW_UNITS = Object.freeze(
  Object.fromEntries(Object.keys(VIZ_CAPS).map((k) => [k, k === "name" ? NAME_RAW_MAX : 4 * VIZ_CAPS[k]]))
);
var MARKS_PER_GRAPHEME_MAX = 4;
var MIDDLE = /* @__PURE__ */ new Set(["path", "plaque", "label"]);
var BARE_SCHEME_START = new RegExp(String.raw`^(?:${BARE_SCHEMES}):`, "iu");
var ELLIPSIS = "…";
var SEGMENTER = new Intl.Segmenter("en", { granularity: "grapheme" });
var MARK = new RegExp("\\p{M}", "u");
function trimMarksOnce(text) {
  let changed = false;
  const parts = [];
  for (const { segment } of SEGMENTER.segment(text)) {
    if (segment.length <= MARKS_PER_GRAPHEME_MAX) {
      parts.push(segment);
      continue;
    }
    let marks = 0;
    let kept = "";
    for (const cp of segment) {
      if (MARK.test(cp) && ++marks > MARKS_PER_GRAPHEME_MAX) {
        changed = true;
        continue;
      }
      kept += cp;
    }
    parts.push(kept);
  }
  return changed ? parts.join("") : null;
}
function trimMarks(text) {
  if (!MARK.test(text)) return text;
  let t = text;
  for (let next = trimMarksOnce(t); next !== null; next = trimMarksOnce(t)) t = next;
  return t;
}
function fit(gs, from, step, maxG, maxU) {
  let n = 0;
  let units = 0;
  for (let i = from; i >= 0 && i < gs.length && n < maxG; i += step) {
    const len = gs[i].length;
    if (units + len > maxU) break;
    units += len;
    n += 1;
  }
  return { n, units };
}
function cap(text, kind) {
  const maxG = VIZ_CAPS[kind];
  const maxU = VIZ_RAW_UNITS[kind];
  const t = trimMarks(text);
  if (t.length <= maxG) return t;
  const gs = Array.from(SEGMENTER.segment(t), (x) => x.segment);
  if (gs.length <= maxG && t.length <= maxU) return t;
  const contentG = maxG - 1;
  const contentU = maxU - 1;
  if (!MIDDLE.has(kind)) return gs.slice(0, fit(gs, 0, 1, contentG, contentU).n).join("") + ELLIPSIS;
  const front = fit(gs, 0, 1, Math.floor(contentG / 2), Math.floor(contentU / 2));
  const back = fit(gs, gs.length - 1, -1, contentG - front.n, contentU - front.units);
  let from = gs.length - back.n;
  while (from < gs.length && BARE_SCHEME_START.test(gs.slice(from).join(""))) from += 1;
  return gs.slice(0, front.n).join("") + ELLIPSIS + gs.slice(from).join("");
}

// src/i18n/render.ts
var LANGS = Object.freeze(["en", "ko", "zh-CN", "ja", "fr", "es"]);
var CHANNEL_CAPS = Object.freeze({
  terminal: null,
  slash: 4e3,
  systemMessage: 1050,
  notification: 120,
  json: null,
  log: null,
  viz: 400
});
var SEGMENTER2 = new Intl.Segmenter("en", { granularity: "grapheme" });

// src/claude/wire/pluginData.ts
var isRec2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var own3 = (o, k) => Object.prototype.hasOwnProperty.call(o, k) ? o[k] : void 0;
var ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
function key(o, dotted) {
  const [head, ...rest] = dotted.split(".");
  let v = o;
  for (const k of [head, ...rest]) v = isRec2(v) ? own3(v, k) : void 0;
  return v !== void 0 ? v : own3(o, dotted);
}
var pick = (v, ok2, dflt) => ok2(v) ? v : dflt;
var isBool = (x) => typeof x === "boolean";
function readUserJson(text) {
  let o = {};
  if (text !== null) {
    try {
      const parsed = JSON.parse(text.replace(/^\u{FEFF}/u, ""));
      if (isRec2(parsed)) o = parsed;
    } catch {
    }
  }
  const language = key(o, "language");
  const passthrough = key(o, "env.passthrough");
  return Object.freeze({
    language: typeof language === "string" && LANGS.includes(language) ? language : null,
    wakeTurnEdits: pick(key(o, "wake.turnEdits"), (x) => x === "allow" || x === "deny", "allow"),
    wakeEnabled: pick(key(o, "wake.enabled"), isBool, true),
    wakeMaxPerSeatPerHour: pick(key(o, "wake.maxPerSeatPerHour"), (x) => Number.isSafeInteger(x) && x >= 0, 4),
    notificationsOs: pick(key(o, "notifications.os"), isBool, true),
    sinceRecap: pick(key(o, "since.recap"), isBool, true),
    sinceClaudePointer: pick(key(o, "since.claudePointer"), isBool, true),
    envPassthrough: Object.freeze(Array.isArray(passthrough) ? passthrough.filter((x) => typeof x === "string" && ENV_NAME.test(x)) : [])
  });
}

// src/i18n/claude.ts
var TEST_BUILD = true;
var LANGS2 = ["en", "ko"];
var TEMPLATE_ID = /^[A-Z][A-Za-z0-9_]*(?:[-.][A-Za-z0-9_]+)*$/;
var PARAM_TYPES = /* @__PURE__ */ new Set(["name", "path", "label", "id", "n", "dur", "cmd", "reason", "note", "code", "text", "url"]);
var CAPPED = /* @__PURE__ */ new Set(["name", "path", "label", "note"]);
var PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
var NBSP = " ";
var WHITESPACE = /\s/gu;
var registry2 = new Map(LANGS2.map((l) => [l, /* @__PURE__ */ new Map()]));
var own4 = (o, k) => Object.prototype.hasOwnProperty.call(o, k) ? o[k] : void 0;
function validEntry(e) {
  if (typeof e !== "object" || e === null || typeof e.text !== "string") return false;
  const x = e;
  if (x.params !== void 0 && (typeof x.params !== "object" || x.params === null || !Object.values(x.params).every((t) => typeof t === "string" && PARAM_TYPES.has(t)))) return false;
  if (x.plural !== void 0 && typeof x.plural !== "string") return false;
  if (x.forms !== void 0 && (typeof x.forms !== "object" || x.forms === null || !Object.values(x.forms).every((f) => typeof f === "string"))) return false;
  return true;
}
function entryKey(e) {
  const sorted = (o) => o === void 0 ? null : Object.entries(o).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify([e.text, sorted(e.params), e.plural ?? null, sorted(e.forms)]);
}
function copyEntry(e) {
  const c = { text: e.text };
  if (e.params !== void 0) c.params = Object.freeze({ ...e.params });
  if (e.plural !== void 0) c.plural = e.plural;
  if (e.forms !== void 0) c.forms = Object.freeze({ ...e.forms });
  return Object.freeze(c);
}
function registerClaudeCatalog(lang, entries) {
  const current = registry2.get(lang);
  if (current === void 0) throw new Error(`registerClaudeCatalog: ${String(lang)} is not a Claude-facing language`);
  const add = /* @__PURE__ */ new Map();
  for (const id of Object.keys(entries)) {
    const e = own4(entries, id);
    if (!TEMPLATE_ID.test(id) || !validEntry(e)) throw new Error(`registerClaudeCatalog: ${lang} ${id} is not a template id with a catalog entry`);
    const prev = current.get(id) ?? add.get(id);
    if (prev !== void 0 && entryKey(prev) !== entryKey(e)) throw new Error(`registerClaudeCatalog: ${lang} ${id} is already registered with another entry`);
    if (prev === void 0) add.set(id, copyEntry(e));
  }
  for (const [id, e] of add) current.set(id, e);
}
registerClaudeCatalog("en", CLAUDE_SEED_EN);
registerClaudeCatalog("ko", CLAUDE_SEED_KO);
function substitute(v, type, channel) {
  if (typeof v === "number") return String(v);
  if (typeof v !== "string") return "";
  const s = sanitize(v, channel);
  return type !== void 0 && CAPPED.has(type) ? cap(s, type) : s;
}
function renderClaude(templateId, params2, lang, channel = "claude") {
  const e = registry2.get(lang)?.get(templateId) ?? registry2.get("en")?.get(templateId);
  if (e === void 0) {
    const keys = Object.keys(params2).sort();
    return `[cowork-sync] ${templateId}` + keys.map((k) => ` ${k}=${substitute(own4(params2, k), void 0, channel).replace(WHITESPACE, NBSP)}`).join("");
  }
  return e.text.replace(PLACEHOLDER, (_m, name) => {
    if (TEST_BUILD && !Object.prototype.hasOwnProperty.call(params2, name)) throw new TypeError(`renderClaude: ${templateId} has no param ${name}`);
    return substitute(own4(params2, name), e.params === void 0 ? void 0 : own4(e.params, name), channel);
  });
}

// src/ports/ipc.ts
import net from "node:net";
var S_IFMT2 = 61440;
var S_IFSOCK = 49152;
var STALE_PROBE_MS = 1e3;
function wrap(sock) {
  let closed = false;
  const closeCbs = [];
  sock.on("error", () => {
  });
  sock.once("close", () => {
    closed = true;
    for (const cb of closeCbs.splice(0)) cb();
  });
  return {
    write: (b) => {
      if (!sock.destroyed && sock.writable) sock.write(b);
    },
    onData: (cb) => {
      sock.on("data", (chunk) => cb(chunk));
    },
    onClose: (cb) => {
      if (closed) queueMicrotask(cb);
      else closeCbs.push(cb);
    },
    end: () => {
      sock.end();
    },
    destroy: () => {
      sock.destroy();
    }
  };
}
function probe(endpoint, ms) {
  return new Promise((resolve) => {
    const s = net.connect(endpoint);
    const timer = setTimeout(() => {
      s.destroy();
      resolve("timeout");
    }, ms);
    s.once("connect", () => {
      clearTimeout(timer);
      s.destroy();
      resolve("live");
    });
    s.once("error", (e) => {
      clearTimeout(timer);
      s.destroy();
      resolve(errnoCode(e) ?? "error");
    });
  });
}
var realIpc = {
  listen(endpoint, onConn) {
    return new Promise((resolve, reject) => {
      const sockets = /* @__PURE__ */ new Set();
      const server = net.createServer((sock) => {
        sockets.add(sock);
        sock.once("close", () => sockets.delete(sock));
        onConn(wrap(sock));
      });
      const failed = (e) => reject(e);
      server.once("error", failed);
      server.listen(endpoint, () => {
        server.off("error", failed);
        server.on("error", () => {
        });
        resolve({
          // Stops accepting and ends every accepted connection (their peers see a close), then resolves.
          close: () => new Promise((done) => {
            server.close(() => done());
            for (const s of sockets) s.destroy();
          })
        });
      });
    });
  },
  connect(endpoint, timeoutMs) {
    return new Promise((resolve, reject) => {
      const sock = net.connect(endpoint);
      const timer = setTimeout(() => {
        sock.destroy();
        reject(Object.assign(new Error("IPC connect timed out"), { code: "ETIMEDOUT" }));
      }, Math.max(0, timeoutMs));
      const failed = (e) => {
        clearTimeout(timer);
        sock.destroy();
        reject(e);
      };
      sock.once("error", failed);
      sock.once("connect", () => {
        clearTimeout(timer);
        sock.off("error", failed);
        resolve(wrap(sock));
      });
    });
  },
  async removeStale(endpoint) {
    if (process.platform === "win32") return false;
    const uid = process.getuid?.();
    const st = await realFs.lstat(endpoint).catch(() => null);
    if (uid === void 0 || st === null || st.isSymbolicLink || (st.mode & S_IFMT2) !== S_IFSOCK || st.uid !== uid) return false;
    if (await probe(endpoint, STALE_PROBE_MS) !== "ECONNREFUSED") return false;
    const again = await realFs.lstat(endpoint).catch(() => null);
    if (again === null || again.isSymbolicLink || again.ino !== st.ino || again.dev !== st.dev) return false;
    try {
      await realFs.unlink(endpoint);
      return true;
    } catch {
      return false;
    }
  }
};

// src/sec/winAcl.ts
import { execFile } from "node:child_process";
import { join as join4 } from "node:path";
var WinAclError = class extends Error {
  code;
  constructor(code) {
    super(`winAcl: exit code ${code}`);
    this.name = "WinAclError";
    this.code = code;
  }
};
var SID_RE2 = /^S-1-[0-9]+(?:-[0-9]+)+$/;
var WHOAMI_SID_RE = /"(S-1-[0-9]+(?:-[0-9]+)+)"\s*$/;
var WHOAMI_ARGV = ["/user", "/fo", "csv", "/nh"];
var GET_ACL_ARGV = ["-NoProfile", "-NonInteractive", "-Command", "(Get-Acl -LiteralPath $env:COWORK_ACL_PATH).Sddl"];
function createWinAcl(run) {
  const ok2 = async (file, args, env, o) => {
    const r = await (o?.timeoutMs === void 0 ? run(file, args, env) : run(file, args, env, { timeoutMs: o.timeoutMs }));
    if (r.code !== 0) throw new WinAclError(r.code);
    return r.stdout;
  };
  return {
    async currentUserSid(o) {
      const out = await ok2("whoami", WHOAMI_ARGV, {}, o);
      const m = WHOAMI_SID_RE.exec(out.toString("latin1"));
      if (m === null) throw new Error("winAcl: whoami printed no SID");
      return m[1];
    },
    async restrictToUser(file, sid, o) {
      if (!SID_RE2.test(sid)) throw new TypeError("winAcl: restrictToUser needs a SID");
      await ok2("icacls", [file, "/inheritance:r", "/grant:r", `*${sid}:F`], {}, o);
    },
    async protectDir(dir, sid, o) {
      if (!SID_RE2.test(sid)) throw new TypeError("winAcl: protectDir needs a SID");
      await ok2("icacls", [dir, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`, "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F", "/L"], {}, o);
    },
    async readSddl(file, o) {
      const out = await ok2("powershell.exe", GET_ACL_ARGV, { COWORK_ACL_PATH: file }, o);
      return out.toString("utf8").trim();
    }
  };
}
var SYSTEM32 = {
  whoami: ["System32", "whoami.exe"],
  icacls: ["System32", "icacls.exe"],
  "powershell.exe": ["System32", "WindowsPowerShell", "v1.0", "powershell.exe"]
};
var RUN_TIMEOUT_MS = 1e4;
function runTimeout(o) {
  const ms = o?.timeoutMs;
  if (ms === void 0) return RUN_TIMEOUT_MS;
  if (!(ms > 0)) return null;
  return Math.min(RUN_TIMEOUT_MS, Math.ceil(ms));
}
var execFileRunner = (file, args, env, o) => {
  const systemRoot = process.env["SystemRoot"] ?? process.env["windir"];
  const rel = SYSTEM32[file];
  const timeout = runTimeout(o);
  if (systemRoot === void 0 || rel === void 0 || timeout === null) return Promise.resolve({ code: -1, stdout: Buffer.alloc(0) });
  const childEnv = { SystemRoot: systemRoot, PATH: process.env["PATH"] ?? "" };
  if (env["COWORK_ACL_PATH"] !== void 0) childEnv["COWORK_ACL_PATH"] = env["COWORK_ACL_PATH"];
  return new Promise((resolve) => {
    execFile(
      join4(systemRoot, ...rel),
      [...args],
      { shell: false, windowsHide: true, timeout, env: childEnv, encoding: "buffer" },
      (err, stdout) => {
        const out = Buffer.isBuffer(stdout) ? stdout : Buffer.alloc(0);
        if (err === null) resolve({ code: 0, stdout: out });
        else resolve({ code: typeof err.code === "number" ? err.code : -1, stdout: out });
      }
    );
  });
};
var realWinAcl = createWinAcl(execFileRunner);

// src/claude/client/hookCore.ts
var machineClock = { monoMs: machineMonoMs, wallMs: () => realClock.wallMs(), sleep: (ms) => realClock.sleep(ms) };
var NOTICE_EVENTS = /* @__PURE__ */ new Set(["SessionStart", "UserPromptSubmit", "SubagentStart", "PostToolUse", "PostToolUseFailure"]);
var QUIET = Object.freeze({ exit: 0, evidenceDelivered: false });
var POLL_MS2 = 50;
var sha256hex2 = (s) => createHash3("sha256").update(s, "utf8").digest("hex");
var isRecord3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
async function readStatus(fs, coworkDir) {
  try {
    const v = JSON.parse((await fs.readFile(join5(coworkDir, "status.json"))).toString("utf8"));
    if (!isRecord3(v) || !Number.isFinite(v["heartbeat_mono_ms"]) || !Number.isFinite(v["loop_period_ms"])) return null;
    return { heartbeat_mono_ms: v["heartbeat_mono_ms"], loop_period_ms: v["loop_period_ms"], state: typeof v["state"] === "string" ? v["state"] : "" };
  } catch {
    return null;
  }
}
var isDown = (s, now) => s === null || now - s.heartbeat_mono_ms > 3 * s.loop_period_ms || s.heartbeat_mono_ms > now + s.loop_period_ms;
async function within(p, deadline) {
  let settled = false;
  void p.then(() => {
    settled = true;
  }, () => {
    settled = true;
  });
  while (!settled && !deadline.expired()) await deadline.clock.sleep(Math.min(deadline.remainingMs(), POLL_MS2));
}
var HANDSHAKE_RECORD = "handshake.jsonl";
var HANDSHAKE_RECORD_MAX_BYTES = 65536;
async function recordHandshakeFailures(fs, coworkDir, whys, monoMs) {
  const counts = /* @__PURE__ */ new Map();
  for (const w of whys) counts.set(w, (counts.get(w) ?? 0) + 1);
  const text = [...counts].map(([why, count]) => `${canonicalJsonLine({ code: "SEC_IPC_HANDSHAKE_FAILED", count, mono_ms: Math.floor(monoMs), side: "hook", why })}
`).join("");
  try {
    const dir = join5(coworkDir, "tmp");
    const p = join5(dir, HANDSHAKE_RECORD);
    const st = await fs.lstat(p);
    if (st !== null && (st.isSymbolicLink || !st.isFile || st.size >= HANDSHAKE_RECORD_MAX_BYTES)) return;
    await fs.mkdirp(dir, 448);
    await fs.appendFile(p, Buffer.from(text, "utf8"));
  } catch {
  }
}
function targetOf(input, platform, probe2) {
  const ti = input.tool_input;
  if (!isRecord3(ti)) return null;
  const fp = typeof ti["file_path"] === "string" ? ti["file_path"] : typeof ti["notebook_path"] === "string" ? ti["notebook_path"] : null;
  if (fp === null) return null;
  return canonRoot((platform === "win32" ? win325 : posix6).resolve(input.cwd, fp), probe2, platform);
}
async function runCore(event, input, repo, evidence, env, io, deps) {
  const userText = repo.dataDir === "" ? null : await deps.fs.readFile(join5(repo.dataDir, "user.json")).then((b) => b.toString("utf8"), () => null);
  const prefs = readUserJson(userText);
  const lang = loaderLang(prefs.language, env.osLocale);
  const gating = event === "PreToolUse";
  const deadline = new Deadline(deps.clock, Number(env.startNs / 1000000n), event === "SessionStart" ? C.LOADER_DEADLINE_SESSION_START_MS : C.LOADER_DEADLINE_MS);
  const emit = async (out) => {
    io.stdout(out.stdout);
    io.stderr(out.stderr);
    await io.flush();
    return out.exit;
  };
  if (gatingClass(event, input.tool_name) === "agent") {
    const denied = await worktreeDenied(input.tool_name, input.tool_input, await agentDefRoots(repo.root, env.home, deps.fs, env.env, env.platform), deps.fs);
    const out = denied ? { exit: 2, stdout: "", stderr: renderClaude("WORKTREE_DENY", {}, lang, "deny") } : { exit: 0, stdout: "", stderr: "" };
    return { exit: await emit(out), evidenceDelivered: false };
  }
  const copy = event === "SessionStart" && repo.dataDir !== "" ? copyRuntime(env.pluginRoot, repo.dataDir, PLUGIN_VERSION, deps.fs, deps.random).catch(() => "failed") : null;
  const hits = event === "SessionStart" ? await staticPolicyCheck(repo.root, { fs: deps.fs, platform: env.platform, home: env.home, env: env.env }) : [];
  const seatKey = seatKeyOf(env.env, env.ppid);
  const socket = env.env["CLAUDE_CODE_MESSAGING_SOCKET"];
  const payload = buildPayload(input, repo, {
    messaging_present: typeof socket === "string" && socket !== "",
    static_policy_hits: hits,
    evidence,
    target: targetOf(input, env.platform, deps.probe)
  });
  const h = {
    seat_key: seatKey,
    claude_pid: env.ppid,
    session_id: input.session_id,
    prompt_id: input.prompt_id,
    agent_id: input.agent_id,
    agent_type: input.agent_type,
    permission_mode: input.permission_mode,
    repo_root: repo.root,
    plugin_version: PLUGIN_VERSION,
    hook_proto: HOOK_PROTO
  };
  const failedHandshakes = [];
  const outcome = await (async () => {
    const status = await readStatus(deps.fs, repo.coworkDir);
    let reachable = true;
    if (isDown(status, deps.clock.monoMs())) {
      const branch = await headBranch(repo.gitdir, deps.fs);
      if (branch === null || repo.dataDir === "") {
        reachable = false;
      } else {
        await spawnDaemon({ repoRoot: repo.root, branch }, {
          fs: deps.fs,
          spawner: deps.spawner,
          env: env.env,
          pluginRoot: env.pluginRoot,
          dataDir: repo.dataDir,
          version: PLUGIN_VERSION,
          passthrough: prefs.envPassthrough
        }).catch(() => {
        });
      }
    }
    const conn = reachable ? await openSession(repo, {
      fs: deps.fs,
      ipc: deps.ipc,
      random: deps.random,
      platform: env.platform,
      uid: deps.uid,
      acl: deps.acl,
      env: env.env,
      onHandshakeFail: (why) => {
        failedHandshakes.push(why);
      }
    }, deadline) : null;
    if (conn === null) {
      if (gating) return { exit: await emit(encodeOutput(event, { g4: true, lang })), evidenceDelivered: false };
      if (!NOTICE_EVENTS.has(event)) return QUIET;
      const episode = status === null ? "missing" : String(status.heartbeat_mono_ms);
      const seen = join5(repo.coworkDir, "tmp", `seen-${(/^[0-9a-f]{64}$/.test(seatKey) ? seatKey : sha256hex2(seatKey)).slice(0, 8)}`);
      if (await deps.fs.readFile(seen).then((b) => b.toString("utf8"), () => null) === episode) return QUIET;
      await deps.fs.mkdirp(join5(repo.coworkDir, "tmp"), 448).then(() => deps.fs.writeFile(seen, Buffer.from(episode, "utf8"))).catch(() => {
      });
      const text = renderClaude(claudeTemplateOf("DAEMON_DOWN"), {}, lang);
      const notice = { t: "reply", batch_id: "", decision: "context", text, system: text, events: [], cursor: 0 };
      return { exit: await emit(encodeOutput(event, notice)), evidenceDelivered: false };
    }
    const frame = { t: "hook", event, h, payload };
    const reply = await request(conn, frame, deadline);
    if (reply === "timeout" || reply.t !== "reply") {
      conn.close();
      return gating ? { exit: await emit(encodeOutput(event, { g4: true, lang })), evidenceDelivered: false } : QUIET;
    }
    const exit = await emit(encodeOutput(event, reply));
    if (!(env.env["COWORK_TEST_KILL_BEFORE_PRINTED"] === "1")) conn.send({ t: "printed", batch_id: reply.batch_id });
    conn.close();
    return { exit, evidenceDelivered: evidence !== null };
  })();
  if (failedHandshakes.length > 0) await recordHandshakeFailures(deps.fs, repo.coworkDir, failedHandshakes, deps.clock.monoMs());
  if (copy !== null) await within(copy, deadline);
  return outcome;
}
async function main(event, json, repo, evidence, env) {
  const drain = (w) => new Promise((resolve) => {
    w.write("", () => resolve());
  });
  const io = {
    stdout: (s) => {
      if (s !== "") process.stdout.write(s);
    },
    stderr: (s) => {
      if (s !== "") process.stderr.write(s);
    },
    flush: async () => {
      await Promise.all([drain(process.stdout), drain(process.stderr)]);
    }
  };
  const deps = {
    fs: realFs,
    ipc: realIpc,
    clock: machineClock,
    random: realRandom,
    spawner: realSpawner,
    acl: realWinAcl,
    uid: process.getuid?.() ?? null,
    probe: realRootProbe
  };
  let lang = "en";
  try {
    const dataDir = resolveDataDir(env.env, env.home, env.platform, env.pluginRoot);
    const userText = dataDir === null ? null : await deps.fs.readFile(join5(dataDir, "user.json")).then((b) => b.toString("utf8"), () => null);
    lang = loaderLang(readUserJson(userText).language, env.osLocale);
    const live = {
      root: repo.root,
      gitdir: repo.gitdir,
      coworkDir: join5(repo.gitdir, "cowork"),
      dataDir: dataDir ?? "",
      endpointRoot: endpointRoot(repo.gitdir, deps.probe, env.platform)
    };
    return await runCore(event, parseHookInput(event, json), live, evidence, env, io, deps);
  } catch {
    const out = encodeOutput(event, { g4: true, lang });
    io.stderr(out.stderr);
    await io.flush();
    return { exit: out.exit, evidenceDelivered: false };
  }
}

// src/entry/core.ts
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && process.argv.slice(2).includes("--version")) {
  process.stdout.write(`cowork-sync core ${PLUGIN_VERSION}
`);
}
export {
  main
};
