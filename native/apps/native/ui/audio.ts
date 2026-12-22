// Menu events use the host mixer, sharing the same buses and custom sound pack.
import { send, state } from "./bridge";
import { SFX, STAND_INS, type SfxId, type SoundSet } from "../../web/src/audio/catalog";
export type { SfxId };
import { setNotifySound } from "../../web/src/notify";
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
/**
 * The host has the website's Old sound set (Settings → Audio → Game sounds): what that set plays for a cue it has no
 * file for.
 */
export function hostCue(id: string, gain: number, rate: number): { id: string; gain: number; rate: number } {
  const standIn = STAND_INS.old[id as SfxId];
  const level = gain * (standIn?.gain ?? 1);
  const pitch = rate * (standIn?.rate ?? 1);
  return {
    id: standIn?.id ?? id,
    gain: Math.max(0, Math.min(1, level)),
    rate: Math.max(0.25, Math.min(4, pitch)),
  };
}
function sendCue(id: string, gain: number, rate: number): void {
  send({ type: "audioCue", ...hostCue(id, gain, rate) });
}
let installed = false,
  lastHover: Element | null = null,
  lastAt = 0;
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
  uiSound("ui_switch", 0.8, on ? 1.12 : 0.88);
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
  document.addEventListener(
    "pointerover",
    (event) => {
      const el = (event.target as Element | null)?.closest?.("button,a[href],select,input[type=checkbox]") ?? null;
      if (el === lastHover) return;
      lastHover = el;
      const now = performance.now();
      if (!el || (el as HTMLButtonElement).disabled || now - lastAt < 45) return;
      lastAt = now;
      uiSound("ui_hover", 0.65);
    },
    { capture: true },
  );
  document.addEventListener(
    "pointerdown",
    (event) => {
      const el = (event.target as Element | null)?.closest?.("button,a[href]");
      if (el && !(el as HTMLButtonElement).disabled) uiSound("ui_press", 0.65);
    },
    { capture: true },
  );
  document.addEventListener(
    "click",
    (event) => {
      const el = (event.target as Element | null)?.closest?.("button,a[href]");
      if (!el || (el as HTMLButtonElement).disabled) return;
      uiSound(
        el.matches(".back,[aria-label^=Back],[aria-label^=Close]")
          ? "ui_back"
          : el.matches(".primary")
            ? "ui_confirm"
            : "ui_click",
        0.8,
      );
    },
    { capture: true },
  );
  document.addEventListener(
    "change",
    (event) => {
      const el = event.target;
      if (el instanceof HTMLInputElement && el.type === "checkbox") uiSound("ui_switch", 0.8, el.checked ? 1.12 : 0.88);
    },
    { capture: true },
  );
}

// What the website's Settings → Audio reads from its audio engine; the host plays everything here.
export const engine = { unlocked: true, loaded: Promise.resolve(), sounds: "old" as SoundSet };
/** Speed notes' preview in the website's Audio section. The row is left out here (settings-gates.ts). */
export const runSounds = {
  speed(_speed: number): void {},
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
