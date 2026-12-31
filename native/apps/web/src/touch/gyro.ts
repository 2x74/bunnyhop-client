// Turning the phone turns the view (touchSettings.gyro). The browser reports how fast the phone turns about its own axes
// (devicemotion, 60 a second), and that becomes degrees to the side and up or down, however the phone is held: upright,
// tilted back or flat on a desk. The first half is DOM-free; GyroSensor listens.

import { touchSettings } from "./settings";

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** Slower than this (deg/s) is a hand holding still, and from there to FULL_RATE it counts more and more. The style strafes on any turn at all, so a tremor must not be one. */
export const STILL_RATE = 1.5;
export const FULL_RATE = 5;
/** No report for this long: the sensor has stopped, and so does the turn. */
export const STALE_MS = 120;
/** How far one report moves the kept idea of where up is: a shake must not. */
const UP_SHARE = 0.08;

/** A turn as a phone reports it, without the hand's tremor. */
export const steady = (rate: number): number => rate * Math.min(1, Math.max(0, (Math.abs(rate) - STILL_RATE) / (FULL_RATE - STILL_RATE)));

/** From the phone's axes to the screen's (x right, y up, z out of it), for the way round it is held (0, 90, 180, 270 to the left). */
export function toScreen(v: Vec, angle: number): Vec {
  const a = (angle * Math.PI) / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z };
}

/**
 * Degrees a second to the right and down, from the turn about the screen's axes and `up` (any length). To the side is the
 * turn about the real vertical, and the phone needn't turn about it exactly: up to 45 degrees off counts in full.
 */
export function viewRate(turn: Vec, up: Vec): { right: number; down: number } {
  const len = Math.hypot(up.x, up.y, up.z) || 1;
  const level = (turn.y * up.y + turn.z * up.z) / len;
  const side = Math.sign(level) * Math.min(Math.abs(level) * Math.SQRT2, Math.hypot(turn.y, turn.z));
  return { right: -steady(side) + 0, down: -steady(turn.x) + 0 };
}

/** How far round to the left the phone is, by where up is. */
const quarter = (up: Vec): number => (Math.atan2(up.x, up.y) * 180) / Math.PI;
const apart = (a: number, b: number): number => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

/**
 * Which way round the phone is held, from gravity: an iPad held sideways says it is upright (WebKit counts its angle from
 * the wide way, the sensors from the tall one), and so may a phone that unfolds. With the phone near flat gravity can't
 * tell, and the last answer stays; to start with, `said`.
 */
export class Held {
  private at: number | null = null;
  private since: number | null = null;

  angle(up: Vec, said: number, now: number): number {
    const flat = Math.hypot(up.x, up.y) / (Math.hypot(up.x, up.y, up.z) || 1);
    const a = quarter(up), next = Math.round(a / 90) * 90;
    if (this.at === null) {
      if (flat < 0.25) return said;
      return (this.at = next);
    }
    // Steering with it isn't turning it round: well past the corner, and for a while.
    if (flat < 0.5 || apart(a, this.at) < 60) this.since = null;
    else if (now - (this.since ??= now) >= 400) (this.at = next), (this.since = null);
    return this.at;
  }

  reset(): void {
    this.at = this.since = null;
  }
}

/** Each report holds until the next one, so the frames in between turn evenly and no degree is lost or counted twice. */
export class GyroTurn {
  private rate = { right: 0, down: 0 };
  private at = 0;
  private reported = -Infinity;
  private right = 0;
  private down = 0;

  report(rate: { right: number; down: number }, now: number): void {
    this.run(now);
    this.rate = rate;
    this.reported = now;
  }

  /** The degrees since the last call. */
  take(now: number): { right: number; down: number } {
    this.run(now);
    const { right, down } = this;
    this.right = this.down = 0;
    return { right, down };
  }

  reset(): void {
    this.rate = { right: 0, down: 0 };
    this.right = this.down = 0;
  }

  private run(now: number): void {
    const dt = Math.max(0, Math.min(now, this.reported + STALE_MS) - this.at) / 1000;
    this.at = now;
    this.right += this.rate.right * dt;
    this.down += this.rate.down * dt;
  }
}

/** Motion can need the player's yes, asked in a tap: on iPhones and iPads always, in Chrome only where it was switched off. */
type Asks = { requestPermission?: () => Promise<PermissionState> };
const asks = (): Asks["requestPermission"] => (typeof DeviceMotionEvent === "undefined" ? undefined : (DeviceMotionEvent as unknown as Asks).requestPermission);
/** iPhones and iPads (WebKit) report gravity upside down. */
const upsideDown = () => typeof window !== "undefined" && "GestureEvent" in window;
export const gyroHere = (): boolean => typeof DeviceMotionEvent !== "undefined";

/** What the browser says. Android means its sensors' axes by it; on iPhones and iPads gravity decides (Held). */
const said = (): number => (window as { orientation?: number }).orientation ?? screen.orientation?.angle ?? 0;
/** Why the gyroscope switched itself off, until it is tried again: the panel says it under the switch. */
let problem = "";
export const gyroProblem = (): string => problem;

/** A phone with a gyroscope answers well within this. */
const ANSWER_MS = 2500;

export class GyroSensor {
  private readonly turn = new GyroTurn();
  private readonly held = new Held();
  private up: Vec | null = null;
  private allowed = !asks();
  private asking = false;
  private listening = false;
  private playing = false;
  /** It has answered on this page: there is one. */
  private works = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private frame = 0;

  /** `look`: degrees to turn the view by, once a frame while the phone turns. `still`: the view waits (a panel is open). `say`: why it switched itself off. */
  constructor(private readonly o: { look(right: number, down: number): void; still(): boolean; say(why: string): void }) {
    // The switch is a tap, and so is Tap to start on a later visit: either may ask an iPhone.
    for (const t of ["click", "touchend"] as const) document.addEventListener(t, () => this.ask(), { capture: true });
    touchSettings.subscribe((s) => {
      if (s.gyro) problem = "";
      this.ask();
      this.sync();
    });
    this.sync();
  }

  play(on: boolean): void {
    this.playing = on;
    this.sync();
  }

  private ask(): void {
    const request = asks();
    if (this.allowed || this.asking || !request || !touchSettings.get().gyro) return;
    this.asking = true;
    request.call(DeviceMotionEvent).then(
      (answer) => {
        this.asking = false;
        this.allowed = answer === "granted";
        if (this.allowed) this.sync();
        else this.fail("Motion access was refused. Open the game again and allow it, or allow motion sensors in the browser's settings for this site.");
      },
      () => (this.asking = false), // (that wasn't a tap to the browser: the next one asks)
    );
  }

  /** Listens while playing, and right after the switch, to see that there is one. */
  private sync(): void {
    const on = touchSettings.get().gyro && this.allowed && (this.playing || !this.works);
    if (on === this.listening) return;
    this.listening = on;
    this.turn.reset();
    this.held.reset();
    this.up = null;
    clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    if (!on) return removeEventListener("devicemotion", this.moved);
    addEventListener("devicemotion", this.moved);
    this.frame = requestAnimationFrame(this.step);
    this.wait();
  }

  private wait(): void {
    if (this.works) return;
    this.timer = setTimeout(() => {
      if (!this.listening || this.works) return;
      if (document.hidden) return this.wait();
      this.fail("No gyroscope found. If this phone has one, allow motion sensors for bunnyhop.lol in the browser.");
    }, ANSWER_MS);
  }

  private fail(why: string): void {
    problem = why;
    touchSettings.set({ gyro: false });
    this.o.say(why);
  }

  private readonly moved = (e: DeviceMotionEvent): void => {
    const r = e.rotationRate, g = e.accelerationIncludingGravity;
    if (r?.alpha == null || r.beta == null || r.gamma == null || g?.x == null || g.y == null || g.z == null) return;
    if (!this.works) (this.works = true), this.sync();
    if (!this.listening) return;
    const apple = upsideDown(), s = apple ? -1 : 1;
    const up = { x: g.x * s, y: g.y * s, z: g.z * s }; // (the phone's axes: turning it round needs no new start)
    const was = (this.up ??= up);
    this.up = { x: was.x + (up.x - was.x) * UP_SHARE, y: was.y + (up.y - was.y) * UP_SHARE, z: was.z + (up.z - was.z) * UP_SHARE };
    const now = performance.now(), at = apple ? this.held.angle(this.up, said(), now) : said();
    this.turn.report(viewRate(toScreen({ x: r.alpha, y: r.beta, z: r.gamma }, at), toScreen(this.up, at)), now);
  };

  private readonly step = (): void => {
    if (!this.listening) return;
    this.frame = requestAnimationFrame(this.step);
    const { right, down } = this.turn.take(performance.now());
    if (!(right || down) || !this.playing || this.o.still()) return;
    const { gyroX, gyroY } = touchSettings.get();
    this.o.look(right * gyroX, down * gyroY);
  };
}
