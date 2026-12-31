// What a run earned beside the medal, in a corner: the new rank title or overall place, a level, achievements, items. One
// small popup at a time (hud/earned-plan.ts PopQueue says when and what, popSpot where), each in from the side and out again.
// They wait while you run and while something is in front of the game, start once the result has had its say, and carry on
// after a restart, in the start zone or on the next map's page: nothing is lost. While an item is up one key puts it on.
// The timer, the speed, the keys and the result are never under one. Transforms and opacity only; reduced motion: it fades.

import "./pops.css";
import { sfx } from "../audio";
import { runGoing } from "../notify";
import { liveEmblem, type LiveEmblem } from "../notify/item3d";
import { EASE_IN, spring, SPRINGS } from "../notify/spring";
import { knownShares, type StandingNews } from "../overall";
import type { CosmeticDef } from "../progression";
import { isTextField } from "../input";
import { badgeToken } from "../ui/badges";
import { h } from "../ui/dom";
import { uiHidden } from "../ui/hide-ui";
import { keyLabel, prefs } from "../ui/settings";
import { itemKind, rewardsShown, runRewards, titleEmblem } from "../ui/unlocks";
import { itemMark, noteEarned, wear } from "./earned";
import { packBeats, PopQueue, popSpot, rewardBeats, standingBeats, unpackBeats, type Beat, type Box, type Pop, type PopGate } from "./earned-plan";
import { equipKeyFor } from "./equip-key";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The profile is read this soon after the verdict, or the popups that don't need it go on (online.ts STANDING_READ_MS). */
const STANDING_WAIT = 2200;
const CARRY = "bunnyhop:earned-carry";
/** Looked at this often while anything is waiting or up. */
const STEP = 100;
/** An item's model is built this long before the popups may start: it takes a moment, and the medal has landed by then. */
const MODEL_AHEAD = 1000;

export class Pops {
  readonly el = h("div#hud-pops", { "aria-live": "polite" });
  /** The TAS tools are on (hud.ts setTas): their keys stay theirs. */
  inTas = false;
  /** The next run's clock counts in the start zone already (the run is announced when it leaves it). */
  starting = false;
  private q = new PopQueue();
  private timer = 0;
  private up: { el: HTMLElement; side: "left" | "right"; unkey: (() => void) | null; useKey: boolean } | null = null;
  /** The result is up: popups may start then (performance.now()). Null: no result. */
  private from: number | null = null;
  /** The model of the item that comes next, on its way. */
  private next: { id: string; model: LiveEmblem | null } | null = null;

  constructor() {
    addEventListener("pagehide", () => {
      const left = this.q.drain(performance.now());
      if (left.length) sessionStorage.setItem(CARRY, packBeats(left));
    });
    const carried = unpackBeats(sessionStorage.getItem(CARRY));
    sessionStorage.removeItem(CARRY);
    if (carried.length) this.add("carried", carried);
  }

  /** The result is up and has its own things to say until `after` ms from now; null: it's gone. */
  result(after: number | null): void {
    this.from = after === null ? null : performance.now() + after;
  }

  /** A verified run's rewards; its standing is still to come unless `all`. */
  add(run: string, beats: readonly Beat[], all = true): void {
    this.q.add(run, beats, performance.now(), all ? 0 : STANDING_WAIT);
    if (!this.timer && !this.q.empty) this.timer = window.setInterval(() => this.step(), STEP);
  }

  /** The run's standing (overall.ts) and the achievements its verdict had missed. */
  standing(n: StandingNews): void {
    const late = n.late.length ? rewardBeats({ ...rewardsShown(runRewards({ achievements: n.late, achievementShares: knownShares() })), levelUp: null }) : [];
    const beats = [...standingBeats(n.change), ...late];
    noteEarned(n.run, beats, true);
    this.add(n.run, beats);
  }

  private gate(now: number): PopGate {
    const c = document.body.classList;
    if (runGoing() || this.starting || c.contains("menu-open") || c.contains("viewer-open") || uiHidden()) return "no";
    return this.from === null ? "still" : now >= this.from ? "result" : "no";
  }

  private step(): void {
    const now = performance.now(), gate = this.gate(now);
    if (gate !== "no" || (this.from !== null && now >= this.from - MODEL_AHEAD)) this.build(this.q.item);
    const s = this.q.step(now, gate);
    if (s === "hide") this.hide();
    else if (s) this.show(s, gate);
    // Back at the start "use" is the game's again.
    if (gate !== "result" && this.up?.useKey) this.unkey();
    if (this.q.empty) {
      clearInterval(this.timer);
      this.timer = 0;
    }
  }

  /** The item's 3D model, the one being built for it if there is one. */
  private build(c: CosmeticDef | null): LiveEmblem | null {
    if (c && this.next?.id !== c.id) this.next = { id: c.id, model: liveEmblem({ cosmetic: c }) };
    return (c && this.next?.model) ?? null;
  }

  private show(p: Pop, gate: PopGate): void {
    const item = p.items?.[0] ?? null;
    const model = this.build(item);
    if (item) this.next = null;
    const binds = prefs.get();
    const key = item ? equipKeyFor(binds, gate === "result", this.inTas) : null;
    const sub = h("span", null, item ? [itemKind(item), p.sub, key && `, ${keyLabel(key)} to equip`].filter(Boolean).join(" ").replace(" ,", ",") : p.sub);
    const el = h(`div.hud-pop.hud-pop-${p.kind}`, null, h("span.hud-pop-mark", null, markOf(p, model)), h("div", null, h("b", null, p.name), sub));
    this.el.replaceChildren(el);
    const spot = popSpot(el.offsetWidth, el.offsetHeight, { w: innerWidth, h: innerHeight }, ...standing());
    el.style.left = `${Math.round(spot.left)}px`;
    el.style.top = `${Math.round(spot.top)}px`;
    this.up = { el, side: spot.side, unkey: null, useKey: !!key && !!binds.binds.use?.includes(key) };
    if (item && key) this.up.unkey = listen(key, () => void wear(item, (text, ok) => ((sub.textContent = text), sub.classList.toggle("done", ok))));
    model?.show();
    sfx("medal_pop");
    if (reduced()) el.animate({ opacity: [0, 1] }, { duration: 160 });
    else el.animate({ transform: [`translateX(${spot.side === "right" ? "" : "-"}110%)`, "none"], opacity: [0, 1] }, { ...spring(SPRINGS.land), fill: "backwards" });
  }

  private hide(): void {
    const el = this.up?.el;
    this.unkey();
    this.up = null;
    el?.animate(reduced() ? { opacity: [1, 0] } : { transform: ["none", "translateY(70%)"], opacity: [1, 0] }, { duration: 200, easing: EASE_IN, fill: "forwards" }).finished.then(() => el.remove(), () => el.remove());
  }

  private unkey(): void {
    if (!this.up) return;
    this.up.unkey?.();
    this.up.unkey = null;
    this.up.useKey = false;
  }
}

function markOf(p: Pop, model: LiveEmblem | null): HTMLElement {
  if (p.kind === "item") return itemMark(p.items![0] as CosmeticDef, model);
  if (p.kind === "achievement") return badgeToken(p.achievements![0], { size: "md" });
  if (p.kind === "rank") return titleEmblem(p.change!.title?.to.color ?? p.change!.group.color);
  return h("b.hud-pop-n", { "aria-hidden": "true" }, p.name.slice("Level ".length));
}

/** What is on the screen now: never under a popup, and rather not. */
function standing(): [never: Box[], rather: Box[]] {
  const never: Box[] = [], rather: Box[] = [];
  for (const e of document.querySelectorAll<HTMLElement>("#hud .hud-el, #hud-endcard, #phone-finish, #touch :is(.tc-stick, .tc-jump, .tc-duck, .tc-gun, .tc-tools, .tc-swing, .tc-inspect)")) {
    const b = e.getBoundingClientRect();
    if (b.width < 2 || b.height < 2 || getComputedStyle(e).visibility === "hidden") continue;
    (e.classList.contains("hud-el") && !["timer", "speed", "keys"].includes(e.dataset.el ?? "") ? rather : never).push(b);
  }
  return [never, rather];
}

/** One press of `code`, taken before the game sees it. */
function listen(code: string, then: () => void): () => void {
  const off = () => removeEventListener("keydown", on, true);
  const on = (e: KeyboardEvent) => {
    if (e.code !== code || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTextField(e.target) || document.body.classList.contains("menu-open")) return;
    e.preventDefault();
    e.stopPropagation();
    off();
    then();
  };
  addEventListener("keydown", on, true);
  return off;
}
