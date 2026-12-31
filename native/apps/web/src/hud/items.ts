// The items count (collectibles.ts): "4/11" beside the timer with a small drawing of the thing you collect, on the maps
// whose door needs them all. An item you pick up lands: the drawing drops in and the number bounces once; the last one
// lands harder, turns the count green and sends out a ring. Shared by the game's HUD and the replay viewer's.
import { SPRINGS, spring } from "../notify/spring";
import type { ItemCount, ItemKind } from "../collectibles";
import { h } from "../ui/dom";

/** Each kind's drawing in a 20 by 20 box, our own shapes in the text colour (the inner shape is cut out, evenodd). */
const MARKS: Record<ItemKind, string> = {
  // bhop_enlightened's white diamonds.
  light: "M10 2 19.5 10 10 18 .5 10Z",
  // A coin: its rim, a gap, the face.
  coin: "M10 1a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM10 3.4a6.6 6.6 0 1 0 0 13.2 6.6 6.6 0 0 0 0-13.2ZM10 5.2a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6Z",
  // A stoppered bottle, two thirds full.
  bottle: "M7 1h6v2.6H7ZM7.8 4.5h4.4v2.3l3.3 2.2c.6.4 1 1 1 1.8V17a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-6.2c0-.7.4-1.4 1-1.8l3.3-2.2ZM5.7 11.6h8.6v-.8L10 8.1l-4.3 2.7Z",
  // A key lying on its side.
  key: "M5.5 5a5 5 0 0 1 4.8 3.7H20v2.6h-1.3v3.4h-2.5v-3.4h-1.5v2.4h-2.5v-2.4h-1.9A5 5 0 1 1 5.5 5ZM5.5 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  // An egg, one of bhop_cooksassistant's four.
  ingredient: "M10 1c3.8 0 7.2 5.6 7.2 10.5a7.2 7.5 0 0 1-14.4 0C2.8 6.6 6.2 1 10 1ZM8.5 4.7C6.5 6 5.2 8.5 5 11h2c.2-2 1.1-3.7 2.4-4.8Z",
};

const WORDS: Record<ItemKind, string> = { light: "lights", coin: "coins", bottle: "bottles", key: "keys", ingredient: "ingredients" };

const NS = "http://www.w3.org/2000/svg";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The path and its viewBox size, for the export's canvas (viewer/canvas-hud.ts). */
export const itemMark = (kind: ItemKind): string => MARKS[kind];
export const ITEM_MARK_SIZE = 20;

export class ItemsView {
  private readonly path = document.createElementNS(NS, "path");
  private readonly mark = document.createElementNS(NS, "svg");
  private readonly have = document.createTextNode("");
  private readonly of = document.createTextNode("");
  private readonly num = h("b.items-have", null, this.have);
  private readonly ring = h("i.items-ring", { "aria-hidden": "true" });
  readonly el = h("div.hud-items");
  private shown = "";
  private playing: Animation[] = [];

  constructor() {
    this.mark.setAttribute("viewBox", `0 0 ${ITEM_MARK_SIZE} ${ITEM_MARK_SIZE}`);
    this.mark.setAttribute("aria-hidden", "true");
    this.path.setAttribute("fill", "currentColor");
    this.path.setAttribute("fill-rule", "evenodd");
    this.mark.append(this.path);
    this.el.append(h("span.items-mark", { "aria-hidden": "true" }, this.mark, this.ring), h("span.items-count", null, this.num, h("span.items-of", null, "/", this.of)));
  }

  /**
   * Shows `c` (null: nothing; the last count stays drawn for the box to fade out with). `landed`: an item was just
   * picked up. Cheap when unchanged. Returns whether there is something to show.
   */
  show(c: ItemCount | null, landed = false): boolean {
    if (!c) return false;
    const key = `${c.kind}|${c.have}|${c.of}`;
    if (key !== this.shown) {
      this.shown = key;
      this.path.setAttribute("d", MARKS[c.kind]);
      this.have.data = String(c.have);
      this.of.data = String(c.of);
      this.el.classList.toggle("all", c.have >= c.of);
      this.el.setAttribute("aria-label", `${c.have} of ${c.of} ${WORDS[c.kind]}`);
      if (!landed) this.stop(); // (a restart or a load in the middle of a landing)
    }
    if (landed) this.land(c.have >= c.of);
    return true;
  }

  private stop(): void {
    for (const a of this.playing) a.cancel();
    this.playing = [];
  }

  /** An item lands: one at a time, a new one takes over from the last. */
  private land(last: boolean): void {
    this.stop();
    if (reduced()) {
      this.playing = [this.el.animate({ opacity: [0.35, 1] }, { duration: 220, easing: "ease-out" })];
      return;
    }
    const drop = last ? { ...spring(SPRINGS.bouncy) } : { ...spring(SPRINGS.pop) };
    this.playing = [
      this.mark.animate({ transform: [last ? "translateY(-1.1em) rotate(-24deg) scale(1.25)" : "translateY(-0.7em) rotate(-12deg)", "none"] }, drop),
      this.num.animate({ transform: [last ? "scale(1.6)" : "scale(1.35)", "none"] }, { ...drop, delay: 60, fill: "backwards" }),
    ];
    if (last) this.playing.push(this.ring.animate({ transform: ["scale(0.5)", "scale(2.3)"], opacity: [0.9, 0] }, { duration: 460, delay: 90, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }));
  }
}
