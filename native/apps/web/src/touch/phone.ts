// Is it really a phone? The Mobile style is assisted, so a computer must not play it. DOM-free: the page asks before it turns
// the touch controls on (mode.ts), and the server asks again for every Mobile run (apps/api/src/runs.ts). A browser's phone
// view (F12) copies the screen, the touch and the user agent of a phone, but not its graphics chip. Everything here is the
// page's own word: it stops a computer posing as a phone with what a browser offers, not a rewritten client.

/** What the page says about the device, sent with a run (api.ts submitRun). */
export interface PhoneReport {
  /** The WebGL renderer; empty when the browser doesn't say. */
  gpu: string;
  /** navigator.maxTouchPoints. */
  points: number;
  /** navigator.platform: F12's phone view and a changed user agent leave it alone. Absent: an older page. */
  platform?: string;
  /** The graphics take a computer's compressed textures and not a phone's (pcTextures). */
  pc?: boolean;
}

/** A computer's graphics, or its processor doing their work (SwiftShader, llvmpipe: no phone's browser has them). "Apple GPU" is Safari's word for all of Apple's, a Mac's as well, so it says nothing. */
const COMPUTER_GPU = /NVIDIA(?!.*Tegra)|GeForce|Quadro|Radeon|\bIntel\b|Iris|Direct3D|D3D1[12]|ANGLE Metal|Apple M\d|Parallels|VMware|VirtualBox|SwiftShader|llvmpipe|Basic Render/i;
const PHONE_GPU = /Adreno|Mali|Immortalis|PowerVR|Xclipse|Maleoon|Tegra|Apple GPU/i;
const PHONE_UA = /Android|iPhone|iPad|iPod/;
/** The desktop app (also in its user agent: run-client.ts). */
const APP_UA = /BunnyhopClient\/|bunnyhop-client\/|Electron\//i;

/**
 * The system under a browser that calls itself a phone. Chrome on Android always says "Linux armv81", an iPhone "iPhone".
 * An iPad says "MacIntel" and calls itself a Mac or an iPad, so a Mac is only wrong under an iPhone's or Android's name.
 */
export const computerPlatform = (ua: string | null, platform: string): boolean =>
  /^Win/i.test(platform) || (/Android|iPhone|iPod/.test(ua ?? "") && /^Mac|x86_64|i[36]86/i.test(platform));

/**
 * S3TC without ASTC: every Windows browser (Direct3D has no ASTC) and most Linux ones, whatever name the chip is given.
 * Phones have had ASTC for ten years, and hardly any has S3TC. `extensions`: getSupportedExtensions().
 */
export const pcTextures = (extensions: readonly string[]): boolean =>
  extensions.includes("WEBGL_compressed_texture_s3tc") && !extensions.includes("WEBGL_compressed_texture_astc");

export const computerGpu = (gpu: string): boolean => COMPUTER_GPU.test(gpu);

/** The browser calls itself a phone or tablet. Its own word, so never enough for a Mobile run (fromPhone). */
export const phoneAgent = (ua: string | null): boolean => PHONE_UA.test(ua ?? "") && !APP_UA.test(ua ?? "");

export function parsePhoneReport(v: unknown): PhoneReport | null {
  const o = v as Partial<PhoneReport> | null;
  if (!o || typeof o !== "object" || typeof o.gpu !== "string" || !Number.isInteger(o.points) || o.points! < 0) return null;
  return {
    gpu: o.gpu.slice(0, 200),
    points: Math.min(o.points!, 100),
    ...(typeof o.platform === "string" ? { platform: o.platform.slice(0, 40) } : null),
    ...(o.pc === true ? { pc: true } : null),
  };
}

/**
 * True when a run's upload can come from a phone or tablet. A tablet may ask for the desktop site and then calls itself a
 * Mac or Linux: its touch screen and graphics still say what it is.
 */
export function fromPhone(ua: string | null, r: PhoneReport | null): boolean {
  if (!r || r.points < 1 || APP_UA.test(ua ?? "") || computerGpu(r.gpu) || r.pc || computerPlatform(ua, r.platform ?? "")) return false;
  return PHONE_UA.test(ua ?? "") || (r.points > 1 && PHONE_GPU.test(r.gpu));
}
