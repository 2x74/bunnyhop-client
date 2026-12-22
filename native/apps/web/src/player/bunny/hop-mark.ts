// The site's mark (brand/mark.ts, three arches and the ball) as skins on a garment: the hoodie's back and chest print
// (mesh.ts) and the Cape's sewn one (backs.ts). They read it from here, so the shape is the brand's in one place.
import { archPoints, MARK_BALL, MARK_H, MARK_PEN, MARK_W } from "../../brand/mark";

type V3 = [number, number, number];
/** The mark's height for a width of 1. */
export const MARK_ASPECT = MARK_H / MARK_W;

/**
 * `on(x, y, ball)` puts a point of the mark on the cloth: x from -0.5 (the first leg) to 0.5 (the ball), y up from the
 * middle, both in widths of the mark; `ball` for the ball's own skin, which lies a hair over the arches'. Each arch is a
 * ribbon [outer edge, inner edge], the ball a fan of rings. `leg`: steps up a straight leg (more on cloth that folds).
 */
export function hopMark(on: (x: number, y: number, ball: boolean) => V3, leg = 2, crown = 6): { arches: [V3[], V3[]][]; ball: V3[][] } {
  const at = (x: number, y: number, ball = false) => on(x / MARK_W - 0.5, (-y - MARK_H / 2) / MARK_W, ball);
  const arches = [0, 1, 2].map((i): [V3[], V3[]] => {
    // (An arch ends where it meets the next one's leg: that leg is the next ribbon's.)
    const pts = archPoints(i, leg, crown, i === 2);
    const edge = (side: number) =>
      pts.map(([x, y], k) => {
        const [nx, ny] = pts[Math.min(pts.length - 1, k + 1)], [px, py] = pts[Math.max(0, k - 1)];
        const l = Math.hypot(nx - px, ny - py) || 1;
        return at(x + ((ny - py) / l) * (MARK_PEN / 2) * side, y - ((nx - px) / l) * (MARK_PEN / 2) * side);
      });
    return [edge(1), edge(-1)];
  });
  const ball = [0, 1].map((r) =>
    Array.from({ length: 12 }, (_, k) => {
      const a = (k / 12) * Math.PI * 2;
      return at(MARK_BALL.x + Math.cos(a) * MARK_BALL.r * r, MARK_BALL.y + Math.sin(a) * MARK_BALL.r * r, true);
    }),
  );
  return { arches, ball };
}
