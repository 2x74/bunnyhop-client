// The site's icons as SVG, from the mark (mark.ts). tools/scripts/gen-icons.ts rasterises them.
import { MARK_BALL, MARK_H, MARK_W, markShapes, markSmallShapes } from "./mark";
import { WORD } from "./word";

/** The tile, the arches and the ball: the page's ink, amber and white. */
export const ICON_INK = "#17171a", ICON_LINE = "#ffb43c", ICON_BALL = "#ffffff";

/** Under 24 px: the pixel drawing on its own 16 px tile (also the SVG favicon: tabs show it at 16). */
export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3.2" fill="${ICON_INK}"/><g transform="translate(1 14)">${markSmallShapes(ICON_LINE, ICON_BALL)}</g></svg>`;

export interface IconLook { bg?: string | null; line?: string; ball?: string; /** Corner radius, of 512. */ radius?: number; /** Width of the mark, share of the tile. */ size?: number }
/** The mark alone at size `w`, its box's centre at (cx, cy). The eye's centre sits left of the box's: the ball is light. */
export const markAt = (cx: number, cy: number, w: number, line = ICON_LINE, ball = ICON_BALL): string => {
  const s = w / MARK_W;
  return `<g transform="translate(${+(cx - w / 2 + MARK_BALL.r * s * 0.35).toFixed(3)} ${+(cy + (MARK_H * s) / 2).toFixed(3)}) scale(${+s.toFixed(5)})">${markShapes(line, ball)}</g>`;
};
/** A square icon, 512 units. */
export function iconSvg(o: IconLook = {}): string {
  const bg = o.bg === undefined ? ICON_INK : o.bg;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg ? `<rect width="512" height="512" rx="${o.radius ?? 112}" fill="${bg}"/>` : ""}${markAt(256, 256, 512 * (o.size ?? 0.66), o.line, o.ball)}</svg>`;
}

/** Mark and "bunnyhop.lol" on one line as an <svg>, drawn (no font needed), `size` the em in px. Its box runs from just
 * over the letters to under the p; the floor is 0.23 em up from the bottom. `mark`: other shapes in the mark's place. */
export function wordmarkSvg(size: number, o: { line?: string; name?: string; ball?: string; mark?: string; style?: string; cls?: string } = {}): string {
  const line = o.line ?? ICON_LINE, x = MARK_W + 250, w = x + WORD.width, up = 740, down = 230;
  return `<svg xmlns="http://www.w3.org/2000/svg"${o.cls ? ` class="${o.cls}"` : ""} width="${+((w * size) / 1000).toFixed(2)}" height="${+(((up + down) * size) / 1000).toFixed(2)}" viewBox="0 -${up} ${w} ${up + down}" style="display:block;overflow:visible${o.style ? `;${o.style}` : ""}">${o.mark ?? markShapes(line, o.ball ?? ICON_BALL)}<g transform="translate(${x} 0)"><path d="${WORD.name}" fill="${o.name ?? "#efe9dd"}"/><path d="${WORD.tld}" fill="${line}"/></g></svg>`;
}
