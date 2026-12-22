// What the run earned, on the result (hud/result.ts): one row after another under the run's numbers, in one order
// (hud/earned-plan.ts). Each kind looks and sounds like itself:
//   - overall place: the old place counts down to the new one while the ball hops along the bar to the next rank title.
//   - a new rank title: the ball hops over the old title in three rising arcs, as on the logo, and lands the new one.
//   - a level: the old number hops off, the new one lands in its place.
//   - achievements: the badge stamps in, with its name and what it was for.
//   - an item: the item itself, turning, and a key that puts it on.
// Rows stay until the result goes. Restarting cuts everything off at once (stop()); what had no turn yet is told by one
// small card once you stop (tellLater), and the pause menu's "Last run" lists all of it, still.
// One layout per row, transforms and opacity otherwise, nothing during a run. Reduced motion: each row fades in, done;
// the sounds stay. Potato: no squash, no confetti.

import "./earned.css";
import { api } from "../api";
import { sfx, type SfxId } from "../audio";
import type { AchievementDef, CosmeticDef } from "../progression";
import { countUp, ring, runGoing, stamp } from "../notify";
import { burst } from "../notify/confetti";
import { liveEmblem, type LiveEmblem } from "../notify/item3d";
import { arcKeyframes, EASE_IN, EASE_OUT, hopKeyframes, spring, SPRINGS } from "../notify/spring";
import { knownShares, type StandingChange, type StandingNews } from "../overall";
import { badgeToken } from "../ui/badges";
import { isLoadoutSlot, loadoutSwatch } from "../ui/loadout-ui";
import { h } from "../ui/dom";
import { keyLabel, prefs } from "../ui/settings";
import { isTextField } from "../input";
import { equipNow } from "../equip-now";
import { celebrate, cosmeticList, itemKind, openCustomise, rarityLadder, rewardsShown, runRewards, titleEmblem, type Celebration } from "../ui/unlocks";
import { EarnedSequence, laterCardOf, Owed, packBeats, rareText, rewardBeats, standingBeats, unpackBeats, type AchievementBeat, type Beat, type ItemBeat, type LevelBeat } from "./earned-plan";
import { equipKeyFor } from "./equip-key";
import { lastRunReel } from "./reel";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const potato = () => document.body.classList.contains("potato");
const num = (n: number) => n.toLocaleString("en-US");
const place = (n: number) => `#${num(n)}`;

/** The profile is read this soon after the verdict, or the rows that don't need it go on (online.ts STANDING_READ_MS). */
const STANDING_WAIT = 2200;
/** The place, the points and the XP count first; a world record's tune and stamp get longer. */
const AFTER = 900;
const AFTER_WR = 1900;
/** A gold or prism badge has its own sound. */
const rare = (a: AchievementDef) => a.ring >= 2;

const CARRY = "bunnyhop:earned-carry";

/** The last verified run's rows, for the pause menu. */
let last: { run: string; beats: Beat[] } = { run: "", beats: [] };
export function noteEarned(run: string, beats: Beat[]): void {
  last = { run, beats };
}

export class Earned {
  readonly el = h("div.ec-earned", { hidden: true });
  private seq = new EarnedSequence((b) => this.land(b), { now: () => performance.now(), set: (f, ms) => window.setTimeout(f, ms), clear: (id) => clearTimeout(id) });
  private run = "";
  /** The run whose standing hasn't come yet. */
  private waiting = "";
  private timers: number[] = [];
  private models = new Map<Beat, LiveEmblem | null>();
  private unkey: (() => void) | null = null;
  /** The rows by beat order, so a late one lands in its own spot. */
  private rows: { at: number; el: HTMLElement }[] = [];
  /** Nobody is looking (the pause menu is over it): rows are just there, without sounds. */
  private silent = () => document.body.classList.contains("menu-open");

  constructor() {
    // Enter on the result opens the next map, a new page: what had no turn yet is told there, by the same one card.
    addEventListener("pagehide", () => {
      const left = [...owed.drain(), ...this.seq.stop()];
      if (left.length) sessionStorage.setItem(CARRY, packBeats(left));
    });
    const carried = unpackBeats(sessionStorage.getItem(CARRY));
    sessionStorage.removeItem(CARRY);
    if (carried.length) tellLater("carried", carried);
  }

  /** A run was verified and its result is up: its rewards, in turn. */
  begin(run: string, beats: Beat[], wr: boolean): void {
    this.clear();
    this.run = run;
    this.prepare(beats);
    this.waiting = run;
    this.seq.begin(beats, { after: wr ? AFTER_WR : AFTER, standing: STANDING_WAIT });
  }

  /** The run's standing (overall.ts), a moment later: in its turn here, or on a card later if its result is gone. */
  standing(n: StandingNews): void {
    let beats = newsBeats(n);
    const up = n.run === this.run;
    if (up) {
      this.prepare(beats);
      beats = this.seq.standing(beats); // (without the ones that joined a row)
    }
    if (n.run === last.run) last.beats = [...beats, ...last.beats];
    this.waiting = "";
    if (!up) tellLater(n.run, beats);
  }

  /** The result goes: everything stops here. What never had its turn is told later (Owed). */
  stop(): void {
    const left = this.seq.stop();
    if (this.run) tellLater(this.run, left, this.waiting === this.run);
    this.clear();
  }

  private clear(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.unkey?.();
    this.unkey = null;
    this.models.clear();
    this.rows = [];
    this.run = "";
    this.el.hidden = true;
    this.el.replaceChildren();
  }

  /** The item's model is built before its turn (idle time), so it's there when the row lands. */
  private prepare(beats: readonly Beat[]): void {
    for (const b of beats) if (b.kind === "item") this.models.set(b, liveEmblem({ cosmetic: b.items[0] }));
  }

  private at(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  private land(b: Beat): void {
    const calm = reduced();
    const silent = this.silent();
    const say = (id: SfxId, delay = 0, gain = 1, rate = 1) => void (silent || (delay && !calm ? this.at(delay, () => sfx(id, gain, rate)) : sfx(id, gain, rate)));
    const still = calm || silent;
    if (b.kind === "title") return this.title(b.change, still, say);
    const model = b.kind === "item" ? (this.models.get(b) ?? null) : null;
    const key = b.kind === "item" ? equipKeyFor(prefs.get()) : null;
    const row = rowOf(b, { model, key });
    this.insert(row, ORDER[b.kind], still);
    if (b.kind === "item") {
      model?.show();
      if (key) this.unkey = listenEquip(key, b.items[0], row);
    }
    if (still) {
      if (!silent) say(soundOf(b));
      if (calm && !silent) row.animate({ opacity: [0, 1] }, { duration: 140 });
      return;
    }
    if (b.kind === "overall") return this.overall(row, b.change, say);
    // The badge, the number or the item lands on its spot; the words are there already.
    const mark = row.querySelector<HTMLElement>(".er-mark");
    row.animate({ opacity: [0, 1] }, { duration: 120, fill: "backwards" });
    if (b.kind === "level") return this.level(row, b, say);
    say(soundOf(b), 90);
    if (b.kind === "achievement") {
      const tokens = [...row.querySelectorAll<HTMLElement>(".tk")];
      tokens.forEach((t, i) => stamp(t, 60 + i * 130, true));
      // More badges than one: a soft tick each, a step higher.
      tokens.slice(1).forEach((_, i) => say("count_tick", 190 + i * 130, 1, 1 + (i + 1) * 0.12));
      if (b.list.some(rare)) this.at(260, () => tokens[0]?.isConnected && ring(tokens[0], "var(--amber)"));
      return;
    }
    if (mark) mark.animate(arcKeyframes(-26, 6, 16, !potato()), { duration: 420, fill: "backwards" });
    if (mark && rarityLadder(b.items[0].rarity).ring) this.at(420, () => mark.isConnected && ring(mark, b.items[0].color ?? "var(--amber)"));
  }

  /** Puts a row in its spot: what's under it slides down once. */
  private insert(row: HTMLElement, at: number, still: boolean): void {
    const next = this.rows.find((r) => r.at > at)?.el ?? null;
    this.rows.push({ at, el: row });
    this.rows.sort((a, b) => a.at - b.at);
    const under: HTMLElement[] = [];
    for (let e: Element | null = next; e; e = e.nextElementSibling) under.push(e as HTMLElement);
    for (let e = this.el.nextElementSibling; e; e = e.nextElementSibling) if (!(e as HTMLElement).hidden) under.push(e as HTMLElement);
    const was = still ? 0 : (under[0]?.getBoundingClientRect().top ?? 0);
    this.el.hidden = false;
    this.el.insertBefore(row, next);
    if (still || !under.length) return;
    const dy = was - under[0].getBoundingClientRect().top;
    for (const e of under) e.animate({ transform: [`translateY(${dy.toFixed(1)}px)`, "none"] }, { duration: 200, easing: EASE_OUT });
  }

  private overall(row: HTMLElement, c: StandingChange, say: Say): void {
    row.animate(hopKeyframes(8, 3, false), { duration: 260, fill: "backwards" });
    const p = c.places!;
    const b = row.querySelector<HTMLElement>(".er-n")!;
    if (p.from !== null) countUp(b, p.from, p.to, 750, undefined, place, true);
    // The sound is for the place landing; until then a soft tick each time the ball comes down.
    say("place_up", p.from === null ? 120 : 560);
    this.at(560, () => b.isConnected && b.animate({ transform: ["none", "translateY(-0.16em)", "scale(1.06, 0.9)", "none"], offset: [0, 0.4, 0.75, 1] }, { duration: 300, easing: "ease-out" }));
    const hops = hopBar(row, c.was?.fraction ?? 0, c.title ? 1 : (c.progress?.fraction ?? 1), 40);
    for (let i = 1; i <= Math.min(2, hops); i++) say("count_tick", 40 + 260 * i - 10, 1, 1 + i * 0.12);
  }

  private level(row: HTMLElement, b: LevelBeat, say: Say): void {
    const box = row.querySelector<HTMLElement>(".reel-lvbox")!;
    const n = box.querySelector<HTMLElement>(".reel-lvn")!;
    n.textContent = String(b.from);
    // Several levels: at most three quick hops, the last one on the new level.
    const steps = Math.min(3, b.to - b.from);
    for (let i = 1; i <= steps; i++) {
      const to = i === steps ? b.to : b.from + i;
      this.at(100 + (i - 1) * 150, () => n.isConnected && hopLevel(box, n, to));
      if (i < steps) say("count_tick", 200 + (i - 1) * 150, 1, 1 + i * 0.12);
    }
    say("level_up", 130 + (steps - 1) * 150);
  }

  /** The title changes over: three rising hops over the old one, as the logo's arches, and the new one lands. */
  private title(c: StandingChange, still: boolean, say: Say): void {
    const t = c.title!;
    const row = titleRow(c);
    // The way starts over, towards the title after this one.
    const under = this.rows.find((r) => r.at === ORDER.overall)?.el;
    const fresh = under && c.progress ? wayOf(c.progress, c.group.name, c.progress.fraction) : null;
    this.insert(row, ORDER.title, still);
    const swap = () => under?.querySelector(".er-way")?.replaceWith(...(fresh ? [fresh] : []));
    const now = row.querySelector<HTMLElement>(".er-new")!;
    if (still || !t.from) {
      swap();
      say("rank_up");
      if (!still) now.animate(hopKeyframes(12, 10, !potato()), { duration: 360, fill: "backwards" });
      else if (!this.silent()) row.animate({ opacity: [0, 1] }, { duration: 140 });
      return;
    }
    const words = row.querySelector<HTMLElement>(".er-words")!;
    const old = h("b.er-old", { "aria-hidden": "true", style: `--c:${t.from.color}` }, t.from.name);
    const { run, lift } = ball();
    words.append(old, run);
    row.animate({ opacity: [0, 1] }, { duration: 140, fill: "backwards" });
    say("rank_up", TITLE_LEAD);
    // Off the start of the word, across it in three hops, each higher than the last.
    const total = TITLE_HOPS.reduce((a, b) => a + b, 0);
    run.animate({ transform: ["translateX(0)", "translateX(100%)"] }, { duration: total, delay: TITLE_LEAD, fill: "both", easing: "linear" });
    hops(lift, TITLE_HOPS.map((ms, i) => ({ ms, up: [0.55, 0.85, 1.25][i] })), TITLE_LEAD);
    run.animate({ opacity: [0, 1] }, { duration: 100, delay: TITLE_LEAD - 60, fill: "backwards" });
    // It comes down on the end of the word: the old one goes flat, the new one jumps up in its place.
    const land = TITLE_LEAD + total;
    old.animate({ transform: ["none", "scale(1.06, 0.12)"], opacity: [1, 0] }, { duration: 110, delay: land - 40, easing: EASE_IN, fill: "forwards" });
    now.animate(potato() ? hopKeyframes(6, 6, false) : [
      { transform: "scale(1.1, 0.1)", opacity: 0, easing: EASE_OUT },
      { transform: "translateY(-0.34em) scale(0.97, 1.08)", opacity: 1, offset: 0.42, easing: EASE_IN },
      { transform: "scale(1.07, 0.86)", offset: 0.72, easing: "ease-out" },
      { transform: "none" },
    ], { duration: 460, delay: land + 30, fill: "backwards" });
    row.querySelector(".er-sub")?.animate({ opacity: [0, 1] }, { duration: 200, delay: land + 260, fill: "backwards" });
    run.animate({ opacity: [1, 0] }, { duration: 260, delay: land + 420, fill: "forwards" }).finished.then(() => (run.remove(), old.remove()), () => {});
    this.at(land + 40, () => {
      if (!row.isConnected) return;
      const b = now.getBoundingClientRect();
      swap();
      if (fresh) hopBar(under!, 0, c.progress!.fraction, 120);
      burst({ x: b.left + b.width / 2, y: b.top + b.height * 0.4, count: 26, spread: 120, power: 0.55, accent: t.to.color });
    });
  }
}

type Say = (id: SfxId, delay?: number, gain?: number, rate?: number) => void;
const ORDER: Record<Beat["kind"], number> = { title: 0, overall: 1, level: 2, achievement: 3, item: 4 };
/** The title's three hops (ms), after the old title has been on its line for a moment. rank_up is cut to them. */
const TITLE_LEAD = 320;
const TITLE_HOPS = [170, 200, 250];

const soundOf = (b: Beat): SfxId => (b.kind === "overall" ? "place_up" : b.kind === "title" ? "rank_up" : b.kind === "level" ? "level_up" : b.kind === "item" ? "unlock" : b.list.some(rare) ? "achievement_rare" : "achievement");

/** Beats of the standing news, with the achievements the verdict had missed. */
export function newsBeats(n: StandingNews): Beat[] {
  const late = n.late.length ? rewardBeats({ ...rewardsShown(runRewards({ achievements: n.late, achievementShares: knownShares() })), levelUp: null }) : [];
  return [...standingBeats(n.change), ...late];
}

// ---------------------------------------------------------------------------------------------
// The ball (the logo's dot) and its hops

const RISE = "cubic-bezier(.333,.667,.667,1)", FALL = "cubic-bezier(.333,0,.667,.333)";

/** `run` is as wide as what it crosses, so translateX(100%) is the far end; `lift` is the way up. */
function ball(): { run: HTMLElement; lift: HTMLElement } {
  const lift = h("span.er-lift", null, h("i.er-ball"));
  return { run: h("span.er-run", { "aria-hidden": "true" }, lift), lift };
}

/** Parabolas one after another: `up` in em. */
function hops(lift: HTMLElement, list: { ms: number; up: number }[], delay: number): void {
  const total = list.reduce((a, b) => a + b.ms, 0);
  const frames: Keyframe[] = [];
  let t = 0;
  for (const x of list) {
    frames.push({ transform: "none", offset: t / total, easing: RISE }, { transform: `translateY(${-x.up}em)`, offset: (t + x.ms / 2) / total, easing: FALL });
    t += x.ms;
  }
  frames.push({ transform: "none", offset: 1 });
  lift.animate(frames, { duration: total, delay, fill: "backwards" });
}

/** The bar fills from `from` to `to` as the ball hops there: one hop for a little, up to three for a lot. How many. */
function hopBar(row: HTMLElement, from: number, to: number, delay: number): number {
  const run = row.querySelector<HTMLElement>(".er-way .er-run"), fill = row.querySelector<HTMLElement>(".er-fill");
  if (!run || !fill) return 0;
  const n = Math.max(1, Math.min(3, Math.ceil(Math.abs(to - from) * 5)));
  const total = 260 * n;
  const o: KeyframeAnimationOptions = { duration: total, delay, fill: "backwards", easing: "linear" };
  run.animate({ transform: [`translateX(${from * 100}%)`, `translateX(${to * 100}%)`] }, o);
  fill.animate({ transform: [`scaleX(${from})`, `scaleX(${to})`] }, o);
  hops(run.firstElementChild as HTMLElement, Array.from({ length: n }, () => ({ ms: 260, up: 0.8 })), delay);
  if (!potato()) run.querySelector(".er-ball")!.animate({ transform: ["none", "scale(1.4, 0.6)", "none"] }, { duration: 160, delay: delay + total });
  return n;
}

/** The old number leaves on a small arc, the new one drops in with a squash. */
function hopLevel(box: HTMLElement, n: HTMLElement, to: number): void {
  const ghost = h("b.reel-lvn.reel-lvold", { "aria-hidden": "true" }, n.textContent ?? "");
  box.append(ghost);
  ghost
    .animate({ transform: ["none", "translate(0.35em, -0.7em) rotate(14deg)", "translate(0.8em, 0.2em) rotate(30deg)"], opacity: [1, 1, 0] }, { duration: 260, easing: "linear" })
    .finished.then(() => ghost.remove(), () => ghost.remove());
  n.textContent = String(to);
  n.animate(
    { transform: ["translateY(-0.7em) scaleY(1.1)", "translateY(0) scale(1.08, 0.86)", "scale(0.98, 1.04)", "none"], opacity: [0, 1, 1, 1], offset: [0, 0.45, 0.75, 1] },
    { duration: 300, easing: "cubic-bezier(0.3, 0.7, 0.4, 1)", fill: "backwards" },
  );
}

// ---------------------------------------------------------------------------------------------
// The rows, as they end up (the pause menu shows the same ones, still)

interface RowOptions {
  model?: LiveEmblem | null;
  /** The key that puts the item on (KeyboardEvent.code); null: none free. */
  key?: string | null;
  /** In the pause menu there's a cursor: a button instead of the key. */
  button?: boolean;
}

function rowOf(b: Beat, o: RowOptions = {}): HTMLElement {
  if (b.kind === "title") return titleRow(b.change);
  if (b.kind === "overall") return overallRow(b.change);
  if (b.kind === "level") return levelRow(b);
  return b.kind === "achievement" ? achievementRow(b) : itemRow(b, o);
}

const line = (mark: Node | null, name: string, sub: string | null, end: Node | null = null) => h("div.er-row", null, h("span.er-mark", null, mark), h("div.er-text", null, h("b", null, name), sub ? h("span", null, sub) : null), end);

function wayOf(p: { text: string }, from: string, fraction: number): HTMLElement {
  const { run } = ball();
  run.style.transform = `translateX(${fraction * 100}%)`;
  const fill = h("i.er-fill", { style: `transform:scaleX(${fraction})` });
  return h("div.er-way", null, h("div.er-bar", { "aria-hidden": "true" }, h("span.er-track", null, fill), run), h("div.er-ends", null, h("span", null, from), h("span", null, p.text)));
}

function overallRow(c: StandingChange): HTMLElement {
  const p = c.places!;
  const up = p.from === null ? 0 : p.from - p.to;
  const sub = p.from === null ? "Your first place overall" : `Up ${num(up)} ${up === 1 ? "place" : "places"} overall`;
  // On the way to a title that this run reached, the bar runs to its end first (Earned.title starts the next one).
  const way = c.title?.from ? wayOf({ text: c.title.to.name }, c.title.from.name, 1) : c.progress ? wayOf(c.progress, c.group.name, c.progress.fraction) : null;
  return h("div.er-row.er-overall", null, h("div.er-place", null, h("b.er-n", null, place(p.to)), h("span", null, sub)), way);
}

function titleRow(c: StandingChange): HTMLElement {
  const t = c.title!;
  const p = c.places ? null : c.progress;
  return h("div.er-row.er-title", null, h("span.er-words", null, h("b.er-new", { style: `--c:${t.to.color}` }, t.to.name)), h("span.er-sub", null, t.from ? `New rank, up from ${t.from.name}` : "New rank", p ? h("span", null, `. ${p.text}`) : null));
}

const newOnes = (extras: CosmeticDef[]) => (extras.length ? `New: ${cosmeticList(extras)}` : null);

function levelRow(b: LevelBeat): HTMLElement {
  const box = h("span.reel-lvbox", null, h("b.reel-lvn", null, String(b.to)));
  const r = line(box, "Level up", newOnes(b.extras) ?? (b.left > 0 ? `${num(b.left)} XP to level ${b.to + 1}` : null));
  r.classList.add("er-level");
  return r;
}

function achievementRow(b: AchievementBeat): HTMLElement {
  const [a] = b.list;
  const many = b.list.length > 1;
  const shown = b.list.slice(0, 4);
  const names = b.list.map((x) => x.name);
  const sub = many ? (names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", ")) : a.desc;
  const r = line(h("span.er-tokens", null, ...shown.map((x) => badgeToken(x, { size: "md" }))), many ? `${b.list.length} achievements` : a.name, sub);
  const extra = newOnes(b.extras);
  if (extra) r.querySelector(".er-text")!.append(h("span", null, extra));
  const rare = rareText(b);
  // Across from the badge; on a phone with the other words.
  const narrow = typeof matchMedia === "function" && matchMedia("(max-width: 560px)").matches;
  if (rare) (narrow ? r.querySelector(".er-text")! : r).append(h(narrow ? "span" : "span.er-rare", null, rare));
  r.classList.add("er-ach");
  return r;
}

function itemRow(b: ItemBeat, o: RowOptions): HTMLElement {
  const [c, ...more] = b.items;
  const flat = h("span.er-flat", { "aria-hidden": "true" }, isLoadoutSlot(c.slot) ? loadoutSwatch(c, c.slot) : h("span.pf-sw.pf-sw-dot", { style: `--sw:${c.color ?? "var(--amber)"}` }));
  const mark = h("span.er-item", null, flat, o.model?.el ?? null);
  if (o.model && o.model.el.dataset.state !== "off") mark.classList.add("has-model");
  const sub = [itemKind(c), b.why && `for ${b.why}`].filter(Boolean).join(" ");
  const end = o.button
    ? h("button.btn.small", { type: "button", onclick: (e: Event) => void wear(c, (e.currentTarget as HTMLElement).closest<HTMLElement>(".er-row")!) }, "Equip")
    : o.key
      ? h("span.er-equip", null, h("kbd", null, keyLabel(o.key)), " Equip")
      : null;
  const r = line(mark, c.name, sub, end);
  if (more.length) r.querySelector(".er-text")!.append(h("span", null, `Also ${cosmeticList(more, 1)}`));
  r.classList.add("er-unlock");
  return r;
}

// ---------------------------------------------------------------------------------------------
// Putting the item on

/** Puts it on and says so in the row; a refusal says that instead. */
async function wear(c: CosmeticDef, row: HTMLElement): Promise<void> {
  const end = row.lastElementChild as HTMLElement;
  const say = (text: string) => {
    const s = h("span.er-equip.done", { role: "status" }, text);
    end.replaceWith(s);
    if (!reduced()) s.animate({ transform: ["scale(1.12)", "none"] }, spring(SPRINGS.pop));
  };
  sfx("ui_confirm");
  say("Equipped");
  if (!(await equipNow(c))) {
    sfx("ui_error");
    row.lastElementChild!.textContent = "Couldn't equip it";
  }
}

/** One press of `code` while the result is up. Taken before the game sees it. */
function listenEquip(code: string, c: CosmeticDef, row: HTMLElement): () => void {
  const off = () => removeEventListener("keydown", on, true);
  const on = (e: KeyboardEvent) => {
    if (e.code !== code || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTextField(e.target) || !row.isConnected || document.body.classList.contains("menu-open")) return;
    e.preventDefault();
    e.stopPropagation();
    off();
    void wear(c, row);
  };
  addEventListener("keydown", on, true);
  return off;
}

// ---------------------------------------------------------------------------------------------
// Off the result

/**
 * The result went before these had their turn (or the run was verified after a restart): one card at the bottom once you
 * stand still, led by the biggest of them, with the rest named. Places and levels alone aren't worth a card then: the
 * pause menu's "Last run" has them. `more`: the run's standing is still coming.
 */
export function tellLater(run: string, beats: readonly Beat[], more = false): void {
  owed.add(run, beats, performance.now(), more ? STANDING_WAIT : 0);
  if (owedTimer || owed.empty) return;
  owedTimer = window.setInterval(() => {
    const c = document.body.classList;
    const b = owed.take(performance.now(), !runGoing() && !c.contains("menu-open") && !c.contains("viewer-open"));
    if (b?.length) {
      const card = laterCard(b, openCustomise);
      if (card) celebrate(card);
    }
    if (!owed.empty) return;
    clearInterval(owedTimer);
    owedTimer = 0;
  }, 250);
}
const owed = new Owed();
let owedTimer = 0;

function laterCard(beats: readonly Beat[], equip: (slot: string) => void): Celebration | null {
  const c = laterCardOf(beats);
  if (!c) return null;
  const { heading: title, detail, achievements: tokens } = c;
  const to = c.title?.title?.to;
  if (to) return { kicker: "New rank", title, detail, color: to.color, emblem: titleEmblem(to.color), sound: "rank_up", ring: true, priority: 65, ms: 5000, key: `rank-${to.id}` };
  if (c.item) {
    const [item] = c.item.items;
    return { ...rarityLadder(item.rarity), stage: false, confetti: false, kicker: itemKind(item), title, detail, item, action: { label: "Equip", run: () => equip(item.slot) }, key: `unlock-${item.id}` };
  }
  return { kicker: tokens.length > 1 ? undefined : "Achievement", title, detail, tokens, sound: tokens.some(rare) ? "achievement_rare" : undefined, key: `ach-${tokens.map((a) => a.id).join(",")}` };
}

/** Everything the last verified run earned, still, for the pause menu ("Last run"); null when it earned nothing. */
export function lastRunEarned(): HTMLElement | null {
  const reel = lastRunReel();
  if (!reel && !last.beats.length) return null;
  const beats = [...last.beats].sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  return h("div.ec-earned.earned-still", null, reel, ...beats.map((b) => rowOf(b.kind === "overall" && b.change.title ? { ...b, change: { ...b.change, title: null } } : b, { button: api.available() })));
}
