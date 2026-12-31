// The medal on the result (hud/medal.ts draws it, hud/result.ts holds it): where the carrots stand on the rail, how the dot
// gets there, when each thing happens and what the line says. No DOM and no clock (test/medal-plan.test.ts), so the
// native client's finish card can be the same to the millisecond.
//
// The rail reads left to right, slow to fast, on a logarithm: 5% faster is the same step anywhere. The carrots keep room
// for their times, so the way between two of them is stretched where two medals are close together.

import { MEDAL_IDS, MEDAL_LOOK, medalRank, nextMedal, type Medal, type MedalResult, type MedalTimes } from "../medals";

/** Everything in ms. Counted from the moment the result goes up unless it says otherwise. */
export const MEDAL_TIMES = {
  /** The dot leaves: the time has flown in, its digits have locked and the card is there. */
  lead: 700,
  /** The way to the Diamond and the swell under it (medal_swell is this long), whatever the distance. */
  swell: 608,
  /** The dot stops at the Diamond while the carrot comes down. */
  hold: 150,
  /** The carrot's fall into the big slot, spring and all, bronze to diamond. */
  land: [380, 460, 580, 720],
  /** Of that, until it hits: sound, shards, push. */
  hit: [76, 92, 116, 144],
  /** After the hit (or once the dot stands still, without a new medal): the place, the points and the XP may count. */
  numbers: 280,
  /**
   * After the hit: a confirmed record drops its crown. (Confirmed later than that, or no new medal: the medal you hold hits
   * once more, after a swell of its own.)
   */
  crown: 700,
  /** After the crown starts: it lands. The record's sting or tune opens on this (audio/wr-music.ts WR_FADE). */
  crownLands: 350,
  /** Everything of this moment has come to rest, after the hit. */
  rest: 1250,
} as const;

/** cubic-bezier control points. */
export type Ease = readonly [number, number, number, number];
/** The dot on its way; to the Diamond it speeds up and stops dead, then rolls out what is left. */
export const SLIDE: Ease = [0.65, 0, 0.35, 1];
const RUSH: Ease = [0.6, 0, 0.75, 0.75];
const ROLL_OUT: Ease = [0.16, 1, 0.3, 1];
export const easeCss = (e: Ease): string => `cubic-bezier(${e.join(", ")})`;

const bez = (t: number, a: number, b: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
/** The share of the time at which `ease` has gone the share `y` of the way (all of them only ever rise). */
export function whenAt(ease: Ease, y: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (bez(mid, ease[1], ease[3]) < y) lo = mid;
    else hi = mid;
  }
  return bez((lo + hi) / 2, ease[0], ease[2]);
}

// ---------------------------------------------------------------------------------------------
// The rail

export interface Rail {
  /** Slowest first; no Diamond on a map without one. */
  marks: { medal: Medal; ms: number; x: number }[];
  /** 0 (slow end) .. 1 (fast end). */
  at(ms: number): number;
}

/** `fit`: the times the dot has to stand at (yours). `room`: the least distance between two carrots, of the rail's width. */
export function railOf(t: MedalTimes, fit: readonly number[], room = 0.17): Rail {
  const list = MEDAL_IDS.flatMap((medal) => (t[medal] === null ? [] : [{ medal, ms: t[medal]!, x: 0 }]));
  const top = list.at(-1)!;
  const hi = Math.max(t.bronze * 1.12, Math.min(t.bronze * 2, Math.max(0, ...fit) * 1.05));
  const lo = Math.min(top.ms * 0.943, ...fit.map((v) => v * 0.985));
  const log = (ms: number, slow: number, fast: number) => Math.log(slow / ms) / Math.log(slow / fast);
  list.forEach((m, i) => (m.x = Math.max(log(m.ms, hi, lo), i ? list[i - 1].x + room : 0.1)));
  for (let i = list.length - 1, end = 0.925; i >= 0; end = list[i--].x - room) list[i].x = Math.min(list[i].x, end);
  const stops = [{ ms: hi, x: 0 }, ...list, { ms: lo, x: 1 }];
  return {
    marks: list,
    at(ms) {
      if (ms >= hi) return 0;
      const i = stops.findIndex((s) => ms > s.ms);
      if (i < 0) return 1;
      const a = stops[i - 1], b = stops[i];
      return a.x + (b.x - a.x) * log(ms, a.ms, b.ms);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The moment

export interface MedalInput extends MedalResult {
  /** This run, and your best before it (null: first finish). */
  ms: number;
  best: number | null;
  /** The record as we knew it at the finish; null: not known. */
  record: number | null;
}

/** new: a medal you didn't have. best: a better time, the same medal. slower: neither. */
export type MedalKind = "new" | "best" | "slower";

export interface MedalStep {
  from: number;
  to: number;
  ms: number;
  ease: Ease;
}

export interface MedalPlan {
  kind: MedalKind;
  rail: Rail;
  /** The dot's way: from your old best (the slow end on a first finish) to this run. */
  steps: MedalStep[];
  /** Medals it passes and the one that lands (`last`), ms after the dot leaves. */
  passes: { medal: Medal; at: number; last: boolean }[];
  /** After the dot leaves: the new medal hits its slot (null: none). */
  hit: number | null;
  /** After the dot leaves: the place, the points and the XP may come. */
  numbers: number;
  /** The scene goes dark on the way there. */
  swell: boolean;
  /** Your old best held the record: the crown is on the carrot from the start. */
  crowned: boolean;
}

export function medalPlan(i: MedalInput): MedalPlan {
  const rail = railOf(i.times, i.best === null ? [i.ms] : [i.ms, i.best]);
  const from = i.best === null ? 0 : rail.at(i.best), to = rail.at(i.ms), way = Math.abs(to - from);
  const had = medalRank(i.before), has = medalRank(i.now);
  const kind: MedalKind = has > had ? "new" : i.best === null || i.ms < i.best ? "best" : "slower";
  const crowned = i.best !== null && i.record !== null && i.best <= i.record;
  const base = { kind, rail, crowned };
  if (kind !== "new") {
    const ms = Math.round(Math.min(kind === "best" ? 900 : 620, 380 + 900 * way));
    return { ...base, steps: [{ from, to, ms, ease: SLIDE }], passes: [], hit: null, numbers: ms, swell: false };
  }
  const now = i.now!;
  const won = rail.marks.filter((m) => medalRank(m.medal) > had && medalRank(m.medal) <= has);
  const goal = won.at(-1)?.x ?? to;
  const swell = now === "diamond";
  // (A medal kept from before its time was set again can stand to the left of the dot: it's passed as the dot leaves.)
  const slide = swell ? MEDAL_TIMES.swell : Math.round(Math.min(1050, 520 + 900 * way));
  const ease = swell ? RUSH : SLIDE, stop = swell ? Math.max(from, goal) : to;
  const when = (x: number) => (stop - from < 1e-6 ? 0 : Math.round(slide * whenAt(ease, Math.max(0, Math.min(1, (x - from) / (stop - from))))));
  const passes = won.map((m) => ({ medal: m.medal, at: when(m.x), last: m.medal === now }));
  const lands = swell ? slide : (passes.at(-1)?.at ?? slide);
  if (swell) passes.at(-1)!.at = lands;
  const steps: MedalStep[] = [{ from, to: stop, ms: slide, ease }];
  if (swell) steps.push({ from: stop, to: stop, ms: MEDAL_TIMES.hold, ease: SLIDE }, { from: stop, to, ms: 260, ease: ROLL_OUT });
  const hit = lands + MEDAL_TIMES.hit[has - 1];
  return { ...base, steps, passes, hit, numbers: hit + MEDAL_TIMES.numbers, swell };
}

// ---------------------------------------------------------------------------------------------
// The words

/** "14.100", "1:24.330": a time without its empty minutes; also what is left ("1.283"). */
export function shortTime(ms: number): string {
  const v = Math.max(0, Math.round(ms));
  const m = Math.floor(v / 60_000), s = Math.floor((v % 60_000) / 1000), f = String(v % 1000).padStart(3, "0");
  const h = Math.floor(m / 60);
  if (h) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s).padStart(2, "0")}.${f}`;
  return m ? `${m}:${String(s).padStart(2, "0")}.${f}` : `${s}.${f}`;
}

/** The line under the medal's name, in pieces: `at` is set in bold, `left` counts down with the dot. */
export interface MedalLine {
  before: string;
  at: string;
  after: string;
  left: string;
  end: string;
}
const line = (before: string, at = "", after = "", left = "", end = ""): MedalLine => ({ before, at, after, left, end });
export const lineText = (l: MedalLine): string => l.before + l.at + l.after + l.left + l.end;

/** The next one up, when there is no time of yours to say how far it is. */
export function aimLine(m: Medal | null, t: MedalTimes): MedalLine | null {
  const next = nextMedal(m, t);
  return next && line(`${MEDAL_LOOK[next.medal].label} at `, shortTime(next.ms));
}

/** What to go for next, for a run in `ms` with the medal `m`. `held`: your best is the record (and this run isn't better). */
export function medalLine(m: Medal | null, ms: number, t: MedalTimes, o: { record: number | null; held?: boolean }): MedalLine {
  const next = nextMedal(m, t);
  if (next) return line(`${MEDAL_LOOK[next.medal].label} at `, shortTime(next.ms), ", ", shortTime(ms - next.ms), " to go");
  if (o.record === null) return line("The highest medal on this map");
  if (o.held) return line("Your record is ", shortTime(o.record));
  return ms < o.record ? line("Record ", shortTime(o.record), ", ", shortTime(o.record - ms), " faster") : line("Record ", shortTime(o.record), ", ", shortTime(ms - o.record), " to go");
}
