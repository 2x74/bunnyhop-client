// How loud the music is as one number, over the three settings that can silence it. DOM-free (test/phone-sound.test.ts).

import type { Prefs } from "../ui/settings";

/** Music is on and can be heard (the now-playing control shows only then). */
export function musicAudible(p: Prefs): boolean {
  const a = p.audio;
  return a.musicMode !== "off" && !a.muted && !a.mute.music && p.volume > 0 && a.music > 0;
}

/** What the Music slider shows: nothing to hear is zero, whichever setting says so. */
export const musicLevel = (p: Prefs): number => (p.audio.mute.music || p.audio.musicMode === "off" ? 0 : p.audio.music);

/** The Music slider. Anything over zero plays: it also undoes a mute and "Play music: Off", which a phone doesn't show. */
export function setMusicLevel(p: Prefs, v: number): void {
  p.audio.music = v;
  p.audio.mute.music = false;
  if (v > 0 && p.audio.musicMode === "off") p.audio.musicMode = "always";
}

/** Music off keeps its level for when it comes back; on from a slider at zero starts at the usual level. */
export function toggleMusic(p: Prefs, usual: number): void {
  if (musicAudible(p)) return void (p.audio.mute.music = true);
  setMusicLevel(p, p.audio.music || usual);
  p.audio.muted = false;
  if (!p.volume) p.volume = 1;
}
