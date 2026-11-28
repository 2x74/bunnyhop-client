// The benchmark's scene clock: a scene runs for a fixed span of its own (simulated) time, so every machine draws the
// same content, from the run's first tick to its last; a fast machine draws more frames of it, a slow one fewer. Scene
// time follows real time (a long frame moves the scene on as far as the time it took), so it plays at the speed it
// was recorded. The first frame is drawn at 0 and the last exactly at the span.

export class SceneClock {
  /** Scene time (s) of the last frame. */
  t = 0;
  /** Frames drawn so far. */
  frames = 0;
  constructor(readonly span: number) {}

  /** Scene time for the next frame, `dt` real seconds after the last one (the first frame is at 0). */
  next(dt: number): number {
    if (this.frames++ === 0) return (this.t = 0);
    this.t = Math.min(this.span, this.t + Math.max(0, Number.isFinite(dt) ? dt : 0));
    return this.t;
  }

  /** The last frame drew the end of the span. */
  get done(): boolean {
    return this.frames > 0 && this.t >= this.span;
  }

  /** From the start again (a paused scene is played again whole). */
  reset(): void {
    this.t = 0;
    this.frames = 0;
  }
}

/** The tick (fractional) a scene time shows, for a scene starting at `startTick` on a `tickInterval` (s) run. */
export function sceneTick(startTick: number, t: number, tickInterval: number): number {
  return startTick + t / tickInterval;
}
