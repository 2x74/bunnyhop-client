// Production blade finishes and glove styles, folded into the player solid material (player/materials.ts) behind
// `#define FINISH n` / `#define GLOVE`: one program variant per equipped finish (compiled when you equip it, ~10 ms),
// still one material and one draw call for the viewmodel and for each third-person bunny, no textures.
//
// Inputs: the `finishUV` vertex attribute every knife writes through the Builder (player/bunny/builder.ts; layout in
// viewmodel/knives/types.ts): x along the blade 0 (guard) .. 1 (tip), y across it -1..1, z part id (PART: 1 blade,
// 4 glove), w edge weight (glove wear). Meshes built before the knife registry get the same attribute from layout.ts.
// Glove styles (`#define GLOVE`, viewmodel/gloves/glsl.ts) read their colour slot + material from the accent code and
// seam distance / wear from finishUV. Pattern space is the carrot blade's side projection (Knife_Handle z, y), so a
// finish looks the same on every knife and in first and third person.
//
// Each finish is ONE fixed design (owner call, v0.0.6): its placement, scale and colours are constants in its recipe
// below, the same for every player. No per-player seed, no wear. The lineup (progression.ts): Sunset (sky gradient
// with cloud streaks), Ember Glaze (kiln heat field + crackle), Tiger Lily (petal orange, dark freckles), Nebula
// (gas clouds + twinkling stars), Dewdrop Web (silver web and dew on dawn blue), Frost (ice + frost ferns), Heartbeet
// (beetroot rings), Four-Leaf (emerald with scattered clovers, a few gold), Founder's Gold (the owner's: molten gold
// with a sweeping shimmer), and the Supporter's three, all animated: Geode (a split geode: stone rim, agate bands,
// crystal facets that a shine crosses), Rift (angular cracks of light in a dark plum blade, a pulse running up them)
// and Spectrum (a halftone hex grid with broad colour bands drifting through it); High Roller's Gold Leaf (torn gold
// leaf on black lacquer, a crossing sheen) and Borealis's Aurora (rippling curtains of light over faint stars), and
// the Supporter metals (polishedShade below: Emerald, Ruby and Sapphire Steel, Pearl, Chromatic, Chrome), shaded as
// polished metal rather than painted, their look in a view-fixed reflection. Broad blades (the Clover Cleaver)
// give their own half width (FIN_HALF), so a pattern lies on them at its own proportions instead of stretched across. Self-lit parts
// come back in `emit` and skip the lighting. Potato mode holds the clock still (setCosmeticsStill). A future
// player tint (loadout.ts CosmeticLoadout.tint) would arrive as one more uniform set in setFinishUniforms and read by
// the recipes that opt in; nothing reads it yet.

import * as THREE from "three";
import type { PlayerUniforms } from "../../player/materials";
import { finishStyle, gloveStyle, hiltSkin, type CosmeticLoadout, type FinishKind, type GloveStyle, type HiltSkin } from "../../loadout";
import { vmRig } from "../rig";
import { NOISE_GLSL } from "./glsl";
import { CAMO_STYLE, camoStyle } from "../../camo";
import { chaseAtOnce } from "../chase/prepared";
import { CHASE_FRAGMENT_PARS, CHASE_VERTEX_MAIN, CHASE_VERTEX_PARS } from "../chase/glsl";
import { GEM_CUT } from "../chase/diamond";
import { FIN_ENV_LODS, FIN_ENV_UNIFORMS } from "./environment";
import { METAL_FRAGMENT_PARS, METAL_VERTEX_MAIN, METAL_VERTEX_PARS, metalUniforms, setBladeMarks, type MetalUniforms } from "../metals/glsl";
import { GLOVE_FRAGMENT_PARS, GLOVE_VERTEX_MAIN, GLOVE_VERTEX_PARS } from "../gloves/glsl";
import { COS_ENV_ON, COS_TIER, cosEnvUniform, DETAIL_PARS, KNIFE_PARS, type CosEnvUniform } from "./detail";
import { HILT_FRAGMENT_PARS, HILT_KIND_CODE, HILT_VERTEX_MAIN, HILT_VERTEX_PARS } from "../hilts/glsl";
export { HILT_FRAGMENT_ALBEDO, HILT_FRAGMENT_LIGHT } from "../hilts/glsl";
export { GLOVE_FRAGMENT_ALBEDO, GLOVE_FRAGMENT_LIGHT } from "../gloves/glsl";

/** Whether a finish is drawn along the blade's own edges: the first-person geometry then needs edgeDist (chase/edges.ts). */
export const finishNeedsEdges = (l: MaterialLook): boolean => l.finish === FINISH_CODE.rgb;
/** The cast metals (metals/glsl.ts): they reflect the scene on the composer looks. */
export const finishIsMetal = (l: MaterialLook): boolean => l.finish >= FINISH_CODE.bronze && l.finish <= FINISH_CODE.bullion;

/** `#define FINISH n` per design (0 = no finish code at all). */
export const FINISH_CODE: Record<FinishKind, number> = { none: 0, sunset: 1, ember: 2, tigerlily: 3, nebula: 4, dewweb: 5, frost: 6, heartbeet: 7, fourleaf: 8, founder: 9, geode: 10, rift: 11, spectrum: 12, goldleaf: 13, aurora: 14, contour: 15, meteor: 16, hourglass: 17, lantern: 18, wildflower: 19, tally: 20, devgrid: 21, emerald: 22, ruby: 23, sapphire: 24, pearl: 25, chromatic: 26, chrome: 27, ruler: 28, linework: 29, sunray: 30, packice: 31, egg: 32, claydip: 33, gingham: 34, birch: 35, sticker: 36, missing: 37, rgb: 38, wire: 39, relief: 40, diamond: 41, bronze: 42, silver: 43, bullion: 44 };

/** One finished item, as the shader sees it: which design. */
export interface FinishSpec {
  kind: FinishKind;
}

export function specOf(l: Pick<CosmeticLoadout, "finish">): FinishSpec {
  return { kind: finishStyle(l.finish).kind };
}

/**
 * Program variant of a look: the FINISH code, whether glove zones are recoloured, and `detail`: the first-person
 * viewmodel's extra shading (finishes/detail.ts VM_DETAIL: knife hardware materials, the glove recipes on the knit
 * glove too, the scene reflection on hardware). Third-person bunnies never set it.
 */
export interface MaterialLook {
  finish: number;
  glove: boolean;
  detail?: boolean;
  /** A hilt skin is on (`#define HILT`, viewmodel/hilts/glsl.ts; which skin is uniforms: setHiltUniforms). */
  hilt?: boolean;
  /** Cubes in first person: the blade is the floor under real blocks (chase/blocks.ts), which are drawn too. */
  blocks?: boolean;
}

export const NO_LOOK: MaterialLook = Object.freeze({ finish: 0, glove: false });

export const lookOf = (spec: FinishSpec | null, glove: GloveStyle | null, detail = false, hilt: HiltSkin | null = null): MaterialLook => {
  const l: MaterialLook = { finish: spec ? FINISH_CODE[spec.kind] : 0, glove: !!glove && glove.style !== "knit", detail };
  if (hilt) l.hilt = true;
  if (detail && (spec?.kind === "relief" || spec?.kind === "diamond") && realBlocks()) l.blocks = true;
  return l;
};

/**
 * Cubes' real blocks, or its flat version (chase/glsl.ts chRelief) in first person too: the one switch for the blocks and
 * the dark floor under them, on knives and guns. Phones and Potato graphics take the flat one.
 */
export const realBlocks = (): boolean => studio || !(FINISH_LOD || still);

export const sameLook = (a: MaterialLook, b: MaterialLook) => a.finish === b.finish && a.glove === b.glove && !!a.detail === !!b.detail && !!a.hilt === !!b.hilt && !!a.blocks === !!b.blocks;

/** Phones / tablets: 3 noise octaves instead of 5 and no glitter (plan §4.4 FINISH_LOD). */
// globalThis: the API (cosmetics catalogue) typechecks this file without the DOM.
const g = globalThis as { matchMedia?: (q: string) => { matches: boolean }; location?: { search: string } };
export const FINISH_LOD = typeof g.matchMedia === "function" && g.matchMedia("(pointer: coarse)").matches;

export function lookDefines(l: MaterialLook): Record<string, number> {
  const d: Record<string, number> = {};
  // (Wireframe is lines, chase/wire.ts, and on a bunny RGB and Cubes are geometry, chase/tp-blade.ts: no program of
  // their own. While those are being made the blade is the plain knife's.)
  if (l.finish > 0 && l.finish !== FINISH_CODE.wire && (l.detail || l.finish < FINISH_CODE.rgb)) d.FINISH = l.finish;
  if (l.glove || l.detail) d.GLOVE = 1;
  if (l.detail) d.VM_DETAIL = 1;
  if (l.hilt) d.HILT = 1;
  if (d.FINISH && (FINISH_LOD || still) && !studio) d.FINISH_LOD = 1;
  if (l.blocks) d.CHASE_FLOOR = 1;
  return d;
}

// ---------------------------------------------------------------------------------------------
// Uniforms (added to every PlayerUniforms by playerUniforms(); unused ones cost nothing)

export interface FinishUniforms {
  uFinTime: THREE.IUniform<number>;
  /** The chase designs' clock (chaseTime below): the finishes', standing still with reduced motion too. */
  uChT: THREE.IUniform<number>;
  uChBlade: THREE.IUniform<THREE.Matrix3>;
  /** The blade's half width in pattern units at the guard and the tip (FIN_HALF); 0 = the carrot's taper. */
  uFinHalf: THREE.IUniform<THREE.Vector2>;
  /** Glove colour slots (gloves/paint.ts SLOT_G: base, fingers, tips, strap, detail; linear colours). */
  uGlove: THREE.IUniform<THREE.Color[]>;
  /** 1: the whole glove is one diamond (chase/diamond.ts). */
  uGloveGem: THREE.IUniform<number>;
  /** 1 while a first-person Diamond gun or knife waits for its stones (chase/stones.ts): it draws as one crystal. */
  uGemWait: THREE.IUniform<number>;
  /** The bunny's own program cuts these from diamond by itself (applyBodyLook): x the blade, y the gloves, z the gun. */
  uGem: THREE.IUniform<THREE.Vector3>;
  /** The metal finishes' scene reflection on the composer looks (environment.ts; shared, read-only). */
  uFinEnv: THREE.IUniform<THREE.Texture | null>;
  uFinEnvOn: THREE.IUniform<number>;
  uFinSunDir: THREE.IUniform<THREE.Vector3>;
  uFinSunColor: THREE.IUniform<THREE.Color>;
  /** Cosmetic detail tier (finishes/detail.ts; shared) and the first-person hardware's scene reflection (per block). */
  uCosTier: THREE.IUniform<number>;
  uCosEnv: CosEnvUniform;
  uCosEnvOn: THREE.IUniform<number>;
  /** Hilt skin (viewmodel/hilts/glsl.ts): per role (grip, guard, pommel) the main and second colour (linear) and the kind. */
  uHiltA: THREE.IUniform<THREE.Color[]>;
  uHiltB: THREE.IUniform<THREE.Color[]>;
  uHiltM: THREE.IUniform<THREE.Vector3>;
  /** 24 Carrot's hallmarks on the item in hand (metals/glsl.ts). */
  uMtMark: MetalUniforms["uMtMark"];
  uMtRow: MetalUniforms["uMtRow"];
  /** A bunny's blade in a cast metal (applyBodyLook): its colour; w: 1 on, 0 off. */
  uCast: THREE.IUniform<THREE.Vector4>;
}

/**
 * Potato mode (Settings -> Graphics): animated cosmetics hold still (the clock stops on STILL_T, a good-looking moment of
 * every animated finish and hat) and new finish programs compile with the cheaper FINISH_LOD path. Set by main.ts with
 * the world's potato switch; ?still=1 on the dev pages.
 */
let still = !!g.location && new URLSearchParams(g.location.search).get("still") === "1";
const STILL_T = 2.15;
export function setCosmeticsStill(on: boolean): void {
  still = on;
}
/** Shared animation preference, including cosmetics driven by each player's movement. */
export function cosmeticsStill(): boolean {
  return still && !studio;
}

/**
 * Studio stills (the avatar renderer, avatar/stage.ts, while it poses and draws): the clock held on STILL_T, so the same
 * spec always gives the same picture, but the movement-driven cosmetics (the ponytail) still simulated and the finish
 * programs built at full detail, whatever this page's Potato switch or a phone's FINISH_LOD say.
 */
let studio = false;
export function setCosmeticsStudio(on: boolean): void {
  studio = on;
}
export const cosmeticsStudio = (): boolean => studio;
// (An avatar, a frame of a video: whole the first time.)
chaseAtOnce(() => studio || clock !== null);

/**
 * A clock that replaces the wall clock for the finishes (the replay exporter: the replay's own time, so two exports of
 * the same replay draw the same twinkle / glitter / shimmer); null = the wall clock.
 */
let clock: (() => number) | null = null;
export function setFinishClock(fn: (() => number) | null): void {
  clock = fn;
}

/** One clock for every finish (twinkle, glitter, the Founder's shimmer) and hat, read by three.js at upload time. */
const FIN_TIME: THREE.IUniform<number> = {
  get value() {
    return still || studio ? STILL_T : ((clock ? clock() : performance.now() / 1000) % 3600 + 3600) % 3600;
  },
  set value(_: number) {
    /* read-only */
  },
};

/**
 * The chase designs' own time: it stands still while the game is paused, follows the replay being watched or exported,
 * and holds with reduced motion, from the moment that is switched on. Both designs repeat within CHASE_LOOP, so it
 * starts over without a jump (Cubes' wave: 7 s; RGB: 0.09 turns a second).
 */
const CHASE_LOOP = 700;
const calm = typeof g.matchMedia === "function" ? g.matchMedia("(prefers-reduced-motion: reduce)") : null;
/** Nothing of a chase design moves by itself: Potato, reduced motion, studio stills. */
export const chaseStill = (): boolean => still || studio || !!calm?.matches;
let chaseT = STILL_T, chaseRead = 0, held = false;
let replayClock: (() => number) | null = null;
/** The paused game (main.ts, every frame). A menu that covers the game lets go: its own stage is what shows then. */
export function holdChase(on: boolean): void {
  held = on;
}
/** The time of the replay being watched, in seconds (viewer.ts); null: none. */
export function setChaseClock(fn: (() => number) | null): void {
  replayClock = fn;
}
/** `now`: the wall clock (s). Moves the designs' own time on by what passed since it was last read. */
export function chaseTime(now = performance.now() / 1000): number {
  const dt = Math.min(0.1, Math.max(0, now - chaseRead)), from = clock ?? replayClock;
  chaseRead = now;
  if (still || studio) return STILL_T;
  if (chaseStill()) return chaseT;
  if (from) return (chaseT = ((from() % CHASE_LOOP) + CHASE_LOOP) % CHASE_LOOP);
  if (!held) chaseT = (chaseT + dt) % CHASE_LOOP;
  return chaseT;
}
const CHASE_TIME: THREE.IUniform<number> = {
  get value() {
    return chaseTime();
  },
  set value(_: number) {
    /* read-only */
  },
};

/** First person: from the bind pose to a knife's own axes (along the blade, across it, out of its broad side). */
let bladeTurn: THREE.Matrix3 | null = null;
const CHASE_BLADE: THREE.IUniform<THREE.Matrix3> = {
  get value() {
    if (bladeTurn) return bladeTurn;
    const r = vmRig(), o = r.bone("Knife_Handle") * 12, b = r.bind;
    // The handle's own axes in the bind pose: z along the blade, y across it, x out of its side.
    return (bladeTurn = new THREE.Matrix3().set(b[o + 2], b[o + 6], b[o + 10], b[o + 1], b[o + 5], b[o + 9], b[o], b[o + 4], b[o + 8]));
  },
  set value(_: THREE.Matrix3) {
    /* read-only */
  },
};

export function finishUniforms(): FinishUniforms {
  return {
    uFinTime: FIN_TIME,
    uChT: CHASE_TIME,
    uChBlade: CHASE_BLADE,
    uFinHalf: { value: new THREE.Vector2() },
    uGlove: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()] },
    uGloveGem: { value: 0 },
    uGemWait: { value: 0 },
    uGem: { value: new THREE.Vector3() },
    ...FIN_ENV_UNIFORMS,
    uCosTier: COS_TIER,
    uCosEnv: cosEnvUniform(),
    uCosEnvOn: COS_ENV_ON,
    uHiltA: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
    uHiltB: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
    uHiltM: { value: new THREE.Vector3() },
    ...metalUniforms(),
    uCast: { value: new THREE.Vector4(0, 0, 0, 0) }, // (w: whether it is on; three.js starts a Vector4 at w = 1)
  };
}

/**
 * Per-item finish uniforms. Nothing today: every design is baked into its recipe (the FINISH define picks it). This is
 * where a future player tint (CosmeticLoadout.tint) would be uploaded.
 */
export function setFinishUniforms(_u: PlayerUniforms, _spec: FinishSpec | null): void {}

export function setGloveUniforms(u: PlayerUniforms, g: GloveStyle | null): void {
  u.uGloveGem.value = g?.gem ? 1 : 0;
  if (!g || g.style === "knit") return;
  const cs = [g.base, g.fingers, g.tips, g.strap, g.detail];
  u.uGlove.value.forEach((c, i) => c.setHex(cs[i]));
}

/**
 * Broad blades: half width at the guard and the tip, in pattern units (the blade's length = 8.9, the carrot's). Every
 * other knife is near enough the carrot's taper and keeps it.
 */
const FIN_HALF: Record<string, readonly [number, number]> = {
  "knife-cleaver": [1.7, 1.6],
  // Not in the game (viewmodel/proposals.ts):
  "knife-spoon": [1.6, 1.9],
  "knife-hammer": [1.4, 1.1],
  "knife-brush": [4.2, 4.2],
};

/** Those of a broad blade, by the knife's cosmetic id. */
export const finHalf = (knife: string | null | undefined): readonly [number, number] | null => (knife && FIN_HALF[knife]) || null;
/** Which knife the finish lies on (its cosmetic id). */
export function setFinishShape(u: PlayerUniforms, knife: string | null | undefined): void {
  const h = finHalf(knife);
  u.uFinHalf.value.set(h ? h[0] : 0, h ? h[1] : 0);
  setBladeMarks(u, knife);
}

/** A hilt skin (loadout.ts HILT_SKIN) onto a uniform block; null leaves them (no HILT program reads them). */
export function setHiltUniforms(u: PlayerUniforms, s: HiltSkin | null): void {
  if (!s) return;
  const layers = [s.grip, s.guard, s.pommel];
  layers.forEach((l, i) => {
    u.uHiltA.value[i].setHex(l.color);
    u.uHiltB.value[i].setHex(l.alt);
  });
  u.uHiltM.value.set(HILT_KIND_CODE[s.grip.kind], HILT_KIND_CODE[s.guard.kind], HILT_KIND_CODE[s.pommel.kind]);
}

/**
 * Finish + glove + hilt of a loadout onto a uniform block; returns the program variant the material needs (`detail`: the
 * first-person viewmodel, see MaterialLook).
 */
export function applyLoadoutUniforms(u: PlayerUniforms, l: CosmeticLoadout | null, override?: FinishSpec | null, detail = false): MaterialLook {
  const spec = override !== undefined ? override : l ? specOf(l) : null;
  const glove = l ? gloveStyle(l.glove) : null;
  const hilt = l ? hiltSkin(l.hilt) : null;
  setFinishUniforms(u, spec);
  setFinishShape(u, l?.knife);
  setGloveUniforms(u, glove);
  setHiltUniforms(u, hilt);
  return lookOf(spec && spec.kind !== "none" ? spec : null, glove, detail, hilt);
}

const col = new THREE.Color();
/**
 * The same for a whole bunny, where Diamond and the cast metals are no program of their own: the one every bunny is drawn
 * with cuts the stone (player/materials.ts) and has a metal (metals/glsl.ts CAST_VERTEX_MAIN), so a player in the full set
 * joins, dresses up or turns up in a replay without a shader to wait for.
 */
export function applyBodyLook(u: PlayerUniforms, l: CosmeticLoadout | null): MaterialLook {
  const look = applyLoadoutUniforms(u, l), blade = look.finish === FINISH_CODE.diamond, hands = u.uGloveGem.value > 0.5;
  u.uGem.value.set(blade ? 1 : 0, hands ? 1 : 0, camoStyle(l?.camo)?.kind === "diamond" ? 1 : 0);
  const cast = finishIsMetal(look) && camoStyle(l!.finish.replace(/^fin-/, "camo-"));
  if (cast) col.setHex(cast.colors[0]), u.uCast.value.set(col.r, col.g, col.b, 1);
  else u.uCast.value.w = 0;
  return blade || hands || cast ? { ...look, finish: blade || cast ? 0 : look.finish, glove: look.glove && !hands } : look;
}

// ---------------------------------------------------------------------------------------------
// GLSL

/** The chase designs (viewmodel/chase/glsl.ts) by finish code. */
const CHASE_FINISH = /* glsl */ `
#ifdef FINISH
#if FINISH == 38
#define CHASE_RGB 1
#elif FINISH == 40 || FINISH == 41
#define CHASE_RELIEF 1
#endif
#ifdef FINISH_LOD
#define CHASE_LOD 1
#endif
#endif
`;
/** The cast metals (viewmodel/metals/glsl.ts) by finish code. */
const METAL_FINISH = /* glsl */ `
#ifdef FINISH
#if FINISH >= 42 && FINISH <= 44
#define METAL (FINISH - 41)
#ifdef FINISH_LOD
#define METAL_LOD 1
#endif
#endif
#endif
`;
/** A camo's colours as GLSL constants (linear): a chase finish is its camo's design, colour for colour. */
const camoGlsl = (id: string): string[] => CAMO_STYLE[id].colors.map((c) => (col.setHex(c), `vec3(${col.r.toFixed(5)}, ${col.g.toFixed(5)}, ${col.b.toFixed(5)})`));

const RGB_C = camoGlsl("camo-rgb"), REL_C = camoGlsl("camo-relief"), REL_S = CAMO_STYLE["camo-relief"].scale.toFixed(3);

/** Vertex: declarations (before main). */
export const VERTEX_PARS = /* glsl */ `
#if defined(FINISH) || defined(GLOVE) || defined(HILT)
attribute vec4 finishUV;
#endif
#ifdef FINISH
varying vec4 vFin;
#endif
${CHASE_FINISH}
#if defined(FINISH) && FINISH >= 38
${CHASE_VERTEX_PARS}
#endif
${METAL_FINISH}
#ifdef FINISH
${METAL_VERTEX_PARS}
#endif
${GLOVE_VERTEX_PARS}
${HILT_VERTEX_PARS}`;

/** Vertex: after vColor is set. Glove faces (accent code >= 16, gloves/paint.ts): colour slot + material. */
export const VERTEX_MAIN = /* glsl */ `
#ifdef FINISH
  vFin = finishUV;
#if FINISH >= 38
${CHASE_VERTEX_MAIN}
#endif
${METAL_VERTEX_MAIN}
#endif
${GLOVE_VERTEX_MAIN}
${HILT_VERTEX_MAIN}`;

/** Fragment: declarations + the finish recipes (FINISH 1..21, 28..37) + the glove materials (GLOVE). */
export const FRAGMENT_PARS = /* glsl */ `
uniform float uCosTier;
#if defined(FINISH) || defined(GLOVE) || defined(HILT)
${NOISE_GLSL}
#endif
${DETAIL_PARS}
${GLOVE_FRAGMENT_PARS}
${KNIFE_PARS}
${HILT_FRAGMENT_PARS}
#ifdef FINISH
varying vec4 vFin;
uniform float uFinTime;
uniform vec2 uFinHalf;
vec2 finRot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
// The blade's half width along it, the carrot's (viewmodel/knives carrot) or a broad blade's own: turns across -1..1 back
// into pattern units.
float finRad(float u) { return uFinHalf.x > 0.0 ? mix(uFinHalf.x, uFinHalf.y, u) : 0.8 * pow(max(1.0 - u, 0.0), 0.85) + 0.04; }
// For the recipes drawn long to suit a narrow blade: undoes that on a broad one, so their marks come out round there.
float finAcross() { return uFinHalf.x > 0.0 ? 0.47 : 1.0; }
#if FINISH == 28 || FINISH == 29
// A line of half width w (pattern units) at distance d, antialiased over a pixel (the drawn finishes, Ruler and Linework).
float finLine(float d, float w) { float aa = max(fwidth(d), 1e-4); return 1.0 - smoothstep(w - aa, w + aa, d); }
#endif

// Every recipe: (u along 0..1, v across -1..1, P = pattern units: x 2.3 .. 11.2 along, y about -0.84 .. 0.84 across)
// -> linear albedo, plus how metallic it is and any sparkle. All placements are fixed constants.
vec3 finishAlbedo(float u, float v, vec2 P, out float metal, out float sparkle, out vec3 emit) {
  metal = 0.85; sparkle = 0.0; emit = vec3(0.0);
#if FINISH == 1
  // SUNSET: a warm sky from gold at the guard through coral and rose to violet and dusk blue at the tip, slightly
  // tilted, with soft pale cloud streaks drifting along the middle of the blade.
  float s = (u - 0.5) * 0.993 + v * 0.022 + 0.53 + 0.03 * gnoise(P * 1.5);
  vec3 c0 = vec3(0.99, 0.84, 0.30), c1 = vec3(0.99, 0.52, 0.32), c2 = vec3(0.94, 0.30, 0.50), c3 = vec3(0.58, 0.26, 0.78), c4 = vec3(0.24, 0.28, 0.72);
  vec3 c = mix(c0, c1, smoothstep(0.05, 0.32, s));
  c = mix(c, c2, smoothstep(0.30, 0.55, s));
  c = mix(c, c3, smoothstep(0.55, 0.80, s));
  c = mix(c, c4, smoothstep(0.82, 1.05, s));
  float cloud = smoothstep(0.05, 0.38, fbm(vec2(P.x * 0.32, P.y * 3.6) + vec2(3.1, 7.4))) * smoothstep(0.95, 0.35, abs(v));
  c = mix(c, vec3(1.0, 0.86, 0.80), cloud * 0.4 * smoothstep(0.1, 0.45, s) * smoothstep(1.0, 0.7, s));
  metal = 0.7;
  return c * c;
#elif FINISH == 2
  // EMBER GLAZE: a kiln-fired glaze. A broad heat field runs from charcoal through ember red and orange to gold, with a
  // fine dark crackle over it.
  vec2 q = finRot(P * 0.2, 0.6) + vec2(41.0, 17.0);
  float n = (fbm(q) + 0.35 * fbm(q * 3.1 + 11.0)) * 1.25 + 0.5;
  vec3 coal = vec3(0.05, 0.03, 0.03), red = vec3(0.42, 0.04, 0.02), orange = vec3(0.92, 0.30, 0.04), gold = vec3(1.0, 0.70, 0.22);
  vec3 c = mix(coal, red, smoothstep(0.22, 0.40, n));
  c = mix(c, orange, smoothstep(0.44, 0.58, n));
  c = mix(c, gold, smoothstep(0.64, 0.82, n));
  float cr = abs(gnoise(P * vec2(2.2, 3.4) + 5.0)) + 0.5 * abs(gnoise(P * vec2(4.6, 6.8) + 9.0));
  c = mix(c, coal, (1.0 - smoothstep(0.0, 0.03, cr)) * 0.75);
  metal = 0.7;
  return c;
#elif FINISH == 3
  // TIGER LILY: petal orange, paler toward the guard, faint veins along the blade and dark maroon freckles, thickest
  // near the guard like the throat of the flower.
  vec3 c = mix(vec3(1.0, 0.66, 0.24), vec3(0.98, 0.40, 0.07), smoothstep(0.0, 0.6, u));
  float vein = smoothstep(0.7, 1.0, sin(v * 13.0 + 1.6 * gnoise(P * vec2(0.6, 1.5) + 2.0)));
  c = mix(c, vec3(1.0, 0.85, 0.55), vein * 0.25);
  vec2 g = P * vec2(1.5, 3.2 * finAcross());
  vec2 gi = floor(g), gf = fract(g);
  float spot = 0.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 cell = gi + vec2(float(i), float(j));
      float h = fh21(cell + 3.7);
      vec2 pt = vec2(float(i), float(j)) + 0.5 + 0.32 * fh22(cell + 1.9);
      float r = 0.13 + 0.1 * fh21(cell + 8.1);
      float d = length((gf - pt) * vec2(0.75, 1.0));
      spot = max(spot, step(mix(0.3, 0.85, u), h) * (1.0 - smoothstep(r * 0.7, r, d)));
    }
  c = mix(c, vec3(0.42, 0.06, 0.04), spot);
  metal = 0.75;
  return c * c;
#elif FINISH == 4
  // NEBULA: deep space with violet, blue and magenta gas clouds and a field of small stars that twinkle.
  vec2 q = finRot(P * vec2(0.45, 0.8), 0.4) + vec2(12.0, 30.0);
  vec2 w = vec2(fbm(q * 0.8), fbm(q * 0.8 + 5.2));
  float n = fbm(q + 2.0 * w);
  float n2 = fbm(q * 1.7 + 3.0 * w + 7.7);
  vec3 c = vec3(0.012, 0.006, 0.03);
  c = mix(c, vec3(0.26, 0.07, 0.50), smoothstep(-0.12, 0.32, n));
  c = mix(c, vec3(0.08, 0.20, 0.80), smoothstep(0.05, 0.42, n2) * 0.6);
  c = mix(c, vec3(0.90, 0.20, 0.58), smoothstep(0.22, 0.52, n) * 0.75);
  vec2 sg = P * 20.0;
  vec2 sf = fract(sg) - 0.5;
  float sh = fh21(floor(sg));
  float star = step(0.93, sh) * (1.0 - smoothstep(0.0, 0.16 + 0.14 * fract(sh * 37.0), length(sf)));
  c += vec3(1.0, 0.94, 0.88) * star * (0.65 + 0.35 * sin(uFinTime * 2.0 + sh * 50.0)) * 1.4;
#ifndef FINISH_LOD
  sparkle = step(0.985, sh) * star * max(0.0, sin(uFinTime * 1.7 + sh * 90.0)) * 1.2;
#endif
  metal = 0.55;
  return c;
#elif FINISH == 5
  // DEWDROP WEB: a dawn-blue blade (navy at the guard, dusk violet at the tip) under a fine silver spider web, with
  // dew beads glinting where the threads cross.
  vec3 c = mix(vec3(0.025, 0.04, 0.13), vec3(0.14, 0.13, 0.34), smoothstep(0.0, 1.0, u));
  c *= 0.85 + 0.3 * fbm3(P * 0.9 + 4.0);
  vec2 d = vec2(u, v * 0.35) - vec2(0.56, 0.04);
  float r = length(d) * 13.0, a = atan(d.y, d.x) + 0.35;
  float spokes = abs(sin(a * 4.0)) * (0.3 + r);
  float rings = abs(fract(r * (1.0 + 0.1 * abs(sin(a * 4.0)))) - 0.5);
  float thread = (1.0 - smoothstep(0.03, 0.11, spokes)) + (1.0 - smoothstep(0.012, 0.05, rings));
  c = mix(c, vec3(0.72, 0.78, 0.88), clamp(thread, 0.0, 1.0) * 0.85);
  float cell = fh21(vec2(floor(a * 4.0 / 3.14159 + 0.5), floor(r)));
  float dew = (1.0 - smoothstep(0.07, 0.15, length(vec2(spokes, rings * 1.3)))) * step(0.3, cell);
  c = mix(c, vec3(0.92, 0.97, 1.05), dew);
#ifndef FINISH_LOD
  sparkle = dew * max(0.0, sin(uFinTime * 2.2 + cell * 40.0)) * 0.9;
#endif
  metal = 0.6;
  return c;
#elif FINISH == 6
  // FROST: frosted ice. Pale glacier blue with deeper blue hollows, white frost ferns feathering across it, and a
  // fine sparkle.
  vec3 c = mix(vec3(0.18, 0.42, 0.72), vec3(0.62, 0.80, 0.95), smoothstep(-0.35, 0.35, fbm(P * 0.55 + vec2(8.0, 2.0))));
  vec2 q = P * 1.5 + vec2(4.0, 9.0);
  q += vec2(fbm(q * 0.5), fbm(q * 0.5 + 3.3)) * 1.6;
  float fern = 0.0, amp = 0.65;
  for (int i = 0; i < 4; i++) {
    fern += amp * pow(1.0 - min(1.0, abs(gnoise(q) * 2.2)), 7.0);
    q = mat2(1.7, 1.1, -1.1, 1.7) * q;
    amp *= 0.6;
  }
  c = mix(c, vec3(0.96, 0.98, 1.0), clamp(fern, 0.0, 1.0) * 0.85);
#ifndef FINISH_LOD
  float g = fh21(floor(P * 80.0));
  sparkle = step(0.992, g) * max(0.0, sin(uFinTime * 2.8 + g * 40.0)) * 1.3;
#endif
  metal = 0.8;
  return c;
#elif FINISH == 7
  // HEARTBEET: a sliced beetroot. Glossy crimson with darker and pinker rings around a heart in the middle of the
  // blade, a little uneven, like the real thing.
  vec2 d = (P - vec2(6.4, 0.05)) * vec2(0.5, finAcross());
  float r = length(d) + 0.13 * fbm(P * 1.2 + 2.0);
  float ring = 0.5 + 0.5 * sin(r * 12.0);
  vec3 c = mix(vec3(0.20, 0.0, 0.05), vec3(0.62, 0.02, 0.16), smoothstep(0.1, 0.6, ring));
  c = mix(c, vec3(0.95, 0.36, 0.60), smoothstep(0.78, 0.98, ring) * (0.4 + 0.6 * smoothstep(3.0, 0.3, r)));
  c *= 0.88 + 0.24 * gnoise(P * 6.0 + 3.0);
  metal = 0.8;
  return c;
#elif FINISH == 8
  // FOUR-LEAF: an emerald meadow with little four-leaf clovers scattered over it; about one in eight is gold.
  vec3 c = mix(vec3(0.01, 0.16, 0.06), vec3(0.05, 0.48, 0.18), smoothstep(-0.3, 0.4, fbm(P * 0.7 + vec2(21.0, 5.0))));
  vec2 g = P * vec2(1.25, 1.5);
  vec2 gi = floor(g);
  float h = fh21(gi + 7.0);
  float leaf = 0.0, vein = 0.0;
  if (h > 0.35) {
    vec2 p = fract(g) - 0.5 - 0.1 * fh22(gi + 2.0);
    p = finRot(p, h * 40.0) / (0.3 + 0.08 * fract(h * 13.0));
    float dm = 1e3;
    for (int k = 0; k < 4; k++) {
      float an = float(k) * 1.5708 + 0.7854;
      vec2 dir = vec2(cos(an), sin(an)), side = vec2(-dir.y, dir.x);
      // Each leaf: two lobes (a heart pointing at the middle).
      dm = min(dm, length(p - dir * 0.5 - side * 0.17) - 0.27);
      dm = min(dm, length(p - dir * 0.5 + side * 0.17) - 0.27);
      dm = min(dm, length(p - dir * 0.2) - 0.18);
    }
    vec2 sp = p - vec2(0.1, -0.7);
    dm = min(dm, max(abs(sp.x + sp.y * 0.3) - 0.05, abs(sp.y) - 0.38));
    leaf = 1.0 - smoothstep(-0.03, 0.05, dm);
    // Pale veins: the leaf diagonals.
    vein = leaf * (1.0 - smoothstep(0.02, 0.06, min(abs(p.x - p.y), abs(p.x + p.y)) / 1.41)) * step(length(p), 0.8);
  }
  float lucky = step(0.93, h);
  c = mix(c, mix(vec3(0.24, 0.72, 0.30), vec3(1.0, 0.72, 0.18), lucky), leaf);
  c = mix(c, mix(vec3(0.62, 0.95, 0.60), vec3(1.0, 0.92, 0.6), lucky), vein * 0.5);
#ifndef FINISH_LOD
  sparkle = leaf * lucky * max(0.0, sin(uFinTime * 2.4 + h * 60.0)) * 0.9;
#endif
  metal = mix(0.7, 0.95, leaf * lucky);
  return c;
#elif FINISH == 9
  // FOUNDER'S GOLD (the owner's): polished gold over slow molten ripples (carrot-orange in the troughs, pale gold on
  // the crests), a bright shimmer band sweeping guard -> tip every ~3.5 s, and fine glitter.
  vec2 q = finRot(P * vec2(0.5, 0.9), 1.1) + vec2(17.0, 41.0);
  float n = fbm(q * 0.8 + vec2(uFinTime * 0.06, -uFinTime * 0.02));
  vec3 deep = vec3(0.50, 0.15, 0.01), gold = vec3(0.95, 0.58, 0.10), pale = vec3(1.0, 0.86, 0.45);
  vec3 c = mix(deep, gold, smoothstep(-0.42, 0.05, n));
  c = mix(c, pale, smoothstep(0.22, 0.6, n) * 0.45);
  float band = fract(uFinTime / 3.5) * 1.9 - 0.45;
  float d = u + v * 0.22 - band;
  float sh = exp(-d * d * 140.0);
  c = mix(c, pale * 1.3, sh * 0.7);
#ifndef FINISH_LOD
  float g = fh21(floor(P * 72.0));
  sparkle = step(0.988, g) * max(0.0, sin(uFinTime * 3.2 + g * 40.0)) * 1.4 + sh * 0.35;
#else
  sparkle = sh * 0.35;
#endif
  metal = 0.97;
  return c;
#elif FINISH == 10
  // GEODE (the Supporter's): a split geode. A dark stone rim at the edges with two agate bands inside it (their widths
  // wander along the blade); the middle is a bed of big crystal facets, each a little pyramid in three close flat tones
  // of muted teal through violet toward the tip, a few pale. Every 4.5 s one shine crosses the blade guard -> tip in
  // ~0.8 s and lights the facets it passes, then nothing (a long hold, one quick glint); the crystal glows faintly.
  float edge = abs(v);
  vec2 g = P * vec2(0.8, 1.55);
  vec2 gi = floor(g), gf = fract(g);
  float d1 = 9.0, d2 = 9.0;
  vec2 c1 = vec2(0.0), o1 = vec2(0.0);
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 cell = gi + vec2(float(i), float(j));
      vec2 o = vec2(float(i), float(j)) + 0.5 + 0.32 * fh22(cell + 4.1);
      float d = length((gf - o) * vec2(1.0, 0.85));
      if (d < d1) { d2 = d1; d1 = d; c1 = cell; o1 = o; } else if (d < d2) d2 = d;
    }
  float h = fh21(c1 + 2.3);
  // Facet tone: the side of the little pyramid the point is on, lit from the upper left; 3 close flat values.
  vec2 dir = normalize(gf - o1 + 1e-4);
  float side = dot(dir, normalize(vec2(-0.6, 0.8)));
  float tone = side > 0.3 ? 1.0 : side > -0.3 ? 0.8 : 0.62;
  vec3 teal = vec3(0.02, 0.42, 0.42), viol = vec3(0.20, 0.10, 0.62), pale = vec3(0.55, 0.92, 0.86);
  vec3 cc = mix(teal, viol, clamp(u * 1.05 + (h - 0.5) * 0.45, 0.0, 1.0));
  cc = mix(cc, pale * 0.87, step(0.93, h) * 0.6);
  vec3 c = cc * tone;
  float seam = 1.0 - smoothstep(0.01, 0.035, d2 - d1);
  c = mix(c, cc * 0.35, seam * 0.8);
  // The shine: crosses the blade in ~0.8 s every 4.5 s, lighting whole facets (by their centres).
  float cyc = 4.5;
  float sw = fract(uFinTime / cyc) * cyc / 0.8 * 1.4 - 0.2;
  float cu = (c1.x + o1.x) / 0.8;
  float fu = (cu - 2.3) / 8.9 + (c1.y + o1.y) / 1.55 * 0.12;
  float lit = exp(-(fu - sw) * (fu - sw) * 90.0);
  c = mix(c, mix(cc, pale, 0.6) * 1.15, lit * (0.25 + 0.35 * tone));
  emit = cc * 0.1 * (0.85 + 0.15 * sin(uFinTime * 1.7 + h * 6.0)) + pale * lit * 0.22 * tone;
  // Stone rim and two agate bands, uneven: their widths wander along the blade.
  float e = edge + 0.025 * gnoise(vec2(P.x * 0.9, 1.7));
  // Each band's width wanders about ±35% along the blade.
  float w1 = 0.04 * (1.0 + 0.7 * gnoise(vec2(P.x * 0.7, 4.1)));
  float w2 = 0.03 * (1.0 + 0.7 * gnoise(vec2(P.x * 0.8, 9.3)));
  float band1 = smoothstep(0.73 - w1, 0.74 - w1, e) * (1.0 - smoothstep(0.77, 0.78, e));
  float band2 = smoothstep(0.81 - w2, 0.82 - w2, e) * (1.0 - smoothstep(0.85, 0.86, e));
  c = mix(c, vec3(0.50, 0.48, 0.66), band1 * 0.8);
  c = mix(c, vec3(0.22, 0.16, 0.42), band2 * 0.8);
  float shell = smoothstep(0.895, 0.915, e);
  vec3 stone = vec3(0.05, 0.045, 0.055) * (0.75 + 0.5 * fbm3(P * 6.0 + 3.0));
  c = mix(c, stone, shell);
  emit *= 1.0 - max(max(band1, band2), shell);
  sparkle = lit * 0.45 * tone;
  metal = mix(0.15, 0.3, shell);
  return c;
#elif FINISH == 11
  // RIFT (the Supporter's): a dark plum blade cracked through by a few angular fractures of lavender light (straight
  // runs that break off and start again), with a rare aqua spark where cracks meet. Every 3.8 s a pulse runs up the
  // cracks guard -> tip in ~1.2 s, then they settle to a low glow.
  float t = uFinTime;
  vec3 c = mix(vec3(0.035, 0.012, 0.045), vec3(0.085, 0.03, 0.10), smoothstep(-0.4, 0.5, fbm3(P * vec2(0.5, 1.2) + 7.0)));
  vec2 g = finRot(P, 0.5) * vec2(0.75, 1.5);
  vec2 gi = floor(g), gf = fract(g);
  float d1 = 9.0, d2 = 9.0;
  vec2 c1 = vec2(0.0), c2 = vec2(0.0);
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 cell = gi + vec2(float(i), float(j));
      vec2 o = vec2(float(i), float(j)) + 0.5 + 0.42 * fh22(cell + 1.3);
      float d = length(gf - o);
      if (d < d1) { d2 = d1; c2 = c1; d1 = d; c1 = cell; } else if (d < d2) { d2 = d; c2 = cell; }
    }
  // Only some cell borders are cracks, and those break along their length.
  float pairH = fh21(c1 + c2 + 0.37 * (c1 * c2) + 5.0);
  float on = step(0.45, pairH) * step(0.28, fract(dot(gf, vec2(2.3, 1.1)) * 1.6 + pairH * 7.0));
  float dEdge = d2 - d1;
  float crack = (1.0 - smoothstep(0.024, 0.052, dEdge)) * on;
  float core = (1.0 - smoothstep(0.004, 0.014, dEdge)) * on;
  float glowW = exp(-dEdge * 24.0) * on;
  // A junction: close to a third cell too (the cell corner), rarely.
  float junction = (1.0 - smoothstep(0.0, 0.07, dEdge + abs(d1 - 0.5 * (d1 + d2)))) * step(0.82, fh21(c1 + 9.0));
  float pulse = fract(t / 3.8) * 3.8 / 1.2 * 1.5 - 0.25;
  float pu = exp(-(u - pulse) * (u - pulse) * 40.0);
  float level = 0.85 + 0.9 * pu;
  vec3 lav = vec3(0.62, 0.48, 1.0), hot = vec3(0.92, 0.88, 1.0);
  emit = (lav * crack * 0.85 + lav * glowW * 0.35 + hot * core * (0.35 + 0.6 * pu)) * level;
  emit += vec3(0.3, 1.0, 0.9) * junction * on * (0.6 + 0.8 * pu);
  c = mix(c, lav * 0.2, glowW * 0.25);
  sparkle = crack * pu * 0.3;
  metal = 0.12;
  return c;
#elif FINISH == 12
  // SPECTRUM (the Supporter's): a black blade printed with a halftone grid of little hexagons (each a little different
  // in size and place, a few missing); one or two broad bands of colour (aqua, azure, amethyst) drift guard -> tip
  // through it over ~6 s, the hexagons swelling slightly where a band is bright.
  float t = uFinTime;
  vec2 Pg = P;
  // Hex grid (pattern units), rotated a little; hexagonal dots (hex distance).
  vec2 hp = finRot(Pg, 0.35) * 2.4;
  vec2 r = vec2(1.0, 1.7320508);
  vec2 ha = mod(hp, r) - r * 0.5, hb = mod(hp - r * 0.5, r) - r * 0.5;
  bool inA = dot(ha, ha) < dot(hb, hb);
  vec2 hc = inA ? ha : hb;
  // Each dot is its own: a stable size (±12%), a nudge (±8%), and about one in eight left out.
  vec2 hid = floor(inA ? hp / r : (hp - r * 0.5) / r) + (inA ? vec2(0.0) : vec2(0.5));
  float hh = fh21(hid + 3.1);
  hc -= 0.08 * fh22(hid + 7.7);
  vec2 ah = abs(hc);
  float hd = max(ah.x * 0.866 + ah.y * 0.5, ah.y);
  // The drifting colour field: ~1.3 colour cycles across the blade, one cycle passing every ~6 s.
  float f = (Pg.x - 2.3) / 8.9 * 1.3 - t / 6.0 + 0.04 * Pg.y;
  vec3 c0 = vec3(0.05, 0.85, 0.75), c1 = vec3(0.08, 0.38, 1.0), c2 = vec3(0.48, 0.16, 0.95);
  float x = fract(f) * 3.0;
  vec3 col = x < 1.0 ? mix(c0, c1, smoothstep(0.0, 1.0, x)) : x < 2.0 ? mix(c1, c2, smoothstep(1.0, 2.0, x)) : mix(c2, c0, smoothstep(2.0, 3.0, x));
  float bright = 0.5 + 0.5 * sin(fract(f) * 6.28318);
  float rad = 0.30 * (0.88 + 0.24 * hh) * (1.0 + 0.06 * bright);
  float dotM = (1.0 - smoothstep(rad - 0.035, rad, hd)) * step(0.12, fract(hh * 13.7));
  vec3 c = vec3(0.01, 0.01, 0.016);
  emit = col * dotM * (0.4 + 0.3 * bright);
  c = mix(c, col * 0.25, dotM);
  sparkle = 0.0;
  metal = 0.3;
  return c;
#elif FINISH == 13
  // GOLD LEAF (the Supporter's High Roller): torn sheets of gold leaf laid on black lacquer, fine cracks through the
  // leaf, a soft sheen crossing guard -> tip every 5 s and a few glints on the gold.
  float t = uFinTime;
  float leafN = fbm(P * vec2(0.55, 1.3) + vec2(9.0, 4.0)) + 0.25 * gnoise(P * 3.2 + 1.7);
  float leaf = smoothstep(-0.02, 0.03, leafN);
  vec3 lacquer = vec3(0.012, 0.010, 0.012) + vec3(0.02, 0.012, 0.004) * smoothstep(0.0, 0.25, leafN + 0.1);
  vec3 gold = mix(vec3(0.62, 0.34, 0.05), vec3(1.0, 0.74, 0.26), smoothstep(-0.2, 0.4, gnoise(P * 1.8 + 6.0)));
  float crack = 1.0 - smoothstep(0.0, 0.035, abs(gnoise(P * vec2(2.6, 4.2) + 11.0)));
  gold = mix(gold, gold * 0.35, crack * 0.8);
  // The leaf's torn edge catches a little light.
  float rim = smoothstep(-0.02, 0.0, leafN) * (1.0 - smoothstep(0.0, 0.03, leafN));
  vec3 c = mix(lacquer, gold, leaf);
  c = mix(c, vec3(1.0, 0.86, 0.5), rim * 0.6);
  float band = fract(t / 5.0) * 1.8 - 0.4;
  float d = u + v * 0.18 - band;
  float sh = exp(-d * d * 120.0) * leaf;
  c = mix(c, vec3(1.0, 0.9, 0.62), sh * 0.6);
  emit = vec3(1.0, 0.78, 0.35) * sh * 0.25;
#ifndef FINISH_LOD
  float g = fh21(floor(P * 60.0));
  sparkle = step(0.985, g) * leaf * max(0.0, sin(t * 3.0 + g * 50.0)) * 1.3 + sh * 0.3;
#else
  sparkle = sh * 0.3;
#endif
  metal = mix(0.25, 0.97, leaf);
  return c;
#elif FINISH == 14
  // AURORA (the Supporter's Borealis): a night-blue blade under curtains of aurora light that ripple along it, green at
  // the cutting edge's side rising into violet, fine vertical rays through them, and a few faint stars behind.
  float t = uFinTime;
  vec3 c = mix(vec3(0.004, 0.008, 0.03), vec3(0.01, 0.02, 0.06), smoothstep(-0.8, 0.8, v));
  float sway = fbm3(vec2(P.x * 0.35 + t * 0.06, 2.0)) * 3.0;
  float curtain = 0.5 + 0.5 * sin(P.x * 1.6 + sway + t * 0.5);
  curtain = smoothstep(0.35, 1.0, curtain);
  float rays = 0.65 + 0.35 * sin(P.x * 34.0 + gnoise(vec2(P.x * 3.0, t * 0.3)) * 3.0);
  // Height in the curtain: bright low (v near -1), fading upward; the lower edge ripples.
  float base = -0.75 + 0.18 * sin(P.x * 2.3 + t * 0.7);
  float hgt = clamp((v - base) / 1.5, 0.0, 1.0);
  float body = smoothstep(0.0, 0.08, v - base) * (1.0 - hgt) * (1.0 - hgt * 0.4);
  vec3 col = mix(vec3(0.15, 1.0, 0.55), vec3(0.55, 0.25, 1.0), smoothstep(0.15, 0.85, hgt));
  float a = curtain * rays * body;
  emit = col * a * 0.95;
  c += col * a * 0.12;
#ifndef FINISH_LOD
  vec2 sg = P * 16.0;
  float shh = fh21(floor(sg));
  float star = step(0.96, shh) * (1.0 - smoothstep(0.0, 0.16, length(fract(sg) - 0.5)));
  emit += vec3(0.85, 0.9, 1.0) * star * (0.35 + 0.25 * sin(t * 1.7 + shh * 40.0)) * (1.0 - a);
#endif
  metal = 0.35;
  return c;
#elif FINISH == 15
  // CONTOUR (Centurion, 100 maps): a topographic map. Slate blue, a little lighter on the high ground, with cream contour
  // lines and every fifth line in carrot orange.
  float h = fbm3(P * vec2(0.32, 0.85 * finAcross()) + vec2(5.3, 1.7)) * 1.6 + 0.12 * gnoise(P * 1.3 + 9.0);
  vec3 c = mix(vec3(0.17, 0.24, 0.34), vec3(0.22, 0.31, 0.43), smoothstep(-0.5, 0.5, h));
  float f = h * 6.0;
  float d = abs(fract(f + 0.5) - 0.5) / max(fwidth(f), 1e-4);
  float line = 1.0 - smoothstep(0.5, 1.3, d);
  float major = step(abs(mod(floor(f + 0.5), 5.0)), 0.5);
  c = mix(c, mix(vec3(0.94, 0.90, 0.81), vec3(1.0, 0.54, 0.16), major), line * (0.8 + 0.2 * major));
  metal = 0.4;
  return c * c;
#elif FINISH == 16
  // METEOR (Hard Five, 5 T4 clears): black iron with a fine speckle, crossed by three falling streaks: a white-hot head
  // cooling through orange to a dull red tail. The heads glint now and then.
  vec3 c = mix(vec3(0.05, 0.05, 0.06), vec3(0.11, 0.11, 0.13), smoothstep(-0.4, 0.4, fbm3(P * 1.4 + 3.0)));
  float sp = fh21(floor(P * 70.0));
  c = mix(c, vec3(0.45, 0.47, 0.54), step(0.994, sp) * 0.5);
  vec2 dir = normalize(vec2(1.0, -0.4));
  vec2 nrm = vec2(-dir.y, dir.x);
  float heat = 0.0, headGlow = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 head = vec2(5.0 + fi * 2.4, 0.3 - fi * 0.16);
    float len = 2.6 - 0.4 * fi;
    vec2 q = P - head;
    float s = -dot(q, dir);            // 0 at the head, growing along the tail
    float t = dot(q, nrm);
    float a = clamp(s / len, 0.0, 1.0);
    float w = mix(0.13, 0.02, a);
    float on = step(-0.06, s) * step(s, len);
    float k = on * (1.0 - smoothstep(w * 0.4, w, abs(t)));
    heat = max(heat, k * (1.0 - a));
    headGlow = max(headGlow, exp(-dot(q, q) * 40.0));
  }
  vec3 hot = heat > 0.7 ? mix(vec3(1.0, 0.62, 0.25), vec3(1.0, 0.97, 0.9), (heat - 0.7) / 0.3)
           : heat > 0.3 ? mix(vec3(0.75, 0.12, 0.04), vec3(1.0, 0.62, 0.25), (heat - 0.3) / 0.4)
           : mix(vec3(0.25, 0.04, 0.03), vec3(0.75, 0.12, 0.04), heat / 0.3);
  float lit = smoothstep(0.0, 0.08, heat);
  c = mix(c, hot * 0.6, lit);
  emit = hot * lit * 0.9 + vec3(1.0, 0.85, 0.6) * headGlow * 0.7;
#ifndef FINISH_LOD
  sparkle = headGlow * max(0.0, sin(uFinTime * 2.3)) * 0.8;
#endif
  metal = 0.75;
  return c;
#elif FINISH == 17
  // HOURGLASS (Lifer, 50 h): sand. Pale gold to toasted dunes in soft ripples across the blade, a fine grain, and the
  // ripples creeping slowly toward the tip.
  float ph = P.x * 4.2 + 1.4 * gnoise(P * vec2(0.6, 1.4) + 2.0) + v * 1.1 - uFinTime * 0.12;
  float rip = 0.5 + 0.5 * sin(ph);
  rip = rip * rip;
  vec3 c = mix(vec3(0.93, 0.82, 0.60), vec3(0.72, 0.52, 0.30), rip * 0.55 + 0.3 * smoothstep(0.2, 1.0, u));
  float g = fh21(floor(P * 95.0));
  c *= 0.92 + 0.12 * g;
  c = mix(c, vec3(0.50, 0.34, 0.20), step(0.9, g) * 0.25);
#ifndef FINISH_LOD
  sparkle = step(0.995, g) * max(0.0, sin(uFinTime * 2.0 + g * 40.0)) * 0.6;
#endif
  metal = 0.35;
  return c * c;
#elif FINISH == 18
  // LANTERN (Lantern Night, 10 Halloween maps): a near-black plum blade lit from its cutting edge by a warm candle glow
  // that flickers a little, with a few embers drifting up from it.
  float t = uFinTime;
  vec3 c = mix(vec3(0.012, 0.006, 0.014), vec3(0.035, 0.014, 0.036), smoothstep(-0.5, 0.5, fbm3(P * 0.8 + 4.0)));
  float flick = 0.85 + 0.15 * gnoise(vec2(t * 2.1, P.x * 0.4));
  float edgeD = (v + 1.0) * 0.5;      // 0 at the cutting edge, 1 at the spine
  float glow = pow(1.0 - smoothstep(0.0, 0.62, edgeD + 0.06 * fbm3(vec2(P.x * 0.7, t * 0.3))), 1.8) * flick;
  vec3 warm = mix(vec3(0.75, 0.16, 0.02), vec3(1.0, 0.66, 0.22), glow);
  c = mix(c, warm * 0.12, glow);
  emit = warm * glow * 1.05;
  // Embers: cells rising slowly across the blade, each its own speed and size.
  vec2 eg = vec2(P.x * 3.0, (v + 1.0) * 2.2 - t * 0.25);
  vec2 ei = floor(eg);
  float eh = fh21(ei + 6.0);
  vec2 ef = fract(eg) - 0.5 - 0.3 * fh22(ei + 3.0);
  float ember = step(0.8, eh) * (1.0 - smoothstep(0.0, 0.07 + 0.04 * fract(eh * 17.0), length(ef * vec2(1.0, 1.6))));
  emit += vec3(1.0, 0.7, 0.3) * ember * (0.6 + 0.4 * sin(t * 3.0 + eh * 30.0)) * smoothstep(1.0, 0.3, edgeD);
  metal = 0.3;
  return c;
#elif FINISH == 19
  // WILDFLOWER (T2 Sweep): a pale meadow green painted with small five-petal flowers (white, butter yellow and lilac)
  // with sunny middles, scattered unevenly.
  vec3 c = mix(vec3(0.68, 0.82, 0.55), vec3(0.52, 0.70, 0.42), smoothstep(-0.4, 0.4, fbm3(P * 0.9 + 12.0)));
  vec2 g = P * vec2(1.5, 1.9);
  vec2 gi = floor(g);
  float h = fh21(gi + 4.0);
  if (h > 0.3) {
    vec2 p = fract(g) - 0.5 - 0.18 * fh22(gi + 1.0);
    p = finRot(p, h * 25.0);
    float r = length(p), a = atan(p.y, p.x);
    float size = 0.3 + 0.08 * fract(h * 11.0);
    float petal = size * (0.62 + 0.38 * cos(a * 5.0));
    float flower = 1.0 - smoothstep(petal - 0.02, petal + 0.02, r);
    float k = fract(h * 7.3);
    vec3 pc = k < 0.45 ? vec3(1.0, 1.0, 0.98) : k < 0.75 ? vec3(1.0, 0.86, 0.36) : vec3(0.70, 0.55, 0.95);
    c = mix(c, pc, flower);
    c = mix(c, vec3(0.96, 0.62, 0.14), 1.0 - smoothstep(size * 0.2, size * 0.28, r));
  }
  metal = 0.35;
  return c * c;
#elif FINISH == 20
  // TALLY (Atlas, 250 maps): bone white with rows of scratched tally marks in graphite, four strokes and a slash to a
  // group; now and then a group is in carrot orange.
  vec3 c = mix(vec3(0.95, 0.92, 0.86), vec3(0.88, 0.84, 0.76), smoothstep(-0.4, 0.4, fbm3(P * 1.6 + 2.0)));
  // Groups: 0.9 units along the blade, rows 0.42 across it.
  vec2 q = vec2(P.x - 2.7, P.y + 0.63);
  vec2 gi = floor(q / vec2(0.9, 0.42));
  vec2 lp = q - gi * vec2(0.9, 0.42);
  float ink = 0.0;
  for (int i = 0; i < 4; i++) {
    float xk = 0.12 + float(i) * 0.15 + 0.025 * (fh21(gi * 1.7 + float(i)) - 0.5);
    vec2 a0 = vec2(xk, 0.07), a1 = vec2(xk + 0.03, 0.35);
    vec2 pa = lp - a0, ba = a1 - a0;
    float d = length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
    ink = max(ink, 1.0 - smoothstep(0.014, 0.026, d));
  }
  vec2 s0 = vec2(0.03, 0.30), s1 = vec2(0.72, 0.11);
  vec2 ps = lp - s0, bs = s1 - s0;
  float ds = length(ps - bs * clamp(dot(ps, bs) / dot(bs, bs), 0.0, 1.0));
  ink = max(ink, 1.0 - smoothstep(0.014, 0.026, ds));
  // Three rows, the count thinning toward the narrow tip, a few groups missing; one in seven in orange. (A broad blade
  // has room for more rows, all the way along.)
  float rows = floor(finRad(0.0) / 0.42 - 0.4);
  float show = step(abs(gi.y - 1.0), rows) * step(0.0, gi.x) * step(gi.x, uFinHalf.x > 0.0 ? 8.0 : 8.0 - abs(gi.y - 1.0) * 3.0) * step(fh21(gi + 9.0), 0.92);
  float orange = step(0.86, fh21(gi + 3.0));
  ink *= show * (0.8 + 0.2 * gnoise(P * 40.0));
  c = mix(c, mix(vec3(0.22, 0.21, 0.24), vec3(1.0, 0.48, 0.10), orange), clamp(ink, 0.0, 1.0) * 0.9);
  metal = 0.3;
  return c * c;
#elif FINISH == 21
  // DEV GRID (Every Week, 4 weekly gauntlets): the old orange-and-grey developer texture. Orange and grey blocks, each a
  // checker of two close tones under thin white grid lines.
  vec2 cell = P * 3.0;
  vec2 big = floor(P * 0.75);
  float grey = step(0.5, fract((big.x + big.y) * 0.5));
  float chk = step(0.5, fract((floor(cell.x) + floor(cell.y)) * 0.5));
  vec3 a = mix(vec3(0.94, 0.54, 0.14), vec3(0.56, 0.57, 0.59), grey);
  vec3 b = mix(vec3(0.88, 0.48, 0.09), vec3(0.50, 0.51, 0.53), grey);
  vec3 c = mix(a, b, chk);
  vec2 dl = abs(fract(cell + 0.5) - 0.5) / max(fwidth(cell), vec2(1e-4)); // to the nearest grid line, in pixels
  float grid = 1.0 - smoothstep(0.5, 1.5, min(dl.x, dl.y));
  c = mix(c, mix(vec3(1.0), vec3(0.85, 0.86, 0.88), grey), grid * 0.85);
  metal = 0.2;
  return c * c;
#elif FINISH == 30
  // SUNRAY (the Daily Challenge's day-cycle set): the sun coming up at the guard. A gold disc with a pale rim, soft
  // rays fanning out along the blade, over a sky that runs from warm peach by the sun to pre-dawn indigo at the tip.
  vec2 sq = vec2(P.x - 2.3, P.y);
  float sr = length(sq);
  float sa = atan(sq.y, max(sq.x, 1e-4));
  float sky = smoothstep(0.5, 8.2, sr);
  vec3 c = mix(vec3(1.0, 0.72, 0.44), vec3(0.94, 0.45, 0.42), smoothstep(0.0, 0.42, sky));
  c = mix(c, vec3(0.22, 0.22, 0.50), smoothstep(0.38, 1.0, sky));
  float ray = smoothstep(0.2, 0.7, 0.5 + 0.5 * cos(sa * 34.0)) * smoothstep(8.6, 1.0, sr) * smoothstep(0.72, 1.0, sr);
  c = mix(c, vec3(1.0, 0.87, 0.50), ray * 0.5);
  float disc = 1.0 - smoothstep(0.60, 0.68, sr);
  float rim = (1.0 - smoothstep(0.68, 0.80, sr)) * (1.0 - disc);
  c = mix(c, vec3(1.0, 0.94, 0.74), rim * 0.85);
  c = mix(c, vec3(1.0, 0.80, 0.26), disc);
  metal = mix(0.6, 0.82, disc);
  return c * c;
#elif FINISH == 31
  // PACK ICE (Deep Winter, 10 Winter maps): flat floes of sea ice packed edge to edge, each one flat colour (snow white,
  // pale ice or a deeper ice blue), with thin leads of cold blue water between them. Floes are the cells of a jittered
  // grid; the lead is the distance to the nearest cell border (two passes, so its width is even all round).
  vec2 g = P * vec2(0.85, 1.25) + vec2(7.0, 3.0);
  vec2 gi = floor(g), gf = fract(g);
  vec2 mr = vec2(0.0), mc = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 r = o + 0.5 + 0.38 * fh22(gi + o) - gf;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mc = gi + o; }
    }
  float edge = 8.0;
  for (int j = -2; j <= 2; j++)
    for (int i = -2; i <= 2; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 r = o + 0.5 + 0.38 * fh22(gi + o) - gf;
      vec2 dr = r - mr;
      if (dot(dr, dr) > 1e-5) edge = min(edge, dot(0.5 * (mr + r), normalize(dr)));
    }
  float h = fh21(mc + 2.7);
  vec3 c = h < 0.45 ? vec3(0.95, 0.97, 0.99) : h < 0.8 ? vec3(0.74, 0.87, 0.95) : vec3(0.48, 0.71, 0.88);
  float aa = max(fwidth(edge), 1e-4);
  float lead = 1.0 - smoothstep(0.025 - aa, 0.025 + aa, edge);
  c = mix(c, vec3(0.14, 0.32, 0.52), lead);
  metal = mix(0.5, 0.2, lead);
  return c * c;
#elif FINISH == 32
  // SPECKLED EGG: a robin's egg. Flat blue-green, a touch paler along the middle, with brown freckles in two sizes,
  // crowding toward the guard.
  vec3 c = mix(vec3(0.62, 0.85, 0.84), vec3(0.53, 0.78, 0.79), smoothstep(0.1, 1.0, abs(v)));
  float fleck = 0.0;
  // Part way to a fixed width, so the freckles don't crowd into the narrow end.
  vec2 E = vec2(P.x, v * max(finRad(u), mix(finRad(u), 0.95, 0.6)));
  for (int k = 0; k < 2; k++) {
    float sc = k == 0 ? 2.1 : 5.2;
    vec2 g = E * sc + float(k) * 13.0;
    vec2 gi = floor(g), gf = fract(g);
    float h = fh21(gi + 5.3);
    float r = (k == 0 ? 0.17 : 0.2) * (0.6 + 0.8 * fract(h * 17.0));
    vec2 q = gf - 0.5 - 0.28 * fh22(gi + 2.6);
    float d = length(q * vec2(1.0, 0.8 + 0.4 * fract(h * 31.0))) + 0.05 * gnoise(g * 3.0);
    fleck = max(fleck, step(mix(0.45, 0.72, u), h) * (1.0 - smoothstep(r - 0.05, r + 0.03, d)) * (k == 0 ? 0.95 : 0.75));
  }
  c = mix(c, vec3(0.42, 0.27, 0.18), fleck);
  metal = 0.05;
  return c * c;
#elif FINISH == 33
  // CLAY DIP: a flowerpot. Bare terracotta with a fine grit, dipped tip first in cream glaze that stopped on a wavy line
  // and left one long run.
  float line = 0.40 + 0.028 * sin(v * 2.7 + 0.6) + 0.014 * sin(v * 7.0 + 2.0) - 0.15 * exp(-pow((v - 0.34) * 5.5, 2.0));
  float d = u - line;
  float aa = max(fwidth(d), 1e-4);
  float glaze = smoothstep(-aa, aa, d);
  vec3 clay = vec3(0.80, 0.47, 0.33) * (0.96 + 0.07 * gnoise(P * 9.0) + 0.05 * gnoise(P * 26.0));
  vec3 cream = mix(vec3(0.90, 0.82, 0.68), vec3(0.97, 0.94, 0.86), smoothstep(0.0, 0.035, d));
  vec3 c = mix(clay, cream, glaze);
  // Where it is thick at the line it shades the clay beside it.
  c *= 1.0 - 0.22 * (1.0 - glaze) * smoothstep(-0.02, 0.0, d);
  metal = 0.04;
  return c * c;
#elif FINISH == 34
  // GINGHAM: a picnic cloth in cream and red. Three and a bit checks across (more on a broad blade), the crossings
  // darkest, the single stripes a fine twill.
  vec2 g = vec2(P.x * 1.55, v * max(1.75, finRad(u) * 1.55) + 0.5);
  vec2 f = abs(fract(g) - 0.5), aa = max(fwidth(g), vec2(1e-4));
  vec2 s = smoothstep(0.25 - aa, 0.25 + aa, f);
  float twill = 0.5 + 0.5 * sin((g.x + g.y) * 75.4);
  twill = mix(0.5, twill, clamp(1.6 - (aa.x + aa.y) * 14.0, 0.0, 1.0));
  float dye = s.x * s.y + (s.x + s.y - 2.0 * s.x * s.y) * mix(0.34, 0.62, twill);
  vec3 c = mix(vec3(0.97, 0.94, 0.87), vec3(0.80, 0.20, 0.17), dye);
  metal = 0.0;
  return c * c;
#elif FINISH == 35
  // BIRCH: paper-white bark, dark lens-shaped marks lying across the blade, a few peeling edges in warm buff.
  vec3 c = mix(vec3(0.94, 0.92, 0.87), vec3(0.86, 0.83, 0.77), smoothstep(-0.25, 0.4, fbm3(vec2(P.x * 1.1, v * 0.9) + 6.0)));
  c *= 0.97 + 0.05 * gnoise(vec2(P.x * 14.0, v * 1.3));
  float mark = 0.0;
  for (int k = 0; k < 2; k++) {
    vec2 g = vec2(P.x * (k == 0 ? 1.15 : 2.7) + float(k) * 7.3, v * (k == 0 ? 0.62 : 1.25) * max(1.0, finRad(u)) + 0.5 + float(k) * 0.4);
    // Each row of marks slides across by its own amount, so they never line up.
    g.y += fh21(vec2(floor(g.x), 3.1 + float(k)));
    vec2 gi = floor(g), q = fract(g) - vec2(0.5 + 0.22 * (fh21(gi + 1.1) - 0.5), 0.5);
    float h = fh21(gi + 8.4), len = (k == 0 ? 0.42 : 0.34) * (0.6 + 0.5 * fract(h * 9.0));
    float thick = (k == 0 ? 0.13 : 0.12) * sqrt(max(0.0, 1.0 - q.y * q.y / (len * len))) * (1.0 + 0.5 * gnoise(g * vec2(3.0, 9.0)));
    float a = max(fwidth(q.x), 1e-4);
    float m = (1.0 - smoothstep(thick - a, thick + a, abs(q.x))) * step(abs(q.y), len) * step(k == 0 ? 0.42 : 0.5, h);
    // A buff lip under the big ones, where the bark lifts.
    if (k == 0) c = mix(c, vec3(0.80, 0.62, 0.44), (1.0 - smoothstep(0.0, 0.07, abs(q.x - thick - 0.03))) * step(abs(q.y), len * 0.9) * step(0.42, h) * 0.7);
    mark = max(mark, m * (k == 0 ? 0.95 : 0.7));
  }
  c = mix(c, vec3(0.17, 0.15, 0.14), mark);
  metal = 0.0;
  return c * c;
#elif FINISH == 36
  // STICKER: the knife as it comes, with the greengrocer's sticker still on it: a green oval, a cream middle, a bunny.
  vec3 own = vColor;
  vec2 q = vec2((P.x - 4.75) / 0.92, (v - 0.02) / min(0.80, 0.86 / finRad(0.28)));
  // (Read with the tip up: x across, y toward the tip.) A little crooked, like they always are.
  vec2 b = finRot(vec2(q.y, q.x), -0.16);
  float r = length(b), aa = max(fwidth(r), 1e-4);
  float on = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  float inner = 1.0 - smoothstep(0.70 - aa, 0.70 + aa, r);
  float band = smoothstep(0.88 - aa, 0.88 + aa, r);
  vec2 e = vec2(abs(b.x) - 0.17, b.y - 0.30);
  e = finRot(e, 0.16);
  float bun = min(length((b - vec2(0.0, -0.20)) * vec2(1.0, 1.12)) - 0.34, (length(e * vec2(2.9, 1.0)) - 0.33) * 0.6);
  float ba = max(fwidth(bun), 1e-4);
  vec3 lab = mix(vec3(0.13, 0.42, 0.24), vec3(0.97, 0.94, 0.86), max(inner, band));
  lab = mix(lab, vec3(0.13, 0.42, 0.24), (1.0 - smoothstep(-ba, ba, bun)) * inner);
  metal = 0.0;
  // Its edge lifts a hair off the blade.
  own *= 1.0 - 0.3 * smoothstep(1.10, 1.0, r) * (1.0 - on);
  return mix(own, lab * lab, on);
#elif FINISH == 37
  // MISSING: the finish wasn't found. Magenta and black squares, as every mapper knows them.
  vec2 g = vec2(P.x * 1.5, v * max(1.5, finRad(u) * 1.5) + 0.5);
  vec2 f = fract(g * 0.5) - 0.5, aa = max(fwidth(g) * 0.5, vec2(1e-4));
  vec2 e = clamp((0.25 - abs(abs(f) - 0.25)) / aa, 0.0, 1.0) * sign(f);
  float chk = 0.5 + 0.5 * e.x * e.y;
  metal = 0.0;
  return mix(vec3(0.012), vec3(0.88, 0.0, 0.88), chk);
#elif FINISH == 28
  // RULER (Workbench, contributors): teal anodised steel with a fine brushed grain, and a brass rule over one half of
  // the blade with ink ticks: a short one every quarter unit, a longer one every half, the longest every unit.
  vec3 c = mix(vec3(0.10, 0.50, 0.48), vec3(0.17, 0.66, 0.62), smoothstep(-0.5, 0.5, fbm3(vec2(P.x * 0.35, P.y * 1.8) + 4.0)));
  c *= 0.93 + 0.07 * gnoise(vec2(P.x * 0.5, P.y * 64.0));
  float rule = smoothstep(-0.08, -0.04, v);
  c = mix(c, vec3(0.80, 0.64, 0.30) * (0.95 + 0.05 * gnoise(vec2(P.x * 0.4, P.y * 80.0))), rule);
  float x = P.x * 4.0;
  float n = floor(x + 0.5);
  float len = mod(n, 4.0) < 0.5 ? 0.62 : mod(n, 2.0) < 0.5 ? 0.42 : 0.24;
  float tick = finLine(abs(fract(x + 0.5) - 0.5) * 0.25, 0.016) * step(1.0 - len, v) * step(2.7, P.x) * step(P.x, 10.2);
  float edge = finLine(abs(v + 0.06) * finRad(u), 0.01);
  c = mix(c, vec3(0.10, 0.09, 0.08), clamp(max(tick * rule, edge), 0.0, 1.0) * 0.92);
  metal = mix(0.6, 0.8, rule);
  return c * c;
#elif FINISH == 29
  // LINEWORK (Draftsman, contributors): a technical drawing of the blade on blueprint blue. A fine grid with a heavier
  // line every unit, the blade's own outline drawn just inside its edges, a dash-dot centre line, a dimension line
  // with arrowheads and end ticks, and one hole callout (a circle and its cross).
  float r = finRad(u);
  vec3 c = mix(vec3(0.10, 0.27, 0.52), vec3(0.13, 0.33, 0.60), smoothstep(-0.5, 0.5, fbm3(P * 0.9 + 7.0)));
  vec3 ink = vec3(0.94, 0.97, 1.0);
  vec2 gq = abs(fract(P * 4.0 + 0.5) - 0.5) * 0.25, gm = abs(fract(P + 0.5) - 0.5);
  float grid = max(finLine(min(gq.x, gq.y), 0.004) * 0.16, finLine(min(gm.x, gm.y), 0.007) * 0.30);
  float outline = finLine(abs(abs(v) - 0.84) * r, 0.012) * step(2.55, P.x);
  float dash = fract(P.x * 1.25);
  float centre = finLine(abs(v) * r, 0.007) * (step(dash, 0.62) + step(0.72, dash) * step(dash, 0.8)) * step(2.9, P.x) * step(P.x, 10.4);
  // The dimension line (v = -0.5), from x0 to x1, with filled arrowheads and the end ticks.
  float x0 = 3.1, x1 = 8.9, dy = abs(v + 0.5) * r;
  float dim = finLine(dy, 0.007) * step(x0, P.x) * step(P.x, x1);
  float head = step(dy, 0.32 * max(0.0, 0.34 - (P.x - x0))) * step(x0, P.x) + step(dy, 0.32 * max(0.0, 0.34 - (x1 - P.x))) * step(P.x, x1);
  float ends = (finLine(abs(P.x - x0), 0.008) + finLine(abs(P.x - x1), 0.008)) * step(abs(v + 0.5), 0.2);
  // The hole callout.
  vec2 h = P - vec2(4.3, 0.28 * finRad(0.225));
  float hole = max(finLine(abs(length(h) - 0.15), 0.008), finLine(min(abs(h.x), abs(h.y)), 0.006) * step(length(h), 0.24));
  float lines = clamp(max(max(grid, outline * 0.95), max(max(centre, dim), max(head, max(ends, hole)) * 0.9)), 0.0, 1.0);
  c = mix(c, ink, lines);
  metal = 0.25;
  return c * c;
#else
  return vColor;
#endif
}

${METAL_FINISH}
${METAL_FRAGMENT_PARS}
#ifdef METAL
// The blade's part of a cast metal, before anything branches: its relief lies in the finish's own coordinates, so a leaf
// or a scroll follows a bent blade; its threads run at a true distance from both edges.
void metalBlade(vec3 n) {
  float u = clamp(vFin.x, 0.0, 1.0), v = clamp(vFin.y, -1.0, 1.0);
  highp vec2 q = vec2(2.3 + u * 8.9, v * finRad(u));
  // How far a step across is, in units: the slope of v over the surface.
  highp vec3 dpx = dFdx(vCamRel), dpy = dFdy(vCamRel);
  highp vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  highp float det = max(abs(dot(dpx, r1)), 1e-12);
  highp float slope = length(dFdx(v) * r1 + dFdy(v) * r2) / det;
  float w = 1.0 / max(slope, 1e-3);
  highp vec4 e = vec4((1.0 - v) * w, (1.0 + v) * w, 50.0, 50.0);
#if METAL != 3
  // One frond, one row of scrolls down the blade, whole: smaller on a narrow blade, larger on a broad one.
  float k = uFinHalf.x > 0.0 ? 0.95 / finRad(0.3) : METAL == 1 ? 1.28 : 1.0;
  q *= k;
#if METAL == 1
  e *= k;
#else
  // (The scrolls stay round, and the threads leave them room, on a blade of any width.)
  q.x *= uMtRow.x;
  e *= uMtRow.y;
#endif
#else
  mtAcross = 1.0 / finRad(u);
#endif
  float keep = smoothstep(0.0, 0.05, min(e.x, e.y));
#if METAL == 1
  // (Of the next rows a broad blade would only show the leaves' tips along its edges.)
  mtRows = 0.0;
#endif
#if METAL == 2
  // (Plain at the heel: a broad blade's corners are cut there, and the lines would splay.)
  keep *= smoothstep(0.055, 0.105, u);
#endif
  mtPrep(q, n, 0.0, e, keep, abs(vFin.z - 1.0) < 0.5);
}
#endif
#if FINISH >= 38 && FINISH <= 41
${CHASE_FINISH}
${CHASE_FRAGMENT_PARS}
uniform float uChT;
uniform mat3 uChBlade;
// THE CHASE DESIGNS (38..40, viewmodel/chase/glsl.ts): the gun camo of the same name on a blade. RGB follows the blade's
// own edges (edgeDist); the 3D one lies in the knife's own space (uChBlade), at one size on every knife.
// chWidths() takes the derivatives, before anything branches on what the fragment is (materials.ts).
#if FINISH == 38
vec4 chEdge, chEdgePx;
void chWidths() {
  chEdge = vEdge;
  chEdgePx = chPerPx(chEdge);
}
#elif FINISH == 40 && defined(CHASE_FLOOR)
void chWidths() {}
#elif FINISH == 41
// Diamond without its real stones (phones, Potato, third person, cards, and until they are made): a blade cut from one crystal.
uniform float uGemWait;
${GEM_CUT}
vec3 chGem = vec3(0.0);
void chWidths() {
#ifdef CHASE_FLOOR
  if (uGemWait > 0.5)
#endif
  chGem = gemCut(vChP, dFdx(vChP), dFdy(vChP), dFdx(vCamRel), dFdy(vCamRel), normalize(vNormalW), normalize(cameraPosition - vWorldPos), 0.8);
}
#else
// The blade's own straight space: x along it, y across, z out of its broad side. (The finish's coordinates bend with
// the blade's outline, and blocks laid in them would too.)
highp vec3 chQ, chQN;
highp float chQPx;
void chWidths() {
  chQ = uChBlade * vChP;
  highp vec3 a = dFdx(chQ), b = dFdy(chQ);
  chQN = cross(a, b);
  chQPx = length(abs(a) + abs(b)) * 0.7;
}
#endif
vec3 chaseBlade(float u, float v, vec2 P, vec3 n, vec3 V, vec3 L, vec3 ambient, float key) {
  float nv = max(dot(n, V), 0.0);
  vec3 R = reflect(-V, n);
  vec3 lightOn = ambient + key * vec3(0.78, 0.74, 0.68);
  float rl = max(dot(R, L), 0.0);
#if FINISH == 38
  vec2 st = chStrip(chEdge, chEdgePx, 0.035);
  vec3 hue = chHue(P.x * 0.075 - uChT * 0.09);
  vec3 body = ${RGB_C[0]} * (1.0 - st.x) * lightOn + vec3(0.9, 0.95, 1.0) * (pow(rl, 14.0) * 0.05 + pow(1.0 - nv, 4.0) * 0.05 + 0.025 * smoothstep(-0.3, 0.9, R.y + 0.4 * R.x) * (1.0 - st.x));
  return body + hue * (st.x + st.y * (1.0 - st.x)) + st.x * 0.05;
#elif FINISH == 41 && defined(CHASE_FLOOR)
  // Diamond: the white gold the real stones are set in (chase/stones.ts), polished along its cutting edge.
  if (uGemWait > 0.5) return chGem;
  float ry = (viewMatrix * vec4(R, 0.0)).y, edge = smoothstep(0.35, 0.95, vFin.w);
  float l = mix(0.42 + 0.55 * smoothstep(-0.4, 0.8, ry), 0.10 + 1.1 * smoothstep(-0.05, 0.05, ry) * (1.0 - 0.6 * smoothstep(0.1, 0.7, ry)), 0.35 + 0.5 * edge);
  return vec3(0.80, 0.83, 0.88) * l + pow(rl, 60.0) * 0.8 * key;
#elif FINISH == 41
  return chGem;
#elif defined(CHASE_FLOOR)
  // First person: the dark steel the real blocks stand on (chase/blocks.ts). What they leave bare, the cutting edge and a
  // point's own narrow end, is polished: it mirrors the sky over a dark ground, so it shows from every side.
  float bare = max(smoothstep(0.2, 0.8, vFin.w), 1.0 - smoothstep(0.4, 0.85, finRad(u) / max(finRad(0.3), 1e-3)));
  vec3 steel = mix(vec3(0.06, 0.066, 0.08), vec3(0.40, 0.45, 0.53), smoothstep(-0.35, 0.65, R.y + 0.25 * R.x));
  return mix(${REL_C[0]} * 1.6, steel, bare) * lightOn + vec3(0.9, 0.95, 1.0) * (pow(rl, 20.0) * mix(0.10, 0.5, bare) * key + pow(1.0 - nv, 4.0) * mix(0.08, 0.2, bare));
#else
  // The flat version: phones and Potato. (On a bunny the blade is geometry, chase/tp-blade.ts.)
  vec3 V3 = uChBlade * -normalize(vChV), Lb = uChBlade * vChL;
  vec3 N3 = chQN * (dot(chQN, V3) > 0.0 ? -1.0 : 1.0);
  vec3 an = abs(N3), sg = sign(N3);
  vec3 rl3 = an.z >= an.x && an.z >= an.y ? chRelief(chQ.xy, vec3(V3.xy, V3.z * sg.z), vec3(Lb.xy, Lb.z * sg.z), chQPx, ${REL_S})
           : an.y >= an.x ? chRelief(chQ.xz, vec3(V3.xz, V3.y * sg.y), vec3(Lb.xz, Lb.y * sg.y), chQPx, ${REL_S})
           : chRelief(chQ.yz, vec3(V3.yz, V3.x * sg.x), vec3(Lb.yz, Lb.x * sg.x), chQPx, ${REL_S});
  vec3 tone = rl3.x > 1.5 ? ${REL_C[2]} : mix(${REL_C[1]}, ${REL_C[3]}, fract(rl3.x * 7.0));
  vec3 alb = mix(tone * rl3.y, rl3.z > 0.0 ? tone * 1.5 + 0.08 : ${REL_C[0]} * 0.4, abs(rl3.z) * 0.8);
  return alb * lightOn + pow(rl, 12.0) * 0.05 * key + pow(1.0 - nv, 4.0) * 0.08;
#endif
}
#endif

#if FINISH >= 22 && FINISH <= 27
// POLISHED METALS (22..27, the Supporter's metals): no painted pattern, the look is the metal itself, so it lives in
// the reflection. Per graphics look:
//   Enhanced / Cinematic (the composer): the real scene, world-anchored (environment.ts cube, finSceneMetal below):
//     the reflection moves as you look around, the map's sun puts a crisp soft box + glint on the blade.
//   Source / Plain: the studio below, fixed to the view (always readable, whatever the map looks like).
//   Potato (FINISH_LOD): the studio, the clock held still, and the scene code isn't even compiled.
// The switch is a uniform (uFinEnvOn), not a define: changing the look never recompiles a knife.
// finStudio is a small studio seen in the polished face, fixed to the view (like a matcap, so the
// knife looks the same whether you look up, down or at a wall, and in third person): a dim sky with one strip light,
// a bright band at the horizon, a near-black band just under it fading into a dim warm floor. The reflected ray is
// bent a little across the blade (by v), so even a flat face shows the horizon as a line running along it, like the
// light on a ground bevel, and that line slides over the blade as the knife sways, slashes and turns in an inspect.
vec3 finStudio(vec3 R) {
  float y = R.y;
  vec3 sky = mix(vec3(1.40, 1.42, 1.46), vec3(0.26, 0.28, 0.33), smoothstep(0.0, 0.32, y));
  sky += vec3(1.0) * smoothstep(0.50, 0.55, y) * (1.0 - smoothstep(0.64, 0.70, y));
  vec3 floorC = mix(vec3(0.015, 0.015, 0.02), vec3(0.30, 0.27, 0.24), smoothstep(-0.06, -0.38, y));
  floorC += vec3(0.45, 0.42, 0.40) * smoothstep(-0.48, -0.52, y) * (1.0 - smoothstep(-0.60, -0.66, y));
  return mix(floorC, sky, smoothstep(-0.015, 0.015, y));
}
vec3 finBent(vec3 Rv, float u, float v) { return normalize(Rv + vec3(0.0, 0.6 * v - 0.12 + 0.06 * sin(u * 5.0), 0.0)); }
// Polished metal of colour F0 (linear): reflection tinted head-on, whiter toward grazing, sharp + broad highlight.
vec3 finMetal(vec3 F0, float u, float v, vec2 P, vec3 n, vec3 V, vec3 L, vec3 ambient, float key) {
  vec3 R = reflect(-V, n);
  vec3 Rv = (viewMatrix * vec4(R, 0.0)).xyz;
  float nv = max(dot(n, V), 0.0);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - nv, 5.0);
  // Faint polishing streaks along the blade, so the face isn't perfectly flat.
  float streak = 1.0 + 0.035 * gnoise(vec2(P.x * 0.5, P.y * 46.0));
  vec3 col = finStudio(finBent(Rv, u, v)) * F * streak;
  col += F0 * (ambient * 0.06 + key * 0.10);
  float rl = max(dot(R, L), 0.0);
  col += mix(vec3(1.0), F0, 0.3) * (pow(rl, 260.0) * 2.4 + pow(rl, 28.0) * 0.30);
  return col;
}
// Hue on a smooth colour wheel (0..1 around), for the rainbow and pearl sheens.
vec3 finHue(float h) { return 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.333, 0.667))); }

#ifndef FINISH_LOD
// SCENE METAL (the composer looks, environment.ts: uFinEnvOn = 1): the blade reflects the real scene around the
// camera (a world-space cube, so the reflection moves as you look around) over the studio's clean bands, and the
// look's own sun. A coloured metal under a thin clear coat: the metal reflects the light tinted by F0 (Schlick fresnel,
// whiter toward grazing), the coat adds a faint untinted mirror that takes over at grazing angles, and the sun puts a
// crisp soft box and a tight GGX glint on both (only when the sky is open toward the sun: the cube's blurred radiance
// in the sun's direction gates it). Roughness picks the cube's mip level.
uniform samplerCube uFinEnv;
uniform float uFinEnvOn;
uniform vec3 uFinSunDir, uFinSunColor;
vec3 finEnv(vec3 R, float rough) { return textureLod(uFinEnv, R, rough * ${FIN_ENV_LODS.toFixed(1)}).rgb; }
float finLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// The cube holds the scene as drawn (sky and sunlit stone come out near white, though they are far brighter than a
// shaded wall): give its brightest parts back some range, so the sky reflects as a hot band, as on real chrome.
vec3 finHot(vec3 e) { return e * (1.0 + 2.2 * smoothstep(0.5, 0.95, finLum(e))); }
// Whether the sky is open toward the sun from here (the cube's blurred light that way): indoors, no sun highlights.
float finOpen() { return smoothstep(0.06, 0.45, finLum(finEnv(uFinSunDir, 0.45))); }
// GGX glint from the sun, peak-limited so the sharpest one stays a clean hot point instead of a blown-out disc.
float finGlint(vec3 n, vec3 V, float rough) {
  vec3 H = normalize(uFinSunDir + V);
  float nh = max(dot(n, H), 0.0), nl = max(dot(n, uFinSunDir), 0.0);
  float a2 = pow(max(rough * rough, 0.003), 2.0);
  float d = nh * nh * (a2 - 1.0) + 1.0;
  return min(a2 / (3.14159 * d * d) * 0.25 * nl, 18.0) * finOpen();
}
// The scene as the metals see it: desaturated toward its own light (keep = how much of the scene's colour stays), and
// never darker than the studio's bands: a dark wall still shows the clean horizon and strip, the scene only brightens.
vec3 finOnStudio(vec3 e, vec3 studio, float keep) { return max(mix(vec3(finLum(e)), e, keep), studio * 0.9); }
vec3 finSceneMetal(vec3 F0, float rough, float u, float v, vec2 P, vec3 n, vec3 V) {
  float nv = max(dot(n, V), 1e-3);
  vec3 Rw = reflect(-V, n);
  // A slight bend across the blade (like the studio's, smaller): a flat face still shows the scene's horizon as a line.
  vec3 R = normalize(Rw + vec3(0.0, 0.12 * v, 0.0));
  float fc = pow(1.0 - nv, 5.0);
  vec3 F = F0 + (1.0 - F0) * fc;
  float coat = 0.04 + 0.96 * fc;
  float sat = (max(F0.r, max(F0.g, F0.b)) - min(F0.r, min(F0.g, F0.b))) / max(F0.r, max(F0.g, F0.b));
  // The tinted metals keep a quarter of the scene's colour (the gem colour stays pure), chrome about two thirds.
  float keep = mix(0.65, 0.25, sat);
  // The studio's bands (view-locked, as on Source / Plain) under the moving scene.
  vec3 Rv = finBent((viewMatrix * vec4(Rw, 0.0)).xyz, u, v);
  vec3 studio = finStudio(Rv);
  // The coloured layer: the scene blurred well past texture detail (no foliage or concrete reads as a pattern).
  vec3 env = finOnStudio(finHot(finEnv(R, rough + 0.32)), studio, keep);
  // The clear coat: sharper, so the scene's shapes still slide over the blade.
  vec3 envc = finOnStudio(finHot(finEnv(R, rough * 0.5 + 0.1)), studio, keep);
  float streak = 1.0 + 0.03 * gnoise(vec2(P.x * 0.5, P.y * 46.0));
  vec3 col = env * F * (1.0 - coat) * streak + envc * coat;
  // Highlights: the sun as a small soft box with a crisp edge and the tight GGX glint at its centre.
  float open = finOpen();
  float rl = max(dot(R, uFinSunDir), 0.0);
  vec3 white = mix(F, vec3(1.0), 0.45);
  col += uFinSunColor * (smoothstep(0.986, 0.994, rl) * 1.1 + finGlint(n, V, rough)) * open * white;
  // Glow: no bloom reaches the first-person knife (it is drawn after post-processing), so the hottest light gets a soft
  // halo on the blade itself: around the sun's highlight, along the studio's horizon line, and around the brightest
  // parts of the scene (its blurred light above white).
  float halo = pow(rl, 40.0) * 0.45 * open + exp(-abs(Rv.y) * 14.0) * 0.16;
  halo += max(finLum(finEnv(R, 0.7)) - 0.85, 0.0) * 0.6;
  col += halo * white * mix(vec3(1.0), uFinSunColor, open * 0.5);
  return col;
}
#endif

vec3 polishedShade(float u, float v, vec2 P, vec3 n, vec3 V, vec3 L, vec3 ambient, float key) {
  float nv = max(dot(n, V), 0.0);
#if FINISH == 25
  // PEARL: a white pearl metal, satin rather than mirror. Its sheen is a thin film: the hue walks pink, gold, mint,
  // lilac as the angle to the face changes, already there head-on and stronger toward the edges, the film a little
  // thicker in broad soft patches so the colours aren't uniform.
  vec3 R = reflect(-V, n);
  float film = 0.55 * fbm3(P * vec2(0.32, 0.9) + vec2(3.0, 8.0)) + (1.0 - nv) * 1.1 + u * 0.2 + v * 0.1;
  vec3 sheen = mix(vec3(1.0), finHue(film + 0.92), 0.30 + 0.40 * pow(1.0 - nv, 1.5));
  vec3 base = vec3(0.80, 0.78, 0.77);
#ifndef FINISH_LOD
  if (uFinEnvOn > 0.5) {
    // Lit by the scene: its blurred light around the normal, a glossy coat reflecting it through the sheen, a soft glint.
    vec3 Rs = normalize(R + vec3(0.0, 0.22 * v, 0.0));
    float coat = 0.06 + 0.94 * pow(1.0 - nv, 5.0);
    vec3 col = base * sheen * (finEnv(n, 0.85) * 0.9 + uFinSunColor * max(dot(n, uFinSunDir), 0.0) * 0.25);
    // Over the soft studio gradient (as on Source / Plain), the scene half desaturated so the sheen stays the colour.
    float sy = finBent((viewMatrix * vec4(R, 0.0)).xyz, u, v).y;
    vec3 soft = mix(vec3(0.22, 0.21, 0.22), vec3(1.0, 1.02, 1.06), smoothstep(-0.35, 0.45, sy));
    col += finOnStudio(finEnv(Rs, 0.34), soft, 0.5) * sheen * (0.22 + 0.78 * coat);
    col += uFinSunColor * finGlint(n, V, 0.22) * sheen;
    return col;
  }
#endif
  vec3 col = base * sheen * (ambient * 0.9 + key * vec3(0.78, 0.74, 0.68) * 0.55);
  // A soft (blurred) studio reflection tinted by the sheen.
  vec3 Rb = finBent((viewMatrix * vec4(R, 0.0)).xyz, u, v);
  float y = Rb.y;
  vec3 env = mix(vec3(0.22, 0.21, 0.22), vec3(1.0, 1.02, 1.06), smoothstep(-0.35, 0.45, y));
  col += env * sheen * (0.30 + 0.45 * pow(1.0 - nv, 2.0));
  float rl = max(dot(R, L), 0.0);
  col += sheen * (pow(rl, 90.0) * 1.1 + pow(rl, 14.0) * 0.18);
  return col;
#else
#if FINISH == 22
  // EMERALD STEEL: deep green tinted chrome.
  vec3 F0 = vec3(0.02, 0.42, 0.15);
  float rough = 0.07;
#elif FINISH == 23
  // RUBY STEEL: deep red tinted chrome.
  vec3 F0 = vec3(0.62, 0.02, 0.06);
  float rough = 0.07;
#elif FINISH == 24
  // SAPPHIRE STEEL: deep blue tinted chrome.
  vec3 F0 = vec3(0.04, 0.16, 0.72);
  float rough = 0.07;
#elif FINISH == 26
  // CHROMATIC: polished chrome washed in a rainbow that turns with the angle you see it at, runs a little along the
  // blade and drifts slowly round the wheel (one turn every ~24 s; still in Potato mode, the clock holds).
  float h = (1.0 - nv) * 0.9 + u * 0.55 + v * 0.08 - uFinTime / 24.0;
  vec3 F0 = mix(vec3(0.95), finHue(h) * 0.9 + 0.05, 0.78);
  float rough = 0.06;
#else
  // CHROME (27): plain bright polished chrome.
  vec3 F0 = vec3(0.88, 0.89, 0.91);
  float rough = 0.045;
#endif
#ifndef FINISH_LOD
  if (uFinEnvOn > 0.5) return finSceneMetal(F0, rough, u, v, P, n, V);
#endif
  return finMetal(F0, u, v, P, n, V, L, ambient, key);
#endif
}
#endif

// The finished blade's shaded colour (n: front-facing normal, V: to the eye, L: key light, ambient, key).
vec3 finishShade(vec3 n, vec3 V, vec3 L, vec3 ambient, float key) {
  float u = clamp(vFin.x, 0.0, 1.0), v = clamp(vFin.y, -1.0, 1.0);
  vec2 P = vec2(2.3 + u * 8.9, v * finRad(u));
#if FINISH >= 22 && FINISH <= 27
  return polishedShade(u, v, P, n, V, L, ambient, key);
#elif defined(METAL)
  vec3 c = mtShade(V, L, ambient, 1.0);
  // The honed edge, a thin bright line on every metal.
  float tip = smoothstep(0.85, 1.0, u);
  return c + vec3(1.0, 0.94, 0.84) * smoothstep(0.9, 0.985, vFin.w) * step(tip + 0.02, vFin.w) * (0.25 + 0.4 * key);
#elif FINISH >= 38
  return chaseBlade(u, v, P, n, V, L, ambient, key);
#else
  float metal, sparkle;
  vec3 emit;
  vec3 alb = finishAlbedo(u, v, P, metal, sparkle, emit);
  // Keep the carrot's growth rings as faint grooves under the paint.
  alb *= mix(0.86, 1.0, step(0.15, vColor.g));
  vec3 R = reflect(-V, n);
  vec3 diffuse = alb * (ambient + key * vec3(0.78, 0.74, 0.68));
  float lv = cosLevel();
  if (lv < 0.5) {
    // Potato / Plain (detail level 0, finishes/detail.ts): the player material's toon key + ambient, plus a stylised
    // metal reflection (sky / ground, sharp highlight). Unchanged since v0.0.6.
    float envT = smoothstep(-0.25, 0.75, R.y);
    vec3 env = mix(vec3(0.12, 0.11, 0.13), vec3(1.05, 1.08, 1.15), envT);
    float spec = pow(max(dot(R, L), 0.0), 48.0);
    vec3 metallic = alb * (env * 0.75 + key * 0.45);
    vec3 col = mix(diffuse, metallic, metal);
    col += spec * mix(vec3(1.0), alb * 2.0, 0.3) * (0.35 + 0.65 * metal);
    col += sparkle * vec3(1.0) * (0.4 + 0.6 * pow(max(dot(n, V), 0.0), 2.0));
    float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
    col += rim * 0.18 * mix(vec3(1.0), alb, 0.5);
    // Self-lit parts (the Supporter finishes' veins, dots and glints): not shaded, so they glow in any light.
    return col + emit;
  }
  // Source and up: each part shades as what it is. The metallic share reflects the studio (Source) or the scene
  // (Enhanced / Cinematic, first person: detail.ts cosReflect, the metals' clean-bands / desaturate / blur treatment)
  // tinted by the pattern; the painted share is the toon diffuse; the whole blade sits under a thin clear coat (an
  // untinted reflection that takes over at grazing angles); a crisp highlight; the honed edge catches a bright line;
  // glow parts stay self-lit (Enhanced: with a soft halo spilling round them).
  float nv = max(dot(n, V), 0.0);
  float fc = pow(1.0 - nv, 5.0);
  vec3 H = normalize(L + V);
  float nh = max(dot(n, H), 0.0);
  vec3 refl = cosReflect(R, mix(0.3, 0.07, metal), lv);
  vec3 metallic = alb * (refl * 0.82 + key * 0.3);
  // Enhanced: faint polishing streaks along the blade on the metallic share.
  if (lv > 1.5) metallic *= 1.0 + 0.05 * metal * gnoise(vec2(P.x * 0.6, P.y * 52.0));
  vec3 col = mix(diffuse, metallic, metal);
  // The coat: bent a little across the blade (like the metals' studio), so even a flat face shows the horizon as a
  // clean line running along it.
  vec3 Rc = normalize(R + vec3(0.0, 0.35 * v - 0.08, 0.0));
  // (Capped, so a bright sky never washes a dark finish out at grazing angles: the pattern stays the finish.)
  col += min(cosReflect(Rc, 0.04, lv), vec3(1.0)) * (0.06 + 0.94 * fc) * (0.5 - 0.25 * metal);
  col += mix(vec3(1.0), alb, 0.3) * (pow(nh, 200.0) * 1.6 + pow(nh, 26.0) * 0.12) * (0.3 + 0.7 * key) * (0.4 + 0.6 * metal);
  col += sparkle * vec3(1.0) * (0.4 + 0.6 * pow(nv, 2.0));
  float tip = smoothstep(0.85, 1.0, u);
  col += mix(vec3(1.0), alb, 0.35) * smoothstep(0.9, 0.985, vFin.w) * step(tip + 0.02, vFin.w) * (0.25 + 0.35 * key);
  col += emit;
#if (FINISH == 10 || FINISH == 11 || FINISH == 12 || FINISH == 13 || FINISH == 14 || FINISH == 16 || FINISH == 18) && !defined(FINISH_LOD)
  if (lv > 1.5) {
    // Halo: the glow of the pattern around this point (four taps a little way off, in pattern space) spills onto it,
    // so glowing veins, dots and streaks bloom softly on the blade (the first-person knife is drawn after the
    // post-processing, so no real bloom reaches it).
    float m2, s2;
    vec3 e2, hs = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 o = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(-1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
      float uu = clamp(u + o.x * 0.02, 0.0, 1.0), vv = clamp(v + o.y * 0.18, -1.0, 1.0);
      finishAlbedo(uu, vv, vec2(2.3 + uu * 8.9, vv * finRad(uu)), m2, s2, e2);
      hs += e2;
    }
    col += max(hs * 0.25 - emit * 0.4, 0.0) * 0.55 + emit * 0.12;
  }
#endif
  return col;
#endif
}
#endif`;

/** True for fragments of the finished blade (PART.blade). */
export const FRAGMENT_IS_BLADE = /* glsl */ `abs(vFin.z - 1.0) < 0.5`;
