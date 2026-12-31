// Phones whose graphics driver can't draw a bunny. On 2026-12-22 a Pixel's (PowerVR) stopped one to two seconds after a
// ghost first showed, again as soon as the ghost was back, and then Chrome refused 3D until it was closed. The Loadout did
// the same. Other sites report that driver losing the picture over skinned models. So there, and on any phone that has
// lost its picture in the last month, bunnies are posed on the CPU and drawn as plain coloured triangles
// (player/bunny/plain-body.ts), without hop bursts. Never on a computer.
//
// On for good once on: a page doesn't go back. (On its own, without three.js: the menu asks before any of that loads.)

const KEY = "bunnyhop:gl-lost";
export const REMEMBER_MS = 30 * 86_400_000;

/** Imagination's PowerVR (Pixel 10 and later, some MediaTek phones). An iPhone says "Apple GPU". */
export const fragileGpu = (gpu: string): boolean => /PowerVR|Imagination/i.test(gpu);

/** A loss worth going by: `saved` is when it was, as stored. */
export function recentLoss(saved: string | null, now: number): boolean {
  const at = Number(saved ?? NaN);
  return Number.isFinite(at) && at <= now && now - at < REMEMBER_MS;
}

const listeners = new Set<() => void>();
let on = false;

export const lightModels = {
  get on(): boolean {
    return on;
  },
  turnOn(): void {
    if (on) return;
    on = true;
    for (const f of [...listeners]) f();
  },
  /** Called once, when it turns on. */
  watch(f: () => void): () => void {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
};

/** At a phone page's start. */
export function startLightModels(gpu: string): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    /* storage blocked: the chip alone decides */
  }
  if (fragileGpu(gpu) || recentLoss(saved, Date.now())) lightModels.turnOn();
}

/** A phone lost its picture: light from now on, before the browser gives the context back. */
export function notePhoneLoss(): void {
  try {
    localStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* storage blocked: this page only */
  }
  lightModels.turnOn();
}
