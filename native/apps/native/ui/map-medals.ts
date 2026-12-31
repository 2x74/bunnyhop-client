// The map's medal times in the style being played and the medal you hold there, for the finish card: the game shows a new
// medal at the finish, before the server has seen the run (src/hud_result.hpp KnownMedals). The times come with the maps
// list the menu reads anyway. Main course only, and only in styles that have medals.
import type { BoardContext } from "./hud-leaderboard";

/** Bronze first, as the game counts them. */
export const MEDALS = ["bronze", "silver", "gold", "diamond"] as const;
export type Medal = (typeof MEDALS)[number];
/** Milliseconds, Bronze first; null: the map has no such medal. */
export type MedalTimes = readonly (number | null)[];

const STYLES_WITHOUT: readonly string[] = ["segmented", "slowmo", "tas"];

export interface MapMedalsMessage {
  type: "mapMedals";
  map: string;
  style: string;
  /** Null: no medals here, or not known. */
  times: MedalTimes | null;
  mine: Medal | null;
}
/** A verdict's own reading, as the finish card takes it (src/hud_result.hpp read_medal). */
export interface VerdictMedal {
  bronze: number;
  silver: number;
  gold: number;
  diamond?: number;
  before: Medal | null;
  now: Medal | null;
}

const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const medalOf = (value: unknown): Medal | null => MEDALS.find((medal) => medal === value) ?? null;
const better = (a: Medal | null, b: Medal | null): Medal | null =>
  (a ? MEDALS.indexOf(a) : -1) > (b ? MEDALS.indexOf(b) : -1) ? a : b;

/** `medals` of a map in GET /maps: [diamond | null, gold, silver, bronze]. */
export function medalTimesOf(map: unknown): MedalTimes | null {
  const sent = (map as { medals?: unknown } | null | undefined)?.medals;
  if (!Array.isArray(sent) || sent.length !== MEDALS.length) return null;
  const [diamond, ...rest] = sent as unknown[];
  if (!rest.every(isTime)) return null;
  return [...rest.reverse(), isTime(diamond) ? diamond : null] as MedalTimes;
}

/** `medal` of a verdict: {times, before, now}. */
export function verdictMedal(result: unknown): VerdictMedal | null {
  const sent = (result as { medal?: unknown } | null)?.medal as Record<string, unknown> | null | undefined;
  const times = sent?.times as Record<string, unknown> | null | undefined;
  if (!sent || !times) return null;
  const { bronze, silver, gold, diamond } = times;
  if (!isTime(bronze) || !isTime(silver) || !isTime(gold)) return null;
  const medal = { bronze, silver, gold, before: medalOf(sent.before), now: medalOf(sent.now) };
  return isTime(diamond) ? { ...medal, diamond } : medal;
}

/** The best medal a time is good for. */
function medalFor(ms: number, times: MedalTimes): Medal | null {
  for (let i = MEDALS.length - 1; i >= 0; i--) {
    const limit = times[i];
    if (limit !== null && ms <= limit) return MEDALS[i];
  }
  return null;
}

export interface MapMedalsDependencies {
  /** The map as the maps list has it in that style. */
  map(map: string, style: string): Promise<unknown>;
  /** Your best time there in seconds, with the medal the server says it has. */
  best(map: string, style: string): { time: number; medal?: unknown } | null;
  send(message: MapMedalsMessage): void;
}

export class NativeMapMedals {
  private board: { map: string; style: string } | null = null;
  private times: MedalTimes | null = null;
  /** The best medal seen here since the map opened: one that was earned stays when a map's times are set again. */
  private held: Medal | null = null;
  private last = "";

  constructor(private readonly deps: MapMedalsDependencies) {}

  /** The board on screen; null: no map, or one without a leaderboard. */
  update(context: BoardContext | null): void {
    const { map, style, track } = context ?? { map: "", style: "", track: 0 };
    const board = map && !track && !STYLES_WITHOUT.includes(style) ? { map, style } : null;
    if (board?.map === this.board?.map && board?.style === this.board?.style) return;
    this.board = board;
    this.times = null;
    this.held = null;
    if (board) void this.read(board);
  }

  /** Your best times changed: another account, or a run of yours. */
  refresh(): void {
    this.tell();
  }

  /** The server set the times again, or knew them first. */
  verdict(run: { map: string; style: string; track: number } | null, medal: VerdictMedal | null): void {
    if (!medal || !run || run.track || run.map !== this.board?.map || run.style !== this.board.style) return;
    this.times = [medal.bronze, medal.silver, medal.gold, medal.diamond ?? null];
    this.held = better(this.held, medal.now);
    this.tell();
  }

  private async read(board: { map: string; style: string }): Promise<void> {
    const times = medalTimesOf(await this.deps.map(board.map, board.style).catch(() => null));
    // Another map was opened, or a verdict was faster.
    if (this.board !== board || this.times) return;
    this.times = times;
    this.tell();
  }

  private tell(): void {
    if (!this.board || !this.times) return;
    const { map, style } = this.board;
    const best = this.deps.best(map, style);
    const own = best ? better(medalOf(best.medal), medalFor(Math.round(best.time * 1000), this.times)) : null;
    const message = { type: "mapMedals" as const, map, style, times: this.times, mine: better(this.held, own) };
    const text = JSON.stringify(message);
    if (text === this.last) return;
    this.last = text;
    this.deps.send(message);
  }
}
