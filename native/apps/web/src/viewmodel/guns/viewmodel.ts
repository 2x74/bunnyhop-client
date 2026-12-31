// First-person gun viewmodel: the bunny's gloved hands holding a map-given gun in a two-hand CS-style hold, drawn like
// the knife viewmodel (viewmodel/viewmodel.ts): its own scene and camera after the world with the depth cleared, the
// player's viewmodel FOV / offsets / hand, the same bob and sway (the knife viewmodel's feel matrix, which keeps running
// while a gun is out), the colourway and the equipped gloves. One SkinnedMesh (hands + gun, guns/rig.ts), one draw call,
// plus the pooled muzzle flash and shells (guns/fx.ts). The pose itself is guns/pose.ts (no DOM: the audits use it).
//
// Presentation only: guns/presenter.ts drives it from the core's weapon reports.

import * as THREE from "three";
import { RobeSleeves } from "../robe-sleeves";
import { playerUniforms, type PlayerUniforms } from "../../player/materials";
import { setViewmodelOutfit, setViewmodelSleeve } from "../outfit";
import { getLoadout, getOutfit, onLoadout, onOutfit } from "../../player/cosmetics";
import { gloveStyle, type CosmeticLoadout, type GloveStyleId } from "../../loadout";
import { applyLoadoutUniforms, NO_LOOK, realBlocks, sameLook, type MaterialLook } from "../finishes/shader";
import { prefs, verticalFov } from "../../ui/settings";
import type { Cue, GunAnimator } from "./anim";
import { prewarmGunHolds } from "./hold";
import { clampFeel, GunPoser } from "./pose";
import { gunGeometry, gunRig } from "./rig";
import { GunFx } from "./fx";
import { gunById } from "./index";
import { gunMaterial } from "./material";
import { camoParts } from "./alone";
import { camoIsMetal, camoNeedsEdges, camoStyle } from "../../camo";
import { setMetalMarks } from "../metals/glsl";
import { ensureGunEdges } from "../chase/edges";
import { WireShell, wireNeeds, wireParts } from "../chase/wire";
import { BlockShell, fpGunBlocks, noBlocks } from "../chase/blocks";
import { fpGunStones, noStones, StoneShell } from "../chase/stones";
import { Yield } from "../chase/clearance";
import { isReady, prepare, prepareModels, type ChasePart } from "../chase/prepared";
import { concat } from "../../player/bunny/rig";
import { GunMotion, type GunMotionInput } from "./motion";
import type { GunDef, GunPart } from "./types";

class DirectSkeleton extends THREE.Skeleton {
  constructor(n: number) {
    super(Array.from({ length: n }, () => new THREE.Bone()), Array.from({ length: n }, () => new THREE.Matrix4()));
  }
  override update(): void {
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

export interface GunViewmodelOptions {
  /** Look (gloves, colourway) of this loadout instead of the equipped one (dev lab). */
  loadout?: CosmeticLoadout;
  /**
   * Materials kept per look and camo instead of disposed on a change (the Loadout's Gun camo stage, ui/camo-stage.ts):
   * a disposed material releases its program, and hovering back to a camo linked it again.
   */
  keepMaterials?: boolean;
}

export class GunViewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(41, 1, 0.75, 400);
  readonly uniforms: PlayerUniforms = playerUniforms();
  readonly mesh: THREE.SkinnedMesh;
  readonly poser = new GunPoser();
  /** Muzzle flash + shells (created at the first render or shot). */
  private fxImpl: GunFx | null = null;
  /** Sounds of this viewmodel's actions (presenter: guns/sounds.ts gunSound); null = silent (previews). */
  onSound: ((kind: "fire" | "silenced" | "dry" | Cue, gain: number, rate?: number) => void) | null = null;
  /** Perf: ms spent in the last update. */
  lastUpdateMs = 0;
  /** Animation time scale (dev / screenshots: 0 freezes). */
  timeScale = 1;
  /** Dev: hide one arm (its bones collapse) to look at the other's grip, or both ("RL": the gun alone, model sheets). */
  debugHide: "R" | "L" | "RL" | null = null;

  private root = new THREE.Group();
  /** The Robe's sleeves over the arms while it is worn (../robe-sleeves.ts): nothing otherwise. */
  private robe!: RobeSleeves;
  private skeleton: DirectSkeleton;
  private wire!: WireShell;
  /** The 3D camo's blocks (../chase/blocks.ts). */
  readonly blocks!: BlockShell;
  /** Diamond's stones (../chase/stones.ts). */
  private stones!: StoneShell;
  /** ... and what they give way to: a hand on the slide, a magazine coming out (chase/clearance.ts). */
  private give = new Yield(this.poser);
  private rig = gunRig();
  private S: Float32Array;
  private loadout: CosmeticLoadout;
  private glove: GloveStyleId = "knit";
  private look: MaterialLook = NO_LOOK;
  /** The gun camo in the material (camo.ts id; null = none). */
  private camo: string | null = null;
  /** Cubes with its real blocks (finishes/shader.ts realBlocks), not its flat version. */
  private boxes = false;
  /** Potato graphics: the gun material without its shading (guns/material.ts GUN_CHEAP). */
  private cheap = false;
  private visible = true;
  private unsub: (() => void)[] = [];
  private conv = new THREE.Matrix4();
  private m4 = new THREE.Matrix4();
  /** Camera space <- viewmodel root (offset, feel, hand mirror): where fx spawn. */
  readonly camRel = new THREE.Matrix4();
  private V = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
  /** The knife viewmodel's feel (clamped for a gun), before the gun's own (guns/motion.ts). */
  private Vf = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
  /** The gun's own feel: idle drift, the response to speed, jumps, landings and strafes. */
  readonly motion = new GunMotion();
  private piv = new Float32Array(3);
  private flashPos = new THREE.Vector3();
  private soft = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** The viewmodel FOV kick of the last shot (fraction of the FOV): a 30 ms punch, a quick ease back. */
  private fovKick(): number {
    const t = this.anim.sinceShot;
    if (t > 0.4 || !this.def) return 0;
    const c = this.def.cls;
    const a = (c === "shotgun" || c === "sniper" ? 0.035 : c === "smg" || c === "rifle" ? 0.012 : 0.022) * (this.soft ? 0.45 : 1);
    return a * (t < 0.03 ? t / 0.03 : Math.exp(-(t - 0.03) * 12));
  }
  private hidden: Set<number> | null = null;
  /** Materials by look and camo (keepMaterials), or null. */
  private kept: Map<string, THREE.ShaderMaterial> | null = null;
  /** The M3 ejects its shell when the pump comes back. */
  private lastPump = 0;

  constructor(o: GunViewmodelOptions = {}) {
    const r = this.rig;
    this.S = new Float32Array(r.count * 12);
    this.skeleton = new DirectSkeleton(r.count);
    this.loadout = o.loadout ?? getLoadout();
    this.glove = gloveStyle(this.loadout.glove).style;
    this.cheap = prefs.get().graphics.potato;
    if (o.keepMaterials) this.kept = new Map();
    this.mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), gunMaterial(this.uniforms, NO_LOOK, { cheap: this.cheap, flash: true }));
    this.camo = null;
    this.mesh.bindMode = THREE.DetachedBindMode;
    this.mesh.bind(this.skeleton, new THREE.Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.name = "gun-viewmodel";
    this.mesh.visible = false;
    this.root.add(this.mesh);
    this.robe = new RobeSleeves(this.root, this.skeleton, this.uniforms);
    this.wire = new WireShell(this.root, this.skeleton, "gun");
    this.blocks = new BlockShell(this.root, this.skeleton, this.uniforms, "gun", this.give);
    this.stones = new StoneShell(this.root, this.skeleton, this.uniforms);
    this.root.matrixAutoUpdate = false;
    this.scene.add(this.root);
    // Source viewmodel space (x forward, y left, z up) -> three camera space (-z forward, x right, y up).
    this.conv.set(0, -1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, 0, 0, 0, 1);
    this.poser.anim.onCue = (c, g) => this.onSound?.(c, g);
    this.applyColours(getOutfit());
    this.refreshLook();
    if (!o.loadout) {
      this.unsub.push(onLoadout((l) => this.setLoadout(l)));
      this.unsub.push(onOutfit((id) => this.applyColours(id)));
    }
  }

  get anim(): GunAnimator {
    return this.poser.anim;
  }

  get def(): GunDef | null {
    return this.poser.def;
  }

  /** The colourway on the hands (yours unless constructed with a `loadout`; the replay viewer sets the runner's). */
  setOutfit(id: string | null | undefined): void {
    this.applyColours(id);
  }

  private applyColours(id: string | null | undefined): void {
    setViewmodelOutfit(this.uniforms, id);
    setViewmodelSleeve(this.uniforms, this.loadout?.worn);
    this.robe.tones();
  }

  /**
   * Gloves (and colourway accents) and the gun camo of a loadout; guns take no knife finish (the knife's finish stays on
   * the knife).
   */
  setLoadout(l: CosmeticLoadout): void {
    this.loadout = l;
    const g = gloveStyle(l.glove).style;
    if (g !== this.glove) {
      this.glove = g;
      if (this.def) this.setGun(this.def, true);
    }
    this.refreshLook();
  }

  /**
   * The mesh to draw: hands and gun, less what Wireframe draws as lines (chase/wire.ts). What RGB, Wireframe and Cubes
   * need of the gun is made once, in the prebuild worker (chase/prepared.ts), only while they are worn; until it is
   * there the gun shows without: dark, plain, flat, one crystal.
   */
  private dress(): void {
    this.dressing = null;
    if (!this.def) return;
    const g = gunGeometry(this.def, this.glove), s = camoStyle(this.camo), on = wireParts(this.loadout, "gun", s?.kind === "wire");
    const wait = prepare(g, this.needs(on));
    if (wait) {
      const now = (this.dressing = {});
      void wait.then(() => this.dressing === now && this.dress());
    }
    if (camoNeedsEdges(s) && isReady(g, "edges")) ensureGunEdges(g);
    // (A cast metal reflects the scene on the composer looks, like the knives' hardware.)
    this.uniforms.uCosEnv.want = camoIsMetal(s);
    if (camoIsMetal(s)) setMetalMarks(this.uniforms, this.def.id);
    this.mesh.geometry = this.wire.dress(g, on);
    const gems = this.boxes && s?.kind === "diamond", boxes = this.boxes && !gems;
    const stand = boxes && isReady(g, "blocks") && isReady(g, "hands");
    this.blocks.dress(stand ? fpGunBlocks(this.def, this.glove, g) : boxes ? noBlocks() : null);
    // (Diamond: cut from one crystal until its stones are there.)
    const set = gems && isReady(g, "stones");
    this.stones.dress(set ? fpGunStones(this.def, this.glove, g) : gems ? noStones() : null);
    this.uniforms.uGemWait.value = set ? 0 : 1;
    if (stand) this.give.set(this.def, this.glove, g);
  }
  /** The parts still being made that the gun in hand waits for (null: none, or nobody waits any more). */
  private dressing: object | null = null;
  /** What the look worn needs of a gun beyond its mesh. */
  private needs(on = wireParts(this.loadout, "gun", camoStyle(this.camo)?.kind === "wire")): ChasePart[] {
    return [...new Set([...camoParts(this.camo, this.boxes, true), ...wireNeeds(on)])];
  }
  /** Whether the gun in hand has all its look draws (the Loadout's stage waits for it). */
  get dressed(): boolean {
    return !this.dressing;
  }
  /** An export starts (nothing waits for the worker then): what the gun still lacks is made here and now. */
  finishDress(): void {
    if (this.dressing) this.dress();
  }
  /** Has what a gun draws in these hands with this loadout's camo made ahead (the Loadout's stage). */
  prepare(def: GunDef, l: CosmeticLoadout): void {
    const parts = [...new Set([...camoParts(l.camo, !this.cheap && realBlocks(), true), ...wireNeeds(wireParts(l, "gun", camoStyle(l.camo)?.kind === "wire"))])];
    if (parts.length) void prepareModels([{ model: `fpgun:${def.id}|${gloveStyle(l.glove).style}`, parts }]);
  }
  /** The guns that may come out next (readyFor), and the parts asked for them: again when the gloves or the camo change. */
  private ahead: readonly GunDef[] = [];
  /** The map's guns, and the two a key hands you on any map: what their look draws is made before they are out. */
  readyFor(map: readonly GunDef[]): void {
    this.ahead = [...new Set([...map, ...["usp", "glock"].flatMap((id) => gunById(id) ?? [])])];
    this.prepareAhead();
  }
  private prepareAhead(): void {
    const parts = this.needs();
    if (parts.length && this.ahead.length) void prepareModels(this.ahead.map((d) => ({ model: `fpgun:${d.id}|${this.glove}`, parts })));
  }

  private refreshLook(force = false): void {
    setViewmodelSleeve(this.uniforms, this.loadout.worn);
    // The first-person detail shading (finishes/detail.ts) on the gloves, as on the knife viewmodel.
    const look = applyLoadoutUniforms(this.uniforms, { ...this.loadout, finish: "fin-garden", hilt: undefined }, undefined, true);
    const camo = camoStyle(this.loadout.camo) ? this.loadout.camo! : null;
    const boxes = ["relief", "diamond"].includes(camoStyle(camo)?.kind ?? "") && !this.cheap && realBlocks();
    const same = sameLook(look, this.look) && camo === this.camo && boxes === this.boxes;
    this.look = look;
    this.camo = camo;
    this.boxes = boxes;
    // (Before the return: gloves and sleeves may turn to lines with the look unchanged.)
    this.dress();
    this.prepareAhead();
    if (same && !force) return;
    const make = () => gunMaterial(this.uniforms, look, { cheap: this.cheap, flash: true, camo: camoStyle(camo), blocks: boxes });
    if (!this.kept) {
      (this.mesh.material as THREE.Material).dispose();
      this.mesh.material = make();
      return;
    }
    const key = `${JSON.stringify(look)}|${camo}|${boxes}`;
    let m = this.kept.get(key);
    if (!m) this.kept.set(key, (m = make()));
    // (The constructor's material isn't one of them.)
    const old = this.mesh.material as THREE.ShaderMaterial;
    if (![...this.kept.values()].includes(old)) old.dispose();
    this.mesh.material = m;
  }

  /** The gun in hand (null hides the viewmodel). Builds / solves on first use per gun + glove (cached). */
  setGun(def: GunDef | null, force = false): void {
    if (def === this.def && !force) return;
    this.mesh.visible = !!def;
    this.poser.setGun(def, this.glove, force);
    if (!def) return;
    this.dress();
    this.fxImpl?.setGun(def);
  }

  /** Solves these guns' holds in the current gloves when the browser is idle (switching never solves on the spot). */
  prewarm(defs: readonly GunDef[]): void {
    prewarmGunHolds(defs, this.glove);
    // The geometries too (hands + gun, with the baked AO: tens of ms each), one per idle callback.
    const queue = [...defs];
    const g = globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const idle: (cb: () => void) => void = typeof g.requestIdleCallback === "function" ? (cb) => g.requestIdleCallback!(cb, { timeout: 3000 }) : (cb) => setTimeout(cb, 80);
    const step = () => {
      const d = queue.shift();
      if (!d) return;
      gunGeometry(d, this.glove);
      idle(step);
    };
    idle(step);
  }

  // -------------------------------------------------------------------------------------------
  // Actions (presenter / harness)

  draw(): void {
    if (this.def) this.poser.draw();
  }

  /** A shot; `silenced`: through the silencer (the core's attack mode 2): a small puff at its tip, the quiet shot. */
  fire(silenced = false): void {
    const def = this.def;
    if (!def) return;
    const quiet = silenced && !!def.silencer;
    this.anim.fire();
    if (typeof document !== "undefined") this.fx.shot(def.timing.pump ? 0 : 1, quiet);
    this.onSound?.(quiet ? "silenced" : "fire", 1);
  }

  /**
   * The silencer goes on / off over `dur` seconds (the core's lock-out), `at` seconds in (a restart / seek into it);
   * guns without one only keep the state.
   */
  silencer(on: boolean, dur: number, at = 0): void {
    this.anim.silencer(on, dur, at);
  }

  /** Back to the start of the seeded variation (recoil, flash, shells): a restart, a replay seek, an export's start. */
  reseed(): void {
    this.anim.reseed();
    this.fxImpl?.rng.seed();
  }

  /**
   * A complete presentation reset (a replay seek, an export's start): the clip, recoil, follow-through and their clocks
   * (anim settle), the movement feel and its clock and contact history, effects in flight, the seeded variation. Two
   * exports of the same replay then draw the same frames whatever was watched before.
   */
  resetPresentation(): void {
    if (this.def) this.anim.settle();
    else this.anim.reseed();
    this.motion.reset();
    this.fxImpl?.clear();
    this.lastPump = 0;
  }

  /** The silencer's state with no animation (a draw, a restart): shown on the gun or not. */
  setSilenced(on: boolean): void {
    this.anim.silenced = on;
  }

  dryFire(): void {
    this.anim.dryFire();
    this.onSound?.("dry", 1);
  }

  reload(dur: number, empty = false): void {
    this.anim.reload(dur, empty);
  }

  inspect(): void {
    this.anim.inspect();
  }

  /** Muzzle flash + shells (created on first use). */
  get fx(): GunFx {
    if (!this.fxImpl) {
      this.fxImpl = new GunFx(this.scene, this.root);
      // A case landing: "caseMetal" (brass: very bright, so a little slower and quiet) or "caseShell" (a hull).
      // guns/sounds.ts maps them (gun_case_metal / gun_case_shell); nothing plays until it does.
      this.fxImpl.onBounce = (hull) => (hull ? this.onSound?.("caseShell", 0.55) : this.onSound?.("caseMetal", 0.4, 0.85 + this.fxImpl!.rng.next() * 0.08));
      if (this.def) this.fxImpl.setGun(this.def);
    }
    return this.fxImpl;
  }

  // -------------------------------------------------------------------------------------------
  // Per frame

  /**
   * Advances the animation and poses the bones. `feel`: the knife viewmodel's bob / sway matrix (3x4), or null;
   * `input`: the player's movement for the gun's own feel (null: idle drift only).
   */
  update(dt: number, feel: ArrayLike<number> | null = null, input: GunMotionInput | null = null): void {
    const t0 = performance.now();
    dt = Math.min(0.1, Math.max(0, dt)) * this.timeScale;
    if (feel) clampFeel(feel, this.Vf);
    const def = this.def;
    if (!def) return;
    this.poser.update(dt);
    // The gun's own feel about its right grip (where it is now, viewmodel space), on top of the knife's.
    const vp = prefs.get().viewmodel;
    this.motion.bob = vp.bob;
    this.motion.sway = vp.sway;
    const W = this.poser.bonesW, o = this.poser.partIndex("Gun") * 12, g = def.right.o;
    this.piv[0] = W[o] * g[0] + W[o + 1] * g[1] + W[o + 2] * g[2] + W[o + 3];
    this.piv[1] = W[o + 4] * g[0] + W[o + 5] * g[1] + W[o + 6] * g[2] + W[o + 7];
    this.piv[2] = W[o + 8] * g[0] + W[o + 9] * g[1] + W[o + 10] * g[2] + W[o + 11];
    this.motion.update(dt, def, input, this.piv);
    if (this.robe.worn && input) this.robe.update(dt, input, Math.min(1.5, vp.sway) * (this.soft ? 0.45 : 1), vp.hand === "left");
    if (this.fxImpl) this.fxImpl.grounded = input ? input.grounded : true;
    concat(this.Vf, 0, this.motion.M, 0, this.V, 0);
    this.skin();
    this.stones.tick(dt, input?.landed);
    if (this.boxes) this.give.update();
    this.fxImpl?.update(dt);
    const pump = this.anim.pose.pump;
    if (def.timing.pump && this.lastPump < 1.8 && pump >= 1.8 && this.anim.clip === "pump" && this.fxImpl) this.fxImpl.eject();
    this.lastPump = pump;
    this.lastUpdateMs = performance.now() - t0;
  }

  /** Bone index of a gun part (bonesW offsets are index * 12). */
  partIndex(part: GunPart): number {
    return this.poser.partIndex(part);
  }

  /** Posed bone matrices (Source viewmodel space, 3x4 per bone). */
  get bonesW(): Float32Array {
    return this.poser.bonesW;
  }

  pointOn(part: GunPart, p: ArrayLike<number>, out: THREE.Vector3): THREE.Vector3 {
    const [x, y, z] = this.poser.pointOn(part, p);
    return out.set(x, y, z);
  }

  dirOn(part: GunPart, d: ArrayLike<number>, out: THREE.Vector3): THREE.Vector3 {
    const [x, y, z] = this.poser.dirOn(part, d);
    return out.set(x, y, z);
  }

  private skin(): void {
    const W = this.poser.bonesW, S = this.S, r = this.rig;
    if (this.debugHide && !this.hidden) {
      const h = r.hands;
      this.hidden = new Set([..."RL"].filter((a) => this.debugHide!.includes(a)).flatMap((a) => h.subtree(h.bone(a === "R" ? "Root36" : "Root34"))));
    } else if (!this.debugHide) this.hidden = null;
    const n = r.hands.names.length;
    const inv = r.hands.inv;
    const bm = this.skeleton.boneMatrices!;
    for (let i = 0; i < r.count; i++) {
      const o = i * 12, q = i * 16;
      if (i < n) concat(W, o, inv, o, S, o);
      else S.set(W.subarray(o, o + 12), o);
      if (this.hidden?.has(i)) S.fill(0, o, o + 12);
      bm[q] = S[o], bm[q + 1] = S[o + 4], bm[q + 2] = S[o + 8], bm[q + 3] = 0;
      bm[q + 4] = S[o + 1], bm[q + 5] = S[o + 5], bm[q + 6] = S[o + 9], bm[q + 7] = 0;
      bm[q + 8] = S[o + 2], bm[q + 9] = S[o + 6], bm[q + 10] = S[o + 10], bm[q + 11] = 0;
      bm[q + 12] = S[o + 3], bm[q + 13] = S[o + 7], bm[q + 14] = S[o + 11], bm[q + 15] = 1;
    }
    this.skeleton.update();
  }

  // -------------------------------------------------------------------------------------------
  // Rendering

  setVisible(v: boolean): void {
    this.visible = v;
  }

  get shown(): boolean {
    return this.visible && !!this.def;
  }

  /** Draws the gun viewmodel over the frame just rendered with `world` (depth cleared first). */
  render(renderer: THREE.WebGLRenderer, world: THREE.PerspectiveCamera): void {
    if (!this.visible || !this.def) return;
    this.robe.set(this.loadout, prefs.get().firstPersonRobe && !this.loadout.wireSleeves);
    const potato = prefs.get().graphics.potato;
    if (potato !== this.cheap) {
      this.cheap = potato;
      this.refreshLook(true);
    }
    const vp = prefs.get().viewmodel;
    const cam = this.camera;
    world.updateMatrixWorld();
    cam.position.copy(world.position);
    cam.quaternion.copy(world.quaternion);
    cam.aspect = world.aspect;
    // The shot's kick on the viewmodel's own FOV (narrower for a moment: the gun punches toward you). The world camera,
    // the crosshair and the aim never move; Bob amount and reduced motion scale it.
    cam.fov = verticalFov(vp.fov) * (1 - this.fovKick() * Math.min(1, vp.bob));
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    // root = camera * conv * (offset + V) (* mirror for the left hand), exactly like the knife viewmodel.
    const V = this.V;
    const left = vp.hand === "left";
    this.m4.set(V[0], V[1], V[2], V[3] + vp.y, V[4], V[5], V[6], V[7] + (left ? vp.x : -vp.x), V[8], V[9], V[10], V[11] + vp.z, 0, 0, 0, 1);
    this.camRel.multiplyMatrices(this.conv, this.m4);
    if (left) this.camRel.multiply(this.m4.makeScale(1, -1, 1));
    const m = this.root.matrix;
    m.multiplyMatrices(cam.matrixWorld, this.camRel);
    this.root.matrixWorldNeedsUpdate = true;
    this.fx.cheap = this.cheap;
    this.fx.beforeRender(this, cam);
    // The muzzle's light for this frame (world position of the muzzle, strength from the flash).
    const fl = this.fx.flashLight();
    const uu = this.uniforms as unknown as { uGunFlash?: THREE.IUniform<THREE.Vector4>; uGunFlashPos?: THREE.IUniform<THREE.Vector3> };
    if (uu.uGunFlash && uu.uGunFlashPos) {
      uu.uGunFlash.value.w = fl;
      if (fl > 0) {
        const def = this.def;
        const part = def.cls === "pistol" ? "Slide" : "Gun";
        this.pointOn(part, def.muzzle, this.flashPos).applyMatrix4(this.root.matrix);
        uu.uGunFlashPos.value.copy(this.flashPos);
      }
    }
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, cam);
    renderer.autoClear = auto;
  }

  dispose(): void {
    this.dressing = null;
    this.blocks.dispose();
    for (const u of this.unsub) u();
    this.robe.dispose();
    if (this.kept) for (const m of this.kept.values()) m.dispose();
    else (this.mesh.material as THREE.Material).dispose();
    this.skeleton.dispose();
    this.fxImpl?.dispose();
  }
}

