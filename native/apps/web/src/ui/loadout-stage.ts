// The Loadout screen's hero (ui/loadout-view.ts): one WebGL canvas that shows what you wear (or the item you're
// hovering) live, and renders the item thumbnails for the grid. The Loadout's only WebGL context.
//
//   First person  The real Viewmodel (your hands, the knife, its finish, your gloves, your viewmodel FOV / offsets /
//                 hand), framed on the fist and the WHOLE blade: the idle pose's hand + knife are projected once per
//                 knife (on a second, always-idle Viewmodel, so a draw or an inspect never skews it) and the camera's
//                 view offset crops the virtual 16:9 screen to them, eased when the knife changes, eased out a little
//                 while an inspect plays. A slow look-around keeps it alive (the hands lag behind it like in game);
//                 dragging looks around too. Inspect plays the knife's real trick chain (tap, re-press, hold).
//   Close-up      The knife alone (viewmodel/knives/showcase.ts) on a turntable: turns slowly, drag to spin it (with
//                 a little inertia), so the finish catches the light.
//   Bunny         Your bunny (ui/bunny-preview.ts) in its colourway and hat, holding your knife: turns slowly, drag
//                 to turn it.
//   Ghost         Your PB ghost hopping a small circle with its trail.
//   Hop           Your bunny hopping on the spot with its hop effect (drag to turn it).
//
// Thumbnails: requestThumb() queues a render (a knife in a finish, your fist in a pair of gloves, or for colourways,
// ghosts, trails and hats the same little model the unlock card shows: notify/item3d-scenes.ts); a few are drawn
// per frame into a corner of this same canvas and copied out to a small 2D canvas before the frame is drawn, so they
// share the hero's context and its compiled shaders (one context, no second GPU warm-up). They're cached per page by
// what they show, and stored across page loads and releases (thumb-store.ts, thumb-key.ts). How a thumbnail is drawn
// lives in ui/loadout-thumbs.ts, not here: that file is part of the stored thumbnails' look hash, this one isn't. No WebGL at all: the constructor throws and the view keeps its CSS swatches.
//
// Renders only while on screen and the tab is visible. Once its canvas leaves the DOM it's parked, not disposed: the next
// Loadout (or Support's preview) opened within PARK_MS takes it over (LoadoutStage.acquire) with its GL context, compiled
// shaders and built models, so opening the Loadout again costs a frame, not a context and every shader. Parked longer, it
// disposes itself (and the GL context). Bunny geometry (the bunny views, item thumbnails) is built in the prebuild worker
// (player/bunny/prebuild.ts) and item models' shaders compile in parallel before their thumbnail is drawn, so neither
// blocks a frame. Reduced motion: no sway, no turntable spin (dragging still turns it).
//
// Settings → Graphics → Loadout previews (Low and Lowest pick Still): Still draws the hero only while something changes
// (a hover, a pick, a drag and its fling, an inspect, a new knife's framing, thumbnails being drawn) and otherwise
// leaves the last frame up: no sway, no turntable, the hands held at their idle pose. The ghost and hop views play for a
// few seconds after each change, so the trail and the effect are on the frame they stop on.

import * as THREE from "three";
import { reportFault } from "../client-errors";
import { contextGpu, gpuLabel } from "../gpu-info";
import { notePhoneLoss } from "../graphics/light-models";
import { TOUCH_PLAY } from "../touch/mode";
import { DragVelocity } from "./drag-velocity";
import { prepareHeld, Viewmodel } from "../viewmodel/viewmodel";
import { KnifeShowcase, prewarmShowcase } from "../viewmodel/knives/showcase";
import { KNIVES, type KnifeDef } from "../viewmodel/knives/index";
import { carrot } from "../viewmodel/knives/carrot";
import { cosmeticsStill, cosmeticsStudio, FINISH_CODE, FINISH_LOD, specOf } from "../viewmodel/finishes/shader";
import { viewmodelGeometry } from "../viewmodel/mesh";
import { getGhostCosmetics, getHeldLoadout, getLoadout, getOutfit, getPlayerGlow, onOutfit } from "../player/cosmetics";
import { GLOVE_STYLE_IDS, gloveStyle, hiltSkin, type CosmeticLoadout, type GloveStyleId } from "../loadout";
import type { PlayerGlow } from "../player/glow-config";
import { prefs } from "./settings";
import { BunnyScene, type BunnyLook } from "./bunny-preview";
import type { PreviewSpec } from "../notify/item-preview";
import type { ItemScene } from "../notify/item3d-scenes";
import { compileModel, prebuildBunny, prebuildViewmodels } from "../player/bunny/prebuild";
import { parallelCompile, prepareHiddenDraws, warmIfNew } from "../graphics/warm-programs";
import { bunnyParts } from "../player/bunny/prebuild-parts";
import { hasBunnyGeometry } from "../player/bunny/mesh";
import { hasHatGeometry } from "../player/bunny/hats";
import { hasBackGeometry } from "../player/bunny/backs";
import { hasWear } from "../player/bunny/wear";
import { loadoutFor } from "../loadout";
import { menuIdleAllowed, onMenuMapStart } from "./menu-work";
import { loadThumb, pruneThumbs, saveThumb } from "./thumb-store";
import { beginThumb, copyThumb, crop, drawGloveThumb, drawItemThumb, drawKnifeThumb, endThumb, fit, itemCamera, knifeBasis, knifeOf, measure, NO_ATTACK, pad, putReadback, sampleOf, idleProbe, STAGE_CLEAR, STAGE_GL, still, thumbCamera, thumbSize, vmKnife, worldCamera, type Rect } from "./loadout-thumbs";
import { playerLookTier } from "../player/look-tier";
import { cosmeticsTier } from "../viewmodel/finishes/detail";
import { readyAnimRig, readyViewmodelAnims } from "../player/studio/loader";
import { playerContent } from "../content/player";
import { hash64, liveKey, thumbKey, THUMB_LOOK, type ThumbState } from "./thumb-key";
import { CamoStage, prewarmCamoGun } from "./camo-stage";
import { softwareContext } from "../gfx-auto";
import { sharedRenderer } from "../shared-gl";

/** First person and close-up (hands), your bunny, your ghost, your bunny hopping (hop effects); a gun in first person or from the side (Gun camo). */
export type StageView = "fp" | "close" | "bunny" | "ghost" | "hop" | "gun" | "gunside";
/** The views ui/bunny-preview.ts draws. */
const bunnyView = (v: StageView) => v === "bunny" || v === "ghost" || v === "hop";
const gunView = (v: StageView) => v === "gun" || v === "gunside";
const knifeView = (v: StageView) => v === "fp" || v === "close";
/** What the bunny views dress the bunny in (the knife, gloves and hat come from the loadout). */
export type StageLook = Pick<BunnyLook, "outfit" | "ghost" | "trail" | "shape" | "veil" | "playerGlow" | "previewGlow" | "facing" | "focus"> & {
  /** The Charm slot: the first-person view comes in on the hilt and the charm hanging from it (targetRect). */
  charm?: boolean;
};

export { THUMB_W, THUMB_H } from "./loadout-thumbs";

export type ThumbJob =
  | { key: string; kind: "knife"; knife: string; loadout: CosmeticLoadout; focus?: "hilt" }
  | { key: string; kind: "glove"; loadout: CosmeticLoadout }
  /** A colourway, ghost colour, trail or hat: the unlock card's model (built on demand, then dropped). */
  | { key: string; kind: "item"; spec: PreviewSpec; built?: ItemScene | null; scene?: ItemScene | null };

const FINISH_CODES = [...new Set(Object.values(FINISH_CODE))];
/** A knife thumbnail's program variant: its finish code and whether a hilt skin is on (KnifeShowcase.material). */
const knifeProgram = (l: CosmeticLoadout): string => `${FINISH_CODE[specOf(l).kind] ?? 0}|${hiltSkin(l.hilt) ? 1 : 0}`;
/** A knife thumbnail's models: the knife, its finish's program variant and the hilt (warmNext). */
const knifeParts = (j: { knife: string; loadout: CosmeticLoadout }): string => `${j.knife}|${knifeProgram(j.loadout)}|${j.loadout.hilt ?? ""}`;
/** The shortest frame the stage draws (~62 fps, as the menu background: attract.ts). */
const FRAME_MIN_MS = 1000 / 62;
/** Thumbnails drawn and waiting to be read back at once (gpuFree). Each read costs a frame about 1.5 ms of copying. */
const READS_AT_ONCE = 2;
/** Seconds of the idle sequence the hero loops (see drawFirstPerson). */
const IDLE_LOOP = 4.6;

/** Thumbnails, per page: they only depend on what they show. */
const thumbCache = new Map<string, HTMLCanvasElement>();
/** Item models kept drawn per kind (runJob), so their programs stay linked: one, the gun camos all of theirs. */
const KEEP_ITEMS: Partial<Record<PreviewSpec["kind"], number>> = { gun: 48 };
const MAX_THUMBS = 240;
/**
 * Thumbnails are also kept across page loads and releases (thumb-store.ts) under keys of everything they depend on
 * (thumb-key.ts). Not in dev (no look hashes). Medal / nameplate / frame / card tiles (text in the page's fonts) are kept
 * per build: this chunk's hashed URL.
 */
const BUILD = import.meta.env.DEV ? null : new URL(import.meta.url).pathname;
/** The hosted animation files' hashes (thumb-key.ts ThumbState.content), per content group. */
let contentOf: { group: unknown; key: string } | null = null;
function contentKey(): string {
  const c = playerContent();
  if (!c) return "";
  if (contentOf?.group !== c.group) {
    const files = c.group.files;
    contentOf = { group: c.group, key: hash64(Object.keys(files).sort().map((k) => `${k}:${files[k].sha256}`).join(",")) };
  }
  return contentOf.key;
}

/** How long a stage whose view closed/** How long a stage whose view closed waits to be taken over before it frees its GL context. */
const PARK_MS = 60_000;
/** Stages alive (attached or parked): acquire() takes one whose canvas left the page. */
const stages = new Set<LoadoutStage>();
function disposeStages(): void {
  for (const s of stages) s.dispose();
  // The loading animation can still have the old view attached when disposal runs.
  for (const c of thumbCache.values()) c.remove();
}
onMenuMapStart(disposeStages);

// Back in game (pointer locked): release previews even if a hidden menu still has its canvas attached.
if (typeof document !== "undefined")
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement) disposeStages();
  });

/** The bunny geometry (and headwear) for this look is built: the model can be made without blocking a frame. */
function bunnyReady(outfit: string | null | undefined, l: CosmeticLoadout): boolean {
  try {
    const p = bunnyParts(outfit, l);
    return hasBunnyGeometry(p.key) && (!p.hat || hasHatGeometry(p.hat)) && (!p.back || hasBackGeometry(p.back.key)) && (!p.wear || hasWear(p.wear.key));
  } catch {
    return true;
  }
}


const union = (a: Rect | null, b: Rect | null): Rect | null => (!a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
/** What's on the real screen of a rect (the arm and the grip run off its bottom / right edge in game). */
const onScreen = (r: Rect | null): Rect | null => (r ? [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(1, r[2]), Math.min(1, r[3])] : null);
/** How far below the real screen's bottom edge the preview may look to show the whole fist (fraction of its height). */
const FIST_MARGIN = 0.18;
/** `clipped` (on screen) with its bottom let back down to where `full` ends, up to FIST_MARGIN past the edge. */
const belowEdge = (clipped: Rect | null, full: Rect | null): Rect | null =>
  clipped && full ? [clipped[0], clipped[1], clipped[2], Math.max(clipped[3], Math.min(1 + FIST_MARGIN, full[3]))] : clipped;

export class LoadoutStage {
  readonly canvas: HTMLCanvasElement;
  /** Called when the view changes (the toggle follows it). */
  onView: ((v: StageView) => void) | null = null;
  private renderer: THREE.WebGLRenderer;
  private world = worldCamera();
  private vm: Viewmodel;
  /** Always idle: framing bounds and glove thumbnails. */
  private probe: Viewmodel;
  private show = new KnifeShowcase();
  private thumbShow = new KnifeShowcase();
  private closeScene = new THREE.Scene();
  private thumbScene = new THREE.Scene();
  private closeCam = new THREE.PerspectiveCamera(24, 1, 0.5, 400);
  private thumbCam = thumbCamera();
  private itemCam = itemCamera();
  private shown: CosmeticLoadout;
  private look: StageLook = { outfit: null, ghost: null, trail: null, veil: false };
  private bunny: BunnyScene | null = null;
  /** The Gun camo tab's guns (ui/camo-stage.ts), made the first time it opens. */
  private guns: CamoStage | null = null;
  /** Item thumbnails being built (a couple at a time). */
  private building = 0;
  private viewMode: StageView = "fp";
  private raf = 0;
  private last = 0;
  private t = 0;
  private visible = true;
  private disposed = false;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Loadout previews: Still (see the top of the file). */
  private get still(): boolean {
    return prefs.get().graphics.loadoutPreviews === "still";
  }
  /** No sway, spin or flourish: reduced motion, or Still. */
  private get calm(): boolean {
    return this.reduced || this.still;
  }
  /** Still: frames are drawn until then (ms, performance.now) after any change (kick), longer for the ghost and hop views. */
  private playUntil = 0;
  private host: HTMLElement | null = null;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private offOutfit: () => void;
  private parkTimer = 0;
  private warmed = false;
  /** The hands' glow shells were asked for (display). */
  private glowShells = false;
  /** The latest display() whose bunny was waiting for the worker (an older one finishing late is dropped). */
  private bunnyWant = 0;
  private offHost: (() => void) | null = null;
  private w = 1;
  private h = 1;
  // First-person framing (fractions of the virtual 16:9 screen).
  private rect: Rect | null = null;
  private boundsCache = new Map<string, Rect>();
  // Look-around (first person) and turntable (close-up) state.
  private lookYaw = 0;
  private lookPitch = 0;
  private spin = 0.35;
  private spinV = 0;
  /** Release velocity of drags (drag-velocity.ts). */
  private dragVel = new DragVelocity();
  /** Seconds left of the settle after the close-up's knife changes (a fling doesn't carry onto the next knife). */
  private settle = 0;
  private shownKnife: unknown = undefined;
  private tilt = 0.08;
  private tiltV = 0;
  private dragging: { x: number; y: number; id: number } | null = null;
  private idleSpin = 0;
  private inspectHeld = false;
  // Thumbnails.
  private jobs: ThumbJob[] = [];
  /** The last item model drawn per kind (see runJob). */
  private lastItem = new Map<string, ItemScene[]>();
  private waiting = new Map<string, ((c: HTMLCanvasElement) => void)[]>();
  /** Thumbnails being looked up in the store (thumb-store.ts). */
  private looking = new Set<string>();

  /**
   * The Loadout's stage in `host`: a parked one (its canvas left the page: a closed Loadout, the screen being replaced)
   * taken over, else a new one. Throws without WebGL.
   */
  static acquire(host: HTMLElement, initial: CosmeticLoadout): LoadoutStage {
    for (const s of stages) {
      if (s.disposed) continue;
      if (s.renderer.getContext().isContextLost()) {
        if (!s.canvas.isConnected) s.dispose();
        continue;
      }
      if (s.canvas.isConnected) continue;
      s.attach(host, initial);
      return s;
    }
    return new LoadoutStage(host, initial);
  }

  constructor(host: HTMLElement, initial: CosmeticLoadout) {
    // (The game's context says so already: no context of our own made for nothing, ~1.5 s on SwiftShader.)
    const game = sharedRenderer();
    if (game && softwareContext(game.getContext())) throw new Error("software WebGL");
    this.canvas = document.createElement("canvas");
    this.canvas.className = "lo-canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, ...STAGE_GL });
    // Software GL (SwiftShader, llvmpipe: a blocklisted GPU, hardware acceleration off): no stage, the tiles keep their
    // swatches. There every stage frame and every new shader held up the whole page for seconds.
    if (softwareContext(this.renderer.getContext())) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      throw new Error("software WebGL");
    }
    // A phone whose graphics stop here draws light from now on (graphics/light-models.ts), and says so.
    const gpu = TOUCH_PLAY ? contextGpu(this.renderer.getContext()) : "";
    if (TOUCH_PLAY) this.canvas.addEventListener("webglcontextlost", () => {
      if (this.disposed) return;
      notePhoneLoss();
      reportFault(`WebGL context lost in the Loadout on ${gpuLabel(gpu)}, view ${this.viewMode}`);
    });
    // No shader info logs: each program's first use then asks the GPU process once instead of four times, and every one
    // of those waits for what it has queued (the same shaders are checked in game).
    this.renderer.debug.checkShaderErrors = false;
    // Its models' programs are each drawn once off screen before they show (prebuild.ts compileModel): the framebuffer
    // that takes those draws is made now, while the new context has nothing queued.
    prepareHiddenDraws(this.renderer);
    this.renderer.setClearColor(STAGE_CLEAR.color, STAGE_CLEAR.alpha);
    this.shown = initial;
    this.vm = new Viewmodel();
    this.vm.setVisible(true);
    this.probe = idleProbe(new Viewmodel());
    this.closeScene.add(this.show.root);
    this.thumbScene.add(this.thumbShow.root);
    const outfit = getOutfit();
    this.show.setColours(outfit);
    this.thumbShow.setColours(outfit);
    this.offOutfit = onOutfit((id) => {
      this.show.setColours(id);
      this.thumbShow.setColours(id);
    });
    this.ro = new ResizeObserver(() => this.resize());
    this.io = new IntersectionObserver((e) => {
      if (!this.canvas.isConnected) return this.park();
      this.visible = e.some((x) => x.isIntersecting);
      this.kick();
    });
    stages.add(this);
    this.attach(host, initial);
  }

  /** Into a (new) view's host: the canvas, its observers and drag; what it shows comes from the view (display / setView). */
  private attach(host: HTMLElement, initial: CosmeticLoadout): void {
    clearTimeout(this.parkTimer);
    this.detach();
    this.host = host;
    host.prepend(this.canvas);
    host.dataset.view = this.viewMode;
    this.visible = true;
    this.lookYaw = this.lookPitch = 0;
    this.dragging = null;
    if (this.bunny) this.bunny.dragging = false;
    this.inspectHeld = false;
    this.display(initial);
    this.ro.observe(host);
    this.io.observe(this.canvas);
    document.addEventListener("visibilitychange", this.onVis);
    this.offHost = this.bindDrag(host);
    this.resize();
    if (!this.warmed) (this.warmed = true), this.warm();
    this.kick();
  }

  /**
   * The view closed (its canvas left the page): stop drawing, drop its thumbnail requests and listeners, and wait
   * PARK_MS for another view to take the stage over before disposing it.
   */
  private park(): void {
    if (this.disposed || this.canvas.isConnected) return;
    this.detach();
    // One parked stage is plenty (a second one goes now), and none while the game has the mouse.
    if (!menuIdleAllowed() || this.renderer.getContext().isContextLost()) return this.dispose();
    for (const s of stages) if (s !== this && !s.disposed && !s.canvas.isConnected) return this.dispose();
    clearTimeout(this.parkTimer);
    this.parkTimer = window.setTimeout(() => !this.canvas.isConnected && this.dispose(), PARK_MS);
  }

  /** Off the current view: no drawing, observers, listeners or pending thumbnails. */
  private detach(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro.disconnect();
    this.io.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    this.offHost?.();
    this.offHost = null;
    this.host = null;
    this.onView = null;
    this.dropThumbs();
    this.bunnyWant++;
    // Cached thumbnails sit in the closed view's tiles (loadout-view.ts paintThumb moves them in): take them out, or
    // each would keep that whole view alive through its parent.
    for (const c of thumbCache.values()) if (!c.isConnected) c.remove();
  }

  get alive(): boolean {
    return !this.disposed;
  }

  get view(): StageView {
    return this.viewMode;
  }

  /**
   * What the hero shows (your equipped loadout, or with the hovered item swapped in; `look`: the colourway and ghost /
   * trail colours for the bunny views). Cheap to call often.
   */
  display(l: CosmeticLoadout, look?: StageLook): void {
    if (this.disposed) return;
    this.shown = l;
    if (look) this.look = { ...look };
    // The first-person views show the glow being edited too (ui/player-glow-controls.ts), as the bunny does.
    this.vm.glowOverride = this.look?.playerGlow;
    // A glow on the hands needs each knife's glow shell (its smoothed normals: ~50 ms a knife at 4x CPU, in the frame a
    // hovered knife first showed): built in the prebuild worker, once a glow is shown.
    if (!this.glowShells && handsGlow(this.vm.glowOverride === undefined ? getPlayerGlow() : this.vm.glowOverride)) {
      this.glowShells = true;
      void prebuildViewmodels(vmPairs(l), true);
    }
    const k = knifeOf(l.knife);
    // A different knife up close settles first: the spin from the last one eases out quickly, the tilt comes back level.
    if (k !== this.shownKnife && this.shownKnife !== undefined && !this.dragging) this.settle = 0.45;
    this.shownKnife = k;
    this.vm.setKnife(vmKnife(k));
    this.vm.setLoadout(l);
    this.show.setKnife(k);
    this.show.setFinish(specOf(l));
    this.show.setHilt(hiltSkin(l.hilt));
    this.lookRevision++;
    this.guns?.setLoadout(l, this.look.outfit);
    this.showBunny();
    this.kick();
  }

  /** The gun on the Gun camo stage: its name, after stepping `by` guns (0: the current one). */
  stepGun(by: number): string {
    this.guns ??= new CamoStage(this.shown);
    if (by) this.guns.step(by);
    this.guns.setLoadout(this.shown, this.look.outfit);
    this.guns.prepare(this.shown);
    this.kick();
    return this.guns.gun.name;
  }

  /**
   * The bunny takes the look shown. A look whose geometry isn't built yet (a colourway or hat hovered for the first
   * time) is built in the worker first; the bunny keeps the last look meanwhile (a frame or two), instead of the frame
   * freezing while it's built here.
   */
  private showBunny(): void {
    const b = this.bunny;
    if (!b) return;
    const want = ++this.bunnyWant;
    const look = this.bunnyLook();
    const outfit = look.mode === "ghost" ? null : look.outfit;
    if (bunnyReady(outfit, look.loadout)) return b.set(look);
    void prebuildBunny(outfit, look.loadout).then(() => {
      if (want !== this.bunnyWant || this.bunny !== b || this.disposed) return;
      b.set(this.bunnyLook());
      this.kick();
    });
  }

  private bunnyLook(): BunnyLook {
    return { mode: this.viewMode === "ghost" ? "ghost" : this.viewMode === "hop" ? "hop" : "solid", ...this.look, loadout: this.shown };
  }

  setView(v: StageView): void {
    if (v === this.viewMode || this.disposed) return;
    this.viewMode = v;
    if (this.host) this.host.dataset.view = v;
    if (v === "close") this.spinV = 2.2; // a little turn on the way in
    if (gunView(v)) {
      this.guns ??= new CamoStage(this.shown);
      this.guns.setLoadout(this.shown, this.look.outfit);
      if (v === "gunside") this.guns.spinV = 2.2;
    }
    if (bunnyView(v)) {
      if (this.bunny) this.showBunny();
      else (this.bunny = new BunnyScene(this.bunnyLook())), this.bunny.setTint(...this.tintNow);
    }
    this.onView?.(v);
    this.kick();
  }

  /** Plays the knife's inspect (first person; from the close-up it switches back first; not in the bunny views). */
  inspect(): void {
    if (this.disposed || bunnyView(this.viewMode)) return;
    if (gunView(this.viewMode)) {
      if (this.viewMode !== "gun") this.setView("gun");
      this.guns?.inspect();
      return this.kick();
    }
    if (this.viewMode !== "fp") this.setView("fp");
    this.vm.inspect();
    this.kick();
  }

  /** The inspect key is held (hold-to-loop tricks). */
  holdInspect(held: boolean): void {
    this.inspectHeld = held;
  }

  /** The bunny views' floor in the shown item's rarity colour (strength 0..1; quiet for common items). */
  tint(color: string | null, strength = 1): void {
    this.tintNow = [color, strength];
    this.bunny?.setTint(color, strength);
    this.kick();
  }
  private tintNow: [string | null, number] = [null, 1];

  /** A small confirm when something is equipped: a draw for a knife, an inspect for a finish or a hilt, a spin up close. */
  flourish(kind: string): void {
    if (this.disposed || this.calm) return;
    if (bunnyView(this.viewMode)) {
      this.bunny?.flourish();
      this.kick();
      return;
    }
    if (this.viewMode === "close" || this.viewMode === "gunside") {
      if (this.viewMode === "gunside" && this.guns) this.guns.spinV += 5;
      else this.spinV += 7.5;
      this.kick();
      return;
    }
    if (this.viewMode === "gun") {
      this.guns?.inspect();
      this.kick();
      return;
    }
    if (kind === "knife") this.vm.draw();
    else if (kind === "finish" || kind === "hilt") this.vm.inspect();
    this.kick();
  }

  // -------------------------------------------------------------------------------------------
  // Thumbnails

  /** A cached thumbnail, or null (then requestThumb). */
  static cached(key: string): HTMLCanvasElement | null {
    return thumbCache.get(key) ?? null;
  }

  /** A thumbnail drawn (or loaded) this visit, or null. */
  cachedThumb(key: string): HTMLCanvasElement | null {
    return thumbCache.get(key) ?? null;
  }

  /** What a thumbnail drawn now depends on besides what it shows (thumb-key.ts ThumbState). */
  thumbState(): ThumbState {
    const { tw, th } = thumbSize(this.canvas.width, this.canvas.height);
    const p = prefs.get();
    return {
      w: tw,
      h: th,
      pixelRatio: this.renderer.getPixelRatio(),
      antialias: !!this.renderer.getContext().getContextAttributes()?.antialias,
      lookTier: playerLookTier(),
      cosTier: cosmeticsTier(),
      still: cosmeticsStill(),
      studio: cosmeticsStudio(),
      finishLod: FINISH_LOD,
      reducedMotion: this.reduced,
      graphics: p.graphics,
      viewmodel: p.viewmodel,
      firstPersonRobe: p.firstPersonRobe,
      firstPersonGlow: p.firstPersonGlow,
      showPlayerGlow: p.showPlayerGlow,
      showHopFx: p.showHopFx,
      outfit: getOutfit(),
      glow: getPlayerGlow(),
      heldLoadout: getHeldLoadout(),
      ghost: getGhostCosmetics(),
      animRig: !!readyAnimRig(),
      vmAnims: !!readyViewmodelAnims(),
      content: contentKey(),
    };
  }

  /** A thumbnail's key in the store (thumb-key.ts), or null when it isn't stored (dev). */
  private storedKey(job: ThumbJob): string | null {
    return thumbKey(job, this.thumbState(), THUMB_LOOK, BUILD);
  }

  requestThumb(job: ThumbJob, done: (c: HTMLCanvasElement) => void): void {
    const hit = thumbCache.get(job.key);
    if (hit) return done(hit);
    const list = this.waiting.get(job.key);
    if (list) return void list.push(done);
    this.waiting.set(job.key, [done]);
    const sk = this.storedKey(job);
    if (!sk) return this.queueThumb(job);
    // Stored from an earlier visit (this release or an earlier one that drew it the same): shown without drawing
    // anything; else queued to draw. Stored ones another release can't show are pruned once, in idle time.
    void pruneThumbs((k) => liveKey(k, THUMB_LOOK, BUILD));
    this.looking.add(job.key);
    void loadThumb(sk).then((c) => {
      this.looking.delete(job.key);
      if (this.disposed || !this.waiting.has(job.key)) return;
      if (!c) return this.queueThumb(job);
      this.deliver(job.key, c);
    });
  }

  private queueThumb(job: ThumbJob): void {
    this.jobs.push(job);
    this.kick();
  }

  /** A finished thumbnail: cached for the page and handed to the tiles waiting for it. */
  private deliver(key: string, c: HTMLCanvasElement): void {
    if (thumbCache.size >= MAX_THUMBS) thumbCache.delete(thumbCache.keys().next().value!);
    thumbCache.set(key, c);
    const cbs = this.waiting.get(key) ?? [];
    this.waiting.delete(key);
    for (const cb of cbs) cb(c);
  }

  /**
   * Knife thumbnails' programs (knifeProgram: the finish and hilt variant), compiled before the first thumbnail that
   * needs one draws: true once ready, false while compiling. Drawn first in a frame, a new program's first-use check
   * waited inside that frame for the GPU process (0.1-0.2 s a program on Metal, more on SwiftShader).
   */
  private knifeWarm = new Map<string, boolean>();
  /** Knife thumbnails' whole scene (knifeParts: the knife, its finish and hilt) compiled: their thumbnails may draw. */
  private partsWarm = new Set<string>();
  /**
   * A thumbnail's GPU step under way: a program compiling, or a drawn thumbnail being read back. Without
   * KHR_parallel_shader_compile (SwiftShader) there's one at a time: each of them ends in a call that waits for
   * everything queued in the GPU process by then (a first-use check, getBufferSubData), and with another thumbnail's
   * draw queued that included its shader's first-draw compile, ~1.3 s a program (research/PERF-LOADOUT-0.0.38.md).
   */
  private compiling = 0;
  private serial(): boolean {
    return !parallelCompile(this.renderer);
  }
  /**
   * Whether a thumbnail may start a GPU step now (see compiling). Where programs compile in parallel (any hardware GL)
   * READS_AT_ONCE thumbnails may be in flight: each has its own pixel buffer and they share the frame's fence, so a slot
   * opened for the first time fills in half the frames. One at a time without it (SwiftShader), as before.
   */
  private gpuFree(): boolean {
    return this.serial() ? !this.reading && !this.compiling : this.reading < READS_AT_ONCE;
  }

  /** Compiles the next queued thumbnail's programs that aren't ready (one at a time); their thumbnails draw after. */
  private warmNext(): void {
    if (this.disposed || this.compiling || (this.serial() && this.reading)) return;
    for (const job of this.jobs) {
      if (job.kind === "knife") {
        const key = knifeProgram(job.loadout);
        if (this.knifeWarm.get(key) === true && !this.partsWarm.has(knifeParts(job))) {
          // The finish's program is ready: the rest of this knife and hilt (a hilt's own pieces have programs of their
          // own) compiled before its thumbnail draws too. Linked in the thumbnail's frame they held up the Hilt tab's
          // first frames (0.1-0.2 s each at 4x CPU).
          const parts = knifeParts(job);
          const s = this.thumbShow;
          s.setKnife(knifeOf(job.knife));
          s.setFinish(specOf(job.loadout));
          s.setHilt(hiltSkin(job.loadout.hilt));
          // What a chase design adds to this knife, made in the worker (viewmodel/chase/prepared.ts).
          if (s.waiting) {
            this.compiling++;
            void s.waiting.finally(() => {
              this.compiling--;
              this.kick();
            });
            return;
          }
          // (Without KHR_parallel_shader_compile every probe would wait on a fence: drawn as before there.)
          const wait = this.serial() ? null : warmIfNew(this.renderer, this.thumbScene, this.thumbCam, this.thumbScene);
          if (!wait) {
            this.partsWarm.add(parts);
            continue;
          }
          this.compiling++;
          void wait
            .catch(() => {})
            .finally(() => {
              this.partsWarm.add(parts);
              this.compiling--;
              this.kick();
            });
          return;
        }
        if (this.knifeWarm.has(key)) continue;
        this.knifeWarm.set(key, false);
        const [code, hilt] = key.split("|");
        this.compiling++;
        void this.thumbShow
          .precompile(this.renderer, this.thumbCam, [Number(code)], hilt === "1", async () => !this.disposed)
          .catch(() => {})
          .finally(() => {
            this.knifeWarm.set(key, true);
            this.compiling--;
            this.kick();
          });
        return;
      }
      if (job.kind === "item" && job.built && !job.scene) {
        const built = job.built;
        this.compiling++;
        // Its shaders compile in parallel (KHR_parallel_shader_compile) before the thumbnail draws it.
        void compileModel(this.renderer, built.scene, this.itemCam, built.scene, this.serial() ? 30000 : 1500).finally(() => {
          this.compiling--;
          if (this.disposed || !this.jobs.includes(job)) built.dispose();
          else job.scene = built;
          this.kick();
        });
        return;
      }
    }
  }

  /** Builds the next queued item models (two at a time, in idle time); their thumbnails draw once they're ready. */
  private buildItems(): void {
    for (const job of this.jobs) {
      if (this.building >= 2) break;
      if (job.kind !== "item" || job.built !== undefined) continue;
      job.built = null;
      this.building++;
      void Promise.all([import("../notify/item3d-scenes"), prebuildItem(job.spec)])
        .then(([m]) => (this.disposed || !this.jobs.includes(job) ? null : m.buildItemScene(job.spec)))
        .then(
          (scene) => {
            if (!scene) return;
            if (this.disposed || !this.jobs.includes(job)) return scene.dispose();
            job.built = scene;
          },
          () => (this.jobs = this.jobs.filter((j) => j !== job)),
        )
        .finally(() => {
          this.building--;
          this.buildItems();
          this.kick();
        });
    }
    this.warmNext();
  }

  /** Drops queued thumbnails nobody shows any more (slot switched). */
  cancelThumbs(keep: (key: string) => boolean): void {
    for (const k of this.looking) if (!keep(k)) this.waiting.delete(k);
    this.jobs = this.jobs.filter((j) => keep(j.key) || (this.waiting.delete(j.key), j.kind === "item" && j.built?.dispose(), false));
  }

  /** The next job that can draw now (item models only once built). */
  private nextJob(): ThumbJob | null {
    const i = this.jobs.findIndex((j) => (j.kind === "item" ? !!j.scene : j.kind === "knife" ? this.knifeWarm.get(knifeProgram(j.loadout)) === true && this.partsWarm.has(knifeParts(j)) : this.gloveReady(j.loadout)));
    return i < 0 ? null : this.jobs.splice(i, 1)[0];
  }

  /** Whether a glove tile's hand and knife have all they draw (viewmodel/chase/prepared.ts); draws again once they do. */
  private gloveReady(l: CosmeticLoadout): boolean {
    const wait = prepareHeld(vmKnife(knifeOf(l.knife)), l, true);
    if (wait) void wait.then(() => this.kick());
    return !wait;
  }

  private runJob(job: ThumbJob): void {
    const r = this.renderer;
    const bw = this.canvas.width, bh = this.canvas.height;
    // Its stored key with the state it's drawn in (an animation finishing loading later doesn't relabel it).
    const sk = this.storedKey(job);
    const { tw, th } = beginThumb(r, bw, bh);
    if (job.kind === "knife") drawKnifeThumb(r, this.thumbShow, this.thumbScene, this.thumbCam, job.knife, job.loadout, job.focus);
    else if (job.kind === "glove") drawGloveThumb(r, this.probe, this.world, job.loadout, tw, th);
    else if (job.scene) {
      drawItemThumb(r, this.itemCam, job.scene, job.spec);
      // Disposed once the next model of its kind has drawn: disposing it now would release its shader programs, and
      // the next colourway / hat would compile the same ones again. Gun camos keep more: their programs differ by
      // pattern, stamp and sheen, so the next camo often didn't share the last one's and a later one linked it again
      // (9 of 30 links on the Gun camo tab). A gun scene is one material on the shared gun geometry.
      const kept = this.lastItem.get(job.spec.kind) ?? [];
      kept.push(job.scene);
      this.lastItem.set(job.spec.kind, kept);
      while (kept.length > (KEEP_ITEMS[job.spec.kind] ?? 1)) kept.shift()!.dispose();
    }
    const out = document.createElement("canvas");
    out.width = tw;
    out.height = th;
    // A software canvas, like the tiles it's painted into (loadout-view.ts paintThumb): the copy out of WebGL is the one
    // readback, and painting it into a tile again (a category opened twice, the Loadout reopened) is a CPU blit instead
    // of another GPU readback per tile.
    const done = () => {
      if (this.disposed) return;
      if (sk) saveThumb(sk, out);
      this.deliver(job.key, out);
    };
    if (!this.readBack(out, tw, th, done)) {
      copyThumb(out, this.canvas, tw, th);
      done();
    }
    endThumb(r, bw, bh);
  }

  /** Thumbnail readbacks still in flight (readBack). */
  private reading = 0;
  /** Their pixel-pack buffers, each with the fence that follows its frame (fenceReads) once that frame is drawn. */
  private reads: { buf: WebGLBuffer; w: number; h: number; out: HTMLCanvasElement; done: () => void; sync: WebGLSync | null }[] = [];
  private readPoll = 0;

  /**
   * Copies the canvas's bottom-left `w` x `h` (a thumbnail just drawn there) into `out` without waiting on the GPU: the
   * pixels go into a pixel-pack buffer; a fence goes in after the rest of the frame (the hero) is drawn; and once it has
   * signaled, at the start of a later frame before anything new is drawn (or between tasks while the stage isn't
   * drawing), they're read and put into `out`, then `done`. Reading a buffer (getBufferSubData) is a round trip that
   * waits for everything queued in the GPU process: read then, there's nothing left to wait for.
   * drawImage(webgl canvas) only recorded the copy: the 2D canvas read the pixels back when it was next used (the
   * thumbnail's save, the tile's paint), and that read waited on the main thread for everything the GPU process had
   * queued by then: the hero's frames, other thumbnails, shaders still compiling. On SwiftShader that was seconds per
   * thumbnail (research/PERF-LOADOUT-0.0.38.md). The pixels are the same: the drawing buffer's (resolved,
   * premultiplied) values, put back premultiplied (unpremultiplying here and premultiplying in putImageData is exact).
   * False without WebGL 2 (then the caller copies as before).
   */
  private readBack(out: HTMLCanvasElement, w: number, h: number, done: () => void): boolean {
    const gl = this.renderer.getContext();
    if (!(typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext) || this.renderer.getRenderTarget()) return false;
    const buf = gl.createBuffer();
    if (!buf) return false;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.reading++;
    this.reads.push({ buf, w, h, out, done, sync: null });
    return true;
  }

  /** After a frame is drawn: a fence for the readbacks it started. */
  private fenceReads(): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!this.reads.some((r) => !r.sync)) return;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    for (const r of this.reads) if (!r.sync) r.sync = sync;
    // While the stage draws, frames collect them (collectReads); this covers a stage that stopped drawing.
    clearTimeout(this.readPoll);
    const poll = () => {
      if (this.raf || !this.reads.length) return;
      this.collectReads();
      if (this.reads.length) this.readPoll = window.setTimeout(poll, 16);
    };
    this.readPoll = window.setTimeout(poll, 50);
  }

  /** The readbacks whose fence has signaled: read, into their canvases (call before drawing anything new). */
  private collectReads(): void {
    if (!this.reads.length) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const lost = this.disposed || gl.isContextLost();
    const signaled = new Map<WebGLSync, boolean>();
    const left: typeof this.reads = [];
    for (const r of this.reads) {
      let ok = false;
      if (!lost && r.sync) {
        if (!signaled.has(r.sync)) signaled.set(r.sync, gl.getSyncParameter(r.sync, gl.SYNC_STATUS) === gl.SIGNALED);
        ok = signaled.get(r.sync)!;
      }
      if (!lost && !ok) {
        left.push(r);
        continue;
      }
      this.reading--;
      if (lost) continue;
      const { w, h } = r;
      const px = new Uint8Array(w * h * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, r.buf);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(r.buf);
      putReadback(r.out, px, w, h);
      r.done();
    }
    if (!lost) for (const [sync] of signaled) if (!left.some((r) => r.sync === sync)) gl.deleteSync(sync);
    this.reads = left;
  }

  // -------------------------------------------------------------------------------------------
  // Framing

  /** The idle framing for the knife the hero shows (cached per knife and viewmodel settings). */
  private targetRect(): Rect {
    const v = prefs.get().viewmodel;
    const k = knifeOf(this.shown.knife);
    // The Charm slot comes in on the hilt and the charm: framed where this charm hangs on this knife and hilt.
    const l = this.shown;
    const charm = this.look.charm && l.charm ? `|charm:${l.charm}:${l.charmLength ?? ""}:${l.charmSize ?? ""}:${l.charmPommel ? "p" : "g"}:${l.hilt ?? ""}` : "";
    const key = `${k.id}|${v.hand}|${v.fov}|${v.x}|${v.y}|${v.z}|${this.probe.animSource}|${this.w}x${this.h}${charm}`;
    let rect = this.boundsCache.get(key);
    if (!rect && charm) {
      this.probe.setKnife(vmKnife(k));
      this.probe.setLoadout(l);
      this.probe.seek("idle", 0);
      // A second of stillness first: the charm comes to rest where it hangs (its cord starts out straight).
      for (let i = 0; i < 60; i++) this.probe.update(1 / 60, still(0, 0), NO_ATTACK);
      const m = measure(this.renderer, this.probe, this.world, this.shown.charmSize);
      this.probe.seek("idle", 0);
      const b = union(m.charm, onScreen(m.knife)) ?? union(m.knife, m.hand);
      // Nearly twice as close as the knife's own framing: the charm is a tenth of the screen tall in game.
      if (b) this.boundsCache.set(key, (rect = fit(pad(b, 0.5, 0.45), this.w / this.h, 0.36, [0.5, 0.52])));
    }
    if (!rect) {
      this.probe.setKnife(vmKnife(k));
      this.probe.setLoadout(this.shown);
      this.probe.update(0, still(0, 0), NO_ATTACK);
      const m = measure(this.renderer, this.probe, this.world, this.shown.charmSize);
      // The whole blade, wherever it goes; the fist and grip as far as the screen shows them in game, plus up to
      // FIST_MARGIN below its bottom edge, so a low framing (v0.0.6's default) still shows the whole fist.
      const grip = belowEdge(onScreen(union(m.knife, m.hand)), union(m.knife, m.hand));
      const b = union(m.blade, grip) ?? [0.4, 0.3, 1, 1];
      // Room around the fist and blade, the knife in the middle (the nameplate is small, top left).
      rect = fit(pad(b, 0.16, 0.2), this.w / this.h, 0.62, [0.5, 0.54]);
      // Never look past the bottom / right edge of the real screen (the arm, the other hand and the grip run off it
      // there in game), unless the blade itself goes past it, or the fist does (by at most FIST_MARGIN).
      const maxY = Math.max(1, (m.blade?.[3] ?? 0) + 0.04, (grip?.[3] ?? 0) + (grip && grip[3] > 1 ? 0.02 : 0)), maxX = Math.max(1, (m.blade?.[2] ?? 0) + 0.04);
      // (But only so far: the knife's centre stays in the upper two thirds / left 70% of the view.)
      const H = rect[3] - rect[1], W = rect[2] - rect[0];
      const dy = Math.min(rect[3] - maxY, Math.max(0, (0.66 - ((b[1] + b[3]) / 2 - rect[1]) / H) * H));
      const dx = Math.min(rect[2] - maxX, Math.max(0, (0.7 - ((b[0] + b[2]) / 2 - rect[0]) / W) * W));
      if (dy > 0) (rect[1] -= dy), (rect[3] -= dy);
      if (dx > 0) (rect[0] -= dx), (rect[2] -= dx);
      this.boundsCache.set(key, rect);
    }
    if (this.vm.inspects.active) rect = scaleRect(rect, 1.22);
    return rect;
  }

  // -------------------------------------------------------------------------------------------
  // Frame

  private resize(): void {
    if (!this.host || this.disposed) return;
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    // Device pixels: up to 1.5x (it's antialiased and redrawn every frame: past that an integrated GPU pays a lot for
    // little), and no more than ~2.5 megapixels on very large screens.
    const pr = Math.max(1, Math.min(Math.max(1, devicePixelRatio), 1.5, Math.sqrt(2_500_000 / (w * h))));
    // Same size: nothing to do. Setting a WebGL canvas's size, even to the one it has, reallocates its drawing buffer,
    // which waits for the GPU process (0.6 s on open at 4x CPU, behind the shaders compiling): the ResizeObserver's
    // first call always comes with the size attach() already set.
    if (w === this.w && h === this.h && pr === this.renderer.getPixelRatio()) return;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.w = w;
    this.h = h;
    this.rect = null;
    this.frame(0);
  }

  private frame(dt: number, now = performance.now()): void {
    if (this.disposed || this.renderer.getContext().isContextLost()) return;
    if (this.bunny) this.bunny.still = this.still;
    this.t += dt;
    this.collectReads();
    this.thumbDrawn = false;
    // A few thumbnails first (into a corner, copied out), then the hero over the whole canvas.
    // (Not while the hero waits for its programs: they are drawn into the canvas, and its last picture stays up.)
    if (this.jobs.length && !(this.lookWaits && knifeView(this.viewMode)) && this.canvas.width >= 160 && this.canvas.height >= 100) {
      this.buildItems();
      const t0 = performance.now();
      // One thumbnail in flight: the next is drawn once the last one's pixels are read. Reading them (getBufferSubData)
      // is a round trip that waits for everything queued in the GPU process by then; with another thumbnail queued
      // behind it, that was its shader's first-draw compile too (~1.3 s a program on SwiftShader).
      for (let job = this.gpuFree() ? this.nextJob() : null; job; job = performance.now() - t0 < 6 && this.gpuFree() ? this.nextJob() : null) (this.thumbDrawn = true), this.runJob(job);
    }
    if (this.viewMode === "fp") this.drawFirstPerson(dt);
    else if (this.viewMode === "close") this.drawCloseUp(dt);
    else if (this.viewMode === "gun") this.guns?.drawFirstPerson(this.renderer, dt, this.w, this.h, this.calm, this.still && now >= this.playUntil);
    else if (this.viewMode === "gunside") this.guns?.drawSide(this.renderer, dt, this.w, this.h, this.calm, !!this.dragging);
    else this.drawBunny(dt);
    if (!knifeView(this.viewMode)) this.drawnView = this.viewMode;
    this.fenceReads();
  }

  private drawBunny(dt: number): void {
    const b = this.bunny;
    this.renderer.clear();
    if (!b) return;
    b.advance(dt);
    // A new bunny scene's programs compile in parallel before its first frame (as the hands', drawFirstPerson).
    if (this.bunnyReady !== b) {
      if (this.bunnyCompiling !== b) {
        this.bunnyCompiling = b;
        this.bunnyRevision = b.revision;
        void b.compile(this.renderer).finally(() => {
          if (this.bunnyCompiling === b) this.bunnyReady = b;
          this.kick();
        });
      }
      return;
    }
    // A new look (the ghost, another hat): any programs it adds compile first, the same way (none new: drawn now).
    if (this.bunnyRevision !== b.revision) {
      this.bunnyRevision = b.revision;
      const wait = b.warmNew(this.renderer);
      if (wait) {
        this.bunnyReady = null;
        void wait.catch(() => {}).finally(() => {
          if (this.bunnyCompiling === b) this.bunnyReady = b;
          this.kick();
        });
        return;
      }
    }
    b.render(this.renderer, this.w, this.h);
  }
  private bunnyReady: BunnyScene | null = null;
  private bunnyCompiling: BunnyScene | null = null;
  private bunnyRevision = -1;

  private drawFirstPerson(dt: number): void {
    // Look-around: a slow wander (not with reduced motion) plus the drag, easing back when let go.
    const ease = 1 - Math.exp(-dt * 2.5);
    if (!this.dragging) {
      this.lookYaw -= this.lookYaw * ease;
      this.lookPitch -= this.lookPitch * ease;
    }
    const wander = this.calm ? 0 : 1;
    const yaw = Math.sin(this.t * 0.5) * 6 * wander + this.lookYaw;
    const pitch = 2 + Math.sin(this.t * 0.33) * 3 * wander + this.lookPitch;
    // (Still: the hands hold their pose between changes; an inspect or a draw plays out.)
    const vmo = this.vm as unknown as { action: string };
    const held = this.still && vmo.action === "idle" && !this.vm.inspects.active && !this.inspectHeld;
    this.vm.update(held ? 0 : dt, still(yaw, pitch), { ...NO_ATTACK, inspect: this.inspectHeld });
    // v_knife_t's 12.5 s idle turns the fist over about halfway through (a fidget that hides most blades): the hero
    // loops its calm first seconds instead (they barely move, so the restart doesn't show).
    const vm = this.vm as unknown as { action: string; actionT: number };
    if (vm.action === "idle" && vm.actionT > IDLE_LOOP && !this.vm.inspects.active) {
      this.vm.seek("idle", 0.4);
      this.vm.timeScale = 1;
    }
    // The first time in this context: its programs compile in parallel first (the 70 kB hands shader linked inside a
    // frame froze the page for 0.1-0.3 s on open, longer on Windows), the hero shows when they're ready. Before any
    // measuring too: measuring renders the probe, which linked the same program inside the first frame (0.5 s at 4x CPU).
    if (this.vmReady !== true) {
      if (this.vmReady === false) {
        this.vmReady = null;
        this.vm.syncParts();
        void compileModel(this.renderer, this.vm.scene, this.vm.camera, this.vm.scene, 3000).finally(() => {
          this.vmReady = true;
          this.kick();
        });
      }
      this.renderer.clear();
      return;
    }
    if (!this.lookReady(this.vm.scene, this.vm.camera)) return;
    // (Measuring a new knife renders one scissored pixel: before the clear.)
    const target = this.targetRect();
    this.renderer.clear();
    if (!this.rect) this.rect = [...target];
    else {
      const k = this.still ? 1 : 1 - Math.exp(-dt * 7);
      for (let i = 0; i < 4; i++) this.rect[i] += (target[i] - this.rect[i]) * k;
    }
    this.world.aspect = 16 / 9;
    this.world.updateProjectionMatrix();
    this.world.position.set(0, 0, 0);
    this.world.rotation.set(0, 0, 0);
    crop(this.vm, this.rect, this.w, this.h);
    this.vm.render(this.renderer, this.world);
  }
  /** The hero viewmodel's programs: not compiled in this context yet (false), compiling (null), ready (true). */
  private vmReady: boolean | null = false;

  /**
   * Whether the knife shown can be drawn now: a hovered finish whose program isn't there yet (or is still being linked
   * in idle time: warm) waits for it outside a frame, and the last picture stays up until then. Drawn at once, it held the
   * whole page up for the rest of the link (1.9 s on Windows, measured on the first Cubes hover). As the gun's and the
   * bunny's views do. (Without KHR_parallel_shader_compile nothing can be waited for: drawn as before there.)
   */
  private lookReady(scene: THREE.Scene, cam: THREE.Camera): boolean {
    if (this.serial()) return true;
    const key = `${this.viewMode}|${this.lookRevision}|${prefs.get().graphics.potato}`;
    if (key !== this.lookKey) {
      this.lookKey = key;
      if (this.viewMode === "fp") this.vm.syncParts();
      const wait = warmIfNew(this.renderer, scene, cam, scene);
      this.lookWaits = !!wait;
      void wait
        ?.catch(() => {})
        .finally(() => {
          if (this.lookKey !== key) return;
          this.lookWaits = false;
          this.kick();
        });
    }
    // (Another view's picture doesn't stay up, nor a thumbnail drawn into the corner this frame.)
    if (this.lookWaits && (this.drawnView !== this.viewMode || this.thumbDrawn)) this.renderer.clear();
    if (!this.lookWaits) this.drawnView = this.viewMode;
    return !this.lookWaits;
  }
  private lookRevision = 0;
  private lookKey = "";
  private lookWaits = false;
  private thumbDrawn = false;
  private drawnView: StageView | null = null;

  private drawCloseUp(dt: number): void {
    // Turntable: inertia from drags and flourishes, a slow spin when left alone (not with reduced motion).
    if (!this.dragging) {
      // Inertia: v e^(-c t), integrated exactly over the frame (the same spin at any frame rate); harder while settling.
      const c = this.settle > 0 ? 9 : 2.2;
      const damp = Math.exp(-dt * c), moved = (1 - damp) / c;
      this.spin += this.spinV * moved;
      this.tilt += this.tiltV * moved;
      this.spinV *= damp;
      this.tiltV *= damp;
      this.idleSpin += ((this.calm ? 0 : 0.42) - this.idleSpin) * (1 - Math.exp(-dt * 1.5));
      this.spin += this.idleSpin * dt;
      this.tilt += (0.08 - this.tilt) * (1 - Math.exp(-dt * (this.settle > 0 ? 5 : 1.2)));
      this.settle = Math.max(0, this.settle - dt);
    }
    this.tilt = Math.max(-0.7, Math.min(0.7, this.tilt));
    const bob = this.calm ? 0 : Math.sin(this.t * 0.9) * 0.025;
    const q = knifeBasis().premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.tilt + bob, this.spin, 0.16, "XYZ")));
    this.show.root.quaternion.copy(q);
    // A living hilt's idle (viewmodel/hilts/live: it holds itself still under reduced motion and Potato).
    this.show.tick(this.still ? 0 : dt);
    const cam = this.closeCam;
    cam.aspect = this.w / this.h;
    const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    // Fit what the turntable can show: its length (and depth) across, its width (plus a little tilt) up and down.
    const hx = this.show.half;
    const across = Math.hypot(hx.z, hx.x) + hx.y * 0.16;
    const upDown = hx.y + Math.hypot(hx.z, hx.x) * 0.3;
    const d = Math.max(across / (tv * cam.aspect), upDown / tv) * 1.12;
    cam.position.set(0, 0, d);
    cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix();
    if (!this.lookReady(this.closeScene, cam)) return;
    this.renderer.clear();
    this.renderer.render(this.closeScene, cam);
  }

  private kick(): void {
    // Still: a change keeps frames coming a little while (the ghost / hop views a few seconds: a trail to see).
    const now = performance.now();
    this.playUntil = Math.max(this.playUntil, now + (this.viewMode === "ghost" || this.viewMode === "hop" ? 3000 : 250));
    if (this.raf || !this.visible || this.disposed) return;
    // (A frame's worth back: the first frame isn't held back by the frame cap below.)
    this.last = performance.now() - 2 * FRAME_MIN_MS;
    const step = (now: number) => {
      this.raf = 0;
      if (!this.canvas.isConnected) return this.park();
      if (!this.visible || document.hidden) return;
      this.raf = requestAnimationFrame(step);
      // At most ~60 fps, or Settings → Graphics → FPS limit in menus, as the menu background (attract.ts). With the
      // browser's frame limit off (the desktop client's uncapped mode) rAF fires as fast as it can, and the stage drew
      // every one of those frames.
      const menuFps = prefs.get().graphics.menuFps;
      if (now - this.last < Math.max(FRAME_MIN_MS, menuFps > 0 ? 1000 / menuFps : 0) - 1) return;
      this.frame(Math.min(0.1, (now - this.last) / 1000), now);
      this.last = now;
      // Still: nothing left moving, the last frame stays up until the next change.
      if (this.still && !this.moving(now)) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
    };
    this.raf = requestAnimationFrame(step);
  }

  /** Still: whether the next frame would differ from this one (see the top of the file). */
  private moving(now: number): boolean {
    if (now < this.playUntil || this.dragging) return true;
    // Thumbnails being drawn, read back or compiled for.
    if (this.jobs.length || this.reads.length || this.compiling || this.building || this.lookWaits) return true;
    const v = this.viewMode;
    if (v === "fp") {
      const vm = this.vm as unknown as { action: string };
      if (this.vmReady !== true || !this.vm.dressed || this.vm.inspects.active || vm.action !== "idle") return true;
      return Math.abs(this.lookYaw) > 0.02 || Math.abs(this.lookPitch) > 0.02;
    }
    if (v === "close") return !!this.show.waiting || this.settle > 0 || Math.abs(this.spinV) > 0.01 || Math.abs(this.tiltV) > 0.01 || Math.abs(this.tilt - 0.08) > 0.002;
    if (gunView(v)) return !!this.guns?.moving;
    // (The ghost and hop views loop: they stop when playUntil runs out.)
    return !!this.bunny && (this.bunnyReady !== this.bunny || (v === "bunny" && this.bunny.moving));
  }

  private onVis = () => {
    if (!document.hidden) this.kick();
  };

  /** Drag: look around in first person, turn the knife up close. */
  private bindDrag(c: HTMLElement): () => void {
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button, a, input")) return;
      this.dragging = { x: e.clientX, y: e.clientY, id: e.pointerId };
      if (this.bunny) this.bunny.dragging = true;
      c.setPointerCapture(e.pointerId);
      c.classList.add("dragging");
      this.spinV = this.tiltV = 0;
      this.idleSpin = 0;
      this.dragVel.start(e.timeStamp, e.clientX, e.clientY);
      this.kick();
    };
    const move = (e: PointerEvent) => {
      const d = this.dragging;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      this.dragVel.move(e.timeStamp, e.clientX, e.clientY);
      if (this.viewMode === "bunny" || this.viewMode === "hop") this.bunny?.drag(dx, this.w);
      else if (this.viewMode === "ghost" || this.viewMode === "gun") return;
      else if (this.viewMode === "gunside") {
        if (this.guns) this.guns.spin += dx * (4.2 / Math.max(240, this.w));
      } else if (this.viewMode === "close") {
        const k = 4.2 / Math.max(240, this.w);
        this.spin += dx * k;
        this.tilt += dy * k * 0.7;
      } else {
        this.lookYaw = Math.max(-25, Math.min(25, this.lookYaw - dx * 0.12));
        this.lookPitch = Math.max(-14, Math.min(14, this.lookPitch + dy * 0.1));
      }
    };
    const end = (e: PointerEvent) => {
      if (this.dragging?.id !== e.pointerId) return;
      this.dragging = null;
      // The fling from the pointer's own timestamps (drag-velocity.ts), whatever its event rate.
      const [vx, vy] = this.dragVel.release(e.timeStamp);
      if (this.bunny) {
        this.bunny.dragging = false;
        this.bunny.release(vx, this.w);
      }
      c.classList.remove("dragging");
      this.kick();
      if (this.viewMode === "gunside" && this.guns) this.guns.spinV = Math.max(-9, Math.min(9, vx * (4.2 / Math.max(240, this.w))));
      if (this.viewMode === "close") {
        const k = 4.2 / Math.max(240, this.w);
        // Keep a fling, but not a wild one.
        this.spinV = Math.max(-9, Math.min(9, vx * k));
        this.tiltV = Math.max(-3, Math.min(3, vy * k * 0.7));
      }
    };
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
    return () => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", end);
      c.removeEventListener("pointercancel", end);
      c.classList.remove("dragging");
    };
  }

  /**
   * Gets hovering fast without hitches: every knife's first-person geometry and close-up mesh are built in idle time
   * (prewarmLoadout), and every finish's shader is compiled ahead, off the main thread where the browser can.
   */
  private warm(): void {
    prewarmLoadout(this.shown, () => {
      // Shaders: the close-up's finish variants (the viewmodel's and the thumbnails' share their programs), in the hilt
      // variant you wear (the Finish tab's thumbnails and hovering show your hilt), one at a time in idle time. Only
      // where programs compile off the main thread: without KHR_parallel_shader_compile (SwiftShader) each costs ~1 s
      // of GPU process, and they're compiled when a tile or the stage first shows them instead.
      if (this.disposed || !parallelCompile(this.renderer)) return;
      const go = () => new Promise<boolean>((resolve) => ric(() => resolve(!this.disposed && this.canvas.isConnected && menuIdleAllowed())));
      void this.show.precompile(this.renderer, this.closeCam, FINISH_CODES, !!hiltSkin(this.shown.hilt), go).catch(() => {});
    });
  }

  /**
   * The Gun camo stage's parts, built ahead of the click that opens it: its gun's model, then the hands that hold it
   * (both are kept by their own modules, per gun and glove). Built inside that click they held it up for 80 ms (0.3 s
   * at 4x CPU). The view asks for this when the player heads for Gun camo (the pointer or the focus reaches its entry:
   * `soon`, a task each), or is on a slot next to it (in idle time). Only then: it is one long step, and most visits
   * never open the guns. The stage made here is thrown away: one kept alive would follow every display() from then on
   * (a glove hovered would re-pose a gun nobody is looking at).
   */
  warmGuns(soon = false): void {
    if (this.gunsWarm || this.guns || this.disposed) return;
    this.gunsWarm = true;
    const later = (fn: () => void) => (soon ? setTimeout(fn, 0) : ric(fn));
    const ok = () => !this.disposed && !this.guns && this.canvas.isConnected && menuIdleAllowed();
    later(() => {
      if (!ok()) return void (this.gunsWarm = false);
      prewarmCamoGun();
      later(() => {
        if (ok()) new CamoStage(this.shown).dispose();
      });
    });
  }
  private gunsWarm = false;

  /** Pending thumbnails: dropped (their tiles are gone with the view). */
  private dropThumbs(): void {
    for (const cbs of this.waiting.values()) cbs.length = 0;
    this.waiting.clear();
    for (const j of this.jobs) if (j.kind === "item") j.built?.dispose();
    this.jobs = [];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bunnyWant++;
    stages.delete(this);
    clearTimeout(this.parkTimer);
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.onVis);
    this.offHost?.();
    this.offHost = null;
    this.host = null;
    this.onView = null;
    this.offOutfit();
    this.ro.disconnect();
    this.io.disconnect();
    clearTimeout(this.readPoll);
    this.collectReads();
    for (const kept of this.lastItem.values()) for (const sc of kept) sc.dispose();
    this.lastItem.clear();
    this.vm.dispose();
    this.probe.dispose();
    this.show.dispose();
    this.thumbShow.dispose();
    this.bunny?.dispose();
    this.guns?.dispose();
    this.dropThumbs();
    for (const c of thumbCache.values()) if (!c.isConnected) c.remove();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

function scaleRect(r: Rect, s: number): Rect {
  const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
  const hw = ((r[2] - r[0]) / 2) * s, hh = ((r[3] - r[1]) / 2) * s;
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}

/** An idle callback (or a short timeout where there are none). */
const ric = (fn: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 30));

let warming: Promise<void> | null = null;
/**
 * The Loadout's models for this loadout (default: what you wear), built ahead a piece per idle callback, no GL needed:
 * your bunny in the prebuild worker; your knife in your gloves (the stage's first frame) and in every glove style (the
 * Gloves tab); every knife's close-up (the Knife tab's thumbnails) and first-person geometry in your gloves (hovering
 * knives). Called by the stage, and by the menu when the Loadout is a click away (a profile, Support), so even the
 * first open finds them built. Once per page; `done` runs when it's through.
 */
export function prewarmLoadout(l: CosmeticLoadout = getLoadout(), done?: () => void): Promise<void> {
  if (!menuIdleAllowed()) return Promise.resolve();
  warming ??= new Promise<void>((resolve) => {
    void prebuildBunny(getOutfit(), l);
    const mine = vmKnife(knifeOf(l.knife)) ?? undefined;
    const glove = gloveStyle(l.glove).style;
    // The first-person geometries below are built in the prebuild worker first (~10 ms each here, several times that
    // on a slow PC, about 30 of them): the steps then only sample them. Any not back yet are built here as before.
    const built = prebuildViewmodels(vmPairs(l), handsGlow(getPlayerGlow()));
    const steps: (() => void)[] = [
      () => sampleOf(viewmodelGeometry(mine, glove)),
      ...GLOVE_STYLE_IDS.map((style) => () => sampleOf(viewmodelGeometry(mine, style))),
      ...KNIVES.map((k) => () => prewarmShowcase(k)),
      ...KNIVES.map((k) => () => sampleOf(viewmodelGeometry(k, glove))),
    ];
    const next = () => {
      if (!menuIdleAllowed()) return resolve();
      const step = steps.shift();
      if (!step) return resolve();
      step();
      ric(next);
    };
    void built.then(() => ric(next));
  });
  if (done) void warming.then(done);
  return warming;
}

/** The hands + knife pairs the Loadout shows: yours, your knife in every glove style, every knife in your gloves. */
function vmPairs(l: CosmeticLoadout): [KnifeDef, GloveStyleId][] {
  const mine = vmKnife(knifeOf(l.knife)) ?? carrot;
  const glove = gloveStyle(l.glove).style;
  return [[carrot, "knit"], [mine, glove], ...GLOVE_STYLE_IDS.map((style): [KnifeDef, GloveStyleId] => [mine, style]), ...KNIVES.map((k): [KnifeDef, GloveStyleId] => [k, glove])];
}

/** Whether the hands show this glow (Viewmodel: only with "In first person" on): their glow shells are then needed. */
const handsGlow = (g: PlayerGlow | null | undefined): boolean => !!g?.enabled && prefs.get().firstPersonGlow;

/** An item model's bunny / hat geometry, built in the prebuild worker (no-op for other kinds or when cached). */
function prebuildItem(spec: PreviewSpec): Promise<void> {
  if (spec.kind === "bunny") return prebuildBunny(spec.outfit, loadoutFor({ body: spec.body }));
  if (spec.kind === "ghost") return prebuildBunny(null, loadoutFor({}));
  if (spec.kind === "hat" && spec.hat) return prebuildBunny(null, loadoutFor({ hat: spec.hat }));
  return Promise.resolve();
}
