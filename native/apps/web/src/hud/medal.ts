// The medal on the result (hud/result.ts holds it): the carrot you have, what the next one needs, and the rail under it with
// the map's four times. A run that brings a new one plays the moment out (hud/medal-plan.ts has every time and place): the
// dot slides from your old best to this run, each medal it passes lights up, and the last one lands in the big slot and
// knocks the old one off, with its own sound, shards and push. The crown comes down on it once the record is confirmed.
//
// Everything is there in its final state from the start and plays towards it: one-shot WAAPI on transform and opacity, set
// off once, sounds put on the audio clock beside it. So a busy main thread (the replay is being packed just then) can't
// pull picture and sound apart, and stopping is only cancelling: a restart leaves nothing behind (stop()). Reduced motion:
// it fades in, the hit sounds. Potato and phones: fewer shards, no glow, no dimming.

import "./medal.css";
import { runSounds, sfx } from "../audio";
import { MEDAL_LOOK, medalRank, medalSvg, nextMedal, type Medal, type MedalResult } from "../medals";
import { countUp } from "../notify";
import { shards } from "../notify/confetti";
import { EASE_OUT, FALLBACK_EASING, spring, SPRINGS } from "../notify/spring";
import { TOUCH_PLAY } from "../touch/mode";
import { h } from "../ui/dom";
import { aimLine, easeCss, MEDAL_TIMES, medalLine, medalPlan, railOf, shortTime, type MedalInput, type MedalLine, type MedalPlan, type Rail } from "./medal-plan";
import { pushView, stopPush } from "./push";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const potato = () => document.body.classList.contains("potato");

/** Down hard, one overshoot, still at 70% (the plan's `hit` is where it reaches the slot). */
const DROP = "linear(0, 0.32 9%, 0.74 19%, 1.05 29%, 1.14 37%, 1.09 46%, 1 60%, 0.985 70%, 1)";
const drop = () => ((globalThis as { CSS?: { supports?(p: string, v: string): boolean } }).CSS?.supports?.("animation-timing-function", DROP) ? DROP : FALLBACK_EASING);

interface Impact {
  shards: number;
  colors: string[];
  power: number;
  size: number;
  /** The picture's push (hud/push.ts) and how far the card goes down with it (em). */
  push: [zoom: number, ms: number];
  dip: number;
  rings: { color: string; ms: number; to: number; delay: number }[];
  /** The light that crosses the time, and how long it takes. */
  sweep?: [colors: string[], ms: number];
}
const { bronze: B, silver: S, gold: G, diamond: D } = MEDAL_LOOK;
const IMPACT: Record<Medal, Impact> = {
  bronze: { shards: 9, colors: [B.light, B.mid], power: 0.34, size: 0.009, push: [1.004, 240], dip: 0.33, rings: [] },
  silver: { shards: 16, colors: [S.light, S.mid, "#fff"], power: 0.44, size: 0.01, push: [1.008, 280], dip: 0.46, rings: [{ color: S.mid, ms: 480, to: 1.7, delay: 0 }] },
  gold: {
    shards: 34, colors: [G.light, G.mid, "#fff6d0", "#ff9a3c"], power: 0.62, size: 0.012, push: [1.018, 380], dip: 0.66,
    rings: [{ color: G.mid, ms: 560, to: 2.1, delay: 0 }, { color: G.light, ms: 700, to: 2.8, delay: 90 }],
    sweep: [["#ffe9a3", "#ffc42e", "#ffe9a3"], 760],
  },
  diamond: {
    shards: 64, colors: [D.light, D.mid, D.dark, "#fff", "#ff9be8", "#8dffd9"], power: 0.86, size: 0.014, push: [1.035, 520], dip: 0.92,
    rings: [{ color: "#fff", ms: 460, to: 2.2, delay: 0 }, { color: D.mid, ms: 720, to: 3.3, delay: 70 }, { color: D.dark, ms: 900, to: 4.2, delay: 150 }],
    sweep: [["#8dffd9", "#5cc8ff", "#b39bff", "#ff9be8"], 980],
  },
};
const GOLD = ["#ffd45e", "#fff6d0", "#ffb43c"];

export interface MedalStage {
  /** The big time over the card: the light crosses it. */
  time: HTMLElement;
  /** The card goes down a little with the hit. */
  card: HTMLElement;
  /** The HUD: the dark lies in it, under everything else. */
  hud: HTMLElement | null;
  /** The result can't be seen (Hide UI): sounds only. */
  unseen: boolean;
}

/** What the part shows when nothing moves. */
interface Still {
  medal: Medal | null;
  crowned: boolean;
  rail: Rail;
  /** The filled part of the rail, and the dot on it (null: no run to show). */
  fill: number;
  dot: number | null;
  line: MedalLine | null;
}

export class MedalPart {
  readonly el = h("div.ec-medal", { hidden: true });
  private input: MedalInput | null = null;
  private plan: MedalPlan | null = null;
  private stage: MedalStage | null = null;
  private anims: Animation[] = [];
  private timers: number[] = [];
  private extras: HTMLElement[] = [];
  private slot = h("div.ec-slot");
  private words = h("div.ec-words");
  private icon: SVGElement | null = null;
  /** performance.now() of the hit; -Infinity without one. */
  private hitAt = -Infinity;
  private numbersAt = 0;
  /** What is in the slot now. */
  private held: Medal | null = null;

  get shown(): boolean {
    return !this.el.hidden;
  }
  get medal(): Medal | null {
    return this.held;
  }

  /** ms until the place, the points and the XP may come (0: now). */
  numbersIn(): number {
    return Math.max(0, this.numbersAt - performance.now());
  }

  /** `lead`: ms until the dot leaves. */
  show(i: MedalInput, stage: MedalStage, lead: number): void {
    this.stop();
    this.input = i;
    this.stage = stage;
    const p = (this.plan = medalPlan(i));
    const calm = reduced(), fresh = p.kind === "new";
    const crowned = p.crowned && medalRank(i.now) > 0;
    const end = p.steps.at(-1)!.to;
    this.draw({ medal: i.now, crowned, rail: p.rail, fill: p.kind === "slower" ? p.steps[0].from : end, dot: end, line: medalLine(i.now, i.ms, i.times, { record: i.record, held: crowned && p.kind === "slower" }) });
    this.el.hidden = false;
    const t0 = performance.now();
    if (calm) {
      this.hitAt = fresh ? t0 : -Infinity;
      this.numbersAt = t0;
      if (fresh) sfx(`medal_${i.now!}`, 1, 1, 0.12);
      this.play(this.el, { opacity: [0, 1] }, { duration: 240 });
      return;
    }
    this.hitAt = p.hit === null ? -Infinity : t0 + lead + p.hit;
    this.numbersAt = t0 + lead + p.numbers;
    this.slide(p, lead);
    if (fresh) this.land(i, p, lead + p.hit!);
    else this.count(i, p, lead);
  }

  /**
   * The record is confirmed: the crown comes down on the medal, and `landed` runs as it hits. A medal that hasn't only just
   * landed comes down again first, with its whole build-up. Returns in how many ms the crown leaves (its music goes with it).
   */
  record(landed: () => void): number {
    const i = this.input, now = performance.now();
    if (!i) return (landed(), 0);
    const { crown: after, crownLands, numbers, swell } = MEDAL_TIMES;
    const calm = reduced(), unseen = !!this.stage?.unseen, k = medalRank(this.held) - 1;
    const again = k >= 0 && now - this.hitAt > 1500;
    if (again) this.hitAt = now + (calm ? 0 : this.numbersIn() + swell + MEDAL_TIMES.hit[k]);
    const hit = Math.max(0, this.hitAt - now), at = calm ? 0 : Math.max(this.numbersIn() - numbers, this.hitAt + after - now, 0);
    if (again) {
      this.numbersAt = now + (calm ? 0 : hit + numbers);
      sfx(`medal_${this.held!}`, 1, 1, hit / 1000);
      if (!calm) sfx("medal_swell", 1, 1, (hit - MEDAL_TIMES.hit[k] - swell) / 1000);
      if (!calm && !unseen) {
        const ms = MEDAL_TIMES.land[k];
        this.play(this.icon!, [
          { transform: "none" },
          { transform: "scale(1.5) rotate(9deg) translateY(-9%)", offset: 0.16, easing: "cubic-bezier(.6, 0, .9, .5)" },
          { transform: "none", offset: 0.3 },
          { transform: "scale(.9)", offset: 0.42 },
          { transform: "none" },
        ], { duration: ms, delay: hit - ms * 0.3, easing: "ease-out" });
        this.impact(this.held!, hit, hit - MEDAL_TIMES.hit[k] - swell);
      }
    }
    sfx("medal_crown", 1, 1, (at + (calm ? 120 : crownLands)) / 1000);
    const crown = crownOf();
    const say = () => {
      const name = this.words.querySelector<HTMLElement>(".ec-name");
      if (name) {
        name.textContent = "World record";
        name.style.color = "";
        name.classList.add("wr");
        if (!calm && !unseen) this.play(name, { transform: ["scale(1.25)", "none"] }, { ...spring(SPRINGS.pop) });
      }
      this.words.querySelector(".ec-line")?.replaceChildren("Yours until someone beats it");
      landed();
    };
    this.slot.querySelector(".ec-crown")?.remove();
    this.slot.append(crown);
    if (calm) {
      this.play(crown, { opacity: [0, 1] }, { duration: 240 });
      say();
      return at;
    }
    const fall = 620;
    this.play(crown, [
      // (The fall's own easing: over the whole animation it would move the hit, at half the time, away from its sound.)
      { transform: "translateY(-56%) rotate(34deg)", opacity: 0, easing: "cubic-bezier(.5, 0, .9, .5)" },
      { opacity: 1, offset: 0.15 },
      { transform: "scale(1.12, .8)", offset: 0.5, easing: "cubic-bezier(.2, .8, .4, 1)" },
      { transform: "translateY(-10%) rotate(-2deg)", offset: 0.7, easing: "cubic-bezier(.6, 0, .9, .6)" },
      { transform: "none" },
    ], { duration: fall, delay: at + crownLands - fall / 2 });
    this.at(at + crownLands, () => {
      say();
      if (!unseen) this.burst(26, GOLD, 0.5, 0.011);
    });
    if (!unseen) this.sweep(GOLD, 800, at + crownLands);
    return at;
  }

  /** The verdict's own reading: usually the same. Where it differs the server is right, and it's put right quietly. */
  verdict(m: MedalResult): void {
    const i = this.input;
    if (!i || (m.now === this.held && m.times.diamond === i.times.diamond && m.times.gold === i.times.gold && m.times.silver === i.times.silver && m.times.bronze === i.times.bronze)) return;
    this.settle({ ...i, ...m });
  }

  /** The run was refused: back to what you had before it. */
  refuse(): void {
    const i = this.input;
    if (!i) return;
    this.settle({ ...i, now: i.before }, true);
  }

  /** Everything stops where it is and leaves nothing: sounds, shards, the dark, the push. */
  stop(): void {
    this.halt();
    this.el.hidden = true;
    this.el.replaceChildren();
    this.input = this.plan = this.stage = null;
    this.held = null;
    this.hitAt = -Infinity;
    this.numbersAt = 0;
  }

  private halt(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    for (const a of this.anims) a.cancel();
    this.anims = [];
    for (const e of this.extras) e.remove();
    this.extras = [];
    stopPush();
  }

  /** The still picture for `i`, faded in: no hit, no slide. */
  private settle(i: MedalInput, refused = false): void {
    if (!refused) runSounds.cutMedal(); // (a refusal has its own words; what already sounds may end)
    else if (performance.now() < this.hitAt) runSounds.cutMedal();
    this.halt();
    this.input = i;
    this.hitAt = -Infinity;
    this.numbersAt = 0;
    const rail = railOf(i.times, i.best === null ? [i.ms] : [i.ms, i.best]);
    const crowned = i.best !== null && i.record !== null && i.best <= i.record && i.now !== null;
    const at = refused ? i.best : i.ms;
    this.draw({
      medal: i.now, crowned, rail,
      fill: at === null ? 0 : rail.at(refused || i.best === null ? at : Math.min(at, i.best)),
      dot: at === null ? null : rail.at(at),
      line: at === null ? aimLine(i.now, i.times) : medalLine(i.now, at, i.times, { record: i.record, held: crowned && refused }),
    });
    this.play(this.el, { opacity: [0.35, 1] }, { duration: 260 });
  }

  // -------------------------------------------------------------------------------------------

  private draw(s: Still): void {
    this.held = s.medal;
    this.icon = svgOf(medalSvg(s.medal));
    this.slot.replaceChildren(this.icon, ...(s.crowned ? [crownOf()] : []));
    this.words.replaceChildren(...wordsOf(s.medal, s.line));
    const has = medalRank(s.medal);
    const marks = s.rail.marks.map((m) =>
      h("div.ec-m", { "data-mark": m.medal, class: medalRank(m.medal) <= has ? "got" : "", style: `left:${pct(m.x)}` }, h("div.ec-m-ic", { html: medalSvg(medalRank(m.medal) <= has ? m.medal : null) }), h("span", null, shortTime(m.ms))),
    );
    const rail = h(
      "div.ec-rail", { "aria-hidden": "true" },
      h("i.ec-bar"),
      h("i.ec-fill", { style: `transform:scaleX(${s.fill.toFixed(4)})` }),
      ...marks,
      s.dot === null ? null : h("span.ec-run", { style: `transform:translateX(${pct(s.dot)})` }, h("i.ec-dot")),
    );
    this.el.replaceChildren(h("div.ec-won", null, this.slot, this.words), rail);
  }

  /** The dot's way, with the rail filling behind it (a slower run leaves the fill at your best). */
  private slide(p: MedalPlan, lead: number): void {
    const total = p.steps.reduce((a, s) => a + s.ms, 0);
    const frames = (at: (x: number) => string): Keyframe[] => {
      let t = 0;
      const out: Keyframe[] = p.steps.map((s) => {
        const k = { transform: at(s.from), offset: t / total, easing: easeCss(s.ease) };
        t += s.ms;
        return k;
      });
      return [...out, { transform: at(p.steps.at(-1)!.to), offset: 1 }];
    };
    const o = { duration: total, delay: lead };
    const run = this.el.querySelector<HTMLElement>(".ec-run")!;
    this.play(run, frames((x) => `translateX(${pct(x)})`), o);
    if (p.kind !== "slower") this.play(this.el.querySelector(".ec-fill")!, frames((x) => `scaleX(${x.toFixed(4)})`), o);
    // It comes to rest with a small pop when nothing lands.
    if (p.kind !== "new") this.play(run.firstElementChild!, { transform: ["scale(1.7)", "none"] }, { ...spring(SPRINGS.pop), delay: lead + total, fill: "none" });
    for (const x of p.passes) {
      const m = this.el.querySelector<HTMLElement>(`.ec-m[data-mark="${x.medal}"]`);
      if (!m) continue;
      const ic = m.firstElementChild as HTMLElement, at = lead + x.at;
      const empty = this.extra(h("div.ec-m-ic", { html: medalSvg(null) }), m);
      this.play(empty, { opacity: [1, 1] }, { duration: Math.max(1, at) }, () => empty.remove());
      this.play(ic, { opacity: [0, 1] }, { duration: 1, delay: at });
      this.play(ic, { transform: ["scale(2.1) translateY(-12%)", "none"] }, { duration: 460, delay: at, easing: drop(), fill: "none" });
      this.play(m.lastElementChild!, { opacity: [0.55, 1] }, { duration: 160, delay: at });
      if (!x.last && x.medal !== "diamond") sfx(`medal_pass_${x.medal}`, 1, 1, at / 1000);
    }
  }

  /** The same medal: what is left to the next one counts down with the dot. */
  private count(i: MedalInput, p: MedalPlan, lead: number): void {
    const left = this.words.querySelector<HTMLElement>(".ec-left");
    if (!left || i.best === null || p.kind !== "best" || potato()) return;
    const next = nextMedal(i.now, i.times);
    if (!next) return;
    const by = i.best - i.ms, to = i.ms - next.ms;
    left.textContent = shortTime(to + by);
    this.at(lead, () => countUp(left, to + by, to, p.steps[0].ms, undefined, shortTime, true));
  }

  /** The new medal comes down, `hit` ms from now. */
  private land(i: MedalInput, p: MedalPlan, hit: number): void {
    const st = this.stage!, now = i.now!, k = medalRank(now) - 1, icon = this.icon!;
    const ms = MEDAL_TIMES.land[k], at = hit - MEDAL_TIMES.hit[k];
    // What was there, until then: the old carrot goes over the side, an empty place just gives way.
    const old = this.extra(h("div.ec-old", { "aria-hidden": "true", html: medalSvg(i.before, { crown: p.crowned && !!i.before }) }), this.slot);
    this.slot.prepend(old);
    this.play(old, i.before
      ? [
          { transform: "none", opacity: 1 },
          { transform: "translate(-55%, -30%) rotate(-70deg)", opacity: 1, offset: 0.35, easing: "cubic-bezier(.5, 0, .9, .6)" },
          { transform: "translate(-105%, 150%) rotate(-200deg)", opacity: 0 },
        ]
      : { opacity: [1, 0] }, { duration: i.before ? 620 : 60, delay: at, easing: "cubic-bezier(.1, .7, .4, 1)" }, () => old.remove());
    const big = [1.9, 2.2, 2.7, 3.3][k];
    this.play(icon, [
      { transform: `scale(${big}) rotate(${10 + k * 4}deg)`, opacity: 0 },
      { transform: `scale(${(big * 0.86).toFixed(2)}) rotate(${8 + k * 3}deg)`, opacity: 1, offset: 0.1 },
      { transform: "none", opacity: 1 },
    ], { duration: ms, delay: at, easing: drop() });
    // The words: what you had until it lands.
    const was = this.extra(h("div.ec-words.ec-words-old", { "aria-hidden": "true" }, ...wordsOf(i.before, i.best === null ? aimLine(i.before, i.times) : medalLine(i.before, i.best, i.times, { record: i.record, held: p.crowned }))), this.words.parentElement!);
    this.play(was, { opacity: [1, 0] }, { duration: 90, delay: at }, () => was.remove());
    for (const e of [...this.words.children]) this.play(e, { opacity: [0, 1], transform: ["translateX(-1em)", "none"] }, { duration: 320, delay: at + 150, easing: EASE_OUT });

    sfx(`medal_${now}`, 1, 1, hit / 1000);
    if (p.swell) sfx("medal_swell", 1, 1, (hit - p.hit!) / 1000);
    if (!st.unseen) this.impact(now, hit, p.swell ? hit - p.hit! : null);
  }

  /** What a medal's hit does to the picture, `hit` ms from now. `dark`: the scene goes dark from then on, until the hit. */
  private impact(m: Medal, hit: number, dark: number | null): void {
    const st = this.stage!, fx = IMPACT[m], light = !potato() && !TOUCH_PLAY;
    if (dark !== null && light && st.hud) {
      // The scene goes dark with the swell and clears on the hit.
      const e = this.extra(h("div.ec-dark", { "aria-hidden": "true" }), st.hud);
      st.hud.prepend(e);
      const all = hit - dark + 420, u = (v: number) => v / all;
      this.play(e, [
        { opacity: 0, easing: "ease-in" },
        { opacity: 1, offset: u(MEDAL_TIMES.swell) },
        { opacity: 1, offset: u(hit - dark), easing: "ease-out" },
        { opacity: 0 },
      ], { duration: all, delay: dark }, () => e.remove());
    }
    for (const r of fx.rings) {
      const e = this.extra(h("i.ec-ring", { style: `border-color:${r.color}` }), this.slot);
      this.play(e, [{ transform: "scale(.55)", opacity: 0.95 }, { transform: `scale(${r.to})`, opacity: 0 }], { duration: r.ms, delay: hit + r.delay, easing: EASE_OUT, fill: "none" }, () => e.remove());
    }
    if (light && m === "gold") this.glow("ec-glow", 1100, 0.9, 0, hit);
    if (light && m === "diamond") (this.glow("ec-glow", 1500, 1, 0, hit), this.glow("ec-rays", 1900, 0.9, 70, hit));
    if (fx.sweep) this.sweep(...fx.sweep, hit);
    this.play(st.card, { transform: ["none", `translateY(${fx.dip}em)`, "none"], offset: [0, 0.2, 1] }, { duration: fx.push[1] * 0.7, delay: hit, easing: "ease-out", fill: "none" });
    pushView(...fx.push, hit);
    this.at(hit, () => this.burst(fx.shards, fx.colors, fx.power, fx.size, m === "diamond" ? 0.8 : 1));
  }

  private burst(count: number, colors: readonly string[], power: number, size: number, gravity = 1): void {
    const b = this.slot.getBoundingClientRect(), w = this.stage?.card.getBoundingClientRect().width ?? 0;
    if (b.width) shards({ x: b.left + b.width / 2, y: b.top + b.height / 2, count, colors, power, size, gravity, unit: w * 2 });
  }

  private glow(cls: string, ms: number, peak: number, spin: number, delay: number): void {
    const e = this.extra(h(`i.${cls}.${cls}-${this.held}`), this.slot);
    this.slot.prepend(e);
    this.play(e, [
      { opacity: 0, transform: "scale(.5)" },
      { opacity: peak, offset: 0.12, transform: `scale(1) rotate(${spin * 0.12}deg)` },
      { opacity: 0, transform: `scale(1.08) rotate(${spin}deg)` },
    ], { duration: ms, delay, easing: "ease-out", fill: "none" }, () => e.remove());
  }

  /** Light across the big time. */
  private sweep(colors: readonly string[], ms: number, delay: number): void {
    const time = this.stage?.time;
    if (!time || potato() || TOUCH_PLAY) return;
    this.at(delay, () => {
      const e = this.extra(h("span.ec-sheen", { "aria-hidden": "true", style: `background-image:linear-gradient(100deg, transparent 38%, ${colors.join(", ")}, transparent 62%)` }, time.textContent ?? ""), time);
      this.play(e, { backgroundPosition: ["130% 0", "-30% 0"] }, { duration: ms, easing: "ease-in-out" }, () => e.remove());
    });
  }

  private play(el: Element, frames: Keyframe[] | PropertyIndexedKeyframes, o: KeyframeAnimationOptions, done?: () => void): void {
    const a = el.animate(frames, { fill: "backwards", ...o });
    this.anims.push(a);
    if (done) void a.finished.then(done, done);
  }
  private at(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }
  private extra(e: HTMLElement, to: HTMLElement): HTMLElement {
    to.append(e);
    this.extras.push(e);
    return e;
  }
}

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const svgOf = (html: string) => h("span", { html }).firstElementChild as SVGElement;

/** The crown alone, over the carrot at the same size. */
function crownOf(): SVGElement {
  const s = svgOf(medalSvg(null, { crown: true }));
  s.setAttribute("class", "ec-crown");
  s.setAttribute("aria-hidden", "true");
  s.querySelector("g")?.remove();
  return s;
}

function wordsOf(m: Medal | null, l: MedalLine | null): HTMLElement[] {
  const name = h("b.ec-name", m ? { style: `color:${MEDAL_LOOK[m].mid}` } : null, m ? MEDAL_LOOK[m].label : "No medal yet");
  return [name, h("span.ec-line", null, ...(l ? [l.before, l.at && h("b", null, l.at), l.after, l.left && h("span.ec-left", null, l.left), l.end] : []))];
}
