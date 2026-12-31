// The menus a phone player sees (TOUCH_PLAY, touch/mode.ts): menu.ts loads this file on a phone and asks it for the
// main menu, the pause menu and the map list opened over a map. Everything else in the menu shell is as on a computer.

import { h } from "../ui/dom";
import { checkPhonesOn } from "./beta";
import type { PhoneHost } from "./host";
import { mapsPane } from "./maps";
import { onlinePane } from "./online";
import { pauseScreen } from "./pause";
import { ranksPane } from "./ranks";
import { sectionFrame, shellScreen } from "./shell";
import "./menus.css";

export type { PhoneHost, PausePanel } from "./host";
export type { PhonePlace } from "./logic";

checkPhonesOn();

/** A phone screen of the menu shell: the main menu ("home"), the pause menu, or the map list / ranks / room list over another screen. */
export type PhoneScreen = "home" | "pause" | "maps" | "ranks" | "servers";

export function phoneScreen(s: PhoneScreen, host: PhoneHost): HTMLElement {
  if (s === "home") return shellScreen(host);
  if (s === "pause") return pauseScreen(host);
  const back = () => host.back();
  const root = h("div.ph.ph-over");
  root.append(
    s === "maps"
      ? sectionFrame("Maps", back, (tools, sec) => mapsPane(host, { over: sec, tools }))
      : s === "ranks"
        ? sectionFrame("Ranks", back, (tools) => ranksPane(host, tools))
        : sectionFrame("Multiplayer", back, (tools) => onlinePane(host, tools)),
  );
  return root;
}
