// When the page isn't what you're looking at: the two "mute" switches of Settings → Audio → Volume.

import type { AudioPrefs } from "../ui/settings";

/** The game is silent for now: its tab is hidden (Mute in background), or another window is in front (Mute when another window is in front). */
export const awayMuted = (a: Pick<AudioPrefs, "muteInBackground" | "muteUnfocused">, hidden = document.hidden, focused = document.hasFocus?.() ?? true): boolean => (hidden && a.muteInBackground) || (!focused && a.muteUnfocused);
