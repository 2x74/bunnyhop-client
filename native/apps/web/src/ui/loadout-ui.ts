// Loadout items in the UI (Loadout, card editor, unlock celebration, Settings -> Viewmodel): which ones are listed
// (a knife shows once the knife registry can draw it), their swatches (CSS, no WebGL), rarity colours, and the
// item names ("Karrotbit · Nebula").

import "./loadout-ui.css";
import { colourway } from "../player/bunny/palettes";
import { getOutfit } from "../player/cosmetics";
import { achievement, cosmetic, RARITY, staffItem, type CosmeticDef } from "../progression";
import { availableNow } from "./community";
import { finishStyle, gloveStyle, hiltSkin, type CosmeticLoadout } from "../loadout";
import { knifeById } from "../viewmodel/knives/index";
import { h } from "./dom";

/** Knives the registry hasn't built yet stay hidden everywhere (they appear, as new, once they ship). */
export function listedCosmetic(c: CosmeticDef): boolean {
  return c.slot !== "knife" || !!knifeById(c.id);
}

/**
 * Listed AND worth showing to this player. Staff items (moderator, admin and owner items: progression.ts staffItem) only
 * appear for whoever holds the role, never as a locked goal for anyone else, and so never in a tab count or a preview;
 * so do items from achievements that can't be earned right now (Early Hopper; the Discord server rewards while the bot
 * is off: ui/community.ts availableNow). Contributor items show for everyone, locked and marked Contributor.
 */
export function shownCosmetic(c: CosmeticDef, owned: ReadonlySet<string> | ((c: CosmeticDef) => boolean)): boolean {
  if (!listedCosmetic(c)) return false;
  const ownOnly = staffItem(c) || (c.unlock.kind === "achievement" && !availableNow(achievement(c.unlock.id)));
  if (!ownOnly) return true;
  return typeof owned === "function" ? owned(c) : owned.has(c.id);
}

export type LoadoutSlot = "knife" | "finish" | "hilt" | "glove";
export const isLoadoutSlot = (slot: string): slot is LoadoutSlot => slot === "knife" || slot === "finish" || slot === "hilt" || slot === "glove";

export function rarityOf(c: CosmeticDef | null): { name: string; color: string } | null {
  return c?.rarity ? RARITY[c.rarity] : null;
}

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** CSS background imitating a finish (the swatch is clipped to a blade shape). */
export function finishBackground(id: string | null | undefined): string {
  const f = finishStyle(id);
  switch (f.kind) {
    case "sunset":
      return "radial-gradient(ellipse 40% 18% at 52% 46%, rgba(255, 222, 210, 0.55), transparent), linear-gradient(90deg, #fcd54d 0%, #fb8452 28%, #ef4f80 52%, #9442c8 78%, #3e48b8 100%)";
    case "sunray":
      // The Daily Challenge's knife finish (lane v43/daily): a sun at the guard, rays, peach to indigo.
      return "radial-gradient(circle at 4% 50%, #ffcc42 0 9%, #fff0bc 9% 11.5%, transparent 12%), repeating-conic-gradient(from 60deg at 4% 50%, rgba(255, 222, 128, 0.5) 0 4deg, transparent 4deg 10deg), linear-gradient(90deg, #ffb870 0%, #f0736b 40%, #5a4a8e 78%, #38387f 100%)";
    // v0.1.0 (item-set.ts).
    case "egg":
      return "radial-gradient(circle at 16% 34%, #6b4530 0 4%, transparent 5%), radial-gradient(circle at 24% 66%, #6b4530 0 5%, transparent 6%), radial-gradient(circle at 38% 28%, #6b4530 0 2.5%, transparent 3.5%), radial-gradient(circle at 47% 60%, #6b4530 0 3.5%, transparent 4.5%), radial-gradient(circle at 66% 38%, #6b4530 0 3%, transparent 4%), radial-gradient(circle at 82% 62%, #6b4530 0 2.5%, transparent 3.5%), linear-gradient(90deg, #97cfcf, #a9dcd9 50%, #8fc9ca)";
    case "claydip":
      return "radial-gradient(ellipse 14% 60% at 40% 40%, #f3ead6 0 90%, transparent 100%), linear-gradient(96deg, #c9764f 0 38%, #e3d2b0 38% 40%, #f6eedc 42%)";
    case "gingham":
      return "repeating-linear-gradient(0deg, rgba(204, 51, 43, 0.55) 0 7px, transparent 7px 14px), repeating-linear-gradient(90deg, rgba(204, 51, 43, 0.55) 0 7px, transparent 7px 14px), #f7f0de";
    case "birch":
      return "radial-gradient(ellipse 2.5% 34% at 18% 40%, #2b2624 0 90%, transparent 100%), radial-gradient(ellipse 2% 24% at 33% 68%, #2b2624 0 90%, transparent 100%), radial-gradient(ellipse 3% 38% at 52% 46%, #2b2624 0 90%, transparent 100%), radial-gradient(ellipse 2% 20% at 68% 28%, #2b2624 0 90%, transparent 100%), radial-gradient(ellipse 2.5% 30% at 84% 60%, #2b2624 0 90%, transparent 100%), linear-gradient(90deg, #f0ebde, #ddd6c6)";
    case "sticker":
      return "radial-gradient(ellipse 13% 30% at 45% 50%, #f7f0db 0 90%, transparent 100%), radial-gradient(ellipse 19% 42% at 45% 50%, #216b3d 0 95%, transparent 100%), linear-gradient(90deg, #ff7a1a, #ff9a3c)";
    case "missing":
      return "repeating-conic-gradient(#e100e1 0 25%, #050505 0 50%) 0 0 / 16px 16px";
    case "packice":
      // Winter's Pack Ice: flat floes in snow white and ice blues with cold blue leads between them.
      return "linear-gradient(118deg, transparent 0 17%, #245285 17% 18.5%, transparent 18.5% 47%, #245285 47% 48.5%, transparent 48.5% 74%, #245285 74% 75.5%, transparent 75.5%), linear-gradient(64deg, #f2f6fa 0 30%, #245285 30% 31.5%, #bcdcf2 31.5% 58%, #245285 58% 59.5%, #f2f6fa 59.5% 84%, #245285 84% 85.5%, #7fb4e0 85.5%)";
    case "ember":
      return "radial-gradient(circle at 30% 45%, #ffb43a 0 12%, transparent 32%), radial-gradient(circle at 70% 55%, #f0561a 0 18%, transparent 40%), radial-gradient(circle at 88% 30%, #ffcf5a 0 8%, transparent 22%), linear-gradient(90deg, #2a0d08, #7a1606 60%, #3a120a)";
    case "tigerlily":
      return "radial-gradient(circle at 18% 40%, #6e1008 0 5%, transparent 6%), radial-gradient(circle at 34% 62%, #6e1008 0 4%, transparent 5%), radial-gradient(circle at 50% 36%, #6e1008 0 3.5%, transparent 4.5%), radial-gradient(circle at 26% 22%, #6e1008 0 3%, transparent 4%), linear-gradient(90deg, #ffc25e, #fb7a1c 70%, #f2620c)";
    case "nebula":
      return "radial-gradient(circle at 22% 38%, #fff 0 1.2%, transparent 2%), radial-gradient(circle at 63% 70%, #fff 0 1%, transparent 1.8%), radial-gradient(circle at 82% 30%, #fff 0 1.4%, transparent 2.2%), radial-gradient(circle at 40% 55%, #e0388f 0 10%, transparent 34%), radial-gradient(circle at 70% 45%, #2a46d0 0 12%, transparent 38%), linear-gradient(90deg, #12052a, #3a1270 55%, #0a0420)";
    case "dewweb":
      return "radial-gradient(circle at 56% 50%, transparent 0 22%, #d8e2f2 23% 25%, transparent 26% 46%, #d8e2f2 47% 48%, transparent 49%), linear-gradient(45deg, transparent 49%, #c8d4ea 49.5% 50.5%, transparent 51%), linear-gradient(-45deg, transparent 49%, #c8d4ea 49.5% 50.5%, transparent 51%), linear-gradient(90deg, #070c26, #26265a)";
    case "frost":
      return "repeating-linear-gradient(62deg, transparent 0 9px, rgba(255, 255, 255, 0.55) 9px 10px), repeating-linear-gradient(-48deg, transparent 0 13px, rgba(255, 255, 255, 0.4) 13px 14px), linear-gradient(90deg, #6aa6dc, #bfe0fa 55%, #8cc0ea)";
    case "heartbeet":
      return "repeating-radial-gradient(ellipse at 55% 50%, #4a0414 0 4px, #a8063a 4px 9px, #f26a9e 9px 11px), #a8063a";
    case "fourleaf":
      return "radial-gradient(circle at 24% 42%, #5ed06a 0 6%, transparent 7%), radial-gradient(circle at 30% 50%, #5ed06a 0 6%, transparent 7%), radial-gradient(circle at 62% 56%, #ffc23d 0 5.5%, transparent 6.5%), radial-gradient(circle at 68% 48%, #ffc23d 0 5.5%, transparent 6.5%), radial-gradient(circle at 84% 38%, #5ed06a 0 4%, transparent 5%), linear-gradient(90deg, #063a16, #0f7a32 60%, #075224)";
    case "founder":
      return "linear-gradient(100deg, transparent 38%, rgba(255, 246, 210, 0.85) 48%, transparent 58%), radial-gradient(circle at 30% 60%, #a8400a 0 16%, transparent 40%), linear-gradient(90deg, #c8761a, #ffc23d 35%, #fff0b0 55%, #ffb02a 75%, #b85a10)";
    case "goldleaf":
      return "radial-gradient(ellipse 30% 40% at 30% 50%, #ffd36a 0 60%, transparent 62%), radial-gradient(ellipse 22% 35% at 70% 40%, #e7a92e 0 60%, transparent 62%), radial-gradient(ellipse 14% 25% at 88% 64%, #ffd36a 0 60%, transparent 62%), linear-gradient(90deg, #0d0b0a, #1a1410)";
    case "aurora":
      return "repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.07) 0 1px, transparent 1px 4px), linear-gradient(0deg, #3ff0a0 0%, rgba(63, 240, 160, 0.55) 30%, rgba(154, 107, 255, 0.45) 60%, transparent 85%), #070d22";
    // The Supporter metals: a polished face (bright horizon line along the blade, a dark band under it).
    case "emerald":
      return "linear-gradient(180deg, #0a3a1e 0%, #1a9a54 34%, #b8ffd8 44%, #021208 49%, #06301a 70%, #0f5a32 100%)";
    case "ruby":
      return "linear-gradient(180deg, #4a0612 0%, #c0183a 34%, #ffc2cc 44%, #16020a 49%, #3a0612 70%, #6e0c22 100%)";
    case "sapphire":
      return "linear-gradient(180deg, #0a1c52 0%, #2456d8 34%, #c4d6ff 44%, #030820 49%, #0b1c4e 70%, #163488 100%)";
    case "pearl":
      return "linear-gradient(100deg, rgba(255, 196, 222, 0.5), transparent 30%, transparent 70%, rgba(170, 230, 220, 0.5)), linear-gradient(180deg, #e6e0ea 0%, #fbf8fb 40%, #d8d2dc 52%, #efe9ee 100%)";
    case "chromatic":
      return "linear-gradient(180deg, rgba(255, 255, 255, 0.0) 38%, rgba(255, 255, 255, 0.75) 44%, rgba(0, 0, 0, 0.55) 49%, rgba(0, 0, 0, 0) 62%), linear-gradient(90deg, #ff6aa8, #ffc85a 22%, #7af0a0 42%, #5ad2ff 62%, #9a7cff 82%, #ff6aa8)";
    case "chrome":
      return "linear-gradient(180deg, #5a606a 0%, #c4cad2 34%, #ffffff 44%, #101216 49%, #4a4e56 70%, #8a9098 100%)";
    case "geode":
      return "linear-gradient(180deg, #141218 0 13%, #d6cff5 13% 16%, transparent 16% 84%, #d6cff5 84% 87%, #141218 87%), repeating-linear-gradient(58deg, rgba(255, 255, 255, 0.2) 0 5px, transparent 5px 11px), repeating-linear-gradient(-62deg, rgba(0, 0, 0, 0.25) 0 6px, transparent 6px 13px), linear-gradient(90deg, #3fe6d2, #3fa6e8 55%, #6a4be0)";
    case "rift":
      return "linear-gradient(180deg, #4ff0dc 0 7%, transparent 7%), linear-gradient(168deg, transparent 43%, #7a3cff 45%, #e6fffb 47%, #7a3cff 49%, transparent 52%), linear-gradient(16deg, transparent 57%, #8f5cff 59.5%, transparent 62%), linear-gradient(90deg, #07030f, #1d0b3a 60%, #07030f)";
    case "spectrum":
      return "radial-gradient(circle, transparent 1.3px, #050508 1.9px) 0 0 / 5px 5px, linear-gradient(90deg, #19f2d9, #2a6cff 32%, #7a3cff 62%, #eef6ff 82%, #19f2d9)";
    case "contour":
      return "repeating-radial-gradient(ellipse 140% 90% at 40% 60%, transparent 0 7px, #efe6cf 7px 8px, transparent 8px 15px, #ff8a2a 15px 16px, transparent 16px 23px), linear-gradient(90deg, #2c3e57, #36506e)";
    case "meteor":
      return "linear-gradient(160deg, transparent 30%, #fff3d6 31%, #ff8a2a 33%, rgba(255, 90, 31, 0) 38%), linear-gradient(160deg, transparent 58%, #ffe0b0 59%, #ff5a1f 60.5%, rgba(255, 90, 31, 0) 64%), linear-gradient(90deg, #121216, #1e1e24)";
    case "hourglass":
      return "repeating-linear-gradient(100deg, rgba(120, 80, 40, 0.25) 0 3px, transparent 3px 9px), linear-gradient(90deg, #ecd39e, #c99a5c 70%, #b8834a)";
    case "lantern":
      return "radial-gradient(circle at 30% 30%, #ffd27a 0 1.5%, transparent 2.5%), radial-gradient(circle at 70% 22%, #ffd27a 0 1.2%, transparent 2%), linear-gradient(0deg, #ff8a1f 0%, rgba(255, 138, 31, 0.35) 30%, transparent 60%), #1c111e";
    case "wildflower":
      return "radial-gradient(circle at 22% 40%, #f2b13a 0 3%, #ffffff 3.5% 9%, transparent 9.5%), radial-gradient(circle at 55% 62%, #f2b13a 0 3%, #b79be8 3.5% 8%, transparent 8.5%), radial-gradient(circle at 82% 35%, #f2b13a 0 2.5%, #ffe58a 3% 7%, transparent 7.5%), linear-gradient(90deg, #d8ebc0, #b9d79a)";
    case "tally":
      return "repeating-linear-gradient(90deg, #3b3a40 0 1.5px, transparent 1.5px 5px, #3b3a40 5px 6.5px, transparent 6.5px 10px, #3b3a40 10px 11.5px, transparent 11.5px 15px, #3b3a40 15px 16.5px, transparent 16.5px 26px) 0 30% / 100% 40% no-repeat, #efe9dc";
    case "devgrid":
      return "linear-gradient(90deg, rgba(255, 255, 255, 0.9) 1px, transparent 1px) 0 0 / 8px 8px, linear-gradient(0deg, rgba(255, 255, 255, 0.9) 1px, transparent 1px) 0 0 / 8px 8px, linear-gradient(90deg, #f08a24 0 50%, #8f9296 50%)";
    // Contributor: Workbench's Ruler (a brass rule with ink ticks over teal steel), Draftsman's Linework (white lines on
    // blueprint blue).
    case "ruler":
      return "repeating-linear-gradient(90deg, #1a1816 0 1px, transparent 1px 6px) 0 0 / 100% 22% no-repeat, repeating-linear-gradient(90deg, #1a1816 0 1px, transparent 1px 24px) 0 0 / 100% 36% no-repeat, linear-gradient(180deg, #cba24c 0 38%, #1a1816 38% 40%, #2a9d94 40%, #1f8178 100%)";
    case "linework":
      return "linear-gradient(180deg, transparent 18%, #f0f6ff 18% 21%, transparent 21% 79%, #f0f6ff 79% 82%, transparent 82%), linear-gradient(90deg, rgba(255, 255, 255, 0.18) 1px, transparent 1px) 0 0 / 7px 7px, linear-gradient(0deg, rgba(255, 255, 255, 0.18) 1px, transparent 1px) 0 0 / 7px 7px, #1d4f91";
    // v0.1.2, the chase designs (viewmodel/chase/): lit edges on black, lines without a body, blocks with a lit top and a dark wall.
    case "rgb": {
      const run = "linear-gradient(90deg, #ff2d6a, #ffb020 22%, #35e07a 44%, #19c8ff 66%, #8a4dff 88%, #ff2d6a)";
      return `${run} 0 16% / 100% 9% no-repeat, ${run} 0 84% / 100% 9% no-repeat, #0c0d10`;
    }
    case "wire":
      return "linear-gradient(90deg, #00ffff 1px, transparent 1px) 0 0 / 11px 100%, linear-gradient(68deg, transparent 47%, #00ffff 48% 52%, transparent 53%) 0 0 / 11px 100%, linear-gradient(#00ffff, #00ffff) 0 0 / 100% 1px no-repeat, linear-gradient(#00ffff, #00ffff) 0 100% / 100% 1px no-repeat";
    case "relief":
      return "linear-gradient(#ff8a2a, #ff8a2a) 33px 1px / 7px 7px no-repeat, linear-gradient(135deg, #8f99ab 0 62%, #3c4252 62% 80%, #0c0d11 80%) 0 0 / 8px 8px, #0c0d11";
    case "diamond":
      // A row of set stones: each cut into light, clear blue and deep blue wedges.
      return "radial-gradient(circle, rgba(255, 255, 255, 0.9) 0 1px, transparent 2px) 0 0 / 11px 11px, repeating-conic-gradient(#f4faff 0 9%, #8fb6e6 9% 17%, #dcedff 17% 27%, #4f7cb8 27% 34%, #b9d6f7 34% 50%) 0 0 / 11px 11px";
    // v0.1.2, the medal metals (viewmodel/metals/): brown bronze with green in its hollows, a silver spoon's rim lines, a gold bar.
    case "bronze":
      return "radial-gradient(ellipse 16% 40% at 22% 88%, rgba(78, 164, 138, 0.8), transparent), radial-gradient(ellipse 20% 36% at 64% 10%, rgba(78, 164, 138, 0.65), transparent), linear-gradient(180deg, #4a2b13 0%, #a4652c 32%, #f0bd78 42%, #4e2d14 49%, #7d4a20 72%, #a8692e 100%)";
    case "silver":
      return "linear-gradient(180deg, transparent 12%, rgba(38, 42, 48, 0.6) 12% 15%, transparent 15% 85%, rgba(38, 42, 48, 0.6) 85% 88%, transparent 88%), linear-gradient(180deg, #aab0b9 0%, #eceff2 34%, #ffffff 43%, #6d737c 49%, #bfc5cc 72%, #f1f3f5 100%)";
    case "bullion":
      return "linear-gradient(180deg, #b9781a 0%, #f0b52e 32%, #fff3c4 43%, #8a4a0c 49%, #d28f1e 72%, #ffd766 100%)";
    default:
      return "repeating-linear-gradient(90deg, #ff7a1a 0 9px, #d95a0c 9px 11px)";
  }
}

/** Swatch for a knife / finish / hilt / glove item (tile size). */
export function loadoutSwatch(c: CosmeticDef | null, slot: LoadoutSlot): HTMLElement {
  const rar = rarityOf(c)?.color ?? "#888";
  if (slot === "hilt") {
    // A grip between a guard and a pommel, in the skin's colours (the knife's own hilt: the carrot's green and accent).
    const s = hiltSkin(c?.id);
    const [g, g2, f] = s ? [s.grip.color, s.grip.alt, s.guard.color] : [0x2f7d34, 0x58c64a, 0xffb43a];
    return h("span.pf-sw.pf-sw-hilt", { "aria-hidden": "true", style: `--g:${hex(g)};--g2:${hex(g2)};--f:${hex(f)};--rar:${rar}` }, h("i.grip"), h("i.guard"), h("i.pommel"));
  }
  if (slot === "finish") return h("span.pf-sw.pf-sw-fin", { "aria-hidden": "true", style: `--fin:${finishBackground(c?.id)};--rar:${rar}` }, h("span"));
  if (slot === "glove") {
    const g = gloveStyle(c?.id);
    if (g.wire) return h("span.pf-sw.pf-sw-glove.pf-sw-wire", { "aria-hidden": "true" }, h("i.f1"), h("i.f2"), h("i.f3"), h("i.palm"));
    const knit = g.style === "knit";
    const cw = colourway(getOutfit());
    const [a, b, t, s] = knit ? [cw.glove, cw.glove, cw.glove, cw.accent] : [g.base, g.fingers, g.tips, g.strap];
    return h("span.pf-sw.pf-sw-glove", { "aria-hidden": "true", style: `--a:${hex(a)};--b:${hex(b)};--t:${hex(t)};--s:${hex(s)}` }, h("i.f1"), h("i.f2"), h("i.f3"), h("i.palm"));
  }
  return h("span.pf-sw.pf-sw-knife", { "aria-hidden": "true", style: `--sw:${c?.color ?? "#ff7a1a"};--rar:${rar}` }, h("span"));
}

/** "Karrotbit", "Nebula", "Walnut", "Sport · Pandora" (each finish and hilt is one design, so its name says it all). */
export function loadoutSummary(l: CosmeticLoadout): { knife: string; finish: string; hilt: string; glove: string } {
  const knife = knifeById(l.knife) ? (cosmetic(l.knife)?.name ?? "Carrot Blade") : "Carrot Blade";
  return { knife, finish: cosmetic(l.finish)?.name ?? "Garden Fresh", hilt: cosmetic(l.hilt ?? "hilt-original")?.name ?? "Original", glove: cosmetic(l.glove)?.name ?? "Knit" };
}

/** The Loadout menu item's second line (home, offline): "Karrotbit", "Karrotbit · Nebula". */
export function loadoutMenuSub(l: CosmeticLoadout): string {
  const s = loadoutSummary(l);
  return s.finish === "Garden Fresh" ? s.knife : `${s.knife} · ${s.finish}`;
}
