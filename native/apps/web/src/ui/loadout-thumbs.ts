// How the Loadout's tile thumbnails are drawn: the stage's GL set-up, the thumbnail cameras and framing, the three
// drawings (a knife in its finish, the fist in a pair of gloves, an item's unlock-card model) and the readback into a 2D
// canvas. The stage (ui/loadout-stage.ts) runs them: it decides when, with what, and keeps the hero.
//
// Kept apart from the stage on purpose: thumbnails are stored across releases under a hash of the code that draws them
// (build/thumb-look.ts, src/ui/thumb-key.ts), and this module is that code's stage part. Everything here that changes a
// thumbnail's pixels changes the hash; an edit to the stage's hero (sway, drag, the Live / Still switch, scheduling)
// leaves every stored thumbnail in place. So: anything that affects how a thumbnail looks belongs in this file, not in
// the stage.

import * as THREE from "three";
import type { Viewmodel, ViewmodelInput } from "../viewmodel/viewmodel";
import type { KnifeShowcase } from "../viewmodel/knives/showcase";
import { knifeById, type KnifeDef } from "../viewmodel/knives/index";
import { carrot } from "../viewmodel/knives/carrot";
import { specOf } from "../viewmodel/finishes/shader";
import { ensureViewmodelLayout } from "../viewmodel/finishes/layout";
import { vmRig } from "../viewmodel/rig";
import { hiltSkin, type CosmeticLoadout } from "../loadout";
import { HERO, type PreviewSpec } from "../notify/item-preview";
import type { ItemScene } from "../notify/item3d-scenes";

/** Thumbnail size in device pixels (16:10). */
export const THUMB_W = 384;
export const THUMB_H = 240;

/** The stage's WebGL context (it draws the thumbnails too): antialiased, transparent where nothing is drawn. */
export const STAGE_GL = { antialias: true, alpha: true, powerPreference: "high-performance" } as const;
export const STAGE_CLEAR = { color: 0x000000, alpha: 0 } as const;

/** The knife thumbnails' camera (a narrow lens: close to an orthographic product shot). */
export const thumbCamera = (): THREE.PerspectiveCamera => new THREE.PerspectiveCamera(18, THUMB_W / THUMB_H, 0.5, 600);
/** The item thumbnails' camera. */
export const itemCamera = (): THREE.PerspectiveCamera => new THREE.PerspectiveCamera(24, THUMB_W / THUMB_H, 0.05, 4000);
/** The first-person world camera (the hero's and the glove thumbnails'). */
export const worldCamera = (): THREE.PerspectiveCamera => new THREE.PerspectiveCamera(74, 16 / 9, 1, 1000);

export const NO_ATTACK = { primary: false, secondary: false };
export const still = (yaw: number, pitch: number): ViewmodelInput => ({ velocity: [0, 0, 0], grounded: true, viewOffsetZ: 64, sidemove: 0, yaw, pitch, landed: 0 });
export const knifeOf = (id: string | null | undefined): KnifeDef => knifeById(id) ?? carrot;
export const vmKnife = (k: KnifeDef): KnifeDef | null => (k.id === "carrot" ? null : k);

/** The always-idle viewmodel the glove thumbnails are drawn with (and the hero framed by): never a glow. */
export function idleProbe(probe: Viewmodel): Viewmodel {
  probe.glowOverride = null; // tile thumbnails: the item, never a glow
  probe.seek("idle", 0);
  return probe;
}

export type Rect = [number, number, number, number];

/**
 * Sample vertices per geometry: the blade (finishUV PART.blade), the rest of the knife (guard, grip, pommel: parts 2-3)
 * and the right glove (vertices that follow the right hand or its fingers).
 */
interface Samples {
  blade: number[];
  knife: number[];
  hand: number[];
}
// (By the vertices: a mesh less the parts Wireframe draws as lines has the same ones, viewmodel/chase/wire.ts.)
const samples = new WeakMap<object, Samples>();
export function sampleOf(g: THREE.BufferGeometry): Samples {
  const vertices = g.getAttribute("position");
  let s = samples.get(vertices);
  if (s) return s;
  ensureViewmodelLayout(g);
  const r = vmRig();
  const right = new Set(r.names.map((n, i) => (/Right_(Hand|Index|Middle|Ring|Pinky|Thumb)|R_wrist/.test(n) ? i : -1)).filter((i) => i >= 0));
  const F = g.getAttribute("finishUV");
  const SI = g.getAttribute("skinIndex");
  s = { blade: [], knife: [], hand: [] };
  for (let i = 0; i < F.count; i += 2) {
    const part = F.getZ(i);
    if (part > 0.5 && part < 1.5) s.blade.push(i);
    else if (part > 1.5 && part < 3.5) s.knife.push(i);
    else if (right.has(SI.getX(i))) s.hand.push(i);
  }
  samples.set(vertices, s);
  return s;
}

/** Knife-local -> world for a knife lying across the screen: tip to the right, flat face to the camera. */
export function knifeBasis(): THREE.Quaternion {
  // Knife-local x (through the blade) -> +z (toward the camera), z (toward the tip) -> +x, y (across) -> z × x = -y.
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0));
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/** Grows bounds by fractions of their width / height. */
export function pad(b: Rect, px: number, py: number): Rect {
  const w = b[2] - b[0], h = b[3] - b[1];
  return [b[0] - w * px, b[1] - h * py, b[2] + w * px, b[3] + h * py];
}

/**
 * Bounds (fractions of the 16:9 screen) -> a crop with the viewport's aspect that holds them with their centre at
 * `anchor` (fractions of the viewport; the hero keeps the bottom left for its caption), at least `minH` of the screen
 * tall (so a small knife isn't blown up past what the hands look like in game).
 */
export function fit(b: Rect, aspect: number, minH: number, anchor: [number, number] = [0.5, 0.5]): Rect {
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  const [ax, ay] = anchor;
  // In screen units (16 x 9) so the aspect comparison is honest.
  let wu = Math.max((cx - b[0]) / ax, (b[2] - cx) / (1 - ax)) * 16;
  let hu = Math.max((cy - b[1]) / ay, (b[3] - cy) / (1 - ay), minH) * 9;
  if (wu / hu > aspect) hu = wu / aspect;
  else wu = hu * aspect;
  const fw = wu / 16, fh = hu / 9;
  return [cx - fw * ax, cy - fh * ay, cx - fw * ax + fw, cy - fh * ay + fh];
}

/**
 * Screen bounds (fractions of the virtual 16:9 screen) of a viewmodel's blade, the rest of its knife, its right hand,
 * and the charm hanging from the knife when one is worn (a box round its centre the size it is drawn at, `charmSize`).
 */
export function measure(r: THREE.WebGLRenderer, vm: Viewmodel, world: THREE.PerspectiveCamera, charmSize: number | null | undefined): { blade: Rect | null; knife: Rect | null; hand: Rect | null; charm: Rect | null } {
  const cam = vm.camera;
  cam.clearViewOffset();
  world.aspect = 16 / 9;
  world.updateProjectionMatrix();
  // One render (into a single scissored pixel) updates the viewmodel's matrices and camera for the projection.
  const scissor = r.getScissorTest();
  const sc = new THREE.Vector4(), vp = new THREE.Vector4();
  r.getScissor(sc);
  r.getViewport(vp);
  r.setScissorTest(true);
  r.setScissor(0, 0, 1, 1);
  vm.render(r, world);
  r.setScissor(sc);
  r.setScissorTest(scissor);
  r.setViewport(vp);
  const mesh = vm.mesh;
  const g = mesh.geometry;
  const s = sampleOf(g);
  const P = g.getAttribute("position"), SI = g.getAttribute("skinIndex");
  const bm = mesh.skeleton.boneMatrices!;
  const M = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const bounds = (idx: number[]): Rect | null => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of idx) {
      M.fromArray(bm, SI.getX(i) * 16);
      v.fromBufferAttribute(P, i).applyMatrix4(M).applyMatrix4(mesh.matrixWorld).project(cam);
      if (v.z > 1) continue;
      const fx = (v.x + 1) / 2, fy = (1 - v.y) / 2;
      x0 = Math.min(x0, fx), x1 = Math.max(x1, fx), y0 = Math.min(y0, fy), y1 = Math.max(y1, fy);
    }
    return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
  };
  // The charm (viewmodel/charms): its centre is kept in the eye's frame; conv takes that frame to the camera's.
  let charm: Rect | null = null;
  const inner = vm as unknown as { charm: { worn: boolean; rig: { centre: [number, number, number] } }; conv: THREE.Matrix4 };
  if (inner.charm.worn) {
    v.set(...inner.charm.rig.centre).applyMatrix4(inner.conv).applyMatrix4(cam.matrixWorld).project(cam);
    const fx = (v.x + 1) / 2, fy = (1 - v.y) / 2;
    // (About 110 px tall on a 1080p screen at size 100: the charms' own measure.)
    const ry = 0.06 * ((charmSize ?? 100) / 100), rx = (ry * 9) / 16;
    if (v.z <= 1 && Number.isFinite(fx) && Number.isFinite(fy)) charm = [fx - rx, fy - ry, fx + rx, fy + ry];
  }
  return { blade: bounds(s.blade), knife: bounds(s.knife), hand: bounds(s.hand), charm };
}

/** Points the viewmodel camera at `rect` (fractions of the virtual 16:9 screen) for a w x h viewport. */
export function crop(vm: Viewmodel, rect: Rect, w: number, h: number): void {
  const fw = w / (rect[2] - rect[0]);
  const fh = h / (rect[3] - rect[1]);
  vm.camera.setViewOffset(fw, fh, rect[0] * fw, rect[1] * fh, w, h);
}

/** A thumbnail's size (device pixels) on a bw x bh stage canvas: full size when the hero's canvas has room. */
export function thumbSize(bw: number, bh: number): { tw: number; th: number } {
  const k = Math.min(1, bw / THUMB_W, bh / THUMB_H);
  return { tw: Math.floor(THUMB_W * k), th: Math.floor(THUMB_H * k) };
}

/**
 * A thumbnail's corner of the stage canvas (bw x bh device pixels): scissored, viewport set, cleared. Full size when the
 * hero's canvas has room (it nearly always does), else as big as it allows. Returns its size in device pixels.
 */
export function beginThumb(r: THREE.WebGLRenderer, bw: number, bh: number): { tw: number; th: number } {
  const pr = r.getPixelRatio();
  const { tw, th } = thumbSize(bw, bh);
  r.setScissorTest(true);
  r.setViewport(0, 0, tw / pr, th / pr);
  r.setScissor(0, 0, tw / pr, th / pr);
  r.clear();
  return { tw, th };
}

/** Back to the whole canvas after a thumbnail. */
export function endThumb(r: THREE.WebGLRenderer, bw: number, bh: number): void {
  const pr = r.getPixelRatio();
  r.setScissorTest(false);
  r.setViewport(0, 0, bw / pr, bh / pr);
}

/** The knife alone, tip up and to the right, its face turned a little to the light (`focus` "hilt": framed on its hilt). */
export function drawKnifeThumb(r: THREE.WebGLRenderer, s: KnifeShowcase, scene: THREE.Scene, cam: THREE.PerspectiveCamera, id: string, l: CosmeticLoadout, focus?: "hilt"): void {
  s.setKnife(knifeOf(id));
  s.setFinish(specOf(l));
  s.setHilt(hiltSkin(l.hilt));
  const q = knifeBasis().premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.38, 0.56, "YXZ")));
  s.root.quaternion.copy(q);
  // Fit the knife as turned to the 16:10 frame (a narrow lens: close to an orthographic product shot).
  const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const hb = focus === "hilt" ? s.hiltAt(q) : null;
  if (hb) {
    // The hilt fills most of the tile, a little of the blade showing past the guard.
    const d = Math.max(hb.e.y / tv, hb.e.x / (tv * cam.aspect)) * 1.35 + hb.e.z;
    cam.position.set(hb.c.x, hb.c.y, hb.c.z + d);
    cam.lookAt(hb.c);
  } else {
    const e = s.extentAt(q);
    const d = Math.max(e.y / tv, e.x / (tv * cam.aspect)) * 1.1 + e.z;
    cam.position.set(0, 0, d);
    cam.lookAt(0, 0, 0);
  }
  cam.updateProjectionMatrix();
  r.render(scene, cam);
}

/** A colourway / ghost / trail / hat as the unlock card shows it, at its hero angle. */
export function drawItemThumb(r: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera, s: ItemScene, spec: PreviewSpec): void {
  const h = HERO[spec.kind];
  s.pivot.quaternion.setFromEuler(new THREE.Euler(h.tilt, h.yaw, 0, "XYZ"));
  s.pivot.scale.setScalar(1);
  s.pivot.position.set(0, 0, 0);
  const fov = THREE.MathUtils.degToRad(cam.fov / 2);
  // A tile is wider than the card's square: the standing bunny can come closer.
  const fill = spec.kind === "bunny" || spec.kind === "ghost" ? 1.3 : spec.kind === "trail" ? 1.7 : spec.kind === "gun" ? 1.4 : spec.kind === "hop" ? 1.05 : h.fill;
  cam.position.set(0, 0, (s.radius / Math.sin(fov)) * (0.98 / fill));
  cam.lookAt(0, 0, 0);
  cam.near = cam.position.z * 0.05;
  cam.far = cam.position.z * 3;
  cam.updateProjectionMatrix();
  s.frame?.(1 / 60, cam, 1);
  r.render(s.scene, cam);
}

/** Your right fist in the gloves (holding your knife), as it sits on screen, cropped close. */
export function drawGloveThumb(r: THREE.WebGLRenderer, p: Viewmodel, world: THREE.PerspectiveCamera, l: CosmeticLoadout, w: number, h: number): void {
  p.setKnife(vmKnife(knifeOf(l.knife)));
  p.setLoadout(l);
  p.update(0, still(0, 0), NO_ATTACK);
  const b = measure(r, p, world, l.charmSize).hand;
  r.clear();
  if (!b) return;
  const rect = fit(pad(b, 0.18, 0.18), THUMB_W / THUMB_H, 0.2);
  crop(p, rect, w, h);
  p.render(r, world);
}

/**
 * A thumbnail read back from the stage's drawing buffer (GL rows bottom up, premultiplied) into a 2D canvas (top down,
 * unpremultiplied): unpremultiplying here and premultiplying in putImageData is exact.
 */
export function putReadback(out: HTMLCanvasElement, px: Uint8Array, w: number, h: number): void {
  const img = new ImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    let i = (h - 1 - y) * w * 4, o = y * w * 4;
    for (let x = 0; x < w; x++, i += 4, o += 4) {
      const a = px[i + 3];
      if (a === 255) (d[o] = px[i]), (d[o + 1] = px[i + 1]), (d[o + 2] = px[i + 2]);
      else if (a > 0) {
        const k = 255 / a;
        d[o] = Math.min(255, Math.round(px[i] * k));
        d[o + 1] = Math.min(255, Math.round(px[i + 1] * k));
        d[o + 2] = Math.min(255, Math.round(px[i + 2] * k));
      }
      d[o + 3] = a;
    }
  }
  out.getContext("2d", { willReadFrequently: true })!.putImageData(img, 0, 0);
}

/** Without WebGL 2 (no async readback): the thumbnail copied straight off the stage canvas. */
export function copyThumb(out: HTMLCanvasElement, canvas: HTMLCanvasElement, tw: number, th: number): void {
  out.getContext("2d", { willReadFrequently: true })!.drawImage(canvas, 0, canvas.height - th, tw, th, 0, 0, tw, th);
}
