// The touch controls' settings as one element: sensitivity, acceleration, the gyroscope, the stick, auto run and jump, the layout. The
// game's tune button and the phone menu's Settings screen both show it, each its own copy; it fits the width it is given.

import { h } from "../ui/dom";
import { gyroHere, gyroProblem } from "./gyro";
import { layoutEditor, sensAt, sensThumb, TOUCH_RANGES, type TouchSettings, touchSettings } from "./settings";
import "./touch.css";

const percent = (v: number) => `${Math.round(v * 100)}%`;
const times = (v: number) => v.toFixed(2);

const SLIDERS: [keyof typeof TOUCH_RANGES, string, number, (v: number) => string][] = [
  ["sensX", "Turn sensitivity", 0.01, times],
  ["sensY", "Up and down sensitivity", 0.01, times],
  ["accel", "Swipe acceleration", 0.05, (v) => (v ? percent(v) : "Off")],
  ["gyroX", "Gyroscope sensitivity", 0.25, times],
  ["gyroY", "Gyroscope up and down", 0.25, (v) => (v ? times(v) : "Off")],
  ["deadZone", "Stick dead zone", 0.01, percent],
  ["opacity", "Button visibility", 0.05, percent],
];
/** Sliders whose thumb isn't the value itself: 1% a step. */
const curved = (k: string): boolean => k === "sensX" || k === "sensY";
const SWITCHES: ["gyro" | "jumpToggle" | "handStrafe" | "floatingStick" | "swapped" | "autoRun" | "autoJump", string][] = [
  ["gyro", "Gyroscope"],
  ["jumpToggle", "Tap Jump on and off"],
  ["handStrafe", "Strafe with the stick"],
  ["floatingStick", "Floating stick"],
  ["swapped", "Swap sides"],
  ["autoRun", "Auto run"],
  ["autoJump", "Auto jump"],
];

function show(panel: HTMLElement, s: Readonly<TouchSettings>): void {
  for (const [k, , , text] of SLIDERS) {
    const row = panel.querySelector(`[data-k="${k}"]`)!;
    const [lo, hi] = TOUCH_RANGES[k];
    const input = row.querySelector("input")!;
    if (curved(k)) {
      if (sensAt(Number(input.value)) !== s[k]) input.value = String(sensThumb(s[k]));
      input.setAttribute("aria-valuetext", text(s[k]));
    } else if (Number(input.value) !== s[k]) input.value = String(s[k]);
    input.style.setProperty("--p", String(curved(k) ? sensThumb(s[k]) : (s[k] - lo) / (hi - lo)));
    row.querySelector("output")!.textContent = text(s[k]);
  }
  for (const [k] of SWITCHES) {
    const input = panel.querySelector<HTMLInputElement>(`[data-k="${k}"] input`);
    if (input) input.checked = s[k];
  }
  for (const k of ["gyroX", "gyroY"]) panel.querySelector<HTMLElement>(`[data-k="${k}"]`)!.hidden = !s.gyro;
  const note = panel.querySelector<HTMLElement>(".tp-note")!;
  note.textContent = gyroProblem();
  note.hidden = !note.textContent;
}

/** A fresh panel, bound to touchSettings. `editLayout` opens the drag-to-move editor (default: the touch controls' own). */
export function touchPanel(o: { editLayout?: () => void } = {}): HTMLElement {
  const slider = ([k, label, step]: (typeof SLIDERS)[number]) =>
    h("label.tp-slider", { "data-k": k }, h("span", null, label), h("output"),
      // (Named here: the label's own control is the <output>, the first labelable element in it.)
      h("input", { type: "range", "aria-label": label, ...(curved(k) ? { min: 0, max: 1, step: 0.01 } : { min: TOUCH_RANGES[k][0], max: TOUCH_RANGES[k][1], step }), oninput: (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        touchSettings.set({ [k]: curved(k) ? sensAt(v) : v });
      } }));
  const toggle = ([k, label]: (typeof SWITCHES)[number]) => k === "gyro" && !gyroHere() ? null :
    h("label.tp-switch", { "data-k": k }, h("span", null, label),
      h("input.switch", { type: "checkbox", role: "switch", onchange: (e) => {
        const on = (e.target as HTMLInputElement).checked;
        if (k === "swapped") touchSettings.swap(on);
        else touchSettings.set({ [k]: on });
      } }));
  const panel = h("div.touch-panel", null,
    h("div.tp-cols", null,
      h("div.tp-sliders", null, ...SLIDERS.map(slider)),
      h("div.tp-side", null,
        ...SWITCHES.flatMap((s) => (s[0] === "gyro" ? [toggle(s), h("p.tp-note", { role: "status" })] : [toggle(s)])),
        h("div.tp-actions", null,
          h("button.btn.btn-sm", { type: "button", onclick: () => (o.editLayout ?? layoutEditor.open)?.() }, "Move buttons"),
          h("button.btn.btn-sm", { type: "button", onclick: () => touchSettings.reset() }, "Reset")))));
  show(panel, touchSettings.get());
  // A panel that was thrown away stops listening once it is collected.
  const ref = new WeakRef(panel);
  const stop = touchSettings.subscribe((s) => {
    const p = ref.deref();
    if (p) show(p, s);
    else stop();
  });
  return panel;
}
