// The numbers behind the heart's motion (ui/like.ts plays them): springs with a position and a speed, so a press in the
// middle of a bounce adds to it instead of starting over, and the paths of the small hearts. DOM-free: the unit tests check
// it. Everything ends up as transform and opacity keyframes, worked out once per press and played by the browser.

export interface SpringPhase {
  /** Where it's pulled. */
  to: number;
  /** ms before the next phase starts (the last one runs until it settles). */
  ms?: number;
  /** Added to the speed (units per second) as the phase starts. */
  kick?: number;
  stiffness: number;
  damping: number;
}

export interface Motion {
  /** Position at each `dt` ms. */
  x: number[];
  v: number[];
  dt: number;
  duration: number;
}

const DT = 1000 / 60;
const MAX_MS = 1600;
/** No press, however many came before it, throws it faster than this. */
const MAX_SPEED = 20;

export function play(x: number, v: number, phases: SpringPhase[]): Motion {
  const out: Motion = { x: [x], v: [v], dt: DT, duration: 0 };
  const h = 0.0005;
  let t = 0;
  for (const [i, p] of phases.entries()) {
    v = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v + (p.kick ?? 0)));
    const last = i === phases.length - 1;
    const until = last ? MAX_MS : Math.min(MAX_MS, t + (p.ms ?? 0));
    while (t < until) {
      for (let s = 0; s < DT / 1000; s += h) {
        v += (-p.stiffness * (x - p.to) - p.damping * v) * h;
        x += v * h;
      }
      t += DT;
      out.x.push(x);
      out.v.push(v);
      if (last && Math.abs(x - p.to) < 0.004 && Math.abs(v) < 0.05) break;
    }
    if (last) out.x[out.x.length - 1] = p.to;
  }
  out.duration = (out.x.length - 1) * DT;
  return out;
}

/** Position and speed `ms` into it. */
export function at(m: Motion, ms: number): { x: number; v: number } {
  const i = Math.max(0, Math.min(m.x.length - 1, ms / m.dt));
  const a = Math.floor(i);
  const b = Math.min(m.x.length - 1, a + 1);
  const f = i - a;
  return { x: m.x[a]! + (m.x[b]! - m.x[a]!) * f, v: a >= m.x.length - 1 ? 0 : m.v[a]! };
}

/** Squash and stretch: pressed down it gets wider; past its size it is bigger both ways, taller than wide. */
export const squash = (x: number): string => `scale(${(1 + (x < 1 ? 1 - x : x - 1) * 0.55).toFixed(3)}, ${x.toFixed(3)})`;

/** The heart itself: down under the finger, and up past its size when it's let go. */
export const HELD: SpringPhase[] = [{ to: 0.74, stiffness: 1400, damping: 60 }];
export const GIVEN = (held: boolean): SpringPhase[] => [
  ...(held ? [] : [{ to: 0.7, ms: 50, stiffness: 3000, damping: 90 }]),
  { to: 1, kick: 16.5, stiffness: 480, damping: 18 },
];
export const TAKEN: SpringPhase[] = [{ to: 0.86, ms: 50, stiffness: 1800, damping: 80 }, { to: 1, stiffness: 520, damping: 34 }];
/** The big heart arriving on it. */
export const HIT: SpringPhase[] = [{ to: 1, kick: 12, stiffness: 480, damping: 18 }];
/** The colour growing into the outline. */
export const FILL: SpringPhase[] = [{ to: 1, kick: 6, stiffness: 620, damping: 26 }];

export interface Bit {
  /** ms after the press. */
  delay: number;
  duration: number;
  /** px, and the turn in degrees, at evenly spaced moments. */
  points: { x: number; y: number; r: number; s: number; o: number }[];
  /** Its size against the icon's. */
  size: number;
  /** Which of the tints (0 to 2). */
  tint: number;
}

const STEPS = 14;

/**
 * The small hearts that leave with a press: thrown up in a fan, slowed by the air, pulled down, gone before they get far.
 * `unit`: the icon's size in px. `rnd`: Math.random, or a fixed one for pictures and tests.
 */
export function burst(n: number, unit: number, rnd: () => number = Math.random, power = 1): Bit[] {
  return Array.from({ length: n }, (_, i) => {
    // Spread evenly over the fan with a little disorder, so two never leave on one line.
    const a = (-90 + (n === 1 ? 0 : (i / (n - 1) - 0.5) * 190) + (rnd() - 0.5) * 22) * (Math.PI / 180);
    const speed = unit * (11 + rnd() * 6) * power;
    let vx = Math.cos(a) * speed;
    let vy = Math.sin(a) * speed;
    const drag = 4.2;
    const gravity = unit * 26;
    const turn = (rnd() - 0.5) * 260;
    const duration = 620 + rnd() * 260;
    const points: Bit["points"] = [];
    // From the big heart's edge, tiny: they come out of it, not from on top of it.
    let x = Math.cos(a) * unit * 0.45;
    let y = Math.sin(a) * unit * 0.4;
    for (let k = 0; k <= STEPS; k++) {
      const p = k / STEPS;
      points.push({ x, y, r: turn * p, s: p < 0.2 ? 0.1 + (p / 0.2) * 0.9 : p > 0.6 ? 1 - ((p - 0.6) / 0.4) ** 2 * 0.75 : 1, o: p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1 });
      const dt = duration / 1000 / STEPS;
      const f = Math.exp(-drag * dt);
      x += (vx * (1 - f)) / drag;
      y += (vy * (1 - f)) / drag + 0.5 * gravity * dt * dt;
      vx *= f;
      vy = vy * f + gravity * dt;
    }
    return { delay: rnd() * 40, duration, points, size: 0.38 + rnd() * 0.4, tint: i % 3 };
  });
}

/** The big heart of a double tap, px from where it starts: it lands on the picture, waits a moment, and flies to the counter. */
export interface Flight {
  duration: number;
  /** ms from the tap until it reaches the counter. */
  lands: number;
  points: { t: number; x: number; y: number; s: number; r: number }[];
}
const HOLD_MS = 430;
const FLY_MS = 360;

/** `dx`, `dy`: from the tap to the counter. `end`: the counter heart's size against the big one's. `tilt`: degrees. */
export function flight(dx: number, dy: number, end: number, tilt: number): Flight {
  const pop = play(0.15, 0, [{ to: 1, kick: 4, stiffness: 560, damping: 20 }]);
  const duration = HOLD_MS + FLY_MS;
  const points: Flight["points"] = [];
  const far = Math.hypot(dx, dy) || 1;
  // Sideways to the line it flies along, so the path bows; and a small step back before it goes.
  const bow = Math.min(90, far * 0.22) * (dx >= 0 ? -1 : 1);
  for (let ms = 0; ms <= HOLD_MS; ms += DT) {
    const back = Math.max(0, (ms - (HOLD_MS - 110)) / 110) ** 2;
    points.push({ t: ms / duration, x: (-dx / far) * 14 * back, y: (-dy / far) * 14 * back, s: at(pop, ms).x * (1 + 0.08 * back), r: tilt });
  }
  const n = 18;
  for (let i = 1; i <= n; i++) {
    const p = i / n;
    const e = p * p * (1.6 * p - 0.6) + 0; // leaves slowly, arrives fast
    const side = Math.sin(Math.PI * Math.max(0, e)) * bow;
    points.push({
      t: (HOLD_MS + FLY_MS * p) / duration,
      x: dx * e + (-dx / far) * 14 * (1 - p) + (dy / far) * side,
      y: dy * e + (-dy / far) * 14 * (1 - p) - (dx / far) * side,
      s: 1.08 + (end - 1.08) * p ** 1.7,
      r: tilt * (1 - p),
    });
  }
  return { duration, lands: duration, points };
}

/** 999, then 1K and 12K: three letters at most, so it never runs out of its place on a row. The label says it in full. */
export function likeCount(n: number): string {
  return n < 1000 ? String(n) : `${Math.floor(n / 1000)}K`;
}
