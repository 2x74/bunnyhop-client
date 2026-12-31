// Touch controls (prototype): on when the device only has touch, or with ?touch=1 for testing on a computer
// (never on bunnyhop.lol itself). They play one style, Mobile (styles.ts StyleDef.touch): its runs go to its own boards,
// and nothing else played this way counts (practice.ts). Wavedash keeps its keyboard-and-mouse notice.
//
// A phone or tablet with a mouse or trackpad connected when the page loads is a computer, any style, where the browser can
// also lock the pointer (Chrome for Android 144 and later). iPhone and iPad browsers can't, whatever is connected, so the
// computer version could never start there and they stay on touch. Decided once per page: a mouse connected later counts
// after a reload.

import { WAVEDASH } from "../platform/env";
import type { StyleId } from "../styles";
import { computerGpu, computerPlatform, pcTextures } from "./phone";

let probed = "";
/** The graphics chip, where this page had to ask (posing); else empty. */
export const probedGpu = (): string => probed;

/** The browser's own pointer lock. touch/lock.ts puts its stand-in on HTMLElement, so this stays true to the browser. */
const realPointerLock = () => typeof Element === "function" && "requestPointerLock" in Element.prototype;
const touchDevice = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && !(matchMedia("(any-pointer: fine)").matches && realPointerLock());
/**
 * A computer's browser posing as a phone (F12 → device view): its system or its graphics give it away, and it gets the
 * computer version. The graphics are only asked where it can happen: a phone without pointer lock (every iPhone) is what
 * it says.
 */
const posing = () => {
  if (computerPlatform(navigator.userAgent, navigator.platform)) return true;
  if (!realPointerLock() || typeof document === "undefined") return false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = (probed = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    const pc = pcTextures(gl.getSupportedExtensions() ?? []);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return pc || computerGpu(gpu);
  } catch {
    return false;
  }
};
const asked = () => {
  try {
    if (/(^|\.)bunnyhop\.lol$/.test(location.hostname)) return false;
    return typeof location !== "undefined" && new URLSearchParams(location.search).get("touch") === "1";
  } catch {
    return false;
  }
};

/** Decided once per page. */
export const TOUCH_PLAY: boolean = !WAVEDASH && (asked() || (touchDevice() && !posing()));

/** The style a phone plays, and whose boards its menus show. */
export const PHONE_STYLE: StyleId = "mobile";

/**
 * The home screen's maps on a phone: easy, short and popular (runners on the live boards, 2026-12-22: bh_aztec 4,948,
 * bhop_ambience 4,843, bhop_2_easy 2,377, bhop_easyhop 1,995, bhop_lol_meadow 1,289), and bhop_bfur (733), one long corridor of
 * strafes, which is what a thumb does best. All under 18 MB. The best looking first.
 */
export const PHONE_MAPS = ["bhop_lol_meadow", "bhop_ambience", "bhop_easyhop", "bh_aztec", "bhop_bfur", "bhop_2_easy"] as const;
