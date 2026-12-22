// The game drawn without the graphics card, or not at all: where the switch is. A browser has a setting for it; the
// desktop app has its own (F10), and no browser settings page. DOM-free (test/start-error.test.ts).
import { nativeClient } from "./client-bridge";

export const APP_GPU_FIX = "Press F10, set GPU backend to Automatic and restart the app. If it already is, update your graphics driver.";

/** The one-time toast for a software renderer (gfx-auto.ts) and what its How says. */
export function softwareGpuText(tuned: boolean, app = !!nativeClient()): { text: string; how: string } {
  if (app) return { text: `The game isn't using your graphics card${tuned ? ", so graphics are on Lowest" : ""}. It runs much faster with it.`, how: APP_GPU_FIX };
  return {
    text: tuned
      ? "Your browser isn't using your graphics card, so graphics are on Lowest. Turn on hardware acceleration for much higher FPS."
      : "Your browser isn't using your graphics card. Turn on hardware acceleration for much higher FPS.",
    how: "In your browser's settings, search for “hardware acceleration”, turn it on, then restart the browser.",
  };
}
