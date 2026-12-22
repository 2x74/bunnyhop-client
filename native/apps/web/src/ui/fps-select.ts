// Frame rate rows with a typed value (0.0.46, Экролин): the FPS limit lists plus "Custom…", which turns into a number
// box (the same range fps_max / fps_max_menu take). A value typed there, or set in the console, is listed as its plain
// number in order afterwards: the same shape as the native client's decoration (native ui/settings-decorations.ts),
// so native sees the value already listed and leaves the row alone. fpsOptions / parseFps are DOM-free
// (apps/web/test/fps-select.test.ts).

import { h } from "./dom";
import { row, uniqueId, valued, type RowOpts } from "./controls";

/** The "Custom…" entry's value (never stored). */
export const FPS_CUSTOM = -1;

/** The list: `presets` (0 is "Unlimited" / "Same as playing", kept where it was), `cur` in number order if it's off the list, then Custom…. */
export function fpsOptions(presets: readonly [number, string][], cur: number): [number, string][] {
  const out = [...presets];
  if (!out.some(([v]) => v === cur)) {
    const at = out.findIndex(([v]) => v !== 0 && v > cur);
    const zeroAt = out.findIndex(([v]) => v === 0);
    // Before the first larger number; else before a trailing "Unlimited"; else at the end.
    const i = at >= 0 ? at : zeroAt > 0 ? zeroAt : out.length;
    out.splice(i, 0, [cur, String(cur)]);
  }
  out.push([FPS_CUSTOM, "Custom…"]);
  return out;
}

/** A typed FPS: a whole number in `range` (0 also when `zero`), else why not. */
export function parseFps(text: string, range: readonly [number, number], zero: boolean): { value: number } | { error: string } {
  const t = text.trim();
  const n = Number(t);
  const [lo, hi] = range;
  if (t && Number.isInteger(n) && ((n >= lo && n <= hi) || (zero && n === 0))) return { value: n };
  return { error: `A whole number from ${lo} to ${hi}` };
}

/** The row: a select, and in place of it while Custom… is picked a number box (Enter applies, Esc goes back). */
export function fpsSelect(label: string, get: () => number, set: (v: number) => void, presets: readonly [number, string][], range: readonly [number, number], o: RowOpts & { zero?: boolean } = {}): HTMLElement {
  const sid = uniqueId("s");
  const sel = h("select.select", { id: sid }) as HTMLSelectElement;
  const num = h("input.num-input.fps-custom", { type: "number", min: String(range[0]), max: String(range[1]), step: "1", inputmode: "numeric", "aria-label": `${label}, custom`, hidden: true }) as HTMLInputElement;
  const fill = () => {
    sel.replaceChildren(...fpsOptions(presets, get()).map(([v, l]) => h("option", { value: String(v) }, l)));
    sel.value = String(get());
  };
  const close = () => {
    num.hidden = true;
    num.removeAttribute("aria-invalid");
    num.title = "";
    sel.hidden = false;
    fill();
  };
  const apply = () => {
    const r = parseFps(num.value, range, !!o.zero);
    if ("error" in r) {
      num.setAttribute("aria-invalid", "true");
      num.title = r.error;
      return false;
    }
    set(r.value);
    close();
    sel.focus({ preventScroll: true });
    return true;
  };
  sel.addEventListener("change", () => {
    const v = Number(sel.value);
    if (v !== FPS_CUSTOM) return set(v);
    sel.hidden = true;
    num.hidden = false;
    num.value = get() > 0 ? String(get()) : "";
    num.focus();
    num.select();
  });
  num.addEventListener("keydown", (e) => {
    if (e.key === "Enter") (e.preventDefault(), apply());
    else if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), close(), sel.focus({ preventScroll: true }));
  });
  // Leaving the box applies a valid number and drops anything else.
  num.addEventListener("blur", () => !num.hidden && (apply() || close()));
  fill();
  const text = (v: number) => presets.find(([p]) => p === v)?.[1] ?? String(v);
  return valued(row(label, h("div.fps-select", null, sel, num), o, sid), get, set, () => void (num.hidden && fill()), text, o.own);
}
