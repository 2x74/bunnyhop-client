// The quick actions' list, DOM-free but for its storage: the game's own (each a chat command), less the ones taken off, and
// the player's. A line is what you would type in the chat; two or more commands go in one, "!usp; !ss". Kept on the device.

import { findChatCommand, parseChatLine, type ChatWhere } from "../../chat-commands";
import { worksIn } from "../../chat-help";
import { prefs } from "../../ui/settings";
import { says } from "./commands";

export interface QuickAction {
  /** The game's own have one. */
  id?: string;
  name: string;
  line: string;
  /** A switch, and whether it is on: a tap sends the line with "on" or "off". (Alone, some open a dialog made for a computer.) */
  on?: () => boolean;
}

const layout = () => prefs.get().hud.layout;

export const DEFAULTS: readonly (QuickAction & { id: string })[] = [
  { id: "guns", name: "Guns", line: "!guns" },
  { id: "setstart", name: "Set start", line: "!ss" },
  { id: "clearstart", name: "Clear start", line: "!clearstart" },
  { id: "practice", name: "Practice", line: "!practice" },
  { id: "save", name: "Save spot", line: "!save" },
  { id: "tele", name: "Load spot", line: "!tele" },
  { id: "noclip", name: "Noclip", line: "!noclip" },
  { id: "trainer", name: "Strafe trainer", line: "!strafetrainer", on: () => layout().strafeTrainer.on },
  { id: "ghosts", name: "Ghosts", line: "!ghosts", on: () => prefs.get().showGhost },
  { id: "ssj", name: "Jump stats", line: "!ssj", on: () => prefs.get().hud.ssj.chat },
  { id: "jhud", name: "JHUD", line: "!jhud", on: () => layout().jhud.on },
  { id: "wr", name: "World record", line: "!wr" },
  { id: "pb", name: "Your best", line: "!pb" },
  { id: "triggers", name: "Show triggers", line: "!showtriggers" },
  { id: "fb", name: "Fullbright", line: "!fb" },
  { id: "rtv", name: "Vote map", line: "!rtv" },
  { id: "spec", name: "Spectate", line: "!spec" },
  { id: "hide", name: "Hide players", line: "!hide" },
];

export const MINE_MAX = 24;
export const NAME_MAX = 24;
export const LINE_MAX = 120;

interface Stored {
  /** The game's own that were taken off, by id. */
  off: string[];
  mine: QuickAction[];
}

const KEY = "bunnyhop:quick";

/** Anything read back as a whole list. */
export function clean(raw: unknown): Stored {
  const r = (raw && typeof raw === "object" ? raw : {}) as { off?: unknown; mine?: unknown };
  const off = Array.isArray(r.off) ? DEFAULTS.map((d) => d.id).filter((id) => (r.off as unknown[]).includes(id)) : [];
  const mine = (Array.isArray(r.mine) ? r.mine : [])
    .filter((m): m is QuickAction => !!m && typeof m.name === "string" && typeof m.line === "string" && !!m.line.trim())
    .slice(0, MINE_MAX)
    .map((m) => ({ name: m.name.trim().slice(0, NAME_MAX) || m.line.trim().slice(0, NAME_MAX), line: m.line.trim().slice(0, LINE_MAX) }));
  return { off, mine };
}

function load(): Stored {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return clean(null);
  }
}

/** What a tap on it sends. */
export const lineNow = (a: QuickAction): string => (a.on ? `${a.line} ${a.on() ? "off" : "on"}` : a.line);

/** A line's commands, in order. Words that aren't one are said in the chat, a ";" in them included. */
export const steps = (line: string): string[] =>
  line
    .split(/;\s*(?=[!/])/)
    .map((s) => s.trim())
    .filter(Boolean);

/** What was typed as the line it runs: a command written without its "!" gets it. */
export function lineOf(typed: string): string {
  const t = typed.trim().replace(/\s+/g, " ").slice(0, LINE_MAX);
  if (!t || /^[!/]/.test(t)) return t;
  const [word, ...rest] = t.split(" ");
  const c = findChatCommand(word);
  return c && !c.hidden && (!rest.length || c.args) ? `!${t}` : t;
}

/** The command a line starts with, when the game has it. */
const commandOf = (line: string) => {
  const p = parseChatLine(steps(line)[0] ?? "");
  return p ? findChatCommand(p.name) : undefined;
};

/** A name for a line that was given none: what its command does, else the line. */
export function nameFor(line: string): string {
  const c = steps(line).length === 1 && !/\s/.test(line) ? commandOf(line) : undefined;
  const t = c ? says(c) : line;
  return t.length <= NAME_MAX ? t : line.slice(0, NAME_MAX);
}

/** Whether the line does something here: a room's command needs a room, and so does something said. */
export function runsIn(line: string, where: ChatWhere): boolean {
  if (!/^[!/]/.test(line)) return where === "room";
  const c = commandOf(line);
  return !c || worksIn(c, where);
}

let now = load();

function keep(next: Stored): void {
  now = clean(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(now));
  } catch {
    /* private mode: lasts for the page */
  }
}

export const quickList = {
  /** What to show here, the game's own first. */
  get: (where: ChatWhere): QuickAction[] => [...DEFAULTS.filter((d) => !now.off.includes(d.id)), ...now.mine].filter((a) => runsIn(a.line, where)),
  full: (): boolean => now.mine.length >= MINE_MAX,
  /** Some of the game's own are off. */
  changed: (): boolean => now.off.length > 0,
  add(line: string, name = ""): boolean {
    const l = lineOf(line);
    if (!l || this.full()) return false;
    keep({ ...now, mine: [...now.mine, { name: name.trim() || nameFor(l), line: l }] });
    return true;
  },
  remove(a: QuickAction): void {
    keep(a.id ? { ...now, off: [...now.off, a.id] } : { ...now, mine: now.mine.filter((m) => m !== a) });
  },
  /** The game's own, all of them again. */
  restore(): void {
    keep({ ...now, off: [] });
  },
};
