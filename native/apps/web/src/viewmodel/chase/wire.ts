// The Wireframe look: a model drawn the way the Source engine draws one with r_drawothermodels 2. Every triangle edge of
// the mesh, front and back, as a hard line one pixel wide in flat #00FFFF, and no surface at all: you look through the
// part at its far side and at whatever is behind it. No light, fog or tone mapping touches it.
//
// It isn't a shading of the body, so no body program knows about it: dress() hands back the same mesh without the parts
// that turn to lines (an index over the same vertices), and the lines are meshes of their own on the same skeleton. Each
// line is a quad facing the screen whose pixels are kept or dropped whole by their centre, so it stays hard under
// antialiasing (GL lines come out soft and dim there) and can be two pixels wide on a 4K screen.
//
// The parts of a first-person mesh: the item (a gun, or a knife but for its hilt), a knife's hilt (what a hilt skin
// paints), the gloves and the sleeves, each on or off by itself (a picked hilt stays on a Wireframe knife). What stays
// solid hides the lines behind it like anything else.

import * as THREE from "three";
import { KNIFE_BONE, rig as bunnyRig, type V3 } from "../../player/bunny/rig";
import { NEAR_FADE, type PlayerUniforms } from "../../player/materials";
import { PART } from "../knives/types";
import { vmRig } from "../rig";
import { glowAs } from "../../player/glow-geometry";
import { gloveStyle, hiltSkin, type CosmeticLoadout } from "../../loadout";
import { isReady, take, type ChasePart, type Instances } from "./prepared";

/** What turns to lines. */
export interface WireParts {
  /** A gun, or a knife but for its hilt. */
  item?: boolean;
  gloves?: boolean;
  sleeves?: boolean;
  /** The faces a hilt skin paints (guard, grip, pommel: hilts/glsl.ts hiltRole). A gun has none. */
  handle?: boolean;
}
/**
 * Whose mesh it is. (A gun's faces carry materials where a knife's carry hilt roles: never guessed from the faces.) In
 * first person hands with a gun or a knife; in third person the bunny (its knife and gloves), or the gun it holds.
 */
export type WireOf = "gun" | "knife" | "bunny" | "bunny gun";
type PartName = keyof WireParts;
const PARTS: readonly PartName[] = ["item", "gloves", "sleeves", "handle"];
const linesOf = (p: PartName | "all"): ChasePart => `lines:${p}`;
/** What `on` needs of a mesh (prepared.ts). */
export const wireNeeds = (on: WireParts): ChasePart[] => PARTS.filter((p) => on[p]).map(linesOf);

/** What a loadout draws as lines on a gun (`item`: its camo is Wireframe) or on a knife (its finish is). */
export const wireParts = (l: CosmeticLoadout, of: "gun" | "knife", item: boolean): WireParts => ({
  item,
  handle: of === "knife" && item && !hiltSkin(l.hilt),
  gloves: !!gloveStyle(l.glove).wire,
  sleeves: !!l.wireSleeves,
});

/** #00FFFF, written to the screen as it is. */
const CYAN = "vec4(0.0, 1.0, 1.0, 1.0)";

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec3 wireA;
attribute vec3 wireB;
#ifdef USE_SKINNING
attribute vec4 wireBonesA;
attribute vec4 wireBonesB;
attribute vec4 wireWeightsA;
attribute vec4 wireWeightsB;
#endif
// The viewport and the line's width, in pixels.
uniform vec3 uWire;
// Where the pixel lies from the line, in pixels: across it, along it from its first end, and the line's length.
varying vec3 vOff;
#ifdef USE_SKINNING
vec4 wireClip(vec3 p, vec4 b, vec4 w) {
  w /= max(w.x + w.y + w.z + w.w, 1e-4);
  vec4 q = bindMatrix * vec4(p, 1.0);
  q = getBoneMatrix(b.x) * q * w.x + getBoneMatrix(b.y) * q * w.y + getBoneMatrix(b.z) * q * w.z + getBoneMatrix(b.w) * q * w.w;
  return projectionMatrix * (modelViewMatrix * (bindMatrixInverse * vec4(q.xyz, 1.0)));
}
#endif
void main() {
#ifdef USE_SKINNING
  vec4 a = wireClip(wireA, wireBonesA, wireWeightsA), b = wireClip(wireB, wireBonesB, wireWeightsB);
#else
  vec4 a = projectionMatrix * (modelViewMatrix * vec4(wireA, 1.0)), b = projectionMatrix * (modelViewMatrix * vec4(wireB, 1.0));
#endif
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vOff = vec3(1e3);
  // Cut at the near plane.
  float na = a.z + a.w - 1e-4, nb = b.z + b.w - 1e-4;
  if (na <= 0.0 && nb <= 0.0) return;
  if (na < 0.0) a = mix(b, a, nb / (nb - na));
  if (nb < 0.0) b = mix(a, b, na / (na - nb));
  vec2 px = 0.5 * uWire.xy, pa = a.xy / a.w * px, pb = b.xy / b.w * px, d = pb - pa;
  float run = max(abs(d.x), abs(d.y));
  if (run < 1e-3) return;
  // As the rasterizer counts it: a mostly level line is one pixel tall in every column, a mostly upright one is one
  // pixel wide in every row.
  vec2 across = abs(d.x) >= abs(d.y) ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
  // The quad is a pixel larger all round than what is kept: a pixel of the line is always covered whole, its ends too.
  float grow = uWire.z * 0.5 + 1.0, end = position.x, on = mix(-1.5, run + 1.5, end);
  vec2 p = pa + d / run * on + across * position.y * grow;
  vOff = vec3(position.y * grow, on, run);
  // (w = 1: vOff then runs evenly over the screen.)
  gl_Position = vec4(p / px, mix(a.z / a.w, b.z / b.w, clamp(on / run, -1.0, 2.0)), 1.0);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uWire;
varying vec3 vOff;
#ifdef WIRE_FADE
uniform float uSolidFade;
${NEAR_FADE}
#endif
void main() {
#ifdef WIRE_FADE
  // Out with the body as the chase camera comes close (player/materials.ts).
  if (uSolidFade > 0.5) {
    float nf = nearFade();
    if (nf < 0.999 && nf <= bayer4(gl_FragCoord.xy)) discard;
  }
#endif
  float h = uWire.z * 0.5;
  if (vOff.x > h || vOff.x <= -h || vOff.y < -0.5 || vOff.y >= vOff.z + 0.5) discard;
  gl_FragColor = ${CYAN};
}
`;

/** The viewport and the line's width, for every line (beforeRender). */
const SIZE: THREE.IUniform<THREE.Vector3> = { value: new THREE.Vector3(1920, 1080, 1) };
let material: THREE.ShaderMaterial | null = null;
/** `body`: a player's own (their fade near the camera). Else one for every line: nothing of it belongs to a look. */
function wireMaterial(body?: PlayerUniforms): THREE.ShaderMaterial {
  if (!body && material) return material;
  const { uAxisA, uAxisB, uNearFade, uSolidFade } = body ?? ({} as Partial<PlayerUniforms>);
  const m = new THREE.ShaderMaterial({ name: "wireframe", vertexShader: VERT, fragmentShader: FRAG, uniforms: { uWire: SIZE, ...(body ? { uAxisA: uAxisA!, uAxisB: uAxisB!, uNearFade: uNearFade!, uSolidFade: uSolidFade! } : {}) }, defines: body ? { WIRE_FADE: 1 } : {}, side: THREE.DoubleSide, toneMapped: false, fog: false });
  if (!body) material = m;
  return m;
}

const vp = new THREE.Vector4();
/** The lines' width follows the picture's height: one pixel up to 1080p and 1440p, two at 4K. */
function beforeRender(this: THREE.Object3D, renderer: THREE.WebGLRenderer): void {
  const m = (this as THREE.Mesh).material as THREE.ShaderMaterial, u = SIZE.value;
  renderer.getCurrentViewport(vp);
  const w = Math.max(1, Math.round(vp.w / 1080));
  if (u.x !== vp.z || u.y !== vp.w || u.z !== w) u.set(vp.z, vp.w, w);
  // (Shared by every line's material: each sends it when it has another one.)
  if ((m.userData.sent as string | undefined) === (vp.z + "," + vp.w)) return;
  m.userData.sent = vp.z + "," + vp.w;
  m.uniformsNeedUpdate = true;
}

// ---------------------------------------------------------------------------------------------
// Which triangle belongs to what

/** A mesh's triangles, corner by corner: vertex numbers (the bunny's body is indexed). */
const cornersOf = (g: THREE.BufferGeometry): { n: number; at: (c: number) => number } => {
  const I = g.index;
  return I ? { n: I.count, at: (c) => I.getX(c) } : { n: g.getAttribute("position").count, at: (c) => c };
};

const kinds = new WeakMap<THREE.BufferGeometry, Uint8Array>();
/** What is never lines: the bunny itself. */
const BODY = 9;
/** Per triangle of a mesh, its part's place in PARTS: 0 the item, 1 a glove, 2 a sleeve, 3 a knife's hilt (or BODY). */
export function triangleParts(g: THREE.BufferGeometry, of: WireOf): Uint8Array {
  let out = kinds.get(g);
  if (out) return out;
  if (of === "bunny" || of === "bunny gun") {
    kinds.set(g, (out = of === "bunny" ? bunnyParts(g) : new Uint8Array(cornersOf(g).n / 3)));
    return out;
  }
  const r = vmRig(), side = new Map<number, number>();
  (["Root34", "Root36"] as const).forEach((root, i) => r.subtree(r.bone(root)).forEach((b) => side.set(b, i)));
  const SI = g.getAttribute("skinIndex"), F = g.getAttribute("finishUV"), n = SI.count / 3;
  out = new Uint8Array(n);
  // Each hand is built sleeve first, then the glove (gloves/fp.ts buildFpHands): the glove starts at its first glove face.
  let arm = -1, glove = false;
  for (let t = 0; t < n; t++) {
    const s = side.get(SI.getX(t * 3)) ?? -1;
    if (s !== arm) (arm = s), (glove = false);
    if (s < 0) continue;
    glove ||= !!F && Math.round(F.getZ(t * 3)) === 4;
    out[t] = glove ? 1 : 2;
  }
  if (F && of === "knife")
    for (let t = 0; t < n; t++) {
      const part = Math.floor(F.getZ(t * 3) + 0.02), role = Math.floor(F.getX(t * 3) + 0.02);
      if (!out[t] && part >= PART.guard && part <= PART.grip && role >= 1 && role <= 3) out[t] = 3;
    }
  kinds.set(g, out);
  return out;
}

/** The bunny's: its knife follows the knife's bones; its gloves are the glove-coloured faces from the wrists down. */
function bunnyParts(g: THREE.BufferGeometry): Uint8Array {
  const r = bunnyRig(), hands = [r.bone("L_Hand"), r.bone("R_Hand")], knife = new Set<number>(), hand = new Set<number>();
  r.names.forEach((name, i) => {
    if (name === KNIFE_BONE || name.startsWith(`${KNIFE_BONE}.`)) return void knife.add(i);
    for (let k = i; k >= 0; k = r.parent[k]) if (hands.includes(k)) return void hand.add(i);
  });
  const { n, at } = cornersOf(g), SI = g.getAttribute("skinIndex"), A = g.getAttribute("accent"), F = g.getAttribute("finishUV"), out = new Uint8Array(n / 3).fill(BODY);
  for (let t = 0; t < out.length; t++) {
    const v = at(t * 3), b = SI.getX(v), a = A.getX(v);
    if (knife.has(b)) {
      const part = F ? Math.floor(F.getZ(v) + 0.02) : 0, role = F ? Math.floor(F.getX(v) + 0.02) : 0;
      out[t] = part >= PART.guard && part <= PART.grip && role >= 1 && role <= 3 ? 3 : 0;
    } else if (hand.has(b) && ((a > 8.5 && a < 9.5) || a > 15.5)) out[t] = 1;
  }
  return out;
}

const has = (on: WireParts, kind: number) => !!on[PARTS[kind]];

const bodies = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
/** `g` without the parts drawn as lines: the same vertices (shared, nothing copied) under an index. */
function bodyWithout(g: THREE.BufferGeometry, of: WireOf, on: WireParts): THREE.BufferGeometry {
  const key = PARTS.map((p) => (on[p] ? 1 : 0)).join("");
  let m = bodies.get(g);
  if (!m) bodies.set(g, (m = new Map()));
  let b = m.get(key);
  if (!b) {
    const kind = triangleParts(g, of), { at } = cornersOf(g), ix: number[] = [];
    for (let t = 0; t < kind.length; t++) if (!has(on, kind[t])) ix.push(at(t * 3), at(t * 3 + 1), at(t * 3 + 2));
    b = new THREE.BufferGeometry();
    b.setIndex(ix);
    b.boundingSphere = g.boundingSphere;
    glowAs(b, g);
    m.set(key, b);
  }
  // (Attributes a look adds later come along.)
  for (const [name, a] of Object.entries(g.attributes)) if (b.getAttribute(name) !== a) b.setAttribute(name, a);
  return b;
}

// ---------------------------------------------------------------------------------------------
// The lines

/** A steady number 0..1 for a place, the same whichever face asks. */
const hashAt = (x: number, y: number, z: number): number => {
  const s = Math.sin(Math.round(x * 500) * 12.9898 + Math.round(y * 500) * 78.233 + Math.round(z * 500) * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

/** Faces larger than this (square units: a slide's flat side, a blade) are split for the lines. */
const BIG = 0.34;
/** ... and never an edge shorter than this. */
const SHORT = 0.55;
/** A face this many times as long as it is high is a thin one. */
const THIN = 4;

/**
 * Rigid triangles with the large ones split up, as a modeller's mesh is: the flat side of a slide or a blade is a couple
 * of triangles in ours. Each pass halves the longest edge of every face still too large, near its middle but never quite
 * at it, in every face that shares the edge, so lines always meet and nothing lines up into a grid. New corners lie on
 * the old edges: every edge of the model, its outline and shape stay as they are. Long thin faces (a tube's, a bevel's)
 * are never cut: more lines there would only fill them in.
 * `pos`: 9 numbers a face; `bone`: one a face. Both are added to.
 */
function splitBig(pos: number[], bone: number[]): void {
  const key = (b: number, x: number, y: number, z: number) => `${b}:${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
  const edge = (t: number, e: number) => {
    const i = t * 9 + e * 3, j = t * 9 + ((e + 1) % 3) * 3;
    const a = key(bone[t], pos[i], pos[i + 1], pos[i + 2]), b = key(bone[t], pos[j], pos[j + 1], pos[j + 2]);
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };
  const len = (t: number, e: number) => {
    const i = t * 9 + e * 3, j = t * 9 + ((e + 1) % 3) * 3;
    return Math.hypot(pos[i] - pos[j], pos[i + 1] - pos[j + 1], pos[i + 2] - pos[j + 2]);
  };
  const areaOf = (t: number) => {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2], vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  };
  const thin = bone.map((_, t) => Math.max(len(t, 0), len(t, 1), len(t, 2)) ** 2 > THIN * 2 * areaOf(t));
  for (let pass = 0; pass < 9; pass++) {
    const cut = new Set<string>();
    for (let t = 0; t < bone.length; t++) {
      if (thin[t]) continue;
      const o = t * 9, area = areaOf(t);
      // (Uneven on purpose: some faces stay twice as large as others.)
      if (area < BIG * (0.6 + 1.1 * hashAt(pos[o] + pos[o + 3], pos[o + 1] + pos[o + 7], pos[o + 5] + pos[o + 8]))) continue;
      const l = [len(t, 0), len(t, 1), len(t, 2)], e = l[0] >= l[1] && l[0] >= l[2] ? 0 : l[1] >= l[2] ? 1 : 2;
      if (l[e] > SHORT * 2) cut.add(edge(t, e));
    }
    if (!cut.size) return;
    // One cut a face a pass, its longest marked edge; a second marked edge waits for the next pass.
    for (let t = 0, n = bone.length; t < n; t++) {
      if (thin[t]) continue;
      let e = -1, best = 0;
      for (let k = 0; k < 3; k++) {
        const l = len(t, k);
        if (l > best && cut.has(edge(t, k))) (e = k), (best = l);
      }
      if (e < 0) continue;
      const o = t * 9, i = o + e * 3, j = o + ((e + 1) % 3) * 3, k = o + ((e + 2) % 3) * 3;
      const A = [pos[i], pos[i + 1], pos[i + 2]], B = [pos[j], pos[j + 1], pos[j + 2]], C = [pos[k], pos[k + 1], pos[k + 2]];
      // The same point from either side: measured from the end that sorts first.
      const first = A[0] !== B[0] ? A[0] < B[0] : A[1] !== B[1] ? A[1] < B[1] : A[2] < B[2];
      const h = 0.5 + (hashAt(A[0] + B[0], A[1] + B[1], A[2] + B[2]) - 0.5) * 0.34, u = first ? h : 1 - h;
      const M = [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u];
      pos.splice(o, 9, ...A, ...M, ...C);
      pos.push(...M, ...B, ...C);
      bone.push(bone[t]);
      thin.push(false);
    }
  }
}

/**
 * A flat face the builders fill as a fan round a point of their own in its middle, filled from outline to outline
 * instead: the star is only how they fill it, no modeller's mesh has one. Nothing but that filling changes; every edge
 * the shape has stays. `pos` as in splitBig.
 */
function unfan(pos: number[], bone: number[]): void {
  const at = (t: number, c: number): V3 => [pos[t * 9 + c * 3], pos[t * 9 + c * 3 + 1], pos[t * 9 + c * 3 + 2]];
  const same = (a: V3, b: V3) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-4;
  const normal = (t: number): V3 => {
    const a = at(t, 0), b = at(t, 1), c = at(t, 2);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  };
  const P2: number[] = [], B2: number[] = [];
  for (let t = 0; t < bone.length; ) {
    // The middle: the corner this face shares with the next ones, whose other two corners run round the outline.
    // (Either way round: a mirrored side is wound the other way.)
    let end = t + 1, hub = -1, from = 1;
    const n0 = normal(t);
    for (let c = 0; c < 3 && hub < 0; c++)
      for (let f = 1; f < 3 && hub < 0; f++) {
        const h = at(t, c);
        let k = t + 1, prev = at(t, (c + 3 - f) % 3);
        for (; k < bone.length && bone[k] === bone[t]; k++) {
          const n = normal(k);
          if (!same(at(k, c), h) || !same(at(k, (c + f) % 3), prev) || n[0] * n0[0] + n[1] * n0[1] + n[2] * n0[2] < 0.999) break;
          prev = at(k, (c + 3 - f) % 3);
        }
        if (k - t >= 5 && same(prev, at(t, (c + f) % 3))) (hub = c), (end = k), (from = f);
      }
    if (hub < 0) {
      for (let i = 0; i < 9; i++) P2.push(pos[t * 9 + i]);
      B2.push(bone[t++]);
      continue;
    }
    const ring: V3[] = [];
    for (let k = t; k < end; k++) ring.push(at(k, (hub + from) % 3));
    const n = n0, ref: V3 = Math.abs(n[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0];
    const u: V3 = [n[1] * ref[2] - n[2] * ref[1], n[2] * ref[0] - n[0] * ref[2], n[0] * ref[1] - n[1] * ref[0]], v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const flat = ring.map((q) => new THREE.Vector2(q[0] * u[0] + q[1] * u[1] + q[2] * u[2], q[0] * v[0] + q[1] * v[1] + q[2] * v[2]));
    for (const f of THREE.ShapeUtils.triangulateShape(flat, [])) {
      P2.push(...ring[f[0]], ...ring[f[1]], ...ring[f[2]]);
      B2.push(bone[t]);
    }
    t = end;
  }
  pos.length = bone.length = 0;
  for (const x of P2) pos.push(x);
  for (const x of B2) bone.push(x);
}

/** On a barrel or a silencer: rings no nearer than this, unless the tube's width changes there by more than STEP. */
const RINGS = 1.15, STEP = 0.05;
/**
 * A gun's barrel and silencer, opened up: their builders put a ring every few pixels and up to 16 sides on them, which as
 * lines fills them in. Rings that only repeat the one before go, and every second side, by moving their corners onto the
 * neighbour that stays: the faces between fold away, and what is left are the tube's long triangles. Nothing else of a
 * gun loses an edge. `pos` as in splitBig; a gun points along x.
 */
function openTubes(pos: number[], bone: number[]): void {
  const n = pos.length / 3, up = Array.from({ length: n }, (_, i) => i), at = new Map<string, number>();
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  for (let v = 0; v < n; v++) {
    const k = `${bone[(v / 3) | 0]}:${Math.round(pos[v * 3] * 1000)},${Math.round(pos[v * 3 + 1] * 1000)},${Math.round(pos[v * 3 + 2] * 1000)}`, f = at.get(k);
    if (f === undefined) at.set(k, v);
    else up[root(v)] = root(f);
    if (v % 3) up[root(v)] = root(v - (v % 3));
  }
  const pieces = new Map<number, number[]>();
  for (let v = 0; v < n; v++) pieces.get(root(v))?.push(v) ?? pieces.set(root(v), [v]);
  for (const vs of pieces.values()) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const v of vs) for (let c = 0; c < 3; c++) (lo[c] = Math.min(lo[c], pos[v * 3 + c])), (hi[c] = Math.max(hi[c], pos[v * 3 + c]));
    const cy = (lo[1] + hi[1]) / 2, cz = (lo[2] + hi[2]) / 2, R = (hi[1] - lo[1]) / 2, long = hi[0] - lo[0];
    if (Math.abs(hi[2] - lo[2] - 2 * R) > 0.06 * R || (long < 1.2 && R < 0.4)) continue;
    // Its rings: corners at one x and one radius.
    interface Ring { x: number; r: number; v: number[]; a: Set<number> }
    const rings = new Map<string, Ring>();
    for (const v of vs) {
      const x = pos[v * 3], y = pos[v * 3 + 1] - cy, z = pos[v * 3 + 2] - cz, r = Math.hypot(y, z), k = `${Math.round(x * 200)}:${Math.round(r * 100)}`;
      let q = rings.get(k);
      if (!q) rings.set(k, (q = { x, r, v: [], a: new Set() }));
      q.v.push(v);
      q.a.add(Math.round((Math.atan2(z, y) / (2 * Math.PI)) * 720 + 720) % 720);
    }
    const all = [...rings.values()].filter((q) => q.r > 0.02), sides = Math.max(...all.map((q) => q.a.size));
    // A tube: every ring whole, evenly round.
    if (sides < 10 || all.length < 2 || all.some((q) => q.a.size !== sides || [...q.a].some((a) => { const d = ((a - [...q.a][0]) * sides) / 720; return Math.abs(d - Math.round(d)) > 0.06; }))) continue;
    all.sort((a, b) => a.x - b.x);
    const onto = new Map<Ring, Ring>();
    let kept = all[0];
    for (let i = 1; i < all.length - 1; i++) {
      const q = all[i];
      if (q.x - kept.x < RINGS && Math.abs(q.r - kept.r) < STEP && Math.abs(all[i + 1].r - q.r) < STEP && all[all.length - 1].x - kept.x > 0.6) onto.set(q, kept);
      else kept = q;
    }
    for (const q of all) {
      const to = onto.get(q) ?? q, first = [...to.a][0], step = 1440 / sides;
      for (const v of q.v) {
        const a = ((Math.atan2(pos[v * 3 + 2] - cz, pos[v * 3 + 1] - cy) / (2 * Math.PI)) * 720 + 720) % 720;
        const b = ((first + Math.floor((a - first) / step + 0.02) * step) / 720) * 2 * Math.PI;
        (pos[v * 3] = to.x), (pos[v * 3 + 1] = cy + Math.cos(b) * to.r), (pos[v * 3 + 2] = cz + Math.sin(b) * to.r);
      }
    }
  }
}

const CORNERS = new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3);
function quads(i: Instances): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", CORNERS);
  g.setIndex([0, 1, 2, 2, 1, 3]);
  g.instanceCount = i.count;
  for (const [k, a] of Object.entries(i.attributes)) g.setAttribute(k, new THREE.InstancedBufferAttribute(a.array, a.itemSize));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 64);
  return g;
}
let none: THREE.InstancedBufferGeometry | null = null;
/** One line of no length: the program and its buffers are set up while the real ones are being made. */
const noLines = (): THREE.InstancedBufferGeometry => {
  const v = (n: number) => ({ array: new Float32Array(n), itemSize: n }), b = () => ({ array: new Uint16Array(4), itemSize: 4 });
  return (none ??= quads({ count: 1, attributes: { wireA: v(3), wireB: v(3), wireBonesA: b(), wireBonesB: b(), wireWeightsA: v(4), wireWeightsB: v(4) } }));
};

/** Every edge of `tris` (vertex numbers into P, three a triangle) once, as an instanced quad's ends. */
function lines(P: ArrayLike<number>, tris: ArrayLike<number>, SI?: ArrayLike<number>, SW?: ArrayLike<number>): THREE.InstancedBufferGeometry {
  const ids = new Map<string, number>(), same = new Int32Array(P.length / 3).fill(-1);
  // Corners in one place are one corner (the builders write each face's own).
  const corner = (v: number) => {
    if (same[v] >= 0) return same[v];
    const k = `${SI ? SI[v * 4] : 0}:${Math.round(P[v * 3] * 2000)},${Math.round(P[v * 3 + 1] * 2000)},${Math.round(P[v * 3 + 2] * 2000)}`;
    let i = ids.get(k);
    if (i === undefined) ids.set(k, (i = v));
    return (same[v] = i);
  };
  const seen = new Set<number>(), A: number[] = [], B: number[] = [], span = P.length / 3;
  for (let t = 0; t < tris.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = corner(tris[t + e]), b = corner(tris[t + ((e + 1) % 3)]);
      if (a === b) continue;
      const lo = Math.min(a, b), hi = Math.max(a, b), k = lo * span + hi;
      if (seen.has(k)) continue;
      seen.add(k);
      A.push(lo), B.push(hi);
    }
  const pick = (src: ArrayLike<number>, of: number[], itemSize: number, array: Float32Array | Uint16Array) => {
    of.forEach((v, i) => {
      for (let c = 0; c < itemSize; c++) array[i * itemSize + c] = src[v * itemSize + c];
    });
    return { array, itemSize };
  };
  const n = A.length;
  return quads({
    count: n,
    attributes: {
      wireA: pick(P, A, 3, new Float32Array(n * 3)),
      wireB: pick(P, B, 3, new Float32Array(n * 3)),
      ...(SI && SW ? { wireBonesA: pick(SI, A, 4, new Uint16Array(n * 4)), wireBonesB: pick(SI, B, 4, new Uint16Array(n * 4)), wireWeightsA: pick(SW, A, 4, new Float32Array(n * 4)), wireWeightsB: pick(SW, B, 4, new Float32Array(n * 4)) } : {}),
    },
  });
}

const lineGeos = new WeakMap<THREE.BufferGeometry, Partial<Record<PartName | "all", THREE.InstancedBufferGeometry>>>();
export function lineGeometry(g: THREE.BufferGeometry, of: WireOf, part: PartName | "all"): THREE.InstancedBufferGeometry {
  let m = lineGeos.get(g);
  if (!m) lineGeos.set(g, (m = {}));
  if (m[part]) return m[part]!;
  const made = take(g, linesOf(part)) as Instances | undefined;
  if (made) return (m[part] = quads(made));
  const P = g.getAttribute("position").array, SI = g.getAttribute("skinIndex")?.array, SW = g.getAttribute("skinWeight")?.array;
  const kind = part === "all" ? null : triangleParts(g, of), tris: number[] = [];
  const { n: corners, at } = cornersOf(g);
  for (let t = 0; t < corners / 3; t++) if (!kind || PARTS[kind[t]] === part) tris.push(at(t * 3), at(t * 3 + 1), at(t * 3 + 2));
  // Hands bend, and are dense enough: as they are.
  if (part === "gloves" || part === "sleeves") return (m[part] = lines(P, tris, SI, SW));
  // The gun or knife: rigid pieces. (A few faces that bend, a brush's bristles, stay as they are too.)
  const pos: number[] = [], bone: number[] = [], bent: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const v = tris[i], w = tris[i + 1], x = tris[i + 2], rigid = !SI || !SW || (SW[v * 4] > 0.999 && SW[w * 4] > 0.999 && SW[x * 4] > 0.999 && SI[v * 4] === SI[w * 4] && SI[v * 4] === SI[x * 4]);
    if (!rigid) {
      bent.push(v, w, x);
      continue;
    }
    for (const k of [v, w, x]) pos.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
    bone.push(SI ? SI[v * 4] : 0);
  }
  if (of === "gun" || of === "bunny gun") openTubes(pos, bone);
  unfan(pos, bone);
  splitBig(pos, bone);
  const n = bone.length * 3, all = new Float32Array((n + bent.length) * 3), si = new Uint16Array((n + bent.length) * 4), sw = new Float32Array((n + bent.length) * 4);
  all.set(pos);
  for (let i = 0; i < n; i++) (si[i * 4] = bone[(i / 3) | 0]), (sw[i * 4] = 1);
  bent.forEach((v, i) => {
    for (let c = 0; c < 3; c++) all[(n + i) * 3 + c] = P[v * 3 + c];
    for (let c = 0; c < 4; c++) (si[(n + i) * 4 + c] = SI![v * 4 + c]), (sw[(n + i) * 4 + c] = SW![v * 4 + c]);
  });
  const every = Array.from({ length: n + bent.length }, (_, i) => i);
  return (m[part] = part === "all" ? lines(all, every) : lines(all, every, si, sw));
}

/** The lines of a whole model (none yet while they are being made). */
export const allLines = (g: THREE.BufferGeometry): THREE.InstancedBufferGeometry => (isReady(g, "lines:all") ? lineGeometry(g, "gun", "all") : noLines());

/** A whole unskinned model as lines (a gun or a glove alone: the Loadout's stage, tiles, model sheets). */
export function wireMesh(g: THREE.BufferGeometry): THREE.Mesh {
  const m = new THREE.Mesh(allLines(g), wireMaterial());
  m.frustumCulled = false;
  m.onBeforeRender = beforeRender;
  return m;
}

/** Lines on a skeleton (none given: one of no length, for its program). */
export function skinnedLines(skeleton: THREE.Skeleton, g = noLines(), body?: PlayerUniforms): THREE.SkinnedMesh {
  const m = new THREE.SkinnedMesh(g, wireMaterial(body));
  m.bindMode = THREE.DetachedBindMode;
  m.bind(skeleton, new THREE.Matrix4());
  m.frustumCulled = false;
  m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 64);
  m.onBeforeRender = beforeRender;
  return m;
}

/** The lines of several parts of one model as one geometry. */
function joined(g: THREE.BufferGeometry, of: WireOf, parts: readonly PartName[]): THREE.InstancedBufferGeometry {
  if (parts.length === 1) return lineGeometry(g, of, parts[0]);
  const key = parts.join("+");
  let m = joints.get(g);
  if (!m) joints.set(g, (m = new Map()));
  let j = m.get(key);
  if (!j) {
    const all = parts.map((p) => lineGeometry(g, of, p)), attributes: Instances["attributes"] = {};
    for (const name of ["wireA", "wireB", "wireBonesA", "wireBonesB", "wireWeightsA", "wireWeightsB"]) {
      const from = all.map((l) => l.getAttribute(name).array as Float32Array | Uint16Array), size = from.reduce((n, a) => n + a.length, 0);
      const array = from[0] instanceof Uint16Array ? new Uint16Array(size) : new Float32Array(size);
      let at = 0;
      for (const a of from) array.set(a, at), (at += a.length);
      attributes[name] = { array, itemSize: all[0].getAttribute(name).itemSize };
    }
    m.set(key, (j = quads({ count: all.reduce((n, l) => n + l.instanceCount, 0), attributes })));
  }
  return j;
}
const joints = new WeakMap<THREE.BufferGeometry, Map<string, THREE.InstancedBufferGeometry>>();

/**
 * The lines of a viewmodel, or of a bunny (`body`: its uniforms), on its own skeleton. Costs nothing until something is
 * worn. A bunny's are one mesh, whatever it wears as lines: each draw costs the page of everybody in the room (16 in
 * Wireframe drew 64 more meshes than 16 in Carbon, 0.6 ms a frame on a busy Radeon 780M machine).
 */
export class WireShell {
  private meshes: Partial<Record<PartName | "all", THREE.SkinnedMesh>> = {};

  constructor(private root: THREE.Object3D, private skeleton: THREE.Skeleton, private of: WireOf, private body?: PlayerUniforms) {}

  dispose(): void {
    for (const m of Object.values(this.meshes)) {
      m.removeFromParent();
      if (this.body) (m.material as THREE.Material).dispose();
    }
    this.meshes = {};
  }

  hide(): void {
    for (const m of Object.values(this.meshes)) m.visible = false;
  }

  /** The bunny's place in the draw order: everybody's lines after everybody's bodies, so their program is set once. */
  set renderOrder(n: number) {
    for (const m of Object.values(this.meshes)) m.renderOrder = n + 0.5;
  }

  /**
   * Shows the parts `on` of `g` as lines and returns what is left of it to draw as usual (`g` itself with none). A part
   * whose lines are still being made (prepared.ts) stays as it is; dress again when they are there. `away`: a bunny's
   * knife while a gun is out (folded to nothing: neither lines nor faces to draw). `body`: `g` with an RGB or Cubes blade
   * (tp-blade.ts), to take the solid part from.
   */
  dress(g: THREE.BufferGeometry, on: WireParts, away = false, body = g): THREE.BufferGeometry {
    const now: WireParts = {};
    if (this.body) {
      const worn = PARTS.filter((p) => on[p]);
      for (const p of worn) now[p] = isReady(g, linesOf(p));
      const show = worn.filter((p) => now[p] && !(away && (p === "item" || p === "handle")));
      if (worn.length) this.show("all", show.length ? joined(g, this.of, show) : noLines()).visible = show.length > 0 || worn.some((p) => !now[p]);
      else if (this.meshes.all) this.meshes.all.visible = false;
      return worn.some((p) => now[p]) ? bodyWithout(body, this.of, now) : body;
    }
    for (const p of PARTS) {
      const m = this.meshes[p];
      if (!on[p]) {
        if (m) m.visible = false;
        continue;
      }
      now[p] = isReady(g, linesOf(p));
      this.show(p, now[p] ? lineGeometry(g, this.of, p) : noLines()).visible = true;
    }
    return PARTS.some((p) => now[p]) ? bodyWithout(g, this.of, now) : g;
  }

  private show(p: PartName | "all", g: THREE.InstancedBufferGeometry): THREE.SkinnedMesh {
    let m = this.meshes[p];
    if (!m) {
      m = this.meshes[p] = skinnedLines(this.skeleton, g, this.body);
      if (this.body) {
        // (In the world: not drawn when the bunny is out of view.)
        m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 38), 58);
        m.frustumCulled = true;
      }
      m.name = `wire-${p}`;
      this.root.add(m);
    }
    m.geometry = g;
    return m;
  }
}
