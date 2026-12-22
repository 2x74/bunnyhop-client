// Display-only turn pace, inspired by https://github.com/2x74/strafetrainer.
// Pace is yaw change relative to atan(air push / speed). Bar colour uses the core's clean AirAccelerate observation.
// Every style: the command is the style-filtered one core.step received, so its wish direction (forward * view forward +
// side * view right, as in the core) is the style's. The velocity turns towards the wish, and the view has to follow it.
import type { TickCmd } from "../timer";
import type { ChatCommand } from "../chat-commands";

export type TrainerCue = "ready" | "keys" | "direction" | "slow" | "good" | "fast";
/**
 * `side`: the way the strafe turns, -1 left, 1 right (A / D in Normal), 0 none (the follow-the-turn gauge mirrors on it).
 * `bar` / `barSide`: the Bar look's own average, where a tick with nothing to judge counts as 0, so the fill grows out of
 * its edge after a strafe switch and fades when the strafing stops. Absent when 0; previews and the layout editor leave
 * it out too, and the Bar look then shows `pace` and `side`.
 */
export interface TrainerReading { cue: TrainerCue; pace: number | null; side: number; bar?: number; barSide?: number; gain?: number | null; gauge?: number }
export interface TrainerSample {
  /** Exact core observation (absent / NaN on older WASM or unjudgeable ticks). */
  airSpeedGain?: number;
  airBestGain?: number;
  /** Double-precision post-tick length for Bar parity; legacy replay pace keeps its f32 cache. */
  barSpeed?: number;
  speed: number;
  /** Heading of the horizontal velocity (degrees, the core's yaw convention). Absent: the turn follows the side key. */
  velYaw?: number;
  /**
   * Physics 28+ Auto-strafe (styles.ts StyleFilter.lead): the next command's yaw, the live mouse. Its key comes from the
   * turn from this command's yaw to that one, so that is the turn judged (NaN: none yet, a still mouse). Absent: the turn
   * from the previous command's yaw to this one's.
   */
  turnYaw?: number;
  grounded: boolean;
  onLadder: boolean;
  tick: number;
  dt: number;
  maxSpeed: number;
  airAccelerate: number;
  interrupted?: boolean;
  /** This tick took off (core EVENT_JUMPED): perfect hops may never show a grounded tick between jumps. */
  jumped?: boolean;
}

export type TrainerZone = "good" | "ok" | "bad";
/** Highest pace the gauge shows (its right end). */
export const PACE_MAX = 200;
/** The amber band reaches this many times the on-pace width from 100%. */
const OK_SPAN = 3;

/** Which band `pace` falls in, with ±`width` % around 100 counted as on pace. */
export function trainerZone(pace: number, width: number): TrainerZone {
  const off = Math.abs(pace - 100);
  return off <= width ? "good" : off <= width * OK_SPAN ? "ok" : "bad";
}

/** Where the marker sits along the gauge (0 = left end, 1 = right end). Following the turn mirrors left strafes. */
export function trainerPosition(pace: number, side: number, follow: boolean): number {
  const x = Math.max(0, Math.min(PACE_MAX, pace)) / PACE_MAX;
  return follow && side < 0 ? 1 - x : x;
}

/** Fixed Bar bands, ordered by actual gain; names are stable custom-CSS hooks. */
export type BarBand = "perfect" | "good" | "ok" | "low" | "high";
/** u/s, calibrated against real replay float roundoff; see NATIVE-SPEC.md and trainer-gain-check.ts. */
export const BAR_SPEED_EPSILON = 0.0001;
export const BAR_PERFECT_GAIN = 0.99;
export const BAR_GOOD_GAIN = 0.9;
/** Neutralise speed noise before division: the tolerance is in u/s, not a speed-dependent gain ratio. */
export function barGain(delta: number | undefined, best: number | undefined): number | null {
  if (delta == null || best == null || !Number.isFinite(delta) || !Number.isFinite(best) || best <= 0) return null;
  return Math.abs(delta) <= BAR_SPEED_EPSILON ? 0 : delta / best;
}
/** Share of the Bar track filled (0..1): 100% pace reaches the centre tick, PACE_MAX the far end. */
export function barFill(pace: number | null): number {
  return pace !== null && pace > 0 ? Math.min(1, pace / PACE_MAX) : 0;
}
/** The edge the Bar's fill grows from: turning right (D) fills from the left, turning left (A) from the right. */
export function barEdge(side: number): "left" | "right" {
  return side < 0 ? "right" : "left";
}
/** Red is loss, white is zero / unjudgeable, orange → green → blue is increasing positive gain. */
export function barBand(gain: number | null | undefined): BarBand {
  if (gain == null || !Number.isFinite(gain) || gain === 0) return "low";
  if (gain < 0) return "high";
  if (gain > BAR_PERFECT_GAIN) return "perfect";
  return gain > BAR_GOOD_GAIN ? "good" : "ok";
}

/**
 * The Arc look reads the Bar's average: it sinks back to the left between strafes and climbs after a switch, so the
 * needle sweeps instead of jumping. Previews and the layout editor leave `bar` out and show `pace`.
 */
export function arcPace(r: TrainerReading): number | null {
  return r.bar ?? r.pace;
}
/** The Gauge look reads its own needle filter (StrafeTrainer.feedGauge); previews and the layout editor show `pace`. */
export function gaugePace(r: TrainerReading): number | null {
  if (r.gauge === undefined) return r.pace;
  return r.gauge > 0 || r.pace !== null ? r.gauge : null;
}
/**
 * The Gauge's needle eases towards each tick's sync pace (gaugeSync) with this half-life in ticks per Smoothing tick:
 * Smoothing 8 (the default) is a 4-tick half-life, 40 ms at 100 tick. A bad strafe switch snaps it flat for GAUGE_FLAT
 * ticks: flat red on the switch tick when the new wish points back against the velocity (sync pace >= GAUGE_RED: the key
 * came with or after the mouse), flat blue on a tick turning against the keys that gains nothing (<= GAUGE_BLUE: the key
 * came two or more ticks before the mouse). The single ground tick of a hop holds it for at most GAUGE_HOLD ticks, and
 * so do ticks turning against the keys while the sync pace is unknown (no velocity heading yet: StrafeTrainer.feedGauge).
 */
export const GAUGE_HALF_LIFE = 0.5;
export const GAUGE_HOLD = 8;
export const GAUGE_RED = 190;
export const GAUGE_BLUE = 10;
export const GAUGE_FLAT = 2;
/**
 * The sync pace of a tick: 100 x (1 - v.w / push), 0..PACE_MAX, with `v` the velocity the tick started with (length,
 * heading in degrees) and `w` this command's unit wish (the core's: forward x view forward + side x view right). 100 is a
 * wish square to the velocity, the steady strafe's; 0 or less gains nothing; PACE_MAX or more loses speed. Null: no wish.
 */
export function gaugeSync(speed: number, velYaw: number, forward: number, side: number, yaw: number, push: number): number | null {
  const y = yaw * Math.PI / 180, vy = velYaw * Math.PI / 180;
  const wx = forward * Math.cos(y) + side * Math.sin(y), wy = forward * Math.sin(y) - side * Math.cos(y);
  const len = Math.hypot(wx, wy);
  if (!(len > 0) || !(push > 0)) return null;
  const dot = speed * (Math.cos(vy) * wx + Math.sin(vy) * wy) / len;
  return Math.max(0, Math.min(PACE_MAX, 100 * (1 - dot / push)));
}
/** Share of the gap to this tick's pace the Gauge's needle closes per tick, for a Smoothing of `smoothing` ticks. */
export function gaugeEase(smoothing: number): number {
  return 1 - 0.5 ** (1 / Math.max(0.5, Math.round(smoothing) * GAUGE_HALF_LIFE));
}
/** The needle in degrees from straight up, positive to the right: 0% (or nothing) lies flat left, 100% stands up, PACE_MAX lies flat right. */
export function gaugeAngle(pace: number | null): number {
  return pace !== null && pace > 0 ? (Math.min(PACE_MAX, pace) / PACE_MAX * 2 - 1) * 90 : -90;
}
/** The Gauge and Arc cue: `pace` (the look's own) against the on-pace zone; with no live pace, the reading's (keys, direction, ready). */
export function gaugeCue(r: TrainerReading, zone: number, pace: number | null): TrainerCue {
  if (r.pace === null || pace === null) return r.cue;
  return trainerZone(pace, zone) === "good" ? "good" : pace < 100 ? "slow" : "fast";
}
/**
 * The Gauge's dial in SVG user units, the pivot at the origin and y down (native ports these numbers as they are).
 * The view box is GAUGE_BOX; the zone arcs sit on GAUGE_R, the needle reaches GAUGE_NEEDLE.
 */
export const GAUGE_R = 44;
export const GAUGE_NEEDLE = 40;
export const GAUGE_BOX = [-50, -51, 100, 56] as const;
/**
 * The Gauge look's filled dial in the same units: the face is a half disc of radius DISC_R (its colours by angle are in
 * strafe-trainer.css: blue flat left, white straight up, red flat right), the hub a circle of
 * DISC_HUB on the pivot, and the needle the wedge discNeedle() draws pointing straight up.
 */
export const DISC_R = 48;
export const DISC_HUB = 6.2;
export const DISC_BOX = [-50, -50, 100, 57] as const;
/** The needle: DISC_NEEDLE_BASE half-wide at the pivot, narrowing to a tip rounded on DISC_NEEDLE_TIP at DISC_NEEDLE. */
export const DISC_NEEDLE = 46.5;
export const DISC_NEEDLE_BASE = 6.2;
export const DISC_NEEDLE_TIP = 0.4;
export function discNeedle(base = DISC_NEEDLE_BASE): string {
  const y = -(DISC_NEEDLE - DISC_NEEDLE_TIP);
  return `M${-base} 0L${-DISC_NEEDLE_TIP} ${y}A${DISC_NEEDLE_TIP} ${DISC_NEEDLE_TIP} 0 0 1 ${DISC_NEEDLE_TIP} ${y}L${base} 0Z`;
}
/** The arc on radius `r` from `from` to `to` degrees (from straight up, positive to the right), as an SVG path. */
export function gaugeArc(r: number, from: number, to: number): string {
  const at = (a: number) => `${+(r * Math.sin(a * Math.PI / 180)).toFixed(3)} ${+(-r * Math.cos(a * Math.PI / 180)).toFixed(3)}`;
  return `M${at(from)}A${r} ${r} 0 0 1 ${at(to)}`;
}

/**
 * The way the view has to turn to follow this strafe: 1 left (yaw rising), -1 right, 0 no wish. The core's wish is
 * forward * (cos yaw, sin yaw) + side * (sin yaw, -cos yaw); the velocity rotates towards whichever side of it the wish
 * lies on, which covers W/S strafes (W-Only, Sideways) and a view facing back (Backwards).
 */
export function strafeTurn(forward: number, side: number, yaw: number, velYaw?: number): number {
  if (!forward && !side) return 0;
  if (velYaw !== undefined && Number.isFinite(velYaw)) {
    const wishYaw = yaw + Math.atan2(-side, forward) * 180 / Math.PI;
    const off = ((wishYaw - velYaw + 540) % 360 + 360) % 360 - 180;
    if (Math.abs(off) > 1e-3 && Math.abs(off) < 180 - 1e-3) return Math.sign(off);
  }
  return -Math.sign(side);
}

/** The view's turn judged on this tick (TrainerSample.turnYaw), wrapped to ±180. */
function judgedTurn(yaw: number, previousYaw: number, turnYaw: number | undefined): number {
  const d = turnYaw === undefined ? yaw - previousYaw : Number.isFinite(turnYaw) ? turnYaw - yaw : 0;
  return ((d + 540) % 360 + 360) % 360 - 180;
}

export class StrafeTrainer {
  reading: TrainerReading = { cue: "ready", pace: null, side: 0 };
  /** Ticks averaged into the reading (1 = every tick as it comes). */
  smoothing = 8;
  /** ± % around 100 that counts as on pace (the cue's "good"). */
  zone = 10;
  private yaw = NaN;
  private tick = -1;
  private side = 0;
  private window: number[] = [];
  private sum = 0;
  private air = { sum: 0, n: 0 };
  private landed: number | null = null;
  /** The average pace of the last finished jump (the Bar look's number), kept until a reset. */
  lastJump: number | null = null;
  private barWindow: number[] = [];
  private barSum = 0;
  private barSide = 0;
  private groundTicks = 0;
  private needle = 0;
  private needleHeld = 0;
  /** Ticks left in a Gauge flatten. */
  private needleFlat = 0;
  /** The velocity the last tick ended with (the Gauge's sync pace), and the last strafe turn (its switch ticks). */
  private lastVel: { speed: number; yaw: number } | null = null;
  private lastTurn = 0;
  /** Gauge snaps so far (red / blue): tools and tests count them. */
  flattens = { red: 0, blue: 0 };

  reset(): void {
    this.yaw = NaN;
    this.tick = -1;
    this.side = 0;
    this.clear();
    this.air = { sum: 0, n: 0 };
    this.landed = null;
    this.lastJump = null;
    this.clearBar();
    this.groundTicks = 0;
    this.needle = 0;
    this.needleHeld = 0;
    this.needleFlat = 0;
    this.lastVel = null;
    this.lastTurn = 0;
    this.reading = { cue: "ready", pace: null, side: 0 };
  }

  /** The average pace of the jump that just ended, once (null: none since, or nothing to judge). */
  takeLanding(): number | null {
    const v = this.landed;
    this.landed = null;
    return v;
  }

  private clear(): void {
    this.window.length = 0;
    this.sum = 0;
  }

  private clearBar(): void {
    this.barWindow.length = 0;
    this.barSum = 0;
    this.barSide = 0;
  }

  /** Adds a tick to the Bar's average and returns it: the window's empty part counts as 0. */
  private pushBar(raw: number): number {
    const n = Math.max(1, Math.round(this.smoothing));
    this.barWindow.push(raw);
    this.barSum += raw;
    while (this.barWindow.length > n) this.barSum -= this.barWindow.shift()!;
    return this.barSum / n;
  }

  feed(cmd: TickCmd, s: TrainerSample): void {
    const yaw = this.yaw;
    const continuous = this.tick + 1 === s.tick;
    this.feedPace(cmd, s);
    this.feedBar(cmd, s, yaw, continuous);
    this.feedGauge(cmd, s, yaw, continuous);
  }

  /** The original three looks' reading and jump statistics are deliberately unchanged. */
  private feedPace(cmd: TickCmd, s: TrainerSample): void {
    const previousYaw = this.yaw;
    const continuous = this.tick + 1 === s.tick;
    this.yaw = cmd.yaw;
    this.tick = s.tick;
    this.groundTicks = s.grounded ? this.groundTicks + 1 : 0;
    const idle = (cue: TrainerCue) => {
      this.clear();
      this.side = 0;
      this.reading = { cue, pace: null, side: 0 };
    };
    if (![s.speed, s.dt, s.maxSpeed, s.airAccelerate, cmd.yaw, cmd.side].every(Number.isFinite) || s.dt <= 0 || s.interrupted || !continuous || !Number.isFinite(previousYaw)) {
      this.air = { sum: 0, n: 0 };
      return idle("ready");
    }
    // A landing or the next takeoff closes the jump: its average pace (the per-jump sound), if strafed long enough.
    if (s.grounded || s.onLadder || s.jumped) {
      if (!s.onLadder && this.air.n >= 5) this.landed = this.lastJump = this.air.sum / this.air.n;
      this.air = { sum: 0, n: 0 };
    }
    if (s.grounded || s.onLadder) return idle("ready");
    if (s.speed < 100) return idle("ready");
    const side = -strafeTurn(cmd.forward, cmd.side, cmd.yaw, s.velYaw);
    if (!side) return idle("keys");
    const delta = judgedTurn(cmd.yaw, previousYaw, s.turnYaw);
    if (Math.abs(delta) > 0.001 && Math.sign(delta) === side) return idle("direction");
    // CSS air wishspeed is capped at 30 u/s; also respect lower per-tick acceleration.
    const push = Math.min(30, s.maxSpeed, s.airAccelerate * s.maxSpeed * s.dt);
    if (push <= 0) return idle("ready");
    const ideal = Math.atan2(push, s.speed) * 180 / Math.PI;
    const raw = Math.min(PACE_MAX, 100 * Math.abs(delta) / ideal);
    this.air.sum += raw;
    this.air.n++;
    // A strafe switch starts a fresh average: the old side's pace says nothing about this one.
    if (side !== this.side) this.clear();
    this.side = side;
    const n = Math.max(1, Math.round(this.smoothing));
    this.window.push(raw);
    this.sum += raw;
    while (this.window.length > n) this.sum -= this.window.shift()!;
    const pace = this.sum / this.window.length;
    const zone = trainerZone(pace, this.zone);
    this.reading = { cue: zone === "good" ? "good" : pace < 100 ? "slow" : "fast", pace, side };
  }

  private feedBar(cmd: TickCmd, s: TrainerSample, previousYaw: number, continuous: boolean): void {
    if (!Number.isFinite(s.speed) || !Number.isFinite(s.dt) || !Number.isFinite(s.maxSpeed)
      || !Number.isFinite(s.airAccelerate) || !Number.isFinite(cmd.yaw) || !Number.isFinite(cmd.side) || !Number.isFinite(cmd.forward)
      || s.dt <= 0 || s.interrupted || !continuous || !Number.isFinite(previousYaw)) {
      this.clearBar();
      return;
    }
    // Colour always describes THIS tick, including a held W or a turn against the key. Never carry a red
    // through a landing or a trigger. Fill still smooths turn pace; gain cannot be recovered from that average.
    const speed = s.barSpeed ?? s.speed;
    const active = !s.grounded && !s.onLadder && speed >= 100 && !!(cmd.side || cmd.forward);
    this.reading.gain = active ? barGain(s.airSpeedGain, s.airBestGain) : null;
    const delta = judgedTurn(cmd.yaw, previousYaw, s.turnYaw);
    const turn = -strafeTurn(cmd.forward, cmd.side, cmd.yaw, s.velYaw);
    const side = turn || -Math.sign(delta) || this.barSide || 1;
    const push = Math.min(30, s.maxSpeed, s.airAccelerate * s.maxSpeed * s.dt);
    let bar: number;
    const against = !!turn && Math.abs(delta) > 0.001 && Math.sign(delta) === turn;
    if (active && !against && push > 0) {
      if (side !== this.barSide) this.clearBar();
      this.barSide = side;
      bar = this.pushBar(Math.min(PACE_MAX, 100 * Math.abs(delta) / (Math.atan2(push, speed) * 180 / Math.PI)));
    } else {
      // One grounded tick holds the geometry of a hop, but its colour is neutral immediately.
      bar = this.groundTicks === 1 ? this.barSum / Math.max(1, Math.round(this.smoothing)) : this.pushBar(0);
    }
    if (bar > 1e-6) {
      this.reading.bar = bar;
      this.reading.barSide = this.barSide;
    }
  }

  /**
   * The Gauge look's needle: eases towards this tick's sync pace (gaugeSync), towards 0 when there is nothing to judge,
   * holds through the one ground tick of a hop, and snaps flat on a bad strafe switch (GAUGE_RED / GAUGE_BLUE). Without
   * the last tick's velocity (the first tick, or a feed with no heading) it judges the turn ratio and holds through ticks
   * turning against the keys instead.
   */
  private feedGauge(cmd: TickCmd, s: TrainerSample, previousYaw: number, continuous: boolean): void {
    const speed = s.barSpeed ?? s.speed;
    const lastVel = this.lastVel;
    this.lastVel = s.velYaw !== undefined && Number.isFinite(s.velYaw) && Number.isFinite(speed) ? { speed, yaw: s.velYaw } : null;
    if (![s.speed, s.dt, s.maxSpeed, s.airAccelerate, cmd.yaw, cmd.side, cmd.forward].every(Number.isFinite)
      || s.dt <= 0 || s.interrupted || !continuous || !Number.isFinite(previousYaw)) {
      this.needle = this.needleHeld = this.needleFlat = this.lastTurn = 0;
      this.reading.gauge = 0;
      return;
    }
    const push = Math.min(30, s.maxSpeed, s.airAccelerate * s.maxSpeed * s.dt);
    const active = !s.grounded && !s.onLadder && speed >= 100 && !!(cmd.side || cmd.forward) && push > 0;
    const delta = judgedTurn(cmd.yaw, previousYaw, s.turnYaw);
    const turn = -strafeTurn(cmd.forward, cmd.side, cmd.yaw, s.velYaw);
    const against = !!turn && Math.abs(delta) > 0.001 && Math.sign(delta) === turn;
    const switched = !!turn && !!this.lastTurn && turn !== this.lastTurn;
    if (turn) this.lastTurn = turn;
    const q = active && lastVel ? gaugeSync(lastVel.speed, lastVel.yaw, cmd.forward, cmd.side, cmd.yaw, push) : null;
    let target: number | null;
    if (q !== null && switched && q >= GAUGE_RED) return this.flatten(PACE_MAX, "red");
    if (q !== null && against && q <= GAUGE_BLUE) return this.flatten(0, "blue");
    if (this.needleFlat > 0) {
      this.needleFlat--;
      this.reading.gauge = this.needle;
      return;
    }
    if (q !== null) target = q;
    else if (active) target = against ? null : Math.min(PACE_MAX, 100 * Math.abs(delta) / (Math.atan2(push, speed) * 180 / Math.PI));
    else target = this.groundTicks === 1 ? null : 0;
    if (target === null) {
      if (++this.needleHeld > GAUGE_HOLD) target = 0;
    } else this.needleHeld = 0;
    if (target !== null) this.needle += (target - this.needle) * gaugeEase(this.smoothing);
    this.reading.gauge = this.needle < 0.05 ? 0 : this.needle;
  }

  /** A Gauge flatten: the needle at `at` for GAUGE_FLAT ticks (this one included); a new one replaces a running one. */
  private flatten(at: number, kind: "red" | "blue"): void {
    this.needle = at;
    this.needleFlat = GAUGE_FLAT - 1;
    this.needleHeld = 0;
    this.flattens[kind]++;
    this.reading.gauge = at;
  }
}

export function trainerCommand(get: () => boolean, set: (on: boolean) => void): ChatCommand {
  return { name: "strafetrainer", aliases: ["st"], args: "[on|off]", help: "strafe trainer", group: "more", where: "both",
    about: "Toggle the turn-pace trainer. Aim for 100%. Settings → Trainer & stats has its look, presets and smoothing; Edit layout moves it. Works in every style.",
    run: (ctx, arg) => {
      const value = arg.toLowerCase();
      if (value && value !== "on" && value !== "off") return void ctx.reply("Usage: !strafetrainer [on|off]");
      const on = value ? value === "on" : !get();
      set(on);
      ctx.reply(`Strafe trainer ${on ? "on" : "off"}. Settings → Trainer & stats to change how it looks.`);
    },
  };
}
