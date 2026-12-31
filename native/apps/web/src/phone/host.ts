// What the phone menus ask of the menu shell (menu.ts builds it): where the player is, and the ways on. The screens in
// this folder never import the shell.

import type { MenuActions } from "../menu";
import type { RoomActions } from "../net/presence";
import type { PhonePlace } from "./logic";

/** A screen the phone menus don't rework: it opens as it is on a computer. */
export type OtherScreen = "settings" | "gauntlets" | "stats" | "support";

/** The pause menu's panels: who is in the room (in one), this map's times, the touch controls. */
export type PausePanel = "players" | "board" | "controls" | "view" | "sound";

export interface PhoneHost {
  /** A map is loaded (the pause menu); else the main menu. */
  inGame: boolean;
  /** The game has been entered once on this map: Resume, not Play. */
  started: boolean;
  /** The running map's actions (menu.ts MenuActions); null outside a map. */
  actions: MenuActions | null;
  /** The running map's tier; undefined: not looked up yet. */
  tier: number | null | undefined;
  /** The room the player is in (net/presence.ts); null when playing alone. */
  room: RoomActions | null;
  /** The place on show (the front screen or a section), and the map whose sheet is open on Maps. The shell keeps both across redraws. */
  tab: PhonePlace;
  focus: string | null;
  /** Goes to a place (and, on Maps, opens a map's sheet): the menu is drawn again on it. */
  setTab(tab: PhonePlace, focus?: string | null): void;
  /** The pause menu's panel. */
  pauseTab: PausePanel;
  setPauseTab(tab: PausePanel): void;
  /** Loads a map (asks first when it would end a long run). */
  pick(map: string): void;
  resume(): void;
  /** Restarts the run, on a track when given, and goes back into the game. */
  restart(track?: number): void;
  /** To the main menu, out of the map. */
  leave(): void;
  /** Out of the room: you keep playing this map alone. */
  leaveRoom(): void;
  /** The map list over the pause menu. */
  maps(): void;
  /** The room list over the pause menu. */
  rooms(): void;
  open(screen: OtherScreen): void;
  /** One screen back (the map list opened over the pause menu). */
  back(): void;
  profile(id: string): void;
  loadout(): void;
}
