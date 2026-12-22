// The end of a run (design audit ingame.md P1, P2, P9; feedback.md P2): the HUD timer becomes the result.
//
// No card: the time is set straight over the world in HUD type, at upper centre. On finish it flies there from the HUD
// timer (one FLIP transform: the eye follows the number it watched all run), its digits roll and lock left to right
// with three rising ticks, then the delta slides out from under it. Three tiers:
//   - a slower run: quiet. Muted red delta, no stamp, plain finish sting (session.ts).
//   - a PB: "New PB" stamps beside the delta; the corner PB readout is struck through and replaced (hud.ts pbLedger).
//   - faster than the world record we know of (session.ts fetches it once per map / style / track): the time turns gold
//     at once and breathes slowly while the server checks it. Verified as the record, it slams (stamp, one sheen,
//     confetti from the time itself, the WR sting or the world record tune) and the word becomes "World record". No separate banner in game.
// Under it: one quiet submission line with the XP (hud/reel.ts), what the run earned in rows that land one after another
// (hud/earned.ts) and, after two seconds, "R to go again". A restart cuts all of it off at once.
// While it's up its bottom edge is published as --endcard-bottom (it grows as lines arrive: the submission, a mode's
// line, the reel), and in-game whispers (notify.css: "♪ track", "Flashlight on") sit under it instead of on it.
// Everything is one-shot WAAPI on transform / opacity after the run; reduced motion lands it all at once (sounds stay).

import { bestBall, recordMark } from "../brand/motion";
import { h } from "../ui/dom";
import { formatTime } from "../timer";
import { api } from "../api";
import { finishMark, MARK_SVG, markFor } from "../finish-mark";
import { sfx, wrMusic } from "../audio";
import { countUp, landIn, ring, stamp } from "../notify";
import { burst } from "../notify/confetti";
import { spring, SPRINGS } from "../notify/spring";
import { rewardsShown, runRewards } from "../ui/unlocks";
import { hideUiHint, hideUiKey, uiHidden } from "../ui/hide-ui";
import { countWord, formatDelta, splitLead } from "./time-face";
import { rankChange } from "./rank-change";
import { closeLevel } from "../next-steps";
import { hasRewards, noteReel, playReel } from "./reel";
import { Earned, noteEarned, tellLater } from "./earned";
import { rewardBeats } from "./earned-plan";
import { onStandingNews } from "../overall";
import { playedText } from "../map-time";
import { tierWord, type TileMap } from "../ui/map-tile";
import { mapArt } from "../ui/thumbs";
import type { Behind } from "../board-place";
import type { Submission } from "../api";
import { outdatedRefusal } from "../uploads";
import type { RunResult, SubmissionView } from "../hud";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const potato = () => document.body.classList.contains("potato");

export interface ShowOptions {
  /** Where the HUD timer's digits were (the time flies from there); null: it just lands. */
  from: DOMRect | null;
  /** World record we know of for this board (seconds), or null. */
  wr: number | null;
  /** The restart key's label ("R"). */
  restartKey: string;
}

/** The rows under the numbers (next-map-mode.ts). */
export interface ResultNext {
  /** The map Enter goes to; null: only "Go again". */
  map: TileMap | null;
  /** Who the run is just behind, when it's known. */
  behind: Behind | null;
}

export class ResultCard {
  readonly el = h("div#hud-endcard", { role: "status", "aria-live": "polite", hidden: true });
  private sub = h("div.endcard-sub");
  private reel = h("div.endcard-reel", { hidden: true });
  private earned = new Earned();
  private extra = h("div.endcard-extra", { hidden: true });
  /** One line of text, never a control: the pointer is locked here (ui/keep-run.ts). */
  private keep = h("div.ec-keep", { hidden: true });
  private next = h("div.ec-next", { hidden: true });
  private restartKey = "R";
  private time: HTMLElement | null = null;
  private word: HTMLElement | null = null;
  /** The time's digits after the leading zeros (they hold the decimal point). */
  private digits: Text | null = null;
  private note: HTMLElement | null = null;
  private hint: HTMLElement | null = null;
  private result: RunResult | null = null;
  private provisional = false;
  private timers: number[] = [];
  private raf = 0;
  private stopReel: (() => void) | null = null;
  private progressSince: number | null = null;
  private lastVerified = "";
  private rewarded = new Set<string>();
  /** Follows the card's height while it's up (publishBottom). */
  private sizes = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.publishBottom()) : null;
  /** Called when a verified world record lands (the HUD keeps the new record time). */
  onRecord: ((time: number) => void) | null = null;

  constructor() {
    // The overall standing comes a moment after the verdict (online.ts). A result that's gone by then: a card later.
    onStandingNews((n) => this.earned.standing(n));
  }

  get shown(): boolean {
    return !this.el.hidden;
  }

  get isPB(): boolean {
    return !!this.result?.newPB && !this.result.tooShort;
  }

  show(r: RunResult, o: ShowOptions): void {
    this.cancel();
    this.setNext(null);
    this.restartKey = o.restartKey;
    this.result = r;
    this.lastVerified = "";
    // A finish under the leaderboard's minimum (stacked zones) has no time worth showing: "Too short", no PB, no delta.
    const short = !!r.tooShort;
    const pb = r.newPB && !short;
    const final = short ? "Too short" : formatTime(r.time);
    const [lead, rest] = short ? ["", final] : splitLead(final);
    const restNode = document.createTextNode(rest);
    this.provisional = pb && o.wr !== null && r.time < o.wr;
    // It may be the record: fetch the next world record tune now (if that's on), so it's ready for the verdict.
    if (pb && (o.wr === null || r.time < o.wr)) void wrMusic.prefetch();
    const delta = r.previousPB === null || short ? null : r.time - r.previousPB;
    const time = (this.time = short
      ? h("div.ec-time.ec-short", null, final)
      : h("div.ec-time", null, h("span.t-lead", null, lead), h("span.t-rest", null, restNode)));
    this.word = pb ? h("b.ec-word", null, r.previousPB === null ? "First PB" : "New PB") : null;
    const deltaEl = delta === null ? null : h("span.ec-d", null, formatDelta(delta));
    const deltaRow = this.word || deltaEl ? h(`div.ec-delta${pb ? ".ahead" : ".behind"}`, null, this.word, deltaEl) : null;
    this.note = this.provisional ? h("div.ec-note", null, "Faster than the world record. Checking it…") : null;
    // The map's attempts and time played on this device follow the run's own numbers.
    const onMap = r.onMap;
    const stats = h(
      "div.ec-stats",
      null,
      h("span", null, h("b", null, String(r.jumps)), ` ${countWord(r.jumps, "jump")}`),
      h("span", null, h("b", null, String(r.strafes)), ` ${countWord(r.strafes, "strafe")}`),
      h("span", null, h("b", null, `${r.sync.toFixed(1)}%`), " sync"),
      onMap?.attempts ? h("span", null, h("b", null, String(onMap.attempts)), onMap.attempts === 1 ? " attempt" : " attempts") : null,
      onMap && onMap.seconds >= 60 ? h("span", null, h("b", null, playedText(onMap.seconds)), " played") : null,
    );
    this.el.className = this.provisional ? "wr-prov" : pb ? "pb" : "slow";
    this.sub.className = "endcard-sub";
    this.sub.replaceChildren();
    this.reel.hidden = true;
    this.reel.replaceChildren();
    this.keep.hidden = true;
    // The time (and its PB / WR word) floats over the world; the rest sits in one quiet card under it.
    const card = h("div.ec-card", null, stats, this.sub, this.reel, this.earned.el, this.extra, this.keep, this.next);
    this.hint = h("div.ec-hint", null, `${o.restartKey} to go again`);
    const parts: (HTMLElement | null)[] = [r.track ? h("div.ec-track", null, r.track) : null, time, deltaRow, this.note, card, this.hint];
    this.el.replaceChildren(...parts.filter((e): e is HTMLElement => !!e));
    this.el.hidden = false;
    this.drawMark(time, pb);
    this.sizes?.observe(this.el);
    this.publishBottom();
    this.digits = restNode;
    if (reduced()) {
      sfx("count_tick", 1, 1.12);
      return;
    }
    // A PB: the ball lands as the decimal point once the digits have locked (measured here, before anything moves).
    if (pb) bestBall(time, restNode);
    // 0 ms: the time flies up from the HUD timer (FLIP: the same number, so the eye follows it) with a flash.
    const to = time.getBoundingClientRect();
    if (o.from && to.height > 0) {
      const dx = o.from.left + o.from.width / 2 - (to.left + to.width / 2);
      const dy = o.from.top + o.from.height / 2 - (to.top + to.height / 2);
      const s = Math.max(0.2, o.from.height / to.height);
      time.animate({ transform: [`translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${s.toFixed(3)})`, "none"] }, { ...spring(SPRINGS.pop), fill: "backwards" });
    } else landIn(time, "translateY(-10px) scale(0.96)");
    if (!potato()) {
      const flash = h("span.ec-flash", { "aria-hidden": "true" }, final);
      time.append(flash);
      flash.animate({ opacity: [1, 1, 0], offset: [0, 0.27, 1] }, { duration: 300, easing: "ease-out" }).finished.then(() => flash.remove(), () => flash.remove());
    }
    // 0–280 ms: the digits roll, then lock left to right (minutes, seconds, milliseconds), a tick each, rising.
    if (!short) this.roll(restNode, rest);
    // ~320 ms: the delta slides out from under the time; a PB stamps its word.
    if (deltaRow) landIn(deltaRow, "translateY(-6px)", 320);
    if (this.word) stamp(this.word, 430);
    if (this.note) landIn(this.note, "translateY(-4px)", 520);
    card.animate({ opacity: [0, 1], transform: ["translateY(6px)", "none"] }, { duration: 260, delay: 380, easing: "ease-out", fill: "backwards" });
  }

  /** A supporter's finish mark under the time of a personal best (finish-mark.ts; nothing while its switch is off). */
  private drawMark(time: HTMLElement, pb: boolean): void {
    const pick = finishMark();
    if (!markFor({ pb, supporter: true, pick })) return;
    void api.me().then((me) => {
      const id = markFor({ pb, supporter: !!me?.supporter, pick });
      if (!id || !time.isConnected || this.time !== time) return;
      const mark = h(`span.ec-mark.ec-mark-${id}`, { "aria-hidden": "true", html: MARK_SVG[id] });
      time.after(mark);
      if (reduced() || potato()) return;
      // Drawn left to right once the digits have locked; Sparks come up together.
      mark.animate(
        id === "sparks" ? { opacity: [0, 1], transform: ["translateY(0.35em) scale(0.8)", "none"] } : { clipPath: ["inset(-20% 100% -20% 0)", "inset(-20% 0 -20% 0)"] },
        { duration: id === "sparks" ? 420 : 620, delay: 420, easing: "cubic-bezier(0.3, 0.7, 0.2, 1)", fill: "backwards" },
      );
    });
  }

  /** The digits of `rest` spin, then lock in three groups ("1:31" / ".42" / "0"-ish: up to each separator). */
  private roll(node: Text, rest: string): void {
    const locks = [rest.indexOf(":") + 1, rest.indexOf(".") + 1, rest.length].filter((v, i, a) => v > 0 && a.indexOf(v) === i);
    const at = [110, 195, 280];
    const t0 = performance.now();
    let locked = 0;
    let shown = "";
    const spin = (keep: number) => rest.slice(0, keep) + rest.slice(keep).replace(/\d/g, () => String((Math.random() * 10) | 0));
    const frame = () => {
      const t = performance.now() - t0;
      while (locked < locks.length && t >= at[locked]) {
        sfx("count_tick", 1, 1 + locked * 0.12);
        locked++;
      }
      const keep = locked ? locks[locked - 1] : 0;
      if (keep >= rest.length) {
        node.data = rest;
        this.raf = 0;
        return;
      }
      const s = spin(keep);
      if (s !== shown) node.data = shown = s;
      this.raf = requestAnimationFrame(frame);
    };
    node.data = spin(0);
    this.raf = requestAnimationFrame(frame);
  }

  /**
   * Updates the submission line (queued -> verifying -> verified #3), the WR moment and what the run earned. `mine`
   * false: the news is about an earlier run than the one shown, whose rewards wait for a card of their own.
   */
  setSubmission(s: SubmissionView, mine = true): void {
    if (!mine && s.status !== "verified") return;
    let text = "";
    let cls = "";
    let progress: number | null = null;
    if (s.status !== "verifying") this.progressSince = null;
    switch (s.status) {
      case "local":
        text = "Saved on this device.";
        cls = "dim";
        break;
      case "submitting":
        text = "Submitting…";
        cls = "pending";
        break;
      case "queued":
        text = "Waiting for verification…";
        cls = "pending";
        break;
      case "verifying":
        text = "Verifying replay…";
        cls = "pending";
        // Long runs report how far the server's re-simulation is (GET /submissions/:id `progress`). The bar only shows
        // once there's something to show, so a run that verifies in a moment never flashes one.
        if ("progress" in s && s.progress !== undefined) {
          this.progressSince ??= performance.now();
          if (s.progress > 0 || performance.now() - this.progressSince > 1500) progress = s.progress;
        }
        if (progress !== null) text = `Verifying replay… ${Math.floor(progress * 100)}%`;
        break;
      case "verified":
        if ("rank" in s && s.id !== this.lastVerified) {
          this.lastVerified = s.id;
          if (mine) this.showVerified(s);
        }
        this.reward(s, mine);
        if (!mine) return;
        if (this.sub.querySelector(".ec-n, .ec-rank")) return; // the counted line (showVerified) stays
        text = "Verified";
        cls = "ok";
        break;
      case "rejected":
        if ("code" in s && s.code === "unranked_map") {
          text = "Unranked map. Saved on this device.";
          cls = "dim";
        } else if (!s.id && "code" in s && outdatedRefusal(s.code)) {
          // This tab is older than what the server takes now (a deploy since it loaded): what to do, in one line.
          if (s.reason) console.info("run not accepted:", s.reason);
          text = "Not submitted: this page is out of date. Reload it to update.";
          cls = "bad";
        } else if (s.id) {
          if (s.reason) console.info("run not accepted:", s.reason);
          text = "Not accepted: the replay didn't check out.";
          cls = "bad";
          this.el.classList.add("rejected");
        } else {
          // Practice runs: expected, not a failure.
          text = `Not submitted${s.reason ? `: ${s.reason}` : ""}.`;
          cls = "dim";
        }
        this.unprovisional();
        break;
      case "unsent":
        // Kept on this device and sent again (uploads.ts): after a moment for a lost connection, once the server can take
        // it for a limit, on the next visit otherwise (the size limit may have been raised by then).
        if (!this.sub.classList.contains("bad")) sfx("ui_error");
        text = s.failure === "network" ? "Couldn't upload. Trying again soon."
          : s.failure === "guest_limit" ? "Saved on this device. Your network has too many new players right now, so it uploads once that clears. Signing in avoids this."
          : s.failure === "rate_limited" ? "Saved on this device. It uploads by itself in a few minutes."
          : "Couldn't upload. It goes up next time you play.";
        cls = "bad";
        this.unprovisional();
        break;
      case "error":
        if (!this.sub.classList.contains("bad")) sfx("ui_error");
        // With an id: uploaded, but the server couldn't verify it (our problem, not the run's). Without: upload failed.
        text = "id" in s && s.id ? "The server couldn't verify it. Your run is saved." : "Couldn't submit. Saved on this device.";
        cls = "bad";
        this.unprovisional();
        break;
    }
    if (s.status !== "verified") {
      this.reel.hidden = true;
      this.stopReel?.();
      this.stopReel = null;
    }
    // With the UI hidden the result can't be seen: a run that didn't make it says so in one quiet line (ui/hide-ui.ts).
    if (cls === "bad" && uiHidden() && this.sub.className !== `endcard-sub ${cls}`) {
      const key = hideUiKey();
      hideUiHint(`Your run wasn't submitted. ${key ? `Press ${key} to see why.` : "Show the UI to see why."}`);
    }
    this.sub.className = `endcard-sub ${cls}`;
    this.sub.textContent = text;
    if (progress !== null) {
      const bar = h("div.endcard-progress", { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.floor(progress * 100)) }, h("i"));
      (bar.firstChild as HTMLElement).style.transform = `scaleX(${progress.toFixed(3)})`;
      this.sub.append(bar);
    }
  }

  /**
   * "Map rank #3   +120 pts": the place stamps (a top-10 place rings once), the points count up. A WR slams the time. A PB
   * that moved you up reads "Map rank #16 → #3": the old place quiet, the new one stamps as always (hud/rank-change.ts).
   */
  private showVerified(s: Submission): void {
    const r = this.result;
    const wr = s.announcer === "wr" || (s.announcer == null && s.rank === 1 && !!r?.newPB);
    const rank = s.rank ? h(`b.ec-rank${s.rank <= 10 ? ".top" : ""}`, null, `#${s.rank}`) : null;
    const moved = rankChange(s);
    const was = moved ? [h("span.ec-was", null, `#${moved.from}`), " → "] : [];
    const pts = s.points ? h("b.ec-n", null, "+0") : null;
    this.sub.className = "endcard-sub ok";
    this.sub.replaceChildren(...(rank ? ["Map rank ", ...was, rank, ...(!moved && s.rankOf ? [h("span.ec-of", null, ` of ${s.rankOf.toLocaleString("en-US")}`)] : [])] : ["Verified"]), ...(pts ? [h("span.ec-gap"), pts, " pts"] : []));
    if (rank) {
      stamp(rank, 80);
      if (!wr && s.rank! <= 10) window.setTimeout(() => rank.isConnected && ring(rank, "var(--gain)"), 300);
    }
    if (pts) this.timers.push(window.setTimeout(() => countUp(pts, 0, Math.round(s.points!), 700, undefined, (v) => `+${v}`), 200));
    if (wr) this.slam(s);
    else this.unprovisional();
  }

  /** The verified world record: the time stamps, one sheen crosses it, confetti leaves from it, the WR sting or tune. */
  private slam(s: Submission): void {
    const time = this.time;
    if (!time) return;
    this.provisional = false;
    this.el.classList.remove("wr-prov", "pb", "slow", "practice");
    this.el.classList.add("wr");
    this.note?.remove();
    this.note = null;
    if (this.word) this.word.textContent = "World record";
    else {
      this.word = h("b.ec-word", null, "World record");
      time.after(h("div.ec-delta.ahead", null, this.word));
    }
    // The world record tune when it's on (only for the record the server names, never a tie), else the WR sting.
    wrMusic.worldRecord(s.announcer === "wr");
    const t = this.result?.time ?? s.time;
    if (t !== undefined) this.onRecord?.(t);
    // The mark beside the time, its ball leaping into the decimal point (brand/motion.ts; still with reduced motion).
    if (this.digits && !this.el.hidden) recordMark(time, this.digits);
    if (reduced()) return;
    stamp(time);
    stamp(this.word, 140);
    if (potato()) return;
    const sheen = h("span.ec-sheen", { "aria-hidden": "true" }, time.textContent ?? "");
    time.append(sheen);
    sheen.animate({ backgroundPosition: ["150% 0", "-50% 0"] }, { duration: 600, delay: 220, easing: "ease-in-out", fill: "backwards" }).finished.then(() => sheen.remove(), () => sheen.remove());
    // Confetti from the time's own position (not the screen edge), once it has landed.
    this.timers.push(
      window.setTimeout(() => {
        if (!time.isConnected) return;
        const b = time.getBoundingClientRect();
        burst({ x: b.left + b.width / 2, y: b.top + b.height * 0.5, count: 140, spread: 160, power: 0.8 });
      }, 120),
    );
  }

  /** Not the record after all (slower than a newer WR, rejected, failed): the gold goes. */
  private unprovisional(): void {
    if (!this.provisional) return;
    this.provisional = false;
    this.el.classList.replace("wr-prov", "pb");
    this.note?.remove();
    this.note = null;
  }

  /** What a verified run earned: here in turn while its result is up and can be seen, else on one card later. */
  private reward(s: SubmissionView, mine: boolean): void {
    if (!("xp" in s) || s.xp === undefined || this.rewarded.has(s.id)) return;
    this.rewarded.add(s.id);
    const r = rewardsShown(runRewards(s));
    const left = s.level ? Math.max(0, Math.ceil(s.level.need - s.level.into)) : 0;
    const beats = rewardBeats(r, left);
    const d = { xp: s.xp, next: s.level && !r.levelUp ? closeLevel(s.level) : null };
    noteReel(d);
    noteEarned(s.id, beats);
    if (!mine || !this.shown || uiHidden()) return tellLater(s.id, beats, true);
    if (hasRewards(d)) {
      this.stopReel?.();
      this.stopReel = playReel(this.reel, d, 420);
    }
    this.earned.begin(s.id, beats, this.el.classList.contains("wr"));
  }

  /** The last line ("R to go again"): another text, or hidden (null). The next result has the usual one. */
  setHint(text: string | null): void {
    if (!this.hint) return;
    this.hint.hidden = text === null;
    if (text !== null) this.hint.textContent = text;
  }

  /**
   * What to press now, as rows in the card: go again (with who is just ahead, when it's known), and the
   * next map. They take over from the "R to go again" line. Null: neither.
   */
  setNext(n: ResultNext | null): void {
    this.next.hidden = !n;
    this.el.classList.toggle("has-next", !!n);
    this.next.replaceChildren();
    if (!n) return;
    this.setHint(null);
    const again = n.behind ? `${n.behind.gap.toFixed(3)} s behind ${n.behind.name}, #${n.behind.rank}` : null;
    const row = (key: string, name: Node, sub: string | null, art: Node | null) =>
      this.next.append(h("div.ec-row", null, h("span.ec-key", null, h("kbd", null, key)), h("div.ec-go", null, name, sub ? h("span", null, sub) : null), art));
    row(this.restartKey, h("b", null, "Go again"), again, null);
    const m = n.map;
    if (!m) return;
    row("Enter", h("b", null, m.name, " ", tierWord(m.tier)), m.record === null ? "Next map" : `Next map, record ${formatTime(m.record)}`, mapArt(m.name, m.thumbnail, { className: "ec-art", eager: true }));
  }

  /** Extra content under the stats, set by a mode (the tutorial's final-course board); null: none. */
  setExtra(el: Node | null): void {
    this.extra.replaceChildren(...(el ? [el] : []));
    this.extra.hidden = !el;
  }

  /** "Keep this run" for a guest (ui/keep-run.ts); goes with the result. */
  setKeep(text: string): void {
    this.keep.textContent = text;
    this.keep.hidden = false;
  }

  private cancel(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stopReel?.();
    this.stopReel = null;
    this.earned.stop();
  }

  hide(): void {
    this.cancel();
    this.setExtra(null);
    this.setNext(null);
    this.el.hidden = true;
    this.sizes?.unobserve(this.el);
    this.publishBottom();
    this.result = null;
    this.provisional = false;
  }

  /** The card's bottom edge (its layout box: the HUD layer is the viewport) for notify.css, or none while it's hidden. */
  private publishBottom(): void {
    const root = document.documentElement.style;
    if (this.el.hidden || !this.el.isConnected) root.removeProperty("--endcard-bottom");
    else root.setProperty("--endcard-bottom", `${this.el.offsetTop + this.el.offsetHeight}px`);
  }
}
