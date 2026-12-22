// The menu's sounds, as the website plays them (web audio/ui.ts): a hover walks up a scale row by row, a press sounds on
// the way down, and confirm, back, map rows and switches sound on the click. The gamepad's and the keyboard's clicks
// count too.
import type { SfxId } from "../../web/src/audio/catalog";

const HOVER = "button, a[href], select, [role=tab], [role=radio], label.rv-check, input[type=checkbox]";
const CLICK = "button, a[href], .mb-row, [role=tab], [role=radio]";
const TEXT_FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, [contenteditable=true]";

/** +2.5% a row, capped at +18%. */
const LADDER_STEP = 0.025;
const LADDER_MAX = 0.18;
/** How far up an element looks for the list it is a row of. */
const LIST_DEPTH = 3;
export const SWITCH_ON = 1.12;
export const SWITCH_OFF = 0.88;

export type PlaySound = (id: SfxId, gain?: number, rate?: number) => void;

/** What a click on `el` sounds like (data-sound="…" overrides). `ui_click` means just the press. */
function clickSound(el: Element): SfxId | null {
  const forced = (el as HTMLElement).dataset?.sound;
  if (forced === "none") return null;
  if (forced) return forced as SfxId;
  if (el.matches(".mb-row")) return "ui_card";
  if (el.matches(".back, [aria-label^='Back'], [aria-label^='Close']")) return "ui_back";
  if (el.matches(".primary, .rv-accent, .menu-btn.primary")) return "ui_confirm";
  if (el.matches("input[type=checkbox], label.rv-check")) return null;
  return "ui_click";
}

/** The state a click gives a toggle-like button, read before its own handler runs; null for other buttons. */
function toggleState(el: Element): boolean | null {
  if (el.matches("[role=radio]")) return el.getAttribute("aria-checked") === "true" ? null : true;
  const checked = el.getAttribute("role") === "switch" ? el.getAttribute("aria-checked") : null;
  const pressed = checked ?? el.getAttribute("aria-pressed");
  if (pressed === "true" || pressed === "false") return pressed !== "true";
  return null;
}

/** Row of `el` in its list: its place among the siblings that sound, or hold something that does. */
function rowIndex(el: Element): number {
  let node: Element = el;
  for (let depth = 0; depth < LIST_DEPTH && node.parentElement; depth++) {
    const parent: Element = node.parentElement;
    const rows = Array.from(parent.children).filter((child) => child.matches(HOVER) || child.querySelector(HOVER));
    if (rows.length > 1) return Math.max(0, rows.indexOf(node));
    node = parent;
  }
  return 0;
}

const ladder = (el: Element): number => 1 + Math.min(LADDER_MAX, LADDER_STEP * rowIndex(el));
const disabled = (el: Element): boolean => (el as HTMLButtonElement).disabled === true;
const closest = (event: Event, selector: string): Element | null =>
  (event.target as Element | null)?.closest?.(selector) ?? null;

export function installUiSounds(play: PlaySound): void {
  let lastHover: Element | null = null;
  let pressed: Element | null = null;
  const hover = (el: Element) => {
    lastHover = el;
    if (!disabled(el) && !el.closest("[hidden]")) play("ui_hover", 1, ladder(el));
  };
  const on = (type: string, listener: (event: Event) => void) => document.addEventListener(type, listener, true);

  on("pointerover", (event) => {
    const el = closest(event, HOVER);
    if (el === lastHover) return;
    if (el) hover(el);
    else lastHover = null;
  });
  on("focusin", (event) => {
    const el = event.target as Element | null;
    if (!el?.matches || el === lastHover || el.matches(TEXT_FIELD)) return;
    if (el.matches(":focus-visible") && el.matches(HOVER)) hover(el);
  });
  on("pointerdown", (event) => {
    pressed = null;
    const pointer = event as PointerEvent;
    if (pointer.button !== 0 || !pointer.isPrimary) return;
    const el = closest(event, CLICK);
    if (!el || disabled(el) || !clickSound(el)) return;
    pressed = el;
    play("ui_press");
  });
  on("click", (event) => {
    const el = closest(event, CLICK);
    const wasPressed = !!el && pressed === el;
    pressed = null;
    if (!el || disabled(el)) return;
    const sound = clickSound(el);
    if (!sound) return;
    const state = sound === "ui_click" ? toggleState(el) : null;
    if (state !== null) play("ui_switch", 1, state ? SWITCH_ON : SWITCH_OFF);
    else if (sound !== "ui_click") play(sound);
    else if (!wasPressed) play("ui_press");
  });
  on("change", (event) => {
    const el = event.target;
    if (el instanceof HTMLInputElement && el.type === "checkbox")
      play("ui_switch", 1, el.checked ? SWITCH_ON : SWITCH_OFF);
    else if (el instanceof HTMLSelectElement) play("ui_switch");
  });
}
