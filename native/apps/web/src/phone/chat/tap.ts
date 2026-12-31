// A tap that also counts while the other thumb is held on the game: with a second finger down, phones send no click.
// On touchend, inside which iOS lets a page bring up its keyboard. The click that would follow is stopped, or it would
// land on whatever took the button's place. A finger that slides (a scroll) is no tap; a mouse or a screen reader clicks.

/** px a finger may move and still tap. */
const SLIP = 12;

export function onTap(el: HTMLElement, fn: () => void): void {
  let from: { id: number; x: number; y: number } | null = null;
  el.addEventListener(
    "touchstart",
    (e) => {
      const t = e.changedTouches[0];
      from = { id: t.identifier, x: t.clientX, y: t.clientY };
    },
    { passive: true },
  );
  el.addEventListener("touchcancel", () => (from = null));
  el.addEventListener("touchend", (e) => {
    const f = from;
    const t = [...e.changedTouches].find((x) => x.identifier === f?.id);
    if (!f || !t) return;
    from = null;
    if (Math.hypot(t.clientX - f.x, t.clientY - f.y) > SLIP) return;
    if (e.cancelable) e.preventDefault();
    if (!(el as HTMLButtonElement).disabled) fn();
  });
  el.addEventListener("click", () => fn());
}
