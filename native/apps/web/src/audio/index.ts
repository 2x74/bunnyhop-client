// Audio for bunnyhop.lol: one engine (engine.ts), music (music.ts), movement sounds (movement.ts), UI sounds (ui.ts),
// Classic CS:S sounds (classic.ts). The rest of the game talks to this module only:
//
//   initAudio()                            once at startup (main.ts): preloads, arms the first-gesture unlock
//   sfx(id, gain?, rate?)                  any one-shot (UI, rooms, progression)
//   new PlayerAudio()                      the local player: tick(state, events) per sim tick, frame(...) per frame
//   new SpatialMover()                     another player / ghost: positional, update(...) per rendered frame
//   runSounds.start() / split(d) / finish(kind)      run feedback (session.ts)
//   setListenerFromCamera(camera)          per rendered frame
//   toggleMute(), nextTrack(), duckMusic()            (music controls: music.next() / previous() / toggle(), now-playing.ts)
//
// Nothing here touches the simulation.

import "./audio.css";
import type * as THREE from "three";
import { keyLabel, prefs, type Prefs } from "../ui/settings";
import { isTextField } from "../input";
import { BUSES, AudioEngine, decodeAudio, loadAsset, sliderGain } from "./engine";
import { WrMusic, wrMusicOn, WrRotation } from "./wr-music";
import { MusicPlayer, type MusicScene } from "./music";
import { ClassicSounds } from "./classic";
import { MoveSounds, windFor, type SoundSink } from "./movement";
import { installUiSounds, mountAudioChrome, type AudioChrome } from "./ui";
import { TOUCH_PLAY } from "../touch/mode";
import { gameSound } from "./session";
import { mountNowPlaying, trackName, type NowPlaying } from "./now-playing";
export { toggleSound, uiOpen, uiClose, uiSound } from "./ui";
import { viewmodelEvents } from "./events";
import { LAZY_SFX, type SfxId } from "./catalog";
import { manifest, wrPath } from "./assets";
import { setNotifySound, whisper } from "../notify";
import { registerChatCommand } from "../chat-commands";
import { mapSoundContent } from "../content/sounds";
import type { Core } from "../core";
import { MapSounds } from "./map-sounds";
import { KeySounds, PerfectSounds } from "./keysounds";
import { PERFECT_SOUND_SETS, perfectSoundId, perfSoundArg, type PerfectSoundSet } from "./perfect-policy";
import { KEY_SOUND_SETS, keySoundId, keySoundsArg, type KeySoundSet } from "./keysound-policy";
import { awayMuted } from "./background";
import { musicAudible } from "./music-level";

export { musicAudible };

export type { SfxId } from "./catalog";
export { viewmodelEvents } from "./events";

export const engine = new AudioEngine();
export const music = new MusicPlayer(engine);
export const classic = new ClassicSounds(engine);
const KEYSOUNDS_ARGS = `[on|off|${KEY_SOUND_SETS.map(([s]) => s).join("|")}]`;
/** Key sounds (keysounds.ts): main.ts feeds your presses, the replay viewer and spectating the watched player's. */
export const keySounds = new KeySounds(engine);
/** The perfect jump sound (keysounds.ts): session.ts feeds your ticks, the replay viewer its run's perfect jumps. */
export const perfectSounds = new PerfectSounds(engine);
const PERFSOUND_ARGS = `[on|off|${PERFECT_SOUND_SETS.map(([s]) => s).join("|")}]`;

/** World record music (wr-music.ts): hud/result.ts prefetches on a run faster than the record, plays on the verdict. */
export const wrMusic = new WrMusic(
  new WrRotation(
    (manifest.wr ?? []).map((m) => m.id),
    (() => {
      try {
        return typeof localStorage !== "undefined" ? localStorage : null;
      } catch {
        return null;
      }
    })(),
  ),
  {
    enabled: () => wrMusicOn(prefs.get()),
    load: async (id) => {
      const buffer = await loadAsset(wrPath(id));
      return buffer ? { id, duration: buffer.duration, data: buffer } : null;
    },
    play: (s, after) => engine.playSong(s.data as AudioBuffer, after),
    duck: (depth, hold) => duckMusic(depth, hold),
    sting: (after) => sfx("finish_wr", 1, 1, after),
  },
);

const trackers = new Set<MoveSounds>();
let chrome: AudioChrome | null = null;
let nowPlaying: NowPlaying | null = null;
let started = false;

/** One-shot sound (no-op until audio is unlocked or when the file is missing). */
export function sfx(id: SfxId, gain = 1, rate = 1, after = 0): void {
  engine.play(id, gain, rate, after);
}

function muteKey(): string | null {
  const c = prefs.get().binds.mute?.[0];
  return c ? keyLabel(c) : null;
}

/** New or Old, for jumps and landings and for the rest. */
function useSets(a: Prefs["audio"]): void {
  engine.useSounds("moves", a.moves === "new" ? "new" : "old");
  engine.useSounds("rest", a.sounds === "old" ? "old" : "new");
}

function applyPrefs(p: Prefs): void {
  const a = p.audio;
  const off = a.muted || awayMuted(a);
  engine.setLevels({
    master: off ? 0 : sliderGain(p.volume),
    music: a.mute.music ? 0 : sliderGain(a.music),
    sfx: a.mute.sfx ? 0 : sliderGain(a.sfx),
    ui: a.mute.ui ? 0 : sliderGain(a.ui),
    menus: a.mute.menus ? 0 : sliderGain(a.menus),
    ambience: a.mute.ambience ? 0 : sliderGain(a.ambience),
    map: a.mute.map ? 0 : sliderGain(a.map),
  });
  music.setOptions(a.musicMode, a.shuffle);
  classic.set(a.classic);
  useSets(a);
  for (const t of trackers) t.footsteps = a.footsteps;
  chrome?.setMuted(a.muted, muteKey());
  nowPlaying?.setEnabled(musicAudible(p));
}

export function toggleMute(): boolean {
  let m = false;
  prefs.update((p) => (m = p.audio.muted = !p.audio.muted));
  // Out of the speaker button when it's on screen (menus), else where whispers go.
  const btn = document.getElementById("audio-btn");
  whisper(m ? "Muted" : "Sound on", { key: "audio", at: btn && getComputedStyle(btn).display !== "none" && !document.body.classList.contains("in-game") ? btn : null });
  return m;
}

export function nextTrack(): void {
  const t = music.next();
  if (!t) whisper(prefs.get().audio.musicMode === "off" ? "Music is off." : "No music here", { key: "audio" });
}

/** Pulls the music down under an announcement / fanfare. */
export function duckMusic(depth = 0.35, hold = 2.5): void {
  engine.duck(depth, hold);
}

/** Scene from the page state: home (main menu / loading), pause (in-game menu), play. */
function sceneFromBody(): MusicScene {
  const c = document.body.classList;
  if (c.contains("viewer-open")) return "play";
  if (!c.contains("in-game")) return "home";
  return c.contains("menu-open") ? "pause" : "play";
}

/** Once at startup. Safe to call more than once. */
export function initAudio(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  useSets(prefs.get().audio); // before init: only the sets in use load
  const game = gameSound(TOUCH_PLAY); // before the context: iOS decides by what plays first
  engine.init();
  chrome = mountAudioChrome(() => toggleMute(), (el) => engine.consumeUnlockPress(el));
  engine.onState(() => chrome?.setLocked(!engine.unlocked));
  chrome.setLocked(!engine.unlocked);
  if (game) music.decode = async (url) => decodeAudio(await (await fetch(url)).arrayBuffer());
  nowPlaying = mountNowPlaying(music, !game);
  prefs.watch(applyPrefs);
  engine.onUnlock(() => {
    applyPrefs(prefs.get());
    music.setScene(sceneFromBody());
    music.apply();
  });
  new MutationObserver(() => music.setScene(sceneFromBody())).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  music.setScene(sceneFromBody());
  let lastToast = "";
  music.onTrack = (t) => {
    // The now-playing control says it in the menus; in game (and the viewer) a toast does.
    const shown = document.getElementById("music-now")?.classList.contains("on");
    // Not over an open dialog (the replay export's music choice plays its track: the name landed on the dialog). The
    // viewer's Export is a .rv-modal, not a <dialog>.
    const dialogOpen = typeof document !== "undefined" && !!document.querySelector("dialog[open], .rv-modal");
    if (!shown && !dialogOpen && t.role === "game" && t.id !== lastToast) whisper(`♪ ${trackName(t)}`, { key: "audio", ms: 2600 });
    lastToast = t.id;
  };
  // Media autoplay can be refused even with WebAudio running (WebKit): any later gesture retries the track.
  for (const t of ["pointerdown", "keydown", "touchend", "click"]) addEventListener(t, (e) => e.isTrusted && music.retryBlocked(), true);
  const away = () => applyPrefs(prefs.get());
  document.addEventListener("visibilitychange", away);
  if (game) document.addEventListener("visibilitychange", () => engine.hold(document.hidden));
  addEventListener("focus", away);
  addEventListener("blur", away);
  // Mute / next track work everywhere (menus, game, replay viewer); capture phase so the viewer's key handler
  // (registered later, stops propagation) doesn't swallow them. In game the Input dispatch for them is ignored.
  addEventListener(
    "keydown",
    (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTextField(e.target) || document.querySelector(".bind.capturing")) return;
      const b = prefs.get().binds;
      if (b.mute?.includes(e.code)) toggleMute();
      else if (b.nextTrack?.includes(e.code)) nextTrack();
    },
    true,
  );
  installUiSounds(sfx);
  // !stopsound, as on CS:S bhop servers: what the map plays, not the game's own sounds.
  registerChatCommand({
    name: "stopsound",
    aliases: ["stopsounds", "mapsounds"],
    help: "map sounds on / off",
    about: "turns the sounds the map plays on or off (Settings → Audio → Map sounds).",
    group: "more",
    where: "both",
    run: (ctx) => {
      let off = false;
      prefs.update((p) => (off = p.audio.mute.map = !p.audio.mute.map));
      ctx.reply(off ? "Map sounds off." : "Map sounds on.");
    },
  });
  // !keysounds, like the bhop servers' key sound toggles: on / off, or a sound by name (which turns them on).
  registerChatCommand({
    name: "keysounds",
    aliases: ["keysound"],
    args: KEYSOUNDS_ARGS,
    help: "key sounds on / off",
    about: "a short sound as a strafe key goes down (Settings → Audio → Key sounds).",
    group: "more",
    where: "both",
    run: (ctx, arg) => {
      const next = keySoundsArg(arg, prefs.get().audio.keySounds);
      if (!next) return void ctx.reply(`Usage: !keysounds ${KEYSOUNDS_ARGS}`);
      prefs.update((p) => Object.assign(p.audio.keySounds, next));
      if (next.enabled) keySounds.play(keySoundId(next.set));
      ctx.reply(next.enabled ? `Key sounds on: ${keySetName(next.set)}.` : "Key sounds off.");
    },
  });
  // !perfsound: the perfect jump sound, the same way.
  registerChatCommand({
    name: "perfsound",
    aliases: ["perfectsound", "perfsounds"],
    args: PERFSOUND_ARGS,
    help: "perfect jump sound on / off",
    about: "a sound on each perfect jump in EZ Scroll and Legit Scroll (Settings → Audio → Perfect jump sound).",
    group: "more",
    where: "both",
    run: (ctx, arg) => {
      const a = prefs.get().audio;
      const next = perfSoundArg(arg, { enabled: a.perfectTick, set: a.perfectSound.set });
      if (!next) return void ctx.reply(`Usage: !perfsound ${PERFSOUND_ARGS}`);
      prefs.update((p) => ((p.audio.perfectTick = next.enabled), (p.audio.perfectSound.set = next.set)));
      if (next.enabled) perfectSounds.play(perfectSoundId(next.set));
      ctx.reply(next.enabled ? `Perfect jump sound on: ${perfSetName(next.set)}. It plays in EZ Scroll and Legit Scroll.` : "Perfect jump sound off.");
    },
  });
  // Notifications (notify/index.ts) play their sound as the reward lands; fanfares pull the music down under them.
  setNotifySound((id, gain = 1, rate = 1) => {
    sfx(id as SfxId, gain, rate);
    if (id === "finish_wr") duckMusic(0.25, 3);
    else if (id === "achievement" || id === "achievement_rare" || id === "unlock" || id === "level_up" || id === "rank_up") duckMusic(0.3, 2.5);
  });
  viewmodelEvents.on((ev, d) => {
    const g = d?.strength ?? 1;
    if (ev === "swing") sfx("carrot_swing", g);
    else if (ev === "stab") sfx("carrot_stab", g * (d?.hit ? 1.1 : 1), d?.hit ? 0.95 : 1);
    else if (ev === "draw") sfx("carrot_draw", g);
  });
  classic.onChange = (on) => {
    for (const t of trackers) t.classic = on;
  };
  if (import.meta.env.DEV) Object.assign(window, { __audio: { engine, music, classic, sfx, manifest } });
}

// -------------------------------------------------------------------------------------------------
// Listener

const fwd = { x: 0, y: 0, z: 0 };
/** Places the WebAudio listener at the render camera (three.js Y-up -> Source Z-up). */
export function setListenerFromCamera(camera: THREE.Camera): void {
  if (!engine.unlocked) return;
  const e = camera.matrixWorld.elements;
  // Camera looks down -Z; up is +Y (columns 2 and 1 of the world matrix). three (x, y, z) -> Source (x, -z, y).
  fwd.x = -e[8];
  fwd.y = e[10];
  fwd.z = -e[9];
  engine.setListener(e[12], -e[14], e[13], fwd.x, fwd.y, fwd.z, e[4], -e[6], e[5]);
}

// -------------------------------------------------------------------------------------------------
// Movers

export const flatSink: SoundSink = { play: (id, g, r) => engine.play(id, g, r), soften: (id, to) => engine.soften(id, to) };
export const spatialSink: SoundSink = { play: (id, g, r, x, y, z) => engine.playAt(id, x, y, z + 8, g, r), soften: (id, to) => engine.soften(id, to, true) };

/** Only the New jumps and landings lighten a chained hop. Asks the set that plays, which changes once its files are in. */
const lightHops = () => engine.sounds.moves === "new";

/** A movement tracker that follows the Footsteps setting, the jump and landing set and Classic CS:S sounds. */
export function tracker(sink: SoundSink): MoveSounds {
  const t = new MoveSounds(sink);
  t.footsteps = prefs.get().audio.footsteps;
  t.classic = classic.active;
  t.light = lightHops;
  trackers.add(t);
  return t;
}

/** The local player (and the replay viewer's run): non-positional movement sounds + wind. */
export class PlayerAudio {
  readonly moves = tracker(flatSink);
  private wind = engine.loop("wind");
  private windHigh = engine.loop("wind_high");
  private silent = true;

  /** One sim tick (dt = tick interval). `events` are core EVENT_* bits. */
  tick(dt: number, s: { position: number[]; velocity: number[]; grounded: boolean; crouched: boolean; onLadder?: boolean }, events: number): void {
    const p = s.position;
    const v = s.velocity;
    this.moves.update(dt, p[0], p[1], p[2], v[0], v[1], v[2], s.grounded, s.crouched, !!s.onLadder, events);
  }

  /** Per rendered frame: wind from speed. `active` false (paused, menus) fades it out. */
  frame(speed: number, grounded: boolean, active: boolean): void {
    if (!active || !prefs.get().audio.wind) {
      if (!this.silent) {
        this.wind.set(0, 1, 500, 0.25);
        this.windHigh.set(0, 1, 2000, 0.25);
        this.silent = true;
      }
      return;
    }
    const w = windFor(speed, grounded);
    this.wind.set(w.gain, w.rate, w.cutoff);
    this.windHigh.set(w.high, 0.9 + 0.3 * w.high, 3000 + 9000 * w.high);
    this.silent = false;
  }

  reset(): void {
    this.moves.reset();
  }

  dispose(): void {
    this.frame(0, true, false);
    trackers.delete(this.moves);
  }
}

/** Another player or a ghost: positional sounds from per-frame state (landings derived from grounded changes). */
export class SpatialMover {
  readonly moves = tracker(spatialSink);

  constructor(gain = 1) {
    this.moves.gain = gain;
  }

  update(dt: number, pos: ArrayLike<number>, vel: ArrayLike<number>, grounded: boolean, crouched: boolean, jumped: boolean, snapped: boolean): void {
    if (snapped) {
      this.moves.reset();
      return;
    }
    this.moves.update(dt, pos[0], pos[1], pos[2], vel[0], vel[1], vel[2], grounded, crouched, false, jumped ? 2 : 0, true);
  }

  dispose(): void {
    trackers.delete(this.moves);
  }
}

// -------------------------------------------------------------------------------------------------
// Run feedback + progression

/** Speed notes start here (u/s) and climb a pentatonic scale, in semitones; past its top (1,100) they stop. */
const SPEED_NOTES_FROM = 400;
const SPEED_STEPS = [0, 2, 4, 7, 9, 12, 14, 16];

export const runSounds = {
  /** Timer started (left the start zone). */
  start(): void {
    sfx("start_beep");
  },
  /** Split reached; `delta` seconds vs the PB's split (negative = ahead), null without a PB. Off with Stages and checkpoints. */
  split(delta: number | null): void {
    if (!prefs.get().audio.splits) return;
    sfx(delta === null ? "split" : delta <= 0 ? "split_ahead" : "split_behind");
  },
  /** Speed notes (Settings → Audio, off by default): a run reached `speed`, a multiple of 100 from SPEED_NOTES_FROM. */
  speed(speed: number): void {
    const semitones = SPEED_STEPS[Math.round((speed - SPEED_NOTES_FROM) / 100)];
    if (semitones !== undefined) sfx("speed_up", 1, 2 ** (semitones / 12));
  },
  /**
   * "medal": the run brings a new one, whose own sound is the big one as it lands (hud/medal.ts); not there yet: as a PB.
   * `soft`: a PB on a map with medals that brings no new one: 7 dB down, so that a Bronze is more than that.
   */
  finish(kind: "normal" | "pb" | "wr" | "medal", soft = false): void {
    const medal = kind === "medal" && !!engine.buffers("medal_diamond");
    sfx(kind === "wr" ? "finish_wr" : kind === "normal" || medal ? "finish" : "finish_pb", kind === "pb" && soft ? 0.45 : 1);
    duckMusic(0.3, kind === "normal" ? 1.2 : medal ? 3 : 2.5);
  },
  /** A run is going that can earn a medal: its sounds (hud/medal.ts) are there by the finish. */
  needMedals(): void {
    engine.need(LAZY_SFX);
  },
  /** The verdict disagrees with what is being played. */
  cutMedal(): void {
    engine.cut((id) => id.startsWith("medal_") && id !== "medal_pop");
  },
  /** The result went away (a restart, mostly): what it was playing or about to play stops. A record's own tune plays on. */
  cutResult(): void {
    engine.cut((id) => id.startsWith("medal_") || id.startsWith("finish") || id === "stamp" || id === "count_tick");
  },
  /** Auto restart set to a sound (auto-restart.ts): the run can no longer beat its target. A low countdown beep. */
  pastTarget(): void {
    sfx("countdown_tick", 1, 0.75);
  },
};

/** Per account: one browser can hold several (a guest, then a sign-in), and one's group says nothing about another's. */
const GROUP_KEY = (uid: string) => `bunnyhop:audio-rank-group:${uid}`;

/**
 * The account's overall rank group changed for the better (groups are ordered best first): true once per improvement
 * (the caller celebrates it; the celebration plays rank_up). The first reading for an account on a device is its
 * baseline. A verified run's other rewards (WR, level-up, achievements) are sounded by their notifications (online.ts,
 * ui/unlocks.ts), in step with what's on screen.
 */
export function rankGroupImproved(uid: string, groupIndex: number): boolean {
  try {
    const prev = localStorage.getItem(GROUP_KEY(uid));
    localStorage.setItem(GROUP_KEY(uid), String(groupIndex));
    return prev !== null && groupIndex >= 0 && groupIndex < Number(prev);
  } catch {
    return false;
  }
}

/** A key sound set's name as Settings shows it. */
export const keySetName = (s: KeySoundSet): string => KEY_SOUND_SETS.find(([k]) => k === s)?.[1] ?? KEY_SOUND_SETS[0][1];

/** A perfect jump sound set's name as Settings shows it. */
export const perfSetName = (s: PerfectSoundSet): string => PERFECT_SOUND_SETS.find(([k]) => k === s)?.[1] ?? PERFECT_SOUND_SETS[0][1];

/** Credits for the Controls screen. */
export function audioCredits(): string[] {
  return [...manifest.credits, "Classic CS:S sounds (optional, Settings → Audio): © Valve Corporation, from Counter-Strike: Source, served from the hosted game content."];
}

export { BUSES };

export { announce, announcerPolicy, announcerAvailable } from "./announcer";

/** The loaded map's sounds, or null when it has no allow list. Call once the map is up. */
export function startMapSounds(core: Core, bsp: Uint8Array | null): MapSounds | null {
  const c = mapSoundContent(core);
  if (!c || !Object.keys(c.group.files).length) return null;
  return new MapSounds(engine, c.group, c.base, core, bsp, decodeAudio);
}
