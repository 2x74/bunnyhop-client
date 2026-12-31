// The microphone button on a phone, in a room that relays voice. A tap starts talking and another stops (both thumbs
// are busy while you play); held down, it talks until let go. The rules are voice/client.ts's: the microphone is asked
// for on the first press and open only while you talk, a minute at a time, guests and muted players are told why not.

import { voice } from "../../voice/client";
import { h } from "../../ui/dom";
import { icon } from "../../ui/icons";

/** A press shorter than this is a tap. */
const TAP_MS = 350;

export class MicButton {
  readonly el = h("button.tc-btn.phc-mic", { type: "button", "aria-label": "Talk", hidden: true }, icon("mic"));
  private at = 0;
  /** This press ends the talking that is on. */
  private ends = false;

  constructor() {
    const { el } = this;
    el.addEventListener("pointerdown", (e) => {
      this.at = e.timeStamp;
      this.ends = voice.talking;
      if (!this.ends) void voice.press().then(() => this.sync());
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* already up */
      }
      this.sync();
    });
    for (const t of ["pointerup", "pointercancel"] as const)
      el.addEventListener(t, (e) => {
        if (this.ends || e.timeStamp - this.at > TAP_MS) voice.release();
        this.sync();
      });
    // Gone from the screen (paused, the chat over it, the page hidden): not a word more goes out.
    const stop = () => voice.talking && voice.release();
    document.addEventListener("pointerlockchange", stop);
    document.addEventListener("visibilitychange", () => document.hidden && stop());
    // (The minute ends, a mute lands, voice is switched off.)
    setInterval(() => this.sync(), 200);
  }

  private sync(): void {
    this.el.hidden = !voice.usable;
    this.el.classList.toggle("on", voice.talking);
    this.el.setAttribute("aria-pressed", String(voice.talking));
  }
}
