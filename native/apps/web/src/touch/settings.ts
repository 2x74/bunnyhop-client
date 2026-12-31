// What a player can change about the touch controls: one store, kept on the device. touch/controls.ts reads it live while
// playing; the panel (touch/panel.ts) shows it both in the game and on the phone menu's Settings screen.

/** Where a control sits: its centre as a share of the screen (0-1), and its size against the default (1). */
export interface Spot {
  x: number;
  y: number;
  size: number;
}

/** `gun`: what a gun does on right click (controls.ts), there only while one that has something is out. */
export type Control = "stick" | "jump" | "duck" | "inspect" | "swing" | "gun";

export interface TouchSettings {
  /** Turning: 1 is the default, sideways and up / down on their own. */
  sensX: number;
  sensY: number;
  /** Faster swipes turn further (0 off, the default: a steady hand is a steady strafe). */
  accel: number;
  /** Turning the phone turns the view (gyro.ts), this many degrees for each of the phone's; up and down on their own. */
  gyro: boolean;
  gyroX: number;
  gyroY: number;
  /** The stick's middle that does nothing, as a share of a full push; in the air, how far back flips A and D. */
  deadZone: number;
  /** The stick starts under the thumb, or stays in its place. */
  floatingStick: boolean;
  /** A tap on Jump keeps hopping until the next tap; off: it hops while it is held. */
  jumpToggle: boolean;
  /** In the air the stick is A and D even while the view turns; off: a turning view always strafes on its own. */
  handStrafe: boolean;
  /** Keeps hopping on its own. */
  autoJump: boolean;
  /** Runs forward on its own. */
  autoRun: boolean;
  /** Stick on the right, jump on the left. */
  swapped: boolean;
  /** How visible the controls are, 0.15-1. */
  opacity: number;
  /** Moved or resized controls; the rest sit where the layout puts them. */
  spots: Partial<Record<Control, Spot>>;
}

export const TOUCH_DEFAULTS: TouchSettings = {
  sensX: 1,
  sensY: 1,
  accel: 0,
  gyro: false,
  gyroX: 3,
  gyroY: 1,
  deadZone: 0.15,
  floatingStick: true,
  jumpToggle: true,
  handStrafe: false,
  autoJump: false,
  autoRun: false,
  swapped: false,
  opacity: 0.6,
  spots: {},
};

/** The sliders' ends. */
export const TOUCH_RANGES = {
  sensX: [0.2, 10],
  sensY: [0.2, 10],
  accel: [0, 1],
  gyroX: [0.5, 10],
  gyroY: [0, 10],
  deadZone: [0, 0.5],
  opacity: [0.15, 1],
} as const satisfies Partial<Record<keyof TouchSettings, readonly [number, number]>>;

/** The sensitivity sliders, thumb (0-1) to value and back: each step multiplies, so half the slider is below 1.4. */
export const sensAt = (thumb: number): number => {
  const [lo, hi] = TOUCH_RANGES.sensX, v = lo * (hi / lo) ** thumb;
  if (Math.abs(v - 1) < 0.02) return 1; // the default, always there to come back to
  return v < 2 ? Math.round(v * 100) / 100 : Math.round(v * 20) / 20;
};
export const sensThumb = (v: number): number => Math.log(v / TOUCH_RANGES.sensX[0]) / Math.log(TOUCH_RANGES.sensX[1] / TOUCH_RANGES.sensX[0]);

const KEY = "bunnyhop:touch";
const subs = new Set<(s: TouchSettings) => void>();

/** Anything read back as whole settings: wrong or missing values take their default, numbers their range. */
export function clean(raw: unknown): TouchSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s: TouchSettings = { ...TOUCH_DEFAULTS, spots: {} };
  for (const [k, [lo, hi]] of Object.entries(TOUCH_RANGES) as [keyof typeof TOUCH_RANGES, readonly [number, number]][]) {
    const v = r[k];
    if (typeof v === "number" && Number.isFinite(v)) s[k] = Math.min(hi, Math.max(lo, v));
  }
  for (const k of ["gyro", "floatingStick", "jumpToggle", "handStrafe", "autoJump", "autoRun", "swapped"] as const) if (typeof r[k] === "boolean") s[k] = r[k];
  const spots = (r.spots && typeof r.spots === "object" ? r.spots : {}) as Record<string, Partial<Spot> | undefined>;
  for (const c of ["stick", "jump", "duck", "inspect", "swing", "gun"] as const) {
    const p = spots[c];
    if (!p || ![p.x, p.y, p.size].every((v) => typeof v === "number" && Number.isFinite(v))) continue;
    s.spots[c] = { x: Math.min(1, Math.max(0, p.x!)), y: Math.min(1, Math.max(0, p.y!)), size: Math.min(2, Math.max(0.5, p.size!)) };
  }
  return s;
}

function load(): TouchSettings {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return clean(null);
  }
}

let now = load();

/** The drag-to-move editor, once the touch controls are up (controls.ts sets it; the panel offers it). */
export const layoutEditor: { open: (() => void) | null } = { open: null };

export const touchSettings = {
  get: (): Readonly<TouchSettings> => now,
  set(change: Partial<TouchSettings>): void {
    now = clean({ ...now, ...change });
    try {
      localStorage.setItem(KEY, JSON.stringify(now));
    } catch {
      /* private mode: lasts for the page */
    }
    for (const f of subs) f(now);
  },
  reset(): void {
    this.set(TOUCH_DEFAULTS);
  },
  /** The other hand: moved controls change sides with the rest. */
  swap(swapped: boolean): void {
    if (swapped === now.swapped) return;
    this.set({ swapped, spots: Object.fromEntries(Object.entries(now.spots).map(([c, p]) => [c, { ...p, x: 1 - p.x }])) });
  },
  /** Called on every change; returns the way to stop. */
  subscribe(f: (s: TouchSettings) => void): () => void {
    subs.add(f);
    return () => void subs.delete(f);
  },
};
