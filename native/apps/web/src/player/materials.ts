// Player materials. Self-lit (the world uses unlit lightmapped materials and the scene has no lights):
//  - solid: soft key + hemisphere fill + rim, faceted; back faces darkened (inside of the hood).
//  - ghost: translucent tint with a fresnel rim glow (uGhostRim: the tint, unless the ghost cosmetic has a second
//    colour), emissive accents, near-camera fade, optional ordered dither.
//  - depth: depth-only prepass so the translucent ghost only shows its front-most surface (no self-sorting
//    artifacts) while still being depth-tested against the world.
//  - silhouette: a secret item not earned yet (the Loadout's "???" card, ui/loadout-view.ts): flat near-black with a
//    faint cool rim so the shape reads. It never reads the colour attributes or the palette, so the pixels carry no
//    hint of the real colours (no CSS filter to switch off).
// All of them share one skinned vertex shader and a per-model uniform block.
//
// Garments (fabric.ts): the solid material shades the bunny's clothes by what they are (fleece, rib knit, jersey,
// leather, rubber, the visor's glass, the face's cloth), from finishUV, at the detail the graphics look asks for
// (look-tier.ts uPlayerLook, a shared uniform: no program variants). Surfaces without garment ids shade as before.
//
// Cosmetic loadout (viewmodel/finishes/shader.ts): the solid material compiles a blade finish (`#define FINISH n`) and
// glove recolouring (`#define GLOVE`) into the same program when a look asks for them, so a finished knife is still
// one material and one draw call; without a look the program is exactly the plain one.

import * as THREE from "three";
import { smallPrograms } from "../graphics/small-programs";
import { HAIR_DEFAULT } from "../loadout";
import { HAT_FX_FRAGMENT_GHOST, HAT_FX_FRAGMENT_PARS, HAT_FX_FRAGMENT_SOLID, HAT_FX_VERTEX_NORMAL, HAT_FX_VERTEX_PARS, HAT_FX_VERTEX_POSITION } from "./hat-fx";
import { FABRIC_FRAGMENT_PARS, FABRIC_VERTEX_MAIN, FABRIC_VERTEX_PARS, garmentPatternUniforms, type GarmentPatternUniforms } from "./fabric";
import { PLAYER_LOOK_UNIFORMS, type PlayerLookUniforms } from "./look-tier";
import { HAT_DETAIL_FRAGMENT_PARS, HAT_DETAIL_FRAGMENT_SOLID } from "./hat-detail";
import { BACK_FX_FRAGMENT_GHOST, BACK_FX_FRAGMENT_PARS, BACK_FX_FRAGMENT_SOLID, BACK_FX_VERTEX_NORMAL, BACK_FX_VERTEX_PARS, BACK_FX_VERTEX_POSITION, BACK_FX_VERTEX_SKINNED } from "./back-fx";
import { HAIR_FX_FRAGMENT_PARS, HAIR_FX_FRAGMENT_SOLID, HAIR_FX_VERTEX_COLOUR, HAIR_FX_VERTEX_NORMAL, HAIR_FX_VERTEX_PARS, HAIR_FX_VERTEX_POSITION } from "./hair-fx";
import { ROBE_FX_FRAGMENT_PARS, ROBE_FX_FRAGMENT_SOLID, ROBE_FX_VERTEX_NORMAL, ROBE_FX_VERTEX_PARS, ROBE_FX_VERTEX_POSITION, ROBE_FX_VERTEX_SKINNED } from "./robe-fx";
import { GEM_CUT } from "../viewmodel/chase/diamond";
import { DEPTH_FOG_FRAGMENT_PARS, DEPTH_FOG_OFF, DEPTH_FOG_VERTEX_MAIN, DEPTH_FOG_VERTEX_PARS, depthFogFragment, type DepthFogUniforms } from "../depth-fog";
import { CAST_VERTEX_MAIN, CAST_VERTEX_PARS } from "../viewmodel/metals/glsl";
import { finishNeedsEdges, finishUniforms, FRAGMENT_IS_BLADE, FRAGMENT_PARS, GLOVE_FRAGMENT_ALBEDO, GLOVE_FRAGMENT_LIGHT, HILT_FRAGMENT_ALBEDO, HILT_FRAGMENT_LIGHT, lookDefines, NO_LOOK, VERTEX_MAIN, VERTEX_PARS, type FinishUniforms, type MaterialLook } from "../viewmodel/finishes/shader";

export interface PlayerUniforms extends FinishUniforms, PlayerLookUniforms, DepthFogUniforms, GarmentPatternUniforms {
  [name: string]: THREE.IUniform;
  /** First-person garment only. 0 hoodie, 1 Bun-E shell, 2 Relay sample. */
  uSleeve: THREE.IUniform<number>;
  uAccent: THREE.IUniform<THREE.Color>;
  uGhost: THREE.IUniform<THREE.Color>;
  /** Ghost fresnel rim glow: uGhost unless the ghost cosmetic has a second colour (PlayerModel keeps it in step). */
  uGhostRim: THREE.IUniform<THREE.Color>;
  uOpacity: THREE.IUniform<number>;
  /** World-space feet / head points of the model, for the near-camera fade. */
  uAxisA: THREE.IUniform<THREE.Vector3>;
  uAxisB: THREE.IUniform<THREE.Vector3>;
  /** Near fade: fully hidden within x units of the body axis, fully visible beyond y (y <= x disables). */
  uNearFade: THREE.IUniform<THREE.Vector2>;
  /**
   * The near fade on the solid body too (1), as a screen-door dither (whole fragments kept or discarded, so depth stays
   * right): set by PlayerModel.setNearFade, for the chase-cam bunnies (viewer, head to head, live third person). 0 by
   * default: other players in a room, previews and the first-person hands, which share the solid shader, never fade.
   */
  uSolidFade: THREE.IUniform<number>;
  /**
   * Distance contour (0 = off: the first-person hands, which share the solid shader). On for world bunnies: from ~250
   * to ~650 units away (about 150 down to 60 px tall at 1080p) grazing edges darken and the bright rim fades, so arms,
   * knees and the hoodie's outline separate from the body and from bright skies (players, ghosts, spectating).
   */
  uContour: THREE.IUniform<number>;
  /**
   * Glow separation (0 = off: no glow, and the first-person hands). A glowing body's contour shell lights the body
   * around every limb, inside its silhouette too, which flattens arms over the torso and a knee over a shin, worst with
   * a pale glow on a pale outfit. At 1 the body itself darkens its grazing edges (an inner contour), its bright rim
   * calms and the key gets a little more contrast, so overlapping parts keep an edge; the shell's contour softens
   * close to the camera (glow.ts). PlayerGlowShell sets it with the shell's visibility.
   */
  uGlowEdge: THREE.IUniform<number>;
  /** Colourway palette (bunny: hoodie, trim, pants, pants trim, shoe, face, glove, detail), for accent codes >= 3. */
  uPalette: THREE.IUniform<THREE.Color[]>;
  /** Per-player rotor phase, integrated from horizontal movement speed. */
  uPropellerAngle: THREE.IUniform<number>;
  uCapybara: THREE.IUniform<THREE.Vector4>;
  /** The Ponytail's pendulum (hat-fx.ts advancePonytail): x pitch, y side. */
  uPonytail: THREE.IUniform<THREE.Vector4>;
  /** Bind-space headwear fit, applied after its animation and before skinning. */
  uHeadwearScale: THREE.IUniform<THREE.Vector3>;
  uHeadwearOffset: THREE.IUniform<THREE.Vector3>;
  /** The same for headwear's face parts (headwear attribute 2; bunny/hat-fit.ts HatFit.face). */
  uHeadwearFaceScale: THREE.IUniform<THREE.Vector3>;
  uHeadwearFaceOffset: THREE.IUniform<THREE.Vector3>;
  /** A back item's motion (back-fx.ts backUniform, backUniformTip) and its pivots and axis (bind space, BackRig). */
  uBack: THREE.IUniform<THREE.Vector4>;
  uBackTip: THREE.IUniform<THREE.Vector4>;
  uBackMid: THREE.IUniform<THREE.Vector4>;
  /** A cape that reaches below the hips (back-fx.ts BackRig.hang): x on, y the height it hangs from, z the ground. */
  uCape: THREE.IUniform<THREE.Vector4>;
  /** The Cape's tones (back-fx.ts capeTones, linear: outside, trim, lining, clasp), for faces with a role (backfx.w). */
  uCapeTones: THREE.IUniform<THREE.Color[]>;
  uBackPivot: THREE.IUniform<THREE.Vector3>;
  uBackPivot2: THREE.IUniform<THREE.Vector3>;
  uBackAxis: THREE.IUniform<THREE.Vector3>;
  /** The Robe (robe-fx.ts): each sleeve's swing (sleeveUniform), and [its pattern, how far its sleeves hang, 0, 0]. */
  uRobeL: THREE.IUniform<THREE.Vector4>;
  uRobeR: THREE.IUniform<THREE.Vector4>;
  uRobe: THREE.IUniform<THREE.Vector4>;
  /** A wig's hair colour (linear; loadout.hairColor), for hair faces (hat-fx.ts codes -9..-11). */
  uHairColor: THREE.IUniform<THREE.Color>;
  /** The hair highlight colour (linear; loadout.hairHighlight), w 1 when one is picked (hair-fx.ts). */
  uHairHi: THREE.IUniform<THREE.Vector4>;
  /** Sprung hair (hair-fx.ts advanceHair): the loose spring (xyz) and the length factor (w); the stiff spring (xyz). */
  uHairSway: THREE.IUniform<THREE.Vector4>;
  uHairFlex: THREE.IUniform<THREE.Vector4>;
  /**
   * The map's light on this model (model-light.ts), as the offset from the studio light: the shaded colour is
   * multiplied by 1 + uMapLight, so 0 (the default: previews, the Loadout, Model lighting off) is the look as it was.
   */
  uMapLight: THREE.IUniform<THREE.Vector3>;
  /**
   * Frost from standing in the map's falling snow (model-light.ts, "Frost on players"), 0..1: a pale icy rime on the
   * upward faces and the rim of the solid body, a cold edge on a ghost. 0 (the default: previews, the hands) is the
   * look as it was, at no cost past one uniform branch.
   */
  uFrost: THREE.IUniform<number>;
}

export function playerUniforms(): PlayerUniforms {
  return {
    uFabric: { value: 0 },
    uSleeve: { value: 0 },
    uHeadwearScale: { value: new THREE.Vector3(1, 1, 1) },
    uHeadwearOffset: { value: new THREE.Vector3() },
    uHeadwearFaceScale: { value: new THREE.Vector3(1, 1, 1) },
    uHeadwearFaceOffset: { value: new THREE.Vector3() },
    uHairColor: { value: new THREE.Color(HAIR_DEFAULT) },
    uBack: { value: new THREE.Vector4() },
    uBackTip: { value: new THREE.Vector4() },
    uBackMid: { value: new THREE.Vector4() },
    uCape: { value: new THREE.Vector4() },
    uCapeTones: { value: Array.from({ length: 4 }, () => new THREE.Color(0xffffff)) },
    uBackPivot: { value: new THREE.Vector3() },
    uBackPivot2: { value: new THREE.Vector3() },
    uBackAxis: { value: new THREE.Vector3(0, 1, 0) },
    uHairHi: { value: new THREE.Vector4() },
    uHairSway: { value: new THREE.Vector4(0, 0, 0, 1) },
    uHairFlex: { value: new THREE.Vector4() },
    uRobeL: { value: new THREE.Vector4() },
    uRobeR: { value: new THREE.Vector4() },
    uRobe: { value: new THREE.Vector4(0, 1, 0, 0) },
    uAccent: { value: new THREE.Color(0xffb43a) },
    uGhost: { value: new THREE.Color(0xffc542) },
    uGhostRim: { value: new THREE.Color(0xffc542) },
    uOpacity: { value: 0.6 },
    uAxisA: { value: new THREE.Vector3() },
    uAxisB: { value: new THREE.Vector3(0, 64, 0) },
    uNearFade: { value: new THREE.Vector2(14, 60) },
    uSolidFade: { value: 0 },
    uContour: { value: 0 },
    uGlowEdge: { value: 0 },
    uPalette: { value: Array.from({ length: 8 }, () => new THREE.Color(0xffffff)) },
    uPropellerAngle: { value: 0 },
    uCapybara: { value: new THREE.Vector4() },
    uPonytail: { value: new THREE.Vector4() },
    uMapLight: { value: new THREE.Vector3() },
    uFrost: { value: 0 },
    ...garmentPatternUniforms(),
    ...finishUniforms(),
    ...PLAYER_LOOK_UNIFORMS,
    // The map's fog (depth-fog.ts): none until the model stands in a world that has some (model-light.ts links it).
    ...DEPTH_FOG_OFF,
  };
}

/**
 * The position handed to the fragment is measured from the camera: thousands of units out on a map, a float's step is a
 * twentieth of a pixel's on something held near the eye, and what is read from its derivatives (cut stone) turns to noise.
 */
const CAM_REL_VERTEX = "varying vec3 vCamRel;\nvec3 vWorldPos;";
/** (For every fragment shader behind playerVertex.) */
export const CAM_REL_FRAGMENT = "varying vec3 vCamRel;\n#define vWorldPos (vCamRel + cameraPosition)";

export const playerVertex = /* glsl */ `
attribute vec3 partColor;
attribute float accent;
attribute float headwear;
uniform vec3 uHeadwearScale, uHeadwearOffset, uHeadwearFaceScale, uHeadwearFaceOffset;
uniform vec3 uHairColor;
uniform vec3 uAccent;
uniform vec3 uPalette[8];
uniform vec3 uGem;
varying vec3 vFabricPos;
varying float vFabricMask;
varying vec3 vColor;
varying float vGlow;
varying vec3 vNormalW;
${CAM_REL_VERTEX}
${DEPTH_FOG_VERTEX_PARS}
${VERTEX_PARS}
${FABRIC_VERTEX_PARS}
#ifndef BARE
${HAT_FX_VERTEX_PARS}
${BACK_FX_VERTEX_PARS}
${HAIR_FX_VERTEX_PARS}
${ROBE_FX_VERTEX_PARS}
varying float vHw;
${CAST_VERTEX_PARS}
#endif
#include <common>
#include <skinning_pars_vertex>
void main() {
  #include <beginnormal_vertex>
#ifndef BARE
${HAT_FX_VERTEX_NORMAL}
${BACK_FX_VERTEX_NORMAL}
${HAIR_FX_VERTEX_NORMAL}
${ROBE_FX_VERTEX_NORMAL}
  // (A back item carries hat materials in headwear, but no head fit: backfx > 0.)
  if (headwear > .5 && backfx.x < .5) objectNormal = normalize(objectNormal / (headwear > 1.5 ? uHeadwearFaceScale : uHeadwearScale));
#endif
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
#ifndef BARE
${HAT_FX_VERTEX_POSITION}
${BACK_FX_VERTEX_POSITION}
${HAIR_FX_VERTEX_POSITION}
${ROBE_FX_VERTEX_POSITION}
  if (backfx.x < .5) {
    if (headwear > 1.5) transformed = transformed * uHeadwearFaceScale + uHeadwearFaceOffset;
    else if (headwear > .5) transformed = transformed * uHeadwearScale + uHeadwearOffset;
  }
#endif
  #include <skinning_vertex>
#ifndef BARE
${BACK_FX_VERTEX_SKINNED}
${ROBE_FX_VERTEX_SKINNED}
#endif
  #include <project_vertex>
  vFabricPos = position;
#ifndef BARE
  vHw = headwear; // hat material (player/hat-detail.ts)
#endif
  #ifdef VM_DETAIL
    // Plush flecks stay on the garment, even with palette-coloured knit gloves.
    vFabricMask = finishUV.z >= 7.5 ? 1.0 : 0.0;
  #else
    vFabricMask = accent > 2.5 && accent < 10.5 ? 1.0 : 0.0;
  #endif
  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vCamRel = mat3(modelMatrix) * transformed + (modelMatrix[3].xyz - cameraPosition);
  vNormalW = normalize(mat3(modelMatrix) * objectNormal);
  // accent: 0 = partColor, 1 = style accent, 2 = accent + glow, 3 + k = palette slot k (k < 8), 12..15 hat crystal
  // (player/hat-fx.ts), >= 16 a glove style's face
  // (viewmodel/gloves/paint.ts; VERTEX_MAIN recolours it under GLOVE, else it reads as the colourway's glove slot).
  vColor = accent > 15.5 ? uPalette[6] : accent > 10.5 ? partColor : accent > 2.5 ? uPalette[int(accent - 2.5)] : accent > 0.5 ? uAccent : partColor;
  // A palette slot code with a fraction (3 + k + f, f < 0.5) is that slot darkened by 2f: shadowed cloth, like the inside
  // of the lowered hood (mesh.ts), in the outfit's own colour.
  if (accent > 2.5 && accent < 10.5) vColor *= 1.0 - 2.0 * max(0.0, accent - floor(accent + 0.5));
#ifndef BARE
  // Hair (hat-fx.ts codes -9..-11): the player's hair colour, at the face's tone (partColor.r: 0.5 = the colour itself,
  // under = shade toward the roots / underside, over = a sheen on top), with the highlight colour's share (hair-fx.ts).
${HAIR_FX_VERTEX_COLOUR}
  // The Cape's faces take its owner's colours by their role (back-fx.ts capeTones).
  if (backfx.w > 0.5) vColor = uCapeTones[int(backfx.w - 0.5)];
${CAST_VERTEX_MAIN}
#endif
  // (-13: a colour of its own that is lit by itself: the RGB camo's strips on a held gun, viewmodel/chase/tp.ts.)
  vGlow = (accent > 1.5 && accent < 2.5) || (accent < -12.5 && accent > -13.5) ? 1.0 : 0.0;
#ifndef VM_DETAIL
  // (-1: cut from diamond. -14: a gun's coat, viewmodel/guns/camo.ts camoTpGeometry; the blade and the gloves by uGem.)
  if (accent < -13.5) vGlow = -1.0;
  else if (uGem.x > 0.5 && abs(finishUV.z - 1.0) < 0.5) { vGlow = -1.0; vColor = vec3(1.0); }
  else if (uGem.y > 0.5 && accent > 15.5) { vGlow = -1.0; vColor = vec3(partColor.r); }
#endif
${FABRIC_VERTEX_MAIN}
${VERTEX_MAIN}
  ${DEPTH_FOG_VERTEX_MAIN}
}`;

/** The fade near the camera, and the pattern it is dithered with (the Wireframe lines have it too: viewmodel/chase/wire.ts). */
export const NEAR_FADE = /* glsl */ `
uniform vec3 uAxisA, uAxisB;
uniform vec2 uNearFade;
float nearFade() {
  if (uNearFade.y <= uNearFade.x) return 1.0;
  vec3 ab = uAxisB - uAxisA;
  float h = clamp(dot(cameraPosition - uAxisA, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
  float d = length(cameraPosition - (uAxisA + ab * h));
  return smoothstep(uNearFade.x, uNearFade.y, d);
}
float bayer4(vec2 p) {
  // 0 8 2 10 / 12 4 14 6 / 3 11 1 9 / 15 7 13 5, from the bits: no array constructors (test/shader-arrays.test.ts).
  ivec2 i = ivec2(mod(p, 4.0));
  int x = i.x ^ i.y;
  return (float(((x & 1) << 3) | ((i.y & 1) << 2) | (x & 2) | (i.y >> 1)) + 0.5) / 16.0;
}`;

const common = /* glsl */ `
${NEAR_FADE}
uniform float uContour;
uniform float uFrost;
// Frost (uFrost): how much rime a fragment takes, 0..1, from its world normal and view. Upward faces gather it (snow
// settles), the rim catches it, and a fine grain in model space breaks it into crystals instead of paint.
float frostCover(vec3 n, vec3 V, vec3 objPos) {
  float up = smoothstep(0.05, 0.85, n.y);
  float rim = pow(1.0 - max(dot(n, V), 0.0), 2.0);
  vec3 cell = floor(objPos * 3.0);
  float grain = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float cover = up * (0.75 + 0.25 * grain) + rim * 0.75;
  // Rime first lands as specks, then fills in.
  float f = smoothstep(0.0, 1.0, uFrost);
  return clamp(cover * f - (1.0 - f) * 0.25 * grain, 0.0, 1.0);
}
// The rime's colour over a surface of colour c lit to at least lit: a pale ice tint at the brighter of the two, so
// warm colours cool and pale instead of shifting hue (no pink gold).
vec3 frostTint(vec3 c, float lit) {
  return vec3(0.8, 0.9, 1.0) * max(dot(c, vec3(0.2126, 0.7152, 0.0722)) * 1.05, lit);
}
`;

const solidFragment = /* glsl */ `
uniform float uFabric;
uniform vec3 uAccent;
varying vec3 vFabricPos;
varying float vFabricMask;
varying vec3 vColor;
varying float vGlow;
varying vec3 vNormalW;
${CAM_REL_FRAGMENT}
#define GEM_LITE 1
${GEM_CUT}
${FRAGMENT_PARS}
${FABRIC_FRAGMENT_PARS}
#ifndef BARE
${HAT_FX_FRAGMENT_PARS}
${HAT_DETAIL_FRAGMENT_PARS}
${BACK_FX_FRAGMENT_PARS}
${HAIR_FX_FRAGMENT_PARS}
${ROBE_FX_FRAGMENT_PARS}
#endif
${common}
uniform float uGlowEdge;
uniform vec3 uGem;
uniform float uSolidFade;
uniform vec3 uMapLight;
${DEPTH_FOG_FRAGMENT_PARS}
/** 0 near, 1 far (the distance contour, uContour): from the camera to the body's middle. */
float farness() {
  if (uContour <= 0.0) return 0.0;
  return smoothstep(250.0, 650.0, length(cameraPosition - (uAxisA + uAxisB) * 0.5)) * uContour;
}
void main() {
  // Near fade (uSolidFade): dithered out as the camera closes in, before the chase cam's cut to the eyes.
  if (uSolidFade > 0.5) {
    float nf = nearFade();
    if (nf < 0.999 && nf <= bayer4(gl_FragCoord.xy)) discard;
  }
  vec3 n = normalize(vNormalW);
  float back = gl_FrontFacing ? 1.0 : 0.0;
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(vec3(0.42, 0.78, 0.46));
  vec3 albedo = vColor;
  if (uFabric > .5 && vFabricMask > .5) {
    vec3 cell = floor(vFabricPos * 13.0);
    float fleck = fract(sin(dot(cell, vec3(12.9898,78.233,37.719))) * 43758.5453);
    albedo *= .91 + .16 * fleck;
  }
  // Garments (fabric.ts): material detail, a bumped normal, baked occlusion; identity elsewhere. The derivatives are
  // taken here, in uniform control flow, and only for the looks that draw detail.
  vec3 gdx = vec3(0.0), gdy = vec3(0.0);
  vec2 ggx = vec2(0.0), ggy = vec2(0.0);
  if (uPlayerLook > 0.5) {
    gdx = dFdx(vWorldPos); gdy = dFdy(vWorldPos);
    ggx = dFdx(vGarm.xy); ggy = dFdy(vGarm.xy);
  }
  Garment gm = garmentOf(n, albedo, gdx, gdy, ggx, ggy);
  n = gm.n;
  albedo = gm.alb;
  float ndl = dot(n, L);
  float key = smoothstep(-0.05, 0.55, ndl);
  vec3 sky = vec3(0.70, 0.76, 0.88), ground = vec3(0.30, 0.27, 0.26);
  vec3 ambient = mix(ground, sky, n.y * 0.5 + 0.5) * 0.62;
${GLOVE_FRAGMENT_ALBEDO}
${HILT_FRAGMENT_ALBEDO}
  vec3 col = albedo * (ambient * gm.aoA + key * vec3(0.78, 0.74, 0.68) * gm.aoK);
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  float far = farness();
  // (A glowing body's own rim calms: the glow's contour is its bright edge.)
  col += rim * 0.22 * (1.0 - 0.8 * far) * (1.0 - 0.6 * uGlowEdge) * mix(vec3(1.0), uAccent, 0.35) * gm.aoA;
  col += garmentLight(gm, n, V, L, key, ambient);
  // The Diamond colourway: cloth, leather and prints are cut stone, ribs and cords white gold; the visor and the face stay.
  // A Diamond gun, blade or glove on any bunny too: all of it in the program every bunny has. (The derivatives are taken
  // where only uniforms branch, so no other bunny pays for more than the test.)
  if (uGarmPat.x > 6.5 || uGem.x + uGem.y + uGem.z > 0.5) {
    highp vec3 dPx = dFdx(vFabricPos), dPy = dFdy(vFabricPos), dWx = dFdx(vCamRel), dWy = dFdy(vCamRel);
    vec3 gn = normalize(vNormalW) * (back * 2.0 - 1.0);
    float dN = length(fwidth(gn)), id = vGarm.z - 8.0;
    bool gem = vGlow < -0.5, coat = uGarmPat.x > 6.5;
    if (gem || (coat && id > -0.5 && (id < 1.5 || (id > 2.5 && id < 4.5) || (id > 9.5 && id < 11.5)))) {
      // Close by a stone is worked out in full; from where a facet is some fifteen pixels wide each shows one lamp.
      float s = gem ? 1.1 : uGarmPat.y, px = length(abs(dPx) + abs(dPy)) / s, off = max(smoothstep(0.05, 0.08, px), smoothstep(0.12, 0.3, dN));
      vec3 gd = off > 0.0 ? gemStep(vFabricPos, n, V, s, px) : vec3(0.0);
      if (off < 1.0) {
        highp mat3 gB, gW;
        gemFrames(dPx, dPy, dWx, dWy, V, gB, gW);
        gd = mix(gemCutBy(vFabricPos, dPx, dPy, gB, gW, normalize(gB * (gn * gW)), 0.0, gn, V, s), gd, off);
      }
      // (Lit as a body too, softly, so it keeps its round shape.)
      vec3 fa = gemBody(n) * 1.25;
      col = gem ? mix(gd, fa, 0.12) * vColor * 1.1 : mix(gd, fa, 0.24) * vColor * (0.62 + 0.3 * key + 0.16 * n.y) * gm.aoA * 1.2;
    } else if (coat && id > 1.5 && id < 9.5 && abs(id - 6.5) > 1.0) col = vColor * (0.46 + 0.62 * smoothstep(-0.3, 0.9, reflect(-V, n).y) + 0.5 * pow(max(dot(reflect(-V, n), L), 0.0), 24.0)) * gm.aoA;
  }
  // Glow separation (uGlowEdge): an inner contour at grazing edges, at every distance, so a limb in front of the body
  // keeps a darker edge under the glow; a little more key contrast. Off (0) leaves the shading exactly as it was.
  if (uGlowEdge > 0.0) {
    float ge = pow(1.0 - max(dot(n, V), 0.0), 1.5);
    col *= 1.0 - uGlowEdge * 0.4 * ge;
    col = mix(col, col * (0.8 + 0.34 * key), uGlowEdge * 0.4);
  }
  // Distance contour: darker grazing edges and a little more key contrast, so limbs read against the body.
  if (far > 0.0) {
    float edge = pow(1.0 - max(dot(n, V), 0.0), 1.6);
    col *= 1.0 - far * 0.45 * edge;
    col = mix(col, col * (0.8 + 0.35 * key), far * 0.5);
  }
${GLOVE_FRAGMENT_LIGHT}
${HILT_FRAGMENT_LIGHT}
  col = mix(col * 0.38, col, back); // inside of the hood
  col = mix(col, vColor * 1.6 + 0.15, max(vGlow, 0.0));
#ifndef BARE
${HAT_FX_FRAGMENT_SOLID}
${HAT_DETAIL_FRAGMENT_SOLID}
${BACK_FX_FRAGMENT_SOLID}
${HAIR_FX_FRAGMENT_SOLID}
${ROBE_FX_FRAGMENT_SOLID}
#endif
#ifdef FINISH
#if FINISH >= 38 && FINISH <= 41
  chWidths();
#elif FINISH >= 42 && FINISH <= 44
  metalBlade(n);
#endif
  if (${FRAGMENT_IS_BLADE}) col = finishShade(n, V, L, ambient, key);
#endif
  // Frost (uFrost): pale icy blue-white over the body, lit like it (the key and the sky), never a white-out; self-lit
  // parts keep their glow.
  if (uFrost > 0.0) {
    float fr = frostCover(n, V, vFabricPos) * (1.0 - max(vGlow, 0.0)) * (0.4 + 0.6 * back);
    float lit = dot(0.5 * ambient + 0.62 * key + 0.12, vec3(0.2126, 0.7152, 0.0722)) * 0.8 + 0.15 * rim;
    col = mix(col, frostTint(col, lit), fr * 0.62);
  }
  gl_FragColor = vec4(col, 1.0);
  // The map's light on the studio light (uMapLight). Self-lit parts keep their glow: accent strips, the lit hats.
#ifndef BARE
  gl_FragColor.rgb *= mix(vec3(1.0) + uMapLight, vec3(1.0), max(max(vGlow, step(3.5, vFx)), bkFlame() ? 1.0 : 0.0));
#else
  gl_FragColor.rgb *= mix(vec3(1.0) + uMapLight, vec3(1.0), max(vGlow, 0.0));
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
${depthFogFragment()}
}`;

const ghostFragment = /* glsl */ `
uniform vec3 uGhost, uGhostRim;
uniform float uOpacity;
varying vec3 vFabricPos;
varying float vFabricMask;
varying vec3 vColor;
varying float vGlow;
#define glowOf max(vGlow, 0.0)
varying vec3 vNormalW;
${CAM_REL_FRAGMENT}
${HAT_FX_FRAGMENT_PARS}
${BACK_FX_FRAGMENT_PARS}
${common}
${DEPTH_FOG_FRAGMENT_PARS}
void main() {
  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(cameraPosition - vWorldPos);
  float fres = pow(1.0 - clamp(abs(dot(n, V)), 0.0, 1.0), 2.2);
  float lum = dot(vColor, vec3(0.2126, 0.7152, 0.0722));
  float up = n.y * 0.5 + 0.5;
  vec3 col = uGhost * (0.3 + 0.7 * sqrt(lum)) * (0.7 + 0.45 * up);
  // Rim glow: the tint, or a second colour pushed a little further from the tint so it reads at the silhouette
  // (identical to the plain tint rim when uGhostRim == uGhost).
  vec3 rimC = uGhostRim + (uGhostRim - uGhost) * 0.6;
  col = max(col + rimC * fres * 1.6, 0.0) + vec3(1.0) * fres * fres * 0.35;
  col += mix(uGhost, vec3(1.0), 0.45) * glowOf * 1.1;
  float a = uOpacity * (0.38 + 0.62 * fres) + glowOf * 0.35 * uOpacity;
  // Frost (uFrost): an icy rime on its top and edge, a little more solid where it lies.
  if (uFrost > 0.0) {
    float fr = frostCover(n, V, vFabricPos) * (1.0 - glowOf);
    col = mix(col, frostTint(col, 0.75 + 0.35 * up), fr * 0.6);
    a += fr * 0.18 * uOpacity;
  }
  // Far away a ghost's body fills in a little (a faint shape loses its limbs otherwise).
  if (uContour > 0.0) a *= 1.0 + 0.3 * smoothstep(250.0, 650.0, length(cameraPosition - (uAxisA + uAxisB) * 0.5)) * uContour;
${HAT_FX_FRAGMENT_GHOST}
${BACK_FX_FRAGMENT_GHOST}
  a = clamp(a * nearFade(), 0.0, 1.0);
#ifdef DITHER
  if (a < bayer4(gl_FragCoord.xy) * 0.999 + 0.0005) discard;
  gl_FragColor = vec4(col, 1.0);
#else
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
${depthFogFragment()}
}`;

const silhouetteFragment = /* glsl */ `
varying vec3 vNormalW;
${CAM_REL_FRAGMENT}
void main() {
  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(cameraPosition - vWorldPos);
  // (Linear values: the output is sRGB-encoded, so these read as near-black with a thin cool edge.)
  float rim = pow(1.0 - clamp(abs(dot(n, V)), 0.0, 1.0), 3.5);
  // A whisper of top light so overlapping shapes (hair over the visor, wings) separate.
  float top = smoothstep(0.3, 1.0, n.y) * 0.004;
  vec3 col = vec3(0.0035, 0.004, 0.005) + vec3(top) + rim * vec3(0.11, 0.125, 0.15);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const depthFragment = /* glsl */ `
uniform float uOpacity;
${common}
void main() {
  if (uOpacity * nearFade() < 0.02) discard;
  gl_FragColor = vec4(0.0);
}`;

/**
 * solidMaterial for the first-person hands and for guns: meshes without the head's and the back's attributes (headwear,
 * backfx, hair accents). On phones their program leaves out the code for those (`#define BARE`, small-programs.ts).
 */
export function heldMaterial(u: PlayerUniforms, look: MaterialLook = NO_LOOK): THREE.ShaderMaterial {
  const m = solidMaterial(u, look);
  if (smallPrograms.on) m.defines = { ...m.defines, BARE: 1 };
  return m;
}

/**
 * Solid (opaque) player material. `look` compiles the equipped finish / glove style in (viewmodel/finishes/shader.ts:
 * set the uniforms with applyLoadoutUniforms); NO_LOOK is the plain material.
 */
export function solidMaterial(u: PlayerUniforms, look: MaterialLook = NO_LOOK): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: playerVertex, fragmentShader: solidFragment, side: THREE.DoubleSide, defines: lookDefines(look) });
  // Meshes without a finishUV attribute (CS:S models, the runner) read zeros (no finish, no glove zones) rather than
  // whatever generic attribute value another program left behind.
  (m.defaultAttributeValues as Record<string, number[]>).finishUV = [0, 0, 0, 0];
  (m.defaultAttributeValues as Record<string, number[]>).headwear = [0];
  (m.defaultAttributeValues as Record<string, number[]>).backfx = [0, 0, 0, 0];
  return m;
}

/** Translucent ghost (blended, drawn after its depth prepass) or `dither` (opaque, screen-door). */
export function ghostMaterial(u: PlayerUniforms, dither: boolean): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: playerVertex,
    fragmentShader: ghostFragment,
    side: THREE.DoubleSide,
    transparent: !dither,
    depthWrite: dither,
    depthFunc: THREE.LessEqualDepth,
    defines: dither ? { DITHER: 1 } : {},
  });
  (m.defaultAttributeValues as Record<string, number[]>).headwear = [0];
  (m.defaultAttributeValues as Record<string, number[]>).backfx = [0, 0, 0, 0];
  return m;
}

/** Opaque silhouette (a secret item not earned yet): no colours, only the shape and a faint rim. */
export function silhouetteMaterial(u: PlayerUniforms): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: playerVertex, fragmentShader: silhouetteFragment, side: THREE.DoubleSide });
  (m.defaultAttributeValues as Record<string, number[]>).finishUV = [0, 0, 0, 0];
  (m.defaultAttributeValues as Record<string, number[]>).headwear = [0];
  (m.defaultAttributeValues as Record<string, number[]>).backfx = [0, 0, 0, 0];
  return m;
}

export function depthMaterial(u: PlayerUniforms): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: playerVertex,
    fragmentShader: depthFragment,
    side: THREE.DoubleSide,
    // Rendered in the transparent pass (after the opaque world) right before the colour pass.
    transparent: true,
    colorWrite: false,
    depthWrite: true,
  });
  (m.defaultAttributeValues as Record<string, number[]>).headwear = [0];
  (m.defaultAttributeValues as Record<string, number[]>).backfx = [0, 0, 0, 0];
  return m;
}
