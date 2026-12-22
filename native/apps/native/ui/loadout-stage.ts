// Browser-safe palette/shape previews for the native menu. The equipped model is rendered by the native game.
// This canvas intentionally uses only the 2D context; importing a model or Three here breaks the menu boundary.
import { VisiblePreviews } from "./visible-previews";
import { StageFrames } from "./stage-frames";
import authored from "./authored-previews.json";
import { COSMETICS, cosmetic } from "../../web/src/progression";
import { packLoadout, packLoadoutExt, type CosmeticLoadout } from "../../web/src/loadout";
import { requestPreview, cancelPreview, nativePreviewAvailable, type PreviewRequest } from "./loadout-preview";
import type { PreviewSpec } from "../../web/src/notify/item-preview";
import type { PlayerGlow } from "../../web/src/player/glow-config";
export type StageView = "fp" | "close" | "bunny" | "ghost" | "hop" | "gun" | "gunside";
export interface StageLook {
  outfit?: string | null;
  ghost?: string | null;
  trail?: string | null;
  shape?: string | null;
  veil?: boolean;
  playerGlow?: PlayerGlow | null;
  previewGlow?: boolean;
  /** The bunny turned to show its back (the Back category). */
  facing?: "front" | "back";
  /** The Hat slot's head close-up on the website. The host draws the whole bunny for now. */
  focus?: "body" | "head";
  /** The Charm slot's close-up on the hilt and its charm on the website; the host keeps its knife view. */
  charm?: boolean;
}
export type ThumbJob =
  | { key: string; kind: "knife"; knife: string; loadout: CosmeticLoadout; focus?: "hilt" }
  | { key: string; kind: "glove"; loadout: CosmeticLoadout }
  | { key: string; kind: "item"; spec: PreviewSpec; scene?: unknown };
export const THUMB_W = 384,
  THUMB_H = 240;
const CLOSE_UP_ZOOM = 1.3;
const thumbs = new Map<string, HTMLCanvasElement>();
const stageFrames = new StageFrames();
let lastGunIndex = 6;
const color = (id: string | undefined | null, fallback: string) => cosmetic(id)?.color ?? fallback;
const name = (id: string | undefined | null, fallback: string) => cosmetic(id)?.name ?? fallback;
const paintRevisions = new WeakMap<HTMLCanvasElement, number>();
const nativeImages = new Map<string, HTMLImageElement>();
function imageFor(id: string): HTMLImageElement | null {
  const src = (authored.images as Record<string, string>)[id];
  if (!src) return null;
  let image = nativeImages.get(id);
  if (!image) {
    image = new Image();
    image.src = src;
    nativeImages.set(id, image);
  }
  return image;
}
function previewId(spec: PreviewSpec): string {
  if (spec.kind === "gun") return spec.camo ?? "camo-none";
  if (spec.kind === "knife" && spec.key.startsWith("h|") && spec.hilt && spec.hilt !== "hilt-original")
    return spec.hilt;
  if (spec.kind === "bunny") return spec.body === "body-b" ? "body-b" : (spec.outfit ?? "outfit-cream");
  if (spec.kind === "ghost") return spec.key.startsWith("ghost-") ? spec.key : (spec.outfit ?? "outfit-cream");
  if (spec.kind === "hat") return spec.hat ?? "";
  if (spec.kind === "back") return spec.back ?? "";
  if (spec.kind === "hop") return spec.hop ?? "";
  if (spec.kind === "glove") return spec.glove ?? "glove-knit";
  if (spec.kind === "knife")
    return spec.knife === "knife-carrot" && spec.finish && spec.finish !== "fin-garden"
      ? spec.finish
      : (spec.knife ?? "knife-carrot");
  return spec.key;
}
// (No caption drawn in: the grid tile names its item under the picture, and the stage has its own caption.)
/** `zoom` frames the sample closer (the stage's Close-up view); the canvas crops what no longer fits. */
function paint(canvas: HTMLCanvasElement, spec: PreviewSpec, hero = false, zoom = 1): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const revision = (paintRevisions.get(canvas) ?? 0) + 1;
  paintRevisions.set(canvas, revision);
  canvas.width = hero ? 768 : THUMB_W;
  canvas.height = hero ? 480 : THUMB_H;
  const draw = () => {
    if (paintRevisions.get(canvas) !== revision) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const w = canvas.width,
      h = canvas.height;
    // The stage's own lit background (loadout-view.css, per view / rarity / supporter set) shows through the hero; tiles get a backdrop.
    if (!hero) {
      const background = ctx.createRadialGradient(w * 0.5, h * 0.4, 0, w * 0.5, h * 0.4, w * 0.6);
      background.addColorStop(0, "#27303c");
      background.addColorStop(1, "#111720");
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, w, h);
    }
    const id = previewId(spec),
      image = imageFor(id);
    if (image?.complete && image.naturalWidth) {
      const scale = Math.min((w * 0.83) / image.naturalWidth, (h * 0.84) / image.naturalHeight) * zoom;
      ctx.drawImage(
        image,
        (w - image.naturalWidth * scale) / 2,
        (h - image.naturalHeight * scale) / 2,
        image.naturalWidth * scale,
        image.naturalHeight * scale,
      );
      if (hero && spec.kind === "knife" && spec.finish && spec.finish !== "fin-garden" && id !== spec.finish) {
        const sample = imageFor(spec.finish);
        if (sample?.complete && sample.naturalWidth) {
          const size = Math.min((w * 0.28) / sample.naturalWidth, (h * 0.3) / sample.naturalHeight);
          ctx.fillStyle = "#121922dd";
          ctx.fillRect(w * 0.69, h * 0.66, w * 0.29, h * 0.32);
          ctx.drawImage(sample, w * 0.7, h * 0.67, sample.naturalWidth * size, sample.naturalHeight * size);
        }
      }
    } else {
      const colors = [
        spec.color ?? color(spec.finish, "#ff8b45"),
        color(spec.outfit, "#eee1c8"),
        spec.color2 ?? color(spec.glove, "#73849a"),
      ];
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = colors[i];
        ctx.fillRect(w * (0.24 + i * 0.18), h * 0.3, w * 0.16, h * 0.35);
      }
    }
  };
  draw();
  const ids = [previewId(spec), spec.finish ?? ""];
  for (const id of ids) {
    const image = imageFor(id);
    if (image && !image.complete) image.addEventListener("load", draw, { once: true });
  }
}

// The host renders at most 960×600 (loadout_preview.hpp). Scale both sides together so a stage that isn't 16:10
// still gets a picture of its own shape rather than a squashed or letterboxed one.
const MAX_RENDER_W = 960,
  MAX_RENDER_H = 600,
  MIN_RENDER_W = 384,
  MIN_RENDER_H = 240;
function stageRenderSize(canvas: HTMLCanvasElement): { width: number; height: number } {
  const ratio = devicePixelRatio || 1;
  const width = Math.max(1, canvas.clientWidth * ratio);
  const height = Math.max(1, canvas.clientHeight * ratio);
  const scale = Math.min(1, MAX_RENDER_W / width, MAX_RENDER_H / height);
  return {
    width: Math.max(MIN_RENDER_W, Math.round(width * scale)),
    height: Math.max(MIN_RENDER_H, Math.round(height * scale)),
  };
}

// The host draws the bunny views; in the hop view the bunny hops on the spot so its hop effect bursts.
const isBunnyView = (view: StageView) => view === "bunny" || view === "ghost" || view === "hop";
// How far the stage turns the bunny to show its back (web ui/bunny-preview.ts).
const BACK_FACING_YAW_DEGREES = 160;

const colourValue = (hex: string | null | undefined) => (hex ? parseInt(hex.slice(1), 16) : undefined);

/** A tile's loadout: what you wear, with the tile's own item on (item-preview.ts names it by slot). */
function itemLoadout(shown: CosmeticLoadout, spec: PreviewSpec | null): CosmeticLoadout {
  const loadout: CosmeticLoadout = { ...shown };
  if (spec?.knife) loadout.knife = spec.knife;
  if (spec?.finish) loadout.finish = spec.finish;
  if (spec?.glove) loadout.glove = spec.glove;
  if (spec?.hilt) loadout.hilt = spec.hilt;
  if (spec?.camo) loadout.camo = spec.camo;
  if (spec?.hat) loadout.hat = spec.hat;
  if (spec?.hop) loadout.hop = spec.hop;
  if (spec?.worn) {
    // Nothing else on, as on the website: a Robe or a bag would cover the item the tile is for.
    loadout.worn = spec.worn;
    loadout.back = "";
    loadout.hat = "";
  }
  if (spec?.back) {
    loadout.back = spec.back;
    loadout.capeLength = spec.cape?.length ?? undefined;
    loadout.capeColor = colourValue(spec.cape?.color);
    loadout.capeLining = colourValue(spec.cape?.lining);
    loadout.robePattern = spec.robe?.pattern ?? undefined;
    loadout.robeTied = spec.robe?.tied ? true : undefined;
    loadout.robeColor = colourValue(spec.robe?.color);
    loadout.robePrint = colourValue(spec.robe?.print);
  }
  return loadout;
}

function thumbView(job: ThumbJob, spec: PreviewSpec | null): PreviewRequest["view"] {
  if (spec?.kind === "gun") return "gunside";
  if (spec?.worn) return "worn";
  if (spec?.kind === "hat" || spec?.kind === "bunny" || spec?.kind === "back" || spec?.kind === "hop") return "bunny";
  if (spec?.kind === "ghost" || spec?.kind === "trail") return "ghost";
  if (job.kind === "knife" && job.focus === "hilt") return "hilt";
  if (job.kind === "knife" || spec?.kind === "knife") return "knife";
  return "fp";
}

// Ghost and trail tiles describe the item by its colours (item-preview.ts); the host renders by item id.
function colourItem(slot: "ghost" | "trail", spec: PreviewSpec): string | null {
  const match = COSMETICS.find(
    (c) => c.slot === slot && c.color === spec.color && (c.color2 ?? null) === (spec.color2 ?? null),
  );
  return match?.id ?? null;
}

export class LoadoutStage {
  readonly canvas = document.createElement("canvas");
  onView: ((view: StageView) => void) | null = null;
  private received = 0;
  // Once the host's picture is up, it stays until the next one is ready: the 2D stand-in in between read as a flash
  // on every hover.
  private hostShown = false;
  private wanted = "";
  private animateUntil = 0;
  private yaw = 0;
  private pitch = 0;
  private inspectCount = 0;
  private held = false;
  private frame = 0;
  private active = false;
  private request = 0;
  private host: HTMLElement;
  private shown: CosmeticLoadout;
  private look: StageLook = {};
  private viewMode: StageView = "fp";
  private gunIndex = lastGunIndex;
  private visibleThumbs = new VisiblePreviews();
  private disposed = false;
  static acquire(host: HTMLElement, initial: CosmeticLoadout): LoadoutStage {
    return new LoadoutStage(host, initial);
  }
  static cached(key: string): HTMLCanvasElement | null {
    return thumbs.get(key) ?? null;
  }
  constructor(host: HTMLElement, initial: CosmeticLoadout) {
    this.host = host;
    this.shown = { ...initial };
    this.canvas.className = "lo-canvas native-loadout-preview";
    host.dataset.nativeStatic = "true";
    if (nativePreviewAvailable()) host.dataset.nativeHost = "true";
    this.canvas.setAttribute("role", "img");
    host.append(this.canvas);
    this.canvas.tabIndex = 0;
    this.canvas.addEventListener("pointerdown", this.down);
    this.canvas.addEventListener("pointermove", this.move);
    this.canvas.addEventListener("pointerup", this.up);
    this.canvas.addEventListener("pointercancel", this.up);
    this.canvas.addEventListener("keydown", this.key);
    this.draw();
  }
  get view(): StageView {
    return this.viewMode;
  }
  display(loadout: CosmeticLoadout, look: StageLook = {}): void {
    this.shown = { ...loadout };
    this.look = { ...look };
    this.draw();
  }
  /** The website builds its gun stage ahead of the Gun camo tab; the host renders guns itself. */
  warmGuns(_soon = false): void {}
  setView(view: StageView): void {
    this.viewMode = view;
    this.draw();
    this.onView?.(view);
  }
  stepGun(by: number): string {
    const guns = ["Thumper", "Cottontail", "Jackrabbit", "Broadfork", "Hedgerow", "Seed Drill", "Furrow", "Beanpole"];
    this.gunIndex = (this.gunIndex + (by % guns.length) + guns.length) % guns.length;
    lastGunIndex = this.gunIndex;
    this.draw();
    return guns[this.gunIndex];
  }
  private draw(): void {
    if (this.disposed) return;
    this.renderNative();
    const slot = this.canvas.closest(".lo")?.querySelector<HTMLElement>(".lo-tab.on")?.dataset.slot;
    const character = isBunnyView(this.viewMode);
    let spec: PreviewSpec = {
      kind: this.viewMode === "ghost" ? "ghost" : character ? "bunny" : "knife",
      key: this.look.ghost ?? "stage",
      knife: this.shown.knife,
      finish: this.shown.finish,
      hilt: this.shown.hilt,
      camo: this.shown.camo,
      glove: this.shown.glove,
      body: this.shown.body,
      outfit: this.look.outfit ?? undefined,
      hat: this.shown.hat,
      color: this.viewMode === "ghost" ? color(this.look.ghost, "#ffc23d") : undefined,
      color2: this.viewMode === "ghost" ? cosmetic(this.look.ghost)?.color2 : undefined,
      veil: this.look.veil,
    };
    if (slot === "camo") spec = { ...spec, kind: "gun" };
    if (slot === "glove") spec = { ...spec, kind: "glove" };
    if (slot === "hat") spec = { ...spec, kind: "hat" };
    if (slot === "finish") spec = { ...spec, kind: "knife", knife: "knife-carrot" };
    const label =
      slot === "glove"
        ? name(this.shown.glove, "Gloves")
        : slot === "hat"
          ? name(this.shown.hat, "Hat")
          : character
            ? name(this.look.outfit, "Bunny")
            : name(this.shown.knife, "Knife") + " · " + name(this.shown.finish, "Finish");
    this.canvas.setAttribute("aria-label", label);
    // Close-up (web loadout-view.ts, the hands' categories): the same sample, framed closer.
    const zoom = this.viewMode === "close" && !character ? CLOSE_UP_ZOOM : 1;
    if (!this.hostShown) paint(this.canvas, spec, true, zoom);
  }
  private drag: { id: number; x: number; y: number } | null = null;
  private down = (e: PointerEvent) => {
    if (!nativePreviewAvailable() || e.button !== 0) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  private move = (e: PointerEvent) => {
    if (this.drag?.id !== e.pointerId) return;
    this.yaw += (e.clientX - this.drag.x) * 0.55;
    this.pitch = Math.max(-45, Math.min(45, this.pitch + (e.clientY - this.drag.y) * 0.35));
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.renderNative();
  };
  private up = (e: PointerEvent) => {
    if (this.drag?.id === e.pointerId) this.drag = null;
  };
  private key = (e: KeyboardEvent) => {
    if (!nativePreviewAvailable() || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home"].includes(e.key))
      return;
    e.preventDefault();
    if (e.key === "Home") this.yaw = this.pitch = 0;
    else if (e.key === "ArrowLeft") this.yaw -= 10;
    else if (e.key === "ArrowRight") this.yaw += 10;
    else this.pitch = Math.max(-45, Math.min(45, this.pitch + (e.key === "ArrowUp" ? -5 : 5)));
    this.renderNative();
  };
  private stageRequest(): PreviewRequest {
    return {
      loadout: packLoadout(this.shown),
      charm: packLoadoutExt(this.shown),
      outfit: this.look.outfit ?? "outfit-cream",
      ghost: this.look.ghost ?? "ghost-gold",
      trail: this.look.trail ?? "trail-gold",
      playerGlow: this.look.playerGlow ?? null,
      view: this.viewMode,
      weapon: [2, 3, 7, 8, 9, 14, 17, 22][this.gunIndex],
      yaw: this.yaw + (isBunnyView(this.viewMode) && this.look.facing === "back" ? BACK_FACING_YAW_DEGREES : 0),
      pitch: this.pitch,
      inspect: this.inspectCount,
      held: this.held,
      ...stageRenderSize(this.canvas),
    };
  }
  // A picture that doesn't move: no inspect playing, not held, not being turned, no hops.
  private still(): boolean {
    return !this.held && !this.drag && performance.now() >= this.animateUntil && this.viewMode !== "hop";
  }
  private renderNative(): void {
    if (this.disposed || !nativePreviewAvailable() || !this.canvas.isConnected || document.hidden) return;
    const request = this.stageRequest();
    const key = JSON.stringify(request);
    const still = this.still();
    this.wanted = key;
    const kept = still ? stageFrames.get(key) : undefined;
    if (kept) {
      this.showHostFrame(kept, ++this.received, key);
      return;
    }
    if (this.request) {
      this.active = true;
      return;
    }
    this.active = false;
    this.request = requestPreview(request, (png) => {
      this.request = 0;
      if (this.disposed) return;
      if (png) {
        if (still) stageFrames.keep(key, png);
        if (key === this.wanted) this.showHostFrame(png, ++this.received, key);
      }
      if (this.active || !this.still()) {
        this.frame = window.setTimeout(() => this.renderNative(), 66);
      }
    });
  }
  private showHostFrame(png: string, received: number, key: string): void {
    const image = new Image();
    image.onload = () => {
      if (this.disposed || received !== this.received || key !== this.wanted) return;
      // Setting a canvas's size clears and reallocates it, so only when the picture's size changed.
      if (this.canvas.width !== image.naturalWidth) this.canvas.width = image.naturalWidth;
      if (this.canvas.height !== image.naturalHeight) this.canvas.height = image.naturalHeight;
      const ctx = this.canvas.getContext("2d");
      ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx?.drawImage(image, 0, 0);
      paintRevisions.set(this.canvas, (paintRevisions.get(this.canvas) ?? 0) + 1);
      this.hostShown = true;
      this.host.dataset.nativeStatic = "false";
      this.host.dataset.nativeInteractive = "true";
    };
    image.src = png;
  }
  inspect(): void {
    this.animateUntil = performance.now() + 8000;
    this.inspectCount++;
    this.renderNative();
  }
  holdInspect(held: boolean): void {
    this.held = held;
    this.renderNative();
  }
  flourish(_kind: string): void {
    this.inspect();
  }
  // The caption names the rarity in its colour. A coloured frame round the picture only read as a debug outline.
  tint(_color: string | null, _strength = 1): void {}
  cachedThumb(key: string): HTMLCanvasElement | null {
    return thumbs.get(key) ?? null;
  }
  requestThumb(job: ThumbJob, done: (canvas: HTMLCanvasElement) => void): void {
    if (this.disposed) return;
    let canvas = thumbs.get(job.key);
    if (!canvas) {
      canvas = document.createElement("canvas");
      const spec: PreviewSpec =
        job.kind === "item"
          ? job.spec
          : job.kind === "glove"
            ? { kind: "glove", key: job.key, glove: job.loadout.glove }
            : { kind: "knife", key: job.key, knife: job.knife, finish: job.loadout.finish, hilt: job.loadout.hilt };
      paint(canvas, spec);
      if (thumbs.size >= 240) thumbs.delete(thumbs.keys().next().value!);
      thumbs.set(job.key, canvas);
    }
    done(canvas);
    if (nativePreviewAvailable() && canvas.dataset.nativeThumbnail !== "true") {
      this.visibleThumbs.watch(job.key, canvas, (complete) => {
        const spec = job.kind === "item" ? job.spec : null;
        const loadout = job.kind === "item" ? itemLoadout(this.shown, spec) : job.loadout;
        const request = requestPreview(
          {
            loadout: packLoadout(loadout),
            charm: packLoadoutExt(loadout),
            outfit: spec?.outfit ?? this.look.outfit ?? "outfit-cream",
            ghost: (spec?.kind === "ghost" && colourItem("ghost", spec)) || this.look.ghost || "ghost-gold",
            trail: (spec?.kind === "trail" && colourItem("trail", spec)) || this.look.trail || "trail-gold",
            playerGlow: null,
            view: thumbView(job, spec),
            weapon: 17,
            yaw: spec?.kind === "back" ? BACK_FACING_YAW_DEGREES : 0,
            pitch: 0,
            inspect: 0,
            held: false,
            width: THUMB_W,
            height: THUMB_H,
            thumbnail: true,
          },
          (png) => {
            complete();
            if (this.disposed || !png) return;
            const image = new Image();
            image.onload = () => {
              if (this.disposed) return;
              paintRevisions.set(canvas!, (paintRevisions.get(canvas!) ?? 0) + 1);
              canvas!.dataset.nativeThumbnail = "true";
              canvas!.width = image.naturalWidth;
              canvas!.height = image.naturalHeight;
              canvas!.getContext("2d")?.drawImage(image, 0, 0);
              done(canvas!);
            };
            image.src = png;
          },
          10000,
        );
        return () => cancelPreview(request);
      });
    }
  }
  cancelThumbs(keep: (key: string) => boolean): void {
    this.visibleThumbs.keep(keep);
  }
  dispose(): void {
    this.disposed = true;
    clearTimeout(this.frame);
    cancelPreview(this.request);
    this.visibleThumbs.dispose();
    this.canvas.removeEventListener("pointerdown", this.down);
    this.canvas.removeEventListener("pointermove", this.move);
    this.canvas.removeEventListener("pointerup", this.up);
    this.canvas.removeEventListener("pointercancel", this.up);
    this.canvas.removeEventListener("keydown", this.key);
    this.canvas.remove();
  }
}
export function prewarmLoadout(_initial?: CosmeticLoadout, done?: () => void): Promise<void> {
  done?.();
  return Promise.resolve();
}
