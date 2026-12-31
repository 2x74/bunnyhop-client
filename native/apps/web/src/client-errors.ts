// The sending half of client error reports (apps/api/src/client-errors.ts, POST /client-error): an uncaught error or
// promise rejection in this page, so a feature that breaks for everyone on one browser is seen without anyone writing in.
// At most MAX_REPORTS per page load, each error once, sent with sendBeacon and never answered.
//
// WHAT LEAVES THE PAGE. The message, the stack's functions and file names (or, for code that is in no file, what kind of
// place it was in: placeName), the game version and one word for the screen.
// No id, address, setting or page link. The server cleans the message again, but it can't know a player's name when it
// sees one, so the cleaning starts here (scrub): links and paths, query strings, tokens and ids, emails, quoted text
// (JSON errors quote what they choked on, chat included), the names of the player and of everyone in the room. An
// error the API answered with is only its status and code: its sentence is written for the player and may name one.
// The privacy page says this (privacy.html, "Fair play and automated decisions"): change both together.
//
// DOM-free but for listenForErrors (test/client-errors.test.ts).

import { API_URL } from "./api";
import { CHUNK_ERROR } from "./start-error";
import { VERSION } from "./version";

export const MAX_REPORTS = 3;
/** The server drops a longer body. */
const MAX_BODY = 4096;
const MAX_FRAMES = 8;

export interface Report {
  kind: "error" | "rejection";
  message: string;
  stack: string;
  build: string;
  screen: string;
  n: number;
}

/** `s` without anything that could be a player's. `names`: everyone whose name this page knows. */
export function scrub(s: string, names: readonly string[] = []): string {
  let t = s.slice(0, 2000);
  // A JSON error quotes the text it failed on, quotes inside it included: from the first quote to the last.
  if (/JSON/i.test(t)) t = t.replace(/["'`][^]*["'`]/, '"…"');
  for (const name of [...names].filter((x) => x.trim().length > 1).sort((a, b) => b.length - a.length)) t = t.split(name).join("<name>");
  t = t.replace(/[\s\p{Cc}]+/gu, " ").trim();
  // Links and paths: only a script's file name says something.
  t = t.replace(/(?:\b(?:https?|wss?|blob|file|data|wasm):|(?<![\w<])\/)[^\s"'`)]+/gi, (u) => /[\w.-]{1,80}\.(?:js|css|wasm)(?=$|[?#:])/.exec(u)?.[0] ?? "<url>");
  t = t.replace(/[?&][\w.-]+=[^\s"'`)]*/g, "").replace(/\b[\w-]*(?:token|key|code|secret|session|password|auth)[\w-]*\s*[=:]\s*\S+/gi, "<id>");
  t = t.replace(/[^\s@"'<>]{1,64}@[^\s@"'<>]{1,64}/g, "<email>");
  // Safari quotes the code that failed, "(evaluating 'lb.entries[0].time')": its names stay, what it passes doesn't.
  t = t.replace(/\(evaluating ['"`](.*)['"`]\)/, (_q, code: string) => `(evaluating '${codePath(code)}')`);
  // Quoted text stays only where the browser quotes code: reading 'x', property "x", method 'x'.
  t = t.replace(/(\b(?:reading|setting|property|method|variable|on|evaluating)\s+)?("[^"]*"|'[^']*'|`[^`]*`)/g, (_q, before: string | undefined, q: string) => `${before ?? ""}${before && /^.[\w$.#-]{1,40}.$/.test(q) ? q : '"…"'}`);
  // Ids and tokens: ten or more letters and digits mixed, unless it's a script (index-DX3kd92_.js).
  t = t.replace(/[\w-]{10,}(\.(?:js|css|wasm)\b)?/g, (x, asset) => (asset || !/\d/.test(x) ? x : "<id>"));
  return t.slice(0, 400);
}

/** The names in a piece of script, "lb.entries[0].time('x')" as "lb.entries.0.time": no text, at most 40 characters. */
const codePath = (code: string): string =>
  code.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "").replace(/\([^()]*\)/g, "").replace(/\?\./g, ".").replace(/\[(\w+)\]/g, ".$1").replace(/\[\]/g, "").replace(/[^\w$.]+/g, "-").replace(/^-+|-+$/g, "").slice(-40) || "code";

/**
 * Where a stack line, or an error event's file, is when it names no script file: code written into the page (ours or
 * something the browser added to it), built from text, or none of these. As a file name, which is what the server keeps.
 */
function placeName(line: string): string {
  if (/user-script/i.test(line)) return "user-script.js";
  if (/\beval\b|<anonymous>|\bFunction\b/.test(line)) return "eval.js";
  const link = /\b(blob|data|about|https?):[^\s)]*/i.exec(line);
  if (link) return /^http/i.test(link[1]) ? (/^https?:\/\/(?:[\w-]+\.)*(?:bunnyhop\.lol|localhost)(?=[:/]|$)/i.test(link[0]) ? "page.js" : "other-site.js") : `${link[1].toLowerCase()}.js`;
  return /\[native code\]/.test(line) ? "native.js" : "unnamed.js";
}

/** The browser's own word on where an error was thrown (ErrorEvent), for one whose stack says nothing. */
export interface ErrorPlace {
  file?: string;
  line?: number;
  column?: number;
}

/** Up to two lines for a stack without a script's file name (scrubStack's rules leave none of it), then the event's. */
function placesOf(stack: string, place: ErrorPlace | undefined): string {
  const out: string[] = [];
  const lines = stack.split("\n").filter((l) => l.trim());
  // (Chrome's stacks start with the message, and its places are the "at" lines.)
  const frames = lines.filter((l) => /^\s+at\s/.test(l));
  for (const line of frames.length || /^\w*Error\b/.test(stack) ? frames : lines) {
    const fn = /^\s*(?:at\s+)?([\w$.]{1,60})\s*[(@]/.exec(line)?.[1];
    const where = `${placeName(line)}:${/:(\d{1,8}(?::\d{1,8})?)\)?\s*$/.exec(line)?.[1] ?? 0}`;
    out.push(fn ? `at ${fn} (${where})` : `at ${where}`);
    if (out.length === 2) break;
  }
  const script = place?.file ? (/([\w.-]{1,80}\.js)(?:[?/#]\S*)?$/.exec(place.file)?.[1] ?? placeName(place.file)) : place && !out.length ? "nowhere.js" : "";
  if (script) out.push(`at event (${script}:${place?.line ?? 0}:${place?.column ?? 0})`);
  return out.join("\n");
}

/** The stack as "at function (file:line:column)" lines: the message it starts with and every page address left out. */
export function scrubStack(stack: string): string {
  const out: string[] = [];
  for (const line of stack.split("\n").slice(0, 40)) {
    const at = /([\w.-]{1,80}\.(?:js|mjs|ts|wasm))(?:[?/][^\s:)]*)?(:wasm-function\[\d{1,7}\])?(:\w{1,10}(?::\d{1,8})?)\)?\s*$/.exec(line);
    if (!at) continue;
    const fn = /^\s*(?:at\s+(?:async\s+|new\s+)?)?([\w$.<>]{1,60})(?:\s\[as [\w$.]{1,60}\])?(?=\s*[(@])/.exec(line)?.[1];
    const where = `${at[1]}${at[2] ?? ""}${at[3]}`;
    out.push(fn ? `at ${fn} (${where})` : `at ${where}`);
    if (out.length === MAX_FRAMES) break;
  }
  return out.join("\n");
}

/** The error's own words, or null for what isn't a fault of the game or is handled elsewhere. `place`: the error event's. */
export function describeError(e: unknown, names: readonly string[], place?: ErrorPlace): { message: string; stack: string } | null {
  if (e === null || e === undefined) return null;
  if (typeof e !== "object") return typeof e === "string" && e.trim() && !CHUNK_ERROR.test(e) ? { message: scrub(e, names), stack: "" } : null;
  const x = e as { name?: unknown; message?: unknown; stack?: unknown; status?: unknown; code?: unknown };
  const stack = typeof x.stack === "string" ? x.stack : "";
  // A browser extension's own error.
  if (/-extension:\/\/|webkit-masked-url:/.test(`${stack.split("\n").slice(0, 4).join("\n")}\n${place?.file ?? ""}`)) return null;
  if (typeof x.status === "number" && typeof x.code === "string") return { message: `ApiError: ${x.status} ${scrub(x.code)}`, stack: scrubStack(stack) };
  if (typeof x.message !== "string") return { message: "Rejected with an object", stack: "" }; // (its contents could be anything)
  // A tab older than the deploy: update.ts reloads it. Aborted: a request or a sound the page itself gave up on.
  if (CHUNK_ERROR.test(x.message) || x.name === "AbortError") return null;
  const name = typeof x.name === "string" && /^\w{1,40}$/.test(x.name) ? x.name : "Error";
  const message = scrub(x.message, names);
  return { message: message.startsWith(name) ? message : `${name}: ${message}`, stack: scrubStack(stack) || placesOf(stack, place) };
}

export interface ReporterOptions {
  /** Posts the body; what sendBeacon does. */
  send: (body: string) => void;
  /** One word for where the player is. */
  screen: () => string;
  /** Names to keep out of the text: the player's own, the room's. */
  names: () => readonly string[];
}

/** Decides what to send: each error once, MAX_REPORTS per page. Never throws. */
export function errorReporter(o: ReporterOptions): (kind: Report["kind"], e: unknown, place?: ErrorPlace) => void {
  const seen = new Set<string>();
  let busy = false;
  const safe = <T>(f: () => T, or: T): T => {
    try {
      return f();
    } catch {
      return or;
    }
  };
  return (kind, e, place) => {
    if (busy || seen.size >= MAX_REPORTS) return;
    busy = true;
    safe(() => {
      const d = describeError(e, safe(o.names, []), place);
      if (!d?.message) return;
      const key = `${d.message}\n${d.stack.split("\n")[0]}`;
      if (seen.has(key)) return;
      seen.add(key);
      const screen = safe(o.screen, "");
      const report: Report = { kind, message: d.message, stack: d.stack, build: VERSION, screen: /^[a-z][a-z-]{0,23}$/.test(screen) ? screen : "", n: seen.size };
      const body = JSON.stringify(report);
      o.send(body.length <= MAX_BODY ? body : JSON.stringify({ ...report, stack: "" }));
    }, undefined);
    busy = false;
  };
}

let reportNow: ReturnType<typeof errorReporter> | null = null;
/** A fault that throws nothing (the graphics driver restarted): sent like an error. */
export const reportFault = (message: string): void => reportNow?.("error", new Error(message));

/** main.ts, before anything loads lazily. Nothing on a build without the API or on the dev server. */
export function listenForErrors(o: Omit<ReporterOptions, "send">): void {
  if (!API_URL || import.meta.env?.DEV || typeof navigator.sendBeacon !== "function") return;
  const report = errorReporter({ ...o, send: (body) => void navigator.sendBeacon(`${API_URL}/client-error`, body) });
  reportNow = report;
  // (A picture or script that didn't load has no `error`: describeError drops it.)
  addEventListener("error", (e) => report("error", e.error, { file: e.filename, line: e.lineno, column: e.colno }));
  addEventListener("unhandledrejection", (e) => report("rejection", e.reason));
}
