// Counter-Strike crosshair share codes, read into our crosshair (Settings → Crosshair → Share). Reading only: ours goes
// out as console lines (crosshairLines), since CS can't hold everything ours has. DOM-free (test/crosshair-code.test.ts).
//
// Three kinds of code are around. "CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx" (18 bytes) from CS:GO and CS2 until autumn 2026:
// version 1 has CS:GO's units (tenths, a screen 480 high), versions 3 and 4 pixels at a given screen height. Since then
// CS2 makes "CS" + 44 characters (32 bytes), pixels too. Each is a base 57 number, least significant character first,
// whose first byte is the sum of the others.

import type { Prefs } from "./ui/settings";

type Crosshair = Prefs["crosshair"];

const LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789";
const CODE = /\bCSGO(?:-[A-Za-z2-9]{5}){5}(?![\w-])|\bCS[A-Za-z2-9]{44}(?!\w)/;
/** cl_crosshaircolor 0 to 4; 5 is the code's own colour. */
const PRESETS = [[250, 50, 50], [50, 250, 50], [250, 250, 50], [50, 50, 250], [50, 250, 250]];

/** The code's bytes, or null when it isn't one (a letter codes don't use, a wrong checksum). */
function bytesOf(code: string): Uint8Array | null {
  const legacy = code.startsWith("CSGO-");
  const digits = code.slice(legacy ? 5 : 2).replaceAll("-", "");
  let n = 0n;
  for (const c of [...digits].reverse()) {
    const v = LETTERS.indexOf(c);
    if (v < 0) return null;
    n = n * 57n + BigInt(v);
  }
  const bytes = new Uint8Array(legacy ? 18 : 32);
  for (let i = bytes.length - 1; i >= 0; i--, n >>= 8n) bytes[i] = Number(n & 0xffn);
  if (n) return null;
  return bytes.subarray(1).reduce((a, x) => a + x, 0) % 256 === bytes[0] ? bytes : null;
}

const int8 = (v: number) => (v << 24) >> 24;
const hex = (rgb: ArrayLike<number>) => `#${Array.from(rgb, (v) => v.toString(16).padStart(2, "0")).join("")}`;
const within = (v: number, lo: number, hi: number, step: number) => Math.min(hi, Math.max(lo, Math.round(v / step) * step));

/** The code in `text` as our crosshair on a screen `height` CSS pixels high; null when there's no code we can read. */
export function crosshairFromCode(text: string, height: number): Crosshair | null {
  const code = CODE.exec(text)?.[0];
  const b = code ? bytesOf(code) : null;
  if (!b) return null;
  const v = b[1];
  if (b.length === 32) {
    const h = b[2] | (b[3] << 8);
    if (v !== 1 || !h) return null;
    return ours({ style: b[4] & 0x1f, dot: !!(b[4] & 0x40), t: !!(b[4] & 0x80), rgb: b.subarray(5, 8), alpha: b[8], outline: b[13] >>> 6 > 0, thickness: b[13] & 0x3f, gap: ((b[14] | (b[15] << 8)) << 16) >> 16, length: b[16], scale: height / h });
  }
  if (v === 1) {
    const flags = b[13] >> 4;
    const color = b[10] & 7;
    const scale = height / 480;
    // (CS:GO draws the arms 4 px off the centre at gap 0, and 200 of 255 opaque without its own alpha.)
    return ours({ style: (b[13] & 0xf) >> 1, dot: !!(flags & 1), t: !!(flags & 8), rgb: PRESETS[color] ?? b.subarray(4, 7), alpha: flags & 4 ? b[7] : 200, outline: !!(b[10] & 8), thickness: b[12] / 10, gap: (int8(b[2]) / 10 + 4) / scale, length: b[14] / 10, scale });
  }
  if (v === 3 || v === 4) {
    const h = b[14] | (b[15] << 8);
    if (!h) return null;
    const packed = (b[10] | (b[11] << 8) | (b[12] << 16) | (b[13] << 24)) >>> 0;
    return ours({ style: b[2] & 0xf, dot: !!(b[2] & 0x40), t: !!(b[2] & 0x80), rgb: b.subarray(3, 6), alpha: b[6], outline: v === 3 ? !!(b[2] & 0x20) : ((b[13] >> 4) & 3) > 0, thickness: (packed >>> 23) & 0x1f, gap: b[7], length: b[8], scale: height / h });
  }
  return null;
}

function ours(c: { style: number; dot: boolean; t: boolean; rgb: ArrayLike<number>; alpha: number; outline: boolean; thickness: number; gap: number; length: number; scale: number }): Crosshair {
  const round = c.style === 1 || c.style === 3;
  // Ours has no dot in the T.
  const style = c.style === 6 || (c.length === 0 && c.dot) ? "dot" : round ? "circle" : c.t ? "t" : c.dot ? "cross-dot" : "cross";
  return {
    style,
    color: hex(c.rgb),
    size: within(c.length * c.scale, 1, 20, 1),
    thickness: within(c.thickness * c.scale, 1, 6, 0.5),
    gap: within(c.gap * c.scale, 0, 16, 1),
    outline: c.outline,
    alpha: within(c.alpha / 255, 0.2, 1, 0.05),
  };
}

/** A crosshair as console lines on one line, to send to a friend (the Share box and the console both take them). */
export function crosshairLines(c: Crosshair): string {
  return [
    `cl_crosshairstyle ${c.style}`,
    `cl_crosshaircolor ${c.color}`,
    `cl_crosshairsize ${c.size}`,
    `cl_crosshairthickness ${c.thickness}`,
    `cl_crosshairgap ${c.gap}`,
    `cl_crosshairalpha ${Math.round(c.alpha * 255)}`,
    `cl_crosshair_drawoutline ${c.outline ? 1 : 0}`,
  ].join("; ");
}

/** Whether `text` has crosshair console lines in it. */
export const hasCrosshairLines = (text: string): boolean => /\bcl_crosshair\w+\s+\S/i.test(text);
