// Build-time only: the map medals (web medals.ts medalSvg) as one picture the game draws them from: a carrot in bronze,
// silver, gold and diamond, the dashed outline of one still to earn, and the record's crown alone.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

/** src/medal_sheet.hpp reads this layout: cells of this many pixels, three to a row. */
export const MEDAL_CELL = 256;
export const MEDAL_COLUMNS = 3;
export const MEDAL_ROWS = 2;
/** The drawings are 24 units wide; one unit is left free on every side for their outlines. */
const VIEW_BOX = "-1 -1 26 26";

interface Look {
  light: string;
  mid: string;
  dark: string;
}
const LOOKS: Look[] = [
  { light: "#f6c896", mid: "#c9824a", dark: "#8f5328" },
  { light: "#f4f6fa", mid: "#c5ccd8", dark: "#8d96a6" },
  { light: "#ffe9a3", mid: "#f2b628", dark: "#c98a1c" },
  { light: "#d6fbff", mid: "#5cc8ff", dark: "#7a4dff" },
];
const ROOT =
  "M17.2 7c2 2 1.7 4.7-.5 6.8-3.5 3.2-7.8 5.9-12.9 7.9-.9.4-1.5-.3-1.2-1.1C4.5 15.5 7.2 11 10.3 7.5c2.1-2.3 " +
  "4.9-2.5 6.9-.5z";
const LEAVES = "M16.5 7.5c-.4-2.4 1-4.9 2.5-5.9.9 1.5.8 3-.1 4.3 1.3-1 2.8-1.1 4.2-.3-1 1.6-3.2 3-5.7 2.8z";
const CROWN = "M5.6 7.2L4.3 1.9l3.3 2L9.8.4l2.3 3.5 3.3-2-1.3 5.3z";
/** The card's cream, which the dashed outline takes its colour from. */
const CREAM = "#efe9dd";

function carrot(look: Look, id: string): string {
  return (
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${look.light}"/>` +
    `<stop offset=".55" stop-color="${look.mid}"/><stop offset="1" stop-color="${look.dark}"/></linearGradient></defs>` +
    `<g fill="url(#${id})" stroke="${look.dark}" stroke-width=".9" stroke-linejoin="round">` +
    `<path d="${LEAVES}"/><path d="${ROOT}"/></g>` +
    `<path d="M10.8 9.3l2.3 2M8.2 12.9l1.9 1.7M13.6 14.8l-1.3-1.2M6 16.5l1.2 1" stroke="#140f0a" ` +
    `stroke-opacity=".47" stroke-width="1" stroke-linecap="round"/>` +
    `<path d="M11.3 8.7c1.2-1.3 2.6-1.9 3.8-1.7" stroke="#fff" stroke-opacity=".7" stroke-width=".8" ` +
    `stroke-linecap="round" fill="none"/>`
  );
}

const outline =
  `<g fill="none" stroke="${CREAM}" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="2 2.2" ` +
  `stroke-linejoin="round"><path d="${LEAVES}"/><path d="${ROOT}"/></g>`;
const crown =
  `<path d="${CROWN}" transform="rotate(-14 9.8 4)" fill="#ffd45e" stroke="#8a5a10" stroke-width=".5" ` +
  `stroke-linejoin="round"/>`;

/** The whole sheet, in the order of src/medal_sheet.hpp MedalPicture. */
export function medalSheetSvg(): string {
  const cells = [...LOOKS.map((look, i) => carrot(look, `look-${i}`)), outline, crown];
  const width = MEDAL_CELL * MEDAL_COLUMNS;
  const height = MEDAL_CELL * MEDAL_ROWS;
  const placed = cells.map((drawing, i) => {
    const x = (i % MEDAL_COLUMNS) * MEDAL_CELL;
    const y = Math.floor(i / MEDAL_COLUMNS) * MEDAL_CELL;
    return `<svg x="${x}" y="${y}" width="${MEDAL_CELL}" height="${MEDAL_CELL}" viewBox="${VIEW_BOX}">${drawing}</svg>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${placed.join("")}</svg>`;
}

interface Rendered {
  pixels: Uint8Array;
  free(): void;
}
type ResvgClass = new (svg: string) => { render(): Rendered; free(): void };

/** The sheet's pixels: RGBA, top row first, colours multiplied by their opacity (as resvg gives them). */
export function medalSheetPixels(Resvg: ResvgClass): Uint8Array {
  const rasterizer = new Resvg(medalSheetSvg());
  const image = rasterizer.render();
  const pixels = Uint8Array.from(image.pixels);
  image.free();
  rasterizer.free();
  if (pixels.length !== MEDAL_CELL * MEDAL_COLUMNS * MEDAL_CELL * MEDAL_ROWS * 4)
    throw Error("The medal sheet rendered at the wrong size");
  return pixels;
}

/** Writes medals.bin.z, the packed pixels. */
export async function exportMedals(out: string, Resvg: ResvgClass): Promise<void> {
  await writeFile(join(out, "medals.bin.z"), deflateSync(medalSheetPixels(Resvg), { level: 9 }));
}
