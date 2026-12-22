// The mark in motion (motion.css has the CSS-only pieces: the loader, empty and failed states). Every piece starts from
// markup that is already in its final state, moves transform and opacity only, and nothing waits for it. The ball's hops
// are true parabolas: it travels at a steady speed while its height eases by RISE and FALL.
import { archPath, MARK_BALL, MARK_LEGS, MARK_PEN, MARK_TOPS, MARK_VIEWBOX } from "./mark";
import "./motion.css";

const RISE = "cubic-bezier(.333,.667,.667,1)", FALL = "cubic-bezier(.333,0,.667,.333)", GLIDE = "cubic-bezier(.16,1,.3,1)";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** No motion: reduced motion or body.potato. */
const still = () => reduced() || document.body.classList.contains("potato");

/** The mark with each arch and the ball apart, so they can move: `go` carries the ball along, `up` lifts it. */
interface Live { svg: SVGSVGElement; arches: SVGGElement[]; go: SVGGElement; up: SVGGElement; ball: SVGCircleElement }
function liveMark(): Live {
  const t = document.createElement("template");
  t.innerHTML =
    `<svg class="logo-mark" viewBox="${MARK_VIEWBOX}" preserveAspectRatio="xMinYMax meet" aria-hidden="true" overflow="visible">` +
    [0, 1, 2].map((i) => `<g style="transform-box:view-box;transform-origin:${(MARK_LEGS[i] + MARK_LEGS[i + 1]) / 2}px 0px"><path d="${archPath(i)}" fill="none" stroke="currentColor" stroke-width="${MARK_PEN}"/></g>`).join("") +
    `<g style="transform:translate(${MARK_BALL.x}px,${MARK_BALL.y}px)"><g><circle r="${MARK_BALL.r}" fill="#fff" style="transform-origin:0 ${MARK_BALL.r}px"/></g></g></svg>`;
  const svg = t.content.firstChild as SVGSVGElement, g = [...svg.children] as SVGGElement[];
  const go = g[3], up = go.firstElementChild as SVGGElement;
  return { svg, arches: g.slice(0, 3), go, up, ball: up.firstElementChild as SVGCircleElement };
}

/** The ball goes over the arches (`times`, ms each; a fourth hop takes it to its rest), each growing under it as it passes. Returns when it lands. */
function draw(m: Live, times: readonly number[], delay: number): number {
  const total = times.reduce((a, b) => a + b, 0), r = MARK_BALL.r, y = MARK_BALL.y;
  const along: Keyframe[] = [{ offset: 0, transform: `translate(${MARK_LEGS[0]}px,${y}px)` }], lift: Keyframe[] = [], squash: Keyframe[] = [{ offset: 0, transform: "none" }];
  let t = 0;
  times.forEach((d, i) => {
    const a = t / total, b = (t + d) / total, h = i < 3 ? MARK_TOPS[i] + r * 0.6 : r * 1.4;
    along.push({ offset: b, transform: `translate(${i < 3 ? MARK_LEGS[i + 1] : MARK_BALL.x}px,${y}px)` });
    lift.push({ offset: a, transform: "translateY(0)", easing: RISE }, { offset: (a + b) / 2, transform: `translateY(${-h}px)`, easing: FALL });
    squash.push({ offset: a + (b - a) * 0.3, transform: "scale(.94,1.08)" }, { offset: b - (b - a) * 0.2, transform: "scale(.94,1.08)" }, { offset: b, transform: i === times.length - 1 ? "none" : "scale(1.3,.68)" });
    if (i < 3)
      m.arches[i].animate([{ transform: "scaleY(0)", opacity: 0 }, { opacity: 1, offset: 0.15 }, { transform: "scaleY(1.05)", offset: 0.7, easing: "ease-out" }, { transform: "none" }], { duration: d + 40, delay: delay + t, easing: GLIDE, fill: "backwards" });
    t += d;
  });
  lift.push({ offset: 1, transform: "translateY(0)" });
  const o: KeyframeAnimationOptions = { duration: total, delay, fill: "backwards" };
  m.go.animate(along, o);
  m.up.animate(lift, o);
  m.ball.animate(squash, o);
  return delay + total;
}

const SEEN = "bunnyhop:logo-seen";
/** The first visit's logo (the home screen): the mark draws itself and the name comes in beside it, 0.8 s, over a menu
 * that already works. Any later visit, and Potato, have the still one. */
export function logoIntro(word: HTMLElement): void {
  try {
    if (localStorage.getItem(SEEN)) return;
    localStorage.setItem(SEEN, "1");
  } catch {
    return; // no storage: it would play every time
  }
  const mark = word.querySelector(".logo-mark"), name = word.querySelector(".wm-text");
  if (!mark || !name || still()) return;
  const m = liveMark();
  mark.replaceWith(m.svg);
  const end = draw(m, [170, 210, 250, 110], 60);
  m.ball.animate([{ transform: "none" }, { transform: "scale(1.34,.64)", offset: 0.3 }, { transform: "scale(.95,1.06)", offset: 0.65 }, { transform: "none" }], { duration: 220, delay: end }).finished.then(
    () => m.svg.isConnected && m.svg.replaceWith(mark),
    () => {},
  );
  name.animate([{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: 330, easing: GLIDE, fill: "backwards" });
}

/** The loader: the ball goes over the arches and takes one long hop back (motion.css, all on the compositor, so it keeps
 * moving while a map loads). Its size is its font size. */
export function hopLoader(): HTMLElement {
  const el = document.createElement("div");
  el.className = "hop-loader";
  el.setAttribute("aria-hidden", "true");
  const arch = (i: number) => `<svg viewBox="${MARK_VIEWBOX}"><path d="${archPath(i)}" fill="none" stroke="currentColor" stroke-width="${MARK_PEN}"/></svg>`;
  el.innerHTML = `<div class="hl-base">${arch(0)}${arch(1)}${arch(2)}</div>${arch(0)}${arch(1)}${arch(2)}<i class="hl-go"><i><i></i></i></i>`;
  return el;
}

/** The decimal point of the time in `node` (inside `host`), in host's own px: its middle, on the floor of the digits. */
function pointOf(host: HTMLElement, node: Text): { x: number; floor: number; em: number } | null {
  const i = node.data.lastIndexOf(".");
  const box = host.getBoundingClientRect();
  if (i < 0 || !box.height) return null;
  const range = document.createRange();
  range.setStart(node, i);
  range.setEnd(node, i + 1);
  const dot = range.getBoundingClientRect();
  const probe = document.createElement("i");
  probe.style.cssText = "display:inline-block;width:0;height:0";
  host.append(probe);
  const floor = probe.getBoundingClientRect().bottom - box.top;
  probe.remove();
  return { x: dot.left + dot.width / 2 - box.left, floor, em: parseFloat(getComputedStyle(host).fontSize) };
}

/** A ball thrown onto the decimal point from (dx, dy) em away, `h` em over the higher end. It stays as the point. */
function throwBall(host: HTMLElement, p: { x: number; floor: number; em: number }, dx: number, dy: number, h: number, duration: number, delay: number): void {
  const go = document.createElement("i");
  go.className = "time-ball";
  go.setAttribute("aria-hidden", "true");
  go.style.left = `${p.x}px`;
  go.style.top = `${p.floor}px`;
  go.innerHTML = "<i><i></i></i>";
  host.append(go);
  const up = go.firstElementChild!, ball = up.firstElementChild!;
  const top = Math.min(0, dy) - h, rise = Math.sqrt(dy - top), at = rise / (rise + Math.sqrt(-top)), o: KeyframeAnimationOptions = { duration, delay, fill: "backwards" };
  go.animate([{ transform: `translateX(${dx}em)` }, { transform: "none" }], o);
  up.animate([{ transform: `translateY(${dy}em)`, easing: RISE }, { transform: `translateY(${top}em)`, offset: at, easing: FALL }, { transform: "none" }], o);
  ball.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 40, delay, fill: "backwards" });
  ball.animate([{ transform: "scale(.94,1.08)" }, { transform: "scale(1.6,.6)", offset: 0.28 }, { transform: "scale(.94,1.08)", offset: 0.62 }, { transform: "none" }], { duration: 230, delay: delay + duration - 10 });
}

/** A personal best: the ball drops in as the time's own decimal point once the digits have locked. */
export function bestBall(time: HTMLElement, node: Text): void {
  if (still()) return;
  const p = pointOf(time, node);
  if (p) throwBall(time, p, -2.6, -0.6, 0.7, 380, 290);
}

/** The world record: the mark draws itself beside the time, and its ball leaps from the last arch into the decimal point. */
export function recordMark(time: HTMLElement, node: Text): void {
  time.querySelector(".time-ball")?.remove();
  const p = pointOf(time, node);
  if (!p) return;
  const m = liveMark();
  m.svg.classList.add("wr-mark");
  m.svg.style.top = `${p.floor}px`;
  time.append(m.svg);
  if (still()) return;
  const end = draw(m, [160, 190, 230], 120);
  // Its ball is the time's from here on.
  m.ball.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1, delay: end, fill: "forwards" });
  const leg = p.x / p.em - (-1.375 + MARK_LEGS[3] / 1000); // (.wr-mark's left edge: motion.css)
  throwBall(time, p, -leg, 0, 1.1, 400, end);
}

/** Play into a map: the button gives, and the menu's ball leaps from it to the start of the loading line. 240 ms, over a
 * load that is already running. */
export function leapIntoMap(menu: HTMLElement): void {
  if (still()) return;
  const dot = menu.querySelector<HTMLElement>(".hop-ind.on .hop-dot");
  const pressed = document.activeElement as HTMLElement | null;
  if (pressed && menu.contains(pressed)) pressed.animate([{ scale: "1" }, { scale: ".97", offset: 0.4 }, { scale: "1" }], { duration: 150, easing: "ease-out" });
  const b = dot?.getBoundingClientRect();
  if (!dot || !b?.width || !innerHeight) return;
  dot.style.visibility = "hidden";
  const go = document.createElement("i");
  go.className = "leap-ball";
  go.setAttribute("aria-hidden", "true");
  go.innerHTML = "<i></i>";
  go.style.cssText = `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.width}px`;
  document.body.append(go);
  const dx = -b.left, dy = innerHeight - b.top - b.width, h = 70, up = Math.sqrt(h), at = up / (up + Math.sqrt(h + dy));
  go.animate([{ transform: "none" }, { transform: `translateX(${dx}px)` }], { duration: 240, fill: "forwards" });
  const a = (go.firstElementChild as HTMLElement).animate([{ transform: "none", easing: RISE }, { transform: `translateY(${-h}px)`, offset: at, easing: FALL }, { transform: `translateY(${dy}px)` }], { duration: 240, fill: "forwards" });
  a.finished.then(() => go.remove(), () => go.remove());
}
