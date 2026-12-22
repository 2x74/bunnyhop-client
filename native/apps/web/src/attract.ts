// Attract mode: a map rendered live behind the main menu (darkened + blurred in CSS). Which map: your own
// (Settings → Graphics → Menus → Main menu maps; menu-maps.ts), taking turns when there are several, else
// ui/featured.ts backgroundPick() (your latest PB with a replay, else the featured map). Each map is a Stage
// (attract-stage.ts): your PB ghost with a chase camera, or a slow tour.
//
// Starts after first paint (the static gradient shows until the first frame is ready), renders at a
// reduced resolution (it is blurred anyway), caps at ~60 fps, pauses while the tab is hidden, and
// drops to a still frame on slow GPUs. prefers-reduced-motion and Settings → Graphics → Menu
// background ("still" / "off") are respected. The downloaded BSP is handed to the game if you then
// play the same map. Nothing here touches the simulation of the actual game (separate Core).
//
// Changing maps: the next stage is built in short slices while this one plays on, its first frame goes under a copy of
// the last picture, and that fades away (menu-fade.ts). The old stage is freed right after. Maps only take turns while
// the home screen is in view; never on a machine that's been found slow.

import * as THREE from "three";
import { featuredArtReady, backgroundPick, chosenPick, forced } from "./ui/featured";
import { fetchMapIndex } from "./ui/maps";
import { prefs, type MenuBackground } from "./ui/settings";
import { backdropLive, backdropRendered, onBackdropThaw, onBackdropWanted } from "./ui/backdrop";
import { Stage, Superseded, type AttractInfo } from "./attract-stage";
import { MenuFade } from "./menu-fade";
import { MENU_MAP_MINUTES, dayMenuMap, nextMenuMap, parseTurn, usableMenuMaps, type MenuMapTurn } from "./menu-maps";

/** `loading`: the map being made ready to take its place. */
type Listener = (info: AttractInfo | null, loading: string | null) => void;
let info: AttractInfo | null = null;
let loading: string | null = null;
const listeners = new Set<Listener>();
/** Subscribe to what the background is showing (null = nothing / static gradient). Calls fn now. */
export function onAttractInfo(fn: Listener): () => void {
  listeners.add(fn);
  fn(info, loading);
  return () => listeners.delete(fn);
}
function setInfo(i: AttractInfo | null): void {
  info = i;
  for (const l of listeners) l(info, loading);
}
function setLoading(map: string | null): void {
  if (loading === map) return;
  loading = map;
  for (const l of listeners) l(info, loading);
}

/**
 * Leaving the menu for a map (leave): a short pull back (anticipation), then a push forward that keeps accelerating
 * while the lens widens (a speed kick) until the loading screen's art slides over it.
 */
const LEAVE_BACK_MS = 110;
const LEAVE_MS = 520;
const LEAVE_BACK = 14;
const LEAVE_DIST = 230;
const LEAVE_FOV = 16;
const STYLE = "autohop";
/**
 * Background pixel ratio: ~0.6 of the screen's (it is only lightly defocused on the home screen), but never below
 * 0.75 CSS px so 1x screens stay crisp. The low step (slow GPUs) is 0.65 of that.
 */
const basePixelRatio = () => Math.max(0.75, Math.min(devicePixelRatio, 2) * 0.6);
const RES_SCALE = 1;
const LOW_RES_SCALE = 0.65;
const FRAME_MIN_MS = 1000 / 62;
/**
 * Slow-GPU detection: median frame time over 2 s windows, after a 4 s warm-up (texture uploads, shader compiles, the
 * menu's own entrance). A window counts as slow below ~24 fps; three slow windows in a row step down (lower
 * resolution, then a still frame). Hidden tabs and long hitches (tab switches, GC, a page load in another tab) are
 * ignored, so a busy moment on a real machine never freezes the background.
 */
const PERF_WARMUP_MS = 4000;
const PERF_WINDOW_MS = 2000;
const PERF_SLOW_MEDIAN_MS = 42;
const PERF_SLOW_WINDOWS = 3;

const REDUCED = "(prefers-reduced-motion: reduce)";
function reducedMotion(): boolean {
  return matchMedia(REDUCED).matches;
}

function mode(): MenuBackground {
  const m = prefs.get().graphics.menuBackground;
  return m === "still" || m === "off" ? m : "live";
}

/** Whose turn it is among your menu maps, on this device. */
const TURN_KEY = "bunnyhop:menu-map";
/** Picking maps one after another, or an account's settings arriving: only what's settled on is loaded. */
const SETTLE_MS = 350;
/** After a cut between two shots the picture is back in full (style.css: #game's opacity). */
const CUT_MS = 600;
const today = () => Math.floor(Date.now() / 86_400_000);

/** The mode to run in: the setting, and never moving under "reduce motion". */
const wantedMode = (): MenuBackground => (mode() === "live" && reducedMotion() ? "still" : mode());

// ---------------------------------------------------------------------------------------------

let current: Attract | null = null;

/**
 * Leaving the menu for a map (menu.ts, any map): the background camera pulls back a touch and pushes forward. False
 * when it can't (no live background, frozen behind a full screen, reduced motion): the menu then pushes the still in CSS.
 */
export function attractLeave(): boolean {
  return !!current?.leave();
}

/** Puts one of your menu maps behind the menu now (the picker). Nothing happens in a run or with the background off. */
export function showMenuMap(name: string): void {
  current?.preview(name);
}

/** The menu background is here to show a map (the main menu, not a paused run). */
export const menuMapShows = (): boolean => !!current;

export class Attract {
  private stage: Stage | null = null;
  /** The next stage, ready: it goes in with a frame of the loop. */
  private next: Stage | null = null;
  /** The map being made ready (null name: the automatic pick). */
  private job: { name: string | null; ctl: AbortController; done: Promise<void> } | null = null;
  private fade = new MenuFade();
  private raf = 0;
  /** The loop has stopped behind a full screen; the thaw starts it again (wake). */
  private parked = false;
  private last = 0;
  /** When the picture was last faded out for a cut. */
  private cutAt = 0;
  private stopped = false;
  private bsp: { name: string; bytes: Uint8Array } | null = null;
  private resScale = RES_SCALE;
  /** Found slow (watchPerf): your maps don't take turns any more this visit. */
  private slow = false;
  private perf = { since: 0, windowStart: 0, frames: [] as number[], slow: 0 };
  private live = false;
  /** Seconds this map has been in view, and the day it was picked. */
  private seen = 0;
  private day = today();
  private settling: ReturnType<typeof setTimeout> | undefined;
  private unwatch: (() => void) | null = null;
  private onResize = () => this.stage && !this.live && this.mode !== "off" && this.renderStill();
  /** leave() in progress (or over: the director stays paused and nothing is drawn until stop()). */
  private flight: { t0: number; from: THREE.Vector3; dir: THREE.Vector3; fov0: number; over: boolean } | null = null;
  private mode: MenuBackground;

  private constructor(
    private renderer: THREE.WebGLRenderer,
    private wasm: Promise<Uint8Array>,
    private download: (map: string) => Promise<Uint8Array>,
    /** Draws a frame the way the game does (graphics/pipeline.ts: the chosen look); `time` is visual seconds. */
    private draw: (scene: THREE.Scene, camera: THREE.Camera, time: number) => void,
    /** Starts compiling what `draw` needs of its own for a scene that's next (GraphicsPipeline.compileNext). */
    private compileNext: (scene: THREE.Scene) => void,
  ) {
    this.mode = wantedMode();
  }

  /** Starts loading the background map (no-op when disabled). `download` is the game's own BSP fetch. */
  static start(
    renderer: THREE.WebGLRenderer,
    wasm: Promise<Uint8Array>,
    download: (map: string) => Promise<Uint8Array>,
    draw: (scene: THREE.Scene, camera: THREE.Camera, time: number) => void = (s, c) => renderer.render(s, c),
    compileNext: (scene: THREE.Scene) => void = () => {},
  ): Attract {
    const a = new Attract(renderer, wasm, download, draw, compileNext);
    current = a;
    let lastMode = a.mode;
    let lastMaps = JSON.stringify(prefs.get().menuMaps);
    let redraw = 0;
    const stopPrefs = prefs.watch((p) => {
      a.stage?.applyPrefs();
      a.next?.applyPrefs();
      const maps = JSON.stringify(p.menuMaps);
      if (maps !== lastMaps) {
        lastMaps = maps;
        a.settle(null);
      }
      const m = wantedMode();
      // Any settings change resizes the shared canvas (main.ts resize()), which clears it: a still frame (Still, or
      // reduced motion) is drawn again on the next frame, or the menu would sit on black until the window resizes.
      if (m === "still" && m === lastMode && !redraw)
        redraw = requestAnimationFrame(() => {
          redraw = 0;
          if (a.mode === "still" && !a.live && a.stage && !a.stopped) a.renderStill();
        });
      if (m === lastMode) return;
      lastMode = m;
      a.setMode(m);
    });
    // The system's "reduce motion" switched while the menu is open.
    const motion = matchMedia(REDUCED);
    const onMotion = () => {
      if (wantedMode() !== lastMode) a.setMode((lastMode = wantedMode()));
    };
    motion.addEventListener("change", onMotion);
    const stopThaw = onBackdropThaw(() => a.wake());
    // "Still" background (no loop): a freeze needs one frame to copy.
    const stopWanted = onBackdropWanted(() => {
      if (!a.live && a.stage && !a.stopped) a.renderStill();
    });
    const clock = setInterval(() => a.tick(), 1000);
    addEventListener("resize", a.onResize);
    a.unwatch = () => (stopPrefs(), stopThaw(), stopWanted(), clearInterval(clock), motion.removeEventListener("change", onMotion), removeEventListener("resize", a.onResize));
    if (a.mode !== "off") void a.begin();
    return a;
  }

  leave(): boolean {
    clearTimeout(this.settling);
    if (this.stage) this.drop(); // (the map being opened needs the machine more than the menu's next one)
    if (!this.live || this.stopped || this.flight || !this.stage || !backdropLive() || reducedMotion()) return false;
    document.body.classList.remove("attract-cut");
    const { camera } = this.stage;
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    this.flight = { t0: performance.now(), from: camera.position.clone(), dir, fov0: camera.fov, over: false };
    return true;
  }

  /**
   * One leave step (in the render loop): ease out backwards, then ease in forwards (accelerating out of frame), the
   * lens widening with the push. False once it's over: the last frame stays on the canvas, nothing more is drawn.
   */
  private fly(now: number): boolean {
    const f = this.flight!;
    if (f.over) return false;
    const t = now - f.t0;
    let d: number;
    let w = 0;
    if (t < LEAVE_BACK_MS) {
      const u = t / LEAVE_BACK_MS;
      d = -LEAVE_BACK * (1 - (1 - u) ** 2);
    } else {
      const u = Math.min(1, (t - LEAVE_BACK_MS) / (LEAVE_MS - LEAVE_BACK_MS));
      const e = u * u * u;
      d = -LEAVE_BACK + (LEAVE_BACK + LEAVE_DIST) * e;
      w = u * u;
      if (u >= 1) f.over = true;
    }
    const { camera } = this.stage!;
    camera.position.copy(f.from).addScaledVector(f.dir, d);
    camera.fov = f.fov0 + LEAVE_FOV * w;
    camera.updateProjectionMatrix();
    return true;
  }

  /** BSP bytes, if the background already downloaded this map. */
  takeBsp(name: string): Uint8Array | null {
    return this.bsp?.name === name ? this.bsp.bytes : null;
  }

  private setMode(m: MenuBackground): void {
    if (this.stopped) return;
    this.mode = m;
    if (m === "off") {
      this.drop();
      this.halt();
      document.body.classList.remove("attract-live");
      setInfo(null);
      return;
    }
    if (!this.stage) return void this.begin();
    setInfo(this.stage.info);
    document.body.classList.add("attract-live");
    if (m === "still") {
      this.halt();
      this.renderStill();
    } else this.loop();
    this.settle(null); // the maps may have changed while it was off
  }

  // --- which map

  /** Your menu maps that can be shown (none: Automatic, or `?attract=` says which). */
  private async mine(): Promise<string[]> {
    const p = prefs.get().menuMaps;
    return p.on && !forced() ? usableMenuMaps(p, await fetchMapIndex()) : [];
  }

  /** The map whose turn it is now, or null for the automatic pick. */
  private async upNext(): Promise<string | null> {
    const names = await this.mine();
    const { every, shuffle } = prefs.get().menuMaps;
    this.day = today();
    if (every === "day") return dayMenuMap(names, shuffle, Date.now());
    this.turn = nextMenuMap(names, shuffle, parseTurn(localStorage.getItem(TURN_KEY)));
    return this.turn?.name ?? null;
  }
  private turn: ReturnType<typeof nextMenuMap> = null;

  /** Notes that `name` had its turn (picked by hand: the round goes on without it). */
  private took(name: string): void {
    const was = parseTurn(localStorage.getItem(TURN_KEY));
    const turn: MenuMapTurn = this.turn?.name === name ? this.turn.turn : { last: name, left: was.left.filter((m) => m !== name) };
    this.turn = null;
    try {
      localStorage.setItem(TURN_KEY, JSON.stringify(turn));
    } catch { /* storage full or blocked: the first map every time */ }
  }

  private async begin(): Promise<void> {
    if (this.stage || this.job || this.stopped) return;
    const name = await this.upNext().catch(() => null);
    if (!this.stage && !this.job && !this.stopped && this.mode !== "off") this.show(name);
  }

  preview(name: string): void {
    this.settle(name);
  }

  /** Soon: shows `name`, or without one makes sure the map on screen is still one of those chosen. */
  private settle(name: string | null): void {
    if (this.stopped || this.flight) return;
    if (name) this.wish = name;
    clearTimeout(this.settling);
    this.settling = setTimeout(async () => {
      const wish = this.wish;
      this.wish = null;
      const names = await this.mine().catch(() => null);
      if (!names || this.stopped || this.flight || this.mode === "off") return;
      if (!this.stage && !this.job) return void this.begin();
      const coming = this.job ? this.job.name : this.next?.map ?? this.stage?.map ?? null;
      if (wish && names.includes(wish)) {
        if (wish !== coming) this.show(wish);
      } else if (!names.length) {
        if (!this.job || this.job.name) this.show(null);
      } else if (!coming || !names.includes(coming)) this.show(await this.upNext());
    }, SETTLE_MS);
  }
  private wish: string | null = null;

  /** Every second: several maps take turns, while the home screen is what's being looked at. */
  private tick(): void {
    const p = prefs.get().menuMaps;
    if (!p.on || p.maps.length < 2 || p.every === "visit" || !this.stage || this.job || this.next || this.slow || this.mode === "off" || this.flight) return;
    if (document.hidden || document.body.dataset.screen !== "home" || !backdropLive() || document.body.classList.contains("leaving") || document.querySelector("dialog[open]")) return;
    if (p.every === "day" ? today() === this.day : ++this.seen < MENU_MAP_MINUTES * 60) return;
    this.seen = 0;
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    void this.upNext().then((name) => {
      if (name && name !== this.stage?.map && !this.job && !this.stopped && !this.flight) this.show(name);
    }, () => {});
  }

  /** Makes a map ready and puts it on. A newer call takes the place of one still under way. */
  private show(name: string | null): void {
    const before = this.job?.done;
    this.drop();
    const ctl = new AbortController();
    const done = (async () => {
      await before; // (one extra map in memory at a time)
      await this.ready(name, ctl.signal);
      if (this.job?.ctl !== ctl) return;
      this.job = null;
      setLoading(null);
    })();
    this.job = { name, ctl, done };
    setLoading(this.stage ? name : null);
  }

  /** Lets go of a map on its way. */
  private drop(): void {
    this.job?.ctl.abort();
    this.job = null;
    this.next?.dispose();
    this.next = null;
    setLoading(null);
  }

  private async ready(name: string | null, signal: AbortSignal): Promise<void> {
    try {
      const pick = name ? await chosenPick(name) : await backgroundPick(STYLE);
      if (signal.aborted) return;
      if (!pick) {
        if (name && !this.stage) await this.ready(null, signal);
        return;
      }
      if (this.stage?.map === pick.map.name) return;
      const gentle = !!this.stage;
      if (!gentle) {
        // Let the menu paint and settle (the featured card's art is the LCP) before the download competes with it.
        await new Promise((r) => setTimeout(r, 120));
        await featuredArtReady(2500);
      }
      const download = async (map: string) => {
        const bytes = await this.download(map);
        if (!signal.aborted) this.bsp = { name: map, bytes };
        return bytes;
      };
      const stage = await Stage.build(pick, { renderer: this.renderer, wasm: this.wasm, download, compileNext: this.compileNext, gentle, apart: gentle || !!name, signal });
      if (name) this.took(name);
      this.put(stage);
    } catch (e) {
      if (e instanceof Superseded) return;
      if (name && !signal.aborted) this.took(name); // (its turn is over all the same: the next one gets a go)
      if (this.stage) return console.warn("attract: map not changed", e);
      if (name) {
        console.warn(`attract: ${name} didn't load, showing the automatic map`, e);
        return this.ready(null, signal);
      }
      console.warn("attract: background disabled", e);
      setInfo(null);
    }
  }

  private put(stage: Stage): void {
    if (this.stage) {
      stage.director.begin();
      // In view and moving: with the next frame that isn't faded out for a cut. Otherwise now.
      if (this.live && !this.parked) this.next = stage;
      else this.swap(stage);
      return;
    }
    this.stage = stage;
    this.seen = 0;
    if (this.mode === "off") return;
    setInfo(stage.info);
    document.body.classList.add("attract-live");
    if (this.mode === "still") this.renderStill();
    else this.loop();
  }

  /** The next map in the last one's place, under its fading picture when it's in view. */
  private swap(stage: Stage): void {
    const old = this.stage!;
    const seen = this.mode !== "off" && backdropLive() && !document.hidden;
    // (A still frame may have left the drawing buffer long ago: drawn again to be copied.)
    if (seen && !this.live) this.renderStill();
    if (seen) this.fade.hold(this.renderer.domElement);
    this.next = null;
    this.stage = stage;
    this.seen = 0;
    this.perf.since = this.perf.windowStart = performance.now();
    this.perf.frames = [];
    document.body.classList.remove("attract-cut");
    if (this.mode !== "off") {
      setInfo(stage.info);
      if (!this.live) this.renderStill();
    }
    this.fade.release();
    setTimeout(() => old.dispose());
  }

  private size(): void {
    const pr = basePixelRatio() * this.resScale;
    if (Math.abs(this.renderer.getPixelRatio() - pr) > 1e-3) this.renderer.setPixelRatio(pr);
    const c = this.renderer.domElement;
    if (c.width !== Math.floor(innerWidth * pr) || c.height !== Math.floor(innerHeight * pr)) this.renderer.setSize(innerWidth, innerHeight, false);
    this.stage!.aspect();
  }

  private renderStill(): void {
    if (!this.stage || this.stopped) return;
    this.size();
    const time = this.stage.still();
    document.body.classList.remove("attract-cut");
    this.draw(this.stage.scene, this.stage.camera, time);
    backdropRendered(this.renderer.domElement);
  }

  private loop(): void {
    if (this.raf || this.stopped) return;
    this.parked = false;
    this.last = performance.now();
    this.live = true;
    this.perf = { since: this.last, windowStart: this.last, frames: [], slow: 0 };
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dtMs = now - this.last;
    const menuFps = prefs.get().graphics.menuFps; // Settings → Graphics → FPS limit in menus
    if (dtMs < Math.max(FRAME_MIN_MS, menuFps > 0 ? 1000 / menuFps : 0) - 1) return;
    this.last = now;
    const dt = Math.min(dtMs, 100) / 1000;
    if (this.flight) {
      if (!this.fly(now)) return;
    }
    // Behind a full menu screen: drawn once into the blurred still (ui/backdrop.ts), then nothing runs until the thaw.
    if (!backdropLive()) return this.park();
    const stage = this.stage!;
    const time = stage.advance(dt, !!this.flight);
    if (!this.flight) {
      document.body.classList.toggle("attract-cut", stage.cut);
      if (stage.cut) this.cutAt = now;
    }
    this.size();
    this.draw(stage.scene, stage.camera, time);
    backdropRendered(this.renderer.domElement);
    if (this.next && !this.flight && now - this.cutAt > CUT_MS) this.swap(this.next);
    this.watchPerf(now, dtMs);
  };

  private park(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.parked = true;
    if (this.next) this.swap(this.next);
  }

  /** A frame is wanted again (ui/backdrop.ts): the camera goes on from the still's picture. */
  private wake(): void {
    if (!this.parked || this.stopped) return;
    this.parked = false;
    this.last = this.perf.windowStart = performance.now();
    this.perf.frames = [];
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Slow GPU: first lower the resolution, then fall back to a still frame (not persisted). */
  private watchPerf(now: number, dtMs: number): void {
    const p = this.perf;
    if (document.hidden || dtMs > 250 || this.job) {
      // Tab switch / long hitch / the next map being built: start a fresh window (and give it a moment to settle).
      p.windowStart = now;
      p.frames.length = 0;
      return;
    }
    if (now - p.since < PERF_WARMUP_MS) return;
    p.frames.push(dtMs);
    if (now - p.windowStart < PERF_WINDOW_MS) return;
    const sorted = p.frames.sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    p.windowStart = now;
    p.frames = [];
    if (sorted.length < 10) return;
    p.slow = median > PERF_SLOW_MEDIAN_MS ? p.slow + 1 : 0;
    if (p.slow < PERF_SLOW_WINDOWS) return;
    p.slow = 0;
    p.since = now; // re-warm after a change
    this.slow = true;
    if (this.resScale > LOW_RES_SCALE) {
      this.resScale = LOW_RES_SCALE;
      console.info(`attract: median frame ${median.toFixed(1)} ms, lowering background resolution`);
    } else {
      console.info(`attract: median frame ${median.toFixed(1)} ms at low resolution, switching background to a still frame`);
      this.halt();
      this.renderStill();
    }
  }

  private halt(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.parked = false;
    this.live = false;
    if (this.next) this.swap(this.next);
  }

  get running(): boolean {
    return this.live;
  }

  /** Stops rendering and frees GPU resources. The caller restores its own renderer size/pixel ratio. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (current === this) current = null;
    clearTimeout(this.settling);
    this.drop();
    this.flight = null;
    this.halt();
    this.unwatch?.();
    this.fade.end();
    document.body.classList.remove("attract-live", "attract-cut");
    this.stage?.dispose();
    this.stage = null;
    setInfo(null);
  }
}
