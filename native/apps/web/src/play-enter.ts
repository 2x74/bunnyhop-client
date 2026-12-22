// One click into the game takes the mouse and, with "Fullscreen when playing" on, the whole screen. The order matters:
// entering fullscreen uses up the click, and since Chromium 156 and Firefox 162 a page's first pointer lock is refused
// without one ("A user gesture is required"). Asking for fullscreen first made the first click on every map end on
// "Click to resume". So: the mouse first, which leaves the click alone, and fullscreen once the lock is granted (not
// beside it: where raw input isn't supported, Linux, the plain second request needs the click too).
// Safari keeps fullscreen first, as before: its lock doesn't depend on what fullscreen used up, and the new order isn't
// tested there. DOM-free (test/play-enter.test.ts).

export interface EnterOptions {
  /** Safari's order (see the header). */
  fullscreenFirst: boolean;
  /** Takes the pointer lock; false: refused. */
  lock: () => Promise<boolean>;
  /** The page holds the lock right now (not input.locked: that follows pointerlockchange, which comes after the answer). */
  locked: () => boolean;
  /** Goes fullscreen if the player wants it and the click is still good; refused, the game goes on in the window. */
  fullscreen: () => void;
}

/** Into the game. False: the browser refused the mouse. */
export async function enterPlay(o: EnterOptions): Promise<boolean> {
  if (o.fullscreenFirst) o.fullscreen();
  if (!(await o.lock())) return false;
  // (Esc can beat the grant: no fullscreen over a pause.)
  if (!o.fullscreenFirst && o.locked()) o.fullscreen();
  return true;
}

/** WebKit's own browsers (Chromium's user agents name Safari too). */
export const isSafari = (ua: string): boolean => /\bSafari\//.test(ua) && !/\b(Chrom(e|ium)|Edg|OPR|Firefox)\//.test(ua);
