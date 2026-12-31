// Out of one map and into another, from a button over the game (the tutorial's Skip, the welcome screen's Play): the
// tap is the "play", so the map starts as it shows (phone/start.ts).

import { openMap } from "../menu";
import { getPB } from "../pb";
import { allowLeave } from "../play-lock";
import { PHONE_MAPS, PHONE_STYLE } from "../touch/mode";
import { nextPick } from "./logic";
import { askStart } from "./start";

/** The easy map to go to: the first phone pick you have no time on. */
export const easyMap = (): string => nextPick(PHONE_MAPS, null, (n) => !!getPB(n, PHONE_STYLE)) ?? PHONE_MAPS[0];

export function leaveTo(map: string): void {
  allowLeave();
  askStart(map);
  openMap(map);
}
