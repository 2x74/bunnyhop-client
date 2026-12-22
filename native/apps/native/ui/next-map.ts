// The finish card's two ways on (web next-map-mode.ts): the restart key goes again, Enter goes to the next map. The game
// draws the rows and takes the key (src/hud_result.hpp); this decides whether there's a next map to offer, and which.
// Nothing is asked of the server at a finish: the map list is read while you play, and who is just ahead of you is said
// only when a board that was already read shows it.
import { behindOf, type Behind } from "../../web/src/board-place";
import type { MapSummary } from "../../web/src/api";
import { offersNextMap, type FinishKind } from "../../web/src/next-maps";
import { boardsInHand } from "../../web/src/shared-reads";
import { tierColor, tierLabel } from "../../web/src/tiers";
import { formatTime } from "../../web/src/timer";
import { pickNextMaps, type TileMap } from "../../web/src/ui/map-tile";
import { clipUtf8 } from "./run-earned";

/** The map list waits this long after the map opens, so it never competes with the first seconds of play. */
const READ_AFTER_MS = 5000;

export interface NextMapMessage {
  type: "runNext";
  generation: number;
  /** Empty: only "Go again". */
  map: string;
  tier: string;
  tierColor: string;
  detail: string;
  behind: string;
}
type Index = Parameters<typeof pickNextMaps>[0];
export interface NextMapDependencies {
  send(message: NextMapMessage): void;
  index(): Promise<Index>;
  online(style: string): Promise<Map<string, MapSummary> | null>;
  /** What kind of finish this is; the result offers a next map only after a run that counts, on your own. */
  kind(run: Finish): FinishKind;
  /** Whether a key already does something in the game. */
  bound(code: string): boolean;
  open(map: string): void;
  after?(ms: number, run: () => void): void;
}
export interface Finish {
  generation: number;
  map: string;
  style: string;
  track: number;
  time: number | null;
}

/** The game's finish event of a run that goes to the server (run_session.cpp finish_event), or null. */
export function finishOf(value: unknown): Finish | null {
  const event = value as Record<string, unknown> | null;
  if (!event || event.type !== "finish" || !Number.isSafeInteger(event.generation)) return null;
  if (typeof event.map !== "string" || typeof event.style !== "string") return null;
  const time = typeof event.timeMs === "number" && Number.isFinite(event.timeMs) ? event.timeMs / 1000 : null;
  return {
    generation: Number(event.generation),
    map: event.map,
    style: event.style,
    track: Number(event.track) || 0,
    time,
  };
}

const behindText = (behind: Behind | null): string =>
  behind ? clipUtf8(`${behind.gap.toFixed(3)} s behind ${behind.name}, #${behind.rank}`, 111) : "";

export class NativeNextMap {
  private known: { style: string; index: Index; online: Map<string, MapSummary> | null } | null = null;
  private reading: { style: string; done: Promise<void> } | null = null;
  private offered: { generation: number; map: string } | null = null;
  constructor(private readonly deps: NextMapDependencies) {}

  /** A map opened: its next maps are read a little later. */
  opened(style: string): void {
    this.offered = null;
    (this.deps.after ?? ((ms, run) => void setTimeout(run, ms)))(READ_AFTER_MS, () => void this.read(style));
  }

  private read(style: string): Promise<void> {
    if (this.known?.style === style) return Promise.resolve();
    if (this.reading?.style === style) return this.reading.done;
    const done = Promise.all([this.deps.index(), this.deps.online(style)])
      .then(([index, online]) => {
        this.known = { style, index, online };
      })
      .catch(() => {})
      .finally(() => {
        if (this.reading?.done === done) this.reading = null;
      });
    this.reading = { style, done };
    return done;
  }

  async finished(run: Finish): Promise<void> {
    this.offered = null;
    if (!offersNextMap(this.deps.kind(run))) return;
    const behind = run.time === null ? null : this.behind(run, run.time);
    this.offer(run, behind);
    if (this.known?.style === run.style) return;
    // The list wasn't read yet (a very quick finish): the next map joins the card when it is. The game ignores it once
    // another attempt is on.
    await this.read(run.style);
    if (this.known?.style === run.style) this.offer(run, behind);
  }

  private behind(run: Finish, time: number): Behind | null {
    for (const board of boardsInHand(run.map, run.style, run.track)) {
      // Only for a best: a slower run than your own entry is behind more people than the board says.
      if (board.me && board.me.time < time) return null;
      const found = behindOf(board, time);
      if (found) return found;
    }
    return null;
  }

  private offer(run: Finish, behind: Behind | null): void {
    // Enter bound to something else (a CS config's messagemode, a buy bind) keeps doing that.
    const known = this.known?.style === run.style && !this.deps.bound("Enter") ? this.known : null;
    const next: TileMap | null = known
      ? (pickNextMaps(known.index, known.online, 1, { skip: run.map, cleared: run.track === 0 ? [run.map] : [] })
          .maps[0] ?? null)
      : null;
    this.offered = next ? { generation: run.generation, map: next.name } : null;
    this.deps.send({
      type: "runNext",
      generation: run.generation,
      map: next?.name ?? "",
      tier: next ? tierLabel(next.tier) : "",
      tierColor: next ? tierColor(next.tier) : "",
      detail: next ? (next.record === null ? "Next map" : `Next map, record ${formatTime(next.record)}`) : "",
      behind: behindText(behind),
    });
  }

  /** Enter was pressed on the result. */
  go(): void {
    const map = this.offered?.map;
    this.offered = null;
    if (map) this.deps.open(map);
  }
}
