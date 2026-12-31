// Sound on a phone: one button that turns the music off and on (the front menu, the pause menu's head), and the three
// levels that matter there with the track's own controls (the pause menu's Sound, and Settings).

import { music } from "../audio";
import { musicAudible, musicLevel, setMusicLevel, toggleMusic } from "../audio/music-level";
import { trackName } from "../audio/now-playing";
import { prefs, type Prefs } from "../ui/settings";
import { range } from "../ui/controls";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";

/** Calls `paint` with the settings now and on every change, until `el` is thrown away. */
function follow(el: HTMLElement, paint: (el: HTMLElement, p: Prefs) => void): void {
  const ref = new WeakRef(el);
  const stop = prefs.watch((p) => {
    const e = ref.deref();
    if (e) paint(e, p);
    else queueMicrotask(() => stop());
  });
}

export function musicButton(): HTMLElement {
  const usual = prefs.atDefaults(() => prefs.get().audio.music) || 0.5;
  const el = h("button.ph-music", { type: "button", "data-sound": "none", onclick: () => prefs.update((p) => toggleMusic(p, usual)) });
  follow(el, (e, p) => {
    const on = musicAudible(p);
    if (e.dataset.on === String(on)) return;
    e.dataset.on = String(on);
    e.replaceChildren(icon(on ? "music" : "musicOff", { size: "1.35rem" }));
    e.setAttribute("aria-label", on ? "Turn music off" : "Turn music on");
  });
  return el;
}

const pct = { min: 0, max: 1, step: 0.05, scale: 100, unit: "%" };

/** Music, Effects, Volume. The music button beside them changes the first: it is drawn again when it does. */
export function soundRows(): HTMLElement {
  const P = () => prefs.get();
  const up = (fn: (p: Prefs) => void) => prefs.update(fn);
  const root = h("div.ph-sound");
  let shown = NaN;
  const draw = () => {
    shown = musicLevel(P());
    root.replaceChildren(
      range("Music", () => musicLevel(P()), (v) => up((p) => ((shown = v), setMusicLevel(p, v))), pct),
      range("Effects", () => (P().audio.mute.sfx ? 0 : P().audio.sfx), (v) => up((p) => ((p.audio.sfx = v), (p.audio.mute.sfx = false))), pct),
      range("Volume", () => (P().audio.muted ? 0 : P().volume), (v) => up((p) => ((p.volume = v), (p.audio.muted = false))), pct),
    );
  };
  draw();
  follow(root, (_, p) => musicLevel(p) !== shown && draw());
  return root;
}

/** The pause menu's Sound: the levels, and the track with previous and next. */
export function soundPanel(): HTMLElement {
  const name = h("b");
  const track = h(
    "div.ph-track",
    null,
    name,
    h("button.ph-btn", { type: "button", "aria-label": "Previous track", onclick: () => music.previous() }, icon("chevronLeft", { size: "1.1rem" })),
    h("button.ph-btn", { type: "button", "aria-label": "Next track", onclick: () => music.next() }, icon("chevronRight", { size: "1.1rem" })),
  );
  const root = h("div.ph-sound-panel.quick-set", null, soundRows(), track);
  const ref = new WeakRef(root);
  const paint = () => {
    const t = music.shown;
    name.textContent = t ? trackName(t) : "";
    track.hidden = !t || !musicAudible(prefs.get()) || !music.wanted;
  };
  const stop = music.subscribe(() => (ref.deref() ? paint() : stop()));
  follow(root, paint);
  return root;
}
