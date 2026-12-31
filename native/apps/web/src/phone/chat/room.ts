// What the phone's chat, player list and spectate bar ask of a room (net/mp.ts makes it), and what it tells them.

import type { NameLook } from "../../creators";
import type { ScoreHead, ScoreRow } from "../../net/hud";

/** Whom you watch. `waiting`: nothing from them yet. */
export interface Watching {
  slot: number;
  name: string;
  color: string;
  look?: NameLook;
  waiting: boolean;
  talking: boolean;
  /** From behind them, not through their eyes. */
  behind: boolean;
}

export interface PhoneRoom {
  rows(): ScoreRow[];
  head(): ScoreHead;
  /** The other players' names. */
  others(): string[];
  /** The maps this room can play, for !nominate. */
  maps(): { name: string; note?: string }[];
  watch(slot: number): void;
  next(dir: 1 | -1): void;
  stopWatching(): void;
  /** Through their eyes, or from behind. */
  camera(): void;
  race(slot: number): void;
  on: {
    watching(w: Watching | null): void;
    /** The scoreboard was asked for (the pause menu, !scores). */
    players(): void;
  } | null;
}
