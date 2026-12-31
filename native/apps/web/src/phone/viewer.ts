// The replay viewer on a phone: the same viewer (viewer/viewer.ts), with controls for a thumb in place of its panel
// and key hints. Along the top, Close and whose run it is; along the bottom, a bar to scrub, five seconds back, play
// or pause, five seconds on, the speed and the view (first or third person; in third person a drag turns the camera).
// While the run plays they fade after a moment and a tap on the picture brings them back. Export, compare and the
// analysis tools stay on a computer.

import type { Medal } from "../medals";
import { allowLeave } from "../play-lock";
import { formatTime } from "../timer";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { canLike, doubleTapLike, likeButton, setLikeRun } from "../ui/like";
import { medalMark } from "../ui/medal";
import { takeWatchReturn } from "./watch";
import "./viewer.css";

export interface PhoneViewerState {
  /** The viewer is open, and a replay is loaded in it. */
  active: boolean;
  ready: boolean;
  playing: boolean;
  /** Ticks: where it is, the run's first tick, the last one shown. */
  t: number;
  start: number;
  end: number;
  tickrate: number;
  speed: number;
  cam: string;
  /** Whose run, its time and its map. */
  name: string;
  time: string;
  map: string;
  /** The run its heart is for (null: none). */
  like: { run: string; own: boolean } | null;
  /** The run's map medal (medals.ts), and whether it is the live record; null: none, or not known yet. */
  medal?: { medal: Medal | null; record: boolean } | null;
}

export interface PhoneViewerControls {
  state(): PhoneViewerState;
  toggle(): void;
  seek(tick: number): void;
  setSpeed(speed: number): void;
  setCam(mode: "eye" | "chase"): void;
  /** Third person: turns the camera round the player. */
  orbit(dx: number, dy: number): void;
  close(): void;
}

const SPEEDS = [1, 2, 0.5, 0.25];
const JUMP_S = 5;
const IDLE_MS = 3200;
const DOUBLE_MS = 300;
const DOUBLE_PX = 48;
const PAUSE = '<svg viewBox="0 0 20 20" width="1.5em" height="1.5em" aria-hidden="true"><path d="M5.5 3.5h3v13h-3zM11.5 3.5h3v13h-3z" fill="currentColor"/></svg>';

export function phoneViewer(root: HTMLElement, stage: HTMLElement, v: PhoneViewerControls): void {
  const name = h("b");
  const time = h("span.ph-time");
  const map = h("small");
  const close = h("button.pv-btn.pv-close", { type: "button", onclick: leave }, icon("close", { size: "1.2rem" }), "Close");
  const scrub = h("input.pv-scrub", { type: "range", min: "0", max: "1000", step: "1", value: "0", "aria-label": "Position in the run" }) as HTMLInputElement;
  const clock = h("span.pv-clock", { "aria-hidden": "true" });
  const play = h("button.pv-btn.pv-play", { type: "button", onclick: () => (v.toggle(), wake()) }) as HTMLButtonElement;
  const jump = (dir: number) => {
    const s = v.state();
    v.seek(s.t + dir * JUMP_S * s.tickrate);
    wake();
  };
  const speed = h("button.pv-btn.pv-word", { type: "button", onclick: () => (v.setSpeed(SPEEDS[(SPEEDS.indexOf(v.state().speed) + 1) % SPEEDS.length]), wake()) }) as HTMLButtonElement;
  const view = h("button.pv-btn.pv-word", { type: "button", onclick: () => (v.setCam(v.state().cam === "eye" ? "chase" : "eye"), wake()) }) as HTMLButtonElement;
  const heart = likeButton("", { cls: ".pv-btn.pv-like" });
  heart.hidden = true;
  heart.addEventListener("click", wake);
  const top = h("header.pv-top", null, close, h("div.pv-title", null, name, time, map));
  const bar = h(
    "footer.pv-bar",
    null,
    h("div.pv-scrub-row", null, scrub, clock),
    h(
      "div.pv-row",
      { role: "group", "aria-label": "Playback" },
      h("button.pv-btn.pv-word", { type: "button", "aria-label": `Back ${JUMP_S} seconds`, onclick: () => jump(-1) }, `−${JUMP_S} s`),
      play,
      h("button.pv-btn.pv-word", { type: "button", "aria-label": `Forward ${JUMP_S} seconds`, onclick: () => jump(1) }, `+${JUMP_S} s`),
      h("span.pv-gap"),
      heart,
      speed,
      view,
    ),
  );
  const el = h("div.pv", null, top, bar);
  root.append(el);
  // Its own touches: the game's touch layer is under the viewer.
  for (const type of ["pointerdown", "touchstart"] as const) el.addEventListener(type, (e) => e.stopPropagation());

  function leave(): void {
    const to = takeWatchReturn();
    if (!to) return v.close();
    allowLeave();
    location.href = to;
  }

  // Shown while paused, loading, held or just touched; gone a moment after the last touch while the run plays.
  let touched = performance.now();
  let held = false;
  function wake(): void {
    touched = performance.now();
    el.classList.remove("idle");
  }
  el.addEventListener("focusin", wake);
  el.addEventListener("pointerdown", wake);

  // The bar: the run follows the thumb, and goes on from where it lets go.
  scrub.addEventListener("input", () => {
    const s = v.state();
    held = true;
    v.seek((Number(scrub.value) / 1000) * s.end);
    wake();
  });
  for (const type of ["change", "pointerup", "pointercancel"] as const) scrub.addEventListener(type, () => ((held = false), wake()));

  // The picture: a tap shows or hides the controls, two at one place like the run (and so does each one after them); in
  // third person a drag turns the camera.
  let last = { at: 0, x: 0, y: 0 };
  let hide = 0;
  let down: { id: number; x: number; y: number; moved: boolean } | null = null;
  stage.addEventListener("pointerdown", (e) => {
    down = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  });
  stage.addEventListener("pointermove", (e) => {
    if (!down || down.id !== e.pointerId) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    if (!down.moved && Math.hypot(dx, dy) < 8) return;
    down = { ...down, x: e.clientX, y: e.clientY, moved: true };
    if (v.state().cam === "chase") v.orbit(dx, dy);
  });
  const up = (e: PointerEvent) => {
    if (!down || down.id !== e.pointerId) return;
    const tap = !down.moved;
    down = null;
    if (!tap) return;
    const again = performance.now() - last.at < DOUBLE_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < DOUBLE_PX;
    last = { at: performance.now(), x: e.clientX, y: e.clientY };
    clearTimeout(hide);
    if (again && canLike(heart)) {
      // (The heart flies to the counter, so the controls are there.)
      wake();
      doubleTapLike(heart, e.clientX, e.clientY);
    } else if (el.classList.contains("idle")) wake();
    // Going waits for a second tap; coming never does.
    else if (v.state().playing) hide = window.setTimeout(() => v.state().playing && el.classList.add("idle"), canLike(heart) ? DOUBLE_MS : 0);
  };
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", () => (down = null));

  const secs = (s: PhoneViewerState, t: number) => formatTime(Math.max(0, (Math.min(t, s.end) - s.start) / s.tickrate));
  let was = "";
  function frame(now: number): void {
    requestAnimationFrame(frame);
    const s = v.state();
    if (!s.active) return void (was = "");
    el.classList.toggle("loading", !s.ready);
    if (!s.ready || !s.playing || held) touched = now;
    else if (now - touched > IDLE_MS && !el.contains(document.activeElement)) el.classList.add("idle");
    if (!s.ready) return;
    if (!held) scrub.value = String(s.end ? Math.round((s.t / s.end) * 1000) : 0);
    scrub.style.setProperty("--p", (Number(scrub.value) / 1000).toFixed(4));
    clock.textContent = `${secs(s, s.t)} / ${secs(s, s.end)}`;
    // (The words change rarely: written only when they do.)
    const key = `${s.playing}|${s.speed}|${s.cam}|${s.name}|${s.time}|${s.map}|${s.like?.run}|${s.medal?.medal}`;
    if (key === was) return;
    was = key;
    name.textContent = s.name;
    time.replaceChildren(medalMark(s.medal?.medal, { crown: s.medal?.record }) ?? "", s.time);
    map.textContent = s.map;
    heart.hidden = !s.like;
    if (s.like && heart.dataset.like !== s.like.run) setLikeRun(heart, s.like.run, { own: s.like.own, name: s.name });
    play.replaceChildren();
    if (s.playing) play.innerHTML = PAUSE;
    else play.append(icon("play", { size: "1.5rem" }));
    play.setAttribute("aria-label", s.playing ? "Pause" : "Play");
    speed.textContent = `${s.speed}×`;
    speed.setAttribute("aria-label", `Speed ${s.speed}×`);
    view.textContent = s.cam === "eye" ? "First person" : "Third person";
    view.setAttribute("aria-label", `View: ${view.textContent}`);
    scrub.setAttribute("aria-valuetext", secs(s, s.t));
  }
  requestAnimationFrame(frame);
}
