// Menu events use the host mixer, sharing the same buses and custom sound pack.
import { send, state } from "./bridge";
import { SFX, type SetPart, type SfxId, type SoundSet } from "../../web/src/audio/catalog";
export type { SfxId };
import { setNotifySound } from "../../web/src/notify";
import { prefs } from "../../web/src/ui/settings";
import { installUiSounds, SWITCH_OFF, SWITCH_ON } from "./ui-sounds";
import type { AnnouncerEvent, AnnouncerLine } from "./audio-settings";
import type { MusicEntry } from "../../web/src/audio/assets";
export const UI_CUES = [
  "ui_hover",
  "ui_press",
  "ui_click",
  "ui_confirm",
  "ui_back",
  "ui_card",
  "ui_switch",
  "ui_open",
  "ui_close",
  "ui_error",
  "map_open",
] as const;
/** A cue within what the host takes. It plays it from the sound set in use (sound_sets.hpp). */
export function hostCue(id: string, gain: number, rate: number): { id: string; gain: number; rate: number } {
  return { id, gain: Math.max(0, Math.min(1, gain)), rate: Math.max(0.25, Math.min(4, rate)) };
}
function sendCue(id: string, gain: number, rate: number): void {
  send({ type: "audioCue", ...hostCue(id, gain, rate) });
}
let installed = false;
export function uiSound(id: unknown, gain = 1, rate = 1): void {
  if (
    typeof id !== "string" ||
    !UI_CUES.includes(id as (typeof UI_CUES)[number]) ||
    !Number.isFinite(gain) ||
    !Number.isFinite(rate)
  )
    return;
  sendCue(id, gain, rate);
}
/** The website's key sound and perfect jump sound players (audio/keysounds.ts): the host plays them at their own volumes. */
const feedbackPlayer = {
  play(id: string, rate = 1): void {
    if (!Number.isFinite(rate)) return;
    send({ type: "audioCue", id, gain: 1, rate: Math.max(0.25, Math.min(4, rate)) });
  },
};
export const keySounds = feedbackPlayer;
export const perfectSounds = feedbackPlayer;
export function sfx(id: unknown, gain = 1, rate = 1): void {
  if (typeof id !== "string" || !Object.hasOwn(SFX, id) || !Number.isFinite(gain) || !Number.isFinite(rate)) return;
  sendCue(id, gain, rate);
}
export function announce(
  event: AnnouncerEvent,
  id?: string,
  remote = false,
  preview: AnnouncerLine | false = false,
): void {
  send({ type: "announce", event, ...(id ? { id } : {}), remote, ...(preview ? { preview } : {}) });
}
export function toggleSound(on: boolean): void {
  uiSound("ui_switch", 1, on ? SWITCH_ON : SWITCH_OFF);
}
export function rankGroupImproved(uid: string, index: number): boolean {
  try {
    const key = `bunnyhop:audio-rank-group:${uid}`,
      prev = localStorage.getItem(key);
    localStorage.setItem(key, String(index));
    return prev !== null && index >= 0 && index < Number(prev);
  } catch {
    return false;
  }
}
export function uiOpen(): void {
  uiSound("ui_open");
}
export function uiClose(): void {
  uiSound("ui_close");
}
export function installNativeUiAudio(): void {
  if (installed) return;
  installed = true;
  setNotifySound(sfx);
  installUiSounds(uiSound);
}

// What the website's Settings → Audio reads from its audio engine; the host plays everything here.
export const engine = {
  unlocked: true,
  loaded: Promise.resolve(),
  get sounds(): Record<SetPart, SoundSet> {
    const { moves, sounds } = prefs.get().audio;
    return { moves: moves === "new" ? "new" : "old", rest: sounds === "old" ? "old" : "new" };
  },
};
const SPEED_NOTES_FROM = 400;
/** Semitones over the first note, one per 100 u/s (web audio/index.ts SPEED_STEPS). */
const SPEED_STEPS = [0, 2, 4, 7, 9, 12, 14, 16];
/** Previews in the website's Audio section. In a run the host plays these (run_cues.hpp). */
export const runSounds = {
  split(delta: number | null): void {
    sfx(delta === null ? "split" : delta <= 0 ? "split_ahead" : "split_behind");
  },
  speed(speed: number): void {
    const semitones = SPEED_STEPS[Math.round((speed - SPEED_NOTES_FROM) / 100)];
    if (semitones !== undefined) sfx("speed_up", 1, 2 ** (semitones / 12));
  },
};
export const classic = {
  get available(): boolean {
    return !!state.audio && !state.audio.error;
  },
};
export const music = {
  get current(): MusicEntry | null {
    const now = state.music;
    if (!now?.title) return null;
    return { id: now.id, title: now.title, role: now.role === "game" ? "game" : "menu", duration: 0, credit: "" };
  },
};
export function nextTrack(): void {
  send({ type: "music", action: "next" });
}
/** The host ships the voice samples. */
export function announcerAvailable(_line: AnnouncerLine): boolean {
  return true;
}
