// The bunny for graphics drivers that can't draw the real one (graphics/light-models.ts): posed here instead of in the
// vertex shader, coloured and lit once per vertex, and drawn with three.js's own unlit material in one pass. The same
// kind of draw as a ghost's trail: no bone texture, no depth pass, nothing discarded. Fabric, finishes, prints, glow and
// the sway of capes and hair are left out. About 8,000 vertices, so a pose is a fraction of a millisecond.

import * as THREE from "three";
import type { PlayerUniforms } from "../materials";
import { ghostPose } from "../tick-stepper";

/** Where a vertex's colour comes from (the vertex shader's rules, materials.ts playerVertex). */
export function plainColour(u: PlayerUniforms, accent: number, part: readonly [number, number, number], capeTone: number, out: THREE.Color): THREE.Color {
  const pal = u.uPalette.value;
  if (accent < -8.5 && accent > -12.5) {
    const hi = u.uHairHi.value, k = hi.w * Math.min(1, Math.max(0, part[1])), c = u.uHairColor.value;
    // (hat-fx.ts fxHairTone)
    const t = part[0], tone = (v: number) => (t < 0.5 ? v * (0.45 + 1.1 * t) : v + (Math.max(v, 0.16) * 1.6 + 0.05 - v) * (t - 0.5));
    out.setRGB(tone(c.r + (hi.x - c.r) * k), tone(c.g + (hi.y - c.g) * k), tone(c.b + (hi.z - c.b) * k));
  } else if (accent > 15.5) out.copy(pal[6]);
  else if (accent > 10.5) out.setRGB(...part);
  else if (accent > 2.5) out.copy(pal[Math.min(7, Math.floor(accent - 2.5))]).multiplyScalar(1 - 2 * Math.max(0, accent - Math.floor(accent + 0.5)));
  else if (accent > 0.5) out.copy(u.uAccent.value);
  else out.setRGB(...part);
  if (capeTone > 0.5) out.copy(u.uCapeTones.value[Math.min(3, Math.floor(capeTone - 0.5))]);
  return out;
}

/** Cut from diamond (materials.ts vGlow -1): by the item worn, or a gun's own paint code. */
const cutStone = (u: PlayerUniforms, accent: number, part: number): boolean => accent < -13.5 || (accent > 15.5 && u.uGem.value.y > 0.5) || (Math.abs(part - 1) < 0.5 && u.uGem.value.x > 0.5);

const attr = (g: THREE.BufferGeometry, name: string) => g.getAttribute(name) as THREE.BufferAttribute | undefined;
const _c = new THREE.Color();
const _eye = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _ap = new THREE.Vector3();

export type PlainStyle = "solid" | "ghost" | "silhouette";

/** One of the bunny's meshes (body, hat, back item, gun), posed on the CPU. */
class PlainPart {
  readonly mesh: THREE.Mesh;
  private source: THREE.BufferGeometry;
  private bind: Float32Array;
  /** Influences: vertex i's are first[i] .. first[i + 1]. */
  private first: Uint32Array;
  private bone: Uint16Array;
  private weight: Float32Array;
  private position: THREE.BufferAttribute;
  private colour: THREE.BufferAttribute;
  private coloured = "";
  private fitted = "";

  constructor(readonly from: THREE.SkinnedMesh, material: THREE.Material) {
    const g = (this.source = from.geometry), n = attr(g, "position")!.count;
    const si = attr(g, "skinIndex")!, sw = attr(g, "skinWeight")!;
    const bone: number[] = [], weight: number[] = [];
    this.first = new Uint32Array(n + 1);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > 0) bone.push(si.getComponent(i, k)), weight.push(w);
      }
      this.first[i + 1] = bone.length;
    }
    this.bone = Uint16Array.from(bone);
    this.weight = Float32Array.from(weight);
    this.bind = new Float32Array(n * 3);
    this.position = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.colour = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const own = new THREE.BufferGeometry();
    own.setAttribute("position", this.position);
    own.setAttribute("color", this.colour);
    // (Its own copy: disposing this geometry frees its index, and the source's may be shared by other bunnies.)
    if (g.index) own.setIndex(g.index.clone());
    own.setDrawRange(g.drawRange.start, g.drawRange.count);
    own.boundingSphere = from.boundingSphere?.clone() ?? new THREE.Sphere(new THREE.Vector3(0, 0, 45), 62);
    this.mesh = new THREE.Mesh(own, material);
    this.mesh.visible = false; // until its first pose
  }

  get stale(): boolean {
    return this.from.geometry !== this.source;
  }

  /** The head's fit to a hat (materials.ts: headwear 1 the hat, 2 its face; back items carry hat codes but no fit). */
  fit(u: PlayerUniforms): boolean {
    const s = [u.uHeadwearScale.value, u.uHeadwearFaceScale.value], o = [u.uHeadwearOffset.value, u.uHeadwearFaceOffset.value];
    const hw = attr(this.source, "headwear");
    const key = hw ? [...s, ...o].map((v) => `${v.x},${v.y},${v.z}`).join() : "-";
    if (key === this.fitted) return false;
    this.fitted = key;
    const p = attr(this.source, "position")!, back = attr(this.source, "backfx"), b = this.bind;
    for (let i = 0; i < p.count; i++) {
      const h = hw && !(back && back.getX(i) >= 0.5) ? hw.getX(i) : 0, f = h > 1.5 ? 1 : 0, fit = h > 0.5;
      b[i * 3] = p.getX(i) * (fit ? s[f].x : 1) + (fit ? o[f].x : 0);
      b[i * 3 + 1] = p.getY(i) * (fit ? s[f].y : 1) + (fit ? o[f].y : 0);
      b[i * 3 + 2] = p.getZ(i) * (fit ? s[f].z : 1) + (fit ? o[f].z : 0);
    }
    return true;
  }

  /** `key`: everything the colours depend on. The light is baked from above, in the bind pose. */
  paint(u: PlayerUniforms, style: PlainStyle, key: string): void {
    if (key === this.coloured) return;
    this.coloured = key;
    const g = this.source, part = attr(g, "partColor"), acc = attr(g, "accent"), nor = attr(g, "normal")!, back = attr(g, "backfx"), fin = attr(g, "finishUV");
    const ghost = u.uGhost.value, rgb: [number, number, number] = [1, 1, 1];
    for (let i = 0; i < nor.count; i++) {
      const accent = acc ? acc.getX(i) : 0, up = nor.getZ(i) * 0.5 + 0.5;
      if (part) (rgb[0] = part.getX(i)), (rgb[1] = part.getY(i)), (rgb[2] = part.getZ(i));
      plainColour(u, accent, rgb, back ? back.getW(i) : 0, _c);
      const glows = (accent > 1.5 && accent < 2.5) || (accent < -12.5 && accent > -13.5);
      // Diamond: facets by the way out, light and deep blue side by side.
      const F = fin ? fin.getZ(i) : 0, cloth = F - 8;
      if (cutStone(u, accent, F) || (u.uGarmPat.value.x > 6.5 && cloth > -0.5 && (cloth < 1.5 || (cloth > 2.5 && cloth < 4.5)))) {
        const h = Math.sin(Math.round(nor.getX(i) * 2.2) * 12.99 + Math.round(nor.getY(i) * 2.2) * 78.23 + Math.round(nor.getZ(i) * 2.2) * 37.72) * 43758.55, t = h - Math.floor(h);
        _c.setRGB(0.24 + 0.72 * t, 0.42 + 0.56 * t, 0.68 + 0.32 * t);
      }
      if (style === "silhouette") _c.setScalar(0.012 + 0.012 * up);
      else if (style === "ghost") {
        const lum = Math.sqrt(0.2126 * _c.r + 0.7152 * _c.g + 0.0722 * _c.b);
        _c.copy(ghost).multiplyScalar((0.35 + 0.8 * lum) * (0.65 + 0.6 * up) * (glows ? 1.6 : 1));
      } else if (glows) _c.multiplyScalar(1.6).addScalar(0.15);
      else _c.multiplyScalar(0.42 + 0.78 * up);
      this.colour.setXYZ(i, _c.r, _c.g, _c.b);
    }
    this.colour.needsUpdate = true;
  }

  pose(): void {
    const M = this.from.skeleton.boneMatrices!, b = this.bind, out = this.position.array as Float32Array, { first, bone, weight } = this;
    for (let i = 0, n = first.length - 1; i < n; i++) {
      const x = b[i * 3], y = b[i * 3 + 1], z = b[i * 3 + 2];
      let px = 0, py = 0, pz = 0;
      for (let k = first[i]; k < first[i + 1]; k++) {
        const m = bone[k] * 16, w = weight[k];
        px += w * (M[m] * x + M[m + 4] * y + M[m + 8] * z + M[m + 12]);
        py += w * (M[m + 1] * x + M[m + 5] * y + M[m + 9] * z + M[m + 13]);
        pz += w * (M[m + 2] * x + M[m + 6] * y + M[m + 10] * z + M[m + 14]);
      }
      out[i * 3] = px, out[i * 3 + 1] = py, out[i * 3 + 2] = pz;
    }
    this.position.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

export class PlainBody {
  readonly group = new THREE.Group();
  private parts: PlainPart[] = [];
  private material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });

  /** `now`: the bunny's meshes, style and draw order as they are, asked before every draw (a still one changes hat too). */
  constructor(parent: THREE.Object3D, private u: PlayerUniforms, now: () => { from: readonly THREE.SkinnedMesh[]; style: PlainStyle; order: number }) {
    this.material.forceSinglePass = true;
    const matrices = this.group.updateMatrixWorld;
    this.group.updateMatrixWorld = (force) => {
      const n = now();
      if (this.sync(n.from, n.style, n.order)) this.pose(true);
      matrices.call(this.group, force);
    };
    this.group.name = "plain-body";
    parent.add(this.group);
  }

  /** True when what it draws was made anew or moved in its bind pose, and so needs posing. */
  private sync(sources: readonly THREE.SkinnedMesh[], style: PlainStyle, order: number): boolean {
    const u = this.u;
    let fresh = false;
    if (this.parts.length !== sources.length || this.parts.some((p, i) => p.from !== sources[i] || p.stale)) {
      const old = this.parts;
      fresh = true;
      this.parts = sources.map((s) => old.find((p) => p.from === s && !p.stale) ?? new PlainPart(s, this.material));
      for (const p of old) if (!this.parts.includes(p)) p.dispose();
      for (const p of this.parts) {
        if (p.mesh.parent === this.group) continue;
        p.mesh.onBeforeRender = (_r, _s, camera) => this.fade(camera);
        this.group.add(p.mesh);
      }
    }
    if (this.material.transparent !== (style === "ghost")) {
      this.material.transparent = style === "ghost";
      this.material.needsUpdate = true;
    }
    const L = u.uMapLight.value;
    this.material.color.setRGB(1 + L.x, 1 + L.y, 1 + L.z);
    const key = `${style}|${this.colours(u)}`;
    for (const p of this.parts) {
      if (p.fit(u)) fresh = true;
      p.paint(u, style, key);
      p.mesh.renderOrder = order;
    }
    return fresh;
  }

  private seen = new Float64Array(64);
  private changes = 0;
  /** A number that is new whenever a colour is. (Asked every frame: no strings, no arrays.) */
  private colours(u: PlayerUniforms): number {
    let i = 0, same = true;
    const put = (v: number) => {
      if (this.seen[i] !== v) (this.seen[i] = v), (same = false);
      i++;
    };
    const colour = (c: THREE.Color) => (put(c.r), put(c.g), put(c.b));
    for (const c of u.uPalette.value) colour(c);
    for (const c of u.uCapeTones.value) colour(c);
    colour(u.uAccent.value), colour(u.uGhost.value), colour(u.uHairColor.value);
    const h = u.uHairHi.value;
    put(h.x), put(h.y), put(h.z), put(h.w);
    const d = u.uGem.value;
    put(d.x), put(d.y), put(u.uGarmPat.value.x);
    return same && this.changes ? this.changes : ++this.changes;
  }

  private waited = 0;
  /** From the skeletons' matrices as they are now; on a slow phone, every second frame (`now`: whatever the turn). */
  pose(now = false): void {
    if (!now && ++this.waited < ghostPose.frames) return;
    this.waited = 0;
    for (let o: THREE.Object3D | null = this.group; o; o = o.parent) if (!o.visible) return;
    for (const p of this.parts) {
      p.mesh.visible = p.from.visible;
      if (p.from.visible) p.pose();
    }
  }

  /** Out of the way as the camera closes in, like the real one (materials.ts nearFade). A solid body goes at half. */
  private fade(camera: THREE.Camera): void {
    const u = this.u, { x: near, y: far } = u.uNearFade.value, m = this.material;
    let k = 1;
    if (far > near) {
      const a = u.uAxisA.value;
      _ab.copy(u.uAxisB.value).sub(a);
      camera.getWorldPosition(_eye);
      const h = Math.min(1, Math.max(0, _ap.copy(_eye).sub(a).dot(_ab) / Math.max(_ab.lengthSq(), 1e-3)));
      k = THREE.MathUtils.smoothstep(_eye.distanceTo(_ab.multiplyScalar(h).add(a)), near, far);
    }
    m.opacity = m.transparent ? Math.min(1, u.uOpacity.value * 0.5) * k : 1;
    m.colorWrite = m.depthWrite = m.transparent ? k > 0.02 : k > 0.5;
  }

  dispose(): void {
    for (const p of this.parts) p.dispose();
    this.parts = [];
    this.material.dispose();
    this.group.removeFromParent();
  }
}
