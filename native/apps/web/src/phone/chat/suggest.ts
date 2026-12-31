// What the phone's chat offers while a command is typed: "!sp" -> !spec, "!spec " -> the players here. Commands, their
// words and their arguments come from the registry (commands.ts); the known maps and names from the caller. DOM-free.

import type { ChatCommand, ChatWhere } from "../../chat-commands";
import { editDistance } from "../../chat-help";
import { phoneCommands, says } from "./commands";

/** Values that can stand in an argument, by what its placeholder is called ("<map>", "[player]"). */
export interface Known {
  maps: readonly { name: string; note?: string }[];
  players: readonly string[];
  friends: readonly string[];
}

export interface Suggestion {
  /** The input after a tap on it. */
  fill: string;
  label: string;
  /** Arguments still to come, as the help writes them. */
  args?: string;
  note?: string;
}

/** Most rows at once. */
export const MAX = 8;

/** How well a typed name fits a command (lower is better), or null. */
export function fit(c: ChatCommand, q: string): number | null {
  if (!q) return 5;
  if (c.name === q) return 0;
  if (c.aliases?.includes(q)) return 1;
  if (c.name.startsWith(q)) return 2;
  if (c.aliases?.some((a) => a.startsWith(q))) return 3;
  if (q.length < 2) return null;
  if (c.name.includes(q)) return 4;
  if (q.length >= 3 && says(c).toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 5;
  return null;
}

/** `list` by how well `q` fits, the registry's order between equals (a room's own commands first). Nothing fits: near misses. */
export function rank(list: readonly ChatCommand[], q: string, where: ChatWhere): ChatCommand[] {
  const lead = (c: ChatCommand) => (where === "room" && c.group === "server" ? 0 : 2) + (c.panelOnly || !c.group ? 1 : 0);
  const sorted = (rows: { c: ChatCommand; s: number }[]) => rows.sort((a, b) => a.s - b.s || lead(a.c) - lead(b.c)).map((x) => x.c);
  const hits = list.flatMap((c) => {
    const s = fit(c, q);
    return s === null ? [] : [{ c, s }];
  });
  if (hits.length || q.length < 3) return sorted(hits);
  return sorted(
    list.flatMap((c) => {
      const s = Math.min(...[c.name, ...(c.aliases ?? [])].map((n) => editDistance(q, n)));
      return s <= (q.length > 5 ? 2 : 1) ? [{ c, s }] : [];
    }),
  );
}

/** Placeholders for something only the player knows: nothing to offer. */
const FREE = new Set(["value", "name", "message", "topic", "n"]);
const KINDS: Record<string, keyof Known> = { map: "maps", player: "players", "player name": "players", friend: "friends" };

/** "[player|all] [style] [main|bonus]" as its places, each with the choices written in it. */
export function places(args: string): string[][] {
  return [...args.matchAll(/[<[]([^>\]]+)[>\]]|\S+/g)].map((m) => (m[1] !== undefined ? m[1].split("|") : m[0].split("|").map((w) => `=${w}`)));
}

interface Choice {
  text: string;
  note?: string;
}

function choices(place: readonly string[], known: Known): Choice[] {
  return place.flatMap((o): Choice[] => {
    // (A bare word is typed as it stands: "map|run" in !send, unlike "<map>".)
    if (o.startsWith("=")) return [{ text: o.slice(1) }];
    const kind = KINDS[o];
    if (kind === "maps") return known.maps.map((m) => ({ text: m.name, note: m.note }));
    if (kind) return known[kind].map((n) => ({ text: n }));
    // (A phone has one style, so "[style]" is never a choice.)
    return /^[a-z]+$/.test(o) && !FREE.has(o) && o !== "style" ? [{ text: o }] : [];
  });
}

const isName = (place: readonly string[]) => place.some((o) => KINDS[o] === "players" || KINDS[o] === "friends");

/** A choice's fit to what is typed: the whole, its start, the start of one of its words, anywhere in it. */
function choiceFit(text: string, q: string): number | null {
  const t = text.toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 1;
  if (t.split(/[\s_.-]+/).some((w) => w.startsWith(q))) return 2;
  return t.includes(q) ? 3 : null;
}

function argument(cmd: ChatCommand, head: string, typed: string, known: Known): Suggestion[] {
  const all = places(cmd.args ?? "");
  let done = "";
  let rest = typed.replace(/^\s+/, "");
  for (let i = 0; i < all.length; i++) {
    const last = i === all.length - 1;
    const list = choices(all[i], known);
    // Past this one already? Names may have spaces: the longest one the line goes on from, else a word.
    if (!last) {
      const low = rest.toLowerCase();
      const name = isName(all[i]) ? list.map((c) => c.text).filter((t) => low.startsWith(`${t.toLowerCase()} `)).sort((a, b) => b.length - a.length)[0] : undefined;
      const used = name ?? /^\S+(?=\s)/.exec(rest)?.[0];
      // (A name half typed over a space is still that name.)
      const open = !name && isName(all[i]) && list.some((c) => c.text.includes(" ") && c.text.toLowerCase().startsWith(low));
      if (used && !open) {
        done += `${rest.slice(0, used.length)} `;
        rest = rest.slice(used.length).replace(/^\s+/, "");
        continue;
      }
      // Nothing to offer here, and it may be left out: what comes next.
      if (!list.length && !rest) continue;
    }
    const q = rest.toLowerCase();
    return list
      .filter((c) => c.text.toLowerCase() !== q)
      .flatMap((c, n) => {
        const s = choiceFit(c.text, q);
        return s === null ? [] : [{ c, s, n }];
      })
      .sort((a, b) => a.s - b.s || a.n - b.n)
      .slice(0, MAX)
      .map(({ c }) => {
        // (!msg takes the friend's first word, then the message.)
        const text = !last && all[i].includes("friend") ? c.text.split(/\s/)[0] : c.text;
        return { fill: `${head} ${done}${text}${last ? "" : " "}`, label: c.text, note: c.note };
      });
  }
  return [];
}

/** The rows for what is typed, best first; none for plain chat. */
export function suggest(text: string, commands: readonly ChatCommand[], where: ChatWhere, known: Known): Suggestion[] {
  const m = /^\s*([!/])(\w*)(\s.*)?$/s.exec(text);
  if (!m) return [];
  const [, prefix, word, arg] = m;
  const list = phoneCommands(commands, where);
  const q = word.toLowerCase().replace(/^sm_/, "");
  if (arg !== undefined) {
    const c = list.find((x) => x.name === q || x.aliases?.includes(q));
    return c ? argument(c, `${prefix}${word}`, arg, known) : [];
  }
  return rank(list, q, where)
    .slice(0, MAX)
    .map((c) => ({ fill: `${prefix}${c.name}${c.args ? " " : ""}`, label: `${prefix}${c.name}`, args: c.args, note: says(c) }));
}
