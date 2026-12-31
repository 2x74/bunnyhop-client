// Browser shortcuts while playing. The game cancels the presses it has bound (input.ts), but not their key repeats, and
// no unbound key: with crouch on Ctrl, holding F, H, P, O, L or U opened the browser's find bar, history, print, open,
// address bar or page source mid-run; Alt or F10 moved the keyboard to the browser's menu (Windows, Linux); "/" and "'"
// open Firefox's quick find. DOM-free (test/browser-keys.test.ts). Only the browser's own action is cancelled: input.ts
// has read the key by then, so what is played and recorded doesn't change.

export type KeyLike = Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** F11 (fullscreen) and F12 (developer tools) stay the browser's. */
const ALONE = new Set(["F1", "F3", "F6", "F7", "F10", "Tab", "AltLeft", "AltRight"]);
/** Firefox's quick find, by the character: the key sits elsewhere on other layouts. */
const QUICK_FIND = new Set(["/", "'"]);
/** Ctrl+Shift with these: developer tools. */
const DEV_TOOLS = new Set(["KeyI", "KeyJ", "KeyC", "KeyK"]);

/** The browser would act on this key, and while the game has the mouse it shouldn't. */
export function browserShortcut(e: KeyLike): boolean {
  if (ALONE.has(e.code)) return !e.ctrlKey && !e.metaKey; // (Ctrl+Tab still switches tabs)
  if (e.metaKey || e.altKey) return false; // the system's, or AltGr typing a character
  if (!e.ctrlKey) return QUICK_FIND.has(e.key);
  if (e.shiftKey && DEV_TOOLS.has(e.code)) return false;
  return /^(Key[A-Z]|Digit\d|Slash|Quote)$/.test(e.code);
}

/**
 * Autofill (Chrome's, Edge's, Safari's) and some password managers fire "keydown" and "keyup" as plain events, with no
 * `code` and no `key`: there is no key in them, and any handler that looks at it throws. Stopped here, before every
 * handler of the page: call it before anything else listens for keys on window. (A phone keyboard's keys have both, as
 * empty text or "Unidentified", and go on.)
 */
export function dropKeylessEvents(target: EventTarget): void {
  const drop = (ev: Event) => {
    const e = ev as Partial<KeyboardEvent>;
    if (typeof e.code !== "string" || typeof e.key !== "string") ev.stopImmediatePropagation();
  };
  for (const type of ["keydown", "keyup", "keypress"]) target.addEventListener(type, drop, true);
}

/**
 * Cancels them while `playing()`. Bubble phase on window, so every handler of the game's own has had the key first and
 * none finds it already handled. `typing()`: a text field has the keyboard (the chat, also one this very press opened).
 */
export function guardBrowserKeys(target: EventTarget, playing: () => boolean, typing: () => boolean): void {
  const guard = (ev: Event) => {
    const e = ev as KeyboardEvent;
    // (The menu opens as Alt comes up again.)
    if (ev.type === "keyup" && !e.code.startsWith("Alt")) return;
    if (playing() && !typing() && browserShortcut(e)) e.preventDefault();
  };
  target.addEventListener("keydown", guard);
  target.addEventListener("keyup", guard);
}
