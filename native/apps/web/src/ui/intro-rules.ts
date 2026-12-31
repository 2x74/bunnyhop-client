// Which devices get the first-visit intro by itself, DOM-free (test/tutorial-phone.test.ts). ui/account-state.ts asks it
// before loading ui/onboarding.ts; who has already seen it is decided there (a local mark, play history, the account).

export interface IntroDevice {
  /** The Wavedash build (platform/env.ts). */
  wavedash: boolean;
  /** Touch is the device's only pointer (platform/touch.ts touchOnly). */
  touchOnly: boolean;
  /** The game is played by touch here (touch/mode.ts TOUCH_PLAY): the intro is the phone's one screen (phone/welcome.ts). */
  touchPlay: boolean;
  /** Asked for with ?intro=1. */
  forced: boolean;
}

/**
 * A computer gets the intro; a phone that plays by touch gets its own short one. Any other touch-only device doesn't
 * (the computer intro ends in a map it can't play), unless it is asked for or the build is Wavedash's.
 */
export function introForDevice(d: IntroDevice): boolean {
  return d.wavedash || !d.touchOnly || d.forced || d.touchPlay;
}
