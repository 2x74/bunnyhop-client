// How often a phone that can't keep up draws the HUD's numbers. A new timer or speed costs the browser a style, layout and
// paint pass over the page; on a weak phone that is as much as the game's whole frame, so there it waits for every second
// or third frame, about 15 times a second. The clock itself, the ghosts and the run never wait for it. Phones that keep up
// and computers draw it every frame.

/** Frame time (ms) from which a phone is behind, and under which it keeps up again. */
export const SLOW_MS = 21;
export const KEEPS_UP_MS = 17.8;
/** Between two draws while behind. */
export const HUD_GAP_MS = 48;
/** Behind is behind for a while: a lighter frame alone doesn't bring every number back at once. */
const HOLD_MS = 10_000;

export class HudPace {
  private frame = 16;
  private last = NaN;
  private drawn = -Infinity;
  private since = -Infinity;
  private key = "";
  slow = false;

  /** Whether to draw at `now` (ms). `key`: what must show at once when it changes (the run's state, a split). */
  due(now: number, key: string): boolean {
    const ms = now - this.last;
    this.last = now;
    if (ms > 0 && ms < 250) this.frame += (ms - this.frame) * 0.04;
    if (!this.slow ? this.frame > SLOW_MS : this.frame < KEEPS_UP_MS && now - this.since > HOLD_MS) {
      this.slow = !this.slow;
      this.since = now;
    }
    if (this.slow && key === this.key && now - this.drawn < HUD_GAP_MS) return false;
    this.key = key;
    this.drawn = now;
    return true;
  }
}
