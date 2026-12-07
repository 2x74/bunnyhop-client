// The year recap (v0.0.46): a player's year in numbers, as a page (/recap, /recap/<player>: ui/recap.ts), a card
// (apps/api src/og/cards.ts recapCard) and a Discord command (/recap). The numbers come from the server
// (apps/api src/recap.ts); this module is what both sides share: the dates, the shape, and the words, so the card, the
// page and the Discord fallback say the same thing.
//
// The game opened on 2026-10-04, so the 2026 recap covers 89 days, not a year, and says so ("The first 74 days",
// "here since day 3"): a season is counted in days from the first day there was a game.

import { formatTime } from "./timer";
import { styleLabel } from "./styles";
import { trackName } from "./zones";

/** The first day anyone could play (UTC; version.ts 0.0.1). */
export const LAUNCH_DAY = "2026-10-04";
export const FIRST_RECAP_YEAR = 2026;
/** When a year's recap is offered (the home line, the profile row): December 15 to January 15, UTC, inclusive. "MM-DD". */
export const RECAP_WINDOW = { from: "12-15", to: "01-15" } as const;
/** Finished runs in the year a recap needs. Under it there is nothing to say yet, for a guest or anyone else. */
export const RECAP_MIN_RUNS = 5;

export const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const md = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};

/** The year whose recap is offered at `ms` (January 1 to 15 still offers the year before), or null outside the window. */
export function recapOfferedYear(ms: number): number | null {
  const y = new Date(ms).getUTCFullYear();
  const day = md(ms);
  const year = day >= RECAP_WINDOW.from ? y : day <= RECAP_WINDOW.to ? y - 1 : null;
  return year !== null && year >= FIRST_RECAP_YEAR ? year : null;
}

/** Whether the home line and the profile row show at `ms`. */
export const recapOffered = (ms: number): boolean => recapOfferedYear(ms) !== null;

/**
 * The year a recap link shows at `ms`, in the window or not (a shared link keeps working): the newest year whose
 * recap has opened (its December 15), never one before the first.
 */
export function recapYearAt(ms: number): number {
  const y = new Date(ms).getUTCFullYear();
  return Math.max(FIRST_RECAP_YEAR, ms >= Date.UTC(y, 11, 15) ? y : y - 1);
}

export interface RecapSeason {
  year: number;
  /** UTC midnight of the season's first day: January 1, or the launch day in the launch year. */
  start: number;
  /** UTC midnight of the next January 1 (exclusive). */
  end: number;
  days: number;
  /** The launch year: the season is shorter than a year, and the recap counts in days from the launch. */
  first: boolean;
}

export function recapSeason(year: number): RecapSeason {
  const jan = Date.UTC(year, 0, 1);
  const start = Math.max(jan, Date.parse(`${LAUNCH_DAY}T00:00:00Z`));
  const end = Date.UTC(year + 1, 0, 1);
  return { year, start, end, days: Math.round((end - start) / DAY_MS), first: start > jan };
}

/** How many of the season's days have begun at `now` (today counts), 0 before it and all of them after it. */
export function seasonDaysSoFar(s: RecapSeason, now: number): number {
  return Math.min(s.days, Math.max(0, Math.floor((now - s.start) / DAY_MS) + 1));
}

/** Where each month begins on a season's strip: the day offset from the season's first day and the month's name. */
export function seasonMonths(s: RecapSeason): { at: number; label: string }[] {
  const out: { at: number; label: string }[] = [];
  const first = new Date(s.start);
  for (let m = first.getUTCMonth(); m < 12; m++) {
    const at = Math.max(0, Math.round((Date.UTC(s.year, m, 1) - s.start) / DAY_MS));
    out.push({ at, label: MONTHS[m] });
  }
  return out;
}

/** A player's year (apps/api src/recap.ts computeRecap). Everything in it is something their profile already shows. */
export interface Recap {
  year: number;
  seasonDays: number;
  /** Days of the season that had begun when this was counted; `activity` has one entry for each. */
  daysSoFar: number;
  /** Runs finished on each day of the season so far, oldest first (UTC days). */
  activity: number[];
  /** The season day (1 = its first day) and the date ("2026-10-06") of the first finished run. */
  firstDay: number;
  firstRun: string;
  /** Verified finishes, every style and track; their jumps and their time on the timer. */
  runs: number;
  jumps: number;
  timerSeconds: number;
  /** Time played, as the profile card shows it (0 when the player has none recorded). */
  playtimeSeconds: number;
  /** Maps finished (main track, the styles that count for progression: the profile's number) of the catalogue's. */
  maps: number;
  catalogue: number;
  /** Days with a finished run, and the one with the most. */
  daysPlayed: number;
  busiest: { date: string; runs: number };
  topMap: { map: string; tier: number | null; runs: number } | null;
  /** The style with the most runs; only for a player who ran more than one. */
  topStyle: { style: string; runs: number } | null;
  hardest: { tier: number; map: string } | null;
  /** The board where the best time is furthest under the first finish (seconds). */
  improvement: { map: string; style: string; track: number; from: number; to: number } | null;
  longest: { map: string; time: number } | null;
  /** Held now. */
  wrs: number;
  top10s: number;
  best: { rank: number; players: number; map: string; style: string; track: number } | null;
  rank: { rank: number | null; ranked: number; group: string; color: string };
  level: number;
  /** The Daily Challenge: days with a time on the board, the best place, the podiums. Null: never played one. */
  daily: { days: number; best: number | null; gold: number; silver: number; bronze: number } | null;
  /** Badges (achievements) earned in the year. */
  badges: number;
}

const n = (v: number) => Math.round(v).toLocaleString("en-US");

/** "42m", "6.4h", "31h": the profile card's "played". */
export function recapHours(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${(seconds / 3600).toFixed(seconds < 36_000 ? 1 : 0)}h`;
}

/** "31h 12m", "42m 10s": a duration read in full. */
export function recapDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  return m ? `${m}m ${s % 60}s` : `${s}s`;
}

/** "Oct 6" from "2026-10-06". */
export function recapDate(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]} ${d || 1}`;
}

/** Under the year in the launch year: how long there has been a game at all. Null in later years. */
export function recapSeasonLine(r: Pick<Recap, "year" | "daysSoFar">): string | null {
  return recapSeason(r.year).first ? `The first ${r.daysSoFar} days` : null;
}

/** "here since day one" / "here since day 48" in the launch year, else "here since Mar 3". */
export function recapSince(r: Pick<Recap, "year" | "firstDay" | "firstRun">): string {
  if (!recapSeason(r.year).first) return `here since ${recapDate(r.firstRun)}`;
  return r.firstDay <= 1 ? "here since day one" : `here since day ${r.firstDay}`;
}

export interface RecapFact {
  id: string;
  value: string;
  label: string;
  /** A second, quieter value (the map an improvement was on, how many runs). */
  note?: string;
  /** Draw the value in this tier's colour. */
  tier?: number;
  /** A map the fact is about (the page links it). */
  map?: string;
}

const boardTags = (style: string, track: number) => [track ? trackName(track) : null, style !== "autohop" ? styleLabel(style) : null].filter(Boolean).join(", ");

/**
 * The six numbers at the top of the card and the page, most telling first. Every player has the first three and the
 * days; the record and the hardest clear are there when they have one, and the jumps and the level fill in when not.
 */
export function recapHeadFacts(r: Recap): RecapFact[] {
  const record: RecapFact | null = r.wrs > 0
    ? { id: "wrs", value: n(r.wrs), label: r.wrs === 1 ? "world record" : "world records" }
    : r.best
      ? { id: "best", value: `#${n(r.best.rank)}`, label: "best place", map: r.best.map }
      : null;
  const all: (RecapFact | null)[] = [
    { id: "runs", value: n(r.runs), label: r.runs === 1 ? "run finished" : "runs finished" },
    { id: "maps", value: n(r.maps), label: `of ${n(r.catalogue)} maps` },
    r.playtimeSeconds >= 60 ? { id: "played", value: recapHours(r.playtimeSeconds), label: "played" } : { id: "timer", value: recapHours(r.timerSeconds), label: "on the timer" },
    record,
    r.hardest ? { id: "hardest", value: `T${r.hardest.tier}`, label: "hardest clear", tier: r.hardest.tier, map: r.hardest.map } : null,
    { id: "days", value: n(r.daysPlayed), label: r.daysPlayed === 1 ? "day played" : "days played" },
    { id: "jumps", value: n(r.jumps), label: "jumps" },
    { id: "level", value: n(r.level), label: "level" },
  ];
  return all.filter((f): f is RecapFact => !!f).slice(0, 6);
}

/** The rest, for the page's list (and the Discord fallback): one line each, only what the player has. */
export function recapMoreFacts(r: Recap): RecapFact[] {
  const head = new Set(recapHeadFacts(r).map((f) => f.id));
  const rows: (RecapFact | null | false)[] = [
    r.topMap && { id: "top-map", label: "Most run map", value: r.topMap.map, note: `${n(r.topMap.runs)} runs`, map: r.topMap.map },
    r.topStyle && { id: "top-style", label: "Most run style", value: styleLabel(r.topStyle.style), note: `${n(r.topStyle.runs)} runs` },
    r.improvement && {
      id: "improvement",
      label: "Biggest improvement",
      value: `${formatTime(r.improvement.from)} to ${formatTime(r.improvement.to)}`,
      note: [r.improvement.map, boardTags(r.improvement.style, r.improvement.track)].filter(Boolean).join(", "),
      map: r.improvement.map,
    },
    r.hardest && { id: "hardest-map", label: "Hardest clear", value: `T${r.hardest.tier}`, note: r.hardest.map, tier: r.hardest.tier, map: r.hardest.map },
    r.best && !head.has("best") && {
      id: "best",
      label: "Best place",
      value: r.best.rank === 1 ? "#1" : `#${n(r.best.rank)} of ${n(r.best.players)}`,
      note: [r.best.map, boardTags(r.best.style, r.best.track)].filter(Boolean).join(", "),
      map: r.best.map,
    },
    r.top10s > 0 && { id: "top10s", label: "Top 10s", value: n(r.top10s) },
    r.rank.rank !== null && { id: "rank", label: "Rank", value: `#${n(r.rank.rank)} of ${n(r.rank.ranked)}`, note: r.rank.group },
    !head.has("level") && { id: "level", label: "Level", value: n(r.level) },
    r.longest && { id: "longest", label: "Longest run", value: formatTime(r.longest.time), note: r.longest.map, map: r.longest.map },
    { id: "busiest", label: "Busiest day", value: recapDate(r.busiest.date), note: `${n(r.busiest.runs)} runs` },
    { id: "first", label: "First run", value: recapDate(r.firstRun), note: recapSeason(r.year).first ? `day ${r.firstDay}` : undefined },
    { id: "timer", label: "Time on the timer", value: recapDuration(r.timerSeconds) },
    !head.has("jumps") && { id: "jumps", label: "Jumps", value: n(r.jumps) },
    r.daily && r.daily.days > 0 && { id: "daily", label: "Daily Challenges played", value: n(r.daily.days), note: r.daily.best ? `best place #${n(r.daily.best)}` : undefined },
    r.badges > 0 && { id: "badges", label: "Badges earned", value: n(r.badges) },
  ];
  return rows.filter((f): f is RecapFact => !!f);
}

/** The recap's ground and its type colours (style.css AIRTIME tokens: ink, cream, amber), for the card and the page. */
export const RECAP_INK = "#0c0c0f";
export const RECAP_CREAM = "#efe9dd";
export const RECAP_AMBER = "#ffb43c";

const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * The player's colour on the recap (the avatar's ring, the season strip): their bunny's colourway, lifted toward white
 * until it reads on the ink (4.5:1; Midnight and Borealis are nearly the ground's own colour). Anything else: cream.
 */
export function recapTint(hex: string | null | undefined): string {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return RECAP_CREAM;
  const c = hex.toLowerCase();
  const ground = lum(RECAP_INK);
  const mix = (t: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - t) + 255 * t).toString(16).padStart(2, "0")).join("");
  for (let t = 0; t < 1; t += 0.05) if ((lum(mix(t)) + 0.05) / (ground + 0.05) >= 4.5) return mix(t);
  return "#ffffff";
}

/** The share link of a player's recap. */
export const recapPath = (id: string) => `/recap/${encodeURIComponent(id)}`;
