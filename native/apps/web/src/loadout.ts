// The first-person cosmetic loadout: which knife you hold, its finish and your gloves. DOM-free and three-free: shared
// by the client (viewmodel, third-person bunny, card editor, replays, rooms) and the API (room roster, tests). The
// catalogue and unlock rules are progression.ts (slots "knife" / "finish" / "glove"); this file says how an equipped
// choice becomes something to draw. See research/COSMETICS-PLAN.md §4.
//
//   item = (knife, finish, hilt, glove)
//
// - The hilt (v0.0.38) is universal: one skin paints whichever knife is held (its grip, guard and pommel, as that knife
//   has them: viewmodel/knives/types.ts HiltMap). "hilt-original" (absent) is each knife's own hilt.
//
// - Finishes are single fixed designs (owner call, v0.0.6): the same Sunset for everyone, no per-player pattern seed
//   and no wear. Loadouts written before that carried `seed` / `wear`; every reader here ignores them.
// - Retired ids (the v0.0.5 finish lineup) read as their replacement (progression.ts FINISH_ALIASES via cosmetic()).
// - Wire forms: the room roster carries the object (`CosmeticLoadout`, JSON), replays carry `packLoadout()` text in an
//   optional trailer (replay.ts). Both are read leniently: anything unknown falls back to the defaults, never an error.

import { CHARM_LENGTH, CHARM_SIZE, CHARM_SWING, charmLengthOf, charmSizeOf, charmSwingOf } from "./progression";
import { CAPE_ITEM, CAPE_LENGTH, capeHexOf, capeLengthOf, heldMetals, MEDAL_CODES, MEDAL_ITEM, medalCode, medalCodeOf, ROBE_ITEM, robePatternOf, cosmetic, DEFAULT_COSMETICS, HAIR_HATS, HAIR_LENGTH, LENGTH_HATS, MASK_HAT, WIRE_GLOVE, hairLengthOf, highlightHexOf, type CosmeticSlot, type KnifePool, type MedalCounts } from "./progression";
import { LIVE_HILT_SKINS } from "./viewmodel/hilts/live/skins";
export { HAIR_LENGTH, LENGTH_HATS, hairLengthOf };
export type { KnifePool };

export interface CosmeticLoadout {
  /** progression.ts "knife-*" id. */
  knife: string;
  /** progression.ts "fin-*" id ("fin-garden" = plain carrot, no finish). */
  finish: string;
  /** progression.ts "glove-*" id. */
  glove: string;
  /**
   * progression.ts "hilt-*" id (v0.0.38): a skin for the held knife's hilt. Absent = "hilt-original", each knife's own
   * hilt (older loadouts, rosters and replays never carry it). Checked like the finish wherever loadouts are saved and read.
   */
  hilt?: string;
  /**
   * Overall place held when this loadout was taken (1 / 2 / 3: the crown on the bunny; progression.ts crownOf). Not a
   * choice: the server derives it from the rank board for the roster; absent = no crown.
   */
  crown?: 1 | 2 | 3;
  /**
   * progression.ts "hat-*" id (owner only, role-held; absent = none). Wins over `crown` on the bunny: a hat replaces
   * the rank crown while it's on (player/bunny/hats.ts headwear()).
   */
  hat?: string;
  /** Bunny build; omitted by older loadouts = Model A. Tek keeps its own shape. */
  body?: "body-a" | "body-b";
  /**
   * Bunny colourway (progression.ts "outfit-*" id). Only replay trailers carry it (v0.0.29+), so a replay shows the
   * colourway the run was played in; rooms send the colourway beside the loadout, and every other reader ignores it.
   * Absent = unknown (older replays: the viewer asks the account).
   */
  outfit?: string;
  /**
   * The wig's hair colour (sRGB 0xRRGGBB), only while a wig is the hat (isWig; Supporter items, so the saved choice is
   * checked like the hat). Absent = HAIR_DEFAULT. Older readers drop it and draw the default.
   */
  hairColor?: number;
  /**
   * The cape's length (a percent, progression.ts CAPE_LENGTH; absent = 100, the short cape) and its outer and lining
   * colours (sRGB 0xRRGGBB on the cape's grid, capeHexOf; absent = the colourway's accent / ivory), only while the Cape
   * is on the back. Readers that don't know them draw the default cape.
   */
  capeLength?: number;
  capeColor?: number;
  capeLining?: number;
  /**
   * The Robe's pattern (1 .. 4, player/robe-fx.ts ROBE_PATTERNS; absent = Plain), whether it is tied (absent = open) and
   * its cloth and print colours (sRGB 0xRRGGBB on the cape's grid; absent = the colourway's own), only while the Robe is
   * on the back. Readers that don't know them draw the default robe.
   */
  robePattern?: number;
  robeTied?: true;
  robeColor?: number;
  robePrint?: number;
  /**
   * The Daily Medal's look (progression.ts medalCode: metal and count step in one number, 0 .. MEDAL_CODES - 1), only
   * while the medal is on the back. Not a choice: like the crown it is worked out where the loadout is made, from the
   * medals the player holds. Absent (a writer that didn't know them) = bronze at its first step.
   */
  medal?: number;
  /**
   * The ponytail's length (a whole percent of the built length, progression.ts HAIR_LENGTH), only while the Ponytail is
   * the hat (LENGTH_HATS) and not the default. Absent = 100. Older readers drop it and draw the built length.
   */
  hairLength?: number;
  /**
   * A wig's highlight colour (sRGB 0xRRGGBB on the highlight grid, progression.ts highlightHexOf), only while a wig is
   * the hat. Absent = none: the hair in one colour, as before v0.0.42. Older readers drop it.
   */
  hairHighlight?: number;
  /**
   * The Kitsune Mask over the face, only while it is the hat (progression.ts MASK_HAT). Absent = pushed up on the side
   * of the head. Older readers don't know the mask at all.
   */
  maskOn?: true;
  /**
   * Gun camo (progression.ts "camo-*" id; camo.ts CAMO_STYLE): one camo on every gun you're handed (v0.0.38). Absent =
   * none, the guns as they've always looked. Older readers drop it.
   */
  camo?: string;
  /**
   * What's on the bunny's back (progression.ts "back-*" id, v0.0.42; player/bunny/backs.ts). Absent = nothing. Older
   * readers drop it.
   */
  back?: string;
  /**
   * What else the bunny wears (progression.ts "wear-*" id, v0.1.0; player/bunny/wear.ts): one thing that is neither
   * headwear nor on the back. Absent = nothing. Older readers drop it. Replays carry it in the continuation
   * (packLoadoutExt), like the charm, so packLoadout's text never changes.
   */
  worn?: string;
  /**
   * Hop effect (progression.ts "hop-*" id; player/hop-fx.ts): a small burst at the feet on every hop (v0.0.42). Absent =
   * none. Older readers drop it.
   */
  hop?: string;
  /**
   * The trail ("trail-*" id) whose colours tint the hop effect, carried only with `hop` and only when it isn't the
   * default Gold trail (absent = Gold). The trail itself never travels with a loadout; this is its colour for the burst.
   */
  hopTrail?: string;
  /**
   * The charm on the knife (progression.ts "charm-*" id, v0.0.43; viewmodel/charms/). Absent = none. Shown in first
   * person only. Replays carry it in the loadout's continuation (packLoadoutExt), never in packLoadout's text, so older
   * readers never see it. With it, its options (absent = the default: progression.ts CHARM_LENGTH / CHARM_SIZE /
   * CHARM_SWING, the guard): the cord's length and the size (percents), the swing's liveliness (0 .. 100), and whether it
   * hangs from the pommel.
   */
  charm?: string;
  charmLength?: number;
  charmSize?: number;
  charmSwing?: number;
  charmPommel?: true;
  /**
   * The first-person sleeves drawn as lines too (v0.1.2), only with the Wireframe gloves (progression.ts WIRE_GLOVE).
   * Absent = the outfit's own. Replays carry it in the continuation; older readers drop it.
   */
  wireSleeves?: true;
  /**
   * RESERVED, not implemented: a player-picked colour (sRGB 0xRRGGBB) for finishes that offer one (FinishStyle.tintable).
   * Nothing writes, reads, validates or sends it yet; cleanLoadout drops it. Plan: research/COSMETICS-PLAN.md §4.1.
   */
  tint?: number;
}

/** Hats that are hair (player/bunny/wigs.ts): the standard bunny wears its hood down for them, and they take hairColor. */
export const WIGS = HAIR_HATS;
export const isWig = (hat: string | null | undefined): boolean => !!hat && WIGS.includes(hat);
/** Cape colour presets for the pickers (sRGB, on the cape's colour grid: progression.ts capeHexOf). Any other colour is allowed. */
export const CAPE_PRESETS: readonly { name: string; hex: string }[] = [
  { name: "Black", hex: "#1c1c20" },
  { name: "White", hex: "#f3f3ef" },
  { name: "Crimson", hex: "#c61c28" },
  { name: "Royal blue", hex: "#2849c2" },
  { name: "Forest", hex: "#1c6938" },
  { name: "Violet", hex: "#6d3cc6" },
  { name: "Gold", hex: "#e7b649" },
].map((p) => ({ name: p.name, hex: capeHexOf(p.hex)! }));
/** The cape's lining when none is picked (ivory), for the pickers. */
export const CAPE_LINING_DEFAULT = "#f3ecdc";
/** Hair colour when none is picked (dark chestnut). */
export const HAIR_DEFAULT = 0x5a3426;
/** Hair colour presets for the picker (sRGB). Any other colour is allowed. */
/** Highlight colour presets for the picker (sRGB, on the highlight grid). Any other colour is allowed (it snaps to the grid). */
export const HIGHLIGHT_PRESETS: readonly { name: string; hex: string }[] = [
  { name: "Blonde", hex: "#eecc77" },
  { name: "Platinum", hex: "#eeeedd" },
  { name: "Copper", hex: "#cc6633" },
  { name: "Pink", hex: "#ff88bb" },
  { name: "Red", hex: "#dd2233" },
  { name: "Violet", hex: "#9966ee" },
  { name: "Blue", hex: "#3399ee" },
  { name: "Teal", hex: "#22ccaa" },
  { name: "Lime", hex: "#aaee44" },
];
export const HAIR_PRESETS: readonly { name: string; hex: string }[] = [
  { name: "Black", hex: "#1f1b1d" },
  { name: "Dark brown", hex: "#3d2620" },
  { name: "Chestnut", hex: "#5a3426" },
  { name: "Copper", hex: "#a2512b" },
  { name: "Blonde", hex: "#d9b46c" },
  { name: "Platinum", hex: "#e8e2d4" },
  { name: "Pink", hex: "#f29bbf" },
  { name: "Lavender", hex: "#a98be0" },
  { name: "Teal", hex: "#2fa59a" },
  { name: "Red", hex: "#b8262f" },
];

/** A colour as saved ("#rrggbb", any case) or carried (0xRRGGBB) -> 0xRRGGBB, else null. */
export function hairColorOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : null;
  if (typeof v === "string" && /^#?[0-9a-f]{6}$/i.test(v)) return parseInt(v.replace("#", ""), 16);
  return null;
}
export const hairHex = (c: number): string => `#${c.toString(16).padStart(6, "0")}`;

export const DEFAULT_KNIFE = DEFAULT_COSMETICS.knife!;
export const DEFAULT_FINISH = DEFAULT_COSMETICS.finish!;
export const DEFAULT_GLOVE = DEFAULT_COSMETICS.glove!;
export const DEFAULT_HILT = DEFAULT_COSMETICS.hilt!;
export const DEFAULT_LOADOUT: CosmeticLoadout = Object.freeze({ knife: DEFAULT_KNIFE, finish: DEFAULT_FINISH, glove: DEFAULT_GLOVE });

// ---------------------------------------------------------------------------------------------
// Render data (what the shaders need per item). Kept here so the API, tests and the UI agree on what exists.

/**
 * Shader finish designs (viewmodel/finishes/shader.ts FINISH_CODE): one per finish, each a fixed design baked into its
 * GLSL. "founder": Founder's Gold, the owner's finish (role-held in progression.ts).
 */
export type FinishKind = "none" | "sunset" | "ember" | "tigerlily" | "nebula" | "dewweb" | "frost" | "heartbeet" | "fourleaf" | "founder" | "geode" | "rift" | "spectrum" | "goldleaf" | "aurora" | "contour" | "meteor" | "hourglass" | "lantern" | "wildflower" | "tally" | "devgrid" | "emerald" | "ruby" | "sapphire" | "pearl" | "chromatic" | "chrome" | "ruler" | "linework" | "sunray" | "packice"
  // v0.1.0 (item-set.ts).
  | "egg" | "claydip" | "gingham" | "birch" | "sticker" | "missing"
  // v0.1.2: the chase designs (viewmodel/chase/), each with a gun camo of the same name.
  | "rgb" | "wire" | "relief" | "diamond"
  // ... and the cast metals (viewmodel/metals/), the same way.
  | "bronze" | "silver" | "bullion";

export interface FinishStyle {
  kind: FinishKind;
  /** RESERVED for the future player tint (CosmeticLoadout.tint): whether this design takes one. Unused today. */
  tintable?: boolean;
}

export const FINISH_STYLE: Record<string, FinishStyle> = {
  "fin-garden": { kind: "none" },
  "fin-sunset": { kind: "sunset" },
  "fin-ember": { kind: "ember" },
  "fin-tigerlily": { kind: "tigerlily" },
  "fin-nebula": { kind: "nebula" },
  "fin-dewweb": { kind: "dewweb" },
  "fin-frost": { kind: "frost" },
  "fin-heartbeet": { kind: "heartbeet" },
  "fin-fourleaf": { kind: "fourleaf" },
  "fin-founder": { kind: "founder" },
  "fin-geode": { kind: "geode" },
  "fin-rift": { kind: "rift" },
  "fin-spectrum": { kind: "spectrum" },
  "fin-goldleaf": { kind: "goldleaf" },
  "fin-aurora": { kind: "aurora" },
  // Supporter metals (v0.0.29, standalone: polished metal, no pattern).
  "fin-emerald-steel": { kind: "emerald" },
  "fin-ruby-steel": { kind: "ruby" },
  "fin-sapphire-steel": { kind: "sapphire" },
  "fin-pearl": { kind: "pearl" },
  "fin-chromatic": { kind: "chromatic" },
  "fin-chrome": { kind: "chrome" },
  // Batch 1 (progression.ts, research/PROGRESSION-BATCH1.md), earned by playing.
  "fin-contour": { kind: "contour" },
  "fin-meteor": { kind: "meteor" },
  "fin-hourglass": { kind: "hourglass" },
  "fin-lantern": { kind: "lantern" },
  "fin-wildflower": { kind: "wildflower" },
  "fin-tally": { kind: "tally" },
  "fin-devgrid": { kind: "devgrid" },
  // Contributor (progression.ts ROLE_SETS): Workbench's Ruler, Draftsman's Linework.
  "fin-ruler": { kind: "ruler" },
  "fin-linework": { kind: "linework" },
  // The Daily Challenge's day-cycle set (progression.ts DAILY_LADDER).
  "fin-sunray": { kind: "sunray" },
  // Winter (v0.0.44, progression.ts WINTER_MAPS): Deep Winter's pack ice.
  "fin-pack-ice": { kind: "packice" },
  // v0.1.0 (item-set.ts).
  "fin-egg": { kind: "egg" },
  "fin-claydip": { kind: "claydip" },
  "fin-gingham": { kind: "gingham" },
  "fin-birch": { kind: "birch" },
  "fin-sticker": { kind: "sticker" },
  "fin-missing": { kind: "missing" },
  // v0.1.2: the chase designs (viewmodel/chase/).
  "fin-rgb": { kind: "rgb" },
  "fin-wireframe": { kind: "wire" },
  "fin-relief": { kind: "relief" },
  "fin-diamond": { kind: "diamond" },
  // ... and the cast metals (viewmodel/metals/), for medals.
  "fin-bronze": { kind: "bronze" },
  "fin-silver": { kind: "silver" },
  "fin-24c": { kind: "bullion" },
};

/** Render data of a finish id (retired ids resolve to their replacement; unknown -> the plain carrot). */
export const finishStyle = (id: string | null | undefined): FinishStyle => FINISH_STYLE[cosmetic(id)?.id ?? ""] ?? FINISH_STYLE[DEFAULT_FINISH];

/**
 * Glove styles: each is its own geometry on the hands (viewmodel/gloves/fp.ts first person, gloves/tp.ts on the bunny)
 * with per-part materials (leather, knit, cloth wrap, rubber, fuzz, hard plate, canvas, velcro; gloves/glsl.ts), and a
 * colourway fills its five colour slots. A glove item is (style, colourway): `glove-<style>-<colourway>`. "knit" is the
 * original glove and follows the bunny colourway (palette glove slot + accent strap); exposed paw (fingerless styles,
 * open backs) is the colourway's glove colour too.
 */
export type GloveStyleId = "knit" | "sport" | "driver" | "wraps" | "moto" | "specialist" | "paws" | "garden" | "plush" | "bune" | "dress" | "aviator" | "mitts";
export const GLOVE_STYLE_IDS: readonly GloveStyleId[] = ["knit", "sport", "driver", "wraps", "moto", "specialist", "paws", "garden", "plush", "bune", "dress", "aviator", "mitts"];
export interface GloveStyle {
  style: GloveStyleId;
  /**
   * sRGB hex colour slots (what each means per style: viewmodel/gloves/fp.ts). base = main shell, fingers = second panel
   * colour, tips = accent (plates, pads, dipped tips), strap = strap / cuff / trim, detail = stitching, snaps, logos.
   * Unused for knit.
   */
  base: number;
  fingers: number;
  tips: number;
  strap: number;
  detail: number;
  /** Drawn as lines and nothing else (viewmodel/chase/wire.ts): `style` is only the shape the lines follow. */
  wire?: true;
  /** Diamond: the whole hand is cut stone (viewmodel/chase/diamond.ts). */
  gem?: boolean;
}

const G = (style: GloveStyleId, base: number, fingers: number, tips: number, strap: number, detail: number): GloveStyle => ({ style, base, fingers, tips, strap, detail });

/**
 * Every glove item -> (style, colourway). Ids are stable forever (saved loadouts, rosters and replay trailers carry
 * them); a look can be retuned here without breaking anything. v0.0.5 retuned Sport · Pandora (was neon green on
 * purple) to plum / lilac with amber stitching so it sits with the bunny palettes.
 */
export const GLOVE_STYLE: Record<string, GloveStyle> = {
  "glove-plush": G("plush", 0x39343b, 0x39343b, 0xe8d7b9, 0xc9ad85, 0xffedcc),
  "glove-bune": G("bune", 0xf2e8d8, 0x222631, 0xffbd43, 0xd7c9b3, 0xffe5a0),
  "glove-knit": G("knit", 0, 0, 0, 0, 0),
  // Sport: neoprene shell, padded back panel, finger-gap side panels, velcro wrist strap.
  "glove-sport-carrot": G("sport", 0xff8a2a, 0x2f7d34, 0x58c64a, 0xfff1e0, 0xfff1e0),
  "glove-sport-vice": G("sport", 0xff6fae, 0x3fd2e4, 0x3fd2e4, 0xf4f4f8, 0xffffff),
  "glove-sport-pandora": G("sport", 0x5b2a86, 0xc9a8ff, 0xc9a8ff, 0xf1e8ff, 0xffb43c),
  "glove-sport-superconductor": G("sport", 0x9aa2b0, 0x2a62e8, 0x2a62e8, 0xe8eef8, 0x1c2230),
  // Community (progression.ts DISCORD_LINK): blurple shell, a near-black padded back and finger panels, a green "online"
  // stripe and strap tab, white strap and stitching. Colour only: no logos on cosmetics.
  "glove-sport-blurple": G("sport", 0x5865f2, 0x23262e, 0x57f287, 0xf4f5ff, 0xffffff),
  // Driver: thin leather, perforated knuckles, open back with a snap tab, short hem.
  "glove-driver-tan": G("driver", 0xc08a55, 0xb47d4a, 0x8a5a33, 0x6b4426, 0xf2e6d0),
  "glove-driver-racing": G("driver", 0x2f5a3a, 0x2a5234, 0x1f3d27, 0xece5d8, 0xffb43c),
  "glove-driver-cocoa": G("driver", 0x4a3326, 0x433022, 0x33241a, 0xff8a2a, 0xff8a2a),
  // Hand wraps: cloth wrapped round the palm, knuckles and wrist, bare paw fingertips, loose tails.
  "glove-wraps-ember": G("wraps", 0xd8433a, 0xc23a32, 0xd8433a, 0x2a2e38, 0xf2e6d0),
  "glove-wraps-ducttape": G("wraps", 0xa3a9b1, 0x949aa3, 0xa3a9b1, 0x5d636c, 0x2a2e38),
  "glove-wraps-spruce": G("wraps", 0x3f7a5a, 0x386e51, 0x3f7a5a, 0xece5d8, 0xffb43c),
  // Moto: padded shell, hard knuckle plate and finger guards, long cuff.
  "glove-moto-spearmint": G("moto", 0xe9f5ef, 0x24423a, 0x2fd39a, 0x24423a, 0x2fd39a),
  "glove-moto-eclipse": G("moto", 0x1d2130, 0x2b3142, 0xffb43c, 0x14171e, 0xffb43c),
  "glove-moto-boom": G("moto", 0xff7a3c, 0xff4f8b, 0x1b1b22, 0x1b1b22, 0xffd45e),
  // Community (progression.ts DISCORD_BOOSTER): deep violet shell and pads, glossy pink plates, guards and cuff strap.
  "glove-moto-afterglow": G("moto", 0x34205e, 0x22143f, 0xf47fff, 0x1c1030, 0xffc4ff),
  // Specialist: tactical fingerless, rubber palm grip, gauntlet cuff with a pull tab.
  "glove-specialist-crimson": G("specialist", 0x7a1f2b, 0x1d1a22, 0xb02a3a, 0x7a1f2b, 0xffb43c),
  "glove-specialist-forest": G("specialist", 0x3d5a3a, 0x232a22, 0x6f8f5a, 0x3d5a3a, 0xe8dcc0),
  "glove-specialist-arctic": G("specialist", 0xe8eef6, 0x8fa3b8, 0x49b6ff, 0xe8eef6, 0x49b6ff),
  // Paw Pads: fuzzy mitts, toe-bean fingertips, a paw print on the back, fluffy cuff.
  "glove-paws-snow": G("paws", 0xf7f4ef, 0xf7f4ef, 0xffa3c0, 0xffffff, 0xffa3c0),
  "glove-paws-cocoa": G("paws", 0x7a5236, 0x7a5236, 0xf2a7a0, 0xe9d7c4, 0xf2a7a0),
  "glove-paws-sakura": G("paws", 0xffd3e2, 0xffd3e2, 0xff7aa8, 0xffffff, 0xff7aa8),
  // Garden: canvas gloves, rubber-dipped fingertips, elastic cuff band.
  "glove-garden-classic": G("garden", 0xe8dcc0, 0xe8dcc0, 0x2e7d4a, 0x2e7d4a, 0xb9a27a),
  "glove-garden-tulip": G("garden", 0xf1e6d6, 0xf1e6d6, 0xe0457b, 0xffd45e, 0xc9a27a),
  "glove-garden-moss": G("garden", 0xc9c2a3, 0xc9c2a3, 0x4d6b2a, 0x8a5a2b, 0x8f8566),
  // Batch 1 (progression.ts, research/PROGRESSION-BATCH1.md), earned by playing.
  "glove-garden-buttercup": G("garden", 0xf1ead2, 0xf1ead2, 0xffc93a, 0x4f9a3a, 0xb9a27a),
  "glove-driver-saddle": G("driver", 0x8a4f2a, 0x7e4726, 0x5e341b, 0xf2e6d0, 0xf2e6d0),
  "glove-paws-hare": G("paws", 0xa07850, 0xa07850, 0x3a2a20, 0xf1e6d6, 0x3a2a20),
  "glove-wraps-chalk": G("wraps", 0xf2efe8, 0xe6e2d8, 0xf2efe8, 0x8a8f99, 0xc9c4b8),
  "glove-specialist-nightshift": G("specialist", 0x1b1d22, 0x2a2d33, 0xffa63a, 0x1b1d22, 0xffa63a),
  "glove-moto-racer": G("moto", 0xf4f4f6, 0xd8262f, 0xd8262f, 0x1b1b22, 0x1b1b22),
  "glove-garden-pumpkin": G("garden", 0xefe2c6, 0xefe2c6, 0xe0701c, 0x3d6b2a, 0x8a5a2b),
  "glove-moto-devgrid": G("moto", 0x6b6e73, 0x8c8f94, 0xe8862a, 0x4d5054, 0xffffff),
  // Supporter (progression.ts SUPPORTER): the Geode. Deep teal shell and cuff, a dark stone grip, amethyst knuckle
  // pads, crystal-aqua detail.
  // Supporter: High Roller (black leather, felt-green tips, gold snap and stitching) and Borealis (navy, aurora panels).
  "glove-driver-highroller": G("driver", 0x17181c, 0x1d1e23, 0x0f5a3a, 0xe0b13a, 0xe0b13a),
  "glove-sport-borealis": G("sport", 0x14203d, 0x3ff0a0, 0x9a6bff, 0xe8f6ff, 0x5dffb0),
  "glove-specialist-geode": G("specialist", 0x1d6b74, 0x23232e, 0x7a5ce8, 0x1d6b74, 0x5ff2df),
  // v0.0.38 styles. Dress: base shell, fingers, tips = the three points, strap = the cuff, detail = the button. Aviator:
  // base leather, fingers = the knuckle panel, tips = the wrist strap, strap = the fleece, detail = the buckle. Flip
  // Mitts: base knit, fingers = the folded flap, strap = the cuff, detail = the button (tips unused: bare paws).
  "glove-mitts-oatmeal": G("mitts", 0xd9c9a8, 0xc6b28c, 0xd9c9a8, 0xb59d76, 0x6b4a2e),
  "glove-dress-ivory": G("dress", 0xf3eee3, 0xf0eadd, 0xd2c7b4, 0xe6dfd0, 0xfff8ec),
  "glove-aviator-bomber": G("aviator", 0x6e4528, 0x5a371f, 0x3a2416, 0xf0e6d2, 0xc9a24a),
  "glove-dress-noir": G("dress", 0x17171b, 0x17171b, 0xe9e6df, 0x17171b, 0xd9dbe0),
  "glove-dress-lapis": G("dress", 0x26307a, 0x26307a, 0xd9b45a, 0x7c83ff, 0xd9b45a),
  "glove-aviator-flare": G("aviator", 0x1c1218, 0xe0479f, 0xff9a3c, 0xff8fd2, 0xffd0e8),
  "glove-aviator-riptide": G("aviator", 0x0e2a4a, 0x4fb8ff, 0x1a4fd8, 0xdfeefc, 0x9fdcff),
  "glove-mitts-whiteout": G("mitts", 0xf4f6fb, 0xffffff, 0xf4f6fb, 0xb8c8ff, 0xdfe5f2),
  // Supporter: High Roller's dealer gloves, Borealis' polar night gauntlet, Tidepool's sea-glass mitts with a coral flap.
  "glove-dress-dealer": G("dress", 0x111114, 0x111114, 0xe0b13a, 0x0f5a3a, 0xffcf4a),
  "glove-aviator-polar": G("aviator", 0x14203d, 0x9a6bff, 0x3ff0a0, 0xe8f6ff, 0x5dffb0),
  "glove-mitts-tidepool": G("mitts", 0x5fc8b8, 0xff7f6e, 0x5fc8b8, 0xf3ece2, 0xfff4e6),
  // Role sets (progression.ts ROLE_SETS). Lookout: navy tactical with a hi-vis lime knuckle bar and reflective silver.
  // Workbench: ink canvas, teal-dipped tips, a brass cuff band. Keyholder: oxblood dress gloves, silver points and
  // button. Founder: violet flying gauntlet, a carrot knuckle panel, gold strap, cream fleece, a cyan buckle.
  "glove-specialist-lookout": G("specialist", 0x1b2740, 0x141a26, 0xc8f53a, 0x1b2740, 0xd8dee8),
  "glove-garden-workbench": G("garden", 0x2b3448, 0x2b3448, 0x3fd4c6, 0xc9a24a, 0x8a7a5a),
  "glove-dress-keyholder": G("dress", 0x5a1420, 0x5a1420, 0xcfd6e0, 0x3a0c14, 0xe8edf3),
  "glove-aviator-founder": G("aviator", 0x241450, 0xff7a1a, 0xffc23d, 0xfff4dc, 0x3ff0ff),
  // Draftsman (Contributor): blueprint-blue dress gloves, white points and cuff, a pale blue button.
  "glove-dress-draftsman": G("dress", 0x1d4f91, 0x1d4f91, 0xffffff, 0xf4f8ff, 0xbfe0ff),
  // v0.1.2: Wireframe (item-set.ts), the everyday glove's shape in lines.
  "glove-diamond": { ...G("dress", 0xdfeeff, 0xdfeeff, 0xdfeeff, 0xaeb4c0, 0xffffff), gem: true },
  "glove-wireframe": { ...G("knit", 0x00ffff, 0x00ffff, 0x00ffff, 0x00ffff, 0x00ffff), wire: true },
};

export const gloveStyle = (id: string | null | undefined): GloveStyle => (id && GLOVE_STYLE[id]) || GLOVE_STYLE[DEFAULT_GLOVE];

/**
 * Hilt skins (v0.0.38): how a "hilt-*" item paints a knife's hilt. Three layers, one per role (viewmodel/knives/types.ts
 * HiltRole: grip, guard, pommel); each knife has the roles it has (the carrot has no pommel cap, so a skin's pommel
 * layer just doesn't show on it). A layer is a material (viewmodel/hilts/glsl.ts HILT_KIND_CODE: "keep" leaves the
 * knife's own look for that role) and two sRGB colours: `color` the main one, `alt` the second (the wood's grain, the
 * under-wrap in a cord's diamonds, the grooves; on enamel and metal, the knife's own second-tone parts). One fixed look
 * per skin, the same on every knife, for everyone: no seeds, wear or tiers. Ids are stable forever (saved loadouts,
 * rosters and replay trailers carry them); a look can be retuned here without breaking anything.
 */
export type HiltKind = "keep" | "enamel" | "polished" | "satin" | "wood" | "leather" | "cord" | "rubber" | "bone" | "carved" | "antler" | "cork" | "stone" | "twine" | "bamboo" | "glass" | "marble";
export interface HiltLayer {
  kind: HiltKind;
  color: number;
  alt: number;
}
export interface HiltSkin {
  grip: HiltLayer;
  guard: HiltLayer;
  pommel: HiltLayer;
}
const HL = (kind: HiltKind, color: number, alt = color): HiltLayer => ({ kind, color, alt });
/** A skin whose guard and pommel share their fittings. */
const HS = (grip: HiltLayer, fittings: HiltLayer, pommel: HiltLayer = fittings): HiltSkin => ({ grip, guard: fittings, pommel });

/** "hilt-original" is null: the knife's own hilt, no skin at all (no HILT program). */
export const HILT_SKIN: Record<string, HiltSkin | null> = {
  "hilt-original": null,
  // Colourways: enamel grips, metal fittings.
  "hilt-bone-white": HS(HL("enamel", 0xf1eadb, 0xd9cfba), HL("enamel", 0xfaf6ee, 0xe2d9c6)),
  "hilt-black": HS(HL("enamel", 0x1c1d21, 0x2c2e34), HL("satin", 0x2b2e34, 0x3a3e45)),
  "hilt-brass": HS(HL("satin", 0xb98a3c, 0x8e6a2c), HL("polished", 0xe0b25a, 0xc9963f)),
  "hilt-copper": HS(HL("satin", 0x8a4a2c, 0x6e3a22), HL("polished", 0xd9825a, 0xb86a44)),
  "hilt-gunmetal": HS(HL("satin", 0x3f454e, 0x2d3239), HL("satin", 0x5a616b, 0x474d56)),
  "hilt-clover": HS(HL("enamel", 0x2f8f4a, 0x23703a), HL("enamel", 0xf3ead2, 0xe0d4b4)),
  "hilt-gilded": HS(HL("enamel", 0x16161a, 0xd9a83a), HL("polished", 0xffc94a, 0xe8a92e)),
  // Materials.
  "hilt-oak": HS(HL("wood", 0xc99a62, 0x9a6a3a), HL("polished", 0xd9a441, 0xc28c34)),
  "hilt-walnut": HS(HL("wood", 0x6b4428, 0x3e2414), HL("polished", 0xc9d1d8, 0xaab3bc)),
  "hilt-rosewood": HS(HL("wood", 0x7a2e22, 0x3f120e), HL("polished", 0xdfe5ea, 0xc3cbd2)),
  "hilt-tan-leather": HS(HL("leather", 0xb27a45, 0x6a4424), HL("satin", 0xc9963f, 0xa87a30)),
  "hilt-black-leather": HS(HL("leather", 0x1f1c1c, 0x0e0d0d), HL("polished", 0xc9d1d8, 0xaab3bc)),
  "hilt-navy-cord": HS(HL("cord", 0x22305e, 0xefe8d6), HL("polished", 0xc9d1d8, 0xaab3bc)),
  "hilt-orange-cord": HS(HL("cord", 0xff7a1a, 0x1d1f24), HL("satin", 0x3f454e, 0x2d3239)),
  "hilt-olive-rubber": HS(HL("rubber", 0x4f5a34, 0x2c3220), HL("satin", 0x3f454e, 0x2d3239)),
  "hilt-slate-cord": HS(HL("cord", 0x5b6470, 0xd8dde3), HL("satin", 0x3f454e, 0x2d3239)),
  "hilt-driftwood": HS(HL("wood", 0x9a8a74, 0x6b5e4c), HL("satin", 0xb7bec6, 0x8f979f)),
  "hilt-oxblood": HS(HL("leather", 0x6e1f1c, 0x3a0f0e), HL("polished", 0xd9a441, 0xc28c34)),
  "hilt-ebony": HS(HL("wood", 0x2b211c, 0x120d0b), HL("polished", 0xc9d1d8, 0xaab3bc)),
  "hilt-carved-bone": HS(HL("carved", 0xece2c9, 0xb9a682), HL("polished", 0xd9a441, 0xc28c34)),
  "hilt-antler": HS(HL("antler", 0xcdbb9a, 0x6e5a40), HL("satin", 0x2b2e34, 0x3a3e45)),
  "hilt-cork": HS(HL("cork", 0xc79a64, 0x7a5232), HL("satin", 0xb7bec6, 0x8f979f)),
  "hilt-twine": HS(HL("twine", 0xc8ad7a, 0x7d6440), HL("satin", 0x34373d, 0x26282d)),
  "hilt-bamboo": HS(HL("bamboo", 0xc7c27a, 0x8e8a46), HL("enamel", 0x2f7d34, 0x58c64a)),
  "hilt-marble": HS(HL("marble", 0xf2f0ea, 0x8a919b), HL("polished", 0xffc94a, 0xe8a92e)),
  // Supporter sets (progression.ts SUPPORTER_SETS).
  "hilt-geode": { grip: HL("stone", 0x1d6b74, 0x7a5ce8), guard: HL("polished", 0x5ff2df, 0x3fc9b8), pommel: HL("polished", 0x8f72ff, 0x7a5ce8) },
  "hilt-highroller": HS(HL("cord", 0x0f5a3a, 0x111114), HL("polished", 0xe0b13a, 0xc9963f)),
  "hilt-borealis": { grip: HL("leather", 0x14203d, 0x3ff0a0), guard: HL("polished", 0x9a6bff, 0x7a5ce8), pommel: HL("polished", 0x3ff0a0, 0x2fd39a) },
  "hilt-tidepool": { grip: HL("glass", 0x5fc8b8, 0xbdeee4), guard: HL("polished", 0xefe6ee, 0xd9cfd8), pommel: HL("enamel", 0xff7f6e, 0xf3ece2) },
  // Role sets (progression.ts ROLE_SETS).
  "hilt-lookout": HS(HL("rubber", 0x1b2740, 0xc8f53a), HL("satin", 0xd8dee8, 0xb8c0cc)),
  "hilt-workbench": HS(HL("wood", 0x2f6e6a, 0x1d4442), HL("polished", 0xc9a24a, 0xa8832f)),
  "hilt-keyholder": HS(HL("enamel", 0x5a1420, 0x3a0c14), HL("polished", 0xdfe5ea, 0xc3cbd2)),
  // Draftsman: blueprint-blue cord over white (the drawing's lines), white enamel fittings.
  "hilt-draftsman": HS(HL("cord", 0x1d4f91, 0xf4f8ff), HL("enamel", 0xf4f8ff, 0xbfe0ff)),
  "hilt-founder": { grip: HL("leather", 0x3a1e7a, 0xff7a1a), guard: HL("polished", 0xffc23d, 0xe8a92e), pommel: HL("enamel", 0xff7a1a, 0xffc23d) },
  // Living hilts (v0.0.43, Supporter): their skins; the moving pieces are viewmodel/hilts/live.
  ...LIVE_HILT_SKINS,
};

/** Render data of a hilt id: null for the knife's own hilt, an unknown id or a missing one. */
export const hiltSkin = (id: string | null | undefined): HiltSkin | null => (id ? (HILT_SKIN[id] ?? null) : null);

// ---------------------------------------------------------------------------------------------
// Reading

/** The trail colour a hop effect takes when none is carried (progression.ts DEFAULT_COSMETICS.trail, Gold). */
export const HOP_TRAIL_DEFAULT = DEFAULT_COSMETICS.trail!;

const slotId = (slot: CosmeticSlot, v: unknown, fallback: string): string => {
  const c = typeof v === "string" ? cosmetic(v) : null;
  return c && c.slot === slot ? c.id : fallback;
};

/**
 * The loadout a player wears, from their saved cosmetic choice (progression CosmeticChoice; unknown / wrong-slot ids
 * fall back to the defaults, retired ids read as their replacement). Unlocks are checked where choices are saved and
 * read (the API).
 */
export function loadoutFor(choice: { knife?: unknown; finish?: unknown; glove?: unknown; hilt?: unknown; hat?: unknown; body?: unknown; hairColor?: unknown; hairLength?: unknown; hairHighlight?: unknown; maskOn?: unknown; camo?: unknown; hop?: unknown; hopTrail?: unknown; trail?: unknown; back?: unknown; worn?: unknown; capeLength?: unknown; capeColor?: unknown; capeLining?: unknown; robePattern?: unknown; robeTied?: unknown; robeColor?: unknown; robePrint?: unknown; charm?: unknown; charmLength?: unknown; charmSize?: unknown; charmSwing?: unknown; charmPommel?: unknown; wireSleeves?: unknown; medal?: unknown; medalMetal?: unknown } | null | undefined, crown: 1 | 2 | 3 | null = null, medals: MedalCounts | null = null): CosmeticLoadout {
  const c = choice ?? {};
  const l: CosmeticLoadout = { knife: slotId("knife", c.knife, DEFAULT_KNIFE), finish: slotId("finish", c.finish, DEFAULT_FINISH), glove: slotId("glove", c.glove, DEFAULT_GLOVE) };
  // Absent = the knife's own hilt; only a real skin is carried (so every older reader and writer stays the same).
  const hilt = slotId("hilt", c.hilt, DEFAULT_HILT);
  if (hilt !== DEFAULT_HILT) l.hilt = hilt;
  if (crown) l.crown = crown;
  const hat = slotId("hat", c.hat, "");
  if (hat) l.hat = hat;
  if (c.body === "body-b") l.body = "body-b";
  const hair = isWig(hat) ? hairColorOf(c.hairColor) : null;
  if (hair !== null) l.hairColor = hair;
  const length = LENGTH_HATS.includes(hat) ? hairLengthOf(c.hairLength) : null;
  if (length !== null && length !== HAIR_LENGTH.default) l.hairLength = length;
  // (A saved choice carries "#rrggbb", a carried loadout the number; both come out on the highlight grid.)
  const highlight = isWig(hat) ? highlightHexOf(typeof c.hairHighlight === "number" ? (hairColorOf(c.hairHighlight) !== null ? hairHex(c.hairHighlight) : null) : c.hairHighlight) : null;
  if (highlight) l.hairHighlight = parseInt(highlight.slice(1), 16);
  if (hat === MASK_HAT && c.maskOn === true) l.maskOn = true;
  const camo = slotId("camo", c.camo, "");
  if (camo) l.camo = camo;
  // The hop effect, and the trail it takes its colours from (a saved choice names it `trail`, a carried loadout `hopTrail`).
  const hop = slotId("hop", c.hop, "");
  if (hop) {
    l.hop = hop;
    const trail = slotId("trail", c.hopTrail ?? c.trail, HOP_TRAIL_DEFAULT);
    if (trail !== HOP_TRAIL_DEFAULT) l.hopTrail = trail;
  }
  const back = slotId("back", c.back, "");
  if (back) l.back = back;
  if (back === CAPE_ITEM) {
    const length = capeLengthOf(c.capeLength), outer = capeHexOf(c.capeColor), lining = capeHexOf(c.capeLining);
    if (length !== null && length !== CAPE_LENGTH.default) l.capeLength = length;
    if (outer) l.capeColor = parseInt(outer.slice(1), 16);
    if (lining) l.capeLining = parseInt(lining.slice(1), 16);
  }
  if (back === MEDAL_ITEM) {
    // From the medals held and the saved pick where the loadout is made (the API, the Loadout); a carried loadout
    // already has its code.
    const code = medals ? medalCode(c.medalMetal, medals) : medalCodeOf(c.medal);
    if (code !== null) l.medal = code;
    // Its owner holds no medal any more (the podium rolled forward): like the name badge, it is gone.
    if (medals && !heldMetals(medals).length) (delete l.back, delete l.medal);
  }
  if (back === ROBE_ITEM) {
    const pattern = robePatternOf(c.robePattern), cloth = capeHexOf(c.robeColor), print = capeHexOf(c.robePrint);
    if (pattern !== null) l.robePattern = pattern;
    if (c.robeTied === true) l.robeTied = true;
    if (cloth) l.robeColor = parseInt(cloth.slice(1), 16);
    if (print) l.robePrint = parseInt(print.slice(1), 16);
  }
  const worn = slotId("worn", c.worn, "");
  if (worn) l.worn = worn;
  const charm = slotId("charm", c.charm, "");
  if (charm) {
    l.charm = charm;
    const length = charmLengthOf(c.charmLength), size = charmSizeOf(c.charmSize), swing = charmSwingOf(c.charmSwing);
    if (length !== null && length !== CHARM_LENGTH.default) l.charmLength = length;
    if (size !== null && size !== CHARM_SIZE.default) l.charmSize = size;
    if (swing !== null && swing !== CHARM_SWING.default) l.charmSwing = swing;
    if (c.charmPommel === true) l.charmPommel = true;
  }
  if (l.glove === WIRE_GLOVE && c.wireSleeves === true) l.wireSleeves = true;
  return l;
}

const crownIn = (v: unknown): 1 | 2 | 3 | null => (v === 1 || v === 2 || v === 3 ? v : null);

/**
 * Lenient read of a loadout object from the wire (room roster, the local cache): null when absent, defaults for
 * anything unknown. Fields from older writers (v0.0.5 `seed` / `wear`) and anything else are dropped.
 */
export function cleanLoadout(raw: unknown): CosmeticLoadout | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return loadoutFor(r, crownIn(r.crown));
}

export const sameLoadout = (a: CosmeticLoadout | null | undefined, b: CosmeticLoadout | null | undefined) =>
  !!a && !!b && a.knife === b.knife && a.finish === b.finish && a.glove === b.glove && (a.hilt ?? DEFAULT_HILT) === (b.hilt ?? DEFAULT_HILT) && (a.crown ?? null) === (b.crown ?? null) && (a.hat ?? null) === (b.hat ?? null) && (a.body ?? "body-a") === (b.body ?? "body-a") && (a.outfit ?? null) === (b.outfit ?? null) && (a.hairColor ?? null) === (b.hairColor ?? null) && (a.hairLength ?? null) === (b.hairLength ?? null) && (a.hairHighlight ?? null) === (b.hairHighlight ?? null) && !!a.maskOn === !!b.maskOn && (a.camo ?? null) === (b.camo ?? null) && (a.hop ?? null) === (b.hop ?? null) && (a.hopTrail ?? null) === (b.hopTrail ?? null) && (a.back ?? null) === (b.back ?? null) && (a.worn ?? null) === (b.worn ?? null) && (a.capeLength ?? null) === (b.capeLength ?? null) && (a.capeColor ?? null) === (b.capeColor ?? null) && (a.capeLining ?? null) === (b.capeLining ?? null) && (a.robePattern ?? null) === (b.robePattern ?? null) && (a.robeTied ?? null) === (b.robeTied ?? null) && (a.robeColor ?? null) === (b.robeColor ?? null) && (a.robePrint ?? null) === (b.robePrint ?? null) && (a.charm ?? null) === (b.charm ?? null) && (a.charmLength ?? null) === (b.charmLength ?? null) && (a.charmSize ?? null) === (b.charmSize ?? null) && (a.charmSwing ?? null) === (b.charmSwing ?? null) && !!a.charmPommel === !!b.charmPommel && !!a.wireSleeves === !!b.wireSleeves;

export const isDefaultLoadout = (l: CosmeticLoadout) => l.knife === DEFAULT_KNIFE && l.finish === DEFAULT_FINISH && l.glove === DEFAULT_GLOVE && (l.hilt ?? DEFAULT_HILT) === DEFAULT_HILT && l.body !== "body-b" && !l.camo && !l.hop && !l.back && !l.worn && !l.charm;

// ---------------------------------------------------------------------------------------------
// Knife pool (progression.ts KnifePool): which knife is held. The pool itself never travels with a loadout: a replay
// trailer and the room roster carry the knife and finish held in that run (withPick), so every reader stays as it is.

/** A pool the game swaps between (two or more items); anything less holds the equipped knife. */
export const poolActive = (p: KnifePool | null | undefined): p is KnifePool => !!p && p.items.length >= 2;

/** The pick after item `i`: the next one in the list, or (random) any other one (`rnd` 0..1). */
export function nextPoolIndex(p: KnifePool, i: number, rnd: number = Math.random()): number {
  const n = p.items.length;
  if (n < 2) return 0;
  const at = ((Math.floor(i) % n) + n) % n;
  if (p.order === "order") return (at + 1) % n;
  return (at + 1 + Math.min(n - 2, Math.floor(rnd * (n - 1)))) % n;
}

/** `l` holding pool item `i` (wrapped into range), or `l` itself when the pool isn't active. */
export function withPick(l: CosmeticLoadout, p: KnifePool | null | undefined, i: number): CosmeticLoadout {
  if (!poolActive(p)) return l;
  const it = p.items[((Math.floor(i) % p.items.length) + p.items.length) % p.items.length];
  return it.knife === l.knife && it.finish === l.finish ? l : { ...l, knife: it.knife, finish: it.finish };
}

/**
 * Compact form of the pairs a room accepts (the equipped one plus the pool's), for the socket attachment (< 2 KB):
 * "karrotbit:sunset,whirligig:geode" (ids without their "knife-" / "fin-" prefixes).
 */
export function packPairs(pairs: readonly { knife: string; finish: string }[]): string {
  const out = new Set<string>();
  for (const p of pairs) out.add(`${p.knife.replace(/^knife-/, "")}:${p.finish.replace(/^fin-/, "")}`);
  return [...out].join(",");
}

/** Whether (knife, finish) is one of the packed pairs (packPairs). */
export const pairsHave = (packed: string | null | undefined, knife: string, finish: string): boolean =>
  !!packed && packed.split(",").includes(`${knife.replace(/^knife-/, "")}:${finish.replace(/^fin-/, "")}`);

// ---------------------------------------------------------------------------------------------
// Packed text form:
//   "2;<knife>;<finish>;<glove>[;<crown>[;<hat>[;<body>[;<outfit>[;<hair>[;<length>[;<hilt>[;<camo>[;<hop>[;<back>[;<cape>[;<head>]]]]]]]]]]]]".
// Empty tail fields are placeholders; absent body means Model A, absent outfit an unknown colourway; hair is the wig's
// colour as 6 hex digits, length the ponytail's length as a whole percent, hilt the hilt skin's id (11th field, v0.0.38),
// camo the gun camo's id (12th field, v0.0.38), hop the hop effect's id (13th, v0.0.42), with ":<trail>" after it when
// its colours come from a trail other than Gold ("hop-ring:sky" = trail-sky), back the back item's (14th, v0.0.42) and
// cape the Cape's length and colours (15th, v0.0.42: packCape, at most 8 characters; its own field and not a suffix of
// the back item's id, so a reader that knows back items but not this one still reads "back-cape" and draws the default
// cape); absent = the defaults (the knife's own hilt, no camo, no hop effect, nothing on the back, the short cape in the
// colourway's colours). Older readers ignore new fields
// (a v2 reader takes the fields it knows and stops), so every build keeps the v2 replay format.
// The 16th (v0.0.42) is the hat's own option, whichever the hat has (packHead): a wig's highlight colour as two
// characters (12 bits: four a channel, the highlight grid), or "f" for the Kitsune Mask over the face. Absent = no
// highlight / the mask pushed up, so a loadout without either packs to what it did. Two characters, because the longest
// possible trailer (every field at its longest id, a wig with a colour and a length, a hop effect with a trail, a cape
// with both colours) is 196 characters and readers up to v0.0.41 drop a trailer longer than 200: with ";" and two
// characters it is 199. Wig ids stay at 12 characters or fewer for the same reason (the Ponytail's length).
// v1 (v0.0.5 replays) was "1;<knife>;<finish>;<seed>;<wear × 10000>;<glove>[;<crown>]": still read, seed / wear ignored.

const PACK_VERSION = "2";

export function packLoadout(l: CosmeticLoadout): string {
  const outfit = outfitId(l.outfit);
  const hilt = l.hilt && l.hilt !== DEFAULT_HILT ? l.hilt : "";
  const hop = l.hop ? (l.hopTrail ? `${l.hop}:${l.hopTrail.replace(/^trail-/, "")}` : l.hop) : "";
  const tail: (string | number)[] = [l.crown ?? "", l.hat ?? "", l.body === "body-b" ? l.body : "", outfit ?? "", l.hairColor !== undefined ? hairHex(l.hairColor).slice(1) : "", l.hairLength ?? "", hilt, l.camo ?? "", hop, l.back ?? "", l.back === ROBE_ITEM ? packRobe(l) : l.back === MEDAL_ITEM ? packMedal(l) : packCape(l), packHead(l)];
  while (tail.length && tail[tail.length - 1] === "") tail.pop();
  return [PACK_VERSION, l.knife, l.finish, l.glove, ...tail].join(";");
}

/**
 * The Cape's settings in the trailer's 15th field: two characters for (length - 100) + 256 if an outer colour follows +
 * 512 if a lining colour follows, then three characters per colour (6 bits a channel: the cape's colour grid,
 * progression.ts capeHexOf), all in B64 (12 bits in two characters, 18 in three). "" when nothing is set: the trailer is
 * then what it was. At most 8 characters.
 */
const B64 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
const b64 = (n: number, digits: number) => Array.from({ length: digits }, (_, i) => B64[(n >> (6 * (digits - 1 - i))) & 63]).join("");
const unb64 = (s: string): number => [...s].reduce((n, ch) => (n < 0 || B64.indexOf(ch) < 0 ? -1 : n * 64 + B64.indexOf(ch)), 0);
const grid18 = (c: number) => (Math.round(((c >> 16) / 255) * 63) << 12) | (Math.round((((c >> 8) & 255) / 255) * 63) << 6) | Math.round(((c & 255) / 255) * 63);
const ungrid18 = (n: number) => (Math.round((((n >> 12) & 63) * 255) / 63) << 16) | (Math.round((((n >> 6) & 63) * 255) / 63) << 8) | Math.round(((n & 63) * 255) / 63);
/**
 * The Daily Medal's look in the trailer's 15th field: one character, the medal code (progression.ts medalCode: metal and
 * count step, 18 values) in B64. "" when the loadout has none. The field is the back item's own (the Cape's takes up to
 * eight characters there), so the medal makes no trailer longer than the longest there already was.
 */
export function packMedal(l: CosmeticLoadout): string {
  return l.back === MEDAL_ITEM && l.medal !== undefined && l.medal >= 0 && l.medal < MEDAL_CODES ? B64[l.medal] : "";
}
/** Inverse of packMedal: {} for an empty, malformed or out-of-range field (the default medal). */
export function unpackMedal(s: string | null | undefined): { medal?: number } {
  if (!s || s.length !== 1) return {};
  const code = B64.indexOf(s);
  return code >= 0 && code < MEDAL_CODES ? { medal: code } : {};
}
export function packCape(l: CosmeticLoadout): string {
  if (l.back !== CAPE_ITEM || (l.capeLength === undefined && l.capeColor === undefined && l.capeLining === undefined)) return "";
  const head = (l.capeLength ?? CAPE_LENGTH.default) - CAPE_LENGTH.min + (l.capeColor !== undefined ? 256 : 0) + (l.capeLining !== undefined ? 512 : 0);
  return b64(head, 2) + (l.capeColor !== undefined ? b64(grid18(l.capeColor), 3) : "") + (l.capeLining !== undefined ? b64(grid18(l.capeLining), 3) : "");
}
/** Inverse of packCape: the fields it carries; {} for an empty, malformed or out-of-range field (the default cape). */
export function unpackCape(s: string | null | undefined): { capeLength?: number; capeColor?: number; capeLining?: number } {
  if (!s || s.length < 2) return {};
  const head = unb64(s.slice(0, 2));
  if (head < 0 || head >= 1024) return {};
  const outer = !!(head & 256), lining = !!(head & 512);
  if (s.length !== 2 + (outer ? 3 : 0) + (lining ? 3 : 0)) return {};
  const length = capeLengthOf((head & 255) + CAPE_LENGTH.min);
  const a = outer ? unb64(s.slice(2, 5)) : 0, b = lining ? unb64(s.slice(outer ? 5 : 2)) : 0;
  if (length === null || a < 0 || b < 0) return {};
  return { ...(length !== CAPE_LENGTH.default ? { capeLength: length } : {}), ...(outer ? { capeColor: ungrid18(a) } : {}), ...(lining ? { capeLining: ungrid18(b) } : {}) };
}
/**
 * The hat's own option for the trailer's 16th field: a wig's highlight as two characters (r, g, b at four bits each),
 * "f" for the Kitsune Mask over the face, "" when neither is set.
 */
export function packHead(l: CosmeticLoadout): string {
  if (isWig(l.hat) && l.hairHighlight !== undefined) {
    const c = l.hairHighlight, n = (((c >> 16) & 255) >> 4 << 8) | (((c >> 8) & 255) >> 4 << 4) | ((c & 255) >> 4);
    return b64(n, 2);
  }
  return l.hat === MASK_HAT && l.maskOn ? "f" : "";
}
/** Inverse of packHead, as loadoutFor's fields; {} for an empty or malformed field (loadoutFor keeps only what the hat takes). */
export function unpackHead(s: string | null | undefined): { hairHighlight?: number; maskOn?: true } {
  if (s === "f") return { maskOn: true };
  if (!s || s.length !== 2) return {};
  const n = unb64(s);
  if (n < 0) return {};
  return { hairHighlight: (((n >> 8) & 15) * 17 << 16) | (((n >> 4) & 15) * 17 << 8) | ((n & 15) * 17) };
}

/**
 * The Robe's settings in the same 15th field (it belongs to whichever back item is worn), laid out like the Cape's: two
 * characters for the pattern (0 .. 4) + 8 if tied + 256 if a cloth colour follows + 512 if a print colour follows, then
 * three characters per colour. "" when nothing is set. At most 8 characters, so the longest trailer is no longer.
 */
export function packRobe(l: CosmeticLoadout): string {
  if (l.back !== ROBE_ITEM || (l.robePattern === undefined && !l.robeTied && l.robeColor === undefined && l.robePrint === undefined)) return "";
  const head = (l.robePattern ?? 0) + (l.robeTied ? 8 : 0) + (l.robeColor !== undefined ? 256 : 0) + (l.robePrint !== undefined ? 512 : 0);
  return b64(head, 2) + (l.robeColor !== undefined ? b64(grid18(l.robeColor), 3) : "") + (l.robePrint !== undefined ? b64(grid18(l.robePrint), 3) : "");
}
/** Inverse of packRobe: {} for an empty, malformed or out-of-range field (the default robe). */
export function unpackRobe(s: string | null | undefined): { robePattern?: number; robeTied?: true; robeColor?: number; robePrint?: number } {
  if (!s || s.length < 2) return {};
  const head = unb64(s.slice(0, 2));
  if (head < 0 || head >= 1024 || head & 0xf0) return {};
  const cloth = !!(head & 256), print = !!(head & 512);
  if (s.length !== 2 + (cloth ? 3 : 0) + (print ? 3 : 0)) return {};
  const pattern = head & 7;
  const a = cloth ? unb64(s.slice(2, 5)) : 0, b = print ? unb64(s.slice(cloth ? 5 : 2)) : 0;
  if ((pattern !== 0 && robePatternOf(pattern) === null) || a < 0 || b < 0) return {};
  return { ...(pattern ? { robePattern: pattern } : {}), ...(head & 8 ? { robeTied: true as const } : {}), ...(cloth ? { robeColor: ungrid18(a) } : {}), ...(print ? { robePrint: ungrid18(b) } : {}) };
}

/**
 * The loadout's continuation (v0.0.43): the fields that come after packLoadout's 16, in their own text, which replays
 * carry in their own trailer after every other one (replay.ts BHLX) so packLoadout's text, and every reader that drops
 * it past 200 characters, never changes. "" when there is nothing to carry (no trailer is written).
 *   "<charm>[;<charm options>[;<worn>[;<sleeves>]]]"
 * charm = the charm's id; options = two characters (B64, 12 bits: the cord's length step + 16 × the size step + 128 ×
 * the swing step + 2048 if it hangs from the pommel), only when one isn't its default. worn (v0.1.0) = what else the
 * bunny wears; empty fields before it are placeholders (";;wear-scarf" with no charm: a reader from before it sees no
 * charm and stops). sleeves (v0.1.2) = "1" for wireSleeves. Later fields append after a ";".
 * At most 200 characters, like packLoadout's.
 */
export function packLoadoutExt(l: CosmeticLoadout): string {
  const tail = l.wireSleeves ? `;${l.worn ?? ""};1` : l.worn ? `;${l.worn}` : "";
  if (!l.charm) return tail && `;${tail}`;
  const opt = l.charmLength !== undefined || l.charmSize !== undefined || l.charmSwing !== undefined || l.charmPommel;
  if (!opt) return l.charm + (tail && `;${tail}`);
  const step = (v: number | undefined, r: { min: number; step: number; default: number }) => ((v ?? r.default) - r.min) / r.step;
  const n = step(l.charmLength, CHARM_LENGTH) + 16 * step(l.charmSize, CHARM_SIZE) + 128 * step(l.charmSwing, CHARM_SWING) + (l.charmPommel ? 2048 : 0);
  return `${l.charm};${b64(n, 2)}${tail}`;
}
/**
 * Inverse of packLoadoutExt, as loadoutFor's fields ({} for nothing, an empty or malformed text, or an unknown charm:
 * loadoutFor then drops the charm's fields). A malformed options field keeps the charm at its defaults.
 */
export function unpackLoadoutExt(s: string | null | undefined): { charm?: string; charmLength?: number; charmSize?: number; charmSwing?: number; charmPommel?: true; worn?: string; wireSleeves?: true } {
  if (!s || s.length > 200) return {};
  const [charm, opt, item, sleeves] = s.split(";");
  const worn = { ...(item ? { worn: item } : {}), ...(sleeves === "1" ? { wireSleeves: true as const } : {}) };
  if (!charm) return worn;
  const n = opt && opt.length === 2 ? unb64(opt) : -1;
  if (n < 0 || n >= 4096) return { charm, ...worn };
  const at = (k: number, r: { min: number; step: number }) => r.min + k * r.step;
  return { charm, charmLength: at(n & 15, CHARM_LENGTH), charmSize: at((n >> 4) & 7, CHARM_SIZE), charmSwing: at((n >> 7) & 15, CHARM_SWING), ...(n & 2048 ? { charmPommel: true as const } : {}), ...worn };
}

/** `l` with the continuation's fields (unpackLoadoutExt) checked and added: an unknown charm or worn item adds nothing. */
export function withLoadoutExt(l: CosmeticLoadout, s: string | null | undefined): CosmeticLoadout {
  const raw = unpackLoadoutExt(s), x = loadoutFor(raw);
  if (raw.wireSleeves && l.glove === WIRE_GLOVE) l = { ...l, wireSleeves: true };
  if (x.worn) l = { ...l, worn: x.worn };
  if (!x.charm) return l;
  const { charm, charmLength, charmSize, charmSwing, charmPommel } = x;
  return { ...l, charm, ...(charmLength !== undefined ? { charmLength } : {}), ...(charmSize !== undefined ? { charmSize } : {}), ...(charmSwing !== undefined ? { charmSwing } : {}), ...(charmPommel ? { charmPommel } : {}) };
}

/** A known colourway id (retired ids read as their replacement), else null. */
const outfitId = (v: unknown): string | null => {
  const c = typeof v === "string" && v ? cosmetic(v) : null;
  return c?.slot === "outfit" ? c.id : null;
};

/** The 13th pack field ("hop-ring" or "hop-ring:sky") as loadoutFor's hop and hopTrail. */
const hopField = (v: string | undefined): { hop?: string; hopTrail?: string } => {
  if (!v) return {};
  const [hop, trail] = v.split(":");
  return trail ? { hop, hopTrail: `trail-${trail}` } : { hop };
};

/** Inverse of packLoadout (v2, or a v1 trailer); null for anything else. Unknown ids fall back to the defaults. */
export function unpackLoadout(s: string | null | undefined): CosmeticLoadout | null {
  if (!s || s.length > 200) return null;
  const f = s.split(";");
  if (f[0] === "2" && f.length >= 4) {
    const l = cleanLoadout({ knife: f[1], finish: f[2], glove: f[3], crown: f[4] ? Number(f[4]) : null, hat: f[5], body: f[6], hairColor: f[8] ? `#${f[8]}` : undefined, hairLength: f[9] && /^\d+$/.test(f[9]) ? Number(f[9]) : undefined, hilt: f[10] || undefined, camo: f[11], ...hopField(f[12]), back: f[13], ...(f[13] === ROBE_ITEM ? unpackRobe(f[14]) : f[13] === MEDAL_ITEM ? unpackMedal(f[14]) : unpackCape(f[14])), ...unpackHead(f[15]) })!;
    const outfit = outfitId(f[7]);
    return outfit ? { ...l, outfit } : l;
  }
  if (f[0] === "1" && f.length >= 6) {
    if (!Number.isInteger(Number(f[3])) || !Number.isInteger(Number(f[4]))) return null;
    return cleanLoadout({ knife: f[1], finish: f[2], glove: f[5], crown: f[6] ? Number(f[6]) : null });
  }
  return null;
}
