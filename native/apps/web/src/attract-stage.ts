// One map of the menu background (attract.ts): its scene, camera, world, PB ghost and camera director. Each map has a
// stage of its own, so the next one can be built while the last still draws, and go in its place in one frame.
//
//   - With a PB replay, your PB ghost runs the course with a chase camera that trails along the
//     ghost's own path (so it never clips through walls).
//   - Otherwise a slow cinematic tour: one dolly shot per checkpoint (info_teleport_destination,
//     in course order), looking down the section; shot length is limited by a raycast so the camera
//     stops short of walls.

import * as THREE from "three";
import { disposeWorldTree } from "./world-resources";
import { Core } from "./core";
import { Ghost } from "./ghost";
import { mapCoreApart } from "./map-core";
import { warmPrograms } from "./graphics/warm-programs";
import { buildWorld, type WorldView } from "./render";
import { volumesOf } from "./player/map-volumes";
import { decodeReplay, replayStyle, sha256Hex } from "./replay";
import { FRAME_STRIDE, SimRun } from "./sim";
import { formatTime } from "./timer";
import type { BackgroundPick } from "./ui/featured";
import { localName } from "./ui/account";
import { PRECIPITATION_DENSITY, prefs } from "./ui/settings";
import { breather } from "./breather";
import { rayDistance } from "./ray-meshes";

export interface AttractInfo {
  map: string;
  author: string | null;
  kind: "ghost" | "tour";
  /** e.g. "Your PB · 00:18.340" or "Map tour". */
  caption: string;
}

const EYE = 64;
/** Replay ticks simulated between two looks at the clock (gentle builds). */
const SIM_SLICE = 50;

/** Source (x, y, z) -> three (x, z, -y). */
const toThree = (x: number, y: number, z: number, out = new THREE.Vector3()) => out.set(x, z, -y);

// ---------------------------------------------------------------------------------------------
// Camera directors

export interface Director {
  /** Advance by dt seconds and position the camera. Returns true when a cut (fade) is wanted now. */
  update(dt: number, camera: THREE.PerspectiveCamera): void;
  /** From the start, without the fade in from black (the picture is already covered by another map's). */
  begin(): void;
  /** Jump to a representative moment (still frames). */
  still(camera: THREE.PerspectiveCamera): void;
}

interface Shot {
  from: THREE.Vector3;
  to: THREE.Vector3;
  yaw: number;
  sway: number;
}

/** Natural sort so t2 < t10 and stage names keep course order. */
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function anchors(core: Core): { pos: [number, number, number]; yaw: number }[] {
  const ents = core.entities();
  const parse = (s: string | undefined) => (s ?? "").trim().split(/\s+/).map(Number);
  const pick = (cls: RegExp) =>
    ents
      .filter((e) => cls.test(e.classname ?? "") && e.origin)
      .sort((a, b) => natural.compare(a.targetname ?? "", b.targetname ?? ""))
      .map((e) => {
        const o = parse(e.origin);
        const a = parse(e.angles);
        return { pos: [o[0], o[1], o[2]] as [number, number, number], yaw: isFinite(a[1]) ? a[1] : 0 };
      })
      .filter((x) => x.pos.every(isFinite));
  let list = pick(/^info_teleport_destination$/);
  if (list.length < 2) list = [...pick(/^info_player_(start|counterterrorist|terrorist)$/), ...list];
  // Drop near-duplicates (spawn grids, stacked destinations).
  const out: typeof list = [];
  for (const a of list) if (!out.some((b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]) < 160)) out.push(a);
  return out;
}

class TourDirector implements Director {
  private shots: Shot[] = [];
  private i = 0;
  private t = 0;
  private readonly duration = 7.5;

  private constructor(private fade: (out: boolean) => void) {}

  /** Lays the shots out (three rays each through the map's triangles; `pace` before each). */
  static async plan(core: Core, world: THREE.Object3D, fade: (out: boolean) => void, pace: () => Promise<void>): Promise<TourDirector> {
    const tour = new TourDirector(fade);
    const meshes: THREE.Mesh[] = [];
    world.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && Array.isArray((o as THREE.Mesh).material)) meshes.push(o as THREE.Mesh);
    });
    world.updateMatrixWorld(true);
    const free = async (from: THREE.Vector3, dir: THREE.Vector3, max: number) => {
      await pace();
      return rayDistance(meshes, from, dir, max);
    };
    const up = new THREE.Vector3(0, 1, 0);
    for (const a of anchors(core)) {
      const yaw = (a.yaw * Math.PI) / 180;
      const dir = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const eye = toThree(a.pos[0], a.pos[1], a.pos[2] + EYE);
      const ahead = await free(eye, dir, 900);
      const behind = await free(eye, dir.clone().negate(), 120);
      const ceil = await free(eye, up, 220);
      const rise = Math.max(0, Math.min(110, ceil - 28));
      const back = Math.max(0, Math.min(56, behind - 24));
      const len = Math.max(0, Math.min(560, ahead - 150));
      const from = eye.clone().addScaledVector(dir, -back).addScaledVector(up, Math.min(18, rise));
      const to = eye.clone().addScaledVector(dir, len).addScaledVector(up, rise);
      tour.shots.push({ from, to, yaw, sway: (tour.shots.length % 2 ? 1 : -1) * 0.12 });
    }
    if (!tour.shots.length) {
      // No entities to go by: slow orbit around the origin.
      const c = new THREE.Vector3(0, 200, 0);
      tour.shots.push({ from: c.clone().add(new THREE.Vector3(-400, 0, 0)), to: c.clone().add(new THREE.Vector3(400, 80, 0)), yaw: 0, sway: 0.1 });
    }
    return tour;
  }

  get count(): number {
    return this.shots.length;
  }

  private place(camera: THREE.PerspectiveCamera, s: Shot, u: number): void {
    camera.position.lerpVectors(s.from, s.to, u);
    const yaw = s.yaw + s.sway * (u - 0.5);
    const pitch = -0.1 - 0.06 * u;
    const look = new THREE.Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.sin(yaw) * Math.cos(pitch));
    camera.lookAt(camera.position.clone().add(look));
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    this.t += dt;
    const d = this.duration;
    if (this.t >= d) {
      this.t -= d;
      this.i = (this.i + 1) % this.shots.length;
    }
    // Fade through black around each cut (only when there is more than one shot).
    if (this.shots.length > 1) this.fade(this.t > d - 0.55 || this.t < 0.08);
    this.place(camera, this.shots[this.i], this.t / d);
  }

  begin(): void {
    this.i = 0;
    this.t = 0.1;
  }

  still(camera: THREE.PerspectiveCamera): void {
    this.place(camera, this.shots[Math.min(1, this.shots.length - 1)], 0.35);
  }
}

class GhostDirector implements Director {
  private t: number;
  private readonly t0: number;
  private readonly t1: number;
  private cam = new THREE.Vector3();
  private look = new THREE.Vector3();
  private snapped = false;
  private readonly n: number;

  constructor(
    private frames: Float32Array,
    startTick: number,
    endTick: number,
    private ghost: Ghost,
    private fade: (out: boolean) => void,
  ) {
    this.n = frames.length / FRAME_STRIDE;
    this.t0 = Math.max(0, startTick - 90);
    this.t1 = Math.min(this.n - 1, endTick + 110);
    this.t = this.t0;
  }

  private p(t: number): [number, number, number] {
    const [x, y, z] = this.ghost.positionAt(t);
    return [x, y, z];
  }

  /** Per-tick teleport check (path discontinuity). */
  private jumpAt(i: number): boolean {
    const f = this.frames;
    const a = i * FRAME_STRIDE;
    const b = (i + 1) * FRAME_STRIDE;
    return Math.abs(f[b] - f[a]) + Math.abs(f[b + 1] - f[a + 1]) + Math.abs(f[b + 2] - f[a + 2]) > 200;
  }

  private targets(t: number, cam: THREE.Vector3, look: THREE.Vector3): boolean {
    const p = this.p(t);
    // Camera sits on the ghost's own path ~210 units back (so it is always in open space).
    let k = Math.floor(t);
    let found = -1;
    for (let back = 0; back < 220 && k > 0; back++, k--) {
      if (this.jumpAt(k - 1)) break;
      const f = this.frames;
      const o = (k - 1) * FRAME_STRIDE;
      if (Math.hypot(f[o] - p[0], f[o + 1] - p[1]) >= 210) {
        found = k - 1;
        break;
      }
    }
    const ahead = this.p(Math.min(this.t1, t + 25));
    toThree(ahead[0], ahead[1], ahead[2] + 36, look);
    if (found >= 0) {
      const c = this.p(found);
      toThree(c[0], c[1], c[2] + EYE + 44, cam);
      return true;
    }
    // Standing still / just teleported: first person from the ghost's eye, its own view direction.
    const f = this.frames;
    const o = Math.max(0, Math.min(this.n - 1, Math.floor(t))) * FRAME_STRIDE;
    const yaw = (f[o + 4] * Math.PI) / 180;
    toThree(p[0], p[1], p[2] + EYE, cam);
    look.set(cam.x + Math.cos(yaw) * 300, cam.y - 30, cam.z - Math.sin(yaw) * 300);
    return false;
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    const prev = this.t;
    this.t += dt * 100; // 100 tick
    let cut = false;
    if (this.t >= this.t1) {
      this.t = this.t0;
      cut = true;
    } else {
      for (let i = Math.floor(prev); i < Math.floor(this.t); i++) if (this.jumpAt(i)) cut = true;
    }
    this.fade(this.t > this.t1 - 45 || this.t < this.t0 + 12);
    const trailing = this.targets(this.t, this.tmpCam, this.tmpLook);
    this.ghost.root.visible = trailing;
    // Animated runner along the path (positions itself; no tag: it is sized for close range).
    this.ghost.showAt(this.t, true, dt, camera.position, { opacity: 0.7, trail: true, nearFade: false, tag: false }, this.t >= this.ghost.d.startTick);
    if (cut || !this.snapped) {
      this.cam.copy(this.tmpCam);
      this.look.copy(this.tmpLook);
      this.snapped = true;
    } else {
      const k = 1 - Math.exp(-dt / 0.22);
      const kl = 1 - Math.exp(-dt / 0.12);
      this.cam.lerp(this.tmpCam, k);
      this.look.lerp(this.tmpLook, kl);
    }
    camera.position.copy(this.cam);
    camera.lookAt(this.look);
  }
  private tmpCam = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();

  begin(): void {
    this.t = Math.min(this.t1 - 1, this.t0 + 12);
    this.snapped = false;
  }

  still(camera: THREE.PerspectiveCamera): void {
    this.t = this.t0 + (this.t1 - this.t0) * 0.4;
    this.snapped = false;
    this.update(0, camera);
  }
}

// ---------------------------------------------------------------------------------------------

/** Thrown out of a build whose map isn't wanted any more. */
export class Superseded extends Error {}

export interface StageDeps {
  renderer: THREE.WebGLRenderer;
  wasm: Promise<Uint8Array>;
  download: (map: string) => Promise<Uint8Array>;
  /** Starts compiling the renderer's own passes for the scene (gentle builds). */
  compileNext: (scene: THREE.Scene) => void;
  /**
   * Another map is on screen meanwhile: the work goes in short slices between its frames, and everything is on the GPU
   * before the stage is handed over.
   */
  gentle: boolean;
  /** The core is made in a worker (map-core.ts): seconds on some maps. For your own maps; the automatic one is as ever. */
  apart: boolean;
  signal: AbortSignal;
}

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 2, 60000);
  director!: Director;
  info!: AttractInfo;
  /** The director wants the picture faded out (a cut between two shots). */
  cut = false;
  private effectTime = 12;
  private world: WorldView | null = null;
  /** The PB ghost runner, when there is one. */
  private ghost: Ghost | null = null;
  private updateEffects: (time: number) => void = () => {};

  private constructor(readonly map: string) {}

  /** Downloads and builds a map. Throws Superseded (with nothing left behind) once `signal` aborts. */
  static async build(pick: BackgroundPick, d: StageDeps): Promise<Stage> {
    const alive = () => {
      if (d.signal.aborted) throw new Superseded();
    };
    alive();
    // (Not stopped by the signal, only left: the next map needn't wait for it, and it lands in the browser's cache.)
    const bytes = await Promise.race([d.download(pick.map.name), new Promise<never>((_, no) => d.signal.addEventListener("abort", () => no(new Superseded()), { once: true }))]);
    const stage = new Stage(pick.map.name);
    try {
      await stage.make(pick, bytes, d, alive);
      alive();
      return stage;
    } catch (e) {
      stage.dispose();
      throw e;
    }
  }

  private async make(pick: BackgroundPick, bytes: Uint8Array, d: StageDeps, alive: () => void): Promise<void> {
    const entry = pick.map;
    const breathe = d.gentle ? breather() : null;
    const pace = async () => {
      await breathe?.();
      alive();
    };
    const apart = d.apart
      ? await mapCoreApart(bytes, { wasm: d.wasm, signal: d.signal, pace }).catch((e) => {
          alive();
          console.warn("attract: map made on the page", e);
          return null;
        })
      : null;
    const core = apart?.core ?? (await Core.create((await d.wasm) as Uint8Array<ArrayBuffer>));
    alive();
    if (!apart) {
      await idle();
      core.loadMap(bytes);
    }
    await idle();
    alive();
    const world = (this.world = await buildWorld(core, d.renderer, { bsp: bytes, prepared: apart?.content, ...(breathe ? { pace } : {}) }));
    alive();
    // The snow's column map in short slices first (up to a few hundred ms of traces on some maps), so turning it on
    // with setPrecipitation below never stalls the menu.
    if (PRECIPITATION_DENSITY[prefs.get().graphics.precipitation] > 0) await world.preparePrecipitation();
    await pace();
    const volumes = volumesOf(bytes); // the menu's ghost swims on its own map (not the registry's: a game map's)
    this.applyPrefs();
    this.updateEffects = (time) => world.update(core.brushOrigins(), time, core.effectStates(), core.propAnims());
    this.updateEffects(this.effectTime);
    this.scene.add(world.root);
    this.scene.onBeforeRender = (_r, _s, cam) => world.cull(cam);
    await pace();
    const fade = (out: boolean) => void (this.cut = out);

    if (pick.pbReplay) {
      try {
        const replay = await decodeReplay(pick.pbReplay);
        if (replay.header.map === entry.name && replay.header.mapSha256 === (await sha256Hex(bytes as Uint8Array<ArrayBuffer>))) {
          await idle();
          alive();
          const run = new SimRun(core, replay, replay.header.zones, { frames: true });
          if (breathe) while (!run.done) (run.step(SIM_SLICE), await pace());
          else run.step();
          const sim = run.result();
          if (sim.checkpointsMatch && sim.endTick && sim.frames) {
            // The PB ghost runner (ghost.ts / player/model.ts); its name tag is hidden in GhostDirector.update.
            const ghost = new Ghost({
              kind: "pb",
              track: sim.track,
              style: replayStyle(replay.header),
              name: `PB · ${replay.header.player || localName()}`,
              frames: sim.frames,
              startTick: sim.startTick,
              endTick: sim.endTick,
              tickInterval: Math.fround(replay.header.settings.tickInterval),
              side: replay.side,
              forward: replay.forward,
              cosmetic: replay.cosmetic,
              inspect: replay.inspect,
              loadout: replay.loadout,
            });
            this.ghost = ghost;
            ghost.volumes = volumes;
            await pace();
            this.scene.add(ghost.root);
            this.director = new GhostDirector(sim.frames, sim.startTick, sim.endTick, ghost, fade);
            const time = sim.timer.status === "finished" ? sim.timer.timeMs() / 1000 : (sim.endTick - sim.startTick) * Math.fround(replay.header.settings.tickInterval);
            this.info = { map: entry.name, author: entry.author ?? null, kind: "ghost", caption: `Your PB · ${formatTime(time)}` };
          }
        }
      } catch (e) {
        if (e instanceof Superseded) throw e;
        console.warn("attract: PB replay unusable", e);
      }
    }
    if (!this.director) {
      this.director = await TourDirector.plan(core, world.root, fade, pace);
      this.info = { map: entry.name, author: entry.author ?? null, kind: "tour", caption: "Map tour" };
    }
    await pace();
    this.aspect();
    this.director.still(this.camera);
    await pace();
    if (!breathe) return void d.renderer.compile(this.scene, this.camera);
    // On the GPU before its first frame: programs without waiting on the driver, then the textures one by one.
    d.compileNext(this.scene);
    await warmPrograms(d.renderer, this.scene, this.camera, this.scene);
    alive();
    for (const t of texturesOf(this.scene)) {
      d.renderer.initTexture(t);
      await pace();
    }
    // (The first cull sorts the map into its cells.)
    await world.prepareCull(pace);
    world.cull(this.camera);
    await pace();
  }

  /** What Settings → Graphics says about how maps look. */
  applyPrefs(): void {
    const w = this.world;
    if (!w) return;
    const g = prefs.get().graphics;
    w.setPotato(g.potato);
    w.setFullbright(g.fullbright);
    w.setFog(g.mapFog);
    w.setPropLighting(g.propLighting);
    w.setDetails(g.mapDetails);
    w.setPrecipitation(PRECIPITATION_DENSITY[g.precipitation]);
    w.setFrost(g.frost);
    w.setModelLighting(g.modelLighting);
  }

  /** The camera's shape is the window's. */
  aspect(): void {
    const a = innerWidth / innerHeight;
    if (this.camera.aspect === a) return;
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  /** One frame on: the camera (unless it's held) and the map's moving parts. Returns the time to draw it at. */
  advance(dt: number, hold: boolean): number {
    if (!hold) this.director.update(dt, this.camera);
    this.effectTime += dt;
    this.updateEffects(this.effectTime);
    return this.effectTime;
  }

  /** A representative moment to stand still at. */
  still(): number {
    this.director.still(this.camera);
    this.updateEffects(12);
    return 12;
  }

  dispose(): void {
    this.ghost?.dispose();
    this.ghost = null;
    if (this.world) disposeWorldTree(this.world.root);
    this.world = null;
    this.updateEffects = () => {};
    this.scene.onBeforeRender = () => {};
    this.scene.clear();
  }
}

/** Every texture the scene's materials draw with (in their properties, or in the uniforms of shaders). */
function texturesOf(root: THREE.Object3D): Set<THREE.Texture> {
  const out = new Set<THREE.Texture>();
  const add = (v: unknown) => {
    if (v instanceof THREE.Texture && v.image && !v.isRenderTargetTexture) out.add(v);
  };
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const mat of m ? (Array.isArray(m) ? m : [m]) : []) {
      for (const v of Object.values(mat)) add(v);
      for (const u of Object.values((mat as THREE.ShaderMaterial).uniforms ?? {})) add(u?.value);
    }
  });
  return out;
}

const idle = () => new Promise<void>((r) => ("requestIdleCallback" in window ? requestIdleCallback(() => r(), { timeout: 300 }) : setTimeout(r, 16)));
