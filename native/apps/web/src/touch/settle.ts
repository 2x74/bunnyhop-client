// Turning a phone, or unfolding one, fires several resizes through sizes no pose has. These run once, when the last is in.

/** Screens at least this tall held sideways are a tablet's or an unfolded phone's: no notch to play under. CSS px. */
const LARGE = 500;

export const largeScreen = (w: number, h: number): boolean => Math.min(w, h) > LARGE;

/** `f`, `ms` after the last of a burst of calls. */
export function settled(f: () => void, ms = 150): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(f, ms);
  };
}

/** The page's viewport tag. `playing`: under the notch, except on a large screen, where Safari's own bar is on top instead. */
export function viewportTag(playing: boolean, w: number, h: number): string {
  return `width=device-width, initial-scale=1.0${playing ? `, maximum-scale=1.0${largeScreen(w, h) ? "" : ", viewport-fit=cover"}` : ""}`;
}

/**
 * The home screen version turned back sideways and still short of the screen's shorter side: iOS can go on holding the
 * upright status bar's room, a black bar over the game. Setting the viewport tag anew makes it measure again. (Where the
 * bar is really there, as on an iPad, nothing changes.)
 */
export const heldInset = (standalone: boolean, w: number, h: number, screenW: number, screenH: number): boolean => standalone && w > h && h < Math.min(screenW, screenH) - 1;
