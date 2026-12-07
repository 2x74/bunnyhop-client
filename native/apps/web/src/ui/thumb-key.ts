// The key a Loadout thumbnail is stored under (ui/thumb-store.ts) across page loads and releases: everything its pixels
// depend on, so a stored picture is only ever shown where drawing it again would give the same one.
//
//   family . look hash   The code and assets that draw this family of thumbnails (build/thumb-look.ts: a tree-shaken
//                        bundle of the drawing code, the WASM, three.js and its patch), made at build time. A release
//                        that leaves it alone keeps the pictures; one that changes it draws them again.
//   job key              What the tile shows (loadout-view.ts thumbJob: the item, knife, finish, hilt, outfit, cape /
//                        robe / medal choices, the glove hand).
//   run-time state       Everything else the drawing reads (FAMILY_STATE below): the thumbnail's size and the pixel
//                        ratio, the antialiasing, the graphics look tiers and settings, the outfit and glow the models
//                        are dressed in, the viewmodel settings, whether the CS:S animations are loaded and which
//                        animation files the hosted content has.
//
// Medal, nameplate, frame and card tiles draw text in the page's CSS fonts, which no look hash covers: they are stored
// for the current build only (PER_BUILD), as every thumbnail was before.

/** The look hash of each family (build/thumb-look.ts), put in by the build (vite.config.ts); none in dev or tests. */
declare const __THUMB_LOOK__: Record<ThumbFamily, string> | null | undefined;
export const THUMB_LOOK: Record<ThumbFamily, string> | null = typeof __THUMB_LOOK__ === "object" ? __THUMB_LOOK__ : null;

export type ThumbFamily = "knife" | "glove" | "item";

/** Item kinds that draw text with the page's fonts (notify/item3d-scenes.ts plaque / medal / frame / card). */
export const PER_BUILD: ReadonlySet<string> = new Set(["plaque", "medal", "frame", "card"]);

/** The run-time state a thumbnail can depend on (gathered by the stage: loadout-stage.ts thumbState). */
export interface ThumbState {
  /** The thumbnail's size (device pixels), the stage's pixel ratio and whether its context is antialiased. */
  w: number;
  h: number;
  pixelRatio: number;
  antialias: boolean;
  /** player/look-tier.ts, viewmodel/finishes/detail.ts cosmeticsTier, finishes/shader.ts cosmeticsStill and FINISH_LOD. */
  lookTier: number;
  cosTier: number;
  still: boolean;
  /** finishes/shader.ts cosmeticsStudio (the avatar renderer holds the clock and builds full detail). */
  studio: boolean;
  finishLod: boolean;
  /** prefers-reduced-motion (hop effects, gun effects). */
  reducedMotion: boolean;
  /** prefs.get().graphics (the presets the tiers come from, Potato, ...). */
  graphics: unknown;
  /** prefs.get().viewmodel (hand, FOV, offsets, bob, sway, inspect). */
  viewmodel: unknown;
  firstPersonRobe: boolean;
  firstPersonGlow: boolean;
  showPlayerGlow: boolean;
  showHopFx: boolean;
  /** player/cosmetics.ts: the equipped outfit (the knife showcase's and the hands' colours), glow, held loadout, ghost. */
  outfit: string;
  glow: unknown;
  heldLoadout: unknown;
  ghost: unknown;
  /** The CS:S animations (player/studio/loader.ts): the bunny's and the knife viewmodel's loaded, and the hosted files. */
  animRig: boolean;
  vmAnims: boolean;
  content: string;
}

/**
 * What each family's drawing reads. test/thumb-look.test.ts holds this to the code: every pref and cosmetics value the
 * family's bundle reads must be here.
 */
export const FAMILY_STATE: Record<ThumbFamily, readonly (keyof ThumbState)[]> = {
  knife: ["w", "h", "pixelRatio", "antialias", "lookTier", "cosTier", "still", "studio", "finishLod", "reducedMotion", "outfit"],
  glove: ["w", "h", "pixelRatio", "antialias", "lookTier", "cosTier", "still", "studio", "finishLod", "reducedMotion", "graphics", "viewmodel", "firstPersonRobe", "firstPersonGlow", "outfit", "glow", "heldLoadout", "vmAnims", "content"],
  item: ["w", "h", "pixelRatio", "antialias", "lookTier", "cosTier", "still", "studio", "finishLod", "reducedMotion", "graphics", "showPlayerGlow", "showHopFx", "firstPersonGlow", "outfit", "glow", "heldLoadout", "ghost", "animRig", "content"],
};

/** The family a thumbnail belongs to, or "build" for those stored per build. */
export function familyOf(job: { kind: "knife" | "glove" | "item"; spec?: { kind: string } }): ThumbFamily | "build" {
  if (job.kind !== "item") return job.kind;
  return PER_BUILD.has(job.spec?.kind ?? "") ? "build" : "item";
}

/** JSON with sorted object keys (the same state always gives the same text). */
export function stableJson(v: unknown): string {
  if (v === undefined) return "null";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
    .join(",")}}`;
}

/** A 64-bit FNV-1a hash of a string as 16 hex digits (short keys; not for security). */
export function hash64(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x050c5d1f;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h1 >>> 15);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

/**
 * A thumbnail's stored key, or null when it can't be stored (dev and tests: no look hashes; no build id for a per-build
 * one). `look` and `build` default to this page's.
 */
export function thumbKey(job: { kind: "knife" | "glove" | "item"; key: string; spec?: { kind: string } }, state: ThumbState, look: Record<ThumbFamily, string> | null = THUMB_LOOK, build: string | null = null): string | null {
  if (!look) return null;
  const fam = familyOf(job);
  const fields = fam === "build" ? FAMILY_STATE.item : FAMILY_STATE[fam];
  const tag = fam === "build" ? (build ? `build.${hash64(build)}` : null) : `${fam}.${look[fam]}`;
  if (!tag) return null;
  const picked: Record<string, unknown> = {};
  for (const f of fields) picked[f] = state[f];
  return `${tag}|${job.key}|${hash64(stableJson(picked))}`;
}

/** Whether a stored key is one this page can still show (its family's look is this build's): else it is pruned. */
export function liveKey(key: string, look: Record<ThumbFamily, string> | null = THUMB_LOOK, build: string | null = null): boolean {
  const tag = key.slice(0, key.indexOf("|"));
  const dot = tag.indexOf(".");
  const fam = tag.slice(0, dot), h = tag.slice(dot + 1);
  if (fam === "build") return !!build && h === hash64(build);
  return !!look && (fam === "knife" || fam === "glove" || fam === "item") && look[fam] === h;
}
