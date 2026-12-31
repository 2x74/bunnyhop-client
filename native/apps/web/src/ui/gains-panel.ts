// "Where to gain points": hover, focus or tap the points on your own profile card and a small panel shows the runs where a
// better time would gain you the most (GET /me/gains, api/src/gain-rule.ts picks them and the time to aim for). Nothing on
// the page itself: the number only has a dotted line under it.
//
// Timing and place are the hover card's (ui/hover-card.ts), but this one is for the pointer: it can go in, and the way
// there is covered (LEAVE_MS and the strip over the gap, gains-panel.css). The rows are buttons, Tab and the arrows go
// through them, Esc closes and gives focus back to the number. It never lies over the number.

import { api, lastKnownMe, type PointGain } from "../api";
import { knownMedal, MEDAL_LOOK, medalSvg } from "../medals";
import { fmtPoints } from "../ranking";
import { styleLabel } from "../styles";
import { formatTime } from "../timer";
import { accountGeneration } from "./account-state";
import { h } from "./dom";
import { pointerMoved, watchPointer } from "./pointer-moved";
import { runArt } from "./run-art";
import "./gains-panel.css";

const SHOW_MS = 320;
const LEAVE_MS = 220;
const GAP = 8;
const EDGE = 8;
const ROWS = 5;
/** An answer is kept this long, and only while your points and your account are the same. */
const KEEP_MS = 5 * 60_000;

let kept: { key: string; at: number; value: Promise<PointGain[]> } | null = null;
function load(points: number): Promise<PointGain[]> {
  const key = `${lastKnownMe()?.id}:${accountGeneration()}:${points}`;
  if (kept?.key === key && Date.now() - kept.at < KEEP_MS) return kept.value;
  const value = api.myGains().then((r) => r.gains);
  const mine = (kept = { key, at: Date.now(), value });
  value.catch(() => kept === mine && (kept = null));
  return value;
}

const place = (rank: number) => (rank === 1 ? h("small.wr-word", null, "WR") : h("small", null, `#${rank.toLocaleString("en-US")}`));

/** One run: the map, where you are, what to aim for, what it adds. (Exported for the tests.) */
export function gainRow(g: PointGain, play: (g: PointGain) => void): HTMLElement {
  const medal = g.to.medal && knownMedal(g.to.medal) ? g.to.medal : undefined;
  const aim = `${formatTime(g.to.ms / 1000)}, ${g.to.rank === 1 ? "the world record" : `place ${g.to.rank}`}${medal ? `, ${MEDAL_LOOK[medal].label}` : ""}`;
  return h(
    `button.gp-row.t${g.tier}`,
    { type: "button", "data-map": g.map, "aria-label": `Play ${g.map} in ${styleLabel(g.style)}. You: ${formatTime(g.ms / 1000)}, place ${g.rank}. Aim for ${aim}. Adds ${fmtPoints(g.gain)} points`, onclick: () => play(g) },
    runArt(g.map),
    h("span.gp-map", null, h("b", null, g.map), h("small", null, h("b", null, `T${g.tier}`), styleLabel(g.style))),
    h("span.gp-num", null, h("span", null, formatTime(g.ms / 1000)), place(g.rank)),
    h("span.gp-num.gp-aim", null, h("b", null, medal ? h("i", { html: medalSvg(medal) }) : null, formatTime(g.to.ms / 1000)), place(g.to.rank)),
    h("span.gp-gain", null, `+${fmtPoints(g.gain)}`),
  );
}

const skeleton = () => Array.from({ length: ROWS }, () => h("div.gp-row.is-loading", { "aria-hidden": "true" }, h("span.run-art"), h("span.gp-sk"), h("span.gp-sk"), h("span.gp-sk"), h("span.gp-sk")));

export interface GainsPanel {
  /** Marks the number as something to open, after every draw of the card (its redraw takes foreign attributes off). */
  dress: () => void;
  close: () => void;
}

/** `number`: the points on the card, looked up each time (null: nothing to hang it on now, as while the card is edited). */
export function gainsPanel(host: HTMLElement, o: { number: () => HTMLElement | null; points: number; play: (g: PointGain) => void }): GainsPanel {
  let pop: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let leaving: ReturnType<typeof setTimeout> | null = null;
  /** Watches, while it is up, for the profile being left (Back, a menu key). */
  const gone = new MutationObserver(() => host.isConnected || close());
  const stay = () => {
    if (leaving !== null) clearTimeout(leaving);
    leaving = null;
  };
  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const onNumber = (t: EventTarget | null) => {
    const n = o.number();
    return !!n && t instanceof Node && n.contains(t);
  };

  const dress = () => {
    const n = o.number();
    if (!n) return;
    n.classList.add("has-gains");
    Object.assign(n, { tabIndex: 0 });
    n.setAttribute("role", "button");
    n.setAttribute("aria-haspopup", "dialog");
    n.setAttribute("aria-expanded", String(!!pop));
    n.setAttribute("aria-label", `${n.textContent}. Where to gain points`);
  };

  function put(): void {
    const n = o.number();
    if (!pop || !n) return;
    const a = n.getBoundingClientRect();
    const [vw, vh] = [document.documentElement.clientWidth, document.documentElement.clientHeight];
    const [w, ht] = [pop.offsetWidth, pop.offsetHeight];
    const [below, above] = [vh - EDGE - a.bottom - GAP, a.top - GAP - EDGE];
    // Whichever side holds it, else the roomier one, where it scrolls: never over the number.
    const up = below < ht && above > below;
    pop.classList.toggle("up", up);
    pop.style.maxHeight = `${Math.floor(Math.max(120, up ? above : below))}px`;
    pop.style.left = `${Math.round(Math.min(Math.max(EDGE, a.left - 16), Math.max(EDGE, vw - EDGE - w)))}px`;
    pop.style.top = up ? "auto" : `${Math.round(a.bottom + GAP)}px`;
    pop.style.bottom = up ? `${Math.round(vh - a.top + GAP)}px` : "auto";
  }

  function open(): void {
    cancel();
    const n = o.number();
    if (pop || !n?.isConnected || document.pointerLockElement) return;
    const list = h("div.gp-rows", { "aria-busy": "true" }, ...skeleton());
    const el = h(
      "div.gains-panel",
      { role: "dialog", "aria-label": "Where to gain points", popover: "manual", "data-part": "gains" },
      h("div.gp-in", null, h("header.gp-head", null, h("h4", null, "Where to gain points"), h("span", null, "You"), h("span", null, "Aim for"), h("span", null, "Points")), list),
    );
    pop = el;
    el.addEventListener("pointerenter", stay);
    el.addEventListener("pointerleave", (e) => e.pointerType !== "touch" && leave());
    // (In the page, not in the card: the card is redrawn in place and leans with the pointer.)
    (n.closest("dialog") ?? document.body).append(el);
    el.showPopover?.();
    put();
    dress();
    addEventListener("keydown", onKey, true);
    addEventListener("pointerdown", onDown, true);
    addEventListener("scroll", onScroll, { capture: true, passive: true });
    addEventListener("resize", close);
    addEventListener("blur", close);
    gone.observe(document.body, { childList: true, subtree: true });
    load(o.points).then(
      (gains) => {
        if (pop !== el) return;
        list.replaceChildren(...(gains.length ? gains.slice(0, ROWS).map((g) => gainRow(g, (x) => (close(), o.play(x)))) : [h("p.gp-none", null, "Nothing stands out right now. A map you haven't finished adds the most.")]));
        el.classList.toggle("is-empty", !gains.length);
        list.removeAttribute("aria-busy");
        put();
      },
      () => {
        if (pop !== el) return;
        list.replaceChildren(h("p.gp-none", null, "Couldn't work this out just now."));
        el.classList.add("is-empty");
        list.removeAttribute("aria-busy");
        put();
      },
    );
  }

  function close(): void {
    cancel();
    stay();
    if (!pop) return;
    removeEventListener("keydown", onKey, true);
    removeEventListener("pointerdown", onDown, true);
    removeEventListener("scroll", onScroll, true);
    removeEventListener("resize", close);
    removeEventListener("blur", close);
    gone.disconnect();
    pop.remove();
    pop = null;
    dress();
  }
  const leave = () => {
    stay();
    leaving = setTimeout(close, LEAVE_MS);
  };
  const onScroll = (e: Event) => void (pop && !pop.contains(e.target as Node) && close());
  const onDown = (e: PointerEvent) => void (!pop?.contains(e.target as Node) && !onNumber(e.target) && close());

  const rows = () => [...(pop?.querySelectorAll<HTMLElement>("button.gp-row") ?? [])];
  /** Keys while it is up, wherever focus is: on the number or in the rows. */
  function onKey(e: KeyboardEvent): void {
    const take = () => (e.preventDefault(), e.stopPropagation());
    const inside = !!pop?.contains(document.activeElement);
    const back = () => o.number()?.focus({ preventScroll: true });
    if (e.key === "Escape") {
      take();
      if (inside) back();
      return close();
    }
    if (!inside && document.activeElement !== o.number()) return;
    const list = rows();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => (take(), list[Math.max(0, Math.min(list.length - 1, i))]?.focus({ preventScroll: true }));
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") at > 0 ? go(at - 1) : (take(), back());
    else if (e.key === "Home" && inside) go(0);
    else if (e.key === "End" && inside) go(list.length - 1);
    else if (e.key === "Tab") {
      if (!e.shiftKey && at < list.length - 1) go(at + 1);
      else if (e.shiftKey && inside) at > 0 ? go(at - 1) : (take(), back());
      // Past either end: on from the number, as if the panel were never there.
      else (back(), close());
    }
  }

  watchPointer();
  const hover = (e: PointerEvent) => {
    if (e.pointerType === "touch" || !onNumber(e.target)) return;
    stay();
    if (!pop && timer === null && pointerMoved(e)) timer = setTimeout(open, SHOW_MS);
  };
  host.addEventListener("pointerover", hover);
  host.addEventListener("pointermove", hover);
  host.addEventListener("pointerout", (e) => {
    if (!onNumber(e.target) || onNumber(e.relatedTarget) || e.pointerType === "touch") return;
    cancel();
    if (pop && !pop.contains(document.activeElement)) leave();
  });
  host.addEventListener("focusin", (e) => {
    if (onNumber(e.target) && (e.target as Element).matches(":focus-visible") && !pop && timer === null) timer = setTimeout(open, SHOW_MS);
  });
  host.addEventListener("focusout", (e) => {
    if (!onNumber(e.target)) return;
    cancel();
    if (pop && !pop.contains(e.relatedTarget as Node | null) && !pop.matches(":hover")) leave();
  });
  // A click opens it at once. A finger has no other way out than a second tap; a mouse has it open by pointing already.
  let finger = false;
  host.addEventListener("pointerdown", (e) => void (finger = e.pointerType === "touch"));
  host.addEventListener("click", (e) => {
    if (onNumber(e.target)) pop && finger ? close() : open();
  });
  host.addEventListener("keydown", (e) => {
    if (!onNumber(e.target) || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    e.stopPropagation();
    open();
    requestAnimationFrame(() => rows()[0]?.focus({ preventScroll: true }));
  });
  dress();
  return { dress, close };
}
