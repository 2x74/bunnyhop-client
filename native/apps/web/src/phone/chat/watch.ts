// Spectating on a phone: whom you watch with a player back and on, the camera, and back to playing. In the thumbs' place
// (touch/controls.ts watching), above the touch layer.

import { nameAttrs } from "../../ui/marks";
import { clear, h } from "../../ui/dom";
import { icon } from "../../ui/icons";
import { speakerMark } from "../../voice/hud";
import type { PhoneRoom, Watching } from "./room";
import { onTap } from "./tap";

export class WatchBar {
  private readonly who = h("div.pw-who", { role: "status" });
  private readonly cam = h("button.pw-side", { type: "button" });
  private readonly el: HTMLElement;
  private shown = "";

  constructor(room: PhoneRoom) {
    const step = (dir: 1 | -1) => {
      const b = h("button.pw-step", { type: "button", "aria-label": dir > 0 ? "Next player" : "Previous player" }, icon(dir > 0 ? "chevronRight" : "chevronLeft", { size: "1.4rem" }));
      onTap(b, () => room.next(dir));
      return b;
    };
    const play = h("button.pw-side.pw-play", { type: "button" }, "Play");
    onTap(this.cam, () => room.camera());
    onTap(play, () => room.stopWatching());
    this.el = h("div#phone-watch", { hidden: true }, this.cam, h("div.pw-mid", null, step(-1), this.who, step(1)), play);
    document.body.append(this.el);
  }

  set(w: Watching | null): void {
    const key = JSON.stringify(w);
    if (key === this.shown) return;
    this.shown = key;
    this.el.hidden = !w;
    if (!w) return;
    this.cam.textContent = w.behind ? "Their view" : "From behind";
    clear(this.who, h("b", nameAttrs(w.look, w.color, w.name), w.name), w.talking ? speakerMark() : null, w.waiting ? h("small", null, "waiting for them") : null);
  }
}
