// The benchmark's web runner (bench/types.ts BenchRunner): plays the scenes (bench/scenes.ts) through the game's own
// renderer on the main-menu page, where no run, room or replay recording exists. Like the menu background (attract.ts)
// it builds each map with buildWorld on its own physics core (never stepped: the camera and the players come from the
// baked frames) and draws with the GraphicsPipeline, at the game's resolution and settings, with the HUD off.
//
// Fair to every machine:
//  - the map download, its build and its shader compiles (warmPrograms + the look's warmDraw, as a map load does)
//    happen before the clock starts, then SETTLE_MS of frames at the scene's first view, not counted;
//  - each scene runs for its fixed span of scene time (bench/schedule.ts), so every machine draws the same content;
//  - frames are paced as in play: rAF (the display's refresh) or, with Exceed monitor FPS, the uncapped loop
//    (frame-loop.ts); the FPS limit is lifted for the test unless the player keeps it;
//  - a hidden tab, a window that loses focus or changes size stops the scene ("paused"); resume() plays it again from
//    its start, after a fresh settle.

import * as THREE from "three";
import { Core, traceRay } from "../core";
import { FrameLoop, type GpuFence } from "../frame-loop";
import { Ghost } from "../ghost";
import type { GraphicsPipeline } from "../graphics/pipeline";
import { warmPrograms } from "../graphics/warm-programs";
import { volumesOf } from "../player/map-volumes";
import { buildWorld, type WorldView } from "../render";
import { FRAME_STRIDE } from "../sim";
import { gameView, graphicsPreset, PRECIPITATION_DENSITY, prefs, verticalFov } from "../ui/settings";
import { disposeWorldTree } from "../world-resources";
import { RouteCamera } from "./route-camera";
import { SceneClock, sceneTick } from "./schedule";
import { loadSceneFrames, routeFrames, RUNNER_GAP, type BenchScenePlan } from "./scenes";
import type { BenchEnv, BenchProgress, BenchRaw, BenchRunner, BenchSceneDef, BenchSession } from "./types";

/** Frames drawn at a scene's first view before its clock starts (texture uploads, the first draws of everything). */
export const SETTLE_MS = 1500;
/** Visual seconds the world's effects start at (attract.ts does the same). */
const EFFECT_T0 = 12;

export interface WebBenchHost {
  renderer: THREE.WebGLRenderer;
  pipeline: GraphicsPipeline;
  gpuFence: GpuFence;
  wasm: Promise<Uint8Array>;
  /** The game's BSP download, by name and build. */
  download: (map: string, sha256: string, progress: (text: string) => void) => Promise<Uint8Array>;
  /** The canvas's MSAA samples (fixed when the context was made). */
  canvasSamples: number;
  /** The desktop app's whole-browser uncap: rAF then waits on the GPU fence (frame-loop.ts gateRaf). */
  browserUncapped: () => boolean;
  /** Takes the canvas from the menu background, sized for the game (main.ts resize). */
  takeCanvas: () => void;
  /** Gives it back (the menu background starts again). */
  giveBack: () => void;
  /** Applies the game's anisotropic filtering to a world (main.ts applyAnisotropy). */
  anisotropy: (root: THREE.Object3D) => void;
  /** Describes the browser and GPU (bench/env.ts). */
  describe: () => Pick<BenchEnv, "gpu" | "browser">;
}

type Interrupt = { reason: string } | null;

class WebSession implements BenchSession {
  readonly done: Promise<BenchRaw | null>;
  private cancelled = false;
  /** A newer session (or the page leaving the menu) took over: this one never gives the canvas back. */
  private superseded = false;
  /** This session took the canvas from the menu background (only then does it give it back). */
  private took = false;
  private interrupt: Interrupt = null;
  private resumed: (() => void) | null = null;
  private loop: FrameLoop | null = null;
  private onFrame: ((now: number) => void) | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(90, 1, 2, 60000);
  private world: WorldView | null = null;
  private runners: Ghost[] = [];
  private size = "";

  constructor(
    private h: WebBenchHost,
    private o: { scenes: readonly BenchSceneDef[]; keepFpsLimit: boolean },
    private report: (p: BenchProgress) => void,
  ) {
    this.camera.rotation.order = "YXZ";
    // Cancel answers at once (a map download can't be stopped mid-way); the run stops at its next step and cleans up.
    const stopped = new Promise<null>((r) => (this.abort = () => r(null)));
    this.done = Promise.race([this.run().finally(() => this.close()), stopped]);
  }
  private abort = () => {};

  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    // No more frames from this session's loop (its fence marks too), and a settle or measure waiting on its next frame
    // ends now. A map download still in flight finishes, but nothing after it draws, builds or reports.
    this.loop?.stop();
    this.onFrame?.(performance.now());
    this.resumed?.();
    this.abort();
  }

  /** Cancels, and leaves the canvas to whoever has it now (bench/runner's next session, or the map page). */
  supersede(): void {
    this.superseded = true;
    this.cancel();
  }

  /** Progress, only while this session is the one running (a cancelled one's view is gone). */
  private progress(p: BenchProgress): void {
    if (!this.cancelled) this.report(p);
  }

  resume(): void {
    this.resumed?.();
  }

  private watch = (): void => {
    if (this.interrupt || !this.measuring) return;
    if (document.visibilityState === "hidden") this.interrupt = { reason: "The tab was hidden. The benchmark needs the game in front." };
    else if (!document.hasFocus()) this.interrupt = { reason: "The window lost focus. The benchmark needs the game in front." };
    else if (this.viewKey() !== this.size) this.interrupt = { reason: "The window changed size." };
  };
  /** The clock is running (only then does a lost focus or a resize stop the scene). */
  private measuring = false;

  private viewKey(): string {
    return `${innerWidth}x${innerHeight}@${devicePixelRatio}`;
  }

  private async run(): Promise<BenchRaw | null> {
    const h = this.h;
    addEventListener("visibilitychange", this.watch);
    addEventListener("blur", this.watch);
    addEventListener("resize", this.watch);
    const plans = this.o.scenes as readonly BenchScenePlan[];
    const data = await loadSceneFrames();
    if (this.cancelled) return null;
    h.takeCanvas();
    this.took = true;
    this.loop = new FrameLoop({
      frame: (now) => {
        this.onFrame?.(now);
        if (this.loop!.uncappedActive || h.browserUncapped()) h.gpuFence.mark();
      },
      uncapped: () => prefs.get().graphics.uncapped && document.visibilityState !== "hidden",
      limit: () => (this.o.keepFpsLimit ? prefs.get().graphics.fpsLimit : 0),
      gpuIdle: () => h.gpuFence.idle(),
      gateRaf: () => h.browserUncapped(),
    });
    this.loop.start();
    const out: BenchRaw["scenes"] = [];
    let core: Core | null = null;
    let loaded = "";
    let pacing: BenchEnv["pacing"] = "vsync";
    for (let k = 0; k < plans.length; k++) {
      const s = plans[k];
      const route = data.routes[s.route];
      if (!route) throw new Error(`The benchmark's scene data has no ${s.route} route.`);
      const base = { scene: k, of: plans.length, title: s.title, elapsed: 0, span: s.seconds };
      if (loaded !== s.mapSha256) {
        this.progress({ ...base, phase: "loading", detail: "Downloading map" });
        this.dropWorld();
        const bsp = await h.download(s.map, s.mapSha256, (detail) => this.progress({ ...base, phase: "loading", detail }));
        if (this.cancelled) return null;
        this.progress({ ...base, phase: "loading", detail: "Building the map" });
        core = await Core.create((await h.wasm) as Uint8Array<ArrayBuffer>);
        if (this.cancelled) return null;
        core.loadMap(bsp);
        this.core = core;
        const world = await buildWorld(core, h.renderer, { bsp, mapSha256: s.mapSha256 });
        if (this.cancelled) return disposeWorldTree(world.root), null;
        this.applySettings(world);
        if (PRECIPITATION_DENSITY[prefs.get().graphics.precipitation] > 0) await world.preparePrecipitation();
        if (this.cancelled) return disposeWorldTree(world.root), null;
        h.anisotropy(world.root);
        this.world = world;
        this.scene.add(world.root);
        this.scene.onBeforeRender = (_r, _s, cam) => world.cull(cam);
        this.volumes = volumesOf(bsp);
        loaded = s.mapSha256;
      }
      const frames = routeFrames(route);
      const cam = new RouteCamera(frames);
      this.setRunners(s.runners, frames, route.tickInterval, core!);
      this.progress({ ...base, phase: "warming", detail: "Compiling shaders" });
      this.fit();
      cam.place(this.camera, s.from);
      await warmPrograms(h.renderer, this.scene, this.camera, this.scene).catch(() => {});
      // A run cancelled while compiling leaves the shared pipeline alone (its water capture and exposure are the
      // game's, or a newer run's, by now).
      if (this.cancelled) return null;
      h.pipeline.compilePasses(this.scene);
      await h.pipeline.warmDraw(this.scene, this.camera).catch(() => {});
      if (this.cancelled) return null;
      for (;;) {
        this.progress({ ...base, phase: "settling" });
        await this.settle(s, cam, route.tickInterval);
        if (this.cancelled) return null;
        if (!this.interrupt) {
          const measured = await this.measure(s, cam, route.tickInterval, (elapsed) => this.progress({ ...base, phase: "measuring", elapsed }));
          if (this.cancelled) return null;
          if (measured) {
            out.push({ id: s.id, intervals: measured.intervals });
            pacing = benchPacing(pacing, measured);
            break;
          }
        }
        // Paused: wait for the player, then the scene again from its start.
        const reason = this.interrupt?.reason ?? "Paused.";
        this.progress({ ...base, phase: "paused", detail: reason });
        await new Promise<void>((r) => (this.resumed = r));
        this.resumed = null;
        if (this.cancelled) return null;
        await this.untilFront();
        if (this.cancelled) return null;
        this.interrupt = null;
        this.fit();
      }
      this.clearRunners();
    }
    const g = prefs.get().graphics;
    const c = h.renderer.domElement;
    const env: BenchEnv = {
      renderer: "web",
      ...h.describe(),
      width: c.width,
      height: c.height,
      look: g.potato ? "potato" : g.preset,
      quality: graphicsPreset(g) ?? "custom",
      potato: g.potato,
      msaa: h.canvasSamples,
      hdrMsaa: h.canvasSamples ? g.hdrMsaa : 0,
      waterReflections: g.waterReflections,
      pixelRatio: Math.round((c.height / Math.max(1, c.clientHeight || innerHeight)) * 100) / 100,
      pacing,
      fpsLimit: this.o.keepFpsLimit ? g.fpsLimit : 0,
    };
    return { scenes: out, env };
  }
  private volumes: ReturnType<typeof volumesOf> | null = null;

  /** Waits until the page is visible and focused (a resumed scene must be measurable). */
  private async untilFront(): Promise<void> {
    while (!this.cancelled && (document.visibilityState === "hidden" || !document.hasFocus())) await new Promise((r) => setTimeout(r, 100));
  }

  /** The game's view size for the current settings (main.ts resize has sized the canvas). */
  private fit(): void {
    const v = gameView(prefs.get().graphics, innerWidth, innerHeight);
    this.camera.aspect = v.aspect;
    this.camera.fov = verticalFov(prefs.get().fov);
    this.camera.updateProjectionMatrix();
    this.size = this.viewKey();
  }

  private applySettings(world: WorldView): void {
    const g = prefs.get().graphics;
    world.setPotato(g.potato);
    world.setFlashlight(false);
    world.setFullbright(g.fullbright);
    world.setFog(g.mapFog);
    world.setPropLighting(g.propLighting);
    world.setDetails(g.mapDetails);
    world.setPrecipitation(PRECIPITATION_DENSITY[g.precipitation]);
    world.setFrost(g.frost);
    world.setModelLighting(g.modelLighting);
  }

  /** `count` players running the route ahead of the camera, RUNNER_GAP apart, in the default look. */
  private setRunners(count: number, frames: Float32Array, tickInterval: number, core: Core): void {
    this.clearRunners();
    const n = frames.length / FRAME_STRIDE;
    for (let i = 0; i < count; i++) {
      const ghost = new Ghost({ kind: "custom", track: 0, style: "*", name: `Player ${i + 1}`, frames, startTick: 0, endTick: n - 1, tickInterval });
      ghost.model.setStyle("solid");
      ghost.volumes = this.volumes;
      ghost.trace = (a, b) => traceRay(core, a, b, 0);
      this.runners.push(ghost);
      this.scene.add(ghost.root);
    }
  }

  private clearRunners(): void {
    for (const g of this.runners) {
      this.scene.remove(g.root);
      g.dispose();
    }
    this.runners = [];
  }

  /** One frame of scene `s` at scene time t. */
  private draw(s: BenchScenePlan, cam: RouteCamera, tickInterval: number, t: number, dt: number): void {
    const tick = sceneTick(s.from, t, tickInterval);
    cam.place(this.camera, tick);
    const look = { opacity: 1, trail: false, nearFade: false, tag: false };
    for (let i = 0; i < this.runners.length; i++) this.runners[i].showAt(tick + ((i + 1) * RUNNER_GAP) / tickInterval, true, dt, this.camera.position, look, false);
    const time = EFFECT_T0 + t;
    // (As the game's frame does: moving brushes and effects from the core, which is never stepped here.)
    const c = this.core;
    if (c) this.world?.update(c.brushOrigins(), time, c.effectStates(), c.propAnims());
    this.h.pipeline.render(this.scene, this.camera, time);
  }
  private core: Core | null = null;

  /** SETTLE_MS of frames at the scene's first view. */
  private settle(s: BenchScenePlan, cam: RouteCamera, tickInterval: number): Promise<void> {
    return new Promise((resolve) => {
      let t0 = -1;
      let last = -1;
      this.onFrame = (now) => {
        if (this.cancelled) {
          this.onFrame = null;
          return resolve();
        }
        if (t0 < 0) t0 = now;
        this.draw(s, cam, tickInterval, 0, last < 0 ? 0 : (now - last) / 1000);
        last = now;
        if (now - t0 >= SETTLE_MS) {
          this.onFrame = null;
          resolve();
        }
      };
    });
  }

  /** The scene's span, frame by frame; null if it was interrupted. */
  private measure(s: BenchScenePlan, cam: RouteCamera, tickInterval: number, tick: (elapsed: number) => void): Promise<{ intervals: Float32Array; uncapped: boolean; browser: boolean } | null> {
    return new Promise((resolve) => {
      const clock = new SceneClock(s.seconds);
      // Enough room for 2000 FPS; past it the scene keeps the last slot's worth (never at real frame rates).
      const intervals = new Float32Array(Math.ceil(s.seconds * 2000) + 16);
      let n = 0;
      let last = -1;
      let uncapped = false;
      let browser = false;
      let painted = 0;
      this.interrupt = document.visibilityState === "hidden" || !document.hasFocus() ? { reason: "The benchmark needs the game in front." } : null;
      this.measuring = true;
      const finish = (r: { intervals: Float32Array; uncapped: boolean; browser: boolean } | null) => {
        this.measuring = false;
        this.onFrame = null;
        resolve(r);
      };
      if (this.interrupt) return finish(null);
      this.onFrame = (now) => {
        if (this.cancelled || this.interrupt) return finish(null);
        const dt = last < 0 ? 0 : (now - last) / 1000;
        if (last >= 0 && n < intervals.length) intervals[n++] = now - last;
        last = now;
        uncapped ||= this.loop!.uncappedActive;
        browser ||= this.h.browserUncapped();
        const t = clock.next(dt);
        this.draw(s, cam, tickInterval, t, dt);
        if (now - painted > 100) {
          painted = now;
          tick(t);
        }
        if (clock.done) finish({ intervals: intervals.slice(0, n), uncapped, browser });
      };
    });
  }

  private dropWorld(): void {
    this.clearRunners();
    if (this.world) {
      this.scene.remove(this.world.root);
      disposeWorldTree(this.world.root);
    }
    this.world = null;
    this.core = null;
    this.scene.onBeforeRender = () => {};
  }

  private close(): void {
    removeEventListener("visibilitychange", this.watch);
    removeEventListener("blur", this.watch);
    removeEventListener("resize", this.watch);
    this.loop?.stop();
    this.loop = null;
    this.onFrame = null;
    this.dropWorld();
    this.scene.clear();
    if (this.took && !this.superseded) this.h.giveBack();
  }
}

/**
 * How a run's frames were paced, over its scenes so far: Exceed monitor FPS's loop wins, then the desktop app's
 * whole-browser uncap (rAF then isn't held to the display either), else display-synced.
 */
export function benchPacing(was: BenchEnv["pacing"], scene: { uncapped: boolean; browser: boolean }): BenchEnv["pacing"] {
  if (was === "uncapped" || scene.uncapped) return "uncapped";
  return was === "browser" || scene.browser ? "browser" : "vsync";
}

/** The web runner, with the page's hold on it (bench/runner.ts benchWhileHome). */
export interface WebBenchRunner extends BenchRunner {
  /** The page left the main menu: a run going stops without giving the canvas back, and no new run starts. */
  retire(): void;
}

/**
 * The web runner over the game's renderer (main.ts makes it on the main-menu page). One session at a time: a new one
 * supersedes the last (a cancelled run can still be waiting on its map download), so only the newest ever takes or
 * gives back the canvas.
 */
export function webBenchRunner(host: WebBenchHost): WebBenchRunner {
  let current: WebSession | null = null;
  let retired = false;
  return {
    kind: "web",
    start: (o, progress) => {
      if (retired) throw new Error("The benchmark runs from the main menu.");
      current?.supersede();
      current = new WebSession(host, o, progress);
      return current;
    },
    retire: () => {
      retired = true;
      current?.supersede();
      current = null;
    },
  };
}
