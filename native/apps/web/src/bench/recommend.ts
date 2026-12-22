// After a benchmark: a preset to try, by rule from the run's numbers (never measured: the game can't run a second
// pass at another preset fairly, since Antialiasing, the biggest difference between High and Medium, only changes on a
// reload). The results screen says so, and nothing changes without the player confirming (bench/view.ts).

import { nativeClient } from "../client-bridge";
import type { GraphicsPreset } from "../ui/settings";
import { PRESET_NAME } from "../ui/preset-changes";
import type { BenchRun } from "./types";

/** 1% lows under this (overall) or SCENE_FLOOR (any scene) suggest one preset lower. */
export const LOW_FLOOR = 60;
export const SCENE_FLOOR = 40;
/** 1% lows at or over this in every scene suggest one preset higher (when the machine's class allows it). */
export const ROOM_FLOOR = 120;

const ORDER: GraphicsPreset[] = ["lowest", "low", "medium", "high"];

export interface Advice {
  /** A preset to offer, or null (keep these settings). */
  preset: GraphicsPreset | null;
  text: string;
}

/**
 * `current`: the run's Quality preset (null: custom settings). `detected`: Detect best settings' pick for this machine
 * (gfx-auto.ts bestPreset), the ceiling for a step up.
 */
export function adviseAfter(run: BenchRun, current: GraphicsPreset | null, detected: GraphicsPreset): Advice {
  const worst = run.scenes.reduce((a, s) => (s.low1Fps < a.low1Fps ? s : a), run.scenes[0]);
  if (!worst) return { preset: null, text: "" };
  const lows = Math.round(worst.low1Fps);
  const from = current ?? detected;
  const at = ORDER.indexOf(from);
  // Held at the display's refresh rate: the floors scale down with it (a 60 Hz display's 1% lows of 56 are fine), and
  // there's no telling how much room is left above it.
  const cap = displayCap(run);
  const floor = cap ? Math.min(LOW_FLOOR, cap * 0.8) : LOW_FLOOR;
  const sceneFloor = cap ? Math.min(SCENE_FLOOR, cap * 0.6) : SCENE_FLOOR;
  if (run.overall.low1Fps < floor || worst.low1Fps < sceneFloor) {
    if (at <= 0)
      return { preset: null, text: `Your 1% lows fell to ${lows} FPS (${worst.title}) even on Lowest. Lowering the Resolution helps most from here, and check that ${nativeClient() ? "the app uses your graphics card (F10, GPU backend)" : "your browser uses your graphics card (hardware acceleration)"}.` };
    const down = ORDER[at - 1];
    return { preset: down, text: `Your 1% lows fell to ${lows} FPS (${worst.title}). ${PRESET_NAME[down]} usually runs smoother. This is a rule of thumb from these numbers, not a measurement: run the benchmark again after changing to see the difference.` };
  }
  const allHigh = !cap && run.scenes.every((s) => s.low1Fps >= ROOM_FLOOR);
  if (current && allHigh && at < ORDER.indexOf(detected)) {
    const up = ORDER[at + 1];
    return { preset: up, text: `Your 1% lows stayed at ${lows} FPS or more in every scene. ${PRESET_NAME[up]} would look better and will likely still run smoothly. A rule of thumb, not a measurement: run the benchmark again after changing.` };
  }
  if (cap) return { preset: null, text: `These settings kept up with your display: ${cap} FPS, 1% lows at ${lows} or more. Turn on Exceed monitor FPS to measure past it.` };
  return { preset: null, text: `These settings ran smoothly: 1% lows stayed at ${lows} FPS or more.` };
}

/**
 * The display's refresh rate when a display-synced run was held at it (its median frame within 3% of a common
 * refresh rate and the average within 5% of it), else null: the run then measured the display, not the machine.
 */
export function displayCap(run: BenchRun): number | null {
  if (run.env.pacing !== "vsync" || run.env.fpsLimit > 0 || !(run.overall.medianMs > 0)) return null;
  const hz = 1000 / run.overall.medianMs;
  const common = [60, 75, 90, 100, 120, 144, 165, 170, 180, 200, 240, 280, 360, 480, 500];
  const near = common.find((c) => Math.abs(hz - c) / c < 0.03);
  return near && Math.abs(run.overall.avgFps - near) / near < 0.05 ? near : null;
}
