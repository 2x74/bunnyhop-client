// The profile's medals (medals.ts): how many of each in all styles, per tier how much of it is done in Normal, and a line
// for each other style with a medal. Your own has one line more: the goal you're closest to (medal-goals.ts) and what it
// unlocks. From the profile's own answer (GET /players/:id `medals`, `progress`), so nothing more is asked; an older API
// without them, or a player without any, has no block.

import type { Profile } from "../api";
import { MEDAL_IDS, MEDAL_LOOK, type Medal } from "../medals";
import { nearestMedalGoal } from "../medal-goals";
import { achievement, COSMETICS, type CosmeticDef } from "../progression";
import { STYLE_DEFS, styleLabel } from "../styles";
import { clampTier, tierName, tierNum } from "../tiers";
import { h } from "./dom";
import { tierWord } from "./map-tile";
import { medalMark } from "./medal";
import { itemNames } from "./unlock-text";

/** Best first, as the API counts them. */
const ORDER: Medal[] = [...MEDAL_IDS].reverse();
const num = (n: number) => n.toLocaleString("en-US");

/** "the Old Bronze gun camo and finish", "the Diamond gun camo and finish, and the Diamond Hands gloves and title". */
export function namedItems(items: readonly CosmeticDef[]): string {
  const parts = itemNames(items).map((n) => `the ${n}`);
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

/** "20 more medals unlock the Old Bronze gun camo and finish"; without an item, what the medals are for. */
export function nearestGoal(progress: Profile["progress"], catalogue: readonly CosmeticDef[] = COSMETICS): { id: string; text: string } | null {
  const near = progress && nearestMedalGoal(progress);
  if (!near) return null;
  const items = catalogue.filter((c) => c.unlock.kind === "achievement" && c.unlock.id === near.id);
  return { id: near.id, text: items.length ? `${near.what} ${near.left === 1 ? "unlocks" : "unlock"} ${namedItems(items)}` : `${near.what} for ${achievement(near.id)!.name}` };
}

/** `goal`: opens an achievement in the list. */
export function profileMedals(p: Profile, goal: (id: string) => void): HTMLElement | null {
  const m = p.medals;
  const all = m ? ORDER.reduce((n, id) => n + m[id], 0) : 0;
  if (!m || !all) return null;
  // The other styles, in the menus' order.
  const others = STYLE_DEFS.flatMap((d) => (m.styles?.[d.id]?.some(Boolean) ? [{ id: d.id, counts: m.styles[d.id] }] : []));
  const normal = m.tiers.flat().reduce((a, b) => a + b, 0);
  const said = (counts: readonly number[]) => ORDER.map((id, i) => (counts[i] ? `${num(counts[i])} ${MEDAL_LOOK[id].label}` : "")).filter(Boolean).join(", ");
  const maps = p.stats.styleMaps.autohop ?? 0;
  const tiers = m.tiers.map((counts, tier) => ({ tier, counts, got: counts.reduce((a, b) => a + b, 0), of: p.stats.rankedByTier[tier] ?? 0 }));
  // Every tier up to the hardest one with a medal; unrated maps (0) only when there is one, last.
  const top = tiers.reduce((t, x) => (x.got ? Math.max(t, x.tier) : t), 0);
  const rows = [...tiers.slice(1, top + 1), ...tiers.slice(0, 1).filter((x) => x.got)];
  const near = p.mine ? nearestGoal(p.progress) : null;
  return h(
    "section.pf-sec.pf-medals",
    null,
    h("h3", null, "Medals", normal && maps >= normal ? h("small", null, `${num(normal)} on the ${num(maps)} ${maps === 1 ? "map" : "maps"} ${p.mine ? "you've" : `${p.player.name} has`} finished in Normal`) : null),
    h("ul.pf-medal-counts", null, ...ORDER.map((id) => h("li", null, medalMark(id), h("b", null, num(m[id])), h("span", null, MEDAL_LOOK[id].label)))),
    h(
      "div.pf-medal-tiers",
      null,
      ...rows.map(({ tier, counts, got, of }) => {
        const total = Math.max(of, got);
        const name = clampTier(tier) ? `Tier ${tierNum(tier)}, ${tierName(tier)}` : "Unrated";
        const words = said(counts);
        return h(
          "div.pf-medal-tier",
          { title: words ? `${name}: ${words}` : `${name}: no medal yet` },
          tierWord(tier || null),
          h("i", { "aria-hidden": "true" }, ...ORDER.map((id, i) => (counts[i] ? h("i", { style: `width:${((counts[i] / total) * 100).toFixed(3)}%;background:${MEDAL_LOOK[id].mid}` }) : null))),
          h("span", null, `${num(got)} of ${num(total)}`),
        );
      }),
    ),
    others.length
      ? h(
          "ul.pf-medal-styles",
          null,
          ...others.map(({ id, counts }) =>
            h("li", { title: `${styleLabel(id)}: ${said(counts)}` }, h("span", null, styleLabel(id)), ...ORDER.map((m, i) => h("b", null, counts[i] ? medalMark(m) : null, counts[i] ? num(counts[i]) : null))),
          ),
        )
      : null,
    near ? h("button.pf-medal-goal", { type: "button", onclick: () => goal(near.id) }, near.text) : null,
  );
}
