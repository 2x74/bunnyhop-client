// What the player is told when the game can't start (start.ts): the reason in plain words and what to do about it.
// DOM-free (test/start-error.test.ts).

import { nativeClient } from "./client-bridge";
import { APP_GPU_FIX } from "./gpu-help";

/** main.ts: the browser gave no WebGL context. Tagged, because three.js's own message says nothing a player can use. */
export class WebGLUnavailable extends Error {
  override name = "WebGLUnavailable";
}

export type StartErrorKind = "webgl" | "download" | "other";

export interface StartErrorText {
  kind: StartErrorKind;
  title: string;
  detail: string;
  /** The raw error, small under the text (left out where the text already says it all). */
  cause?: string;
}

/** A module or its CSS that didn't download: Vite's preload helper, then Chromium, Firefox and Safari (update.ts too). */
export const CHUNK_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Failed to load module script/i;

/** `app`: inside the desktop app, which has its own graphics switch and no browser settings. */
export function startErrorText(e: unknown, app = !!nativeClient()): StartErrorText {
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof WebGLUnavailable && app) return { kind: "webgl", title: "The game can't draw 3D right now", detail: APP_GPU_FIX };
  // (After its graphics process died, Chrome refuses 3D until it is closed: nothing to turn on.)
  if (e instanceof WebGLUnavailable && typeof navigator !== "undefined" && /Android|iPhone|iPad/.test(navigator.userAgent))
    return { kind: "webgl", title: "Your browser can't draw 3D right now", detail: "Close the browser completely, then open the game again." };
  if (e instanceof WebGLUnavailable)
    return {
      kind: "webgl",
      title: "Your browser can't draw 3D right now",
      detail: "Turn on graphics acceleration (also called hardware acceleration) in your browser's settings, then restart the browser. If it's already on, try another browser.",
    };
  if (CHUNK_ERROR.test(msg))
    return { kind: "download", title: "The game didn't finish downloading", detail: "Check your connection and reload. If it keeps happening, an ad blocker or a network filter may be stopping it.", cause: msg };
  return { kind: "other", title: "The game couldn't start", detail: "Reload the page. If it happens again, tell us on Discord and include the line below.", cause: msg || undefined };
}
