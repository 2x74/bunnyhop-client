// Build-time only: the website's interface font (Onest, assets/fonts/onest.woff2) as plain outlines at the weights the
// game-drawn interface uses. src/ui_font.hpp reads ui-font.bin and draws each letter at its real pixel size, so text
// looks the same on Windows, Linux and macOS and matches the menus.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TrueTypeFont, type Point } from "./truetype-font";
import { woff2ToTtf } from "./woff2";

export const UI_FONT_WEIGHTS = [500, 650, 800] as const;
/** "BHUF", then the layout's version. */
const MAGIC = 0x46554842;
const VERSION = 1;
const FIRST_KERNED = 32;
const LAST_KERNED = 126;
/** Font units in one step of a kerning byte, so "//" fits. */
const KERNING_UNIT = 2;
/** Advances are stored in eighths of a font unit. */
const ADVANCE_STEPS = 8;
/** The digits that are all as wide as each other sit in the private use area, after the real code points. */
const TABULAR_ZERO = 0xe000;

class Writer {
  private bytes: number[] = [];

  get length(): number {
    return this.bytes.length;
  }

  u8(value: number): void {
    this.bytes.push(value & 0xff);
  }

  i16(value: number): void {
    const rounded = Math.round(value);
    if (rounded < -32768 || rounded > 65535) throw Error("UI font value does not fit 16 bits");
    this.u8(rounded);
    this.u8(rounded >> 8);
  }

  u32(value: number): void {
    this.i16(value & 0xffff);
    this.i16(value >>> 16);
  }

  append(other: Writer): void {
    for (const byte of other.bytes) this.bytes.push(byte);
  }

  result(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });

/** A contour as quadratic curves: its start, then a control point and an end for each. */
function writeContour(out: Writer, contour: Point[]): void {
  const first = contour.findIndex((point) => point.on);
  const start = first >= 0 ? contour[first] : middle(contour[contour.length - 1], contour[0]);
  const rest = first >= 0 ? [...contour.slice(first + 1), ...contour.slice(0, first), start] : [...contour, start];
  const curves: [Point, Point][] = [];
  let from = start;
  let control: Point | null = null;
  for (const point of rest) {
    if (!point.on) {
      if (control) {
        const joint = middle(control, point);
        curves.push([control, joint]);
        from = joint;
      }
      control = point;
      continue;
    }
    curves.push([control ?? middle(from, point), point]);
    from = point;
    control = null;
  }
  out.i16(curves.length);
  out.i16(start.x);
  out.i16(start.y);
  for (const [bend, end] of curves) {
    for (const value of [bend.x, bend.y, end.x, end.y]) out.i16(value);
  }
}

/** Glyph `i` of every weight belongs to `codes[i]`. */
function glyphCodes(font: TrueTypeFont): { code: number; glyph: number }[] {
  const real = [...font.codes].map(([code, glyph]) => ({ code, glyph })).sort((a, b) => a.code - b.code);
  const digits = Array.from({ length: 10 }, (_, digit) => ({
    code: TABULAR_ZERO + digit,
    glyph: font.tabular(font.codes.get(48 + digit)!),
  }));
  return [...real.filter(({ code }) => code < TABULAR_ZERO), ...digits];
}

function writeKerning(out: Writer, font: TrueTypeFont): void {
  for (let left = FIRST_KERNED; left <= LAST_KERNED; left++) {
    for (let right = FIRST_KERNED; right <= LAST_KERNED; right++) {
      const units = font.kerning(font.codes.get(left)!, font.codes.get(right)!) / KERNING_UNIT;
      if (units < -128 || units > 127) throw Error("UI font kerning does not fit 8 bits");
      out.u8(Math.round(units));
    }
  }
}

/**
 * ui-font.bin, little endian: the header, the code points in order, ASCII kerning, then for each weight its glyphs'
 * advances and outline offsets and the outlines themselves.
 */
export function uiFontFile(font: TrueTypeFont): Uint8Array {
  const glyphs = glyphCodes(font);
  const out = new Writer();
  out.u32(MAGIC);
  out.u32(VERSION);
  for (const value of [font.unitsPerEm, font.ascent, font.descent, font.xHeight, font.capHeight]) out.i16(value);
  out.i16(UI_FONT_WEIGHTS.length);
  out.i16(glyphs.length);
  out.i16(FIRST_KERNED);
  out.i16(LAST_KERNED);
  for (const { code } of glyphs) out.i16(code);
  writeKerning(out, font);
  for (const weight of UI_FONT_WEIGHTS) {
    const outlines = new Writer();
    out.i16(weight);
    for (const { glyph } of glyphs) {
      const { advance, contours } = font.glyph(glyph, weight);
      out.i16(advance * ADVANCE_STEPS);
      out.u32(outlines.length);
      outlines.i16(contours.length);
      for (const contour of contours) writeContour(outlines, contour);
    }
    out.u32(outlines.length);
    out.append(outlines);
  }
  return out.result();
}

export async function exportUiFont(out: string, fontFile: string): Promise<number> {
  const font = new TrueTypeFont(woff2ToTtf(new Uint8Array(await readFile(fontFile))));
  await writeFile(join(out, "ui-font.bin"), uiFontFile(font));
  return font.codes.size;
}
