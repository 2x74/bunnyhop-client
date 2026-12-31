// The website's styles (web styles.ts) with what this client can play. TAS is built with the website's tools (stop time,
// step, rewind, a strafer), which the native game doesn't have: like Mobile it is read here, never picked. Boards,
// records, replays and players in every style come from the website's own lists.
import * as web from "../../web/src/styles";
import type { StyleDef, StyleId } from "../../web/src/styles";

export * from "../../web/src/styles";

/** The styles the C++ client never runs (room_styles.hpp `playable`, native-bridge styles.rs READ_ONLY_IDS). */
export const READ_ONLY_STYLES: readonly StyleId[] = ["mobile", "tas"];

export const playableStyles = (touch: boolean): readonly StyleDef[] =>
  web.playableStyles(touch).filter((style) => style.id !== "tas");

export function styleDeviceProblem(id: string, touch: boolean): string | null {
  if (id === "tas") return "TAS is played on bunnyhop.lol. Its boards and replays are here for everyone.";
  return web.styleDeviceProblem(id, touch);
}

export function nextStyle(id: string, dir = 1): StyleId {
  const list = playableStyles(false);
  const at = list.findIndex((style) => style.id === id);
  const next = at < 0 ? 0 : (at + dir + list.length) % list.length;
  return list[next].id;
}
