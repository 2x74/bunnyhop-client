// How far behind the game the graphics card is (v0.1.0): the time from a frame's last draw call until the GPU has
// finished it. "It gets delayed the longer I play" is this number growing, or it isn't: then the wait is after the game
// (the compositor, the driver's queue to the display), which no page can measure.
//
// One frame every SAMPLE_MS while playing gets a fence (WebGL2), polled from timers until it signals: about 1 ms fine at
// first, 4 ms after a few polls (the browser's timer clamp). A busy main thread delays the poll, so a hitch can read
// high; the medians don't care. The numbers go into run diagnostics and the Input check's report.

/** Time between sampled frames (ms). */
export const SAMPLE_MS = 500;
/** Samples in each window: the first minute of play, and the last. */
export const WINDOW = 120;
/** A fence that takes longer than this (ms) is counted as this. */
export const GIVE_UP_MS = 1000;

type GL = Pick<WebGL2RenderingContext, "fenceSync" | "clientWaitSync" | "deleteSync" | "flush" | "isContextLost" | "SYNC_GPU_COMMANDS_COMPLETE" | "TIMEOUT_EXPIRED" | "WAIT_FAILED">;

export interface GpuLatencySummary {
  /** Median over the first minute of play (ms). */
  gpuFirst: number;
  /** Median and 95th percentile over the last minute of play (ms). */
  gpuP50: number;
  gpuP95: number;
  /** The longest of all samples (ms). */
  gpuMax: number;
}

export class GpuLatency {
  private gl: GL | null = null;
  private busy = false;
  private next = 0;
  private readonly first: number[] = [];
  private readonly last: number[] = [];
  private max = 0;
  /** The browser gave the canvas its low-latency path (Settings -> Graphics -> Low-latency canvas). */
  lowLatency = false;

  constructor(
    private readonly now: () => number = () => performance.now(),
    private readonly later: (fn: () => void) => void = (fn) => void setTimeout(fn, 1),
  ) {}

  /** The game's context (WebGL1 has no fences: nothing is measured). */
  use(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.gl = "fenceSync" in gl ? gl : null;
    this.lowLatency = gl.getContextAttributes?.()?.desynchronized === true;
  }

  /** After a frame's draw calls, while playing. */
  frame(): void {
    const gl = this.gl;
    if (!gl || this.busy) return;
    const at = this.now();
    if (at < this.next) return;
    this.next = at + SAMPLE_MS;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return;
    gl.flush();
    this.busy = true;
    const poll = () => {
      const r = gl.isContextLost() ? gl.WAIT_FAILED : gl.clientWaitSync(sync, 0, 0);
      const ms = this.now() - at;
      if (r === gl.TIMEOUT_EXPIRED && ms < GIVE_UP_MS) {
        gl.flush(); // (the GPU process reports a finished fence when it next sees work: frame-loop.ts GpuFence)
        return this.later(poll);
      }
      gl.deleteSync(sync);
      this.busy = false;
      if (r !== gl.WAIT_FAILED) this.add(Math.min(ms, GIVE_UP_MS));
    };
    this.later(poll);
  }

  private add(ms: number): void {
    if (this.first.length < WINDOW) this.first.push(ms);
    this.last.push(ms);
    if (this.last.length > WINDOW) this.last.shift();
    this.max = Math.max(this.max, ms);
  }

  /** Null before the first sample. */
  summary(): GpuLatencySummary | null {
    if (!this.last.length) return null;
    return { gpuFirst: pct(this.first, 0.5), gpuP50: pct(this.last, 0.5), gpuP95: pct(this.last, 0.95), gpuMax: r1(this.max) };
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10;
function pct(list: readonly number[], p: number): number {
  const s = [...list].sort((a, b) => a - b);
  return r1(s[Math.min(s.length - 1, Math.floor(s.length * p))]!);
}

/** The page's (main.ts feeds it). */
export const gpuLatency = new GpuLatency();
