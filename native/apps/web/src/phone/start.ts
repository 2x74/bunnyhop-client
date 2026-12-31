// A map picked with a tap in the phone menus starts as soon as it has loaded: the tap was the "play", and the game's
// stand-in for pointer lock (touch/lock.ts) needs no second one. The pick is noted here (it may be followed by a page
// load) and main.ts takes it once the map shows. A map opened any other way (a link, a reload) waits on its Play button.

const KEY = "bunnyhop:phone-start";

/** The phone menus, as a map is picked. */
export function askStart(map: string): void {
  try {
    sessionStorage.setItem(KEY, map);
  } catch {
    /* storage blocked: the map shows its Play button */
  }
}

/** main.ts, once the map has loaded: true when this is the map a tap asked for. Asked once. */
export function takeStart(map: string): boolean {
  try {
    const asked = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return asked === map;
  } catch {
    return false;
  }
}
