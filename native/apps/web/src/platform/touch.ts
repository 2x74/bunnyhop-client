// Phones and tablets: bunnyhopping needs a real keyboard and mouse. A touch-only device gets one plain notice before
// anything else: a link to copy, and "Continue anyway" for a tablet with a keyboard and mouse attached.
//   Wavedash build: on every launch (Wavedash's mobile apps run games that declare no touch or controller controls
//   under an emulated keyboard and mouse).
//   Site: phones play with the touch controls (touch/mode.ts), so only while the server has them off (showPhonesOff).

import { WAVEDASH, WAVEDASH_GAME_URL } from "./env";
import { wavedashCopy } from "./wavedash";
import { h } from "../ui/dom";
import "./touch.css";

let dismissed = false;
/** The device has a coarse pointer and no fine one (a phone or tablet without a mouse). */
export const touchOnly = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;

/** The notice is (or will be) up: onboarding waits (ui/account-state.ts onboardingMaybeNeeded). */
export function desktopNoticePending(): boolean {
  return WAVEDASH && !dismissed && touchOnly();
}

async function copyLink(): Promise<boolean> {
  if (WAVEDASH) return wavedashCopy(WAVEDASH_GAME_URL);
  try {
    await navigator.clipboard.writeText(location.origin + "/");
    return true;
  } catch {
    return false;
  }
}

/** Shows the notice on a touch-only device. */
export function showDesktopNotice(): void {
  if (!desktopNoticePending()) return;
  notice("bunnyhop.lol needs a keyboard and mouse", () => (dismissed = true));
}

/** The Mobile beta is off (GET /config `phones`): there is nothing to go on to. */
export function showPhonesOff(): void {
  if (!document.querySelector("dialog.wd-touch")) notice("bunnyhop.lol on phones is off for now", null);
}

function notice(title: string, onContinue: (() => void) | null): void {
  const d = h("dialog.wd-touch", { "aria-label": title }) as HTMLDialogElement;
  const copy = h("button.btn.primary", { type: "button" }, "Copy the link") as HTMLButtonElement;
  copy.addEventListener("click", () => void copyLink().then((ok) => (copy.textContent = ok ? "Link copied" : "Copy the link")));
  const go = onContinue && h("button.link-btn", { type: "button", onclick: () => (onContinue(), d.close()) }, "Continue anyway");
  // Esc / the back gesture don't skip it by accident.
  d.addEventListener("cancel", (e) => e.preventDefault());
  d.addEventListener("close", () => d.remove());
  d.append(h("h2", null, title), h("p", null, "Open it on a computer to play."), h("div.wd-touch-actions", null, copy, go));
  document.body.append(d);
  d.showModal();
}
