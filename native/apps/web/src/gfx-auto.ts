import { applyGraphicsPreset, DEFAULT_PREFS, graphicsPreset, prefs, PRESET_HDR_MSAA, PRESET_MAX_PIXEL_RATIO, type GraphicsPreset, type Prefs } from "./ui/settings";

// Software rendering (no GPU: "Microsoft Basic Render Driver", SwiftShader, llvmpipe). School and office PCs often have
// the browser's hardware acceleration off or blocked, and then every pixel is drawn by the CPU: 5–20 fps at 1080p on
// the default settings (research/PERF-0.0.22.md). On the first page load that sees it, before the game's WebGL context
// exists (antialiasing is fixed at creation), untouched graphics settings go to the Lowest preset, and the player is
// told once why and how to get the GPU back.
//
// The same first load also starts a weaker GPU lower (DEVICE_CLASS_PRESETS, on since v0.0.41):
// integrated graphics or a 4 GB device on Medium (no MSAA, no water reflections), clearly weak mobile and Chromebook GPUs
// or a 2 GB device on Low. Discrete cards, Apple silicon and anything not recognised stay on High. Only untouched
// defaults on a browser's first visit change; saved settings never do.
//
// v0.0.45 gave the presets a Pixel density (graphics.maxPixelRatio): 1 on Medium and below, so a laptop scaled 125-150%
// no longer draws 1.56-2.25x the pixels on an integrated GPU. Once per browser, settings the auto-pick left exactly as
// it made them (pixelDensityMigration) get their preset's density; any other settings keep the 2 they had. The same
// move gives an untouched Medium its HDR antialiasing 2x (PRESET_HDR_MSAA, also v0.0.45); everyone else keeps theirs.

const KEY = "bunnyhop:gfx-detect";
/** Set once the pixel-density move has been decided for this browser (the preset moved, or "kept"). */
const DENSITY_KEY = "bunnyhop:gfx-density";

/** First-load preset by GPU class and device memory (firstLoadPreset). Off: only software rendering is tuned. */
export const DEVICE_CLASS_PRESETS = true;

export type GpuClass = "software" | "weak" | "integrated" | "capable" | "unknown";

/** Renderer string patterns, first match wins (real strings: test/gfx-auto.test.ts). */
const GPU_CLASSES: [RegExp, GpuClass][] = [
  [/swiftshader|basic render|llvmpipe|softpipe|software|\bwarp\b|mesa offscreen/i, "software"],
  // Firefox's bucketed names and Safari's "Apple GPU" hide the card.
  [/,\s*or similar\s*$|^apple gpu$/i, "unknown"],
  // Phone and low-end Chromebook GPUs: Mali, PowerVR, Adreno up to the 600s.
  [/\bmali\b|mali-|powervr|imagination|adreno[^0-9]*[1-6]\d\d\b/i, "weak"],
  // Celeron / Pentium graphics (UHD 600 / 605, HD 500 / 505: most cheap Chromebooks) and pre-2015 Intel HD.
  [/\buhd graphics 60[05]\b|\bhd graphics (50[05]|[2-4]\d{3})\b/i, "weak"],
  [/\bintel\b.*\b(uhd|iris|hd)\b|intel\(r\) (xe )?graphics|\barc\(tm\) graphics/i, "integrated"],
  [/radeon\s*(\(tm\)|t|™)?\s*(graphics|vega|\d{3}m\b)|adreno|geforce (mx|gt)\b/i, "integrated"],
  [/geforce|rtx|gtx|quadro|nvidia|radeon|\barc\b|apple m\d/i, "capable"],
];

/** A phone lost its picture: Low, or Lowest when it was already drawing light. Never up. */
export function easeGraphics(again: boolean): void {
  const now = graphicsPreset(prefs.get().graphics), to = again ? "lowest" : "low";
  if (now === to || now === "lowest") return;
  prefs.update((p) => applyGraphicsPreset(p.graphics, to));
}

/** The class of a WebGL renderer string. */
export function gpuClass(renderer: string): GpuClass {
  for (const [re, c] of GPU_CLASSES) if (re.test(renderer)) return c;
  return "unknown";
}

/** The preset a first load starts on (null: leave the defaults, High). `deviceMemory`: navigator.deviceMemory (GB). */
export function firstLoadPreset(renderer: string, deviceMemory?: number): GraphicsPreset | null {
  const c = gpuClass(renderer);
  if (c === "software") return "lowest";
  if (c === "weak" || (deviceMemory !== undefined && deviceMemory <= 2)) return "low";
  if (c === "integrated" || (deviceMemory !== undefined && deviceMemory <= 4)) return "medium";
  return null;
}

/** Why bestPreset chose what it did (Settings → Graphics → Detect best settings says it in words). */
export type DetectReason = "software" | "weak" | "memory2" | "integrated" | "memory4" | "capable" | "unknown" | "no-webgl";

/**
 * The first visit's auto-pick on demand (Settings → Graphics → Detect best settings): the same rule as a first load
 * (detectedPreset), with High where a first load leaves the defaults, and the reason.
 */
export function bestPreset(renderer: string, deviceMemory?: number): { preset: GraphicsPreset; reason: DetectReason } {
  if (!renderer) return { preset: "high", reason: "no-webgl" };
  const c = gpuClass(renderer);
  if (c === "software") return { preset: "lowest", reason: "software" };
  if (!DEVICE_CLASS_PRESETS) return { preset: "high", reason: c === "unknown" ? "unknown" : "capable" };
  if (c === "weak") return { preset: "low", reason: "weak" };
  if (deviceMemory !== undefined && deviceMemory <= 2) return { preset: "low", reason: "memory2" };
  if (c === "integrated") return { preset: "medium", reason: "integrated" };
  if (deviceMemory !== undefined && deviceMemory <= 4) return { preset: "medium", reason: "memory4" };
  return { preset: "high", reason: c === "unknown" ? "unknown" : "capable" };
}

/** What a first load on this renderer picks (autoTuneGraphics): Lowest on software, else firstLoadPreset's choice. */
function detectedPreset(renderer: string, deviceMemory?: number): GraphicsPreset | null {
  if (!renderer) return null;
  if (softwareRenderer(renderer)) return "lowest";
  return DEVICE_CLASS_PRESETS ? firstLoadPreset(renderer, deviceMemory) : null;
}

/** Graphics settings the auto-pick of `preset` gives: the defaults with the preset applied. */
function autoPicked(preset: GraphicsPreset): Prefs["graphics"] {
  const g = structuredClone(DEFAULT_PREFS.graphics);
  applyGraphicsPreset(g, preset);
  return g;
}

/** The settings v0.0.45's presets gave new values (and what every save before it has for them). */
const MOVED_IN_0045: Partial<Record<keyof Prefs["graphics"], unknown>> = { maxPixelRatio: 2, hdrMsaa: 4 };

/**
 * The preset whose auto-pick these graphics settings still are, untouched since: every graphics setting equals what
 * the first load's auto-pick of it gives, except Pixel density and HDR antialiasing, which must still be the 2 and 4
 * every save before v0.0.45 has (and the session-only flashlight). High is not an auto-pick (it is the defaults).
 * null: anything else.
 */
export function untouchedAutoPreset(g: Prefs["graphics"]): GraphicsPreset | null {
  const have = g as unknown as Record<string, unknown>;
  if (Object.entries(MOVED_IN_0045).some(([k, v]) => have[k] !== v)) return null;
  for (const preset of ["lowest", "low", "medium"] as const) {
    const want = autoPicked(preset) as unknown as Record<string, unknown>;
    if (Object.keys(want).every((k) => k in MOVED_IN_0045 || k === "flashlight" || have[k] === want[k])) return preset;
  }
  return null;
}

/** What the v0.0.45 move sets on settings still `preset`'s untouched auto-pick: its Pixel density and HDR antialiasing. */
export function presetMovePatch(preset: GraphicsPreset): Pick<Prefs["graphics"], "maxPixelRatio"> & Partial<Pick<Prefs["graphics"], "hdrMsaa">> {
  const hdrMsaa = PRESET_HDR_MSAA[preset];
  return { maxPixelRatio: PRESET_MAX_PIXEL_RATIO[preset], ...(hdrMsaa === null ? {} : { hdrMsaa }) };
}

/**
 * The preset whose Pixel density these settings should move to once (v0.0.45), or null to keep theirs: only settings
 * still exactly a Lowest / Low / Medium auto-pick, on a machine a first load would put on that same preset (a capable
 * GPU's player who chose Medium by hand keeps 2). `renderer` is asked only when the settings qualify.
 */
export function pixelDensityMigration(g: Prefs["graphics"], renderer: () => string, deviceMemory?: number): GraphicsPreset | null {
  const preset = untouchedAutoPreset(g);
  if (!preset) return null;
  return detectedPreset(renderer(), deviceMemory) === preset ? preset : null;
}

/** Whether a WebGL renderer string is a software rasterizer. */
export function softwareRenderer(name: string): boolean {
  return /swiftshader|basic render|llvmpipe|softpipe|software|\bwarp\b|mesa offscreen/i.test(name);
}

const softwareContexts = new WeakMap<object, boolean>();
/**
 * Whether this WebGL context draws on a software rasterizer (the menus' 3D previews then keep their flat swatches and
 * icons: on SwiftShader each preview frame and each new shader cost the whole page seconds, research/PERF-PREVIEWS-0.0.40.md).
 */
export function softwareContext(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  let s = softwareContexts.get(gl);
  if (s === undefined) {
    try {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      s = softwareRenderer(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    } catch {
      s = false;
    }
    softwareContexts.set(gl, s);
  }
  return s;
}

/** The WebGL renderer string, from a throwaway context (lost again at once). "" without WebGL. */
function probeRenderer(): string {
  try {
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    if (!gl) return "";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
  } catch {
    return "";
  }
}

/**
 * Once per browser, before the renderer is made: on a software renderer, the Lowest preset if the graphics settings
 * were never changed from the defaults (and with DEVICE_CLASS_PRESETS, firstLoadPreset's choice). Returns whether the
 * player should hear about it (software rendering seen for the first time).
 */
export function autoTuneGraphics(): { software: boolean; tuned: boolean } {
  let seen = false;
  let densityDone = false;
  try {
    seen = localStorage.getItem(KEY) !== null;
    densityDone = localStorage.getItem(DENSITY_KEY) !== null;
  } catch {
    return { software: false, tuned: false };
  }
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  if (seen) {
    if (!densityDone) migratePixelDensity(memory);
    return { software: false, tuned: false };
  }
  const name = probeRenderer();
  const software = !!name && softwareRenderer(name);
  const preset = detectedPreset(name, memory);
  const untouched = graphicsPreset(prefs.get().graphics) === "high";
  if (preset && untouched) prefs.update((p) => applyGraphicsPreset(p.graphics, preset));
  const tuned = software && untouched;
  try {
    localStorage.setItem(KEY, software ? "software" : "gpu");
    // (A first load's preset already has its density.)
    localStorage.setItem(DENSITY_KEY, "new");
  } catch {
    /* storage blocked: nothing persists anyway */
  }
  return { software, tuned };
}

/** Once per browser seen before v0.0.45: pixelDensityMigration (and presetMovePatch), then never again whatever it decided. */
function migratePixelDensity(memory?: number): void {
  const preset = pixelDensityMigration(prefs.get().graphics, probeRenderer, memory);
  if (preset) prefs.update((p) => void Object.assign(p.graphics, presetMovePatch(preset)));
  try {
    localStorage.setItem(DENSITY_KEY, preset ?? "kept");
  } catch {
    /* storage blocked: decided again next load, the same way */
  }
}
