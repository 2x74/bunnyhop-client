// The menu background's change of maps (attract.ts): the last picture, copied off the shared canvas, stays on top while
// the next map draws its first frames below, then fades away. (style.css #menu-fade: laid over #game the same way.)

const FADE_MS = 1400;

export class MenuFade {
  private el: HTMLCanvasElement | null = null;

  /** Copies what `canvas` shows. Call right after drawing it (same task: the drawing buffer still holds the frame). */
  hold(canvas: HTMLCanvasElement): void {
    this.end();
    const el = document.createElement("canvas");
    el.id = "menu-fade";
    el.setAttribute("aria-hidden", "true");
    el.width = canvas.width;
    el.height = canvas.height;
    const g = el.getContext("2d", { alpha: false });
    if (!g) return; // a plain cut
    g.drawImage(canvas, 0, 0);
    canvas.after(el);
    this.el = el;
  }

  /** Fades the copy out once the next map has had two frames to draw. */
  release(): void {
    const el = this.el;
    if (!el) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.el !== el) return;
      el.animate({ opacity: [1, 0] }, { duration: FADE_MS, easing: "ease-in-out", fill: "forwards" }).finished.then(() => this.el === el && this.end(), () => {});
    }));
  }

  /** Takes the copy away and gives its memory back. */
  end(): void {
    const el = this.el;
    if (!el) return;
    this.el = null;
    el.remove();
    el.width = el.height = 0;
  }
}
