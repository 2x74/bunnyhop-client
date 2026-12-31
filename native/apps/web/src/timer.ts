// Tick-exact run timer (bhoptimer rules) + run stats.
// DOM-free and deterministic: the browser and the headless verifier run this exact code
// after every core.step, so times/stats recomputed from a replay match bit-for-bit.
// Only IEEE-exact arithmetic is used (+ - * / sqrt, Math.fround) — no Math.hypot/sin/etc,
// whose results may differ between JS engines (V8 vs JavaScriptCore).

import { playerInZone, splitCount, touching, trackOf, type Zone } from "./zones";
import { crossesZone, entryCrossing, exitCrossing, FRACTION_UNITS, movement, quantizePhase, TIMING_POLICY, timeUnits, unitsToMs, type Crossing, type PathSource, type RunTiming } from "./run-timing";
import type { TeleportTouch } from "./timing-trace";

export type RunStatus = "idle" | "running" | "finished";

/** A stage/checkpoint split: first entry into split zone `index` of the run's track, `ticks` after the start. */
export interface Split {
  index: number;
  kind: "stage" | "checkpoint";
  ticks: number;
}

export interface TickCmd {
  forward: number;
  side: number;
  yaw: number;
  pitch: number;
  buttons: number;
}

export interface TickState {
  /** V20 only: grounded state before same-command categorize-and-jump; absent for v1–v19. */
  categorizedGroundJump?: { position: readonly number[]; velocity: readonly number[]; crouched: boolean };
  position: readonly number[];
  velocity: readonly number[];
  grounded: boolean;
  crouched: boolean;
  /** core tick after the step (1 after the first step following a reset). */
  tick: number;
  /**
   * Where this tick's trigger touch pass after the move happened (core PlayerState.touchPosition), before any
   * teleport it caused. Absent = same as `position`.
   */
  touchPosition?: readonly number[];
  touchCrouched?: boolean;
  /** On a ladder (core PlayerState.onLadder): never a valid start under timer rules 2. */
  onLadder?: boolean;
  /**
   * Infinite flights (physics v24): this tick ended a flight. Where the landing put the player, before the normal step
   * (core PlayerState.flightLanding). Absent on every other tick.
   */
  flightLanding?: { position: readonly number[]; crouched: boolean };
}

export interface TimerUpdate {
  started?: boolean;
  /** Rules 5 / physics 26: anti-skip touch stopped the attempt; return to start to re-arm. */
  stopped?: boolean;
  finished?: boolean;
  /** Re-entered the start zone while running/finished: attempt reset. */
  restarted?: boolean;
  /** Prespeed cap: velocity the caller must apply to the sim (core set_velocity) before the next step. */
  clampVelocity?: [number, number, number];
  /** Entered a new stage/checkpoint zone of the current track this tick. */
  split?: Split;
}

// Source IN_* bits (input.ts; this file stays free of it).
const IN_MOVELEFT = 1 << 9;
const IN_MOVERIGHT = 1 << 10;

export interface TimerOptions {
  /** Horizontal speed cap applied on the run's first tick (bhoptimer-style prespeed limit). null = off. */
  prespeedCap: number | null;
  /** Physics used by this run (rules 5 anti-skip zones require >=26). */
  physics?: number;
  /** shavit_misc_prespeed 2: zero velocity on a landing-tick jump inside a start zone. */
  blockPrehops?: boolean;
  /** Keys that count as strafes (style dependent, see styles.strafeKeys). Default "ad". */
  strafeKeys?: "ad" | "ws" | "w" | "press" | "held";
  /** Start-zone rules version (TIMER_RULES_*). Default TIMER_RULES (the current rules). */
  rules?: number;
  /**
   * Infinite (styles.ts styleStartReentryCap, 3510; null/absent = off, every other style). Port of the native client's
   * run.rs, which must agree with this tick for tick:
   * - a run can start from the ground or the air at any speed: the start zone always arms (validStart);
   * - shavit Shavit_OnEnterZone: a running run entering the start zone faster than this (horizontal u/s) loses its
   *   velocity, so the start can't be looped to farm speed (guardStartReentry);
   * - practice noclip never starts the run, and keeps an idle timer armed in the start zone (noclipTick).
   */
  startReentryCap?: number | null;
}

/**
 * Start-zone rules versions (research/TIMER-RULES.md). Every replay records the rules it was timed with (replay header
 * v7 `timerRules`; older replays are rules 1) and is re-timed with them, so a rules change never changes an existing run.
 * - 1: the start zone is a box: touching it (in any state) resets the attempt, the run starts on the first tick outside
 *   it. Lets a run start from a jump begun outside the zone or from mid-air (feedback ZNJNVAhd8ydQoIQL).
 * - 2 (bhoptimer v4 CanStartTimer with its defaults): the attempt is reset only on ticks the player could start from:
 *   inside the zone, on the ground (not on a ladder), horizontal speed within the prespeed cap, and settled on the
 *   ground (stood still since landing, landed at least 0.5 s ago, or moving at 50 u/s or less). The run starts on the
 *   first tick after the last such tick (walked out, jumped, or walked off a ledge inside the zone). Touching the zone
 *   in the air does nothing, so mid-air exits and ledge starts are impossible, and so is landing in the zone fast and
 *   jumping straight out again.
 * - 3: rules 2, except that the prespeed cap leaves a map's booster alone. A start-zone booster (bhop_handsuplol's
 *   OnStartTouch `basevelocity -520 0 0` starts at the zone's edge) lands on the tick that ends the armed state, and rules
 *   2 cut it to the cap, so walking out lost the boost and fell short. bhoptimer never scales speed here: it just stops
 *   restarting the timer.
 * - 5: rules 4, plus anti-skip stop volumes on physics >=26. A touch or complete pass-through stops timing;
 *   return to start to re-arm. Stop beats end in the same tick; other tracks and old replay rules are unchanged.
 *   A respawn (EVENT_RESPAWNED: a death, or the core cancelling an attempt, e.g. ahop_coast's cancel region or an
 *   unearned end) also stops timing, as bhoptimer stops the timer on death. Before rules 5 a respawn outside the start
 *   zone left the clock running.
 * - 4: rules 3, plus bhoptimer's `shavit_misc_prespeed 2` (no prehopping) in the start zones of the maps in
 *   START_ZONE_NO_PREHOP_V4, in every style: a jump on the landing tick inside a start zone loses all speed, as Scroll
 *   already does everywhere. A takeoff from the ground keeps its prestrafe; hopping around the zone to build speed
 *   doesn't. bhop_futile's start is built to be left on foot (feedback 2026-11-03, Throw).
 * - 6: rules 5, plus the same no-prehop start on the maps in START_ZONE_NO_PREHOP_V6 (bhop_ambience, owner 2026-11-27).
 *   Every other map times exactly as under rules 5, and rules 5 and older replays keep their times on ambience too.
 */
export const TIMER_RULES_V1 = 1;
export const TIMER_RULES_V2 = 2;
export const TIMER_RULES_V3 = 3;
export const TIMER_RULES_V4 = 4;
export const TIMER_RULES_V5 = 5;
/** The rules new runs are timed and recorded with. */
export const TIMER_RULES_V6 = 6;
export const TIMER_RULES = TIMER_RULES_V6;
/**
 * Rules 4: maps whose start zones block prehops in every style. Part of the rules: a rules 4 replay is re-timed with this
 * list, so adding a map here needs a new rules version (or that map's rules 4 runs would change).
 */
export const START_ZONE_NO_PREHOP_V4: ReadonlySet<string> = new Set(["bhop_futile"]);
/** Rules 6: maps added to the no-prehop list (START_ZONE_NO_PREHOP_V4) from rules 6 on. Frozen like that list. */
export const START_ZONE_NO_PREHOP_V6: ReadonlySet<string> = new Set(["bhop_ambience"]);
/** Whether start-zone prehops lose their speed for this style on this map under `rules` (TimerOptions.blockPrehops). */
export const blocksPrehops = (style: string | null | undefined, map: string, rules: number): boolean =>
  style === "scroll" ||
  (rules >= TIMER_RULES_V4 && START_ZONE_NO_PREHOP_V4.has(map)) ||
  (rules >= TIMER_RULES_V6 && START_ZONE_NO_PREHOP_V6.has(map));
/**
 * `rules` time a run on `map` exactly as the current rules do: the current ones, or rules 5 anywhere but the rules 6
 * maps (START_ZONE_NO_PREHOP_V6), since rules 6 change nothing else. For replays of the current physics that carry on in
 * the live game (practice-mode/replay-start.ts).
 */
export const timesAsCurrentRules = (rules: number, map: string): boolean =>
  rules === TIMER_RULES || (rules === TIMER_RULES_V5 && !START_ZONE_NO_PREHOP_V6.has(map));
export const isTimerRules = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= TIMER_RULES_V1 && (v as number) <= TIMER_RULES;
/** Rules 2: seconds on the ground after landing before a moving player can start (bhoptimer `0.5 / GetTickInterval()`). */
export const START_GROUND_SECONDS = 0.5;
/** Rules 2: at or below this horizontal speed the ground timer is skipped (bhoptimer CanStartTimer `curVel <= 50.0`). */
export const START_SLOW_SPEED = 50;
/** Rules 2: squared speed at or below which a grounded player counts as settled (bhoptimer `GetVectorLength(absvel, true) <= 1000.0`). */
export const START_SETTLED_SPEED_SQ = 1000;
/**
 * Rules 3: horizontal speed above the prespeed cap by more than this came from the map, not the player. An armed player
 * was within the cap the tick before, and one tick of movement adds far less (ground accelerate 13 u/s, air 30 u/s at most).
 */
export const START_IMPULSE_MARGIN = 32;

export const DEFAULT_TIMER_OPTIONS: TimerOptions = { prespeedCap: 290, strafeKeys: "ad", rules: TIMER_RULES };

export const EVENT_JUMPED = 1 << 1;
const EVENT_TELEPORTED = 1 << 0;
/** The player died and respawned this tick (crates/core/src/game.rs EVENT_RESPAWNED). */
export const EVENT_RESPAWNED = 1 << 3;

/**
 * bhoptimer-style run timer over a multi-track zone set.
 * - Rules 1: touching a start zone of track T puts the timer idle on track T (restarting any run in progress); leaving
 *   it starts a run on T (prespeed capped).
 * - Rules 2: only a valid start tick in it does that ("armed": on the ground, not on a ladder, within the prespeed
 *   cap, settled; see TIMER_RULES_V2). The first tick that isn't armed is the run's first tick (prespeed capped; rules 3:
 *   unless a booster caused it, see TIMER_RULES_V3): walking out, jumping, or walking off a ledge inside the zone.
 *   The run is announced (`started`) once the player is out of the zone, with that first tick as its start, so
 *   jumping around inside the zone doesn't start and restart runs; landing back in the zone re-arms instead.
 *   Touching the zone in the air changes nothing: a run in progress continues, an idle timer stays idle.
 * - When start zones of several tracks overlap, the current track wins, then the lowest track. Only T's end zone
 *   finishes the run. The end zone is also checked where
 *   this tick's trigger touch pass happened: bhoptimer zones are triggers touched in the same pass as the map's own
 *   (the engine collects every trigger the hull overlaps after the move, then touches each), so entering the end zone
 *   finishes the run even if a trigger_teleport in that pass moves the player away (bhop_badges' end teleport covers
 *   94% of its end zone). Start zones and splits only use the position after the tick, as before.
 * - Stage/checkpoint zones of T record splits, each index at most once and in increasing order.
 */
export class RunTimer {
  status: RunStatus = "idle";
  /** Track of the current/last run (the track of the start zone last touched). 0 = main. */
  track = 0;
  startTick = 0;
  endTick = 0;
  lastTick = 0;
  jumps = 0;
  strafes = 0;
  perfectJumps = 0;
  /** Tick of the last eligible perfect hop, for cosmetic feedback. */
  lastPerfectTick = -1;
  measuredJumps = 0;
  private perfGroundTicks = 0;
  syncGood = 0;
  syncTotal = 0;
  /** Splits of the current/finished run, in order. */
  splits: Split[] = [];
  /** The player touched a start zone on the last update. */
  inStart = false;
  private wasInStart = false;
  /** Rules 2: on the ground in a start zone on the last update. */
  private armed = false;
  /** Rules 2: first tick of a run begun inside the zone (jump / ledge) the player hasn't left yet; 0 = none. */
  private pendingStart = 0;
  /**
   * Rules 2 ground timer (bhoptimer gI_FirstTouchedGroundForStartTimer), kept everywhere, not only in zones: 0 = in the
   * air, > 0 = tick the player landed, -1 = settled (nearly still on the ground since landing).
   */
  private groundSince = 0;
  private wasOnGround = false;
  private preGrounded: boolean | null = null;
  private lastSide = 0;
  private prevYaw = NaN;
  /**
   * The yaw the next command turns to, set per tick by whoever steps the run (session.ts, sim.ts replayStep) for styles
   * whose key answers that turn (physics 28 Auto-strafe, styles.ts AUTOSTRAFE_LEAD_FROM); NaN otherwise. Sync is then
   * measured against the turn the key was pressed for, not the one a tick earlier: without it every reversal of a
   * perfectly synced Auto-strafe run counted one tick as out of sync.
   */
  leadYaw = NaN;
  /**
   * Sub-tick timing (run-timing.ts): where in the run's first tick the player left the start zone, and where in the
   * finishing tick they entered the end zone. Read with timing() / timeMs().
   */
  startCrossing: Crossing = { fraction: 0, method: "boundary" };
  endCrossing: Crossing = { fraction: FRACTION_UNITS, method: "boundary" };
  /** The accepted movement path of the tick just stepped (sim.ts afterStep sets it); null = straight traces only. */
  pathSource: PathSource | null = null;
  /** The trigger_teleport that moved the player in the tick just stepped (sim.ts afterStep sets it); null = none read. */
  teleportSource: (() => TeleportTouch | null) | null = null;
  /** Feet position after the previous update: where this tick's straight trace starts. */
  private prevPosition: readonly number[] | null = null;

  constructor(
    public zones: readonly Zone[],
    public tickInterval: number,
    public options: TimerOptions = DEFAULT_TIMER_OPTIONS,
  ) {}

  /** Start-zone rules this timer applies (TIMER_RULES_*): record it in the replay header (`timerRules`). */
  get rules(): number {
    return this.options.rules ?? TIMER_RULES;
  }

  /** Call after core.reset(). */
  reset(): void {
    this.status = "idle";
    this.track = 0;
    this.startTick = this.endTick = this.lastTick = 0;
    this.wasInStart = this.inStart = this.armed = false;
    this.pendingStart = this.groundSince = 0;
    this.wasOnGround = false;
    this.preGrounded = null;
    this.perfGroundTicks = 0;
    this.prevYaw = NaN;
    this.prevPosition = null;
    this.clearStats();
  }

  private clearStats(): void {
    this.jumps = this.strafes = this.syncGood = this.syncTotal = 0;
    this.perfectJumps = this.measuredJumps = 0;
    this.lastPerfectTick = -1;
    this.lastSide = 0;
    this.splits = [];
    this.startCrossing = { fraction: 0, method: "boundary" };
    this.endCrossing = { fraction: FRACTION_UNITS, method: "boundary" };
  }

  /**
   * A run is under way: running, or (rules 2) its first tick has passed inside the start zone (a takeoff jump) and the
   * player hasn't left yet. Read by the client only (main.ts: third person is off during a ranked run).
   */
  get started(): boolean {
    return this.status === "running" || this.pendingStart !== 0;
  }

  /**
   * Practice noclip outside a run (practice-mode/): back to idle without a finish, keeping the track, so flying out of
   * a start zone doesn't start a run. Never called
   * on re-simulation (sim.ts, verifier.ts).
   */
  stop(): void {
    this.status = "idle";
    this.startTick = this.endTick = 0;
    this.wasInStart = this.inStart = this.armed = false;
    this.pendingStart = this.groundSince = 0;
    this.wasOnGround = false;
    this.preGrounded = null;
    this.perfGroundTicks = 0;
    this.prevYaw = NaN;
    this.prevPosition = null;
    this.clearStats();
  }

  /**
   * Practice noclip (practice-mode/) during a run: the clock keeps counting to `tick` (a practice attempt now, never
   * submitted), and no zone, split or stat is read while flying. The first tick back on the ground starts fresh for
   * landings and sync. Never called on re-simulation (sim.ts, verifier.ts).
   */
  coast(tick: number): void {
    this.lastTick = tick;
    this.lastPerfectTick = -1;
    this.perfGroundTicks = 0;
    this.preGrounded = null;
    this.wasOnGround = false;
    this.groundSince = 0;
    this.prevYaw = NaN;
    this.prevPosition = null;
  }

  /** Called before movement, including while outside start zones, so landings are detected consistently. */
  beforeStep(cmd: TickCmd, s: TickState): [number, number, number] | null {
    const grounded = s.grounded && !s.onLadder;
    const landed = this.preGrounded === false && grounded;
    this.preGrounded = grounded;
    if (!this.options.blockPrehops || !landed || !(cmd.buttons & (1 << 1))) return null;
    // shavit-misc's prespeed mode 2 acts on the first grounded command with jump held.
    // An ordinary takeoff after ground prestrafe keeps its speed; consecutive prehops lose theirs.
    return this.zones.some((z) => z.kind === "start" && playerInZone(s.position, s.crouched, z)) ? [0, 0, 0] : null;
  }

  /** Number of split zones (distinct stage/checkpoint indices) on the current track. */
  splitTotal(): number {
    return splitCount(this.zones, this.track);
  }

  /** Ticks elapsed in the current/finished run. */
  ticks(atTick = this.lastTick): number {
    if (this.status === "running") return atTick - this.startTick;
    if (this.status === "finished") return this.endTick - this.startTick;
    return 0;
  }

  /**
   * Ticks on the clock of a run still inside the start zone (rules 2: `started`, not yet announced); 0 otherwise. For
   * the HUD: leaving the zone keeps this count (startTick = that first tick); landing back in it re-arms and clears it.
   */
  pendingTicks(atTick = this.lastTick): number {
    return this.pendingStart ? atTick - this.pendingStart : 0;
  }

  /**
   * Seconds. A running clock counts whole ticks (ticks * tick interval); a finished run is its sub-tick time rounded to
   * the millisecond (timeMs, run-timing.ts), what the boards show.
   */
  time(atTick = this.lastTick): number {
    if (this.status === "finished") return this.timeMs() / 1000;
    return this.ticks(atTick) * this.tickInterval;
  }

  /** A finished run's duration in phase units (run-timing.ts: millionths of a tick); 0 otherwise. */
  timeUnits(): number {
    if (this.status !== "finished") return 0;
    return timeUnits(this.startTick, this.startCrossing.fraction, this.endTick, this.endCrossing.fraction);
  }

  /** A finished run's time in whole milliseconds (the ranked score); 0 otherwise. */
  timeMs(): number {
    return unitsToMs(this.timeUnits(), this.tickInterval);
  }

  /** How a finished run was timed (the verifier stores it), or null. */
  timing(): RunTiming | null {
    if (this.status !== "finished") return null;
    const units = this.timeUnits();
    return {
      policy: TIMING_POLICY, startTick: this.startTick, endTick: this.endTick,
      start: { ...this.startCrossing }, end: { ...this.endCrossing }, units, ms: unitsToMs(units, this.tickInterval),
    };
  }

  syncPercent(): number {
    return this.syncTotal ? (100 * this.syncGood) / this.syncTotal : 0;
  }

  /** Shavit: only hops within 0.1 s of landing are measured; one grounded tick is perfect. */
  perfPercent(): number {
    return this.measuredJumps ? 100 * this.perfectJumps / this.measuredJumps : 0;
  }

  /**
   * Infinite's flight tick (core EVENT_FLIGHT, physics v24; native run.rs noclip_tick), instead of update(): a flight
   * never starts or finishes a run, or the timer would run while flying to the end of the map.
   * - A run in progress ends: back to idle without a finish (`restarted`), as native's noclip does (bh_practice_enter).
   *   So no flight tick is ever inside a timed run, which the verifier also checks (verifier.ts).
   * - An idle timer arms while the flight is in a start zone; flying out of it leaves the timer idle and keeps the speed
   *   the flight built, capped horizontally at startReentryCap (vertical kept): `clampVelocity`, applied to the flight.
   * - A finished run stays finished.
   * The run then starts the usual way: in a start zone without flying (the landing, or flying in and landing there),
   * then out of it. The armed state lasts through the landing only if the landing spot is still in the start zone
   * (update, TickState.flightLanding); a landing relocated out of it starts nothing. Every other style just coasts
   * (the core never flies them).
   */
  flightTick(s: Pick<TickState, "tick" | "position" | "velocity">): TimerUpdate {
    const out: TimerUpdate = {};
    if (this.status === "running" || this.pendingStart !== 0) {
      if (this.status === "running") out.restarted = true;
      this.status = "idle";
      this.startTick = this.endTick = 0;
      this.pendingStart = 0;
      this.armed = false;
      this.clearStats();
    }
    const clamp = this.noclipTick(s.tick, s.position, s.velocity);
    if (clamp) out.clampVelocity = clamp;
    return out;
  }

  /**
   * Infinite's noclip tick (native run.rs noclip_tick), the timer part of flightTick: an idle timer arms while the
   * flight is in a start zone; flying out of it leaves the timer idle and keeps the speed the flight built, capped
   * horizontally at startReentryCap (vertical kept). Returns that capped velocity for the caller to apply to the flight,
   * else null. Every other style, and a running or finished run, just coasts.
   */
  noclipTick(tick: number, position: readonly number[], velocity: readonly number[]): [number, number, number] | null {
    const cap = this.options.startReentryCap;
    if (this.status !== "idle" || !(cap != null && cap > 0)) {
      this.coast(tick);
      return null;
    }
    this.coast(tick);
    // The flight state is f64; native reads it as the f32 the core holds.
    position = position.map(Math.fround);
    let clamp: [number, number, number] | null = null;
    const start = touching(position, false, this.zones, "start", this.track) ?? touching(position, false, this.zones, "start");
    if (start) {
      this.track = trackOf(start);
      this.pendingStart = 0;
      this.inStart = this.wasInStart = this.armed = true;
    } else {
      if (this.armed) {
        const [vx, vy, vz] = velocity.map(Math.fround);
        const speed = Math.sqrt(vx * vx + vy * vy);
        if (speed > cap) {
          const f = cap / speed;
          clamp = [Math.fround(vx * f), Math.fround(vy * f), Math.fround(vz)];
        }
      }
      this.armed = this.inStart = this.wasInStart = false;
    }
    return clamp;
  }

  update(cmd: TickCmd, events: number, s: TickState): TimerUpdate {
    const out: TimerUpdate = {};
    const wasRunning = this.status === "running";
    this.lastTick = s.tick;
    // A flight's landing moved the player before this tick's step: the step's movement begins at the landing spot.
    const from = s.flightLanding?.position ?? this.prevPosition;
    this.prevPosition = s.position;
    // Infinite flights: a start the flight armed (flightTick) carries over the landing only if the landing spot is still
    // in that start zone. A landing that put the player outside it (noclip_free_spot can move them up to 100 units) is not
    // a crossing of the start: the timer goes back to plain idle and needs a later non-flying entry and exit.
    if (s.flightLanding && this.armed && this.status === "idle"
      && touching(s.flightLanding.position, s.flightLanding.crouched, this.zones, "start", this.track) === null) {
      this.armed = this.inStart = this.wasInStart = false;
      this.pendingStart = 0;
    }
    if (s.onLadder || events & (EVENT_JUMPED | EVENT_TELEPORTED | EVENT_RESPAWNED)) this.lastPerfectTick = -1;
    // End zone touched by this tick's trigger pass, before a teleport in that pass moved the player out of it (not when
    // the player died in it: the respawn ends the run).
    const passEnd =
      this.status === "running" &&
      !!s.touchPosition &&
      (events & EVENT_RESPAWNED) === 0 &&
      touching(s.touchPosition, s.touchCrouched ?? s.crouched, this.zones, "end", this.track) !== null;
    const start = touching(s.position, s.crouched, this.zones, "start", this.track) ?? touching(s.position, s.crouched, this.zones, "start");
    const inStart = start !== null;

    if (this.rules === TIMER_RULES_V1) {
      if (start && !passEnd) {
        if (this.status !== "idle") out.restarted = true;
        this.status = "idle";
        this.track = trackOf(start);
        this.clearStats();
      } else if (this.status === "idle" && this.wasInStart) {
        this.status = "running";
        this.startTick = s.tick;
        this.clearStats();
        // Rules 1 start on leaving the zone, in the air too: the exit is always measured.
        this.startCrossing = this.exitCrossing(events, s, from);
        out.started = true;
        this.capPrespeed(s, out);
      }
    } else {
      const armed = this.validStart(s) && start !== null;
      // V20 can categorize a restart / teleport floor and jump before any post-tick grounded state exists.
      // A new ground contact has no elapsed settling time: only the <=50 u/s escape can qualify it.
      // Use the actual pre-jump hull / speed, never the post-move (possibly teleported / accelerated) state.
      const groundJump = s.categorizedGroundJump;
      const jumpSpeed = groundJump ? Math.sqrt(groundJump.velocity[0] ** 2 + groundJump.velocity[1] ** 2) : Infinity;
      const jumpStart = groundJump && events & EVENT_JUMPED && !(events & EVENT_RESPAWNED) && !s.onLadder
        && jumpSpeed <= START_SLOW_SPEED && (this.options.prespeedCap === null || jumpSpeed <= this.options.prespeedCap)
        ? touching(groundJump.position, groundJump.crouched, this.zones, "start", this.track)
          ?? touching(groundJump.position, groundJump.crouched, this.zones, "start") : null;
      if (!armed && jumpStart && !passEnd) {
        if (this.status !== "idle") out.restarted = true;
        this.status = "idle";
        this.track = trackOf(jumpStart);
        this.clearStats();
        this.pendingStart = 0;
        this.armed = true;
      }
      if (armed && !passEnd) {
        if (this.status !== "idle") out.restarted = true;
        this.status = "idle";
        this.track = trackOf(start);
        this.clearStats();
        this.pendingStart = 0;
        this.armed = true;
      } else {
        if (this.status === "idle" && this.armed) {
          // Left the armed state: this is the run's first tick (bhoptimer's last StartTimer was the tick before).
          this.pendingStart = s.tick;
          // Walked out of the zone on the ground: the run starts where the player left it in this tick. A jump, a ledge
          // drop or prespeed inside the zone starts it at the tick's start, before the zone is left.
          this.startCrossing = !inStart && !(events & EVENT_JUMPED) ? this.exitCrossing(events, s, from) : { fraction: 0, method: "boundary" };
          this.capPrespeed(s, out);
        }
        this.armed = false;
        if (this.status === "idle" && this.pendingStart && !inStart) {
          this.status = "running";
          this.startTick = this.pendingStart;
          this.pendingStart = 0;
          out.started = true;
        }
      }
    }
    // Infinite: entering the start zone too fast while running (run.rs reentry_guard; not when the start already clamped).
    if (!out.clampVelocity && wasRunning && inStart && !this.wasInStart) this.guardStartReentry(s, out);
    this.wasInStart = this.inStart = inStart;

    // A stop zone has priority over end zones, even when both are crossed in
    // one command. Follow the accepted path to the pre-teleport touch position;
    // never sweep the artificial chord of a teleport to its destination.
    if (this.rules >= TIMER_RULES_V5 && (this.options.physics ?? 26) >= 26 && this.started) {
      // A respawn ends the attempt (rules 5): the core's cancels (physics26.rs) and deaths. Return to start to re-arm.
      if (events & EVENT_RESPAWNED) {
        this.stop();
        this.lastTick = s.tick;
        this.prevPosition = s.position;
        return { stopped: true };
      }
      const anti = this.zones.filter(z => z.kind === "anti-skip" && trackOf(z) === this.track);
      if (anti.length) {
        const to = s.touchPosition ?? s.position;
        const pre = !s.touchPosition && (events & (EVENT_TELEPORTED | EVENT_RESPAWNED)) ? null : from;
        const move = movement(this.pathSource?.() ?? null, pre, to, s.touchCrouched ?? s.crouched);
        if (anti.some(z => crossesZone(move, z) || playerInZone(s.position, s.crouched, z))) {
          this.stop();
          this.lastTick = s.tick;
          this.prevPosition = s.position;
          return { stopped: true };
        }
      }
    }

    // Stats count from the run's first tick (rules 2: also while it is still inside the zone, e.g. the takeoff jump).
    if (this.status === "running" || this.pendingStart) {
      if (events & EVENT_JUMPED) {
        this.jumps++;
        if (!s.onLadder && !(events & EVENT_RESPAWNED) && this.perfGroundTicks > 0 && this.perfGroundTicks < Math.ceil(Math.fround(0.1 / this.tickInterval))) {
          this.measuredJumps++;
          if (this.perfGroundTicks === 1) { this.perfectJumps++; if (!(events & (EVENT_TELEPORTED | EVENT_RESPAWNED))) this.lastPerfectTick = s.tick; }
        }
      }
      // Strafes (bhoptimer strafe_count_*): A/D changes, W/S changes on Sideways, fresh W presses on W-Only, fresh A or D
      // presses on A/D-Only ("press").
      const keys = this.options.strafeKeys ?? "ad";
      // ("held", TAS: the A and D buttons themselves. Its strafer pushes left and right by the tick without them.)
      const held = keys === "held";
      const axis = held ? ((cmd.buttons & IN_MOVERIGHT) !== 0 ? 1 : 0) - ((cmd.buttons & IN_MOVELEFT) !== 0 ? 1 : 0)
        : keys === "ad" || keys === "press" ? (cmd.side > 0 ? 1 : cmd.side < 0 ? -1 : 0) : cmd.forward > 0 ? 1 : cmd.forward < 0 ? -1 : 0;
      if (keys === "w") {
        if (axis > 0 && this.lastSide <= 0) this.strafes++;
        this.lastSide = axis;
      } else if (keys === "press") {
        if (axis !== 0 && axis !== this.lastSide) this.strafes++;
        this.lastSide = axis;
      } else {
        if (axis !== 0 && axis !== this.lastSide) this.strafes++;
        if (axis !== 0) this.lastSide = axis;
      }
      const lead = this.leadYaw === this.leadYaw;
      if (!s.grounded && (lead || this.prevYaw === this.prevYaw) && (!held || axis !== 0)) {
        let d = lead ? this.leadYaw - cmd.yaw : cmd.yaw - this.prevYaw;
        if (d > 180) d -= 360;
        else if (d < -180) d += 360;
        if (d !== 0) {
          this.syncTotal++;
          // Good sync: the movement keys push toward the side we're turning to. Yaw increases turning left; the wish
          // direction's side relative to velocity is the sign of cross(velocity, wish) (positive = left of travel).
          // This works for every style: A/D on Normal, W/S while facing sideways, W while turning on W-Only.
          const yr = (cmd.yaw * Math.PI) / 180;
          const fx = Math.cos(yr);
          const fy = Math.sin(yr);
          // Source: forward = (cos, sin), right = (sin, -cos); sidemove > 0 is right.
          const wx = cmd.forward * fx + cmd.side * fy;
          const wy = cmd.forward * fy - cmd.side * fx;
          const cross = s.velocity[0] * wy - s.velocity[1] * wx;
          if ((d > 0 && cross > 0) || (d < 0 && cross < 0)) this.syncGood++;
        }
      }
    }
    if (this.status === "running") {
      const last = this.splits.length ? this.splits[this.splits.length - 1].index : -1;
      for (const z of this.zones) {
        if ((z.kind !== "stage" && z.kind !== "checkpoint") || trackOf(z) !== this.track || (z.index ?? 0) <= last) continue;
        if (!playerInZone(s.position, s.crouched, z)) continue;
        const split: Split = { index: z.index ?? 0, kind: z.kind, ticks: s.tick - this.startTick };
        this.splits.push(split);
        out.split = split;
        break;
      }
      if (passEnd || touching(s.position, s.crouched, this.zones, "end", this.track)) {
        this.status = "finished";
        this.endTick = s.tick;
        this.endCrossing = this.entryCrossing(events, s, from, passEnd);
        out.finished = true;
      }
    }
    this.perfGroundTicks = s.grounded && !s.onLadder && !(events & EVENT_RESPAWNED) ? this.perfGroundTicks + 1 : 0;
    this.prevYaw = cmd.yaw;
    return out;
  }

  /**
   * Where in this tick the player stopped touching the start zones (run-timing.ts exitCrossing), along the move to the
   * touch position. A teleport in the tick's trigger pass that carried the player out of the zone starts the run at the
   * tick's start, like the old timer.
   */
  private exitCrossing(events: number, s: TickState, from: readonly number[] | null): Crossing {
    const to = s.touchPosition ?? s.position;
    const crouched = s.touchPosition ? (s.touchCrouched ?? s.crouched) : s.crouched;
    const starts = this.zones.filter((z) => z.kind === "start");
    if (starts.some((z) => playerInZone(to, crouched, z))) return { fraction: 0, method: "boundary" };
    // Without a touch position a teleport / respawn hides where the move ended.
    if (!s.touchPosition && events & (EVENT_TELEPORTED | EVENT_RESPAWNED)) return { fraction: 0, method: "fallback" };
    return exitCrossing(movement(this.pathSource?.() ?? null, from, to, crouched), starts);
  }

  /**
   * Where in this tick the player first touched the end zone they finished in (run-timing.ts entryCrossing): along the
   * move to this tick's touch position (passEnd). When a trigger_teleport in this tick's touch pass sent them into it,
   * where they first touched that trigger on the move (policy 2); any other teleport or a respawn finishes at the tick's
   * end.
   */
  private entryCrossing(events: number, s: TickState, from: readonly number[] | null, passEnd: boolean): Crossing {
    const ends = this.zones.filter((z) => z.kind === "end" && trackOf(z) === this.track);
    if (passEnd) return entryCrossing(movement(this.pathSource?.() ?? null, from, s.touchPosition!, s.touchCrouched ?? s.crouched), ends);
    const moved = s.touchPosition
      ? s.touchPosition[0] !== s.position[0] || s.touchPosition[1] !== s.position[1] || s.touchPosition[2] !== s.position[2]
      : (events & (EVENT_TELEPORTED | EVENT_RESPAWNED)) !== 0;
    if (moved) {
      const t = s.touchPosition && (events & (EVENT_TELEPORTED | EVENT_RESPAWNED)) === EVENT_TELEPORTED ? this.teleportSource?.() : null;
      if (t?.phase != null) return { fraction: quantizePhase(t.phase), method: t.chord ? "teleport-chord" : "teleport" };
      return { fraction: FRACTION_UNITS, method: "boundary" };
    }
    return entryCrossing(movement(this.pathSource?.() ?? null, from, s.position, s.crouched), ends);
  }

  /**
   * Rules 2: whether this tick could start a run if it is in a start zone (bhoptimer CanStartTimer with nozaxisspeed 1,
   * prespeed 2): on the ground (not on a ladder), horizontal speed within the prespeed cap, and either at most 50 u/s,
   * settled, or landed at least START_GROUND_SECONDS ago. Updates the ground timer, so it runs every tick.
   */
  private validStart(s: TickState): boolean {
    const onGround = s.grounded && !s.onLadder;
    const [vx, vy, vz] = s.velocity;
    const speedSq = vx * vx + vy * vy;
    if (!onGround) this.groundSince = 0;
    else if (!this.wasOnGround || this.groundSince === 0) this.groundSince = s.tick;
    else if (this.groundSince > 0 && speedSq + vz * vz <= START_SETTLED_SPEED_SQ) this.groundSince = -1;
    this.wasOnGround = onGround;
    // Infinite starts from the air or the ground at any speed: it is built around arriving fast, so neither the
    // ground requirement nor the settling wait applies. The re-entry guard bounds the speed it can start with.
    const reentry = this.options.startReentryCap;
    if (reentry != null && reentry > 0) return true;
    if (!onGround) return false;
    const speed = Math.sqrt(speedSq);
    const cap = this.options.prespeedCap;
    if (cap !== null && speed > cap) return false;
    return speed <= START_SLOW_SPEED || this.groundSince < 0 || s.tick - this.groundSince >= Math.round(START_GROUND_SECONDS / this.tickInterval);
  }

  /** Infinite's start re-entry guard (startReentryCap): above the cap, horizontal only, the velocity is zeroed. */
  private guardStartReentry(s: TickState, out: TimerUpdate): void {
    const cap = this.options.startReentryCap;
    if (cap == null || !(cap > 0)) return;
    const vx = s.velocity[0];
    const vy = s.velocity[1];
    if (Math.sqrt(vx * vx + vy * vy) > cap) out.clampVelocity = [0, 0, 0];
  }

  /** Prespeed cap on the run's first tick: horizontal speed scaled down to the cap (vertical kept). */
  private capPrespeed(s: TickState, out: TimerUpdate): void {
    const cap = this.options.prespeedCap;
    if (cap === null) return;
    const vx = s.velocity[0];
    const vy = s.velocity[1];
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (this.rules >= TIMER_RULES_V3 && speed > cap + START_IMPULSE_MARGIN) return;
    if (speed > cap) {
      const f = cap / speed;
      out.clampVelocity = [Math.fround(vx * f), Math.fround(vy * f), s.velocity[2]];
    }
  }
}

export function formatTime(seconds: number, sign = false): string {
  const neg = seconds < 0;
  let ms = Math.round(Math.abs(seconds) * 1000);
  const m = Math.floor(ms / 60000);
  ms -= m * 60000;
  const s = Math.floor(ms / 1000);
  ms -= s * 1000;
  const str = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
  return (neg ? "-" : sign ? "+" : "") + str;
}
