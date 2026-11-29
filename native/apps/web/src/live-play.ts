// Is the game taking input right now: a map with the pointer locked to the game, or the chat's free cursor (the game
// keeps playing under it, free-cursor.ts)? Screens that capture the mouse and keys or draw into the game's canvas
// themselves (the input check, the benchmark) refuse to open over it, whichever way they are asked for: a key's bind,
// an alias, a config, the console or a button. Pausing first (Esc) is the way in. DOM-free.

let probe: () => boolean = () => false;

/** main.ts, once a map runs: whether play is live now. */
export function setLivePlay(f: () => boolean): void {
  probe = f;
}

/** The game is taking input now. */
export const livePlay = (): boolean => probe();

/** Why `what` can't open now (play is live), or null. */
export function refuseOverPlay(what: string): string | null {
  return probe() ? `${what} can't start while you're playing. Pause first (Esc), then open it from Settings or the console.` : null;
}
