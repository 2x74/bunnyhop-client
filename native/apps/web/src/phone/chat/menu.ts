// The game's numbered menus (net/hud.ts NumberMenu: a map vote, a race challenge, !spec, !nominate, !cp, ...) on a phone:
// rows to tap in place of number keys. One the player asked for opens in the middle. A map vote comes up on its own in
// the middle of a run, so it starts as one line with a Vote button and folds again once voted; a race challenge is one
// line with its two answers. The rows are kept and only their text changes, so a count ticking up never eats a tap.

import type { MenuItem, MenuSpec, NumberMenu } from "../../net/hud";
import { clear, h } from "../../ui/dom";
import { icon } from "../../ui/icons";
import { onTap } from "./tap";

/** Menus that come up on their own. */
const UNASKED = new Set(["vote", "race-prompt"]);

interface Drawn {
  id: string;
  shape: string;
  title: HTMLElement;
  sub: HTMLElement;
  rows: { el: HTMLButtonElement; label: HTMLElement; detail: HTMLElement }[];
  open: boolean;
}

const drawn = new WeakMap<NumberMenu, Drawn>();
const shapeOf = (s: MenuSpec) => `${s.items.length}|${s.items.map((i) => (i.control ? "c" : "") + (i.quiet ? "q" : "")).join()}|${s.head ? "h" : ""}`;

export function paintPhoneMenu(menu: NumberMenu, id: string, s: MenuSpec): void {
  let d = drawn.get(menu);
  // (A page of a longer list has new rows: from the top again.)
  if (!d || d.id !== id || d.shape !== shapeOf(s) || menu.el.hidden) drawn.set(menu, (d = build(menu, id, s)));
  // Folded, a vote is as short as it goes: your pick once you have one.
  const mine = s.items.find((i) => i.selected);
  d.title.textContent = id === "vote" && !d.open ? (mine?.label ?? (s.title.includes("next map") ? "Map vote" : s.title)) : s.title;
  d.sub.textContent = [id === "race-prompt" ? s.items[0].detail : null, d.open ? s.footer : s.footer?.split(" · ")[0]].filter(Boolean).join(" · ");
  d.sub.hidden = !d.sub.textContent;
  s.items.forEach((it, i) => {
    const r = d.rows[i];
    r.label.textContent = it.label;
    r.el.disabled = !!it.disabled;
    r.el.classList.toggle("sel", !!it.selected);
    if (it.control) r.detail.replaceChildren(it.control);
    else r.detail.textContent = id === "race-prompt" ? "" : (it.detail ?? "");
  });
}

function build(menu: NumberMenu, id: string, s: MenuSpec): Drawn {
  const strip = UNASKED.has(id);
  const title = h("b.pm-title");
  const sub = h("span.pm-sub");
  const row = (it: MenuItem, i: number) => {
    const label = h("span.pm-label");
    const detail = h("span.pm-detail");
    const el = h(`button.pm-row${it.quiet ? ".quiet" : ""}`, { type: "button" }, label, detail);
    onTap(el, () => {
      menu.key(i + 1);
      if (id === "vote") fold(false);
    });
    return { el, label, detail };
  };
  const rows = s.items.map(row);
  const list = h("div.pm-list", { "data-n": String(rows.length > 5 ? 2 : 1) }, ...rows.map((r) => r.el));
  const vote = id === "vote" ? h("button.pm-open", { type: "button" }, "Vote") : null;
  const x = h("button.pm-x", { type: "button", "aria-label": s.exit ?? "Close" }, icon("close"));
  onTap(x, () => menu.key(0));
  const d: Drawn = { id, shape: shapeOf(s), title, sub, rows, open: !strip };
  function fold(open: boolean): void {
    d.open = open;
    menu.el.classList.toggle("folded", !open);
    // Open, it is a menu like the ones asked for.
    menu.el.classList.toggle("strip", !open);
    if (vote) vote.hidden = open;
    if (vote) vote.textContent = rows.some((r) => r.el.classList.contains("sel")) ? "Change" : "Vote";
  }
  if (vote) onTap(vote, () => (fold(true), (title.textContent = s.title)));
  menu.el.classList.add("pm");
  menu.el.classList.toggle("strip", strip);
  menu.el.classList.remove("folded");
  if (id === "vote") fold(false);
  clear(menu.el, h("header.pm-head", null, h("div", null, title, sub), vote, x), s.head ?? null, list);
  list.scrollTop = 0;
  return d;
}
