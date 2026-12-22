// A start that fails ends on the error screen instead of a splash that never moves. main.ts is one long module with
// awaits at its top level: whatever throws there (no WebGL, a bug while the map is set up) stops it for good. This, one
// of its first imports, asks for that same module again: import() of a module already loading gives the one instance, and
// a promise that fails when it does. (main.ts isn't imported from a small entry instead: that reorders the build's CSS.)
//
// main.ts shows its own error for a map, replay or room that didn't load and then stops by throwing: that screen stays.
// A script that never arrives is index.html's (#start-failed).
import type { showError } from "./menu";
import { startErrorText } from "./start-error";

export const DISCORD_INVITE = "https://discord.gg/bhoplol";

let screen: typeof showError | null = null;
/** main.ts, once its imports have run: the error screen (before that, index.html's plain text). */
export const setStartErrorScreen = (f: typeof showError): void => void (screen = f);

/** What to show for a start that failed with `e`. */
export function startFailed(e: unknown): void {
  if (document.querySelector("#menu .error-screen")) return;
  const t = startErrorText(e);
  try {
    // No 3D, or half a download: nothing here can run, so the page's own text (index.html #seo: the map, its times, the
    // links) is worth more than an error on an empty screen. Search engines render without WebGL and see this too.
    if (!screen || t.kind !== "other") throw e;
    screen(
      t.title,
      t.detail,
      [
        { label: "Reload", primary: true, onClick: () => location.reload() },
        { label: "Ask on Discord", onClick: () => void open(DISCORD_INVITE, "_blank", "noopener") },
      ],
      { cause: t.cause, back: "home" },
    );
  } catch {
    // The page's text, with the reason above it (index.html .start-failed).
    const el = document.getElementById("start-failed");
    if (!el) return;
    el.querySelector("h2")!.textContent = t.title;
    el.querySelector("p")!.textContent = t.detail;
    document.documentElement.classList.add("start-failed");
  }
}

/** The page's own game script: /src/main.ts on the dev server, /assets/index-<hash>.js in a build. */
const entry = typeof document === "undefined" ? null : document.querySelector<HTMLScriptElement>('script[type="module"][src$="/src/main.ts"], script[type="module"][src*="assets/index-"]');
if (entry) void import(/* @vite-ignore */ entry.src).catch(startFailed);
