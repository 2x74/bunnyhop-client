// The graphics driver (or the browser's GPU process) restarted: the canvas loses its WebGL context, draws nothing and
// gets it back a moment later, or never. three.js rebuilds its side when it comes back; this is the player's side:
// the game holds still while nothing can be drawn (main.ts asks `lost` before it runs a tick), a notice says why, and
// after STUCK_MS without a picture it offers a reload. DOM-free (test/gl-loss.test.ts); ui/gl-loss-notice.ts draws it.

/** No context back after this long: offer the ways out. */
export const STUCK_MS = 5000;

export interface GlLossView {
  /** Up from the loss until the context is back. */
  waiting(): void;
  /** Still nothing after STUCK_MS. */
  stuck(): void;
  /** The context is back. */
  restored(): void;
}

export interface GlLossOptions extends GlLossView {
  /** Let go of the mouse, which pauses the game like Esc. */
  pause(): void;
  /** The picture is gone: before anything else hears of it. */
  lost?(): void;
  /** For the feedback form's error log. */
  note(text: string): void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  now?: () => number;
}

export class GlLoss {
  /** Nothing can be drawn right now. */
  lost = false;
  /** Losses on this page. */
  count = 0;
  private timer: unknown = null;
  private lostAt = 0;

  constructor(canvas: Pick<EventTarget, "addEventListener">, private o: GlLossOptions) {
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault(); // (three.js does too: without it the browser never gives the context back)
      this.onLost();
    });
    canvas.addEventListener("webglcontextrestored", () => this.onRestored());
  }

  private now(): number {
    return this.o.now?.() ?? performance.now();
  }

  private onLost(): void {
    if (this.lost) return;
    this.lost = true;
    this.count++;
    this.lostAt = this.now();
    this.o.lost?.();
    this.o.note(`WebGL context lost (${this.count} on this page)`);
    this.o.pause();
    this.o.waiting();
    this.timer = (this.o.setTimer ?? setTimeout)(() => this.lost && this.o.stuck(), STUCK_MS);
  }

  private onRestored(): void {
    if (!this.lost) return;
    this.lost = false;
    (this.o.clearTimer ?? (clearTimeout as (id: unknown) => void))(this.timer);
    this.o.note(`WebGL context restored after ${Math.round(this.now() - this.lostAt)} ms`);
    this.o.restored();
  }
}
