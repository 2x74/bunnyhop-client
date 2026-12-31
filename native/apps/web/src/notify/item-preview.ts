// What the unlock card's little 3D model shows for each kind of reward (notify/item3d.ts draws it). DOM- and three-free,
// so apps/api/test/item-preview.test.ts checks the mapping.
//
//   knife       the knife (viewmodel/knives/showcase.ts), in the finish you hold
//   finish      your knife wearing the new finish (the carrot when you hold none)
//   gloves      the open right hand in the glove (viewmodel/gloves/fp.ts geometry, knit follows your colourway)
//   hat         the hat itself (player/bunny/hats.ts)
//   back        the back item itself, seen from behind, its accent parts in your colourway (player/bunny/backs.ts)
//   accessory   your bunny wearing it (player/bunny/wear.ts): a sock or a pair of slippers is nothing without one
//   colourway   the bunny in it; ghost colour: your ghost bunny in it
//   trail       a ribbon of a few hops in its colour (player/trail.ts, the in-game trail); a trail shape the same, in
//               that shape and the trail colour you have on
//   hop effect  its burst over a small floor, again and again, in the trail colour you have on
//   charm       the charm itself, facing you (viewmodel/charms/preview.ts), the Bun and the Lantern in your colourway
//   title       a small brass nameplate with the title on it (gold for the rank-held ones)
//   badge       the achievement's token as a medal (its ring colour and glyph, ui/badges.ts)
//   frame       a little player card in the frame; background: a little player card on that background

import { fixedModel } from "../player/bunny/look";
import { trailDust } from "../medal-items";
import { DEFAULT_COSMETICS, type AchievementDef, type CosmeticDef, type Ring } from "../progression";

export type PreviewKind = "knife" | "glove" | "hat" | "back" | "bunny" | "ghost" | "trail" | "plaque" | "medal" | "frame" | "card" | "gun" | "hop" | "charm";

export interface PreviewSpec {
  kind: PreviewKind;
  /** Same key, same picture: a prepared model is reused for it. */
  key: string;
  /** knife: knife + finish cosmetic ids, and a hilt skin (absent = the knife's own hilt). */
  knife?: string;
  finish?: string;
  hilt?: string;
  /** glove: glove cosmetic id; glove / knife / bunny: the colourway (palette, knit gloves, guards). */
  glove?: string;
  outfit?: string;
  /** gun: the gun camo's cosmetic id (camo.ts), shown on the Furrow. */
  camo?: string;
  body?: string;
  hat?: string;
  /** back: the back item's cosmetic id (with `outfit` for its accent parts). */
  back?: string;
  /** bunny: the worn item's cosmetic id; the model stands so it shows. */
  worn?: string;
  /** back, the Cape: its owner's length (a percent) and colours ("#rrggbb"); absent = the default cape. */
  cape?: { length?: number | null; color?: string | null; lining?: string | null };
  /** back, the Robe: its owner's pattern (1 .. 4), whether it is tied, and its colours ("#rrggbb"); absent = the default robe. */
  robe?: { pattern?: number | null; tied?: boolean; color?: string | null; print?: string | null };
  /** back, the Daily Medal: its owner's metal and count step (progression.ts medalCode); absent = the plainest medal. */
  medal?: number;
  /** ghost / trail / frame / card / plaque accent. */
  color?: string;
  /** trail: its shape ("shape-*" cosmetic id; absent = the ribbon). */
  shape?: string;
  /** card: the background's cosmetic id (one with a drawing of its own shows it: card-art.ts). */
  art?: string;
  /** hop: the hop effect ("hop-*" cosmetic id), in `color` / `color2` (your trail's) where it takes a tint. */
  hop?: string;
  /** charm: the charm's cosmetic id (with `outfit`: the Bun and the Lantern's light take your colourway). */
  charm?: string;
  /** ghost / trail: the second colour of a two-tone item (the ghost's rim glow, the trail's tail). */
  color2?: string;
  /** trail: with Diamond Dust in it. */
  dust?: boolean;
  /** bunny: a secret colourway not earned yet, drawn as a flat silhouette (no colours; ui/loadout-view.ts). */
  veil?: boolean;
  /** plaque: the words on it. */
  label?: string;
  /** medal: the token's ring and glyph, and the achievement (ui/badges.ts draws the glyph). */
  ring?: Ring;
  icon?: string;
  achievement?: string;
}

/** What you have on now (player/cosmetics.ts), which the preview dresses the new item with. */
export interface Equipped {
  knife?: string | null;
  finish?: string | null;
  hilt?: string | null;
  outfit?: string | null;
  body?: string | null;
  /** The trail colour ("trail-*") and shape ("shape-*") on now: a new shape shows in your colour, a new colour in your shape. */
  trail?: { color: string; color2?: string; dust?: boolean } | null;
  shape?: string | null;
}

export const DEFAULT_PREVIEW_KNIFE = "knife-carrot";
export const DEFAULT_PREVIEW_FINISH = "fin-garden";
export const DEFAULT_PREVIEW_OUTFIT = "outfit-cream";
/** trail-gold's colour: what a trail shape is shown in when no trail colour is given. */
export const DEFAULT_PREVIEW_TRAIL = "#ffc23d";
const BRASS = "#d9a441";
const GOLD = "#ffd45e";

export type PreviewItem = { cosmetic: CosmeticDef } | { achievement: AchievementDef };

/** The model for a reward, or null when there's nothing sensible to show (the card keeps its flat icon). */
export function previewOf(item: PreviewItem, eq: Equipped = {}): PreviewSpec | null {
  if ("achievement" in item) {
    const a = item.achievement;
    return { kind: "medal", key: `medal:${a.id}`, ring: a.ring, icon: a.icon, achievement: a.id };
  }
  const c = item.cosmetic;
  const knife = eq.knife || DEFAULT_PREVIEW_KNIFE;
  const finish = eq.finish || DEFAULT_PREVIEW_FINISH;
  const outfit = eq.outfit || DEFAULT_PREVIEW_OUTFIT;
  // Your hilt skin rides along on knife and finish previews; a new hilt shows on the knife you hold.
  const hilt = eq.hilt && eq.hilt !== "hilt-original" ? eq.hilt : null;
  const withHilt = (h: string | null) => (h ? { hilt: h } : {});
  switch (c.slot) {
    case "knife":
      return { kind: "knife", key: `knife:${c.id}:${finish}:${hilt ?? ""}:${outfit}`, knife: c.id, finish, outfit, ...withHilt(hilt) };
    case "finish":
      return { kind: "knife", key: `knife:${knife}:${c.id}:${hilt ?? ""}:${outfit}`, knife, finish: c.id, outfit, ...withHilt(hilt) };
    case "hilt": {
      const h = c.id === "hilt-original" ? null : c.id;
      return { kind: "knife", key: `knife:${knife}:${finish}:${h ?? ""}:${outfit}`, knife, finish, outfit, ...withHilt(h) };
    }
    case "glove":
      return { kind: "glove", key: `glove:${c.id}:${outfit}`, glove: c.id, outfit };
    case "hat":
      return { kind: "hat", key: `hat:${c.id}`, hat: c.id };
    case "camo":
      return { kind: "gun", key: `gun:${c.id}`, camo: c.id };
    case "back":
      return { kind: "back", key: `back:${c.id}:${outfit}`, back: c.id, outfit };
    case "worn": {
      // (The Odd Sock doesn't fit over Tek's ears: its picture is of the standard bunny.)
      const on = c.id === "wear-odd-sock" && outfit === "outfit-tek" ? (DEFAULT_COSMETICS.outfit ?? undefined) : outfit;
      return { kind: "bunny", key: `worn:${c.id}:${on}:${eq.body ?? "body-a"}`, outfit: on, body: eq.body ?? "body-a", worn: c.id };
    }
    case "charm":
      return { kind: "charm", key: `charm:${c.id}:${outfit}`, charm: c.id, outfit };
    case "body":
      return { kind: "bunny", key: `bunny:${outfit}:${c.id}`, outfit, body: c.id };
    case "outfit": {
      const body = fixedModel(c.id) ? "body-a" : eq.body ?? "body-a";
      return { kind: "bunny", key: `bunny:${c.id}:${body}`, outfit: c.id, body };
    }
    case "ghost":
    case "trail": {
      if (!c.color) return null;
      const shape = c.slot === "trail" && eq.shape && eq.shape !== "shape-ribbon" ? { shape: eq.shape } : null;
      // Two-tone items (CosmeticDef.color2: the ghost's rim glow, the trail's tail) carry both.
      return { kind: c.slot, key: `${c.slot}:${c.color}${c.color2 ? `:${c.color2}` : ""}${shape ? `:${shape.shape}` : ""}`, color: c.color, ...(c.color2 ? { color2: c.color2 } : {}), ...(trailDust(c.id) ? { dust: true } : {}), ...shape };
    }
    case "shape": {
      const t = eq.trail ?? { color: DEFAULT_PREVIEW_TRAIL };
      return { kind: "trail", key: `trail:${t.color}${t.color2 ? `:${t.color2}` : ""}:${c.id}`, color: t.color, ...(t.color2 ? { color2: t.color2 } : {}), ...(t.dust ? { dust: true } : {}), shape: c.id };
    }
    case "hop": {
      const t = eq.trail ?? { color: DEFAULT_PREVIEW_TRAIL };
      return { kind: "hop", key: `hop:${c.id}:${t.color}${t.color2 ? `:${t.color2}` : ""}`, hop: c.id, color: t.color, ...(t.color2 ? { color2: t.color2 } : {}) };
    }
    case "title": {
      const color = c.rarity === 5 ? GOLD : BRASS;
      return { kind: "plaque", key: `plaque:${c.name}:${color}`, label: c.name, color };
    }
    case "frame":
      return c.color ? { kind: "frame", key: `frame:${c.id}`, color: c.color } : null;
    case "background":
      return c.color ? { kind: "card", key: `card:${c.id}`, color: c.color, art: c.id } : null;
    default:
      return null;
  }
}

/**
 * Turntable rest pose per kind (radians): `yaw` about the vertical axis from facing the camera, `tilt` towards the
 * camera (positive: looking down on it a little); `fill`: how much of the model's square it fills (its bounding sphere: a
 * long knife needs all of it, a round medal looks right smaller). The hero angle is a 3/4 view; reduced motion shows
 * only it.
 */
export const HERO: Record<PreviewKind, { yaw: number; tilt: number; fill: number }> = {
  knife: { yaw: -0.5, tilt: 0.18, fill: 1 },
  glove: { yaw: 0.1, tilt: 0.2, fill: 0.9 },
  hat: { yaw: -0.55, tilt: 0.32, fill: 0.78 },
  back: { yaw: -0.5, tilt: 0.2, fill: 0.86 },
  bunny: { yaw: -0.5, tilt: 0.12, fill: 0.95 },
  ghost: { yaw: -0.5, tilt: 0.12, fill: 0.95 },
  trail: { yaw: -0.35, tilt: 0.16, fill: 0.92 },
  plaque: { yaw: -0.42, tilt: 0.12, fill: 0.9 },
  medal: { yaw: -0.45, tilt: 0.1, fill: 0.68 },
  frame: { yaw: -0.45, tilt: 0.12, fill: 0.74 },
  card: { yaw: -0.45, tilt: 0.12, fill: 0.74 },
  gun: { yaw: -0.3, tilt: 0.16, fill: 1.05 },
  hop: { yaw: -0.3, tilt: 0.65, fill: 0.95 },
  charm: { yaw: -0.35, tilt: 0.12, fill: 0.8 },
};

/**
 * The reveal and idle turn, as angles and a scale at `t` ms after the reveal starts (t = Infinity: the rest pose).
 * The item whirls in about 140 degrees and settles into a slow spin with no jolt between the two (the whirl's
 * velocity eases into the spin's), drops a little and grows from 0.35 on `pop` (the scale curve is passed in:
 * spring.ts samples, so it matches the card's emblem pop).
 */
export function turntable(kind: PreviewKind, t: number, pop: (ms: number) => number, idleSpin = 0.5): { yaw: number; tilt: number; scale: number; lift: number } {
  const h = HERO[kind];
  if (!Number.isFinite(t)) return { yaw: h.yaw, tilt: h.tilt, scale: 1, lift: 0 };
  const WHIRL = 2.45;
  const WHIRL_MS = 560;
  const u = Math.min(1, Math.max(0, t / WHIRL_MS));
  const ease = 1 - Math.pow(1 - u, 3);
  // (The trail doesn't spin: a ribbon seen edge-on is a line. Its hops slide through it instead.)
  const spin = kind === "trail" ? 0 : idleSpin;
  const yaw = h.yaw + (spin * Math.max(0, t)) / 1000 - (kind === "trail" ? 0.9 : WHIRL) * (1 - ease);
  const tilt = h.tilt + 0.05 * Math.sin(Math.max(0, t) / 900);
  const p = pop(Math.max(0, t));
  return { yaw, tilt, scale: 0.35 + 0.65 * p, lift: 1 - Math.min(1.2, p) };
}
