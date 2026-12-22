// The site's font stack for text drawn on a canvas (name tags, the exported replay's HUD, cards) and for measuring. The
// same as --font-ui in style.css; the faces are in ui/fonts.css.

/** The HUD keeps the system face (--hud-font): its narrow figures hold the timer and the stats line tighter than Onest's.
 * What draws the HUD on a canvas (the exported replay, head to head's panels) uses this. */
export const HUD_FONT = `"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;

export const UI_FONT = `"Onest", "Onest Fallback", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;

/** Whether Onest has loaded; a canvas draws in the fallback until it has. (No fonts API: nothing to wait for.) */
export function uiFontReady(): boolean {
  if (typeof document === "undefined" || !document.fonts?.check) return true;
  return document.fonts.check('600 16px "Onest"');
}

let asked: Promise<void> | null = null;
/** Resolves once Onest is in, or can't be. */
export function uiFontLoaded(): Promise<void> {
  if (uiFontReady()) return Promise.resolve();
  asked ??= document.fonts.load('600 16px "Onest"', "Aa").then(
    () => {},
    () => {},
  );
  return asked;
}
