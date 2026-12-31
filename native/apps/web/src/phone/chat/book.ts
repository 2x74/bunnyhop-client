// The help book: what a phone can type, by group, with a search over names and what they do (suggest.ts's own matching).

import { chatCommands, type ChatCommand, type ChatWhere } from "../../chat-commands";
import { clear, h } from "../../ui/dom";
import { icon } from "../../ui/icons";
import { bookGroups, phoneCommands, says } from "./commands";
import { rank } from "./suggest";
import { onTap } from "./tap";

/** An open book, drawn like the other signs (ui/icons.ts has none). */
export function bookSign(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 20 20", width: "1em", height: "1em", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linejoin": "miter", "aria-hidden": "true" })) svg.setAttribute(k, v);
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", "M10 5.5C8 4 5 3.5 2.5 4V15.5C5 15 8 15.5 10 17C12 15.5 15 15 17.5 15.5V4C15 3.5 12 4 10 5.5ZM10 5.5V17");
  svg.append(p);
  return svg;
}

/** `query`: searched already (!help <word>). */
export function commandBook(where: ChatWhere, query: string, on: { back(): void; pick(c: ChatCommand): void }): HTMLElement {
  const back = h("button.phc-back", { type: "button", "aria-label": "Back to the chat" }, icon("chevronLeft", { size: "1.3rem" }));
  onTap(back, on.back);
  const search = h("input.phc-search", { type: "search", placeholder: "Search commands", "aria-label": "Search commands", autocomplete: "off", spellcheck: false, enterkeyhint: "search" });
  const list = h("div.phc-cmds");
  const row = (c: ChatCommand) => {
    const b = h("button.phc-cmd", { type: "button" }, h("span", null, says(c)), h("b", null, `!${c.name}`));
    onTap(b, () => on.pick(c));
    return b;
  };
  const draw = () => {
    const q = search.value.trim().toLowerCase().replace(/^[!/]/, "");
    list.scrollTop = 0;
    if (!q) return clear(list, ...bookGroups(chatCommands(), where).flatMap((g) => [h("h3", null, g.label), ...g.commands.map(row)]));
    const hits = rank(phoneCommands(chatCommands(), where), q, where);
    clear(list, ...(hits.length ? hits.map(row) : [h("p.phc-none", null, "No command like that.")]));
  };
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") search.blur();
    e.stopPropagation(); // (typing is not game input)
  });
  search.value = query;
  draw();
  return h("div.phc-bookview", null, h("header", null, back, search), list);
}
