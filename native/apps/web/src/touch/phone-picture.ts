// A phone's graphics, set by themselves until the player sets them. The first visit starts on Medium at 1.5 pixels a point,
// or on Low on a chip that is known to be too slow for it, before the WebGL context is made (its antialiasing can't change
// later). Then the picture follows the measured frame time: a phone under about 52 frames a second gets a softer one, a step
// at a time. It only changes when a try starts over or the game is paused, so nothing moves in the middle of a run, and a
// step that didn't make the frames faster is taken back for good (the phone's processor was the limit, not its pixels).
//
// The moment the player changes one of these settings, all of it stops: their choice stays.

import { autoScale } from "../graphics/auto-scale";
import { gpuInfo } from "../gpu-info";
import { applyGraphicsPreset, graphicsPreset, prefs, type GraphicsPreset, type Prefs } from "../ui/settings";

const KEY = "bunnyhop:phone-picture";
const SETUP_KEY = "bunnyhop:touch-setup";

/** Pixels a point on Medium here: sharper than a laptop's Medium, the screen is in the hand. */
const MEDIUM_DENSITY = 1.5;
/** The picture's size in each preset, sharpest first: Medium 1.5, 1.25 and 1 pixels a point; Low 1, 0.75 and 0.5. */
export const SCALES = { medium: [1, 5 / 6, 2 / 3], low: [1, 0.75, 0.5] } as const;
/** A median frame longer than this (ms) is slow; past `VERY`, straight to the smallest; Medium past `LOW` at the end of its
 *  steps, or with nothing to gain from them, is Low from the next map on. */
export const SLOW = 19;
export const VERY = 28;
export const LOW = 28;
/** A step has to take this share off the frame to be kept. */
export const WORTH = 0.07;
/** Playing time judged, and what is left out after a change. */
export const JUDGE_MS = 6000;
export const SETTLE_MS = 1500;
/** Then the sharper picture gets another chance (a hot day, an update). */
const AGAIN_MS = 14 * 86_400_000;

export interface Picture {
  preset: "medium" | "low";
  step: number;
  /** Smaller pictures didn't help: the processor is the limit. */
  cpu: boolean;
  /** Low, from the next map on. */
  next: boolean;
  /** The player's own settings: nothing here applies any more. */
  own: boolean;
  /** When it last changed. */
  at: number;
}

/** Chips that miss 30 frames a second on Medium (run reports 2026-12: PowerVR GE8320 26, Mali-G52 20-34). */
export const slowPhoneGpu = (gpu: string): boolean => /PowerVR[^,]*\b(SGX|G6\d{3}|GE\d{4})|Mali-(4\d\d|T\d{3}|G31|G51|G52)\b|Adreno[^0-9,]*(3\d\d|4\d\d|50\d|51[0-2]|61[0-3])\b/i.test(gpu);

/** Whether these settings are still what `p` set. */
export const untouched = (p: Pick<Picture, "preset">, g: Prefs["graphics"]): boolean =>
  graphicsPreset(g) === p.preset && g.maxPixelRatio === (p.preset === "medium" ? MEDIUM_DENSITY : 1);

/** Judges frame times and says when the picture should change. Pure: phone-picture.test.ts plays phones against it. */
export class PictureJudge {
  private readonly ms = new Float32Array(900);
  private n = 0;
  private played = 0;
  private skip = SETTLE_MS;
  /** A step being tried: the frame time before it, and where it came from. */
  private trying: { before: number; from: number } | null = null;

  constructor(public picture: Picture) {}

  frame(ms: number, playing: boolean): void {
    if (!playing || ms <= 0 || this.picture.own) return;
    if (this.skip > 0) return void (this.skip -= ms);
    this.ms[this.n++ % this.ms.length] = ms;
    this.played += ms;
  }

  private median(): number {
    const v = this.ms.slice(0, Math.min(this.n, this.ms.length)).sort();
    return v[v.length >> 1];
  }

  private fresh(): void {
    this.n = this.played = 0;
    this.skip = SETTLE_MS;
  }

  /** At a moment the picture may change. Returns it when it did (or when Low is due next time). */
  decide(now: number): Picture | null {
    const p = this.picture;
    if (p.own || this.played < JUDGE_MS || this.n < 60) return null;
    const ms = this.median(), steps = SCALES[p.preset], last = steps.length - 1;
    this.fresh();
    const set = (c: Partial<Picture>): Picture => (this.picture = { ...this.picture, ...c, at: now });
    const tried = this.trying;
    this.trying = null;
    if (tried && ms > tried.before * (1 - WORTH)) return set({ step: tried.from, cpu: true, next: p.preset === "medium" && ms > LOW });
    if (ms <= SLOW || p.cpu) return null;
    if (p.step < last) {
      this.trying = { before: ms, from: p.step };
      return set({ step: ms > VERY ? last : p.step + 1 });
    }
    return p.preset === "medium" && ms > LOW && !p.next ? set({ next: true }) : null;
  }
}

/** The picture a page starts with: the saved one, a first visit's, or a phone's from before this (its settings decide). */
export function startPicture(saved: Partial<Picture> | null, o: { firstVisit: boolean; graphics: Prefs["graphics"]; gpu: () => string; memory?: number; now: number }): Picture {
  const fresh = (preset: Picture["preset"]): Picture => ({ preset, step: 0, cpu: false, next: false, own: false, at: o.now });
  if (saved && (saved.preset === "medium" || saved.preset === "low")) {
    const p = { ...fresh(saved.preset), ...saved } as Picture;
    p.step = Math.min(SCALES[p.preset].length - 1, Math.max(0, Math.round(Number(p.step)) || 0));
    if (p.own || !untouched(p, o.graphics)) return { ...p, own: true };
    if (p.next) return fresh("low");
    if (o.now - p.at > AGAIN_MS) return { ...p, step: 0, cpu: false, at: o.now };
    return p;
  }
  if (!o.firstVisit && !untouched({ preset: "medium" }, o.graphics)) return { ...fresh("medium"), own: true };
  return fresh(slowPhoneGpu(o.gpu()) || (o.memory !== undefined && o.memory <= 2) ? "low" : "medium");
}

let judge: PictureJudge | null = null;

function apply(p: Picture): void {
  autoScale.value = p.own ? 1 : SCALES[p.preset][p.step];
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode: this page only */
  }
}

/** A preset as a phone means it: Medium picked by hand is as sharp as the one a phone starts with. */
export const phonePreset = (g: Prefs["graphics"], preset: GraphicsPreset): void => {
  applyGraphicsPreset(g, preset);
  if (preset === "medium") g.maxPixelRatio = MEDIUM_DENSITY;
};

/**
 * Before the renderer is made. A first visit also gets no key overlay (it covers the speed on a small screen) and a still
 * menu background, so a second map isn't in memory behind the menu.
 */
export function startPhonePicture(): void {
  let saved: Partial<Picture> | null = null, firstVisit = true;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    firstVisit = !localStorage.getItem(SETUP_KEY);
    localStorage.setItem(SETUP_KEY, "1");
  } catch {
    /* private mode: set for the page */
  }
  const p = startPicture(saved, { firstVisit, graphics: prefs.get().graphics, gpu: () => gpuInfo(true)?.renderer ?? "", memory: (navigator as { deviceMemory?: number }).deviceMemory, now: Date.now() });
  judge = new PictureJudge(p);
  if (firstVisit || (!p.own && !untouched(p, prefs.get().graphics)))
    prefs.update((q) => {
      if (firstVisit) {
        q.hud.layout.keys.on = false;
        q.graphics.menuBackground = "still";
      }
      if (!p.own) phonePreset(q.graphics, p.preset);
    });
  apply(p);
  // Their own choice from here on. (Watched after the first settings above.)
  prefs.watch((q) => {
    if (judge && !judge.picture.own && !untouched(judge.picture, q.graphics)) apply((judge.picture = { ...judge.picture, own: true }));
  });
}

export const phonePicture = {
  /** Whether the picture still sets itself (the slow-game hint then has nothing to say). */
  get auto(): boolean {
    return !!judge && !judge.picture.own;
  },
  frame(ms: number, playing: boolean): void {
    judge?.frame(ms, playing);
  },
  /** A try starts over, or the game is paused. True when the picture has a new size. */
  moment(): boolean {
    const p = judge?.decide(Date.now());
    if (!p) return false;
    const was = autoScale.value;
    apply(p);
    return autoScale.value !== was;
  },
  /** The graphics driver lost the picture: Low, or Low at its smallest when it was already drawing light. False: theirs to set. */
  lost(again: boolean): boolean {
    if (!judge || judge.picture.own) return false;
    const p: Picture = { ...judge.picture, preset: "low", next: false, step: again ? SCALES.low.length - 1 : judge.picture.preset === "low" ? judge.picture.step : 0, at: Date.now() };
    judge = new PictureJudge(p);
    apply(p);
    prefs.update((q) => phonePreset(q.graphics, "low"));
    return true;
  },
};
