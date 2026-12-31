// World record music (Settings → Audio → World record music, snd_wrmusic; on by default). On your own verified world
// record one short tune (a goal jingle of 7-9 s: a burst on the first beat, a hook, a final hit) plays in place of the
// finish_wr sting, at the sting's level (engine.ts wrSongGain), once the game music has faded out; it stays silent
// for the tune's length and comes back after (the sting waits for the same fade). The tunes (tools/audio/prompts.ts WR_MUSIC, manifest "wr") take turns in a fixed order that
// never plays the same one twice in a row and carries on across sessions (localStorage). In code a tune is a "song".
//
// Only the strict world record the server announces (announcer "wr": faster than every board time, so never a tie)
// plays a song; a refused run, a tie, a PB or another player's record does not. Other players in a room hear what they
// always did (the "New world record" banner), never your song. The song replaces the finish_wr sting: both open on a
// big hit, and the sting's 2.5 s brass fanfare in another key over the song's first bar clashed. When the song isn't
// downloaded in time (it is fetched as the run finishes faster than the record, never at startup) the sting plays as
// before.
//
// DOM-free: the engine side (fetch, decode, play, duck) comes in as WrMusicDeps (index.ts), so tests drive it.

import type { Prefs } from "../ui/settings";

export interface RotationStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const WR_ROTATION_KEY = "bunnyhop:wr-music";

/**
 * The setting is on and the music can be heard. A player who turned the music off, muted it or set it to zero didn't
 * ask for music, so they keep the sting as it always was (the owner's call, 2026-12-06). The tune itself plays at the
 * sting's level (the Effects level), so Effects must be audible too: a world record always makes its sound, and with
 * Effects muted or at zero the tune would be silent while counting as played.
 */
export function wrMusicOn(p: Prefs): boolean {
  const a = p.audio;
  const music = a.musicMode !== "off" && !a.mute.music && a.music > 0;
  const effects = !a.mute.sfx && a.sfx > 0;
  return a.wrMusic && music && effects && !a.muted && p.volume > 0;
}

/** The game music is silent under a world record song, not just lower (owner, 2026-12-22). */
export const WR_DUCK_DEPTH = 0;
/** Seconds the music gets to fade out before the song or the sting starts (engine.duck is under 1% by then). */
export const WR_FADE = 0.35;
/** The same for the sting, the fallback: its 3 s after the fade. */
export const STING_DUCK: [depth: number, hold: number] = [WR_DUCK_DEPTH, WR_FADE + 3];

/**
 * The songs in manifest order, round and round: the next one is always the one after the last played, so with two or
 * more songs none plays twice in a row. The last played is saved; a song taken out of the game is skipped by position.
 */
export class WrRotation {
  private last: string | null = null;
  private at = -1;

  constructor(
    private ids: string[],
    private store: RotationStore | null = null,
  ) {
    try {
      const s = JSON.parse(this.store?.getItem(WR_ROTATION_KEY) ?? "null") as { last?: unknown; at?: unknown } | null;
      if (s && typeof s.last === "string") this.last = s.last;
      if (s && typeof s.at === "number" && Number.isFinite(s.at)) this.at = Math.floor(s.at);
    } catch {
      /* nothing saved, or junk */
    }
  }

  /** The song that plays next, without moving on. */
  peek(): string | null {
    const n = this.ids.length;
    if (!n) return null;
    const i = this.last ? this.ids.indexOf(this.last) : -1;
    // The last one was taken out of the game: whatever now sits at its old place is "after" it.
    if (i < 0) return this.ids[(((this.at < 0 ? 0 : this.at) % n) + n) % n];
    return this.ids[(i + 1) % n];
  }

  /** Moves on: returns the song to play now and remembers it. */
  next(): string | null {
    const id = this.peek();
    if (!id) return null;
    this.last = id;
    this.at = this.ids.indexOf(id);
    try {
      this.store?.setItem(WR_ROTATION_KEY, JSON.stringify({ last: this.last, at: this.at }));
    } catch {
      /* private mode / quota */
    }
    return id;
  }
}

/** A duck in effect: music at `depth` until `until` (context seconds), then back up. */
export interface DuckState {
  depth: number;
  until: number;
}

/**
 * A new duck on top of one in effect: the music stays at the lower of the two levels until the later of the two ends,
 * so a level-up's short duck in the middle of a world record song doesn't bring the music back under the song.
 */
export function mergeDuck(now: number, cur: DuckState | null, depth: number, hold: number): DuckState {
  const until = now + hold;
  if (!cur || cur.until <= now) return { depth, until };
  return { depth: Math.min(depth, cur.depth), until: Math.max(until, cur.until) };
}

export interface WrSong {
  id: string;
  /** Seconds. */
  duration: number;
  /** The decoded audio (index.ts: an AudioBuffer). */
  data?: unknown;
}

export interface WrMusicDeps {
  /** The setting and audible music (wrMusicOn). */
  enabled(): boolean;
  /** Fetches + decodes a song (null when it can't). */
  load(id: string): Promise<WrSong | null>;
  /** Starts a loaded song `after` seconds from now; false when it can't (audio not running yet). */
  play(song: WrSong, after: number): boolean;
  duck(depth: number, hold: number): void;
  /** The finish_wr sting, `after` seconds from now. */
  sting(after: number): void;
}

export class WrMusic {
  private loaded = new Map<string, WrSong>();
  private loading = new Map<string, Promise<WrSong | null>>();

  constructor(
    readonly rotation: WrRotation,
    private deps: WrMusicDeps,
  ) {}

  /** A run just finished faster than the record we know of (or with none known): fetch the next song if it's on. */
  prefetch(): Promise<WrSong | null> {
    const id = this.deps.enabled() ? this.rotation.peek() : null;
    if (!id) return Promise.resolve(null);
    const have = this.loaded.get(id);
    if (have) return Promise.resolve(have);
    let p = this.loading.get(id);
    if (!p) {
      p = this.deps.load(id).then(
        (s) => {
          this.loading.delete(id);
          if (s) this.loaded.set(id, s);
          return s;
        },
        () => (this.loading.delete(id), null),
      );
      this.loading.set(id, p);
    }
    return p;
  }

  /**
   * Your own run was verified as the world record. `strict`: the server called it a world record (announcer "wr"),
   * not a guess from rank 1. Plays the next song if it's on and ready (no sting), else the sting. Returns the song.
   */
  worldRecord(strict: boolean): WrSong | null {
    const id = strict && this.deps.enabled() ? this.rotation.peek() : null;
    const song = id ? this.loaded.get(id) : undefined;
    if (!song || !this.deps.play(song, WR_FADE)) {
      this.deps.sting(WR_FADE);
      this.deps.duck(...STING_DUCK);
      // Not downloaded in time: the next record has it.
      if (id) void this.prefetch();
      return null;
    }
    this.rotation.next();
    this.deps.duck(WR_DUCK_DEPTH, WR_FADE + song.duration);
    return song;
  }
}
