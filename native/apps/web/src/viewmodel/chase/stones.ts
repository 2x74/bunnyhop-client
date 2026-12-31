// Diamond in first person: real cut stones set side by side over a gun or a knife (pave), each an instanced little
// brilliant with a flat table, eight crown facets and the pavilion's light in it (diamond.ts), four beads of the setting
// at its corners, on a white gold bed. Where they go comes from the same places as Cubes' blocks (blocks.ts): whole cells
// over the coated parts, none on sights, muzzle, trigger, bolt or cutting edge, none where a hand or a slide passes.
//
// The facets are triangles, so their edges are as sharp as the gun's own and smoothed with it; a facet's light is worked
// out at its corners, so a stone costs its pixels next to nothing.

import * as THREE from "three";
import type { V3 } from "../../player/bunny/rig";
import type { GloveStyleId } from "../../loadout";
import { gunRig } from "../guns/rig";
import type { GunDef } from "../guns/types";
import { vmRig } from "../rig";
import { add, Blocks, coverFlat, coverParts, coverRound, cross, dot, keepOut, norm, sightLine, surfaceOf, type GunBlocks } from "./blocks";
import { partsSwept } from "./clearance";
import { GEM_LIGHT, GEM_TRACE } from "./diamond";
import { take, type Instances } from "./prepared";

/** A stone's cell (model units; a pistol is about 7 long): the same on every item. */
const CELL = 0.33;
/** The table's and the girdle's size (of half a cell), and the crown's height (of half a cell). */
const TABLE = 0.58, GIRDLE = 0.97, CROWN = 0.4;
/** How far the girdle stands off the surface. */
const LIFT = 0.012;

interface Stone { o: V3; u: V3; n: V3; hu: number; hv: number; down: number; bone: number; seed: number }

// ---------------------------------------------------------------------------------------------
// The stone: x, y of half a cell, z 0 the girdle, 1 the table, -1 down in the bed.

const KIND = { gem: 0, bead: 1, wall: 2 } as const;
const STONE = (() => {
  const P: number[] = [], N: number[] = [], G: number[] = [];
  const tri = (a: V3, b: V3, c: V3, n: V3, g: V3) => {
    P.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) N.push(...n), G.push(...g);
  };
  const at = (k: number, r: number, z: number): V3 => {
    const a = ((k + 0.5) * Math.PI) / 4, q = r / Math.cos(Math.PI / 8);
    return [Math.cos(a) * q, Math.sin(a) * q, z];
  };
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a), g: V3 = [c, s, KIND.gem];
    const t0 = at(k - 1, TABLE, 1), t1 = at(k, TABLE, 1), g0 = at(k - 1, GIRDLE, 0), g1 = at(k, GIRDLE, 0), w0 = at(k - 1, GIRDLE, -1), w1 = at(k, GIRDLE, -1);
    tri([0, 0, 1], t0, t1, [0, 0, 1], g);
    const b = norm([c * CROWN, s * CROWN, GIRDLE - TABLE]);
    tri(t0, g0, g1, b, g), tri(t0, g1, t1, b, g);
    tri(g0, w0, w1, [c, s, 0], [c, s, KIND.wall]), tri(g0, w1, g1, [c, s, 0], [c, s, KIND.wall]);
  }
  // A quarter of a bead in each corner of the cell: four stones' quarters make a little pyramid.
  for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
    const q = Math.tan(Math.PI / 8), top: V3 = [x * 1.02, y * 1.02, 0.62], a: V3 = [x * 1.02, y * q, 0], b: V3 = [x * q, y * 1.02, 0], n = norm([-x, -y, 1.1]);
    const m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0];
    if (x * y > 0) tri(top, m, a, n, [0, 0, KIND.bead]), tri(top, b, m, n, [0, 0, KIND.bead]);
    else tri(top, a, m, n, [0, 0, KIND.bead]), tri(top, m, b, n, [0, 0, KIND.bead]);
  }
  return { position: new THREE.Float32BufferAttribute(P, 3), normal: new THREE.Float32BufferAttribute(N, 3), gem: new THREE.Float32BufferAttribute(G, 3) };
})();

const hash = (a: V3): number => {
  const s = Math.sin(a[0] * 127.1 + a[1] * 311.7 + a[2] * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The cells as stones, each lying along the surface under it. */
function setIn(blocks: Blocks): Stone[] {
  const out: Stone[] = [];
  for (const b of blocks.all) {
    if (b.cap < 0.03) continue;
    let n = b.n, u = b.u, o = b.o;
    if (b.lie) {
      // A face that turns away belongs to the next side's cells.
      if (dot(b.lie.n, b.n) < 0.66) continue;
      n = b.lie.n;
      u = norm(add(b.u, n, -dot(b.u, n)));
      o = add(b.o, b.n, -b.lie.back);
    }
    out.push({ o: add(o, n, LIFT), u, n, hu: b.hu, hv: b.hv, down: Math.min(b.down, 0.12), bone: b.bone, seed: hash(b.o) });
  }
  return out;
}

/** Where a blade bends, its cells close up: two stones that would touch both get smaller, one with no room left goes. */
function giveRoom(all: Stone[]): Stone[] {
  const size = all.map((b) => Math.min(b.hu, b.hv)), kept: Stone[] = [];
  const near = (a: Stone, b: Stone) => (a.bone === b.bone && dot(a.n, b.n) > 0.5 ? Math.hypot(...add(a.o, b.o, -1)) : 9);
  for (const a of all) if (!kept.some((b) => near(a, b) < size[0] * 1.05)) kept.push(a);
  const room = kept.map((a, i) => kept.reduce((m, b, j) => (i === j ? m : Math.min(m, near(a, b))), 9) / 2);
  return kept.map((b, i) => (room[i] < Math.min(b.hu, b.hv) ? { ...b, hu: room[i] * 0.98, hv: room[i] * 0.98 } : b));
}

function toGeometry(all: readonly Stone[], toBind: (p: V3, w: number) => V3 = (p) => p): THREE.InstancedBufferGeometry {
  const n = all.length;
  const a = { stO: new Float32Array(n * 4), stU: new Float32Array(n * 4), stN: new Float32Array(n * 4), stH: new Float32Array(n * 2) };
  all.forEach((b, i) => {
    a.stO.set([...toBind(b.o, 1), b.bone], i * 4);
    a.stU.set([...toBind(b.u, 0), b.hu], i * 4);
    a.stN.set([...toBind(b.n, 0), b.hv], i * 4);
    a.stH.set([b.down, b.seed], i * 2);
  });
  return stones({ count: n, attributes: Object.fromEntries(Object.entries(a).map(([k, array]) => [k, { array, itemSize: k === "stH" ? 2 : 4 }])) });
}
function stones(i: Instances): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", STONE.position);
  g.setAttribute("normal", STONE.normal);
  g.setAttribute("gem", STONE.gem);
  g.instanceCount = i.count;
  for (const [k, a] of Object.entries(i.attributes)) g.setAttribute(k, new THREE.InstancedBufferAttribute(a.array, a.itemSize));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 64);
  return g;
}
let none: THREE.InstancedBufferGeometry | null = null;
/** One stone of no size: the program and its buffers are set up while the real ones are being made (prepared.ts). */
export const noStones = (): THREE.InstancedBufferGeometry => (none ??= toGeometry([{ o: [0, 0, 0], u: [0, 0, 0], n: [0, 0, 0], hu: 0, hv: 0, down: 0, bone: 0, seed: 0.9 }]));

const made = new WeakMap<THREE.BufferGeometry, THREE.InstancedBufferGeometry>();
/** The stones of `g`: those it has, else the worker's, else made here (0.1 to 0.3 s a gun: only where nothing waits). */
function madeOnce(g: THREE.BufferGeometry, make: () => THREE.InstancedBufferGeometry): THREE.InstancedBufferGeometry {
  let out = made.get(g);
  if (!out) {
    const p = take(g, "stones") as Instances | undefined;
    made.set(g, (out = p ? stones(p) : make()));
  }
  return out;
}

/** The stones of a first-person gun (guns/rig.ts gunGeometry). */
export const gunStones = (g: THREE.BufferGeometry, o: GunBlocks): THREE.InstancedBufferGeometry => madeOnce(g, () => paveGun(g, o));

function paveGun(g: THREE.BufferGeometry, o: GunBlocks): THREE.InstancedBufferGeometry {
  const Z = g.getAttribute("gunCamo"), SI = g.getAttribute("skinIndex");
  const s = surfaceOf(g, (v) => SI.getX(v) >= o.first, (v) => !!Z && Z.getX(v) > 0.5, (p) => p);
  let sight = -1e9;
  for (let t = 0; t < s.bone.length; t++) if (!s.coat[t] && !o.loose.includes(s.bone[t])) for (let c = 0; c < 3; c++) if (Math.abs(s.pos[t * 9 + c * 3 + 1]) < 0.35) sight = Math.max(sight, s.pos[t * 9 + c * 3 + 2]);
  const blocks = new Blocks();
  coverParts(s, blocks, {
    side: [0, 1, 0],
    fwd: [1, 0, 0],
    sides: ["+s", "-s", "+c", "-c", "-f"],
    scale: 1,
    cell: CELL,
    fill: 0.86,
    skip: (t, bone) => s.bone[t] !== bone && (o.loose.includes(s.bone[t]) || o.loose.includes(bone)),
    cap: () => 0.5,
  });
  sightLine(blocks, s, sight, o.loose);
  // (Under a hand they stay: a stone is lower than a finger is thick, and the grip is whole when the hand leaves it.)
  for (const p of o.parts?.() ?? []) keepOut(blocks, p.on, p.points);
  return toGeometry(setIn(blocks));
}

/** The stones of a gun in the hands: clear of them and of the gun's own travelling parts. */
export function fpGunStones(def: GunDef, glove: GloveStyleId, g: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const r = gunRig();
  return gunStones(g, { first: r.hands.names.length, loose: [r.part("Aux"), r.part("Sil")], parts: () => partsSwept(def, glove, g) });
}

/** The stones of a first-person knife's blade (mesh.ts viewmodelGeometry). */
export const knifeStones = (g: THREE.BufferGeometry): THREE.InstancedBufferGeometry => madeOnce(g, () => paveKnife(g));

function paveKnife(g: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const r = vmRig(), k = r.bone("Knife_Handle") * 12, I = r.inv, B = r.bind;
  const arms = new Set((["Root34", "Root36"] as const).flatMap((n) => r.subtree(r.bone(n))));
  const FU = g.getAttribute("finishUV"), SI = g.getAttribute("skinIndex");
  const local = (p: V3, w = 1): V3 => [0, 4, 8].map((c) => I[k + c] * p[0] + I[k + c + 1] * p[1] + I[k + c + 2] * p[2] + I[k + c + 3] * w) as V3;
  const F: number[] = [];
  const s = surfaceOf(g, (v) => !arms.has(SI.getX(v)) || Math.round(FU.getZ(v)) === 1, (v) => Math.round(FU.getZ(v)) === 1, local, (v) => F.push(FU.getX(v), FU.getY(v), FU.getZ(v), FU.getW(v)));
  const blocks = new Blocks(), by = new Map<number, number[]>(), uv = Float32Array.from(F);
  for (let t = 0; t < s.bone.length; t++) if (s.coat[t]) by.get(s.bone[t])?.push(t) ?? by.set(s.bone[t], [t]);
  for (const [bone, tris] of by) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const t of tris) for (let c = 0; c < 9; c++) (lo[c % 3] = Math.min(lo[c % 3], s.pos[t * 9 + c])), (hi[c % 3] = Math.max(hi[c % 3], s.pos[t * 9 + c]));
    const [x, y, z] = [0, 1, 2].map((a) => (hi[a] - lo[a]) / 2);
    if (x < 0.22 && y > x * 1.6) coverFlat(s, uv, tris, blocks, bone, 1, { cell: CELL, fill: 0.94 });
    else if (Math.min(x, y) > Math.max(x, y) * 0.6 && z > 2 * Math.max(x, y)) coverRound(s, tris, blocks, bone, 1, CELL);
    else coverParts({ ...s, coat: s.coat.map((c, t) => (c && s.bone[t] === bone ? 1 : 0)) }, blocks, { side: [1, 0, 0], fwd: [0, 0, 1], sides: ["+s", "-s", "+c", "-c", "+f"], scale: 1, cell: CELL, fill: 0.86, skip: () => false, cap: () => 0.5 });
  }
  return toGeometry(giveRoom(setIn(blocks)), (p, w) => [0, 4, 8].map((c) => B[k + c] * p[0] + B[k + c + 1] * p[1] + B[k + c + 2] * p[2] + B[k + c + 3] * w) as V3);
}

// ---------------------------------------------------------------------------------------------
// Drawing

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec3 gem;
attribute vec4 stO;
attribute vec4 stU;
attribute vec4 stN;
attribute vec2 stH;
varying highp vec3 vOut;
varying highp vec3 vRef;
varying vec4 vHow;
varying vec3 vWP;
${GEM_TRACE}
void main() {
  vec3 u = stU.xyz, n = stN.xyz, v = cross(n, u);
  vec2 hs = vec2(stU.w, stN.w);
  float r = min(hs.x, hs.y);
  float z = gem.z > 1.5 && position.z < 0.0 ? -stH.x : position.z * r * ${CROWN.toFixed(3)};
  mat4 M = modelMatrix;
#ifdef USE_SKINNING
  M = M * (bindMatrixInverse * getBoneMatrix(stO.w) * bindMatrix);
#endif
  vec4 w = M * vec4(stO.xyz + u * position.x * hs.x + v * position.y * hs.y + n * z, 1.0);
  vWP = w.xyz;
  mat3 R = mat3(M) * mat3(u, v, n);
  vec3 V = normalize(cameraPosition - w.xyz), e = V * R;
  float nv = max(dot(e, normal), 0.0);
  float F = 0.17 + 0.83 * pow(1.0 - nv, 5.0);
  if (gem.z < 0.5) {
    // No two stones sit quite alike: a few degrees, for the light only.
    vec2 j = (vec2(fract(stH.y * 91.7), fract(stH.y * 47.3)) - 0.5) * 0.32;
    vec3 t = normalize(vec3(e.xy + j * e.z, max(e.z, 0.02)));
    vOut = R * gemBack(t, normal, gem.xy);
    vRef = R * reflect(-t, normal);
  } else {
    vOut = R * normal;
    vRef = R * reflect(-e, normal);
  }
  // (Kind; how much is mirrored; the shade down at the girdle; how squarely the facet is seen.)
  vHow = vec4(gem.z, F, gem.z < 0.5 ? mix(0.8, 1.0, position.z) : mix(0.62, 1.0, max(position.z, 0.0)), nv);
  gl_Position = projectionMatrix * (viewMatrix * w);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uMapLight;
uniform float uGemMove;
#ifdef ST_FLASH
uniform vec4 uGunFlash;
uniform vec3 uGunFlashPos;
#endif
varying highp vec3 vOut;
varying highp vec3 vRef;
varying vec4 vHow;
varying vec3 vWP;
${GEM_LIGHT}
// The room as a small stone shows it: the dark is the clear blue the big ones (gloves, bunny) come to, since side by side
// a hundred little black facets read as steel, with more fire at a lamp's edge. On the move more of it flares white.
vec3 stoneLight(highp vec3 d) {
  float side, v = gemLamp(d, side), flare = 0.62 - 0.17 * uGemMove;
  vec3 w = v + vec3(-0.13, 0.0, 0.13) * side;
  return mix(vec3(0.15, 0.28, 0.50), vec3(0.76, 0.89, 1.0), smoothstep(vec3(-0.08), vec3(0.22), w)) + smoothstep(vec3(flare), vec3(flare + 0.24), w) * 1.3;
}
void main() {
  vec3 col;
  if (vHow.x < 0.5) {
    col = (stoneLight(normalize(vOut)) * (1.0 - vHow.y) + stoneLight(normalize(vRef)) * vHow.y) * vHow.z;
  } else {
    // White gold: the setting.
    vec3 r = normalize(vRef);
    float l = 0.20 + 0.5 * smoothstep(-0.35, 0.9, r.y) + 0.8 * smoothstep(0.75, 0.97, dot(r, normalize(vec3(0.42, 0.78, 0.46))));
    col = vec3(0.80, 0.82, 0.86) * l * vHow.z * (vHow.x > 1.5 ? 0.5 : 1.0);
  }
#ifdef ST_FLASH
  if (uGunFlash.a > 0.001) {
    float fl = length(uGunFlashPos - vWP);
    col += uGunFlash.rgb * uGunFlash.a * (0.3 + 0.7 * vHow.w) * 1.1 / (1.0 + fl * fl / 90.0);
  }
#endif
  gl_FragColor = vec4(col * (vec3(1.0) + uMapLight), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * A glint: a small four-pointed star on a stone whose table throws a lamp at the eye. At rest one stone in eight can, and
 * only from a lamp's middle; on the move (uGemMove) up to four in ten, sooner and larger. None over the crosshair.
 */
const GLINT = new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3);
const GLINT_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec4 stO;
attribute vec4 stU;
attribute vec4 stN;
attribute vec2 stH;
uniform float uGemMove;
varying vec2 vAt;
varying vec4 vHue;
${GEM_LIGHT}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vAt = position.xy; vHue = vec4(0.0);
  float pick = fract(stH.y * 13.7), may = smoothstep(0.0, 0.05, 0.13 + 0.32 * uGemMove - pick);
  if (may <= 0.0) return;
  mat4 M = modelMatrix;
#ifdef USE_SKINNING
  M = M * (bindMatrixInverse * getBoneMatrix(stO.w) * bindMatrix);
#endif
  float r = min(stU.w, stN.w);
  vec4 w = M * vec4(stO.xyz + stN.xyz * r * ${(CROWN + 0.1).toFixed(3)}, 1.0);
  vec3 u = stU.xyz, n = stN.xyz;
  mat3 R = mat3(M) * mat3(u, cross(n, u), n);
  vec3 e = normalize(cameraPosition - w.xyz) * R;
  // (The same lie as the stone's own, above.)
  vec2 j = (vec2(fract(stH.y * 91.7), fract(stH.y * 47.3)) - 0.5) * 0.32;
  vec3 t = normalize(vec3(e.xy + j * e.z, max(e.z, 0.02))), h = normalize(R * vec3(-t.xy, t.z));
  float side, v = gemLamp(h, side), from = 0.70 - 0.26 * uGemMove;
  vec4 at = viewMatrix * w, c = projectionMatrix * at;
  vec2 mid = c.xy / c.w * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  float g = smoothstep(from, from + 0.15, v) * smoothstep(0.1, 0.4, e.z) * may * smoothstep(0.14, 0.26, length(mid));
  if (g < 0.02) return;
  // Fire: orange, blue and violet, most of them; the rest white.
  float hue = fract(stH.y * 5.3);
  vHue = vec4(hue < 0.24 ? vec3(1.0, 0.60, 0.26) : hue < 0.52 ? vec3(0.28, 0.66, 1.0) : hue < 0.74 ? vec3(0.80, 0.50, 1.0) : vec3(0.95, 0.97, 1.0), g);
  at.xy += position.xy * r * length(M[0].xyz) * (1.3 + 1.7 * g) * (1.0 + 0.5 * uGemMove);
  gl_Position = projectionMatrix * at;
}
`;
const GLINT_FRAG = /* glsl */ `
varying vec2 vAt;
varying vec4 vHue;
void main() {
  vec2 a = abs(vAt);
  float r = length(a), s = pow(max(0.0, 1.0 - a.y), 2.0) * smoothstep(0.075, 0.0, a.x) + pow(max(0.0, 1.0 - a.x), 2.0) * smoothstep(0.075, 0.0, a.y) + 0.8 * smoothstep(0.28, 0.0, r);
  vec3 c = mix(vec3(1.0), vHue.rgb, smoothstep(0.03, 0.34, r)) * min(s, 1.0) * vHue.a;
  // (Only as solid as it is bright: the Loadout's stage and the cards are see-through behind the item.)
  gl_FragColor = vec4(c, min(1.0, max(c.r, max(c.g, c.b))));
  #include <colorspace_fragment>
}
`;

const _m = new THREE.Matrix4();
/** The stones of a first-person viewmodel, on its own skeleton. Costs nothing until the design is worn. */
export class StoneShell {
  private mesh: THREE.SkinnedMesh | null = null;
  private glints: THREE.SkinnedMesh | null = null;
  /** How much the stones move under the light, 0 at rest: see move(). */
  private uGemMove = { value: 0 };
  private dt = 0;
  /** There is a frame before this one to measure from. */
  private seen = false;
  constructor(private root: THREE.Object3D, private skeleton: THREE.Skeleton, private uniforms: Record<string, THREE.IUniform>, private name = "stones") {}

  /** Shows these stones (null: none). */
  dress(g: THREE.InstancedBufferGeometry | null): void {
    if (!g) {
      if (this.mesh) this.mesh.visible = false;
      this.seen = false;
      return;
    }
    if (!this.mesh) {
      const u = this.uniforms, flash = !!u.uGunFlash;
      const m = (this.mesh = new THREE.SkinnedMesh(g, new THREE.ShaderMaterial({ name: this.name, vertexShader: VERT, fragmentShader: FRAG, uniforms: { uMapLight: u.uMapLight, uGemMove: this.uGemMove, ...(flash ? { uGunFlash: u.uGunFlash, uGunFlashPos: u.uGunFlashPos } : {}) }, defines: flash ? { ST_FLASH: 1 } : {}, side: THREE.DoubleSide })));
      m.bindMode = THREE.DetachedBindMode;
      m.bind(this.skeleton, new THREE.Matrix4());
      m.frustumCulled = false;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 64);
      m.name = this.name;
      m.onBeforeRender = (_r, _s, camera) => this.move(camera);
      this.root.add(m);
    }
    // (Other stones: where the first one is now says nothing about how the hand moved.)
    if (this.mesh.geometry !== g) this.seen = false;
    this.mesh.geometry = g;
    this.mesh.visible = true;
    // The same stones, as points of light over them.
    const p = (g.userData.glints ??= new THREE.InstancedBufferGeometry()) as THREE.InstancedBufferGeometry;
    if (!p.getAttribute("position")) {
      p.setAttribute("position", GLINT);
      for (const k of ["stO", "stU", "stN", "stH"]) p.setAttribute(k, g.getAttribute(k));
      p.instanceCount = g.instanceCount;
      p.boundingSphere = g.boundingSphere;
    }
    if (!this.glints) {
      const m = (this.glints = new THREE.SkinnedMesh(p, new THREE.ShaderMaterial({ name: `${this.name}-glints`, vertexShader: GLINT_VERT, fragmentShader: GLINT_FRAG, uniforms: { uGemMove: this.uGemMove }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true })));
      m.bindMode = THREE.DetachedBindMode;
      m.bind(this.skeleton, new THREE.Matrix4());
      m.frustumCulled = false;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 64);
      m.name = `${this.name}-glints`;
      this.mesh.add(m);
    }
    this.glints.geometry = p;
  }

  /** A frame of the game's own time went by (exports keep theirs). `landed`: the vertical speed of a landing in it (< 0). */
  tick(dt: number, landed = 0): void {
    this.dt += dt;
    // (The hand's dip is slow, so a landing says itself how hard it was: a hop's 300 u/s about two thirds, a fall all of it.)
    if (landed < 0) this.struck = Math.max(this.struck, Math.min(1, Math.max(0, (-landed - 120) / 270)));
  }
  private struck = 0;
  private now = { x: new THREE.Vector3(), z: new THREE.Vector3(), at: new THREE.Vector3() };
  private last = { x: new THREE.Vector3(), z: new THREE.Vector3(), at: new THREE.Vector3() };

  /**
   * uGemMove, from nothing but how the stones moved since the last frame: how fast they turned in the world (a turn of the
   * view, a flick in an inspect), how fast they went across the view (a draw) and what a landing shook them with. A hand
   * at rest breathes far below the least that counts, so it is 0 then and nothing plays.
   */
  private move(camera: THREE.Camera): void {
    const mesh = this.mesh!, o = mesh.geometry.getAttribute("stO") as THREE.BufferAttribute, dt = this.dt;
    if (dt <= 0) return;
    this.dt = 0;
    _m.fromArray(this.skeleton.boneMatrices as unknown as number[], o.getW(0) * 16).premultiply(mesh.matrixWorld);
    const e = _m.elements, now = this.last, was = this.now;
    now.x.set(e[0], e[1], e[2]).normalize(), now.z.set(e[8], e[9], e[10]).normalize();
    now.at.set(o.getX(0), o.getY(0), o.getZ(0)).applyMatrix4(_m).applyMatrix4(camera.matrixWorldInverse);
    this.now = now, this.last = was;
    if (!this.seen) return void (this.seen = true);
    const turn = Math.max(now.x.distanceTo(was.x), now.z.distanceTo(was.z)) / dt, go = now.at.distanceTo(was.at) / dt / Math.hypot(e[0], e[1], e[2]);
    const to = Math.min(1, Math.max(this.struck, Math.max(0, (turn - 0.5) / 4) + Math.max(0, (go - 3) / 8)));
    this.struck = this.struck > 0.02 ? this.struck * Math.exp(-dt / 0.12) : 0;
    const u = this.uGemMove;
    u.value += (to - u.value) * (1 - Math.exp(-dt / (to > u.value ? 0.03 : 0.3)));
    if (u.value < 0.004) u.value = 0;
  }
}
