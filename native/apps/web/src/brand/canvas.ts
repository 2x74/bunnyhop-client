// The mark and the wordmark on a 2D canvas (the jump and benchmark cards, the replay export's branding).
import { MARK_BALL, MARK_D, MARK_H, MARK_PEN, MARK_W } from "./mark";
import { WORD } from "./word";

type G = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface WordmarkInk { line: string; name: string; ball?: string }
/** The space between the mark and the name, em / 1000. */
const GAP = 250;

/** The wordmark's width at `size` px (its em). */
export const wordmarkWidth = (size: number): number => ((MARK_W + GAP + WORD.width) * size) / 1000;

let paths: { mark: Path2D; name: Path2D; tld: Path2D } | null = null;

/** The mark and "bunnyhop.lol", left edge at x, baseline at y. */
export function drawWordmark(g: G, x: number, y: number, size: number, ink: WordmarkInk): void {
  paths ??= { mark: new Path2D(MARK_D), name: new Path2D(WORD.name), tld: new Path2D(WORD.tld) };
  const s = size / 1000;
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.lineWidth = MARK_PEN;
  g.lineCap = "butt";
  g.lineJoin = "round";
  g.strokeStyle = g.fillStyle = ink.line;
  g.stroke(paths.mark);
  g.fillStyle = ink.ball ?? "#fff";
  g.beginPath();
  g.arc(MARK_BALL.x, MARK_BALL.y, MARK_BALL.r, 0, Math.PI * 2);
  g.fill();
  g.translate(MARK_W + GAP, 0);
  g.fillStyle = ink.name;
  g.fill(paths.name);
  g.fillStyle = ink.line;
  g.fill(paths.tld);
  g.restore();
}

/** The mark very large, one flat faint colour, standing on the bottom edge (mark.ts backMark). */
export function drawBackMark(g: G, w: number, h: number, color: string): void {
  const k = Math.min((w * 0.94) / MARK_W, (h * 1.12) / MARK_H);
  g.save();
  g.translate((w - MARK_W * k) / 2, h);
  g.scale(k, k);
  g.lineWidth = MARK_PEN;
  g.strokeStyle = g.fillStyle = color;
  g.stroke(new Path2D(MARK_D));
  g.beginPath();
  g.arc(MARK_BALL.x, MARK_BALL.y, MARK_BALL.r, 0, Math.PI * 2);
  g.fill();
  g.restore();
}
