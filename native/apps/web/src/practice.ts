// Why an attempt is practice (never submitted online, never saved as a PB), or null for a normal run. session.ts keeps
// the flags per attempt; the end card shows the reason. DOM-free (tools/tutorial/tutorial.test.ts runs it).

import { isTouchStyle, styleLabel } from "./styles";

export interface PracticeFlags {
  /** The debug hook opted into outside the dev server: the whole session. */
  debug: boolean;
  /** Live third person was used this attempt. */
  thirdPerson: boolean;
  /** Commands came from the debug hook's script this attempt. */
  scripted: boolean;
  /** A tutorial lesson (1-3) was played this attempt. Not third person: the card says which. */
  lesson: boolean;
  /** Practice mode (practice-mode/: every attempt is practice while it's on) was on during this attempt. */
  mode?: boolean;
  /** A checkpoint teleport or noclip was used this attempt (practice-mode/attempt.ts). */
  tool?: "teleport" | "noclip" | "spawn" | null;
  /** A weapon command gave a gun ranked runs don't allow (weapon-rules.ts) this attempt. */
  freeGun?: boolean;
  /** Played with touch controls (touch/mode.ts TOUCH_PLAY). They count in Mobile only, and Mobile counts with nothing else. */
  touch?: boolean;
  /** The run's style (absent: not Mobile). */
  style?: string;
  /** The track's board doesn't take this device's style (a phone on the tutorial's final course, Normal only). */
  offBoard?: boolean;
  /** This load has props without collision (content/index.ts collisionLost): the server's copy of the map differs. */
  propsMissing?: boolean;
}

export function practiceReason(f: PracticeFlags): string | null {
  if (f.mode) return "practice mode";
  if (f.tool) return f.tool === "noclip" ? "practice run (noclip)" : f.tool === "spawn" ? "practice run (start point doesn't count)" : "practice run (checkpoint teleport)";
  if (f.propsMissing) return "practice run (parts of the map didn't load)";
  if (isTouchStyle(f.style ?? "") !== !!f.touch) return f.touch ? `practice run (touch controls only count in ${styleLabel("mobile")})` : `practice run (${styleLabel("mobile")} only counts with touch controls)`;
  if (f.debug) return "practice run (debug mode)";
  if (f.thirdPerson) return "practice run (third person)";
  if (f.scripted) return "practice run (scripted)";
  if (f.lesson) return "tutorial lesson (practice)";
  if (f.offBoard) return "tutorial (kept on this phone)";
  if (f.freeGun) return "practice run (gun)";
  return null;
}
