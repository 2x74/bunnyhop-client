// Settings → Mouse & view → Input check measures the browser's input path (the web's input-check/browser-source.ts,
// over the web game's Input class). The desktop client reads input itself and has no source for the check yet, so its
// row stays out of the native settings (settings-gates.ts) and this stands in for the web's screen.
import { toast } from "../../web/src/notify";

export const INPUT_CHECK_WEBSITE_ONLY = "The input check is on the website only.";

export function initInputCheck(): void {}

/** Says why the check can't open here, like the web's screen does when its source is unavailable. */
export function openInputCheck(): string | null {
  toast(INPUT_CHECK_WEBSITE_ONLY);
  return INPUT_CHECK_WEBSITE_ONLY;
}
