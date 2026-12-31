// The heart on a run (leaderboard rows, the home screen's most liked, the replay viewer, a phone's viewer) and on a map (its
// panel, the pause menu): an outline, the colour that grows into it and the count. The state is social/likes.ts, the motion's
// numbers ui/like-motion.ts.
//
//   likeButton(runId, { likes, name })       a heart to press
//   likeButton(runId, { likes, own: true })  your own run: the count, nothing to press
//   mapLikeButton(map, likes, asOf)          a map's, with the word after the number ("Like", "12 likes")
//   doubleTapLike(button, x, y)              the big heart at a finger, which flies to `button`
//
// A press shows at once. All of the motion is transform and opacity on elements of their own; the small hearts live in one
// layer that takes no input and is gone when they are. Reduced motion: the colour and the number change, nothing moves.
// Potato: the heart itself still bounces, without the ring and the small ones.

import { uiSound } from "../audio/ui";
import { heartMap, likesRead, likeState, mapHeart, pressLike, setLikePainter } from "../social/likes";
import type { LikeChange, LikeState } from "../social/like-sync";
import { spring, SPRINGS } from "../notify/spring";
import { h } from "./dom";
import { at, burst, FILL, flight, GIVEN, HELD, HIT, likeCount, play, squash, TAKEN, type Motion, type SpringPhase } from "./like-motion";
import "./like.css";

const HEART = "M10 17.3C6.1 14.3 2.4 11.4 2.4 7.5A3.9 3.9 0 0 1 10 5.6A3.9 3.9 0 0 1 17.6 7.5C17.6 11.4 13.9 14.3 10 17.3Z";
const svg = (cls: string): SVGSVGElement => {
  const NS = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 20 20");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", cls);
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", HEART);
  s.append(p);
  return s;
};

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const potato = () => document.body.classList.contains("potato");

interface Heart {
  run: string;
  own: boolean;
  name: string;
  key: string;
  icon: HTMLElement;
  fill: SVGSVGElement;
  num: HTMLElement;
  /** "likes", after the number (a map's). */
  word: HTMLElement | null;
  /** What it shows. */
  shown: LikeState;
  /** The icon's bounce: read when the next one starts, so they add up. */
  motion: { m: Motion; from: number; a: Animation } | null;
  held: boolean;
  /** Big hearts on their way here: the colour and the number wait for the first. */
  coming: number;
}
const hearts = new WeakMap<Element, Heart>();

export interface LikeOptions {
  /** From the row it's on. Left out: not known yet (hidden until setLikeRun or a read says). */
  likes?: number;
  /** When that was so (ms), from a saved list: it never undoes a later press. */
  asOf?: number;
  own?: boolean;
  /** Whose run, for the label. */
  name?: string;
  /** The key that presses it, for the tooltip. */
  key?: string;
  cls?: string;
  /** Says "Like", "1 like", "12 likes" instead of the bare number. */
  words?: boolean;
}

export function likeButton(run: string, o: LikeOptions = {}): HTMLButtonElement {
  const icon = h("span.heart-icon", { "aria-hidden": "true" });
  const fill = svg("heart-fill");
  icon.append(svg("heart-line"), fill);
  const num = h("span.heart-n", { "aria-hidden": "true" });
  const word = o.words ? h("span.heart-word", { "aria-hidden": "true" }) : null;
  // (No menu press sound: it has its own.)
  const el = h(`button.like-btn${o.cls ?? ""}`, { type: "button", "data-part": "like", "data-sound": "none" }, icon, num, word) as HTMLButtonElement;
  const x: Heart = { run: "", own: false, name: "", key: o.key ? ` (${o.key})` : "", icon, fill, num, word, shown: { liked: false, likes: 0 }, motion: null, held: false, coming: 0 };
  hearts.set(el, x);
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || x.own || reduced()) return;
    x.held = true;
    move(x, HELD);
  });
  const letGo = () => {
    if (!x.held) return;
    x.held = false;
    move(x, TAKEN.slice(1));
  };
  el.addEventListener("pointerleave", letGo);
  el.addEventListener("pointercancel", letGo);
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!x.own && x.run) pressHeart(el);
  });
  if (run) setLikeRun(el, run, o);
  return el;
}

export const mapLikeButton = (map: string, likes: number, asOf: number): HTMLButtonElement => likeButton(mapHeart(map), { likes, asOf, words: true, cls: ".map-like" });

/** Another run on the same button (the viewer keeps one). */
export function setLikeRun(el: HTMLElement, run: string, o: Pick<LikeOptions, "likes" | "asOf" | "own" | "name"> = {}): void {
  const x = hearts.get(el);
  if (!x) return;
  Object.assign(x, { run, own: !!o.own, name: o.name ?? "", coming: 0 });
  el.dataset.like = run;
  draw(el, x, o.likes === undefined ? (likeState(run) ?? { liked: false, likes: 0 }) : likesRead(run, o.likes, o.asOf), null);
}

/** Whether this heart can be pressed. */
export const canLike = (el: HTMLElement): boolean => !!hearts.get(el)?.run && !hearts.get(el)!.own && !el.hidden;

/** The one pressed: it alone gets the ring and the small hearts, when the run is on screen twice. */
let pressed: HTMLElement | null = null;
/** Presses close together climb a little, and throw fewer hearts. */
let streak = 0;
let lastGiven = 0;

/** A press on the heart itself, or its key in the viewer. */
export function pressHeart(el: HTMLElement): void {
  pressed = el;
  const x = hearts.get(el)!;
  if (!pressLike(x.run) && !reduced()) move(x, TAKEN);
  x.held = false;
  pressed = null;
}

setLikePainter((run, s, how) => {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-like="${CSS.escape(run)}"]`)) {
    const x = hearts.get(el);
    if (x) draw(el, x, s, how);
  }
  // A bare count somewhere else (the map list's Likes column).
  for (const el of document.querySelectorAll<HTMLElement>(`[data-likes-of="${CSS.escape(run)}"]`)) el.textContent = s.likes ? s.likes.toLocaleString("en-US") : "";
});

function draw(el: HTMLElement, x: Heart, s: LikeState, how: LikeChange | null): void {
  const count = s.likes === 1 ? "1 like" : `${s.likes.toLocaleString("en-US")} likes`;
  el.classList.toggle("own", x.own);
  el.classList.toggle("none", s.likes === 0);
  el.setAttribute("aria-pressed", String(s.liked));
  if (x.own) {
    el.removeAttribute("aria-pressed");
    el.setAttribute("aria-disabled", "true");
    el.tabIndex = -1;
  } else {
    el.removeAttribute("aria-disabled");
    el.removeAttribute("tabindex");
  }
  const map = heartMap(x.run);
  const of = map === null ? "run" : "map";
  const what = x.own ? `${count} on your run` : `${s.liked ? "Liked" : "Like"}${map !== null ? ` ${map}` : x.name ? ` ${x.name}'s run` : ""}`;
  el.title = x.own ? what : `${s.liked ? `You like this ${of}` : `Like this ${of}`}${x.key}`;
  el.setAttribute("aria-label", x.own || !s.likes ? what : `${what}, ${count}`);
  // The big heart of a double tap brings the colour and the number with it.
  if (x.coming && how === "given") return;
  show(el, x, s, how);
}

function show(el: HTMLElement, x: Heart, s: LikeState, how: LikeChange | null): void {
  const was = x.shown;
  x.shown = { ...s };
  const still = how === null || reduced() || !el.isConnected;
  el.classList.toggle("liked", s.liked);
  if (x.word) x.word.textContent = s.likes === 0 ? "Like" : s.likes === 1 ? "like" : "likes";
  if (was.likes !== s.likes) roll(x, was.likes, s.likes, still || how === "news");
  else if (how === null) x.num.textContent = s.likes ? likeCount(s.likes) : "";
  if (was.liked === s.liked) return;
  const mine = el === pressed || x.coming > 0;
  if (how === "given" && mine) uiSound("ui_like", x.coming ? 0.4 : 1, given());
  else if (how === "taken" && mine) uiSound("ui_press", 0.45, 0.9);
  if (still) return;
  for (const a of x.fill.getAnimations()) a.cancel();
  if (s.liked) {
    // (A big heart that lands is the colour: nothing fills again.)
    const m = play(0, 0, FILL);
    if (!x.coming) x.fill.animate(m.x.map((v) => ({ transform: `scale(${Math.max(0, v).toFixed(3)})` })), { duration: m.duration, delay: x.held || !mine ? 0 : 40, fill: "backwards" });
    if (mine && how === "given") {
      move(x, x.coming ? HIT : GIVEN(x.held));
      throwHearts(x);
    }
  } else {
    x.fill.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0.35)", opacity: 0 }], { duration: 130, easing: "ease-in" });
    if (mine || how === "undone") move(x, TAKEN);
  }
}

/** This press's pitch: up a step for each one right after another. */
function given(): number {
  const now = performance.now();
  streak = now - lastGiven < 900 ? Math.min(streak + 1, 5) : 0;
  lastGiven = now;
  return 1 + streak * 0.045;
}

/** The icon's spring, from wherever the last one is and however fast. */
function move(x: Heart, phases: SpringPhase[]): void {
  const was = x.motion ? at(x.motion.m, performance.now() - x.motion.from) : { x: 1, v: 0 };
  const m = play(was.x, was.v, phases);
  x.motion?.a.cancel();
  const a = x.icon.animate(m.x.map((v) => ({ transform: squash(v) })), { duration: m.duration, fill: "forwards" });
  const mine = { m, from: performance.now(), a };
  x.motion = mine;
  // At rest it holds nothing (a held press stays down until it's let go).
  a.onfinish = () => {
    if (x.motion !== mine || m.x[m.x.length - 1] !== 1) return;
    a.cancel();
    x.motion = null;
  };
}

/** The number: old and new on one wheel, which turns up for more and down for less. */
function roll(x: Heart, from: number, to: number, still: boolean): void {
  const text = to ? likeCount(to) : "";
  if (still || likeCount(from) === likeCount(to)) return x.num.replaceChildren(text);
  const up = to > from;
  const now = h("span", null, text);
  const old = h(`span.heart-old${up ? ".up" : ""}`, null, from ? likeCount(from) : "");
  const wheel = h("span.heart-wheel", null, now, old);
  x.num.replaceChildren(wheel);
  const t = up ? { ...spring(SPRINGS.pop), delay: 45 } : { duration: 150, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" };
  const fade = up ? { duration: 150, delay: 45 } : { duration: 110 };
  now.animate([{ opacity: 0 }, { opacity: 1 }], { ...fade, fill: "backwards" });
  old.animate([{ opacity: 1 }, { opacity: 0 }], { ...fade, fill: "both" });
  wheel.animate([{ transform: `translateY(${up ? 115 : -115}%)` }, { transform: "none" }], { ...t, fill: "backwards" }).onfinish = () => old.remove();
}

/** The layer the small and big hearts live in: inside an open dialog when there is one (nothing else shows over it). */
function layer(over: Element): { el: HTMLElement; x: number; y: number } {
  const host = over.closest("dialog[open]") ?? document.body;
  let el = host.querySelector<HTMLElement>(":scope > .heart-air");
  if (!el) host.append((el = h("div.heart-air", { "aria-hidden": "true" })));
  // (A dialog with a transform of its own moves what is fixed in it.)
  const r = el.getBoundingClientRect();
  return { el, x: r.left, y: r.top };
}
/** Out of the page with its last heart. */
function leave(el: Element): void {
  const air = el.parentElement;
  el.remove();
  if (air && !air.childElementCount) air.remove();
}

/** The ring and the small hearts. */
function throwHearts(x: Heart, power = 1): void {
  if (potato()) return;
  const r = x.icon.getBoundingClientRect();
  if (!r.width) return;
  const air = layer(x.icon);
  // (Its size without the bounce: a press lands mid-squash.)
  const unit = x.icon.offsetWidth;
  const left = r.left + r.width / 2 - air.x;
  const top = r.top + r.height / 2 - air.y;
  const place = (el: Element & ElementCSSInlineStyle, size: number) => {
    el.style.width = el.style.height = `${size}px`;
    el.style.left = `${left - size / 2}px`;
    el.style.top = `${top - size / 2}px`;
    return el;
  };
  const ring = place(h("i.heart-ring"), unit * 2.7);
  const bits = burst(streak > 1 ? 4 : 7, unit, Math.random, power);
  const nodes = bits.map((b) => place(svg(`heart-bit t${b.tint}`), unit * b.size));
  air.el.append(ring, ...nodes);
  ring.animate([{ transform: "scale(0.2)", opacity: 0 }, { opacity: 0.95, offset: 0.12 }, { transform: "scale(1)", opacity: 0 }], { duration: 430, delay: 40, easing: "cubic-bezier(0.1, 0.75, 0.3, 1)", fill: "both" }).onfinish = () => leave(ring);
  bits.forEach((b, i) => {
    nodes[i]!.animate(b.points.map((p) => ({ transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${p.r.toFixed(0)}deg) scale(${p.s.toFixed(2)})`, opacity: p.o })), { duration: b.duration, delay: 60 + b.delay, fill: "both" }).onfinish = () => leave(nodes[i]!);
  });
}

/** How big the double tap's heart is, px. */
const BIG = 104;

/**
 * A double tap on the picture: a heart at the finger that flies to `el` and lands in it. It only ever gives (a second one
 * is just another heart); a guest is asked to sign in.
 */
export function doubleTapLike(el: HTMLElement, clientX: number, clientY: number): void {
  const x = hearts.get(el);
  if (!x?.run || x.own) return;
  const had = x.shown.liked && !x.coming;
  const move_ = !reduced();
  if (move_) x.coming++;
  if (!pressLike(x.run, true)) return void (move_ && x.coming--);
  if (!move_) return;
  uiSound("ui_like", 0.8, given());
  const run = x.run;
  const air = layer(el);
  const big = svg("heart-big");
  big.style.width = big.style.height = `${BIG}px`;
  // A little above the finger, which would cover it.
  const y = clientY - 34;
  big.style.left = `${clientX - BIG / 2 - air.x}px`;
  big.style.top = `${y - BIG / 2 - air.y}px`;
  air.el.append(big);
  // The counter may be fading back in with the controls: it's where it will be, so it's measured now.
  const r = x.icon.getBoundingClientRect();
  const f = flight(r.left + r.width / 2 - clientX, r.top + r.height / 2 - y, x.icon.offsetWidth / BIG, (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 9));
  big.animate(f.points.map((p) => ({ offset: p.t, transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${p.r.toFixed(1)}deg) scale(${p.s.toFixed(3)})`, opacity: p.t < 0.03 ? 0.2 : 1 })), { duration: f.duration, fill: "both" }).onfinish = () => {
    leave(big);
    if (x.run !== run) return; // another run since (setLikeRun)
    const s = likeState(run);
    // It was liked already, or taken back or refused meanwhile: it lands, and nothing changes.
    if (s && s.liked && !x.shown.liked) show(el, x, s, "given");
    else if (s?.liked && had) (move(x, HIT), throwHearts(x, 0.8));
    x.coming = Math.max(0, x.coming - 1);
    if (s && (s.liked !== x.shown.liked || s.likes !== x.shown.likes)) show(el, x, s, "news");
  };
}
