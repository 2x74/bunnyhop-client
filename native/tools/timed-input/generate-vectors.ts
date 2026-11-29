// Golden vectors for native timed input (apps/native/src/timed_input_parity_tests.cpp).
//
// Runs scripted mouse/key streams and frame schedules through the web's TimedInput (bunnyhop
// apps/web/src/timed-input.ts, imported by path) and records what every tick takes. The C++ test feeds the same
// streams through InputTimeline and must match exactly.
//
// Usage: bun tools/timed-input/generate-vectors.ts --web /path/to/bunnyhop/apps/web/src/timed-input.ts
//
// The adapter here plays the native client's part around the web class:
// - stamps use the native rule (TimedInput::stamp): a stamp older than 250 ms moves to now - 250 ms instead of now,
//   and one older than the queue's newest counts as received now;
// - the frame loop accumulates integer nanoseconds with the 250 ms cap, and each tick's boundary is its end;
// - an edge is queued only when the key's held state changes, as the client's key handler does;
// - in a scenario's stopped stretch the simulation is stopped (a countdown, a menu): those frames run no tick and
//   don't advance the tick clock; pending motion goes to the view and the keys tapped meanwhile are dropped
//   (TimedInput.idle, native InputTimeline::begin_frame);
// - with null binds, a tick's movement keys resolve as the web's resolveNullBinds over TimedInput.order;
// - at a scenario's seed (the first frame at or after each seed time, before its pump) the keys held then become the
//   timed state in press order, with no edge pending, as the web's Input.seedTimedKeys does when timed input is
//   switched on or the binds change (native InputTimeline::restart).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";

const MS = 1_000_000;
const TICK_NS = 10 * MS;
const MAX_FRAME_NS = 250 * MS;
const MAX_AGE_NS = 250 * MS;
const FUTURE_SLACK_NS = 1 * MS;
const START_NS = 1000 * MS;
const DEGREES_PER_COUNT = 0.022;
const SENSITIVITY = 2;
const KEY_BITS: Record<string, number> = {
  KeyW: 1 << 3,
  KeyS: 1 << 4,
  KeyA: 1 << 9,
  KeyD: 1 << 10,
  Space: 1 << 1,
  ControlLeft: 1 << 2,
};

type MotionEvent = { kind: "motion"; t: number; arrival: number; x: number; y: number };
type KeyEvent = { kind: "key"; t: number; arrival: number; code: string; down: boolean };
type ScriptedEvent = MotionEvent | KeyEvent;
type Tick = { boundary: number; counts: number; pitch: number; held: number; reports: number };
type Scenario = {
  name: string;
  nativeClock?: boolean;
  videoDriver?: string;
  holdbackMs: number;
  holdbackMaxMs: number;
  nullBinds?: boolean;
  // Frames at or after the first time and before the second run with the simulation stopped.
  stopped?: [number, number];
  seeds?: number[];
  events: ScriptedEvent[];
  frames: number[];
};

interface WebTimedInput {
  holdbackMs: number;
  unreliable: boolean;
  late: number;
  readonly keys: Set<string>;
  readonly taps: string[];
  readonly order: string[];
  idle(): void;
  releaseKeys(): void;
  flushMotion(onMotion: (x: number, p: number) => void): unknown;
  addMotion(t: number, x: number, p: number, ev: number): void;
  addEdge(t: number, code: string, down: boolean): void;
  take(at: number | undefined, onMotion: (x: number, p: number) => void): { events: number; reports: number };
}

const options = { web: { type: "string" }, out: { type: "string" } } as const;
const { values } = parseArgs({ args: Bun.argv.slice(2), options });
if (!values.web) {
  throw new Error("Pass --web /path/to/bunnyhop/apps/web/src/timed-input.ts");
}
const webPath = resolve(values.web);
const webModule = (await import(webPath)) as { TimedInput: new () => WebTimedInput; HOLDBACK_MAX: number };
const nullBindsModule = (await import(resolve(dirname(webPath), "null-binds.ts"))) as {
  resolveNullBinds(pressed: readonly number[]): number;
};
const outPath = resolve(values.out ?? resolve(import.meta.dir, "../../apps/native/src/timed_input_vectors.json"));

function nativeStamp(t: number, now: number, tail: number, unreliable: boolean): number {
  if (unreliable || t <= 0 || t > now + FUTURE_SLACK_NS) {
    return now;
  }
  const clamped = Math.max(Math.min(t, now), now - MAX_AGE_NS);
  return clamped < tail ? now : clamped;
}

function clampPitch(pitch: number): number {
  return Math.max(-89, Math.min(89, pitch));
}

// A tick holds the keys down at its cutoff and the ones tapped within it (TimedInput.taps).
function heldBits(keys: Iterable<string>, taps: Iterable<string>): number {
  let bits = 0;
  for (const code of keys) {
    bits |= KEY_BITS[code] ?? 0;
  }
  for (const code of taps) {
    bits |= KEY_BITS[code] ?? 0;
  }
  return bits;
}

// With null binds: opposite movement keys go to the one pressed last, a tap among them by its own press.
function nullBindBits(order: Iterable<string>): number {
  const pressed: number[] = [];
  for (const code of order) {
    pressed.push(KEY_BITS[code] ?? 0);
  }
  return nullBindsModule.resolveNullBinds(pressed);
}

// Native times still queued, to give the native stamp rule its tail and to catch cutoff ties.
class QueuedTimes {
  private times: number[] = [];

  tail(): number {
    return this.times.length ? this.times[this.times.length - 1] : 0;
  }

  push(t: number): void {
    this.times.push(t);
  }

  takeUntil(cut: number): void {
    this.times = this.times.filter((t) => t > cut);
  }

  has(t: number): boolean {
    return this.times.includes(t);
  }
}

class Runner {
  private readonly timed = new webModule.TimedInput();
  private readonly heldCodes = new Set<string>();
  private readonly motion = new QueuedTimes();
  private readonly edges = new QueuedTimes();
  private readonly ticks: Tick[] = [];
  private accumulator = 0;
  private lastFrame = START_NS;
  private lastCut = Number.NEGATIVE_INFINITY;
  private pitch = 0;
  private serial = 0;

  constructor(private readonly scenario: Scenario) {
    this.timed.holdbackMs = scenario.holdbackMs;
  }

  run() {
    const events = deliveryOrder(this.scenario.events);
    const seeds = this.scenario.seeds ?? [];
    let next = 0;
    let nextSeed = 0;
    for (const now of this.scenario.frames) {
      while (nextSeed < seeds.length && seeds[nextSeed] <= now) {
        this.seed();
        nextSeed++;
      }
      while (next < events.length && events[next].arrival <= now) {
        this.deliver(events[next++]);
      }
      this.frame(now);
    }
    return {
      ticks: this.ticks,
      late: this.timed.late,
      holdbackMs: this.timed.holdbackMs,
      unreliable: this.timed.unreliable,
    };
  }

  private deliver(event: ScriptedEvent): void {
    if (event.kind === "motion") {
      const t = nativeStamp(event.t, event.arrival, this.motion.tail(), this.timed.unreliable);
      this.checkTie(t, this.lastCut);
      this.timed.addMotion(t / MS, event.x, event.y * SENSITIVITY * DEGREES_PER_COUNT, this.serial++);
      this.motion.push(t);
      return;
    }
    if (event.down === this.heldCodes.has(event.code)) {
      return;
    }
    if (KEY_BITS[event.code]) {
      const t = nativeStamp(event.t, event.arrival, this.edges.tail(), this.timed.unreliable);
      this.timed.addEdge(t / MS, event.code, event.down);
      this.edges.push(t);
    }
    if (event.down) {
      this.heldCodes.add(event.code);
    } else {
      this.heldCodes.delete(event.code);
    }
  }

  // Input.seedTimedKeys: the timed state starts again from the codes held now, in the order they were pressed.
  private seed(): void {
    this.timed.flushMotion(() => {
      throw new Error(`${this.scenario.name}: motion is pending at a seed`);
    });
    this.timed.releaseKeys();
    this.edges.takeUntil(Infinity);
    for (const code of this.heldCodes) {
      if (KEY_BITS[code]) {
        this.timed.keys.add(code);
      }
    }
  }

  private frame(now: number): void {
    const stopped = this.scenario.stopped;
    if (stopped && now >= stopped[0] && now < stopped[1]) {
      // (Motion flushed here turns the view outside any tick, which the ticks' counts don't show: keep it out.)
      this.timed.flushMotion(() => {
        throw new Error(`${this.scenario.name}: motion is pending in the stopped stretch`);
      });
      this.timed.idle();
      this.motion.takeUntil(Infinity);
      this.edges.takeUntil(Infinity);
      this.lastFrame = now;
      return;
    }
    this.accumulator += Math.min(now - this.lastFrame, MAX_FRAME_NS);
    this.lastFrame = now;
    let boundary = now - this.accumulator;
    while (this.accumulator >= TICK_NS) {
      boundary += TICK_NS;
      this.tick(boundary);
      this.accumulator -= TICK_NS;
    }
  }

  private tick(boundary: number): void {
    const cut = boundary - Math.round(this.timed.holdbackMs * MS);
    if (cut !== boundary && (this.motion.has(cut) || this.edges.has(cut))) {
      throw new Error(`${this.scenario.name}: a queued stamp falls exactly on a holdback cutoff`);
    }
    let counts = 0;
    const taken = this.timed.take(boundary / MS, (x, p) => {
      counts += x;
      this.pitch = clampPitch(this.pitch + p);
    });
    this.motion.takeUntil(cut);
    this.edges.takeUntil(cut);
    this.lastCut = Math.max(this.lastCut, cut);
    this.ticks.push({
      boundary,
      counts,
      pitch: this.pitch,
      held: this.scenario.nullBinds ? nullBindBits(this.timed.order) : heldBits(this.timed.keys, this.timed.taps),
      reports: taken.reports,
    });
  }

  // With a nonzero holdback the web compares milliseconds after a float subtraction and native compares integer
  // nanoseconds. They agree except on an exact tie, which the scenarios must avoid.
  private checkTie(t: number, cut: number): void {
    if (this.timed.holdbackMs && t === cut) {
      throw new Error(`${this.scenario.name}: a report is stamped exactly on the last holdback cutoff`);
    }
  }
}

// Arrival order; events that arrive together keep their script order (SDL's queue order).
function deliveryOrder(events: ScriptedEvent[]): ScriptedEvent[] {
  return [...events].sort((a, b) => a.arrival - b.arrival);
}

function frames(fps: number, durationNs: number, gaps: [number, number][] = []): number[] {
  const out: number[] = [];
  for (let k = 1; ; k++) {
    const t = START_NS + Math.round((k * 1e9) / fps);
    if (t > START_NS + durationNs) {
      break;
    }
    if (gaps.some(([from, to]) => t >= from && t < to)) {
      continue;
    }
    out.push(t);
  }
  return out;
}

// A strafe: the view sweeps back and forth while A and D alternate every 200 ms. Every |lateEvery|th report arrives
// |lateNs| after its stamp; the rest 0.2 ms after.
function strafe(hz: number, durationNs: number, offsetNs: number, lateEvery = 0, lateNs = 0): ScriptedEvent[] {
  const events: ScriptedEvent[] = [];
  const period = Math.round(1e9 / hz);
  let index = 0;
  for (let t = START_NS + period + offsetNs; t <= START_NS + durationNs; t += period, index++) {
    const sweep = Math.floor(index / (hz / 10)) % 2 === 0 ? 2 : -3;
    const arrival = lateEvery && index % lateEvery === 0 ? t + lateNs : t + 200_000;
    events.push({ kind: "motion", t, arrival, x: sweep, y: index % 9 === 0 ? 1 : 0 });
  }
  events.push(key(START_NS + 1 * MS + offsetNs, "KeyD", true));
  for (let t = START_NS + 200 * MS + offsetNs; t < START_NS + durationNs; t += 200 * MS) {
    const right = Math.round((t - START_NS) / (200 * MS)) % 2 === 0;
    events.push({ kind: "key", t, arrival: t + 300_000, code: right ? "KeyA" : "KeyD", down: false });
    events.push({ kind: "key", t, arrival: t + 300_000, code: right ? "KeyD" : "KeyA", down: true });
  }
  return events;
}

function key(t: number, code: string, down: boolean, arrival = t): KeyEvent {
  return { kind: "key", t, arrival, code, down };
}

function scenarios(): Scenario[] {
  const out: Scenario[] = [];
  const durations: Record<number, number> = { 1000: 600 * MS, 2000: 320 * MS, 8000: 120 * MS };
  for (const fps of [60, 100, 144, 240, 360, 500, 1000]) {
    for (const hz of [1000, 2000, 8000]) {
      const duration = durations[hz];
      out.push({
        name: `strafe ${fps} fps ${hz} Hz`,
        holdbackMs: 0,
        holdbackMaxMs: webModule.HOLDBACK_MAX,
        events: strafe(hz, duration, 137),
        frames: frames(fps, duration + 20 * MS),
      });
      out.push({
        name: `strafe ${fps} fps ${hz} Hz holdback 1 ms, late arrivals`,
        holdbackMs: 1,
        holdbackMaxMs: webModule.HOLDBACK_MAX,
        events: strafe(hz, duration, 137, 23, 2_500_000),
        frames: frames(fps, duration + 20 * MS),
      });
    }
  }
  // Alternating short/long frames exercise high-rate attribution across uneven pump boundaries.
  for (const hz of [2000, 4000, 8000]) {
    for (const fps of [60, 240, 1000]) {
      const duration = 600 * MS;
      const schedule: number[] = [];
      for (let index = 1, time = START_NS; time < START_NS + duration + 20 * MS; index++) {
        time += Math.round((1e9 / fps) * (index % 2 ? 0.35 : 1.65));
        schedule.push(time);
      }
      out.push({
        name: `uneven ${fps} fps ${hz} Hz`,
        holdbackMs: 1,
        holdbackMaxMs: webModule.HOLDBACK_MAX,
        events: strafe(hz, duration, 137),
        frames: schedule,
      });
    }
  }
  // A native clock changes only attribution. With identical source stamps, SDL and native delivery must match
  // every tick; an estimated read time across a boundary moves only the reports whose stamps differ.
  for (const hz of [2000, 4000, 8000]) {
    for (const fps of [60, 240, 1000]) {
      for (const nativeClock of [false, true]) {
        out.push({
          name: `${nativeClock ? "native" : "SDL"} identical stamps ${fps} fps ${hz} Hz`,
          nativeClock,
          videoDriver: nativeClock ? "x11" : "",
          holdbackMs: 1,
          holdbackMaxMs: webModule.HOLDBACK_MAX,
          events: strafe(hz, 120 * MS, 137),
          frames: frames(fps, 150 * MS),
        });
      }
    }
  }
  for (const precise of [false, true]) {
    out.push({
      name: `${precise ? "native event" : "batch estimate"} across tick boundary`,
      nativeClock: precise,
      videoDriver: precise ? "x11" : "windows",
      holdbackMs: 0,
      holdbackMaxMs: webModule.HOLDBACK_MAX,
      events: [
        { kind: "motion", t: START_NS + (precise ? 9 : 11) * MS, arrival: START_NS + 12 * MS, x: 2, y: 1 },
        { kind: "motion", t: START_NS + 11 * MS, arrival: START_NS + 12 * MS, x: -3, y: -2 },
        key(START_NS + 9 * MS, "KeyA", true, START_NS + 12 * MS),
        key(START_NS + 11 * MS, "KeyA", false, START_NS + 12 * MS),
        key(START_NS + 11 * MS, "KeyD", true, START_NS + 12 * MS),
      ],
      frames: [START_NS + 12 * MS, START_NS + 20 * MS, START_NS + 30 * MS],
    });
  }
  // A slow input pipeline: every report arrives |lateNs| after its stamp (in order, as SDL's queue keeps them). At
  // 6 ms the holdback rises until reports stop being late; at 30 ms it gives up on timestamps.
  const pipelines = [
    [6 * MS, 1, "raises the holdback"],
    [30 * MS, 7, "gives up"],
  ] as const;
  for (const [lateNs, holdbackMs, label] of pipelines) {
    out.push({
      name: `late reports ${label}`,
      holdbackMs,
      holdbackMaxMs: webModule.HOLDBACK_MAX,
      events: strafe(2000, 1600 * MS, 137, 1, lateNs),
      frames: frames(240, 1700 * MS),
    });
  }
  // Sub-tick taps (pressed and released between two boundaries) and taps on a boundary, at 100 fps where the
  // boundaries fall on whole 10 ms.
  const taps: ScriptedEvent[] = [];
  for (let i = 0; i < 20; i++) {
    const base = START_NS + (i + 1) * 20 * MS;
    taps.push(key(base + 2 * MS, "KeyW", true), key(base + 5 * MS, "KeyW", false));
    taps.push(key(base + 10 * MS, "KeyS", true), key(base + 12 * MS, "KeyS", false));
    taps.push(key(base + 9 * MS, "Space", true), key(base + 10 * MS, "Space", false));
    taps.push({ kind: "motion", t: base + 10 * MS, arrival: base + 10 * MS, x: 1, y: -1 });
  }
  for (const fps of [100, 144, 240]) {
    out.push({
      name: `taps ${fps} fps`,
      holdbackMs: 0,
      holdbackMaxMs: webModule.HOLDBACK_MAX,
      events: taps,
      frames: frames(fps, 450 * MS),
    });
  }
  // Null binds with taps: a tap's place among opposite keys follows its press time. Every 40 ms: A tapped under a D
  // pressed after it (right), D held then A tapped (left), W held and S tapped (back), S tapped then W held (forward).
  const nullTaps: ScriptedEvent[] = [];
  for (let i = 0; i < 10; i++) {
    const base = START_NS + (i + 1) * 40 * MS;
    nullTaps.push(
      key(base + 1 * MS, "KeyA", true),
      key(base + 3 * MS, "KeyD", true),
      key(base + 5 * MS, "KeyA", false),
    );
    nullTaps.push(key(base + 15 * MS, "KeyD", false));
    nullTaps.push(
      key(base + 21 * MS, "KeyD", true),
      key(base + 23 * MS, "KeyA", true),
      key(base + 25 * MS, "KeyA", false),
    );
    nullTaps.push(
      key(base + 27 * MS, "KeyW", true),
      key(base + 28 * MS, "KeyS", true),
      key(base + 29 * MS, "KeyS", false),
    );
    nullTaps.push(key(base + 32 * MS, "KeyD", false), key(base + 33 * MS, "KeyW", false));
    nullTaps.push(
      key(base + 34 * MS, "KeyS", true),
      key(base + 35 * MS, "KeyS", false),
      key(base + 36 * MS, "KeyW", true),
    );
    nullTaps.push(key(base + 39 * MS, "KeyW", false));
  }
  for (const fps of [100, 144]) {
    out.push({
      name: `null binds taps ${fps} fps`,
      holdbackMs: 0,
      holdbackMaxMs: webModule.HOLDBACK_MAX,
      nullBinds: true,
      events: nullTaps,
      frames: frames(fps, 450 * MS),
    });
  }
  // A stopped stretch (a race countdown) from 100 to 400 ms: W, jump and S tapped, D released and A pressed and held
  // meanwhile. The first tick after holds A only; motion turns the view before and after.
  const stopFrom = START_NS + 100 * MS;
  const stopTo = START_NS + 400 * MS;
  const stopEvents: ScriptedEvent[] = [key(START_NS + 20 * MS, "KeyD", true)];
  for (let t = START_NS + 2 * MS; t < START_NS + 600 * MS; t += 4 * MS) {
    if (t < stopFrom - 20 * MS || t > stopTo) {
      stopEvents.push({ kind: "motion", t, arrival: t, x: 1, y: 0 });
    }
  }
  stopEvents.push(key(START_NS + 150 * MS, "KeyW", true), key(START_NS + 153 * MS, "KeyW", false));
  stopEvents.push(key(START_NS + 200 * MS, "Space", true), key(START_NS + 202 * MS, "Space", false));
  stopEvents.push(key(START_NS + 250 * MS, "KeyD", false), key(START_NS + 300 * MS, "KeyA", true));
  stopEvents.push(key(START_NS + 380 * MS, "KeyS", true), key(START_NS + 383 * MS, "KeyS", false));
  for (const [fps, nullBinds] of [
    [100, false],
    [144, false],
    [144, true],
  ] as const) {
    out.push({
      name: `stopped stretch ${fps} fps${nullBinds ? " null binds" : ""}`,
      holdbackMs: 0,
      holdbackMaxMs: webModule.HOLDBACK_MAX,
      nullBinds,
      stopped: [stopFrom, stopTo],
      events: stopEvents,
      frames: frames(fps, 600 * MS),
    });
  }
  // Stalls: 120 ms (under the cap) and 1 s (capped), reports and keys made during them arrive when they end.
  for (const [fps, stallMs] of [
    [144, 120],
    [60, 1000],
    [240, 1000],
  ]) {
    const stallFrom = START_NS + 300 * MS;
    const stallTo = stallFrom + stallMs * MS;
    const events: ScriptedEvent[] = [];
    for (let t = START_NS + 1 * MS; t <= stallTo + 300 * MS; t += 1 * MS) {
      const arrival = t > stallFrom && t < stallTo ? stallTo : t;
      events.push({ kind: "motion", t, arrival, x: 1, y: 0 });
    }
    events.push(key(START_NS + 50 * MS, "KeyD", true));
    events.push(key(stallFrom + 40 * MS, "KeyD", false, stallTo), key(stallFrom + 40 * MS, "KeyA", true, stallTo));
    events.push(key(stallFrom + 60 * MS, "KeyW", true, stallTo), key(stallFrom + 65 * MS, "KeyW", false, stallTo));
    const schedule = [...frames(fps, stallTo - START_NS + 300 * MS, [[stallFrom, stallTo]]), stallTo];
    schedule.sort((a, b) => a - b);
    out.push({
      name: `stall ${stallMs} ms at ${fps} fps`,
      holdbackMs: 0,
      holdbackMaxMs: webModule.HOLDBACK_MAX,
      events,
      frames: schedule,
    });
  }
  // Fractional (trackpad) reports and pitch reversals against the clamp.
  const fractional: ScriptedEvent[] = [];
  for (let i = 1; i <= 600; i++) {
    const t = START_NS + i * 500_000;
    fractional.push({ kind: "motion", t, arrival: t, x: i % 4 === 0 ? -0.125 : 0.375, y: i < 300 ? 40 : -55.5 });
  }
  out.push({
    name: "fractional and pitch clamp 144 fps",
    holdbackMs: 0,
    holdbackMaxMs: webModule.HOLDBACK_MAX,
    events: fractional,
    frames: frames(144, 320 * MS),
  });
  // Opposite keys held across a seed (timed input switched on, a restart): the newest stays the newest. D, A, W and S
  // are pressed in that order and held (left and back), then D is let go and pressed again (right), then W (forward).
  const seedEvents: ScriptedEvent[] = [
    key(START_NS + 5 * MS, "KeyD", true),
    key(START_NS + 25 * MS, "KeyA", true),
    key(START_NS + 45 * MS, "KeyW", true),
    key(START_NS + 65 * MS, "KeyS", true),
    key(START_NS + 150 * MS, "KeyD", false),
    key(START_NS + 170 * MS, "KeyD", true),
    key(START_NS + 250 * MS, "KeyW", false),
    key(START_NS + 260 * MS, "KeyW", true),
  ];
  for (const fps of [100, 144]) {
    out.push({
      name: `seeded keys keep press order ${fps} fps null binds`,
      holdbackMs: 0,
      holdbackMaxMs: webModule.HOLDBACK_MAX,
      nullBinds: true,
      seeds: [START_NS + 100 * MS, START_NS + 200 * MS, START_NS + 300 * MS],
      events: seedEvents,
      frames: frames(fps, 400 * MS),
    });
  }
  return out;
}

// Delivery order. Motion: ["m", stamp, arrival, x, y]. Key: ["k", stamp, arrival, code, down].
// Times are nanoseconds after startNs.
function encodeEvent(event: ScriptedEvent): (string | number | boolean)[] {
  const t = event.t - START_NS;
  const arrival = event.arrival - START_NS;
  if (event.kind === "motion") {
    return ["m", t, arrival, event.x, event.y];
  }
  return ["k", t, arrival, event.code, event.down];
}

const source = readFileSync(webPath);
const vectors = {
  generator: "native/tools/timed-input/generate-vectors.ts",
  startNs: START_NS,
  // Ticks: [boundary, counts, pitch after the tick, held buttons, reports taken].
  web: { file: "apps/web/src/timed-input.ts", sha256: createHash("sha256").update(source).digest("hex") },
  scenarios: scenarios().map((scenario) => {
    const result = new Runner(scenario).run();
    let yawCounts = 0;
    const commands = result.ticks.map((tick) => {
      yawCounts += tick.counts;
      const yaw = (((-yawCounts * (SENSITIVITY * DEGREES_PER_COUNT)) % 360) + 360) % 360;
      const forward = 450 * (Number(Boolean(tick.held & KEY_BITS.KeyW)) - Number(Boolean(tick.held & KEY_BITS.KeyS)));
      const side = 450 * (Number(Boolean(tick.held & KEY_BITS.KeyD)) - Number(Boolean(tick.held & KEY_BITS.KeyA)));
      return [forward, side, Math.fround(yaw), Math.fround(tick.pitch), tick.held];
    });
    return {
      name: scenario.name,
      nativeClock: scenario.nativeClock ?? false,
      videoDriver: scenario.videoDriver ?? "",
      holdbackMs: scenario.holdbackMs,
      holdbackMaxMs: scenario.holdbackMaxMs,
      ...(scenario.nullBinds ? { nullBinds: true } : {}),
      ...(scenario.stopped ? { stopped: scenario.stopped.map((t) => t - START_NS) } : {}),
      ...(scenario.seeds ? { seeds: scenario.seeds.map((t) => t - START_NS) } : {}),
      frames: scenario.frames.map((t) => t - START_NS),
      events: deliveryOrder(scenario.events).map(encodeEvent),
      ticks: result.ticks.map((t) => [t.boundary - START_NS, t.counts, t.pitch, t.held, t.reports]),
      commands,
      late: result.late,
      finalHoldbackMs: result.holdbackMs,
      unreliable: result.unreliable,
    };
  }),
};
writeFileSync(outPath, JSON.stringify(vectors) + "\n");
const tickCount = vectors.scenarios.reduce((n, scenario) => n + scenario.ticks.length, 0);
console.log(`${vectors.scenarios.length} scenarios, ${tickCount} ticks -> ${outPath}`);
