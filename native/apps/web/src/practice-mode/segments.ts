// Segmented runs (styles.ts isSegmented; research/SEGMENTED.md): bhoptimer's "segments" checkpoints. In a clean
// Segmented attempt a checkpoint load doesn't make the run practice: like any checkpoint teleport it restores the full
// simulation snapshot (player, doors, triggers, the I/O queue: checkpoints.ts) and the run timer, and here the recording
// goes back to the checkpoint too, so the run carries on from it as if what happened since the save never had. The
// replay is the stitched path: the commands from the reset to each checkpoint that was loaded, then on from the load.
// Because a load restores the whole simulation as it was at the save, those commands re-simulate continuously from
// the reset, exactly like any other replay, and the verifier proves the run tick for tick (verifier.ts, sim.ts).
//
// bhoptimer copies the replay frames into every segmented checkpoint (shavit-checkpoints aFrames; at most 10 of
// them, "Segmented checkpoints contain frame data!"). Here every recorded tick goes once into an append-only log, and a
// checkpoint keeps only its path through the log, so every checkpoint stays loadable, also one saved on a branch that a
// later load abandoned, at the memory of the ticks played (about 60 bytes each with the view states as columns,
// MAX_LOG_TICKS). A path is a chain of
// shared nodes (log ranges and loads, newest first): a save adds at most one node to the path it was on and a load one
// more, so a checkpoint costs the same few bytes however long its history is. The nodes still held are counted
// (retainedBytes) and checkpoints.ts budgets them with the snapshots.
// A restart starts a new path in the same log: a checkpoint from an earlier attempt is loadable too (bhoptimer's are,
// they hold their frames and timer), and continues that attempt.
// Practice replays (0.0.42, replays.ts): every attempt logs here, not only Segmented ones, so a practice teleport to a
// checkpoint with a playable path rebuilds the recording the same way (session.ts practiceRestored) and the attempt's
// replay re-simulates. With no checkpoint holding a path, a restart drops the log (session.ts onReset), and a new path
// takes back the ticks of the one before when no checkpoint was saved on it (begin): the log only grows by the
// attempts checkpoints were saved in, as before.
// DOM-free (apps/web/test/segmented.test.ts).

import { grownLength, LookColumns, MAX_SEGMENT_LOADS, type Checkpoint, type CosmeticEvent, type LookSample, type Replay, type ReplayRecorder, type SegmentLoad } from "../replay";
import type { TurnSpeed } from "../turn-binds";

/** Floats per live frame (sim.ts FRAME_STRIDE: x, y, z, flags, yaw, pitch). */
const STRIDE = 6;
/**
 * Log length limit: 4 h at 100 tick. The leaderboard takes 8 h runs now (run-limits.ts) but the log stays at 4 h: it
 * holds every branch a Segmented attempt played, and every attempt logs (practice teleports rebuild from it), so 8 h
 * would be ~170 MB on any long run. Past it a Segmented run can't save more checkpoints (controller.ts says so); every
 * other run goes on recording as ever.
 */
export const MAX_LOG_TICKS = 1_440_000;
/** A cleared log keeps arrays up to this many ticks (11 minutes at 100 tick, about 2.7 MB). */
const REUSE_TICKS = 65_536;

/** One command as the session records it (ReplayRecorder.push) with the live frame drawn after it. */
export interface LoggedTick {
  forward: number;
  side: number;
  yaw: number;
  pitch: number;
  buttons: number;
  look: LookSample | null;
  /** The live frame after the tick (session.ts pushFrame: FRAME_STRIDE floats from `frameAt`) and its jump / teleport events. */
  frame: ArrayLike<number>;
  frameAt?: number;
  frameEvents: number;
}

/**
 * One step of a path, after `prev`: the log range [from, to), or a checkpoint load (`load`). Never changed once made,
 * so any number of paths share it. `refs`: the nodes, marks and current path that hold it (for retainedBytes).
 */
interface PathNode {
  readonly prev: PathNode | null;
  readonly from: number;
  readonly to: number;
  readonly load: SegmentLoad | null;
  readonly bytes: number;
  refs: number;
}

/**
 * Rough JS heap sizes for the accounting (JSC: an object with its inline fields; a SegmentLoad is an object and two
 * 3-number arrays). Measured with bun:jsc heapStats in apps/web/test/segmented.test.ts, which checks they are not low.
 */
const RANGE_NODE_BYTES = 64;
const LOAD_NODE_BYTES = 224;
/** A mark itself, with its turn speed (the frame0 array is shared). Also covers the checkpoint's filter state. */
const MARK_BYTES = 512;

/** A checkpoint's place in the run: its stitched path through the log, the loads on it and the recording's flags. */
export interface SegmentMark {
  /** The log this path belongs to (a cleared log can't rebuild it). */
  gen: number;
  /** The path's last node (null: an empty path). Opaque outside this file. */
  readonly tip: PathNode | null;
  /** Stitched ticks (commands) on the path: the sum of its ranges, the core's tick at the save. */
  ticks: number;
  /** Checkpoint loads on the path. */
  loadCount: number;
  /** The recording's tick-0 frame (the attempt's reset) and the header flags and turn speed it had. Shared: never changed. */
  frame0: readonly number[];
  frame0Events: number;
  nullBinds: boolean;
  timedInput: boolean;
  /** Timed presses (header.timedPresses); absent on marks from before it existed. */
  timedPresses?: boolean;
  /** Release W on jump (header.wRelease); absent on marks from before it existed. */
  wRelease?: boolean;
  turnSpeed: TurnSpeed | null;
  /**
   * The path can't go on a board whatever its loads (SegmentLog.tainted): another replay's commands, or saved in an
   * attempt that couldn't count. Absent: clean (marks from before it existed were Segmented-only or practice).
   */
  tainted?: boolean;
}

class Columns {
  n = 0;
  forward = new Int16Array(4096);
  side = new Int16Array(4096);
  buttons = new Uint32Array(4096);
  yaw = new Float32Array(4096);
  pitch = new Float32Array(4096);
  frames = new Float32Array(4096 * STRIDE);
  frameEvents = new Uint8Array(4096);
  /** The commands' view states as columns (replay.ts LookColumns: 18 bytes a tick, not an object). */
  looks = new LookColumns();
  /** Replay checkpoints taken after the entry (ReplayRecorder.maybeCheckpoint), by entry. */
  cps = new Map<number, { position: [number, number, number]; velocity: [number, number, number] }>();
  /** Cosmetic / inspect events recorded after the entry (-1: before the attempt's first command), by entry. */
  cosmetic = new Map<number, number[]>();
  inspect = new Map<number, number[]>();

  grow(): void {
    // Half again, never past the log's own limit (a doubling left up to half of a 4 h log unused).
    const ticks = Math.min(MAX_LOG_TICKS, grownLength(this.forward.length));
    const g = <T extends Int16Array | Uint32Array | Float32Array | Uint8Array>(a: T, k = 1): T => {
      const b = new (a.constructor as new (n: number) => T)(ticks * k);
      b.set(a);
      return b;
    };
    this.forward = g(this.forward);
    this.side = g(this.side);
    this.buttons = g(this.buttons);
    this.yaw = g(this.yaw);
    this.pitch = g(this.pitch);
    this.frames = g(this.frames, STRIDE);
    this.frameEvents = g(this.frameEvents);
  }
}

export class SegmentLog {
  private log = new Columns();
  private gen = 1;
  /** The current path: its committed nodes, then the range [openFrom, openTo) pushed since (openFrom -1: none). */
  private tip: PathNode | null = null;
  private openFrom = -1;
  private openTo = -1;
  private ticks = 0;
  private loads = 0;
  /** Its tick-0 frame (replaced, never changed in place: marks share it). */
  private frame0: readonly number[] = [];
  private frame0Events = 0;
  /** Where the log stood at the latest mark: no mark holds a tick from there on (rewind). */
  private markedTo = 0;
  /** Marks not dropped yet (drop). */
  private held = new WeakSet<SegmentMark>();
  private marks = 0;
  /** Where the log stood when the current path began, and whether a mark was made since (begin). */
  private pathFrom = 0;
  private markedSince = false;
  private heldBytes = 0;
  /**
   * The current path holds something no run may submit (another replay's commands: seedRecording; a load of a tainted
   * mark). Its marks carry it (mark), a load takes the mark's, a new path starts clean (begin).
   */
  tainted = false;
  /** The log reached MAX_LOG_TICKS: nothing more is logged and no checkpoint can be saved until it's cleared. */
  full = false;

  /** Ticks in the log (every branch). */
  get size(): number {
    return this.log.n;
  }

  /** Stitched ticks on the current path. */
  get length(): number {
    return this.ticks;
  }

  /** Checkpoint loads on the current path. */
  get loadCount(): number {
    return this.loads;
  }

  /**
   * About how much JS memory the paths of the marks still held and the current path take (nodes, marks), whatever
   * log generation they're from. The budget for checkpoints counts it (checkpoints.ts, practice-mode/controller.ts).
   */
  get retainedBytes(): number {
    return this.heldBytes;
  }

  /** Marks not dropped yet: while there are none, nothing needs the log's earlier ticks. */
  get holding(): number {
    return this.marks;
  }

  /**
   * Drops the whole log: earlier marks can't be rebuilt any more (stale). Every restart without checkpoint paths does
   * (session.ts onReset), so a log of ordinary size keeps its arrays.
   */
  clear(): void {
    const L = this.log;
    if (L.forward.length > REUSE_TICKS) this.log = new Columns();
    else {
      L.n = 0;
      L.looks.clear();
      L.cps.clear();
      L.cosmetic.clear();
      L.inspect.clear();
    }
    this.gen++;
    this.full = false;
    this.pathFrom = this.markedTo = 0;
    this.begin([], 0);
  }

  /** A new recording (a core reset): an empty path from `frame0` (the reset state's live frame). */
  begin(frame0: ArrayLike<number>, frame0Events: number): void {
    this.setTip(null);
    // No mark since the last path began: nothing holds the ticks logged since (the path that held them just went).
    if (!this.markedSince) this.truncate(this.pathFrom);
    this.pathFrom = this.log.n;
    this.markedSince = false;
    this.ticks = 0;
    this.loads = 0;
    this.tainted = false;
    this.frame0 = Array.from(frame0);
    this.frame0Events = frame0Events;
  }

  /** Appends a recorded tick to the log and the current path. */
  push(t: LoggedTick): void {
    const L = this.log;
    if (this.full || L.n >= MAX_LOG_TICKS) {
      this.full = true;
      return;
    }
    if (L.n === L.forward.length) L.grow();
    const i = L.n++;
    L.forward[i] = t.forward;
    L.side[i] = t.side;
    L.buttons[i] = t.buttons;
    L.yaw[i] = t.yaw;
    L.pitch[i] = t.pitch;
    L.looks.push(t.look);
    const at = t.frameAt ?? 0;
    for (let k = 0; k < STRIDE; k++) L.frames[i * STRIDE + k] = t.frame[at + k] ?? 0;
    L.frameEvents[i] = t.frameEvents;
    if (this.openFrom >= 0 && this.openTo === i) this.openTo = i + 1;
    else {
      this.commit();
      this.openFrom = i;
      this.openTo = i + 1;
    }
    this.ticks++;
  }

  /** A replay checkpoint (position / velocity after the last logged tick). */
  checkpoint(position: readonly number[], velocity: readonly number[]): void {
    if (this.full || !this.log.n) return;
    this.log.cps.set(this.log.n - 1, { position: [position[0], position[1], position[2]], velocity: [velocity[0], velocity[1], velocity[2]] });
  }

  /** A cosmetic (trailer "BHCX") or inspect ("BHCI") event after the current path's last tick. */
  event(kind: number, inspect = false): void {
    if (this.full) return;
    const at = !this.ticks ? -1 : this.openFrom >= 0 ? this.openTo - 1 : lastTick(this.tip);
    const m = inspect ? this.log.inspect : this.log.cosmetic;
    const list = m.get(at);
    if (list) list.push(kind & 0xff);
    else m.set(at, [kind & 0xff]);
  }

  /**
   * The current path as a checkpoint mark, or null when the log is full. `flags`: the recorder's header flags now. The
   * mark holds its path until drop(m) (retainedBytes). `tainted`: the attempt can't count (third person, a practice
   * spawn, ...), so neither can the path, also when a later attempt loads it.
   */
  mark(flags: { nullBinds: boolean; timedInput: boolean; timedPresses?: boolean; wRelease?: boolean; turnSpeed: TurnSpeed | null; tainted?: boolean }): SegmentMark | null {
    if (this.full) return null;
    this.commit();
    const m: SegmentMark = {
      gen: this.gen, tip: this.tip, ticks: this.ticks, loadCount: this.loads,
      frame0: this.frame0, frame0Events: this.frame0Events,
      nullBinds: flags.nullBinds, timedInput: flags.timedInput, timedPresses: !!flags.timedPresses, wRelease: !!flags.wRelease, turnSpeed: flags.turnSpeed ? { ...flags.turnSpeed } : null,
      ...(this.tainted || flags.tainted ? { tainted: true } : {}),
    };
    retain(m.tip);
    this.held.add(m);
    this.marks++;
    this.markedSince = true;
    this.markedTo = this.log.n;
    this.heldBytes += MARK_BYTES;
    return m;
  }

  /** The mark's checkpoint is gone: its path no longer counts (retainedBytes) once nothing else holds it. */
  drop(m: SegmentMark): void {
    if (!this.held.delete(m)) return;
    this.marks--;
    this.heldBytes -= MARK_BYTES;
    this.release(m.tip);
  }

  /**
   * The current path is its first `n` ticks again (a TAS rewind, tas/rewind.ts): what came after never happened, loads
   * included. No load is recorded for it: the recording is simply shorter, so rewinding as often as you like costs a
   * replay nothing (MAX_SEGMENT_LOADS). The log takes back the ticks no mark holds. False (nothing changed) when the path
   * is shorter than that already (a full log stopped before it).
   */
  rewind(n: number): boolean {
    if (n > this.ticks || n < 0) return false;
    if (n === this.ticks) return true;
    this.commit();
    let node = this.tip;
    let ticks = this.ticks;
    let loads = this.loads;
    while (node && ticks > n) {
      // (A load sits at the tick it went back to: one at `n` itself stays.)
      const len = node.load ? 0 : node.to - node.from;
      if (node.load) loads--;
      else if (ticks - len < n) {
        node = this.node(node.prev, node.from, node.to - (ticks - n), null);
        ticks = n;
        break;
      }
      ticks -= len;
      node = node.prev;
    }
    this.setTip(node);
    this.ticks = ticks;
    this.loads = loads;
    const keep = Math.max(this.marks ? this.markedTo : 0, lastTick(node) + 1);
    this.truncate(keep);
    this.pathFrom = Math.min(this.pathFrom, this.log.n);
    if (this.log.n < MAX_LOG_TICKS) this.full = false;
    return true;
  }

  /** The mark belongs to this log (it wasn't cleared since), and one more load fits in a replay. */
  usable(m: SegmentMark): boolean {
    return m.gen === this.gen && !this.full && m.loadCount < MAX_SEGMENT_LOADS;
  }

  /**
   * How many of `m`'s first ticks are the current path's too: up to there both are the same run. -1: another attempt
   * (its own reset), or an earlier log's.
   */
  shared(m: SegmentMark): number {
    if (m.gen !== this.gen || m.frame0 !== this.frame0) return -1;
    this.commit();
    const a = ranges(this.tip), b = ranges(m.tip);
    let n = 0;
    for (let i = 0; i < a.length && i < b.length && a[i][0] === b[i][0]; i++) {
      n += Math.min(a[i][1], b[i][1]) - a[i][0];
      if (a[i][1] !== b[i][1]) break;
    }
    return n;
  }

  /** Forgets the log's ticks from `from` on (no path holds them). */
  private truncate(from: number): void {
    const L = this.log;
    if (L.n <= from) return;
    L.n = from;
    L.looks.truncate(from);
    for (const m of [L.cps, L.cosmetic, L.inspect]) for (const k of m.keys()) if (k >= from) m.delete(k);
  }

  /** The range pushed since the last node becomes a node of the current path. */
  private commit(): void {
    if (this.openFrom < 0) return;
    const from = this.openFrom;
    const to = this.openTo;
    this.openFrom = this.openTo = -1;
    this.setTip(this.node(this.tip, from, to, null));
  }

  /** A new node after `prev` (which it holds). */
  private node(prev: PathNode | null, from: number, to: number, load: SegmentLoad | null): PathNode {
    const n: PathNode = { prev, from, to, load, bytes: load ? LOAD_NODE_BYTES : RANGE_NODE_BYTES, refs: 0 };
    retain(prev);
    this.heldBytes += n.bytes;
    return n;
  }

  /** The current path ends at `n` now (with nothing pushed after it). */
  private setTip(n: PathNode | null): void {
    this.openFrom = this.openTo = -1;
    retain(n);
    this.release(this.tip);
    this.tip = n;
  }

  /** One holder of `n` let go: the nodes nobody holds any more stop counting. */
  private release(n: PathNode | null): void {
    while (n && --n.refs === 0) {
      this.heldBytes -= n.bytes;
      n = n.prev;
    }
  }

  /**
   * A checkpoint load: the current path becomes `m`'s plus the load (the state the core was restored to, after
   * m.ticks commands), and `rec` and the live frames are rebuilt as that path recorded them. False if `m` is stale.
   */
  load(m: SegmentMark, restored: { position: readonly number[]; velocity: readonly number[] }, rec: ReplayRecorder, putFrame: (tick: number, frame: ArrayLike<number>, events: number) => void): boolean {
    if (!this.usable(m)) return false;
    // (The load objects are shared by the paths: nothing changes them; the recording gets copies, see below.)
    this.setTip(this.node(m.tip, -1, -1, { tick: m.ticks, position: f3(restored.position), velocity: f3(restored.velocity) }));
    this.ticks = m.ticks;
    this.loads = m.loadCount + 1;
    this.tainted = !!m.tainted;
    this.frame0 = m.frame0;
    this.frame0Events = m.frame0Events;
    // The path, oldest first.
    const path: PathNode[] = [];
    for (let n: PathNode | null = this.tip; n; n = n.prev) path.push(n);
    path.reverse();
    const L = this.log;
    rec.clear();
    rec.turnSpeed = m.turnSpeed ? { ...m.turnSpeed } : null;
    rec.nullBinds = m.nullBinds;
    rec.timedInput = m.timedInput;
    rec.timedPresses = !!m.timedPresses;
    rec.wRelease = !!m.wRelease;
    const checkpoints: Checkpoint[] = [];
    const cosmetic: CosmeticEvent[] = [];
    const inspect: CosmeticEvent[] = [];
    const events = (map: Map<number, number[]>, at: number, tick: number, out: CosmeticEvent[]) => {
      for (const kind of map.get(at) ?? []) out.push({ tick, kind });
    };
    events(L.cosmetic, -1, 0, cosmetic);
    events(L.inspect, -1, 0, inspect);
    putFrame(0, this.frame0, this.frame0Events);
    let tick = 0;
    const loads: SegmentLoad[] = [];
    for (const n of path) {
      if (n.load) loads.push(copyLoad(n.load));
      for (let i = n.from; i < n.to; i++) {
        rec.push(L.forward[i], L.side[i], L.yaw[i], L.pitch[i], L.buttons[i], L.looks.get(i));
        tick++;
        const cp = L.cps.get(i);
        if (cp) checkpoints.push({ tick, position: [...cp.position], velocity: [...cp.velocity] });
        events(L.cosmetic, i, tick, cosmetic);
        events(L.inspect, i, tick, inspect);
        putFrame(tick, L.frames.subarray(i * STRIDE, (i + 1) * STRIDE), L.frameEvents[i]);
      }
    }
    rec.checkpoints = checkpoints;
    rec.cosmetic = cosmetic;
    rec.inspect = inspect;
    rec.segments = loads;
    return true;
  }
}

/**
 * "Practice from here" (controller.ts fromReplay, session.ts practiceFromReplay): the live core played `replay`'s first
 * `sim.ticks` commands from its reset (sim.ts SimRun with frames). `rec` (cleared) and a new path in `log` become those
 * commands with the replay's checkpoints up to there, and `putFrame` gets the live frames, so the attempt's own
 * recording plays back from the replay's start. Its yaw is written raw (no view states: a v7 replay).
 */
export function seedRecording(replay: Replay, sim: { ticks: number; frames: Float32Array; frameEvents: Uint8Array }, rec: ReplayRecorder, log: SegmentLog, putFrame: (tick: number, frame: ArrayLike<number>, events: number) => void): void {
  const h = replay.header, f = sim.frames, e = sim.frameEvents;
  rec.nullBinds = !!h.nullBinds;
  rec.timedInput = !!h.timedInput;
  rec.timedPresses = !!h.timedPresses;
  rec.wRelease = !!h.wRelease;
  const frame = (t: number) => f.subarray(t * STRIDE, (t + 1) * STRIDE);
  log.begin(frame(0), e[0]);
  log.tainted = true; // (another run's commands: never on a board, Segmented included)
  putFrame(0, frame(0), e[0]);
  const cps = replay.checkpoints;
  let c = 0;
  for (let i = 0; i < sim.ticks; i++) {
    const t = { forward: replay.forward[i], side: replay.side[i], yaw: replay.yaw[i], pitch: replay.pitch[i], buttons: replay.buttons[i] };
    rec.push(t.forward, t.side, t.yaw, t.pitch, t.buttons);
    log.push({ ...t, look: null, frame: frame(i + 1), frameEvents: e[i + 1] });
    putFrame(i + 1, frame(i + 1), e[i + 1]);
    for (; c < cps.length && cps[c].tick <= i + 1; c++) {
      if (cps[c].tick !== i + 1) continue;
      rec.addCheckpoint(cps[c].tick, cps[c].position, cps[c].velocity);
      log.checkpoint(cps[c].position, cps[c].velocity);
    }
  }
}

/**
 * A practice recording that is actual segments (attempt.ts submitSegmentedProblem) as the Segmented run it is: the same
 * replay with style "segmented" in its header. Segmented is Normal movement (styles.ts): the same settings, key filter,
 * prespeed cap and timer rules, so it re-simulates tick for tick as recorded, and its loads are checked like any
 * Segmented run's (verifier.ts). Nothing else changes, so the bytes are what a Segmented run of these commands records.
 */
export function asSegmented(replay: Replay): Replay {
  return { ...replay, header: { ...replay.header, style: "segmented" } };
}

/** Holds `n` once more. */
const retain = (n: PathNode | null): void => {
  if (n) n.refs++;
};

/** The path's log ranges, oldest first, ones that follow on joined. */
function ranges(tip: PathNode | null): [number, number][] {
  const out: [number, number][] = [];
  for (let n = tip; n; n = n.prev) {
    if (n.load || n.to <= n.from) continue;
    const next = out[out.length - 1];
    if (next && next[0] === n.to) next[0] = n.from;
    else out.push([n.from, n.to]);
  }
  return out.reverse();
}

/** The log index of the path's last tick (-1: none). */
function lastTick(n: PathNode | null): number {
  for (; n; n = n.prev) if (!n.load && n.to > n.from) return n.to - 1;
  return -1;
}

const f3 = (v: readonly number[]): [number, number, number] => [Math.fround(v[0]), Math.fround(v[1]), Math.fround(v[2])];
const copyLoad = (l: SegmentLoad): SegmentLoad => ({ tick: l.tick, position: [...l.position], velocity: [...l.velocity] });
