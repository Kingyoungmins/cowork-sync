// <define:__COWORK_LOADER_TEXTS__>
var define_COWORK_LOADER_TEXTS_default = { G4: { en: "cowork-sync is not running on this PC, so edits in this live repo are paused. It restarts automatically; if not, the user can run /cowork doctor or /cowork pause.", ko: "이 PC에서 cowork-sync 가 실행 중이 아니어서 이 라이브 저장소의 편집이 멈췄습니다. 자동으로 다시 시작되며, 그렇지 않으면 사용자가 /cowork doctor 나 /cowork pause 를 실행할 수 있습니다." }, PAUSED: { en: "cowork-sync is paused for this repo by the user; edits are not coordinated.", ko: "이 저장소의 cowork-sync 는 사용자가 일시 중지했습니다. 편집은 조율되지 않습니다." }, HOOK_LOAD_FAIL: { en: "[cowork-sync] This edit was not made: cowork-sync's hook code ({v}) failed to load on this PC, so edits in this live repo are paused. This user can run /cowork doctor, or /cowork pause to continue without coordination.", ko: "[cowork-sync] 편집이 적용되지 않았습니다: 이 PC에서 cowork-sync 훅 코드({v})를 불러오지 못해 이 라이브 저장소의 편집이 멈췄습니다. 이 사용자는 /cowork doctor 를 실행하거나, /cowork pause 로 조율 없이 계속할 수 있습니다." } };

// src/entry/hook.ts
import { createHash, createHmac } from "node:crypto";
import { appendFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";
var startNs = process.hrtime.bigint();
var env = process.env;
var event = process.argv[2];
var gating = event === "PreToolUse";
var win = process.platform === "win32";
var P = win ? win32 : posix;
var lang = "en";
var evidence = null;
var tryOr = (f, otherwise) => {
  try {
    return f();
  } catch {
    return otherwise;
  }
};
var exit = (code, stdout = "", stderr = "") => {
  const e = evidence;
  if (e !== null) tryOr(() => mkdirSync(P.dirname(e.file), { recursive: true, mode: 448 }), void 0);
  if (e !== null) tryOr(() => appendFileSync(e.file, e.line, { mode: 384 }), void 0);
  if (stdout !== "") tryOr(() => writeSync(1, stdout), 0);
  if (stderr !== "") tryOr(() => writeSync(2, stderr), 0);
  return process.exit(code);
};
var fail = () => gating && !(env["COWORK_TEST_MUTANT"] === "M08") ? exit(2, "", define_COWORK_LOADER_TEXTS_default.G4[lang]) : exit(0);
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
var absolute = (p) => p !== void 0 && p !== "" && !/^[\\/]{2}/.test(p) && p !== "/dev" && !p.startsWith("/dev/") && (win ? /^[A-Za-z]:[\\/]/.test(p) : p.startsWith("/"));
var pluginId = (root) => {
  const c = root.split(/[\\/]+/).filter((x) => x !== "").slice(-5);
  const ok = /^(?:[\\/]|[A-Za-z]:[\\/])/.test(root) && c.length === 5 && c[0] === "plugins" && c[1] === "cache" && !c.slice(2).some((x) => x === "." || x === "..");
  return ok ? `${c[3]}-${c[2]}`.replace(/[^A-Za-z0-9_-]/gu, "-") : null;
};
var trimSep = (p) => p.length > (win && /^[A-Za-z]:[\\/]/.test(p) ? 3 : 1) && (p.endsWith("/") || win && p.endsWith("\\")) ? p.slice(0, -1) : p;
var pluginRoot = env["CLAUDE_PLUGIN_ROOT"] || P.dirname(P.dirname(fileURLToPath(import.meta.url)));
var given = env["CLAUDE_PLUGIN_DATA"];
var id = pluginId(pluginRoot);
var config = env["CLAUDE_CONFIG_DIR"];
var rawDir = given ? absolute(given) ? given : null : id === null ? null : P.join(absolute(config) ? config : P.join(homedir(), ".claude"), "plugins", "data", id);
var normDir = rawDir === null ? null : trimSep(P.normalize(rawDir));
var dataDir = normDir !== null && absolute(normDir) ? normDir : null;
var userLanguage = dataDir === null ? null : tryOr(() => JSON.parse(readFileSync(P.join(dataDir, "user.json"), "utf8").replace(/^\u{FEFF}/u, ""))?.language, null);
var osLocale = tryOr(() => Intl.DateTimeFormat().resolvedOptions().locale, null);
lang = ["en", "ko", "zh-CN", "ja", "fr", "es"].includes(userLanguage) ? userLanguage === "ko" ? "ko" : "en" : osLocale !== null && /^ko(?:$|[-_.@])/i.test(osLocale) ? "ko" : "en";
var exists = (p) => tryOr(() => lstatSync(p, { throwIfNoEntry: false }) !== void 0, false);
var isDir = (p) => tryOr(() => lstatSync(p, { throwIfNoEntry: false })?.isDirectory() === true, false);
var text = (p) => tryOr(() => readFileSync(p, "utf8"), null);
var firstLine = (s) => (s ?? "").split(/\r?\n/)[0] ?? "";
var strip = (p) => P.parse(p).root + p.slice(P.parse(p).root.length).replace(win ? /[\\/]+$/ : /\/+$/, "");
var real = (cur, rest) => {
  try {
    if (exists(cur)) return rest.length === 0 ? realpathSync.native(cur) : P.join(realpathSync.native(cur), ...rest);
  } catch (e) {
    if (!["ENOENT", "ENOTDIR", "ELOOP"].includes(e?.code)) throw e;
  }
  return P.dirname(cur) === cur ? rest.length === 0 ? cur : P.join(cur, ...rest) : real(P.dirname(cur), [P.basename(cur), ...rest]);
};
var canon = (p) => {
  const out = real(strip(win ? p.replace(/\//g, "\\") : p), []);
  return (win ? out.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_m, d) => `${d.toLowerCase()}:`) : out).normalize("NFC");
};
var worktreeNote = (dir, dotgit) => {
  const m = /^gitdir:[ \t]*(.*?)[ \t]*$/.exec(firstLine(text(dotgit)));
  const gitdir = m === null || m[1] === "" ? null : P.resolve(dir, m[1]);
  if (gitdir === null || !exists(gitdir)) return null;
  const parts = gitdir.split(/[\\/]+/);
  const above = (i) => P.resolve(gitdir, ...parts.slice(i).map(() => ".."));
  const sub = parts.findIndex((c, i) => i > 0 && c === "modules" && exists(P.join(above(i), "HEAD")));
  const commondir = firstLine(text(P.join(gitdir, "commondir"))).trim();
  const common = sub > 0 ? above(sub) : commondir === "" ? gitdir : P.resolve(gitdir, commondir);
  return exists(P.join(common, "cowork", "live")) ? sub > 0 ? "WT_SUBMODULE" : "WT_NOTE" : null;
};
var findRepo = (start) => {
  for (let dir = strip(win ? start.replace(/\//g, "\\") : start); ; dir = P.dirname(dir)) {
    const dotgit = P.join(dir, ".git");
    if (exists(dotgit)) return isDir(dotgit) ? { root: canon(dir), gitdir: canon(dotgit) } : { note: worktreeNote(dir, dotgit) };
    if (P.dirname(dir) === dir) return null;
  }
};
var TOKEN = /[ \t\n]|\\\n|#[^\n]*|'([^']*)'?|"((?:\\[\s\S]|[^"\\])*)"?|\\([\s\S])|[\s\S]/g;
var shellWords = (s) => {
  const words = [];
  let cur = null;
  for (let m = TOKEN.exec(s); m !== null; m = TOKEN.exec(s)) {
    const t = m[0];
    if (t === " " || t === "	" || t === "\n") {
      if (cur !== null) words.push(cur);
      cur = null;
    } else if (t[0] === "#" && cur !== null) {
      cur += "#";
      TOKEN.lastIndex = m.index + 1;
    } else if (t !== "\\\n" && t[0] !== "#") {
      cur = (cur ?? "") + (m[1] ?? (m[2] === void 0 ? m[3] ?? t : m[2].replace(/\\([$`"\\\n])/g, (_x, c) => c === "\n" ? "" : c)));
    }
  }
  return cur === null ? words : [...words, cur];
};
var sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");
var flatLine = (o) => `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${JSON.stringify(o[k])}`).join(",")}}`;
var run = async () => {
  const json = JSON.parse(readFileSync(0, "utf8"));
  if (typeof json?.cwd !== "string") throw new TypeError("hook input: cwd");
  const edit = gating && ["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(json.tool_name);
  const file = edit ? typeof json.tool_input?.file_path === "string" ? json.tool_input.file_path : json.tool_input?.notebook_path : void 0;
  const repo = findRepo(canon(typeof file === "string" ? P.resolve(json.cwd, file) : json.cwd));
  const context = (s) => JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: s } });
  if (repo === null) return exit(0);
  if ("note" in repo) return exit(0, repo.note !== null && (edit || event === "SessionStart" || event === "SubagentStart") ? context(`[cowork-sync] ${repo.note}`) : "");
  const marker = text(`${repo.gitdir}/cowork/live`);
  const fold = (s) => win || process.platform === "darwin" ? s.toLowerCase() : s;
  const state = marker === null || fold(firstLine(marker)) !== fold(repo.root) ? "nonlive" : exists(`${repo.gitdir}/cowork/paused`) ? "paused" : "live";
  let record = null;
  if (event === "UserPromptExpansion" && json.expansion_type === "slash_command" && ["cowork", "cowork-sync:cowork"].includes(json.command_name)) {
    const words = shellWords(typeof json.command_args === "string" ? json.command_args : "");
    const verb = words[0] ?? "";
    const paused = `${repo.gitdir}/cowork/paused`;
    if (verb === "pause") tryOr(() => mkdirSync(P.dirname(paused), { recursive: true }), void 0);
    if (verb === "pause") tryOr(() => writeFileSync(paused, "", { flag: "wx" }), void 0);
    if (verb === "resume") tryOr(() => unlinkSync(paused), void 0);
    const acting = ["start", "stop", "pause", "resume", "save", "done", "resolve", "review", "revert", "release", "recover", "uninstall"].includes(verb);
    if (typeof json.prompt_id === "string" && acting && !(typeof json.prompt === "string" && /cws-[0-9a-f]{16}/.test(json.prompt))) {
      const socket = env["CLAUDE_CODE_MESSAGING_SOCKET"];
      const argsSha256 = sha256(words.slice(1).map((w) => JSON.stringify(w.replace(/\s+/g, " "))).join(" "));
      record = { args_sha256: argsSha256, mono_ns: String(startNs), prompt_id: json.prompt_id, seat_key: socket ? sha256(socket) : String(process.ppid), used: false, verb };
      const key = dataDir === null ? null : tryOr(() => readFileSync(P.join(dataDir, "ipc.key")), null);
      const tag = key !== null && key.length === 32 ? { tag: createHmac("sha256", key).update("evidence" + flatLine(record)).digest("hex") } : {};
      evidence = { file: `${repo.gitdir}/cowork/tmp/evidence.jsonl`, line: flatLine({ ...record, ...tag }) + "\n" };
    }
  }
  if (state !== "live") return exit(0, state === "paused" && (event === "SessionStart" || event === "UserPromptSubmit") ? context(define_COWORK_LOADER_TEXTS_default.PAUSED[lang]) : "");
  const core = await import("./core.js").catch(() => null);
  if (core === null) return gating ? exit(2, "", define_COWORK_LOADER_TEXTS_default.HOOK_LOAD_FAIL[lang].replace("{v}", "0.2.0-preview")) : exit(0);
  const coreEnv = { env, ppid: process.ppid, pluginRoot, startNs, platform: process.platform, home: homedir(), osLocale };
  const outcome = await core.main(event, json, { root: repo.root, gitdir: repo.gitdir }, record, coreEnv);
  if (outcome.evidenceDelivered) evidence = null;
  return exit(outcome.exit);
};
if (event === "--version") process.stdout.write("cowork-sync hook 0.2.0-preview\n");
else if (event !== void 0) void run().catch(fail);
