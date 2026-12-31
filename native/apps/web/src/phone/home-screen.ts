// "Play full screen" on an iPhone's front screen: Safari there gives no page full screen, but the game opened from the
// Home Screen has no bars (site.webmanifest). A card with the two taps, until it is closed once. Never in the Home Screen
// app itself, where the browser has full screen of its own (play-lock.ts), or in another app's browser (a link opened in
// TikTok), which can't add to the Home Screen.

import { fullscreenSupported } from "../play-lock";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { homeScreenTip } from "./logic";

const KEY = "bunnyhop:home-screen-tip";

const installed = () => (navigator as { standalone?: boolean }).standalone === true || !matchMedia("(display-mode: browser)").matches;

function dismissed(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return true; // nowhere to keep the answer: it would come back every time
  }
}

/** The card, or null where it has nothing to say. */
export function homeScreenCard(): HTMLElement | null {
  if (!homeScreenTip({ ua: navigator.userAgent, fullscreen: fullscreenSupported(), installed: installed(), dismissed: dismissed() })) return null;
  const close = () => {
    localStorage.setItem(KEY, "1");
    el.remove();
  };
  const el = h(
    "aside.ph-tip",
    { "aria-label": "Play full screen" },
    h("div", null, h("b", null, "Play full screen"), h("p", null, "Tap ", icon("shareIos", { size: "1.05rem" }), " Share, then Add to Home Screen")),
    h("button.ph-tip-x", { type: "button", "aria-label": "Close", onclick: close }, icon("close", { size: "1rem" })),
  );
  return el;
}
