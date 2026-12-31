// The interface font the host draws with (src/ui_font.hpp, ui-font.bin from src/export-ui-font.ts): the website's
// Onest at the HUD's weights.
import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { UI_FONT_WEIGHTS, uiFontFile } from "../src/export-ui-font";
import { TrueTypeFont } from "../src/truetype-font";
import { woff2ToTtf } from "../src/woff2";

const file = new URL("../../web/src/assets/fonts/onest.woff2", import.meta.url);
const font = new TrueTypeFont(woff2ToTtf(new Uint8Array(await readFile(file))));
const glyphOf = (character: string) => font.codes.get(character.codePointAt(0)!)!;

const heights = (character: string, weight: number) => {
  const ys = font.glyph(glyphOf(character), weight).contours.flatMap((contour) => contour.map((point) => point.y));
  return { low: Math.min(...ys), high: Math.max(...ys) };
};

test("letters keep their heights at every weight", () => {
  for (const weight of UI_FONT_WEIGHTS) {
    expect(heights("H", weight).low).toBeCloseTo(0, 0);
    expect(Math.abs(heights("H", weight).high - font.capHeight)).toBeLessThan(2);
    expect(Math.abs(heights("x", weight).high - font.xHeight)).toBeLessThan(2);
    // A composite letter: the accent sits above its base.
    expect(heights("é", weight).high).toBeGreaterThan(heights("e", weight).high + 100);
  }
});

test("heavier weights are wider and their stems thicker", () => {
  const stem = (weight: number) => {
    const xs = font.glyph(glyphOf("l"), weight).contours.flatMap((contour) => contour.map((point) => point.x));
    return Math.max(...xs) - Math.min(...xs);
  };
  expect(stem(500)).toBeLessThan(stem(650));
  expect(stem(650)).toBeLessThan(stem(800));
  expect(font.glyph(glyphOf("a"), 500).advance).toBeLessThan(font.glyph(glyphOf("a"), 800).advance);
});

test("tabular digits are all as wide as each other", () => {
  for (const weight of UI_FONT_WEIGHTS) {
    const widths = [..."0123456789"].map((digit) => font.glyph(font.tabular(glyphOf(digit)), weight).advance);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(2);
  }
});

test("the file holds every letter, the kerning and the weights in order", () => {
  const bytes = uiFontFile(font);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("BHUF");
  expect(view.getUint16(8, true)).toBe(font.unitsPerEm);
  expect(view.getUint16(18, true)).toBe(UI_FONT_WEIGHTS.length);
  const glyphs = view.getUint16(20, true);
  expect(glyphs).toBe(font.codes.size + 10);
  const codes = Array.from({ length: glyphs }, (_, i) => view.getUint16(26 + i * 2, true));
  expect(codes).toEqual([...codes].sort((a, b) => a - b));
  for (const character of "AZaz09Жя→·…") expect(codes).toContain(character.codePointAt(0)!);
  const kerning = 26 + glyphs * 2;
  const pair = (left: string, right: string) =>
    view.getInt8(kerning + (left.charCodeAt(0) - 32) * 95 + right.charCodeAt(0) - 32);
  expect(pair("A", "V") * 2).toBe(font.kerning(glyphOf("A"), glyphOf("V")));
  expect(pair("H", "H")).toBe(0);
  expect(view.getUint16(kerning + 95 * 95, true)).toBe(UI_FONT_WEIGHTS[0]);
});
