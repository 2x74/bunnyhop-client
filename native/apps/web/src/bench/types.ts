// The benchmark's shapes (Settings → Graphics → Run benchmark; bench/view.ts). The page asks a runner (BenchRunner) to
// play the scenes and hand back raw frame times; the page alone turns those into the numbers (bench/stats.ts), so a
// host that draws with its own renderer (the desktop client: native C++) is measured by the same definitions. The web
// runner (bench/web-runner.ts) draws through the game's own renderer; another host registers its own with
// setBenchRunner (bench/runner.ts). research and the lane notes: ~/bh-archive/v0045-perf/lanes/bench.md.

/** One fixed scene: a recorded run on a pinned map build, played for `seconds` of its own time. */
export interface BenchSceneDef {
  id: string;
  /** "Corridors", "Corridors, 12 players", ... */
  title: string;
  /** What it stresses, one line for the results. */
  what: string;
  map: string;
  /** The map build (BSP sha256): downloaded by hash, so a map update never changes the scene. */
  mapSha256: string;
  /** Simulated seconds the scene runs, the same on every machine. */
  seconds: number;
  /** Other players running the same route ahead of the camera (0 = none). */
  runners: number;
}

/** Where a runner is in a run (progress callback). */
export interface BenchProgress {
  /** 0-based index of the scene in the run, and the run's scene count. */
  scene: number;
  of: number;
  title: string;
  /** loading: map download and build; warming: shader compiles; settling: a short wait before the clock starts;
   * measuring: the clock runs; paused: the scene stopped (`reason`) and starts over on resume(). */
  phase: "loading" | "warming" | "settling" | "measuring" | "paused";
  /** Scene seconds measured so far, and the scene's span. */
  elapsed: number;
  span: number;
  /** Loading detail ("Downloading map", a size) or why it paused. */
  detail?: string;
}

/** What the frames were drawn with: the results say it, and two runs compare only with it in view. */
export interface BenchEnv {
  /** Who drew the frames. */
  renderer: "web" | "native";
  /** The GPU as the game already reports it (the WebGL renderer string), "" if hidden. */
  gpu: string;
  /** Browser / app and version, e.g. "Chrome 142", "Desktop app 0.2.6". */
  browser: string;
  /** The drawing buffer, in pixels. */
  width: number;
  height: number;
  /** Settings → Graphics: look, Quality preset (or "custom"), Potato mode. */
  look: string;
  quality: string;
  potato: boolean;
  /** Canvas MSAA samples actually in use (0 = off), and the HDR target's. */
  msaa: number;
  hdrMsaa: number;
  waterReflections: boolean;
  /** Render pixels per CSS pixel. */
  pixelRatio: number;
  /**
   * "vsync": frames paced by the display (tops out at its refresh rate); "uncapped": Exceed monitor FPS's loop;
   * "browser": the desktop app's whole-browser uncap (F10 → Uncap the whole browser), not held to the display either.
   */
  pacing: "vsync" | "uncapped" | "browser";
  /** The FPS limit the run kept (0 = lifted for the test). */
  fpsLimit: number;
}

/** A runner's raw result: per scene, every frame-to-frame interval (ms) inside the measured span. */
export interface BenchRaw {
  scenes: { id: string; intervals: ArrayLike<number> }[];
  env: BenchEnv;
}

/** A scene's (or the whole run's) numbers. Definitions: bench/stats.ts. */
export interface BenchStats {
  frames: number;
  seconds: number;
  avgFps: number;
  /** FPS of the average of the slowest 1% / 0.1% of frames. */
  low1Fps: number;
  low01Fps: number;
  medianMs: number;
  maxMs: number;
  /** Frames over max(2 x median, median + 4 ms). */
  stutters: { count: number; worstMs: number; perMinute: number };
}

export interface BenchSceneResult extends BenchStats {
  id: string;
  title: string;
  map: string;
  /** The frame-time graph: the slowest frame (ms) in each slice of the scene, slices of `step` seconds. */
  graph: { step: number; ms: number[] };
}

/** A finished run, as kept in this browser (bench/store.ts). */
export interface BenchRun {
  version: 1;
  /** ms since epoch. */
  at: number;
  overall: BenchStats;
  scenes: BenchSceneResult[];
  env: BenchEnv;
}

/**
 * Plays scenes and measures them. The web runner draws with the game's renderer; the desktop client can supply its
 * own (setBenchRunner). Scenes are played in order; the runner reports progress and pauses itself (phase "paused") when
 * it can't measure fairly (the window hidden or not focused), then plays that scene again from its start on resume().
 */
export interface BenchRunner {
  readonly kind: "web" | "native";
  start(
    o: { scenes: readonly BenchSceneDef[]; keepFpsLimit: boolean },
    progress: (p: BenchProgress) => void,
  ): BenchSession;
}

export interface BenchSession {
  /** The raw result, or null if cancelled. Rejects with a reason a player can read (a map that didn't load). */
  readonly done: Promise<BenchRaw | null>;
  cancel(): void;
  /** After a pause: play the paused scene again from its start. */
  resume(): void;
}
