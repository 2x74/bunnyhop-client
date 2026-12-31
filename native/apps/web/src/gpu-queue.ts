// Frames waiting at the graphics card, drained when they never run out (v0.1.2). With requestAnimationFrame every refresh
// brings a frame and every refresh finishes one, so a hitch that leaves two frames waiting leaves them waiting for good:
// the frame rate stays at the display's and everything shows two frames late, until the page is loaded again. (Run
// diagnostics, 2026-12: 240 fps on every map, and the card 1.3 frames behind on some visits and 3 to 4 on others; one
// visit went from 1.7 to 2.7 frames in 12 minutes. The players say "it gets delayed the longer I play".)
//
// So: when there were always at least two frames waiting for half a second, that many less one are skipped, one at a
// time, a few frames apart. What a skipped frame would have drawn is in the next: the simulation runs on its own clock,
// and input is read by its times. Where it doesn't help (the card is slower than the display, or the driver always holds
// that many), and where the queue is soon back, it is tried again later and later: a frame left out every second would be
// felt more than the frame it saves.
//
// Only in the normal loop: the uncapped one and "Uncap the whole browser" wait for the card at every frame (frame-loop.ts).
// Only in Chromium, where it was seen.

type GL = Pick<WebGL2RenderingContext, "fenceSync" | "clientWaitSync" | "deleteSync" | "isContextLost" | "SYNC_GPU_COMMANDS_COMPLETE" | "TIMEOUT_EXPIRED">;

/** A queue that was never shorter than this is standing. (One frame is always on its way.) */
export const STANDING = 2;
/** For this long, and at least so many frames. */
export const WATCH_MS = 500;
export const WATCH_FRAMES = 20;
/** Not looked at after a skipped frame: the gap it leaves is on its way to the screen for this long whatever happens. */
export const SETTLE_MS = 150;
/** Frames drawn between two skipped ones. */
export const APART = 4;
/** From one drain to the next at least this long; twice as long each time one is due again soon, up to LONGEST_MS. */
export const AGAIN_MS = 5000;
export const LONGEST_MS = 300_000;
/** More fences than this and the oldest is forgotten (a driver that never reports one). */
const MOST = 8;

/** Says when to skip a frame, from how many are waiting at each. Pure: gpu-queue.test.ts plays queues against it. */
export class QueueDrain {
  private from = -1;
  private frames = 0;
  private least = Infinity;
  /** Frames still to skip, and drawn since the last one. */
  private skips = 0;
  private since = 0;
  /** The last drain, and how long the next one waits after it. */
  private last = -Infinity;
  private wait = AGAIN_MS;
  /** Frames skipped so far. */
  skipped = 0;

  /** At a frame's start, with `waiting` frames at the card. True: skip this one. */
  frame(now: number, waiting: number): boolean {
    if (this.skips > 0) {
      if (++this.since <= APART) return false;
      this.since = 0;
      const more = waiting >= STANDING; // (it may have run out by itself meanwhile)
      if (more) this.skipped++, this.skips--;
      else this.skips = 0;
      if (!this.skips) this.restart(now + SETTLE_MS);
      return more;
    }
    if (this.from < 0) this.restart(now);
    if (now < this.from) return false;
    this.frames++;
    this.least = Math.min(this.least, waiting);
    if (now - this.from < WATCH_MS || this.frames < WATCH_FRAMES) return false;
    const least = this.least;
    this.restart(now);
    const gone = now - this.last;
    if (least >= STANDING && gone >= this.wait) {
      // Quiet for as long again after the wait: a new queue, not the same one coming back.
      this.wait = gone < this.wait * 2 ? Math.min(LONGEST_MS, this.wait * 2) : AGAIN_MS;
      this.last = now;
      this.skips = least - 1;
      this.since = 0;
    }
    return false;
  }

  /** Not playing, or another loop: what was seen says nothing about what comes. */
  reset(): void {
    this.from = -1;
    this.skips = 0;
  }

  private restart(now: number): void {
    this.from = now;
    this.frames = 0;
    this.least = Infinity;
  }
}

/** Frames this page has left out so far (run diagnostics: input-debug.ts). */
export const drained = { frames: 0 };

/** Chromium answers a fence from what it last heard. Safari asks its graphics process and waits, too much for every frame. */
const ANSWERS_AT_ONCE = typeof navigator !== "undefined" && "userAgentData" in navigator;

/** A fence behind every frame (WebGL2 in Chromium; elsewhere nothing is ever skipped). */
export class GpuQueue {
  private readonly gl: GL | null;
  private readonly fences: WebGLSync[] = [];
  readonly drain = new QueueDrain();

  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.gl = ANSWERS_AT_ONCE && "fenceSync" in gl ? gl : null;
  }

  /** After a frame's draw calls. (They go out with the frame: no flush of its own.) */
  mark(): void {
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return;
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (f) this.fences.push(f);
    if (this.fences.length > MOST) gl.deleteSync(this.fences.shift()!);
  }

  /** At a frame's start, while playing: whether to skip it. */
  skip(now: number): boolean {
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return this.clear(), false;
    while (this.fences.length && gl.clientWaitSync(this.fences[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(this.fences.shift()!);
    const skip = this.drain.frame(now, this.fences.length);
    if (skip) drained.frames++;
    return skip;
  }

  /** Not playing. */
  clear(): void {
    if (this.fences.length) for (const f of this.fences.splice(0)) this.gl?.deleteSync(f);
    this.drain.reset();
  }
}
