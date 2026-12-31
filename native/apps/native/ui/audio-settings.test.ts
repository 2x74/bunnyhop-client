import { test, expect } from "bun:test";
import { DEFAULT_PREFS } from "../../web/src/ui/settings";
import { state, settingsPatch } from "./bridge";
import { uiSound } from "./audio";
import { DEFAULT_ANNOUNCER, announcerPatch } from "./audio-settings";
import { hostSettings, nativeView, pullHost, type HostSettings } from "./prefs-bridge";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

test("announcer and granular channel settings validate atomically", () => {
  for (const invalid of [
    { speedThreshold: 0 },
    { streakThreshold: 2.5 },
    { volume: Infinity },
    { wr: "file:///tmp/sound.wav" },
    { evil: true },
  ]) {
    expect(announcerPatch(invalid, DEFAULT_ANNOUNCER)).toBeNull();
  }
  expect(settingsPatch({ ambienceVolume: 2, announcer: { streakThreshold: 1 } })).toEqual({});
});

test("the website's audio settings are the native buses, mutes and announcer", () => {
  const prefs = clone(DEFAULT_PREFS);
  Object.assign(prefs.audio, { sfx: 0.3, ambience: 0.4, classic: true, perfectTick: true, muteInBackground: false });
  Object.assign(prefs.audio, { moves: "new", sounds: "old", menus: 0.15, splits: false });
  prefs.audio.map = 0.25;
  prefs.audio.mute = { sfx: true, ui: true, menus: true, ambience: true, music: true, map: true };
  prefs.audio.announcer = { ...prefs.audio.announcer, enabled: true, highSpeedThreshold: 3200 };
  // The switches v0.9.12 brought: a host that sends them has them.
  state.settingsKeys = ["audioMoves", "audioSounds", "audioMenus", "audioMuteMenus", "audioSplits"];
  const native = nativeView(prefs, hostSettings());
  expect(native).toMatchObject({
    sfxVolume: 0.3,
    ambienceVolume: 0.4,
    mapVolume: 0.25,
    muteMap: true,
    classicSounds: true,
    perfectTick: true,
    muteSfx: true,
    muteUi: true,
    audioMoves: "new",
    audioSounds: "old",
    audioMenus: 0.15,
    audioMuteMenus: true,
    audioSplits: false,
    muteAmbience: true,
    muteMusic: true,
    muteInBackground: false,
    announcer: { enabled: true, highSpeedThreshold: 3200 },
  });
  const back = clone(DEFAULT_PREFS);
  pullHost(back, { ...hostSettings(), ...native } as HostSettings);
  expect(back.audio).toEqual(prefs.audio);
  expect(state.settings.announcer).toEqual(DEFAULT_ANNOUNCER);
  state.settingsKeys = null;
});

test("map sounds keep the website default and reject invalid host levels", () => {
  expect(state.settings.mapVolume).toBe(DEFAULT_PREFS.audio.map);
  expect(state.settings.mapVolume).toBe(0.5);
  expect(state.settings.muteMap).toBe(false);
  expect(settingsPatch({ mapVolume: -1 })).toEqual({});
  expect(settingsPatch({ mapVolume: Infinity })).toEqual({});
  expect(settingsPatch({ mapVolume: 1.1 })).toEqual({});
  expect(settingsPatch({ mapVolume: 0, muteMap: true })).toEqual({ mapVolume: 0, muteMap: true });
});

test("every sound the website's menus make reaches the game, a like's too", () => {
  // bridge.ts sends through window: a bare EventTarget stands in for it.
  const page = new EventTarget();
  Object.assign(globalThis, { window: page });
  try {
    const sent: unknown[] = [];
    page.addEventListener("bunnyhop:native-message", (event) => sent.push((event as CustomEvent).detail));
    const cues = ["ui_click", "ui_like", "ui_land", "stamp"];
    for (const id of cues) uiSound(id, 0.8);
    uiSound("not_a_sound");
    expect(sent).toEqual(cues.map((id) => ({ type: "audioCue", id, gain: 0.8, rate: 1 })));
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});
