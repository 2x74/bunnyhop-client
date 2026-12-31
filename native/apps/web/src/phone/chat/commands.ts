// The chat commands a phone is offered, for the help book and the suggestions: the game's own registry (chat-commands.ts)
// less the ones that need a mouse, a keyboard or another style. Those still answer when typed. DOM-free.

import type { ChatCommand, ChatWhere, HelpGroup } from "../../chat-commands";
import { GROUPS, groupLabel, worksIn } from "../../chat-help";

/** Phones play one style. */
const GROUPS_OUT: readonly HelpGroup[] = ["style"];

export const NOT_ON_PHONES: ReadonlySet<string> = new Set([
  // The book is the help, and the players are a tab of the chat.
  "help", "scores",
  // Keys, the wheel, or aiming at two spots.
  "turnspeed", "freecam", "measure", "clearmeasure", "keysounds",
  // Normal style only.
  "submitseg",
  // Readouts of keyboard strafing, and dialogs made for a computer's screen.
  "offsets", "fjt", "lj", "ljlast", "paintoptions",
]);

export function phoneCommands(all: readonly ChatCommand[], where: ChatWhere): ChatCommand[] {
  return all.filter((c) => !c.hidden && worksIn(c, where) && !!(c.help ?? c.about) && !(c.group && GROUPS_OUT.includes(c.group)) && !NOT_ON_PHONES.has(c.name));
}

export interface BookGroup {
  label: string;
  commands: ChatCommand[];
}

/** The help book: the groups !help has, the server's first in a room. A command without a group goes under More. */
export function bookGroups(all: readonly ChatCommand[], where: ChatWhere): BookGroup[] {
  const list = phoneCommands(all, where);
  const order = where === "room" ? [...GROUPS].sort((a, b) => Number(b.id === "server") - Number(a.id === "server")) : GROUPS;
  return order
    .map((g) => ({ label: groupLabel(g.id, where), commands: list.filter((c) => (c.group ?? "more") === g.id) }))
    .filter((g) => g.commands.length);
}

/** What a command does, in a few words, as a sentence starts. */
export const says = (c: ChatCommand): string => {
  const t = c.help ?? c.about ?? "";
  return t.charAt(0).toUpperCase() + t.slice(1);
};
