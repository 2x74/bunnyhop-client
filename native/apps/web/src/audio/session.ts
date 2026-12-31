// What an iPhone takes the page's sound for. "ambient" is a game's: other apps' music carries on beside it and the phone's
// silent switch counts. The music then plays without an <audio> element (decoded-track.ts), which iOS would show as a
// media player in the Dynamic Island and on the lock screen until the app is closed.
// (navigator.audioSession is WebKit's alone; elsewhere none of this does anything.)

type SessionType = "ambient" | "play-and-record";
interface Session {
  type: string;
}

const session = (): Session | undefined => (typeof navigator === "undefined" ? undefined : (navigator as { audioSession?: Session }).audioSession);

let game = false;

function set(type: SessionType): void {
  const s = session();
  if (!s || !game) return;
  try {
    s.type = type;
  } catch {
    /* a type this version doesn't have */
  }
}

/** On a phone, before any sound plays. True where the page is now a game to the system, which then gets no Media Session either. */
export function gameSound(phone: boolean): boolean {
  if (!phone || !session()) return false;
  game = true;
  set("ambient");
  return true;
}

/** The microphone opens (WebKit refuses it to an ambient page) or has closed. */
export const micSound = (on: boolean): void => set(on ? "play-and-record" : "ambient");
