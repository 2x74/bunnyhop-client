// Achievement badge tokens (hatchdle's ringed tokens: bronze / silver / gold / prism by ladder step), drawn as inline
// SVG so they work in the card, the profile grid and the end-of-run toast without assets.

import { achievement, type AchievementDef } from "../progression";
import { shareDetail, type AchievementShares } from "../achievement-share";
import { h } from "./dom";

export { GLYPHS, textGlyph } from "../badge-glyphs";
import { GLYPHS, textGlyph } from "../badge-glyphs";

export const RING_NAMES = ["Bronze", "Silver", "Gold", "Prism"];

/** A badge token. `got` false = locked (greyed; hidden badges show "?"). `goal` false: named, but not how it's earned. */
export function badgeToken(a: AchievementDef, o: { got?: boolean; size?: "sm" | "md" | "lg"; progress?: [number, number] | null; goal?: boolean } = {}): HTMLElement {
  const got = o.got ?? true;
  const glyph = !got && a.hidden ? textGlyph("?", 12) : (GLYPHS[a.icon] ?? GLYPHS.flag);
  const tierCls = /^t([1-9]|10)$/.test(a.icon) ? `.${a.icon}` : "";
  // A hidden badge says nothing about itself until it's earned.
  const secret = !got && !!a.hidden;
  const el = h(`span.tk.r${a.ring}${got ? ".got" : ""}${tierCls}.tk-${o.size ?? "md"}`, {
    role: "img",
    "aria-label": secret ? "??? (locked)" : `${a.name}${got ? "" : " (locked)"}`,
    title: secret ? "???" : o.goal === false ? a.name : `${a.name} — ${a.desc}${got ? "" : o.progress ? ` (${fmtN(o.progress[0])}/${fmtN(o.progress[1])})` : " (locked)"}`,
    html: `<svg viewBox="0 0 24 24" aria-hidden="true">${glyph}</svg>`,
  });
  if (!got && o.progress && o.progress[1] > 1) {
    const f = Math.max(0, Math.min(1, o.progress[0] / o.progress[1]));
    el.append(h("span.tk-prog", { style: `--f:${f}` }));
  }
  return el;
}

export function badgeById(id: string, o: Parameters<typeof badgeToken>[1] = {}): HTMLElement | null {
  const a = achievement(id);
  return a ? badgeToken(a, o) : null;
}

/**
 * Token + name chip (card badge row). Its hover says what it's for and how many players have it; on someone else's card a
 * hidden one keeps how it's earned to itself.
 */
export function badgeChip(id: string, o: { shares?: AchievementShares | null; mine?: boolean } = {}): HTMLElement | null {
  const a = achievement(id);
  if (!a) return null;
  const goal = !a.hidden || !!o.mine;
  const title = [goal ? a.desc : "A hidden achievement", shareDetail(o.shares, id)].filter(Boolean).join("\n");
  const token = badgeToken(a, { size: "sm", goal });
  token.removeAttribute("title"); // the chip's covers it
  return h("span.badge-chip", { title }, token, h("span", null, a.name));
}

function fmtN(n: number): string {
  return n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US");
}
