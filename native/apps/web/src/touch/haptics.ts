// What a phone's motor does while you play: a light tap when you land, a press under a button, more for a personal best
// and a record. The app does it well (iPhone and Android); in Android's browsers it is a plain short buzz; an iPhone's
// browsers have none, and there the switch isn't shown. Kept per phone, on until switched off.

import { app, appCan } from "../platform/app";

export type Haptic = "land" | "tap" | "finish" | "pb" | "record";

const KEY = "bunnyhop:haptics";
/** Milliseconds on, off, on ... for a browser's navigator.vibrate. */
const BUZZ: Record<Haptic, number[]> = { land: [8], tap: [5], finish: [25], pb: [25, 60, 40], record: [40, 60, 40, 60, 140] };
/** Landings closer together than this are one (a slope, a stair). */
export const LAND_GAP_MS = 120;
/** A drop slower than this isn't felt (u/s down). */
export const LAND_SPEED = 100;

const native = appCan("haptic");
export const hapticsHere = (): boolean => native || (typeof navigator !== "undefined" && typeof navigator.vibrate === "function");

let on = read();
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}
export const hapticsOn = (): boolean => on;
export function setHaptics(v: boolean): void {
  on = v;
  try {
    localStorage.setItem(KEY, v ? "on" : "off");
  } catch {
    // Private storage: for this visit only.
  }
  if (v) haptic("pb");
}

export function haptic(kind: Haptic): void {
  if (!on) return;
  if (native) app.haptic(kind);
  else if (hapticsHere()) navigator.vibrate(BUZZ[kind]);
}

let landedAt = -1e9;
/** The feet met the ground at `vz` (u/s, down is negative). */
export function hapticLand(vz: number, now: number): boolean {
  if (vz > -LAND_SPEED || now - landedAt < LAND_GAP_MS) return false;
  landedAt = now;
  haptic("land");
  return true;
}
