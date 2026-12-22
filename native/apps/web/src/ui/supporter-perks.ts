// What a Supporter gets, in words: the Support page's first tab (ui/support.ts) and anywhere else that names the perks
// (compact: plain lines, nothing to click). One list, so a perk is never typed twice; the count is the catalogue's own.

import { GIFT_CENTS } from "../gifting";
import { SUPPORT_EXTRAS, supportLoadoutCount } from "../support-page";
import { h } from "./dom";
import { icon } from "./icons";

export type PerkTab = "loadout" | "card" | "gifting";
/** Each perk, and the section of the Support page that shows it. */
export const perkLines = (): { text: string; tab: PerkTab; part?: string }[] => [
  { text: `${supportLoadoutCount()} items to wear and use in the game`, tab: "loadout" },
  { text: "Frames, borders and effects for your player card", tab: "card" },
  { text: "Colours, effects and fonts for your name", tab: "card", part: "Name" },
  { text: "A glow around your bunny", tab: "loadout", part: "glow" },
  { text: `A gift for another player with every $${GIFT_CENTS / 100} after your first`, tab: "gifting" },
];

/** The perks with nothing to show for them (support-page.ts SUPPORT_EXTRAS), in a sentence. */
export function perksAlso(): string {
  const extras: string[] = [...SUPPORT_EXTRAS];
  const last = extras.pop();
  return `Also ${extras.join(", ")} and ${last}.`;
}

export function supporterPerks(o: { compact?: boolean; open?: (tab: PerkTab, part?: string) => void } = {}): HTMLElement {
  const also = h("p.sp-also", null, perksAlso());
  const open = o.compact ? undefined : o.open;
  if (!open) return h("div.sp-perks", null, h("ul", null, ...perkLines().map((p) => h("li", null, p.text))), also);
  const rows = perkLines().map((p) => h("button.list-row", { type: "button", onclick: () => open(p.tab, p.part) }, h("span.lr-text", null, p.text), icon("chevronRight", { size: "1rem" })));
  return h("div.sp-what", null, h("div.list-rows", null, ...rows), also);
}
