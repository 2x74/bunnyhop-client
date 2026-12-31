// The player hover card (v0.0.37): rest the pointer on a player's name or picture on a leaderboard or the ranks (about
// a third of a second), or move keyboard focus onto the name, and a small player card shows: their card frame and
// background, name and marks, title, level and whether you follow each other, overall rank, and their top 3 records with the map's
// picture, the points each gives and your own time there. Players
// whose hardest clear is T7+ get the card's peak layers (ui/card.ts peakLayers), same as the profile card.
//
// Never while mouse look holds the pointer (pointer lock): it hides the moment the lock is taken. Chat and the friends
// dock use the compact size and keep out of the way of typing: any key hides the card, while a text field has focus it
// waits longer before showing, and in chat it opens above the line, away from the input.
//
// Names opt in through playerCell (ui/board-pager.ts), which calls hoverCardFor(el, player): the row already carries the
// name, picture and marks, so only the rest is fetched (GET /players/:id/card, apps/api src/profile.ts playerCardView;
// cached a minute at the edge, and here per player for the page's life). One card at a time, a manual popover in the
// top layer like the run stats card (ui/run-stats.ts), which steps aside while this one is up. It never takes the
// pointer; a click on the name still opens the profile.
//
// A supporter's hover effect (v0.0.40, supporter-looks.ts HOVER_FX, ui/hover-fx.ts) changes how their card comes in
// (Hop, Flip, Unfold, Glint) or lets it lean toward the pointer (Tilt). Same wait, same size, same manners; at most
// HOVER_FX_EXTRA_MS more on the way in, nothing on the way out.

import { api, lastKnownMe, type PlayerCardView } from "../api";
import { accountGeneration } from "./account-state";
import { peakOf, type PlayerMarks } from "../creators";
import { cosmetic } from "../progression";
import { fmtPoints, topPercent } from "../ranking";
import { tierLabel } from "../tiers";
import { formatTime } from "../timer";
import { avatarEl } from "./card";
import { cardLayers, frameLayers, watchCardFx } from "./card-fx";
import { bgLayer, cardArt, frameOver } from "./card-metals";
import { decorated } from "./avatar-deco";
import { enterHoverFx, followPointer, tiltLight } from "./hover-fx";
import { hoverFxOf } from "../supporter-looks";
import { nameColorHex } from "../creators";
import { SUPPORTER_FX } from "./card-fx";
import { verifiedPBs } from "../pb";
import { statusName } from "../profile-page";
import { relationTo } from "../social/relation";
import { runArt } from "./run-art";
import { h } from "./dom";
import { liveMark, nameAttrs, nameMarks } from "./marks";
import { medalMark } from "./medal";
import { liveOf } from "../live";
import { pointerMoved, watchPointer } from "./pointer-moved";
import { hideRunStats } from "./run-stats";
import { MAP_BG_CLASS, mapBgLayer, mapBgSrc, wrLine } from "./card-mapbg";
import "./hover-card.css";

type Who = { id: string; name: string; avatarUrl: string | null } & PlayerMarks;

const SHOW_MS = 320;
const GAP = 8;
const EDGE = 8;

/**
 * compact: the smaller card (chat, the friends dock). quietWhileTyping: a longer wait while a text field has focus.
 * above: open above the name when there's room (chat, whose input is below its lines).
 */
export interface HoverCardOpts {
  compact?: boolean;
  quietWhileTyping?: boolean;
  above?: boolean;
}
/** The wait while typing (quietWhileTyping). */
const TYPING_SHOW_MS = 800;

const who = new WeakMap<Element, Who>();
const optsOf = new WeakMap<Element, HoverCardOpts>();

/**
 * Cards per viewer (Sol's re-check R5): keyed by the signed-in account and its generation (account-state.ts), kept a
 * minute, all dropped when the account changes (sign-in, sign-out, a switch); an answer that arrives after a change is
 * thrown away. A live roster change to a player (net/mp.ts: a shadow, new marks) drops theirs (forgetHoverCard).
 */
const CACHE_MS = 60_000;
const viewerKey = () => `${lastKnownMe()?.id ?? "-"}:${accountGeneration()}`;

const typing = (): boolean => {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.isContentEditable || (a instanceof HTMLInputElement && !["button", "checkbox", "radio", "range", "submit"].includes(a.type)) || a instanceof HTMLTextAreaElement);
};
/** Never under a locked pointer (mouse look). */
const blocked = (_el: Element): boolean => !!document.pointerLockElement;
const cache = new Map<string, { at: number; value: Promise<PlayerCardView | null> }>();

function load(id: string): Promise<PlayerCardView | null> {
  const key = `${viewerKey()}:${id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  if (cache.size > 200) cache.clear();
  const value = api.playerCard(id).then(
    (v) => (key.startsWith(`${viewerKey()}:`) ? v : null), // the account changed meanwhile: not this viewer's answer
    () => {
      cache.delete(key);
      return null;
    },
  );
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Drops the cached card of player `id` (a live roster change) and hides it if it's showing. */
export function forgetHoverCard(id: string): void {
  for (const k of cache.keys()) if (k.endsWith(`:${id}`)) cache.delete(k);
  if (current && who.get(current.el)?.id === id) hideHoverCard();
}

let card: HTMLElement | null = null;
const canPopover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;
function cardEl(): HTMLElement {
  if (!card) {
    card = h("div.hc-pop", { role: "tooltip", id: "player-hover-card", ...(canPopover ? { popover: "manual" } : {}) });
    card.hidden = true;
  }
  if (!card.isConnected) document.body.append(card);
  return card;
}

/** The card itself (exported for the screenshot tools and the card editor's preview). */
export function hoverCardBody(p: Who, v: PlayerCardView): HTMLElement {
  const frame = (v.cosmetics.frame ?? "frame-plain").replace(/^frame-/, "");
  const bg = (v.cosmetics.background ?? "bg-night").replace(/^bg-/, "");
  // The peak's layers plus a supporter's border and effect (ui/card-fx.ts), as on the profile card.
  const peak = cardLayers(peakOf(p.special), { cardBorder: v.cardBorder, cardEffect: v.cardEffect, nameColor: p.nameColor });
  const r = v.rank;
  // (Not a title that is the rank's own word: that one leads the line below.)
  const picked = cosmetic(v.cosmetics.title)?.name ?? null;
  const title = picked === r.group.name ? null : picked;
  const mine = p.id === lastKnownMe()?.id;
  const rel = mine ? null : relationTo(p.id);
  // Your own time on a map they are shown with (this device's list of your verified times; no request).
  const yours = new Map(mine ? [] : verifiedPBs().map((pb) => [`${pb.map}:${pb.style}:${pb.track ?? 0}`, pb.time]));
  // A supporter's hover effect (ui/hover-fx.ts) draws in their colour too.
  const fx = hoverFxOf(v.hoverFx);
  const sx = fx && !peak.style.includes("--sx") ? `--sx:${nameColorHex(p.nameColor) ?? SUPPORTER_FX}` : "";
  // v0.0.43: a world record holder's map as the background (ui/card-mapbg.ts), the 480x270 render at this size.
  const mapBg = v.mapBg ?? null;
  const mapSrc = mapBgSrc(mapBg, true);
  cardArt(`frame-${frame}`, `bg-${bg}`);
  const card = h(
    `div.hc.pc-frame-${frame}.pc-bg-${bg}${peak.cls}${mapSrc ? `.${MAP_BG_CLASS}` : ""}`,
    { style: [`--rank:${r.group.color}`, peak.style, sx].filter(Boolean).join(";"), "data-hfx": fx ?? undefined },
    frameLayers(frame),
    peak.aura,
    h(
      "div.hc-inner",
      null,
      mapBg && mapSrc ? mapBgLayer(mapBg, mapSrc) : bgLayer(`bg-${bg}`),
      ...peak.inner,
      h(
        "div.hc-id",
        null,
        decorated(avatarEl(p, "hc-avatar"), p, { animate: true, watch: false }),
        h(
          "div.hc-who",
          null,
          h("div.hc-nameline", null, h("b.hc-name", nameAttrs(p), p.name), nameMarks(p), liveMark(liveOf(p.id))),
          h("div.hc-line", null, title ? h("span.hc-title", null, title) : null, h("span.hc-level", null, "Level ", h("b", null, String(v.level.level))), rel ? h("span.hc-rel", null, rel) : null),
        ),
      ),
      h(
        "div.hc-rank",
        null,
        h("b.hc-group", null, r.group.name),
        // No place when the server has no rank ladder to place them on (it never counts the table for a card): the points alone.
        r.rank ? h("span", null, `#${r.rank} · ${topPercent(r.rank, r.ranked)}`) : r.points > 0 ? null : h("span", null, "no points yet"),
        h("span.hc-pts", null, `${fmtPoints(r.points)} pts`),
      ),
      statusName(v.status) ? h("p.hc-status", null, statusName(v.status)) : null,
      v.top.length
        ? h(
            "ol.hc-top",
            { "aria-label": "Top records by points" },
            ...v.top.map((t) => {
              const own = yours.get(`${t.map}:${t.style}:${t.track}`);
              return h(
                `li.t${t.tier ?? "x"}`,
                null,
                runArt(t.map),
                h("span.hc-map", null, h("b", null, t.map), h("small", null, h("span.hc-tier", null, tierLabel(t.tier)), t.points ? `${fmtPoints(t.points)} pts` : "")),
                h("span.hc-time", null, h("b", null, medalMark(t.medal, { crown: t.rank === 1 }), formatTime(t.time)), own ? h("small", null, `You ${formatTime(own)}`) : t.rank ? h("small", null, t.rank === 1 ? "WR" : `#${t.rank}`) : null),
              );
            }),
          )
        : h("p.hc-empty", null, "No ranked runs yet"),
      mapBg && mapSrc ? wrLine(mapBg, "hc-wrline") : null,
      fx === "tilt" ? tiltLight() : null,
    ),
    h("div.pc-rim", { "aria-hidden": "true" }),
    frameOver(`frame-${frame}`),
  );
  // Its moving layers (peak, supporter) pause off screen; let go when the card is replaced (ui/avatar-deco.ts).
  watchCardFx(card);
  return card;
}

let current: { el: Element; seq: number } | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Tilt / Foil following the pointer while the card is up (ui/hover-fx.ts followPointer); stopped when it hides. */
let stopFollow: (() => void) | null = null;
/** The pointer's last spot over a name, where Tilt starts from. */
let lastPointer: { x: number; y: number } | null = null;

/**
 * A player's picture and name are two targets with a gap between them: the card waits this long after the pointer
 * leaves one before it hides, and stays if the pointer has reached the other (or come back) by then. It was dropped and
 * shown again a third of a second later on every such move.
 */
const LEAVE_MS = 90;
let leaveTimer: ReturnType<typeof setTimeout> | null = null;
const stay = (): void => {
  if (leaveTimer !== null) clearTimeout(leaveTimer);
  leaveTimer = null;
};
const showing = (): boolean => !!card && !card.hidden;

export function hideHoverCard(): void {
  stay();
  if (timer !== null) clearTimeout(timer);
  timer = null;
  stopFollow?.();
  stopFollow = null;
  current?.el.removeAttribute("aria-describedby");
  current = null;
  if (card && !card.hidden) {
    card.hidden = true;
    if (canPopover && card.matches(":popover-open")) card.hidePopover();
    // Nothing is kept in a hidden card: its picture, layers and off-screen watch go with it.
    card.replaceChildren();
  }
}

function place(el: HTMLElement, anchor: DOMRect, preferAbove = false): void {
  const w = el.offsetWidth, ht = el.offsetHeight;
  const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  const below = anchor.bottom + GAP, above = anchor.top - GAP - ht;
  const top = preferAbove && above >= EDGE ? above : below + ht <= vh - EDGE ? below : above >= EDGE ? above : Math.max(EDGE, vh - EDGE - ht);
  const left = Math.min(Math.max(EDGE, anchor.left - 12), Math.max(EDGE, vw - EDGE - w));
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

function show(el: Element): void {
  const p = who.get(el);
  if (!p || !el.isConnected || blocked(el)) return;
  const my = ++seq;
  current = { el, seq: my };
  void load(p.id).then((v) => {
    if (current?.seq !== my || !el.isConnected || !v || blocked(el)) return;
    hideRunStats();
    const pop = cardEl();
    pop.classList.toggle("hc-compact", !!optsOf.get(el)?.compact);
    const body = hoverCardBody(p, v);
    pop.replaceChildren(body);
    pop.hidden = false;
    if (canPopover && !pop.matches(":popover-open")) pop.showPopover();
    el.setAttribute("aria-describedby", pop.id);
    const anchor = el.getBoundingClientRect();
    place(pop, anchor, !!optsOf.get(el)?.above);
    // A supporter's hover effect: the entrance, then (Tilt, Foil) the pointer watch until the card hides.
    const fx = hoverFxOf(v.hoverFx);
    stopFollow?.();
    stopFollow = null;
    enterHoverFx(body, fx, parseFloat(pop.style.top) < anchor.top ? "12px 100%" : "12px 0");
    if (fx === "tilt" || v.cardEffect === "foil" || v.cosmetics.frame === "frame-holo") stopFollow = followPointer(body, { lean: fx === "tilt" ? pop : null, from: lastPointer });
  });
}

const targetOf = (t: EventTarget | null): Element | null => {
  const el = t instanceof Element ? t.closest("[data-pcard]") : null;
  return el && who.has(el) ? el : null;
};

let bound = false;
function bind(): void {
  if (bound) return;
  bound = true;
  const schedule = (el: Element) => {
    if (current?.el === el) return stay();
    if (blocked(el)) return;
    // The same player's other target while their card is up: the card stays, described by the new target.
    if (current && showing() && who.get(current.el)?.id === who.get(el)?.id) {
      stay();
      current.el.removeAttribute("aria-describedby");
      current = { el, seq: current.seq };
      el.setAttribute("aria-describedby", card!.id);
      return;
    }
    hideHoverCard();
    current = { el, seq: ++seq };
    timer = setTimeout(() => {
      timer = null;
      if (current?.el === el) show(el);
    }, optsOf.get(el)?.quietWhileTyping && typing() ? TYPING_SHOW_MS : SHOW_MS);
  };
  // Only when the pointer really moved onto (or on) the name: not when a menu opens under a resting cursor.
  watchPointer();
  const hover = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const el = targetOf(e.target);
    if (el && pointerMoved(e)) {
      lastPointer = { x: e.clientX, y: e.clientY };
      schedule(el);
    }
  };
  document.addEventListener("pointerover", hover);
  document.addEventListener("pointermove", hover);
  document.addEventListener("pointerout", (e) => {
    const el = targetOf(e.target);
    if (!el || current?.el !== el || targetOf(e.relatedTarget)) return;
    // A card that is up lingers a moment (LEAVE_MS); one still on its way is dropped at once.
    if (!showing()) return hideHoverCard();
    stay();
    leaveTimer = setTimeout(hideHoverCard, LEAVE_MS);
  });
  document.addEventListener("focusin", (e) => {
    const el = targetOf(e.target);
    if (el && (e.target as Element).matches(":focus-visible")) {
      lastPointer = null;
      schedule(el);
    }
  });
  document.addEventListener("focusout", (e) => {
    if (current && targetOf(e.target) === current.el) hideHoverCard();
  });
  // Any key (typing in chat, paging a board), any press, or focus moving into a text field hides the card and drops one
  // still on its way: a waiting timer or a request in flight (`current` set), not just a visible card (Sol's re-check N5).
  const pending = () => timer !== null || current !== null || (!!card && !card.hidden);
  addEventListener("keydown", (e) => e.key !== "Tab" && pending() && hideHoverCard(), true);
  addEventListener("pointerdown", () => pending() && hideHoverCard(), true);
  addEventListener("focusin", () => typing() && pending() && hideHoverCard(), true);
  addEventListener("scroll", hideHoverCard, { capture: true, passive: true });
  // The player's menu (social/player-menu.ts). Shift, a modifier or a selection: the browser's own.
  document.addEventListener("contextmenu", (e) => {
    const el = targetOf(e.target) as HTMLElement | null;
    if (!el || e.defaultPrevented || e.shiftKey || document.pointerLockElement || !api.available()) return;
    const p = who.get(el)!;
    if (p.id === lastKnownMe()?.id) return;
    e.preventDefault();
    hideHoverCard();
    // The menu key says 0,0 (or the caret): under the name then.
    const keys = e.button !== 2 && !e.clientX && !e.clientY;
    const r = el.getBoundingClientRect();
    const at = keys ? { x: r.left, y: r.bottom } : { x: e.clientX, y: e.clientY };
    void import("../social/player-menu").then((m) => m.openPlayerMenu(el, p, at, keys));
  });
  addEventListener("resize", hideHoverCard, { passive: true });
  addEventListener("blur", hideHoverCard);
  // Mouse look took the pointer (or gave it back): never a card under a locked pointer.
  document.addEventListener("pointerlockchange", hideHoverCard);
  // Another account (or none): nothing from the last one is shown or kept.
  addEventListener("bunnyhop:account", () => {
    cache.clear();
    hideHoverCard();
  });
}

/** Gives `el` (a player's name or picture) the hover card for `p`. */
export function hoverCardFor<T extends Element>(el: T, p: Who, o: HoverCardOpts = {}): T {
  bind();
  who.set(el, p);
  if (o.compact || o.quietWhileTyping || o.above) optsOf.set(el, o);
  el.setAttribute("data-pcard", "");
  return el;
}
