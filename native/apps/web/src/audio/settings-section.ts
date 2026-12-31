// Settings → Audio, registered through the settings registry (ui/settings-registry.ts) with the shared controls
// (ui/controls.ts). Two columns of groups: levels + channel mutes on the left, music and sound options on the right.

import { registerSettingsSection } from "../ui/settings-registry";
import { keyLabel, prefs, type MusicMode, type AnnouncerLine, type Prefs } from "../ui/settings";
import { RESETS } from "../ui/settings-resets";
import { h } from "../ui/dom";
import { announce, announcerAvailable, classic, engine, keySounds, music, nextTrack, perfectSounds, runSounds, sfx } from "./index";
import { PERFECT_SOUND_SETS, perfectSoundId, STREAK_STEP, STREAK_TOP, streakRate, type PerfectSoundSet, type StreakLength } from "./perfect-policy";
import { KEY_RATE_LEFT, KEY_RATE_RIGHT, KEY_SOUND_SETS, keySoundId, type KeySoundKeys, type KeySoundSet } from "./keysound-policy";
import { trackName } from "./now-playing";
import { SOUND_SETS, type SetPart, type SfxId, type SoundSet } from "./catalog";
import { voiceGroup } from "../voice/settings";

type BusKey = "music" | "sfx" | "ui" | "menus" | "ambience" | "map";

const P = () => prefs.get();
const up = (fn: (p: Prefs) => void) => prefs.update(fn);
const keyOf = (a: "mute" | "nextTrack") => {
  const c = P().binds[a]?.[0];
  return c ? keyLabel(c) : "unbound";
};

/** Registers the Audio category (call once at startup). */
export function registerAudioSettings(): void {
  registerSettingsSection(
    "audio",
    (ui) => {
      const pct = { min: 0, max: 1, step: 0.05, scale: 100, unit: "%" } as const;
      // Dragging a muted channel's slider unmutes it; a test sound plays when you let go.
      const level = (k: BusKey, label: string, desc: string, test?: SfxId) => {
        const r = ui.range(
          label,
          () => P().audio[k],
          (v) =>
            up((p) => {
              p.audio[k] = v;
              p.audio.mute[k] = false;
            }),
          { ...pct, desc, keywords: `volume sound audio loud quiet ${label.toLowerCase()}` },
        );
        if (test) r.querySelector("input[type=range]")?.addEventListener("change", () => sfx(test));
        return r;
      };
      const mute = (k: BusKey, label: string) => ui.check(label, () => P().audio.mute[k], (v) => up((p) => (p.audio.mute[k] = v)), { desc: `Silence ${label.toLowerCase()} only.`, keywords: `mute silence ${label.toLowerCase()}` });
      const playing = h("small.set-readout");
      const paint = () => {
        const t = music.current;
        playing.textContent = !engine.unlocked ? "starts after your first click or key press" : t ? `now playing: ${trackName(t)}` : "";
      };
      paint();
      const poll = window.setInterval(() => (playing.isConnected ? paint() : clearInterval(poll)), 1000);
      // A left press then a right one, after the menu's own click.
      const keyPreview = () => {
        const id = keySoundId(P().audio.keySounds.set);
        window.setTimeout(() => keySounds.play(id, KEY_RATE_LEFT), 140);
        window.setTimeout(() => keySounds.play(id, KEY_RATE_RIGHT), 340);
      };
      const keysOn = () => P().audio.keySounds.enabled;
      // A streak up to its top, quicker than real hops (one perfect jump without the rise), after the menu's own click.
      const perfPreview = () => {
        const s = P().audio.perfectSound;
        const n = s.streak ? STREAK_TOP[s.length] / STREAK_STEP + 2 : 1;
        for (let i = 1; i <= n; i++) window.setTimeout(() => perfectSounds.play(perfectSoundId(s.set), s.streak ? streakRate(i, s.length, s.set) : 1), 140 + (i - 1) * 170);
      };
      const perfOn = () => P().audio.perfectTick;
      // A hop, or a finish, in the set just picked, once its files are in.
      const setPreview = (part: SetPart, want: SoundSet) =>
        void engine.loaded.then(() => {
          if (engine.sounds[part] !== want) return;
          if (part === "rest") return void window.setTimeout(() => sfx("finish"), 200);
          window.setTimeout(() => sfx("land_soft", 0.65), 200);
          window.setTimeout(() => sfx("jump", 0.8), 230);
        });
      const test = (label: string, ids: SfxId[]) => ui.button(label, () => ids.forEach((id, i) => window.setTimeout(() => sfx(id), i * 320)));
      return {
        columns: [
          [
            ui.group(
              "Volume",
              ui.range("Master volume", () => P().volume, (v) => up((p) => (p.volume = v)), { ...pct, hint: "Everything the game plays", desc: "The channels below are a share of this.", keywords: "sound audio volume loud quiet" }),
              ui.toggle("Mute all", () => P().audio.muted, (v) => up((p) => (p.audio.muted = v)), { hint: `${keyOf("mute")} mutes anywhere`, desc: `${keyOf("mute")} mutes / unmutes anywhere (rebind in Keys); the speaker button in the menus does too.`, keywords: "sound off silence mute" }),
              ui.toggle("Mute in background", () => P().audio.muteInBackground, (v) => up((p) => (p.audio.muteInBackground = v)), { desc: "Silence while the tab is hidden.", keywords: "background tab alt-tab hidden mute" }),
              ui.toggle("Mute when another window is in front", () => P().audio.muteUnfocused, (v) => up((p) => (p.audio.muteUnfocused = v)), { desc: "Also while the game is still showing, on a second screen or behind another window. Voice chat goes quiet too.", keywords: "focus unfocused alt-tab second monitor screen window discord video mute background" }),
              level("music", "Music", "The soundtrack in menus and in game."),
              level("sfx", "Effects", "Jumps, landings, footsteps, run chimes, other players.", "land_soft"),
              level("ambience", "Wind & water", "Wind that rises with your speed, and water.", undefined),
              level("map", "Map sounds", "What the map itself plays. !stopsound turns it off and on."),
              level("menus", "Menus", "Pointing, clicking and panels opening.", "ui_click"),
              level("ui", "Interface", "Chat, votes, alerts, level ups.", "chat"),
            ),
            voiceGroup(ui),
          ],
          [
            ui.group(
              "Music",
              ui.segmented<MusicMode>("Play music", () => P().audio.musicMode, (v) => up((p) => (p.audio.musicMode = v)), [
                ["always", "Always"],
                ["menus", "Only in menus"],
                ["off", "Off"],
              ], { desc: "Always: every track in menus, the game tracks in game. Only in menus: home screen and pause menu.", keywords: "music songs soundtrack playlist off" }),
              ui.toggle("Shuffle", () => P().audio.shuffle, (v) => up((p) => (p.audio.shuffle = v)), { desc: "Shuffle the order of the tracks.", keywords: "music random playlist rotation" }),
              ui.row("Next track", h("div.btn-row", null, ui.button("Skip ▸", () => (nextTrack(), window.setTimeout(paint, 60)))), {
                desc: `${keyOf("nextTrack")} skips anywhere; media keys work too. Tracks crossfade; the music dips under announcements.`,
                readout: playing,
                keywords: "music skip song next track",
              }),
              ui.toggle("World record music", () => P().audio.wrMusic, (v) => up((p) => (p.audio.wrMusic = v)), {
                desc: "A short tune plays when you set a world record, a different one each time. With music off you hear the usual sound.",
                keywords: "wr world record song tune jingle victory music celebration snd_wrmusic",
              }),
            ),
            ui.group(
              "Sounds",
              ui.segmented<SoundSet>("Jumps and landings", () => P().audio.moves, (v) => (up((p) => (p.audio.moves = v)), setPreview("moves", v)), SOUND_SETS, {
                desc: "Old is how they sounded before 0.1.0.",
                keywords: "game sounds sound set new old classic original previous jump landing hop",
              }),
              ui.segmented<SoundSet>("Menus and runs", () => P().audio.sounds, (v) => (up((p) => (p.audio.sounds = v)), setPreview("rest", v)), SOUND_SETS, {
                desc: "Menus, the start, splits, finishes and records. Old is how they sounded before 0.1.0.",
                keywords: "game sounds sound set new old classic original previous menu start split finish record",
              }),
              ui.toggle("Footsteps", () => P().audio.footsteps, (v) => up((p) => (p.audio.footsteps = v)), { desc: "Running on the ground; the sound follows the surface (concrete, metal, wood, grass, tile, water).", keywords: "steps walking surface" }),
              ui.toggle("Wind", () => P().audio.wind, (v) => up((p) => (p.audio.wind = v)), { desc: "Rushing wind that rises with your speed.", keywords: "wind speed rush" }),
              ui.toggle("Stages and checkpoints", () => P().audio.splits, (v) => (up((p) => (p.audio.splits = v)), v && window.setTimeout(() => runSounds.split(-0.1), 160)), {
                desc: "In a run and in replays, a sound as you reach a stage or a checkpoint.",
                keywords: "stage checkpoint split zone sound chime entering off disable",
              }),
              ui.toggle("Speed notes", () => P().audio.speedNotes, (v) => {
                up((p) => (p.audio.speedNotes = v));
                if (v) for (let i = 0; i < 4; i++) window.setTimeout(() => runSounds.speed(400 + i * 100), 160 + i * 220);
              }, { desc: "In a run, a soft note each time you reach another 100 u/s, from 400 to 1,100. Each one is a step higher.", keywords: "speed note milestone faster gain sound" }),
              ui.toggle("Other players", () => P().audio.others, (v) => up((p) => (p.audio.others = v)), { desc: "Positional jumps, landings and footsteps of players in your room.", keywords: "players multiplayer others room" }),
              ui.toggle("Ghost sounds", () => P().audio.ghosts, (v) => up((p) => (p.audio.ghosts = v)), { desc: "Quiet positional sounds for race ghosts.", keywords: "ghost ghosts" }),
              ui.toggle("Classic CS:S sounds", () => P().audio.classic, (v) => up((p) => (p.audio.classic = v)), {
                desc: () =>
                  classic.available
                    ? "Original CS:S footsteps, landings, water and knife sounds from the hosted CS:S content (the carrot uses the knife)."
                    : "Original CS:S footsteps, landings, water and knife sounds. Needs the hosted CS:S content, which isn't available here yet: our own sounds play until it is.",
                keywords: "counter-strike source valve",
              }),
            ),
            ui.group(
              "Key and jump sounds",
              ui.toggle("Key sounds", keysOn, (v) => (up((p) => (p.audio.keySounds.enabled = v)), v && keyPreview()), {
                desc: "A short sound as a strafe key goes down, so you hear your strafe rhythm. Left plays a little lower than right. !keysounds turns them on and off.",
                keywords: "keysounds key sound click keyboard strafe rhythm press",
              }),
              ui.segmented<KeySoundSet>("Key sound", () => P().audio.keySounds.set, (v) => (up((p) => (p.audio.keySounds.set = v)), keyPreview()), KEY_SOUND_SETS, {
                when: keysOn, needs: "Key sounds",
                desc: "Thock is soft and low, Click crisp and light, Wood a dry tick and Blip a soft synth tone.",
                keywords: "keysounds key sound thock click wood blip",
              }),
              (() => {
                const r = ui.range("Key sound volume", () => P().audio.keySounds.volume, (v) => up((p) => (p.audio.keySounds.volume = v)), { ...pct, when: keysOn, needs: "Key sounds", desc: "Their own level, under the master volume.", keywords: "keysounds key sound volume loud quiet" });
                r.querySelector("input[type=range]")?.addEventListener("change", keyPreview);
                return r;
              })(),
              ui.segmented<KeySoundKeys>("Plays on", () => P().audio.keySounds.keys, (v) => up((p) => (p.audio.keySounds.keys = v)), [
                ["strafe", "Strafe keys"],
                ["movement", "All movement keys"],
              ], {
                when: keysOn, needs: "Key sounds",
                desc: "Strafe keys are the ones your style strafes with: A and D, or W and S in Sideways. All movement keys adds the rest, jump and duck too.",
                keywords: "keysounds key sound jump wasd strafe",
              }),
              ui.toggle("Perfect jump sound", perfOn, (v) => (up((p) => (p.audio.perfectTick = v)), v && perfPreview()), {
                desc: "In EZ Scroll and Legit Scroll, a sound when a jump is perfect: taken on your first tick on the ground. !perfsound turns it on and off.",
                keywords: "perfect perf hop jump scroll sound tick ding streak legit ez",
              }),
              ui.segmented<PerfectSoundSet>("Perfect sound", () => P().audio.perfectSound.set, (v) => (up((p) => (p.audio.perfectSound.set = v)), perfPreview()), PERFECT_SOUND_SETS, {
                when: perfOn, needs: "Perfect jump sound",
                desc: "Ping is soft glass, Marimba a short wooden note, Chime a small bell and Pop a soft round pop.",
                keywords: "perfect perf sound ping marimba chime pop",
              }),
              (() => {
                const r = ui.range("Perfect sound volume", () => P().audio.perfectSound.volume, (v) => up((p) => (p.audio.perfectSound.volume = v)), { ...pct, when: perfOn, needs: "Perfect jump sound", desc: "Its own level, under the master volume.", keywords: "perfect perf sound volume loud quiet" });
                r.querySelector("input[type=range]")?.addEventListener("change", perfPreview);
                return r;
              })(),
              ui.toggle("Rise with a streak", () => P().audio.perfectSound.streak, (v) => (up((p) => (p.audio.perfectSound.streak = v)), perfPreview()), {
                when: perfOn, needs: "Perfect jump sound",
                desc: "Each perfect jump in a row plays a little higher, until it tops out and holds. A missed jump starts over.",
                keywords: "perfect perf streak pitch chain kovaaks rise",
              }),
              ui.segmented<StreakLength>("Streak rise", () => P().audio.perfectSound.length, (v) => (up((p) => (p.audio.perfectSound.length = v)), perfPreview()), [
                ["short", "Short"],
                ["long", "Long"],
              ], {
                when: () => perfOn() && P().audio.perfectSound.streak, needs: "Rise with a streak",
                desc: "How far it climbs: Short tops out after 9 perfect jumps, Long after 15 and a little higher. Bright sounds top out sooner.",
                keywords: "perfect perf streak pitch top cap length",
              }),
            ),
          ],
        ],
        advanced: [
          ui.group(
            "Announcer",
            ui.toggle("Enable announcer", () => P().audio.announcer.enabled, v => up(p => p.audio.announcer.enabled = v), { desc: () => announcerAvailable("perfect") && announcerAvailable("godlike") && announcerAvailable("holyshit") ? "Classic arena voice cues. Off by default." : "Voice samples are not installed in this build. Settings are saved; previews require the approved sound pack.", keywords: "quake unreal tournament godlike holy shit perfect announcer" }),
            ...([ ["finish", "Verified finishes"], ["movement", "Movement milestones"], ["local", "Your announcements"], ["server", "Room world records"] ] as const).map(([key, label]) => ui.toggle(label, () => P().audio.announcer[key], v => up(p => p.audio.announcer[key] = v), { keywords: "announcer voice sound" })),
            ui.range("Announcer volume", () => P().audio.announcer.volume, v => up(p => p.audio.announcer.volume = v), { ...pct, keywords: "announcer voice volume" }),
            ...([ ["pb", "Verified PB"], ["wr", "Verified WR"], ["speed", "Speed milestone"], ["highSpeed", "High speed milestone"], ["streak", "Perfect hop streak"] ] as const).map(([key, label]) => ui.segmented<AnnouncerLine>(label, () => P().audio.announcer[key], v => up(p => p.audio.announcer[key] = v), [["off", "Off"], ["perfect", "Perfect"], ["godlike", "Godlike"], ["holyshit", "Holy shit"]], { keywords: "announcer voice trigger" })),
            ui.range("Speed threshold", () => P().audio.announcer.speedThreshold, v => up(p => p.audio.announcer.speedThreshold = v), { min: 500, max: 10000, step: 100, unit: " u/s", keywords: "announcer speed milestone" }),
            ui.range("High speed threshold", () => P().audio.announcer.highSpeedThreshold, v => up(p => p.audio.announcer.highSpeedThreshold = v), { min: 500, max: 10000, step: 100, unit: " u/s", keywords: "announcer speed milestone" }),
            ui.range("Perfect streak length", () => P().audio.announcer.streakThreshold, v => up(p => p.audio.announcer.streakThreshold = v), { min: 2, max: 20, step: 1, keywords: "announcer perfect streak hops" }),
            ui.segmented<AnnouncerLine>("Longjump voice", () => P().audio.announcer.lj, v => up(p => p.audio.announcer.lj = v), [["off", "Off"], ["perfect", "Perfect"], ["godlike", "Godlike"], ["holyshit", "Holy shit"]], { desc: "Local clean LJs only, with Longjump stats on in Trainer & stats. Uses the announcer's volume, movement and your announcements switches.", keywords: "lj longjump announcer hera" }),
            ui.range("Longjump distance", () => P().audio.announcer.ljThreshold, v => up(p => p.audio.announcer.ljThreshold = v), { min: 200, max: 1000, step: 1, unit: " units", desc: "Minimum clean LJ distance for a voice cue. Bhop jumps do not trigger it.", keywords: "lj longjump announcer threshold" }),
            ui.actions("Preview voices", [ui.button("Perfect", () => announce("pb", undefined, false, "perfect")), ui.button("Godlike", () => announce("wr", undefined, false, "godlike")), ui.button("Holy shit", () => announce("highSpeed", undefined, false, "holyshit"))], { keywords: "announcer sample test preview" }),
          ),
          ui.group("Mute channels", mute("music", "Music"), mute("sfx", "Effects"), mute("ambience", "Wind & water"), mute("map", "Map sounds"), mute("menus", "Menus"), mute("ui", "Interface")),
          ui.group(
            "Test",
            ui.actions("Play a sound", [test("Jump", ["jump", "land_soft"]), test("Drop", ["land_hard"]), test("Split", ["split"]), test("PB", ["finish_pb"])], { hint: "At the current levels", keywords: "test test preview listen sound" }),
          ),
        ],
      };
    },
    {
      label: "Audio",
      blurb: "",
      icon: "audio",
      order: 70,
      reset: () => prefs.update(RESETS.audio),
    },
  );
}
