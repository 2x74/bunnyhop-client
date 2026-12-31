// Achievements on the player page: every achievement in groups (achievement-lines.ts), what you have and the next step
// of each, how many players have it (achievement-share.ts), and the short block for the overview. Everything comes from
// the profile that's already loaded.

import "./achievements.css";
import type { Profile } from "../api";
import { achievementGroups, nearest, type AchievementLine, type AchievementStep } from "../achievement-lines";
import { shareDetail, shareLabel, shareOrder } from "../achievement-share";
import { isSecret, secretHintOf } from "../progression";
import { badgeToken } from "./badges";
import { availableNow } from "./community";
import { h } from "./dom";
import { pastGoal } from "./unlock-text";
import { progressText, shortGoal } from "./unlocks";

type From = Pick<Profile, "achievements" | "achievementShares" | "progress" | "mine">;

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** How far along, as a thin line. */
export const bar = (f: number) => h("span.ach-bar", { "aria-hidden": "true", style: `--f:${Math.max(0, Math.min(1, f)).toFixed(3)}` });

/**
 * How it was earned: "Cleared 25 maps · Oct 5 on bhop_eazy"; one from the catch-up says so instead of the day. A hidden
 * one is spelled out for whoever earned it (nobody could read its goal beforehand), never on someone else's page.
 */
function earnedText(s: AchievementStep, mine: boolean): string {
  const when = s.got!.past ? "by an earlier run" : `${day(s.got!.unlockedAt)}${s.got!.map && (mine || !s.a.hidden) ? ` on ${s.got!.map}` : ""}`;
  return `${s.a.hidden ? (mine ? s.a.desc : "Hidden") : pastGoal(s.a)} · ${when}`;
}

/**
 * "4.2% of players", quiet. The count behind it shows while the pointer is on it and when the row has the keyboard's
 * focus (achievements.css), and is written out in the opened row, so a finger gets to it too.
 */
const shareSpan = (p: From, id: string): HTMLElement | null => {
  const label = shareLabel(p.achievementShares, id);
  return label ? h("small.ach-share", { "data-tip": shareDetail(p.achievementShares, id) }, label) : null;
};

/** One line: the badge you have (or the first one, grey), its name and share, the next goal and how far along it is. */
function lineRow(p: From, l: AchievementLine): HTMLElement {
  const shown = l.top ?? l.next!;
  const secret = !l.top && isSecret(shown.a);
  const next = l.next && !isSecret(l.next.a) ? l.next : null;
  const sub = secret ? (secretHintOf(shown.a) ?? "Hidden until you earn it") : !next ? earnedText(l.top!, p.mine) : l.top ? `Next: ${lower(shortGoal(next.a))}` : shortGoal(next.a);
  const counted = next ? progressText(next.a, l.progress, true) : null;
  const cells = [
    badgeToken(shown.a, { got: !!l.top, goal: p.mine || !shown.a.hidden }),
    h("span.ach-text", null, h("span.ach-name", null, h("b", null, secret ? "???" : shown.a.name), shareSpan(p, shown.a.id)), h("small", null, sub)),
    counted ? h("span.ach-prog", null, h("span", null, counted), bar(l.progress![0] / l.progress![1])) : null,
  ];
  const cls = `${l.top ? ".got" : ""}${next ? "" : ".done"}`;
  const detail = shareDetail(p.achievementShares, shown.a.id);
  const more = l.steps.length > 1;
  const at = { "data-line": l.steps.map((s) => s.a.id).join(" ") };
  if (!more && !detail) return h(`div.ach-line${cls}`, at, ...cells);
  // Which one the count is about is only a question when the line has several.
  const count = detail ? h("p.ach-count", null, more ? `${shown.a.name}: ${lower(detail)}` : detail, ".") : null;
  return h(`details.ach-line.ach-more${cls}`, at, h("summary", null, ...cells), more ? h("ol.ach-steps", null, ...l.steps.map((s) => stepRow(p, s, s === next ? counted : null))) : null, count);
}

/** Goals start with a capital ("Clear 25 maps"); names after "Next:" don't. A key like "T4+" keeps its own. */
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

const stepRow = (p: From, s: AchievementStep, counted: string | null) =>
  h(
    `li${s.got ? ".got" : ""}`,
    null,
    badgeToken(s.a, { got: !!s.got, size: "sm" }),
    h("b", null, s.a.name),
    h("small", null, s.got ? earnedText(s, p.mine) : shortGoal(s.a), counted ? h("span.ach-n", null, ` · ${counted}`) : null),
    shareSpan(p, s.a.id),
  );

/** A line holding one earned step on its own. */
const alone = (s: AchievementStep): AchievementLine => ({ steps: [s], top: s, next: null, progress: null });

/** Everything earned, rarest first (the newest first among equals); without shares, by the badge's ring. */
export function rarestFirst(p: From): AchievementStep[] {
  return achievementGroups(p, false, availableNow)
    .flatMap((g) => g.lines.flatMap((l) => l.steps))
    .filter((s) => s.got)
    .sort(
      (a, b) =>
        (p.achievementShares ? shareOrder(p.achievementShares, a.a.id) - shareOrder(p.achievementShares, b.a.id) || 0 : 0) ||
        b.a.ring - a.a.ring || Date.parse(b.got!.unlockedAt) - Date.parse(a.got!.unlockedAt),
    );
}

/** The Achievements tab: all of yours, or what someone else has earned. */
export function achievementsPanel(p: From): HTMLElement {
  const groups = achievementGroups(p, p.mine, availableNow);
  const near = p.mine ? nearest(groups, 3) : [];
  const total = groups.reduce((s, g) => s + g.total, 0);
  const earned = groups.reduce((s, g) => s + g.earned, 0);
  if (!groups.length) return h("div.pf-ov.ach", null, h("p.pf-empty", null, "No achievements yet."));
  const byGroup = () => [
    near.length ? h("section.pf-sec.ach-near", null, h("h3", null, "Closest"), h("div.ach-lines", null, ...near.map((l) => lineRow(p, l)))) : null,
    ...groups.map((g) => h("section.pf-sec", { "data-group": g.id }, h("h3", null, g.label, h("small", null, p.mine ? `${g.earned} of ${g.total}` : String(g.earned))), h("div.ach-lines", null, ...g.lines.map((l) => lineRow(p, l))))),
  ];
  const byShare = () => [h("section.pf-sec.ach-rarest", { "aria-label": "Rarest first" }, h("div.ach-lines", null, ...rarestFirst(p).map((s) => lineRow(p, alone(s)))))];
  const body = h("div.ach-body");
  const draw = (rarest: boolean) => {
    body.replaceChildren(...(rarest ? byShare() : byGroup()).filter((e): e is HTMLElement => !!e));
    buttons.forEach((b, i) => {
      b.classList.toggle("on", (i === 1) === rarest);
      b.setAttribute("aria-pressed", String((i === 1) === rarest));
    });
  };
  const buttons = ["By group", "Rarest first"].map((label, i) => h("button", { type: "button", onclick: () => draw(i === 1) }, label) as HTMLButtonElement);
  // Sorting is there once there is something to sort by and a list to sort.
  const seg = p.achievementShares && earned > 3 ? h("div.pf-seg", { role: "group", "aria-label": "Order" }, ...buttons) : null;
  draw(false);
  return h("div.pf-ov.ach", null, h("div.ach-top", null, h("span", null, p.mine ? `${earned} of ${total} earned` : `${earned} earned`), seg), body);
}

/** Goes to one achievement in the list (achievementsPanel), its line opened. */
export function showAchievement(panel: HTMLElement, id: string): void {
  const find = () => panel.querySelector<HTMLElement>(`[data-group] [data-line~="${id}"]`);
  // (Rarest first has only what's earned.)
  if (!find()) panel.querySelector<HTMLElement>(".pf-seg button")?.click();
  const line = find();
  if (!line) return;
  if (line instanceof HTMLDetailsElement) line.open = true;
  line.scrollIntoView({ block: "center" });
  line.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
}

/**
 * The short block for the player page: on your own the three you're closest to, on someone else's their three rarest.
 * Null when there is nothing to show. `open`: goes to the full list.
 */
export function achievementsSection(profile: From, o: { mine: boolean; compact?: boolean; open?: () => void }): HTMLElement | null {
  const p = { ...profile, mine: o.mine };
  if (!o.compact) return achievementsPanel(p);
  const groups = achievementGroups(p, o.mine, availableNow);
  const earned = groups.reduce((s, g) => s + g.earned, 0);
  const lines = o.mine ? nearest(groups, 3).map((l) => ({ ...l, steps: l.steps.slice(-1) })) : rarestFirst(p).slice(0, 3).map(alone);
  if (!lines.length) return null;
  return h(
    "section.pf-sec.ach",
    null,
    h("h3", null, "Achievements", h("small", null, `${earned} earned`), o.open ? h("button.link-btn", { type: "button", onclick: o.open }, "All achievements ›") : null),
    h("div.ach-lines", null, ...lines.map((l) => lineRow(p, l))),
  );
}
