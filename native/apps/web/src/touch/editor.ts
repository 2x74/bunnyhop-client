// Moving the touch controls: drag one to its place, pinch it or use - and + for its size. Kept on Done (settings.ts
// `spots`, as shares of the screen), dropped when the game is paused under it.

import { h } from "../ui/dom";
import { glyph } from "./glyphs";
import { CONTROL_NAMES, CONTROLS, type Place, type Screen, spotAt } from "./layout";
import { type Control, type Spot, touchSettings } from "./settings";

const SIZE = { min: 0.6, max: 1.8, step: 0.1 };
const fit = (v: number) => Math.min(SIZE.max, Math.max(SIZE.min, v));

interface Host {
  root: HTMLElement;
  places(): Record<Control, Place>;
  screen(): Screen;
  draw(spots: Partial<Record<Control, Spot>>): void;
  closed(): void;
}

export class LayoutEditor {
  open = false;
  /** Opened over a game being played (pausing it closes the editor). */
  inGame = false;
  /** The places being tried, while open. */
  spots: Partial<Record<Control, Spot>> | undefined;
  private picked: Control = "jump";
  /** The finger that drags, from the control's middle; and a second one that sizes. */
  private drag: { id: number; dx: number; dy: number; x: number; y: number } | null = null;
  private pinch: { id: number; x: number; y: number; dist: number; size: number } | null = null;
  private readonly name = h("b");
  private readonly size = h("output");
  private readonly el: HTMLElement;

  constructor(private readonly host: Host) {
    const btn = (label: string, fn: () => void, pic?: Element, cls = "") => h(`button.btn${cls}`, { type: "button", "aria-label": label, onclick: fn }, pic ?? label);
    this.el = h(
      "div.tc-edit",
      { hidden: true },
      h("div.tc-tools", null,
        h("div", null, this.name, btn("Smaller", () => this.resize(-SIZE.step), glyph("minus")), this.size, btn("Larger", () => this.resize(SIZE.step), glyph("plus"))),
        h("div", null, btn("Reset", () => ((this.spots = {}), this.draw())), btn("Done", () => this.done(), undefined, ".primary"))),
    );
    host.root.append(this.el);
    this.el.addEventListener("pointerdown", (e) => this.down(e));
    this.el.addEventListener("pointermove", (e) => this.move(e));
    for (const t of ["pointerup", "pointercancel"] as const) this.el.addEventListener(t, (e) => this.up(e));
  }

  show(inGame: boolean): void {
    this.open = true;
    this.inGame = inGame;
    this.spots = { ...touchSettings.get().spots };
    this.el.hidden = false;
    this.host.root.classList.add("editing");
    this.host.root.classList.toggle("over-menu", !inGame);
    this.draw();
  }

  /** Away with it, nothing kept. */
  close(): void {
    this.open = false;
    this.spots = undefined;
    this.drag = this.pinch = null;
    this.el.hidden = true;
    this.host.root.classList.remove("editing", "over-menu");
    this.host.root.querySelector(".picked")?.classList.remove("picked");
  }

  private done(): void {
    const spots = this.spots ?? {};
    this.close();
    touchSettings.set({ spots });
    this.host.closed();
  }

  private draw(): void {
    this.host.draw(this.spots!);
    this.name.textContent = CONTROL_NAMES[this.picked];
    this.size.textContent = `${Math.round((this.spots![this.picked]?.size ?? 1) * 100)}%`;
    for (const c of CONTROLS) this.host.root.querySelector(`.tc-${c}`)?.classList.toggle("picked", c === this.picked);
  }

  /** The picked control at x, y (px) and a size; saved where it is shown, so it never sits past an edge. */
  private put(x: number, y: number, size: number): void {
    const at = this.host.screen();
    this.spots = { ...this.spots, [this.picked]: spotAt(x, y, size, at) };
    this.host.draw(this.spots);
    const p = this.host.places()[this.picked];
    this.spots = { ...this.spots, [this.picked]: spotAt(p.x, p.y, size, at) };
    this.draw();
  }

  private resize(by: number): void {
    const p = this.host.places()[this.picked];
    this.put(p.x, p.y, fit(Math.round(((this.spots![this.picked]?.size ?? 1) + by) * 10) / 10));
  }

  private down(e: PointerEvent): void {
    if ((e.target as Element).closest(".tc-tools")) return;
    if (e.isPrimary) this.drag = this.pinch = null;
    const d = this.drag;
    if (d) {
      if (!this.pinch) this.pinch = { id: e.pointerId, x: e.clientX, y: e.clientY, dist: Math.hypot(e.clientX - d.x, e.clientY - d.y) || 1, size: this.spots![this.picked]?.size ?? 1 };
    } else {
      const places = this.host.places();
      const near = CONTROLS.map((c) => ({ c, d: Math.hypot(e.clientX - places[c].x, e.clientY - places[c].y) - places[c].r })).sort((a, b) => a.d - b.d)[0];
      if (near.d > 14) return;
      this.picked = near.c;
      this.drag = { id: e.pointerId, dx: places[near.c].x - e.clientX, dy: places[near.c].y - e.clientY, x: e.clientX, y: e.clientY };
      this.draw();
    }
    this.el.setPointerCapture(e.pointerId);
  }

  private move(e: PointerEvent): void {
    const d = this.drag, p = this.pinch;
    if (!d) return;
    if (e.pointerId === d.id) (d.x = e.clientX), (d.y = e.clientY);
    else if (p && e.pointerId === p.id) (p.x = e.clientX), (p.y = e.clientY);
    else return;
    const size = p ? fit(p.size * (Math.hypot(p.x - d.x, p.y - d.y) / p.dist)) : (this.spots![this.picked]?.size ?? 1);
    this.put(d.x + d.dx, d.y + d.dy, size);
  }

  private up(e: PointerEvent): void {
    if (this.pinch?.id === e.pointerId) this.pinch = null;
    if (this.drag?.id === e.pointerId) this.drag = this.pinch = null;
  }
}
