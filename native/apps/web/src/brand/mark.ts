// The bunnyhop.lol mark, "Three arches": three hops drawn with the letters' own arch, each higher than the last, on
// shared legs, and the ball at rest after them. THE one source: the page's logo, the icons (tools/scripts/gen-icons.ts),
// the share pictures (apps/api/src/og/cards.ts), the canvases, the Discord art and the print on the bunny's hoodie and
// cape (player/bunny/hop-mark.ts) all read it from here. No DOM and no three.js, so tools and the API can import it.
//
// Units: the wordmark's (brand/word.ts): 1000 an em, y down, the floor at 0, so beside the name it stands on the same
// line and reaches the same height as the b, h and l.

/** The mark's box: x 0..w, y -h..0. */
export const MARK_W = 1075, MARK_H = 708;
/** Stroke of the arches. */
export const MARK_PEN = 118.68;
/** The legs' centre lines, left to right; arch i stands on legs i and i + 1. */
export const MARK_LEGS = [59.34, 296.02, 552.7, 831.38] as const;
/** Height of each arch (its outside). */
export const MARK_TOPS = [300, 490, 708] as const;
export const MARK_BALL = { x: 1004.7, y: -70, r: 70 } as const;

const n = (v: number) => String(+v.toFixed(1));
/** One arch's centre line: up, over, down. Superelliptic shoulders, like the n. */
function archShape(i: number) {
  const x0 = MARK_LEGS[i], x1 = MARK_LEGS[i + 1], w = x1 - x0, top = -(MARK_TOPS[i] - MARK_PEN / 2), spring = top + w / 2, k = top + (w / 2) * 0.58;
  return { x0, x1, mid: (x0 + x1) / 2, top, spring, k, a: x0 + w * 0.22, b: x1 - w * 0.22 };
}

/** Arch i (0..2) as a path to stroke with MARK_PEN, butt ends. */
export function archPath(i: number): string {
  const s = archShape(i);
  return `M${n(s.x0)} 0L${n(s.x0)} ${n(s.spring)}C${n(s.x0)} ${n(s.k)} ${n(s.a)} ${n(s.top)} ${n(s.mid)} ${n(s.top)}C${n(s.b)} ${n(s.top)} ${n(s.x1)} ${n(s.k)} ${n(s.x1)} ${n(s.spring)}L${n(s.x1)} 0`;
}
/** All three arches in one path. */
export const MARK_D = archPath(0) + archPath(1) + archPath(2);

/** Points along arch i's centre line: `leg` steps up a leg, `crown` over each half. `foot`: false ends it at the next
 * arch's leg, which stands there already (one skin where the two share it). */
export function archPoints(i: number, leg = 3, crown = 6, foot = true): [number, number][] {
  const s = archShape(i), out: [number, number][] = [];
  const bez = (p: number[][], t: number): [number, number] => {
    const u = 1 - t, c = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [p.reduce((a, q, j) => a + q[0] * c[j], 0), p.reduce((a, q, j) => a + q[1] * c[j], 0)];
  };
  for (let j = 0; j < leg; j++) out.push([s.x0, (s.spring * j) / leg]);
  for (let j = 0; j < crown; j++) out.push(bez([[s.x0, s.spring], [s.x0, s.k], [s.a, s.top], [s.mid, s.top]], j / crown));
  for (let j = 0; j <= crown; j++) out.push(bez([[s.mid, s.top], [s.b, s.top], [s.x1, s.k], [s.x1, s.spring]], j / crown));
  if (foot) for (let j = leg - 1; j >= 0; j--) out.push([s.x1, (s.spring * j) / leg]);
  return out;
}

/** The mark's shapes for inside an <svg> or <g>, in the mark's units. */
export const markShapes = (line = "currentColor", ball = "#fff"): string =>
  `<path d="${MARK_D}" fill="none" stroke="${line}" stroke-width="${MARK_PEN}"/><circle cx="${MARK_BALL.x}" cy="${MARK_BALL.y}" r="${MARK_BALL.r}" fill="${ball}"/>`;

/** The mark very large, standing on the bottom edge of a w x h picture: the faint one behind a card's text. */
export const backMark = (w: number, h: number): string => {
  const k = Math.min((w * 0.94) / MARK_W, (h * 1.12) / MARK_H);
  return `translate(${n((w - MARK_W * k) / 2)} ${h}) scale(${k.toFixed(4)})`;
};

/** The mark drawing itself arch by arch, then the ball (admin.css .hop-arc animates it; .still shows it whole). */
export const drawnMark = (size = 64, cls = ""): string =>
  `<svg class="hop-arc${cls && ` ${cls}`}" viewBox="${`0 -${MARK_H} ${MARK_W} ${MARK_H}`}" width="${size}" height="${Math.round((size * MARK_H) / MARK_W)}" aria-hidden="true">${[0, 1, 2].map((i) => `<path class="arc-${i}" d="${archPath(i)}" pathLength="1"/>`).join("")}<circle class="arc-dot" cx="${MARK_BALL.x}" cy="${MARK_BALL.y}" r="${MARK_BALL.r}"/></svg>`;

/** The mark's box as a viewBox. */
export const MARK_VIEWBOX = `0 -${MARK_H} ${MARK_W} ${MARK_H}`;

/** The mark for a page (static pages carry this same string: test/brand.test.ts). Bottom of its box = the floor. */
export const LOGO_SVG = `<svg class="logo-mark" viewBox="${MARK_VIEWBOX}" preserveAspectRatio="xMinYMax meet" aria-hidden="true">${markShapes()}</svg>`;

// The same mark on a 16 px grid, for tabs and other places under 24 px: whole-pixel legs, a square-ish ball.
/** [x0, x1, height] of each arch's outside; legs 2 wide, 1 px of air between them. */
const SMALL = [[0, 5, 4], [3, 8, 8], [6, 11, 12]] as const;
/** The 16 px drawing's shapes: x 0..14, y -12..0, one unit a pixel. */
export const markSmallShapes = (line: string, ball = "#fff"): string => {
  const d = SMALL.map(([a, b, h], i) => {
    const c = i ? 1.5 : 1.8, r = b - a - c;
    // Outside with round shoulders, the next arch covers its right one.
    return `M${a} 0V${-h + c}Q${a} ${-h} ${n(a + c)} ${-h}H${n(a + c + r - c)}Q${b} ${-h} ${b} ${-h + c}V0H${b - 2}V${-h + 2}H${a + 2}V0Z`;
  }).join("");
  return `<path d="${d}" fill="${line}"/><circle cx="13" cy="-1" r="1.1" fill="${ball}"/>`;
};
