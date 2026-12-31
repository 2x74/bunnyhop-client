// Anticheat → Cases: triage in one place (bench.ts). On the left the queue, one case per flagged player (score, name, the
// strongest signal, how long it has been open); j / k move through it. On the right the case (caseDesk, which the Queue
// opens too): the verdict and score, the run's time and its place on the board, the evidence once each (blatant first,
// review notes folded), the jump strip and the comparison; beside it, or under it on a narrow screen, the player in
// context (other accounts, earlier flags and how they ended, bans, chat, their other times on this board) and the case's
// timeline with the comment box (thread.ts, apps/api src/admin-cases.ts). The bar at the bottom: c clear (with a note,
// right there), i invalidate this run, s shadowban, b ban + invalidate, w watch the replay at the flagged jump. Under the
// head: the case's stage, who has it, its labels and the player's pinned note. Dealing with the last open flag closes the
// case: the row leaves with its verdict, the next case opens (it was fetched ahead), and the toast offers Undo for 10 s
// where the API can undo it. The list is not reloaded after an action.
//
// API: GET /admin/integrity (the list), /admin/integrity/run/<id> (one run's analysis), /admin/players/<id>?lite=1 (the
// player in context), the public GET /maps/<map> (the WR time), POST /admin/integrity and /admin/runs.

import { act, ago, age, ahead, api, API, ask, badge, clientTag, emptyLine, fmtTime, glyph, h, help, kv, may, mayShadow, n, playerLink, plural, prefetch, reroute, swr, toast, undoCall, when, type RunClient, type View, fill } from "./core";
import { ageEl, bench, dock, type Bench, type Item, type Opened, type WayBack } from "./bench";
import type { Tone } from "./motion";
import { jumpStrip, ring, type JumpRow } from "./charts";
import { mapArt, mapLine } from "./art";
import { hopArc } from "./ui";
import { altRows, AUTO_REVIEWER, chatLines, flagRows, listSection, type PlayerDetail } from "./context";
import { recentReasons, rememberReason, shadowDialog } from "./dialogs";
import { invalidateRuns, styleWord } from "./runs";
import { caseProps, timeline, type ThreadData } from "./thread";
import { pinnedLine } from "./notes";
import { markSeen } from "./seen";
import { onLive } from "./watch";
import { compareSection, type CompareData } from "./compare";
import { SCORE_TITLE, scoringRule, whyText } from "./rule-words";

/** The daily sweep's rules (apps/api src/ac-player-rules.ts), for the Stop re-flags dialog. */
const SWEEP_RULES = ["key-shape-repeat", "key-follows-mouse-repeat", "counted-yaw-missing", "missing-beats-repeat", "pooled-review", "gain-jump", "legit-jumps"];

export interface Evidence {
  code: string;
  text: string;
  weight: number;
  blatant?: boolean;
  review?: boolean;
}

/** The run session's attempt counter (apps/api src/input-analysis.ts SessionAttempt). */
export interface SessionAttempt {
  attempt: number;
  resets: number;
  practice: number;
  secs: number;
}

/** "Attempt 3 of the session, 2 restarts, 4 min on the board" (context only, never a flag). */
export function attemptText(s: SessionAttempt | null | undefined): string | null {
  if (!s) return null;
  return `Attempt ${s.attempt} of the session, ${plural(s.resets, "restart")}${s.practice ? `, ${plural(s.practice, "practice exit")}` : ""}, ${Math.round(s.secs / 60)} min on the board`;
}

interface RunFeatures {
  analyzer: number;
  switches: number;
  angle: { n: number; gain: number; near: number };
  sync: { n: number; mode: number; modeShare: number; sd: number; instant: number; pair?: number; pairAt?: number; early?: number };
  aim?: { n: number; spread: number };
  reaction?: { rn: number; t0: number } | null;
  keys?: string;
  jumps?: { n: number; used: number; gain: number; gainSd: number; gainMax6: number | null; spj: number; spjSd: number; sync: number; rows: JumpRow[] };
  session?: SessionAttempt;
}

interface RunDetail {
  run: { id: string; user_id: string; name: string; status: string; time: number | null; style: string; track: number; map: string; created_at: number; tier: string | null; score: number | null; review: string | null; analyzer: number | null; client?: RunClient };
  evidence: Evidence[];
  features: RunFeatures | null;
  consistency: { text: string; notable: boolean } | null;
  pooled: { score: number; runs: number; text: string; listed: boolean } | null;
  baseline?: string | null;
  gainJump?: { score: number; listed: boolean; text: string } | null;
  legitJumps?: { z: number | null; listed: boolean; text: string } | null;
  keyWindows?: { listed: boolean; text: string } | null;
  ownHistory?: { listed: boolean; text: string } | null;
  flatCurve?: { listed: boolean; text: string }[];
}

export interface FlagRun {
  run_id: string;
  user_id: string;
  name: string;
  tier: "blatant" | "suspicious";
  score: number;
  evidence: Evidence[];
  review: string | null;
  reviewed_by: string | null;
  reviewed_at: number | null;
  note: string | null;
  status: string;
  reason: string | null;
  time: number | null;
  style: string;
  track: number;
  map: string;
  pb: number | null;
  rank: number | null;
  created_at: number;
  session?: SessionAttempt | null;
  client?: RunClient;
}

export interface FlagPlayer {
  user_id: string;
  name: string;
  created_at: number;
  score: number;
  max_score: number;
  flags: number;
  blatant: number;
  open: number;
  last: number;
  signals: Evidence[];
  verified: number;
  desyncs: number;
  wrs: number;
  top10s: number;
  banned: { until: number | null; reason: string | null } | null;
  shadow_at: number | null;
  shadow_source: string | null;
  alts: { id: string; name: string; created_at: number; banned: boolean; shadowed?: boolean }[];
  linked?: { id: string; name: string; via: "device" | "fp" | "net"; banned: boolean; shadowed: boolean }[];
  pooled?: { score: number; runs: number } | null;
}

/** How a reviewed flag ended, in a word: flags closed on arrival say why (their note, "already shadowed"). */
const reviewWord = (r: Pick<FlagRun, "review" | "reviewed_by" | "note">) => (r.review === "actioned" && r.reviewed_by === AUTO_REVIEWER ? (r.note ?? "already shadowed") : r.review);

/** The automatic rejection's reason (apps/api src/integrity-rules.ts INHUMAN_REASON): only those runs can be approved. */
const INHUMAN_REASON = "inputs not humanly possible";

const REVIEW: [string, string][] = [
  ["open", "Not reviewed"],
  ["cleared", "Cleared"],
  ["approved", "Approved"],
  ["actioned", "Banned or invalidated"],
  ["auto", "Already shadowed"],
  ["all", "Everything"],
];

/** The best 6-jump window (jumps the summary uses: not the first or last, 40+ air ticks, with a gain). */
export function bestWindow(rows: JumpRow[]): Set<number> {
  const used: number[] = [];
  for (let i = 1; i < rows.length - 1; i++) if (rows[i][0] >= 40 && rows[i][3] !== null) used.push(i);
  let best = -Infinity;
  let at = -1;
  for (let k = 0; k + 6 <= used.length; k++) {
    const sl = used.slice(k, k + 6);
    const g = sl.reduce((a, i) => a + rows[i][3]! * rows[i][0], 0) / sl.reduce((a, i) => a + rows[i][0], 0);
    if (g > best) (best = g), (at = k);
  }
  return new Set(at < 0 ? [] : used.slice(at, at + 6));
}

const pc = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? "–" : `${(v * 100).toFixed(digits)}%`);

/**
 * A replay link at a jump (the viewer's ?jump=, viewer/viewer.ts), with the Stats panel on (?stats=1: the strafe strip,
 * A / D lanes and switch offsets). Rejected runs open in the game with a staff session.
 */
const watchHref = (run: { run_id?: string; id?: string; status: string }, jump?: number) => {
  const id = encodeURIComponent(run.run_id ?? run.id ?? "");
  const q = `stats=1${jump ? `&jump=${jump}` : ""}`;
  return run.status === "verified" ? `/replay/${id}?${q}` : `/?replay=run:${id}&${q}`;
};

// What a case is made of. Asked ahead for the case after the open one, and answered from there (core.ts ahead: any action
// empties it); a board's WR time is kept for the tab.
const wrTimes = new Map<string, Promise<number | null>>();
const path = {
  thread: (uid: string) => `/admin/cases/thread?kind=ac&subject=${encodeURIComponent(uid)}`,
  lite: (id: string) => `/admin/players/${encodeURIComponent(id)}?lite=1`,
  detail: (id: string) => `/admin/integrity/run/${encodeURIComponent(id)}`,
  compare: (id: string) => `/admin/integrity/compare/${encodeURIComponent(id)}`,
};
const KEEP = 180_000;
/** A case's own answer is asked for again when it is opened later than this. */
const FRESH_MS = 20_000;
const NO_FLAGS = "This case has no flags in this view any more.";
const thread = (uid: string) => ahead<ThreadData>(path.thread(uid), 20_000);
const lite = (id: string) => ahead<PlayerDetail>(path.lite(id), KEEP);
const detail = (id: string) => ahead<RunDetail>(path.detail(id), KEEP);
const compare = (id: string) => ahead<CompareData>(path.compare(id), KEEP);
/** Players per page of the case list (the queue view, apps/api src/admin-integrity.ts). */
const PAGE = 50;
const wrTime = (map: string, style: string) => {
  const k = `${map}|${style}`;
  if (!wrTimes.has(k))
    wrTimes.set(
      k,
      fetch(`${API}/maps/${encodeURIComponent(map)}?style=${encodeURIComponent(style)}`)
        .then((r) => (r.ok ? (r.json() as Promise<{ wr?: { time: number } | null }>) : null))
        .then((j) => j?.wr?.time ?? null)
        .catch(() => null),
    );
  return wrTimes.get(k)!;
};

/** The evidence once each: blatant first, then what counts toward the score, then the review notes (folded). */
function evidenceBlock(lists: Evidence[][]): HTMLElement {
  const seen = new Set<string>();
  const all: Evidence[] = [];
  for (const l of lists) for (const e of l) if (!seen.has(e.text)) (seen.add(e.text), all.push(e));
  const blatant = all.filter((e) => e.blatant);
  const scored = all.filter((e) => !e.blatant && !e.review).sort((a, b) => b.weight - a.weight);
  const review = all.filter((e) => e.review && !e.blatant);
  const top = scoringRule(all);
  return h(
    "div",
    { class: "evidence" },
    top ? h("p", { class: "ev case-why" }, h("b", null, "Why: "), whyText(top)) : null,
    blatant.map((e) => h("p", { class: "ev blatant" }, e.text)),
    scored.map((e) => h("p", { class: "ev" }, e.text)),
    review.length ? h("details", { class: "ev-review" }, h("summary", null, plural(review.length, "review note")), review.map((e) => h("p", { class: "ev faint" }, e.text))) : null,
    !all.length ? emptyLine("No evidence lines.") : null,
  );
}

/** The run's numbers as label / value lines and the per-jump table, behind a fold. */
function numbers(x: RunDetail): HTMLElement {
  const f = x.features;
  const j = f?.jumps;
  const s = f?.sync;
  const keys = f?.keys === "ws" ? "W / S" : f?.keys === "hsw" ? "A / D with W" : f?.keys === "w" ? null : "A / D";
  const win = j ? bestWindow(j.rows) : new Set<number>();
  return h(
    "details",
    { class: "numbers" },
    h("summary", null, glyph("chevron"), "Numbers"),
    kv([
      ["Client", x.run.client ? h("span", { title: x.run.client.title }, x.run.client.label) : null],
      ["Session", attemptText(f?.session) ?? "No attempt counter (an older client)"],
      ["Verdict", x.run.tier ? `${x.run.tier}, score ${x.run.score}${x.run.review ? `, ${x.run.review}` : ""}, analyzer ${x.run.analyzer}` : "Not analysed"],
      ["Jumps", j ? `${j.n} (${j.used} counted), gain ${pc(j.gain)}, best 6 ${pc(j.gainMax6)}, spread ${j.gainSd.toFixed(3)}` : "No per-jump stats"],
      ["Strafes", j ? `${j.spj} per jump, ± ${j.spjSd}` : null],
      ["Sync", j ? pc(j.sync, 0) : null],
      ["Keys", s && keys && s.n ? `${s.n} ${keys} switches; best adjacent pair ${pc(s.pair, 0)}${s.pairAt !== undefined ? ` at ${s.pairAt}/${s.pairAt + 1}` : ""}; ${pc(s.early, 0)} before the mouse; ${pc(s.instant, 0)} instant` : null],
      ["Aim", f ? `spread ${f.aim?.n ? `${f.aim.spread.toFixed(2)}°` : "–"}, reaction ${f.reaction?.t0 ?? "–"}, run gain ${pc(f.angle?.gain)}` : null],
      ["Consistency", x.consistency ? h("span", { class: x.consistency.notable ? "warn-text" : "" }, x.consistency.text) : "Fewer than 6 verified runs on this board"],
      ["Pooled", x.pooled ? h("span", { class: x.pooled.listed ? "warn-text" : "" }, x.pooled.text) : "Not enough runs"],
      ["This run", x.baseline ?? null],
      ["Gain jump", x.gainJump ? h("span", { class: x.gainJump.listed ? "warn-text" : "" }, x.gainJump.text) : null],
      ["Legit jumps", x.legitJumps ? h("span", { class: x.legitJumps.listed ? "warn-text" : "" }, x.legitJumps.text) : null],
      ["Key windows", x.keyWindows ? h("span", { class: x.keyWindows.listed ? "warn-text" : "" }, x.keyWindows.text) : null],
      ["Own history", x.ownHistory ? h("span", { class: x.ownHistory.listed ? "warn-text" : "" }, x.ownHistory.text) : null],
      ["Flat curve", x.flatCurve?.[0] ? x.flatCurve[0].text : null],
    ]),
    j?.rows.length
      ? h(
          "div",
          { class: "tablewrap jumps-wrap" },
          h(
            "table",
            { class: "jumps" },
            h("thead", null, h("tr", null, ["#", "Air", "In", "Out", "Gained", "Gain", "Sync", "Strafes"].map((t) => h("th", { class: "num" }, t)))),
            h(
              "tbody",
              null,
              j.rows.map((r, i) =>
                h("tr", { class: win.has(i) ? "hl" : "" }, h("td", { class: "num" }, i + 1), h("td", { class: "num" }, r[0]), h("td", { class: "num" }, r[1]), h("td", { class: "num" }, r[2]), h("td", { class: "num" }, `${r[2] - r[1] >= 0 ? "+" : ""}${r[2] - r[1]}`), h("td", { class: "num" }, r[3] === null ? "–" : `${(r[3] / 10).toFixed(1)}%`), h("td", { class: "num" }, r[4] === null ? "–" : `${Math.round(r[4] / 10)}%`), h("td", { class: "num" }, r[5])),
              ),
            ),
          ),
        )
      : null,
  );
}

/** A player's flags as the list answers them. */
export interface CaseData {
  runs: FlagRun[];
  players: FlagPlayer[];
}
export interface DeskHost {
  /** Which flags are in view: with "open", a dealt-with case leaves the list. */
  review: string;
  tier?: string;
  /** The case is dealt with: its row leaves with the word (bench.ts settle). Returns the way back. */
  settle: (uid: string, word: string, tone: Tone) => WayBack;
  /** The case changed but stays: its row, then the case again. */
  changed: (uid: string) => void;
}
export interface CaseDesk {
  cases: FlagPlayer[];
  runs: FlagRun[];
  merge: (d: CaseData) => void;
  /** What is kept of this player (everyone: no id) may be old: the next opening waits for the server's answer. */
  outdated: (uid?: string) => void;
  runsOf: (uid: string) => FlagRun[];
  headline: (p: FlagPlayer) => string;
  /** The case in `pane`. `history`: with every flag, not just the ones in view (a link to a dealt-with case). */
  open: (uid: string, pane: HTMLElement, o?: { chosen?: boolean; run?: string | null; history?: boolean }) => Promise<Opened>;
  ahead: (uid: string) => void;
}

/** The anticheat case: its page and everything you can do to it. The Cases page and the Queue both open it. */
export function caseDesk(host: DeskHost): CaseDesk {
  const { review, tier } = host;
  const cases: FlagPlayer[] = [];
  const runs: FlagRun[] = [];
  /** A player's full list answer folded in: their signals (the queue view has the scored ones only) and every run. */
  const merge = (f: CaseData) => {
    for (const p of f.players) {
      const c = cases.find((x) => x.user_id === p.user_id);
      if (c) Object.assign(c, p);
      else cases.push(p);
    }
    for (const r of f.runs) {
      const x = runs.find((y) => y.run_id === r.run_id);
      if (x) Object.assign(x, r);
      else runs.push(r);
    }
  };
  const fullPath = (uid: string, all = false) => `/admin/integrity?${new URLSearchParams({ review: all ? "all" : review, user: uid, limit: "200", ...(tier ? { tier } : {}) })}`;
  // A case's full answer (every run in this view, the review-only signals): when it came, and the ones on their way. It
  // is asked for again on an opening more than FRESH_MS later (the kept copy shows meanwhile), and waited for when the
  // kept copy is known to be old.
  const came = new Map<string, number>();
  const old = new Set<string>();
  const going = new Map<string, Promise<void>>();
  /** Opened with every flag (a link to a dealt-with case): asked for that way from then on. */
  const whole = new Set<string>();
  const fresh = (uid: string) => !old.has(uid) && Date.now() - (came.get(uid) ?? 0) < FRESH_MS;
  const full = (uid: string): Promise<void> => {
    if (fresh(uid)) return Promise.resolve();
    const on = going.get(uid);
    if (on) return on;
    const path = fullPath(uid, whole.has(uid));
    const p = (old.has(uid) || came.has(uid) ? api<CaseData>(path) : ahead<CaseData>(path)).then((d) => {
      if (going.get(uid) !== p) return; // dealt with, or outdated again, while it was on its way
      going.delete(uid);
      // What the answer no longer has (someone else dealt with it) goes.
      const has = new Set(d.runs.map((r) => r.run_id));
      for (let i = runs.length - 1; i >= 0; i--) if (runs[i].user_id === uid && !has.has(runs[i].run_id)) runs.splice(i, 1);
      merge(d);
      came.set(uid, Date.now());
      old.delete(uid);
    });
    going.set(uid, p);
    p.catch(() => going.get(uid) === p && going.delete(uid));
    return p;
  };
  const drop = (uid: string) => (old.add(uid), going.delete(uid));
  const outdated = (uid?: string) => {
    for (const id of uid ? [uid] : new Set(runs.map((r) => r.user_id))) drop(id);
    // The one on screen: asked again behind it.
    if (current && old.has(current)) behind(current);
  };
  const runsOf = (uid: string) => runs.filter((r) => r.user_id === uid).sort((a, b) => b.score - a.score);
  const openRuns = (uid: string) => runsOf(uid).filter((r) => r.review === null);
  const headline = (p: FlagPlayer) => {
    const ev = [...runsOf(p.user_id).flatMap((r) => r.evidence), ...p.signals];
    return (ev.find((e) => e.blatant) ?? ev.find((e) => !e.review) ?? ev[0])?.text ?? `best run score ${p.max_score}`;
  };

  let current: string | null = null;
  let currentRun: string | null = null;
  let pane: HTMLElement = h("div");
  /** Each drawing of the case, and each opening: what comes late for an earlier one is dropped. */
  let seq = 0;
  let openSeq = 0;
  const note = h("input", { type: "text", placeholder: "Note", title: "Optional, saved with the review", "aria-label": "Note, saved with the review", class: "case-note", list: "case-reasons" });
  const player = (uid: string | null) => cases.find((c) => c.user_id === uid) ?? null;
  /** Its full answer came, and nothing in it is open any more. */
  const none = (uid: string) => review === "open" && came.has(uid) && !old.has(uid) && !runsOf(uid).length;
  /** Asks for the open case's full answer behind it, and draws it again when it says something else. */
  const behind = (uid: string) => {
    const into = pane;
    const here = () => current === uid && pane === into;
    const state = () => JSON.stringify([runsOf(uid).map((r) => r.run_id), player(uid)?.signals]);
    const before = state();
    void full(uid).then(
      () => {
        if (!here() || state() === before) return;
        // Someone writing a comment keeps the box; the case is drawn again when they leave it.
        const box = document.activeElement;
        if (box instanceof HTMLTextAreaElement && into.contains(box)) box.addEventListener("blur", () => setTimeout(() => here() && repaint(uid, currentRun)), { once: true });
        else repaint(uid, currentRun);
      },
      (e: Error) => here() && toast(`Couldn't load the whole case: ${e.message}`, true),
    );
  };
  /** The open case again, on `run` (another tab of it, or its data changed). */
  const repaint = (uid: string, run: string | null) => {
    const p = player(uid);
    if (!p || current !== uid) return;
    if (none(uid)) return fill(pane, h("div", { class: "wb-scroll" }, emptyLine(NO_FLAGS)));
    const rs = runsOf(uid);
    currentRun = run && rs.some((r) => r.run_id === run) ? run : ((openRuns(uid)[0] ?? rs[0])?.run_id ?? null);
    const top = pane.querySelector(".wb-scroll")?.scrollTop ?? 0;
    // The note is moved into the new bar: whoever is typing in it goes on typing.
    const caret = document.activeElement === note ? [note.selectionStart, note.selectionEnd] : null;
    paintCase(p);
    const now = pane.querySelector(".wb-scroll");
    if (now) now.scrollTop = top;
    if (caret && note.isConnected) (note.focus({ preventScroll: true }), note.setSelectionRange(caret[0], caret[1]));
  };

  const paintCase = (p: FlagPlayer) => {
    const my = ++seq;
    const rs = runsOf(p.user_id);
    const run = rs.find((r) => r.run_id === currentRun) ?? null;
    const runSlot = h("div", { class: "case-run" }, h("div", { class: "sk-block sm" }));
    const metaSlot = h("div", { class: "case-meta" });
    const activity = h("section", { class: "case-sec case-activity" }, h("h3", null, "Activity"), h("div", { class: "sk-block sm" }));
    const ctxSlot = h("div", { class: "case-ctx" }, h("div", { class: "sk-block sm" }));
    const cmpSlot = h("div", { class: "case-compare" }, run ? h("div", { class: "sk-block sm" }) : null);
    // Rule holds after a staff lift (the ac-rules lane's API, v0.0.40): its list goes here, under the evidence.
    const holdsSlot = h("div", { class: "case-holds", "data-user": p.user_id });
    const rank = h("span", { class: "case-rank" });
    const verdict = p.blatant ? h("span", { class: "verdict bad" }, "Blatant") : h("span", { class: "verdict warn" }, "Suspicious");
    const body = h(
      "div",
      { class: "case-body" },
      h(
        "header",
        { class: "case-head" },
        h("div", { class: "case-verdict" }, verdict, h("span", { class: `case-score ${p.score >= 90 ? "hi" : p.score >= 70 ? "mid" : ""}`, title: SCORE_TITLE }, String(p.score))),
        h(
          "div",
          { class: "case-who" },
          h("h2", null, playerLink(p.user_id, p.name)),
          h(
            "div",
            { class: "ph-state" },
            p.shadow_at ? badge(`shadowed ${ago(p.shadow_at)}${p.shadow_source && p.shadow_source !== "admin" ? ` by ${p.shadow_source.replace(/^auto:/, "")}` : ""}`, "warn") : null,
            p.banned ? badge(p.banned.until ? `banned until ${when(p.banned.until)}` : "banned for good", "bad") : null,
            h("span", { class: "faint" }, `account ${age(p.created_at)} old`),
            h("span", { class: "faint" }, `${plural(p.verified, "verified run")}, ${plural(p.wrs, "WR")}, ${plural(p.top10s, "top 10")}`),
          ),
        ),
        run ? h("div", { class: "case-time" }, h("span", { class: "t-run big" }, fmtTime(run.time)), rank) : null,
      ),
      metaSlot,
      rs.length > 1
        ? h(
            "div",
            { class: "case-runs", role: "tablist", "aria-label": "Flagged runs" },
            rs.map((r) =>
              h(
                "button",
                { type: "button", role: "tab", class: `case-runtab${r.run_id === currentRun ? " on" : ""}${r.review ? " done" : ""}`, "aria-selected": String(r.run_id === currentRun), onclick: () => repaint(p.user_id, r.run_id) },
                mapArt(r.map),
                h("span", { class: "t-run" }, fmtTime(r.time)),
                h("span", { class: `rt-score ${r.score >= 90 ? "hi" : r.score >= 70 ? "mid" : ""}` }, String(r.score)),
                r.review ? h("span", { class: "faint" }, reviewWord(r)) : null,
              ),
            ),
          )
        : null,
      run ? h("div", { class: "case-map" }, mapLine(run.map, { track: run.track }), h("span", { class: "faint" }, styleWord(run.style)), run.session ? h("span", { class: "faint", title: attemptText(run.session) ?? "" }, `attempt ${run.session.attempt}`) : null, h("span", { class: "faint", title: when(run.created_at) }, ago(run.created_at)), clientTag(run.client), h("span", null, run.status === "verified" ? (run.tier === "blatant" ? badge("verified, shadowed by the rule", "warn") : badge("verified", "")) : badge(run.status, "bad")), run.review ? badge(run.reviewed_by === AUTO_REVIEWER ? `closed: ${reviewWord(run)}` : `${run.review}${run.note ? `: ${run.note}` : ""}`, "") : null) : null,
      h("div", { class: "case-main" }, h("section", { class: "case-sec" }, h("h3", null, "Evidence"), evidenceBlock([run?.evidence ?? [], p.signals])), holdsSlot, runSlot, cmpSlot),
      h("div", { class: "case-aside" }, ctxSlot, activity),
    );
    fill(pane, h("div", { class: "wb-scroll" }, body), actionBar(p, run));
    // The run's place on its board and the WR it is measured against (main track only: the public WR is per style).
    if (run) {
      const wr = run.track ? Promise.resolve(null) : wrTime(run.map, run.style);
      void wr.then((t) => {
        if (my !== seq) return;
        const delta = t !== null && run.time !== null ? run.time - t : null;
        fill(rank, run.rank === 1 ? h("b", { class: "wr" }, "WR") : run.rank ? `#${run.rank}` : h("span", { class: "faint" }, run.pb ? "" : delta !== null ? "not their PB," : "not their PB"), delta !== null && run.rank !== 1 ? h("span", { class: "faint" }, ` ${fmtTime(delta, true)} to the WR`) : null);
      });
      // The jump strip and the numbers.
      void detail(run.run_id).then(
        (x) => {
          if (my !== seq) return;
          const rows = x.features?.jumps?.rows ?? [];
          const win = bestWindow(rows);
          const first = [...win][0];
          fill(runSlot, 
            h(
              "section",
              { class: "case-sec" },
              h("h3", null, "Jumps", help("Each bar is a jump; its height is the jump's gain. The best 6-jump window is amber. The thin line is sync: the mouse turning toward the side the keys strafe to. Click a bar to watch that jump."), first !== undefined ? h("a", { class: "go-link", href: watchHref(run, first + 1), target: "_blank", rel: "noopener" }, `Watch from jump ${first + 1}`, glyph("ext")) : null),
              rows.length ? jumpStrip(rows, { best: win, onPick: (i) => window.open(watchHref(run, i + 1), "_blank", "noopener") }) : emptyLine("No per-jump stats for this run (analysed before v4)."),
              numbers(x),
            ),
          );
        },
        (e: Error) => my === seq && fill(runSlot, h("p", { class: "err" }, `Couldn't load the run: ${e.message}`)),
      );
      // This run against the board's fastest and the player's own runs, and who the player is (compare.ts).
      void Promise.all([compare(run.run_id), lite(p.user_id).catch(() => null)]).then(
        ([x, d]) => my === seq && fill(cmpSlot, compareSection(x, d, p.linked)),
        (e: Error) => my === seq && fill(cmpSlot, h("p", { class: "err" }, `Couldn't load the comparison: ${e.message}`)),
      );
    } else runSlot.replaceChildren();
    // The case: stage, assignee, labels, the pinned note, and its timeline.
    void thread(p.user_id).then(
      (t) => {
        if (my !== seq) return;
        const pin = t.notes.find((x) => x.pinned);
        fill(metaSlot, caseProps("ac", p.user_id, { stage: t.case && !t.case.closed_at ? t.case.stage : "triage", assignee: t.case && !t.case.closed_at ? t.case.assignee : null, labels: t.case && !t.case.closed_at ? t.case.labels : [] }, t.staff, {}), pinnedLine(pin, "pin-line big"));
        fill(activity, h("h3", null, "Activity", t.cases > 1 ? h("small", null, `${t.cases} cases on this player`) : null), timeline("ac", p.user_id, t, { stage: () => metaSlot.querySelector<HTMLElement>(".prop-stage")?.className.match(/s-(\w+)/)?.[1] ?? "triage" }));
      },
      (e: Error) => my === seq && fill(activity, h("h3", null, "Activity"), h("p", { class: "err" }, `Couldn't load the case: ${e.message}`)),
    );
    // The player in context.
    void lite(p.user_id).then(
      (d) => {
        if (my !== seq) return;
        const board = run ? d.runs.filter((r) => r.map === run.map && r.style === run.style && r.track === run.track && r.status === "verified" && r.id !== run.run_id) : [];
        const earlier = (d.flags ?? []).filter((f) => f.run_id !== run?.run_id);
        fill(ctxSlot, 
          h(
            "div",
            { class: "ctx-grid" },
            listSection("Earlier flags", flagRows(earlier, 6), "None before this."),
            listSection("Other accounts", altRows(d, p.linked), "None seen."),
            listSection("Bans", d.bans.map((b) => h("div", { class: "ctx-row" }, b.until && b.until < Date.now() ? badge("over") : badge("active", "bad"), h("span", { class: "ctx-msg" }, b.reason ?? "no reason"), h("span", { class: "faint ctx-when" }, ago(b.created_at)))), "Never banned."),
            listSection("Their other times here", board.slice(0, 6).map((r) => h("div", { class: "ctx-row" }, h("span", { class: "t-run" }, fmtTime(r.time)), r.pb ? badge("PB", "acc") : null, h("span", { class: "faint ctx-when" }, ago(r.created_at)))), run ? "No other verified run on this board." : ""),
            listSection("Chat", chatLines(d.chat, 10), "No chat."),
          ),
        );
      },
      (e: Error) => my === seq && fill(ctxSlot, h("p", { class: "err" }, `Couldn't load the player: ${e.message}`)),
    );
  };

  /** The case is dealt with. */
  const resolve = (uid: string, word: string, tone: Tone): WayBack => {
    drop(uid);
    if (review === "open") {
      const back = host.settle(uid, word, tone);
      return back;
    }
    host.changed(uid);
    repaint(uid, currentRun);
    return () => undefined;
  };
  /** Before acting on a case: every open run of the player is here (the list holds a few). false: it didn't load. */
  const everyRun = (uid: string) => (came.has(uid) ? Promise.resolve() : full(uid)).then(() => true, (e: Error) => (toast(`Couldn't load the case's runs: ${e.message}`, true), false));
  const markReviewed = async (ids: string[], noteText: string | null, resolution = "cleared") => (ids.length ? !!(await api("/admin/integrity", { action: "clear", ids, note: noteText, resolution }).then(() => true, (e) => (toast(String((e as Error).message), true), false))) : true);

  const actions = {
    clear: async (p: FlagPlayer) => {
      // Read before anything is waited for: the note box is shared, and the next case empties it.
      const text = note.value.trim() || null;
      if (!(await everyRun(p.user_id))) return;
      const ids = openRuns(p.user_id).map((r) => r.run_id);
      if (!ids.length) return toast("Nothing open in this case.");
      // A player the rule already shadowed (or banned for good) closes as that, not as Cleared: Shadow on them is Un-shadow.
      const [resolution, word, tone] = p.banned && !p.banned.until ? (["banned", "Banned", "bad"] as const) : p.shadow_at ? (["shadowed", "Shadowed", "warn"] as const) : (["cleared", "Cleared", "ink"] as const);
      // The row leaves on the press; it comes back if the server says no.
      const mark = (v: string | null, t: string | null) => runs.forEach((x) => ids.includes(x.run_id) && ((x.review = v), (x.note = t)));
      const work = act("/admin/integrity", { action: "clear", ids: ids.slice(0, 100), note: text, resolution }, ids.length > 1 ? `${p.name}: ${ids.length} flags cleared` : `${p.name}: cleared`, {
        run: async () => (await undoCall("/admin/integrity", { action: "reopen", ids }, `${p.name}: reopened`)) && (mark(null, null), back(true)),
      });
      mark("cleared", text);
      const back = resolve(p.user_id, word, tone);
      if (!(await work)) return mark(null, null), back(false);
      rememberReason(text);
    },
    invalidate: async (p: FlagPlayer, run: FlagRun | null) => {
      if (!run) return;
      const v = await ask({ title: `Invalidate ${p.name}'s run on ${run.map}?`, text: `${run.rank === 1 ? "It's the world record: the next run takes it. " : ""}Their PB falls back to their next best run; points and XP are recomputed. The replay is kept.`, fields: [{ name: "reason", label: "Reason (stored on the run)", kind: "text", required: true, value: "Cheating (input script)", list: recentReasons() }], confirm: "Invalidate", danger: true });
      if (!v) return;
      rememberReason(v.reason);
      const done = await invalidateRuns([run.run_id], v.reason);
      if (!done) return;
      await markReviewed([run.run_id], `invalidated: ${v.reason}`, "invalidated");
      run.review = "cleared";
      run.status = "rejected";
      if (!openRuns(p.user_id).length) resolve(p.user_id, "Invalidated", "bad");
      else repaint(p.user_id, null);
    },
    shadow: async (p: FlagPlayer) => {
      if (!(await shadowDialog({ id: p.user_id, name: p.name, shadow_at: p.shadow_at }))) return;
      if (p.shadow_at) return void ((p.shadow_at = null), host.changed(p.user_id), repaint(p.user_id, currentRun));
      p.shadow_at = Date.now();
      p.shadow_source = "admin";
      await everyRun(p.user_id);
      const ids = openRuns(p.user_id).map((r) => r.run_id);
      await markReviewed(ids, "shadowbanned", "shadowed");
      for (const x of runs) if (ids.includes(x.run_id)) x.review = "cleared";
      resolve(p.user_id, "Shadowed", "warn");
    },
    ban: async (p: FlagPlayer) => {
      const v = await ask({
        title: `Ban ${p.name} and invalidate all their runs?`,
        lead: h("p", { class: "dlg-impact" }, `${plural(p.verified, "verified run")}${p.wrs ? `, ${plural(p.wrs, "world record")}` : ""}${p.top10s ? `, ${plural(p.top10s, "top 10")}` : ""}.`),
        text: "A permanent ban everywhere. Every run that counts is invalidated: PBs fall back, points and XP are recomputed. Replays are kept. Their flags are marked actioned.",
        fields: [{ name: "reason", label: "Reason (they see it on the ban)", kind: "text", value: "Cheating (input script)", required: true, list: recentReasons() }],
        confirm: "Ban and invalidate",
        danger: true,
      });
      if (!v) return;
      rememberReason(v.reason);
      let total = 0;
      for (let i = 0; i < 20; i++) {
        const r = await act<{ invalidated: number; remaining: number }>("/admin/integrity", { action: "ban-invalidate", user: p.user_id, reason: v.reason }, "");
        if (!r) return;
        total += r.invalidated;
        if (!r.remaining) break;
      }
      // Not undoable in one step (every run is re-scored): the moderation log can reverse the ban and each run.
      toast(`Banned ${p.name}; ${plural(total, "run")} invalidated`);
      p.banned = { until: null, reason: v.reason };
      for (const x of runs) if (x.user_id === p.user_id && !x.review) x.review = "actioned";
      resolve(p.user_id, "Banned", "bad");
    },
    approve: async (p: FlagPlayer, run: FlagRun) => {
      const v = await ask({ title: `Approve ${p.name}'s run on ${run.map}?`, text: "Overrides the automatic rejection for this run only. It's verified again and counts if it passes.", fields: [{ name: "note", label: "Why (staff only)", kind: "text", required: true }], confirm: "Approve", danger: true });
      if (v && (await act("/admin/integrity", { action: "approve", ids: [run.run_id], note: v.note }, "Approved; verifying again"))) {
        run.review = "approved";
        if (!openRuns(p.user_id).length) resolve(p.user_id, "Approved", "ink");
      }
    },
    ruleClear: async (p: FlagPlayer, run: FlagRun | null) => {
      const codes = [...new Set([...(run?.evidence ?? []).filter((e) => !e.blatant).map((e) => e.code), ...runs.filter((r) => r.user_id === p.user_id && !r.review).flatMap((r) => r.evidence.filter((e) => !e.blatant).map((e) => e.code))])];
      const v = await ask({
        title: `Stop a rule re-flagging ${p.name}?`,
        text: "For a player you've judged: new runs flagged only on this rule are stored closed with your note, and the daily sweep skips it. Blatant verdicts still act. The rule can be turned back on from the moderation log's Undo or the API.",
        fields: [
          { name: "rule", label: "Rule", kind: "select", options: [...codes.map((c): [string, string] => [c, c]), ...SWEEP_RULES.filter((c) => !codes.includes(c)).map((c): [string, string] => [c, `${c} (sweep)`]), ["*", "Every rule"]], value: codes[0] ?? "key-shape-repeat" },
          { name: "note", label: "Why (the next reviewer reads it)", kind: "text", required: true },
          { name: "days", label: "Days (empty: no expiry)", kind: "number" },
        ],
        confirm: "Stop re-flags",
      });
      if (!v) return;
      await act("/admin/integrity", { action: "rule-clear", user: p.user_id, rule: v.rule, note: v.note, days: v.days || null }, "Rule cleared for this player");
    },
    watch: (run: FlagRun | null) => {
      if (!run) return;
      void detail(run.run_id)
        .then((x) => [...bestWindow(x.features?.jumps?.rows ?? [])][0])
        .catch(() => undefined)
        .then((i) => window.open(watchHref(run, i === undefined ? undefined : i + 1), "_blank", "noopener"));
    },
  };

  const actionBar = (p: FlagPlayer, run: FlagRun | null) => {
    const open = openRuns(p.user_id).length;
    const key = (k: string) => h("kbd", { class: "act-key", "aria-hidden": "true" }, k);
    return h(
      "div",
      { class: "dock case-actions" },
      may("integrity.review") && open
        ? h("form", { class: "clear-form", onsubmit: (e: Event) => (e.preventDefault(), void actions.clear(p)) }, note, h("button", { type: "submit", class: "primary" }, "Clear", key("c")))
        : null,
      may("runs.manage") && run && run.status !== "rejected" ? h("button", { type: "button", class: "danger", onclick: () => void actions.invalidate(p, run) }, "Invalidate run", key("i")) : null,
      mayShadow(!!p.shadow_at, p.shadow_source) ? h("button", { type: "button", class: p.shadow_at ? "" : "danger", onclick: () => void actions.shadow(p) }, p.shadow_at ? "Lift shadowban" : "Shadowban", key("s")) : null,
      may("integrity.ban") && !(p.banned && !p.verified) ? h("button", { type: "button", class: "danger", onclick: () => void actions.ban(p) }, "Ban and invalidate", key("b")) : null,
      run && run.tier === "blatant" && run.status === "rejected" && run.reason === INHUMAN_REASON && run.review !== "approved" && may("integrity.approve") ? h("button", { type: "button", onclick: () => void actions.approve(p, run) }, "Approve…") : null,
      may("integrity.ban") ? h("button", { type: "button", onclick: () => void actions.ruleClear(p, run) }, "Stop re-flags…") : null,
      h("span", { class: "spacer" }),
      run ? h("button", { type: "button", class: "ghost", "aria-label": "Watch", title: "Watch the run in a new tab", onclick: () => actions.watch(run) }, glyph("play"), h("span", { class: "watch-word" }, "Watch"), key("w")) : null,
    );
  };

  const cur = () => player(current);
  const curRun = () => runs.find((r) => r.run_id === currentRun) ?? null;
  const open: CaseDesk["open"] = async (uid, into, o = {}) => {
    const my = ++openSeq;
    seq++;
    pane = into;
    current = uid;
    note.value = "";
    if (o.history) whole.add(uid);
    // Not in the list's answer (the Queue, a link), or what is kept is old: the case's own answer first. A failure is
    // the bench's to show, with a way to try again.
    for (let i = 0; i < 3 && my === openSeq && (!player(uid) || old.has(uid)) && !none(uid); i++) await full(uid);
    if (my !== openSeq) return {};
    const p = player(uid);
    if (!p || none(uid)) {
      fill(into, h("div", { class: "wb-scroll" }, emptyLine(NO_FLAGS)));
      return { href: `#/suspicious?case=${encodeURIComponent(uid)}` };
    }
    repaint(uid, o.run ?? null);
    if (o.chosen !== false) markSeen("ac", uid);
    // The rest of the case (every run, the review-only signals) comes in behind it.
    if (!fresh(uid)) behind(uid);
    return {
      href: `#/suspicious?case=${encodeURIComponent(uid)}`,
      close: () => pane === into && (seq++, (current = null)),
      keys: {
        c: () => may("integrity.review") && note.isConnected && note.focus(),
        i: () => cur() && may("runs.manage") && void actions.invalidate(cur()!, curRun()),
        s: () => cur() && mayShadow(!!cur()!.shadow_at, cur()!.shadow_source) && void actions.shadow(cur()!),
        b: () => cur() && may("integrity.ban") && void actions.ban(cur()!),
        w: () => actions.watch(curRun()),
      },
      toBox: ["c"],
      help: [
        ["c then Enter", "Clear the case (with a note)"],
        ...(may("runs.manage") ? [["i", "Invalidate this run"] as [string, string]] : []),
        ["s", "Shadowban, or lift it"],
        ...(may("integrity.ban") ? [["b", "Ban and invalidate every run"] as [string, string]] : []),
        ["w", "Watch the replay at the flagged jump"],
      ],
    };
  };
  const next = (uid: string) => {
    prefetch(path.thread(uid));
    prefetch(path.lite(uid));
    void full(uid).then(() => {
      const r = openRuns(uid)[0] ?? runsOf(uid)[0];
      if (r) (prefetch(path.detail(r.run_id)), prefetch(path.compare(r.run_id)), r.track || void wrTime(r.map, r.style));
    }, () => undefined);
  };
  return { cases, runs, merge, outdated, runsOf, headline, open, ahead: next };
}

/** A case in a list: the score, who, the strongest signal, how long it has been open. */
export function caseRow(c: { score: number; name: string; what: string; since: number; states?: (Node | null)[]; runs?: number }): HTMLElement {
  return h(
    "div",
    null,
    h("span", { class: `q-score ${c.score >= 90 ? "hi" : c.score >= 70 ? "mid" : ""}` }, String(c.score)),
    h("span", { class: "wr-main" }, h("span", { class: "wr-top" }, h("b", null, c.name), c.states ?? null, c.runs && c.runs > 1 ? h("span", { class: "faint" }, `${c.runs} runs`) : null), h("span", { class: "wr-what" }, c.what)),
    ageEl(c.since),
  );
}

export const casesView: View = async (root, params) => {
  const review = params.get("review") ?? "open";
  const tier = params.get("tier") ?? "";
  const runParam = params.get("run");
  let caseParam = params.get("case");
  const userParam = params.get("user");
  // A deep link to one run: open its player's case (history included, so a cleared run still shows).
  if (runParam) caseParam = (await detail(runParam)).run.user_id;
  // The queue lists open cases a page at a time (the light queue view: a few runs per player, scored signals only). Each
  // case's full signals and every run of theirs load when it is opened.
  type ListData = CaseData & { total?: number; autoClosedWeek?: number; shadowedOpen?: number };
  const listUrl = (offset: number) => `/admin/integrity?view=queue&review=${encodeURIComponent(review)}${tier ? `&tier=${tier}` : ""}${userParam ? `&user=${encodeURIComponent(userParam)}` : ""}&limit=${PAGE}&offset=${offset}`;
  let b!: Bench;
  /** Dealt with here, and when: a slower answer that still lists them doesn't bring them back; a newer flag does. */
  const settled = new Map<string, number>();
  const desk = caseDesk({ review, tier, settle: (uid, word, tone) => (settled.set(uid, Date.now()), paintSub(), wrap(b.settle(uid, word, tone), uid)), changed: () => paint() });
  const wrap = (back: WayBack, uid: string): WayBack => (open) => (settled.delete(uid), back(open), paintSub());
  let order: string[] = [];
  let total = 0;
  let loaded = 0;
  const take = (d: ListData, reset: boolean) => {
    desk.merge(d);
    if (reset) (order = []), (loaded = 0);
    for (const p of d.players) if (!order.includes(p.user_id)) order.push(p.user_id);
    loaded += d.players.length;
    total = d.total ?? order.length;
  };
  const data = await swr<ListData>(listUrl(0), (d) => root.isConnected && (take(d, true), lead && !order.includes(lead) && order.unshift(lead), paint()));
  take(data, true);
  /** A deep-linked player's case comes first, whatever the list holds. */
  const lead = caseParam && !userParam ? caseParam : null;
  if (lead) {
    if (!order.includes(lead)) order.unshift(lead);
    const all = await ahead<CaseData>(`/admin/integrity?${new URLSearchParams({ review: "all", user: lead, limit: "200", ...(tier ? { tier } : {}) })}`, KEEP).catch(() => null);
    if (all) desk.merge(all);
  }
  const one = (uid: string) => desk.cases.find((c) => c.user_id === uid);
  const items = (): Item[] =>
    order.flatMap((uid) => {
      const p = one(uid);
      if (!p || p.last < (settled.get(uid) ?? 0)) return [];
      const since = Math.min(...desk.runsOf(uid).map((r) => r.created_at), p.last);
      const what = desk.headline(p);
      return [{ key: uid, sig: JSON.stringify([p.score, p.name, p.flags, !!p.shadow_at, !!p.banned, what, since]), row: () => caseRow({ score: p.score, name: p.name, what, since, runs: p.flags, states: [p.shadow_at ? h("span", { class: "cr-state warn" }, "shadowed") : null, p.banned ? h("span", { class: "cr-state bad" }, "banned") : null] }) }];
    });
  const more = h("button", { type: "button", class: "small ghost wb-more", onclick: () => void loadMore() });
  const loadMore = async () => {
    more.disabled = true;
    const d = await api<ListData>(listUrl(loaded)).catch((e: Error) => (toast(e.message, true), null));
    more.disabled = false;
    if (d) (take(d, false), paint());
  };
  const sub = h("span", { class: "sub" });
  const autoWeek = data.autoClosedWeek ?? 0;
  // Flags of players already shadowed or banned are closed on arrival (apps/api src/shadow.ts): say so, with the way in.
  const auto = autoWeek ? h("a", { class: "sub-link sub", href: "#/suspicious?review=auto", title: "Flags of players who were already shadowed or banned: kept as evidence, closed on arrival" }, `${n(autoWeek)} auto-closed this week`) : null;
  const paintSub = () => {
    const left = Math.max(0, total - order.filter((u) => settled.has(u) && (one(u)?.last ?? 0) < settled.get(u)!).length);
    sub.textContent = left ? plural(left, "case") : "";
  };
  const paint = () => {
    b.set(items());
    more.hidden = loaded >= total;
    more.textContent = `Show more (${total - loaded})`;
    paintSub();
  };

  // --- the bar on top
  const reviewSel = h("select", { "aria-label": "Show" }, REVIEW.map(([v, l]) => h("option", { value: v, selected: review === v }, l)));
  const tierSel = h("select", { "aria-label": "Tier" }, [["", "Any tier"], ["blatant", "Blatant"], ["suspicious", "Suspicious"], ["review", "Review notes only"]].map(([v, l]) => h("option", { value: v, selected: tier === v }, l)));
  const refilter = () => {
    const p = new URLSearchParams();
    p.set("review", reviewSel.value);
    if (tierSel.value) p.set("tier", tierSel.value);
    location.hash = `#/suspicious?${p}`;
  };
  reviewSel.onchange = refilter;
  tierSel.onchange = refilter;
  // The backlog from before flags were closed on arrival (admins): one idempotent call.
  const backlog = data.shadowedOpen ?? 0;
  const closeBacklog = backlog && may("integrity.ban")
    ? h("button", {
        type: "button",
        class: "ghost",
        title: "Open flags that shadowed players got after their shadowban. They're kept as evidence, marked already shadowed.",
        onclick: async () => {
          const r = await act<{ closed: number; players: number }>("/admin/integrity", { action: "close-shadowed" }, "");
          if (!r) return;
          toast(`Closed ${plural(r.closed, "flag")} of ${plural(r.players, "shadowed player")}`);
          reroute();
        },
      }, `Close ${plural(backlog, "flag")} of shadowed players`)
    : null;
  const base = new URLSearchParams([...params].filter(([k]) => k !== "at" && k !== "case" && k !== "run"));
  b = bench({
    label: "Cases",
    back: "Cases",
    hash: () => `#/suspicious${base.size ? `?${base}` : ""}`,
    open: (uid, pane, chosen) => desk.open(uid, pane, { chosen, run: uid === caseParam ? runParam : null, history: uid === lead }).then((x) => ({ ...x, href: `#/player/${encodeURIComponent(uid)}` })),
    ahead: (uid) => desk.ahead(uid),
    empty: () => h("div", { class: "calm-state small" }, hopArc({ size: 72, cls: "still" }), h("p", null, review === "open" ? "No open cases." : "Nothing matches.")),
  });
  b.list.append(more);
  fill(root,
    h(
      "div",
      { class: "view-bar" },
      sub,
      auto,
      h(
        "div",
        { class: "tools" },
        closeBacklog,
        h("label", { class: "inline-sel" }, "Show", reviewSel),
        h("label", { class: "inline-sel" }, tierSel),
        help("A blatant run shadowbans its player automatically: their run stays verified for them, and nobody else sees their runs, ranks, profile or chat. Later flags of a shadowed or banned player are closed on arrival (Show: Already shadowed). Suspicious runs stay verified. Scores run 0 to 100. Review notes never count toward a score. Keys: j / k move, c clear (Enter in the note), i invalidate, s shadowban, b ban and invalidate, w watch, o the player's page."),
      ),
    ),
    h("datalist", { id: "case-reasons" }, recentReasons().map((x) => h("option", { value: x }))),
    b.el,
  );
  paint();
  b.start(lead ?? params.get("at"));
  // New flags land in the list as they come in (watch.ts); the open case and what is typed in it stay.
  const unlive = onLive((_s, changed) => changed.has("flags") && void api<ListData>(listUrl(0)).then((d) => root.isConnected && (desk.outdated(), take(d, true), lead && !order.includes(lead) && order.unshift(lead), paint()), () => undefined));
  return () => (unlive(), b.dispose());
};
