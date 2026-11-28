// What switching Quality preset would change, in words (Detect best settings, the benchmark's advice). Pure.

import { applyGraphicsPreset, prefs, type GraphicsPreset, type Prefs } from "./settings";

export const PRESET_NAME: Record<GraphicsPreset, string> = { lowest: "Lowest", low: "Low", medium: "Medium", high: "High" };

/** The settings a preset sets, in words, for the "what changes" line. */
const FIELDS: [keyof Prefs["graphics"], string, (v: unknown) => string][] = [
  ["potato", "Potato mode", (v) => (v ? "on" : "off")],
  ["antialias", "Antialiasing", (v) => (v ? "on" : "off")],
  ["hdrMsaa", "HDR antialiasing", (v) => (v ? `${v}×` : "off")],
  ["waterReflections", "Water reflections", (v) => (v ? "on" : "off")],
  ["anisotropy", "Anisotropic filtering", (v) => (Number(v) > 1 ? `${v}×` : "off")],
  ["resolutionScale", "Resolution", (v) => `${Math.round(Number(v) * 100)}%`],
  ["maxPixelRatio", "Pixel density", (v) => `${v}×`],
  ["precipitation", "Snow and rain", (v) => String(v)],
  ["frost", "Frost on players", (v) => (v ? "on" : "off")],
];

export interface PresetChange {
  label: string;
  from: string;
  to: string;
  /** Applies after a reload (antialiasing). */
  reload: boolean;
}

/** What switching to `preset` would change, from the current settings. */
export function presetChanges(preset: GraphicsPreset, g: Prefs["graphics"] = prefs.get().graphics): PresetChange[] {
  const next = structuredClone(g);
  applyGraphicsPreset(next, preset);
  return FIELDS.filter(([k]) => next[k] !== g[k]).map(([k, label, words]) => ({ label, from: words(g[k]), to: words(next[k]), reload: k === "antialias" }));
}

export const changeText = (c: PresetChange[]) =>
  c.length ? c.map((x) => `${x.label} ${x.from} → ${x.to}${x.reload ? " (after a reload)" : ""}`).join(", ") + "." : "Nothing would change.";

