// Inbox: Feedback (in-game reports; apps/api src/feedback.ts) and Announcements (the players' inbox; src/inbox.ts).
// Feedback is a workbench (bench.ts): the tickets on the left, the open one on the right with the reply box always in
// reach. j / k move through them, e goes to the reply box, r replies and resolves, x resolves without a reply, t triages,
// "/" in the reply box brings up the saved replies; a ticket that is dealt with leaves the list and the next one opens.
// ticketPane is the ticket itself: beside this list, in the Queue, and on its own page (#/feedback/<id>). Player names a
// report mentions become links, and "Same IP" lists those reports.

import { feedbackClient } from "../client-identity";
import { me, act, adminBlobUrl, ago, ahead, api, ask, avatar, badge, emptyLine, fmtTime, glyph, h, help, idCell, may, n, phone, playerLink, plural, prefetch, reroute, isKept, setKeys, short, swr, table, undoCall, toast, when, dayName, type ModRow, type View, fill } from "./core";
import { columns } from "./charts";
import { mapLine } from "./art";
import { MSG_CATEGORIES } from "./dialogs";
import { actionWords, detailSentence } from "./words";
import { caseProps, loadThread, reportStage, ticketItems, timeline, type ReplyMode, type ThreadData, type TicketReply } from "./thread";
import { ageEl, bench, dock, type Bench, type Item, type Opened, type WayBack } from "./bench";
import { refreshFeedbackBadge, setFeedbackBadge } from "./badges";
import type { Tone } from "./motion";
import { markSeen, unread } from "./seen";
import { onLive } from "./watch";
import { pinnedLine } from "./notes";
import type { StaffRole } from "../progression";
import { tierLabel } from "../tiers";

export const FB_CATEGORIES: [string, string][] = [
  ["bug", "Bug"],
  ["physics", "Physics / movement"],
  ["map", "Map problem"],
  ["tier", "Map tier"],
  ["report", "Player report"],
  ["multiplayer", "Multiplayer"],
  ["idea", "Idea"],
  ["other", "Other"],
  ["application", "Moderator application"],
  ["privacy", "Privacy request"],
];
const FB_STATUSES: [string, string][] = [
  ["new", "New"],
  ["triaged", "Triaged"],
  ["resolved", "Resolved"],
  ["wontfix", "Won't fix"],
];
export function fbCategory(c: string, message?: string): string {
  if (c !== "privacy") return FB_CATEGORIES.find(([id]) => id === c)?.[1] ?? c;
  const kind = /^Privacy request — (export|delete|correct|other)/.exec(message ?? "")?.[1];
  return `Privacy request${kind ? ` — ${kind}` : ""}`;
}

const FB_STATUS_KIND: Record<string, string> = { new: "warn", triaged: "", resolved: "ok", wontfix: "" };
const fbStatusBadge = (s: string) => badge(FB_STATUSES.find(([id]) => id === s)?.[1] ?? s, FB_STATUS_KIND[s] ?? "");

export interface FeedbackItem {
  id: string;
  user_id: string | null;
  user_name: string | null;
  category: string;
  message: string;
  message_length: number;
  contact: string | null;
  map: string | null;
  run_id: string | null;
  screenshot: number;
  has_context: number;
  status: string;
  admin_note: string | null;
  created_at: number;
  updated_at: number;
  replies?: number;
  replies_unread?: number;
  last_reply_at?: number | null;
  player_replies?: number;
  player_reply_at?: number | null;
  /** The player's newest reply (null: none). */
  player_last_at?: number | null;
}

const FB_REPLY: [string, string][] = [
  ["awaiting", "Awaiting reply"],
  ["player", "Player replied"],
  ["unread", "Reply unread"],
  ["replied", "Replied"],
  ["none", "No reply"],
];

/** Where a ticket stands, in a word or two; what needs staff is the only thing in colour. */
function ticketState(x: Pick<FeedbackItem, "status" | "player_reply_at" | "replies" | "replies_unread" | "user_id">): [string, string] {
  if (x.player_reply_at) return ["Player replied", "warn"];
  if (x.status === "new") return ["New", "warn"];
  if (x.status === "resolved") return ["Resolved", "ok"];
  if (x.status === "wontfix") return ["Won't fix", ""];
  if (!x.replies) return x.user_id ? ["Awaiting reply", "warn"] : ["No inbox", ""];
  return [x.replies_unread ? "Replied, unread" : "Replied", ""];
}

/** A ticket in a list: who and what about, the message in two lines, where it stands. */
export function ticketRow(x: { id: string; user_name: string | null; category: string; message: string; map: string | null; at: number; state: [string, string] | null; unread: boolean; extra?: string }): HTMLElement {
  return h(
    "div",
    { class: `ticket-row${x.unread ? " unread" : ""}` },
    h(
      "span",
      { class: "wr-main" },
      h("span", { class: "wr-top" }, h("b", null, x.user_name ?? "anonymous"), h("span", { class: "faint" }, fbCategory(x.category, x.message)), x.map ? h("span", { class: "faint wr-map" }, x.map) : null),
      h("span", { class: "wr-what two" }, x.message),
      x.state || x.extra ? h("span", { class: "wr-foot" }, x.state ? badge(...x.state) : null, x.extra ? h("span", { class: "faint" }, x.extra) : null) : null,
    ),
    ageEl(x.at, "Since"),
  );
}

/** The list this tab last showed, for j / k on a ticket's own page. */
const ORDER_KEY = "bh_admin_fb_order";
const saveOrder = (ids: string[]) => sessionStorage.setItem(ORDER_KEY, JSON.stringify(ids.slice(0, 500)));
const loadOrder = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(ORDER_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};

type ListAnswer = { items: FeedbackItem[]; counts: Record<string, number>; replyCounts?: { awaiting: number; player?: number; unread: number }; waiting?: number; next: string | null };

const feedbackList: View = async (root, params) => {
  const f = {
    status: h("select", null, h("option", { value: "" }, "Any status"), h("option", { value: "open", selected: params.get("status") === "open" }, "Open (new and triaged)"), FB_STATUSES.map(([v, l]) => h("option", { value: v, selected: params.get("status") === v }, l))),
    category: h("select", null, h("option", { value: "" }, "Any category"), FB_CATEGORIES.filter(([v]) => v !== "privacy" || me?.role === "owner").map(([v, l]) => h("option", { value: v, selected: params.get("category") === v }, l))),
    reply: h("select", null, h("option", { value: "" }, "Any"), FB_REPLY.map(([v, l]) => h("option", { value: v, selected: params.get("reply") === v }, l))),
    q: h("input", { type: "search", placeholder: "Text, contact, name or id", "aria-label": "Search tickets", value: params.get("q") ?? "" }),
    map: h("input", { type: "search", placeholder: "bhop_eazy", value: params.get("map") ?? "" }),
    user: params.get("user") ?? "",
    about: params.get("about") ?? "",
    sameIp: params.get("sameIp") ?? "",
  };
  const chips = h("div", { class: "seg", role: "group", "aria-label": "Filter by status" });
  const more = h("button", { type: "button", class: "small ghost wb-more", hidden: true, onclick: () => void load(false).catch((e: Error) => toast(e.message, true)) }, "Load older");
  let next: string | null = null;
  let items: FeedbackItem[] = [];
  /** Dealt with here, and when: a slower answer doesn't bring them back. */
  const settled = new Map<string, number>();
  const query = (before: string | null, limit = true) => {
    const q = new URLSearchParams();
    for (const k of ["status", "category", "reply", "q", "map"] as const) if (f[k].value.trim()) q.set(k, f[k].value.trim());
    if (f.user) q.set("user", f.user);
    if (f.about) q.set("about", f.about);
    if (f.sameIp) q.set("sameIp", f.sameIp);
    if (before) q.set("before", before);
    if (limit) q.set("limit", "50");
    return q;
  };
  const path = (before: string | null = null) => `/admin/feedback?${query(before)}`;
  let b!: Bench;
  const rowOf = (x: FeedbackItem): Item => {
    const state = ticketState(x);
    const at = x.player_reply_at ?? x.created_at;
    const has = [x.screenshot && "screenshot", x.run_id && "run", x.contact && "contact", x.admin_note && "note"].filter(Boolean).join(", ");
    const isNew = unread("report", x.id, at) && state[1] === "warn";
    return { key: x.id, sig: JSON.stringify([state, x.message, at, has, isNew]), row: () => ticketRow({ id: x.id, user_name: x.user_name, category: x.category, message: x.message, map: x.map, at, state, unread: isNew, extra: has }) };
  };
  const paint = () => b.set(items.filter((x) => Math.max(x.updated_at, x.player_reply_at ?? 0) > (settled.get(x.id) ?? 0)).map(rowOf));
  const take = (r: ListAnswer, reset: boolean) => {
    // A refresh of the first page leaves the older ones that were loaded where they are.
    const older = reset ? items.filter((x) => r.next && x.created_at < (r.items.at(-1)?.created_at ?? 0)) : items;
    items = reset ? [...r.items, ...older] : [...items, ...r.items.filter((x) => !items.some((y) => y.id === x.id))];
    if (!reset || !older.length) next = r.next;
    more.hidden = !next;
    saveOrder(items.map((x) => x.id));
    setFeedbackBadge(r.waiting ?? r.counts.new ?? 0);
    const chip = (on: boolean, hot: boolean, label: string, k: number, press: () => void) => h("button", { type: "button", class: hot && k > 0 ? "hot" : "", "aria-pressed": String(on), onclick: press }, label, h("b", null, n(k)));
    fill(
      chips,
      chip(f.reply.value === "awaiting" && !f.status.value, true, "Awaiting reply", r.replyCounts?.awaiting ?? 0, () => ((f.reply.value = f.reply.value === "awaiting" ? "" : "awaiting"), (f.status.value = ""), search())),
      ...FB_STATUSES.map(([id, label]) => chip(f.status.value === id, id === "new", label, r.counts[id] ?? 0, () => ((f.status.value = f.status.value === id ? "" : id), (f.reply.value = ""), search()))),
      r.replyCounts ? chip(f.reply.value === "unread" && !f.status.value, false, "Reply unread", r.replyCounts.unread, () => ((f.reply.value = f.reply.value === "unread" ? "" : "unread"), (f.status.value = ""), search())) : null,
    );
    paint();
  };
  const load = async (reset: boolean) => take(await api<ListAnswer>(path(reset ? null : next)), reset);
  const search = (e?: Event) => {
    e?.preventDefault();
    location.hash = `#/feedback?${query(null, false)}`;
  };
  const clear = (label: string) => h("button", { type: "button", class: "small", onclick: () => (location.hash = "#/feedback") }, label, glyph("close"));
  // Inflow: reports per day for 14 days (GET /admin/overview/series), beside the counts.
  const inflow = h("span", { class: "inflow" });
  void ahead<{ feedback: number[]; dayStart: number }>("/admin/overview/series", 600_000)
    .then((sr) => {
      const D = sr.feedback.length;
      const sum = sr.feedback.reduce((a, b) => a + b, 0);
      fill(inflow,
        columns({ label: `Feedback per day, last 14 days: ${n(sum)}.`, height: 22, intro: true, bare: true, hot: D - 1, series: [{ values: sr.feedback, cls: "c-ink", label: "reports" }], tip: (i) => `${i === D - 1 ? "Today" : dayName(sr.dayStart + i * 86_400_000)}  ${plural(sr.feedback[i], "report")}` }),
        h("span", null, `${n(sum)} in 14 days`),
      );
    })
    .catch(() => undefined);
  const narrowed = [f.status, f.category, f.reply, f.map].filter((x) => x.value).length;
  const filters = h(
    "form",
    { class: "wb-filters", onsubmit: search },
    h("div", { class: "wb-find" }, glyph("search"), f.q),
    h(
      "details",
      { class: "wb-more-filters", open: !!(f.category.value || f.map.value) },
      h("summary", null, glyph("filter"), "Filters", narrowed ? h("b", null, String(narrowed)) : null),
      h("div", { class: "wb-fields" }, h("label", null, "Status", f.status), h("label", null, "Category", f.category), h("label", null, "Replies", f.reply), h("label", null, "Map", f.map), h("button", { type: "submit", class: "small primary" }, "Filter")),
    ),
    f.user || f.about || f.sameIp ? h("div", { class: "wb-only" }, f.user ? clear(`Player ${short(f.user)}`) : null, f.about ? clear(`Reports about ${short(f.about)}`) : null, f.sameIp ? clear("Same IP as a ticket") : null) : null,
  );
  for (const s of [f.status, f.category, f.reply]) s.onchange = () => search();
  const now = () => query(null, false).toString();
  b = bench({
    label: "Tickets",
    back: "Tickets",
    top: filters,
    hash: () => `#/feedback${now() ? `?${now()}` : ""}`,
    empty: () => h("div", { class: "calm-state small" }, h("p", null, "No tickets here.")),
    ahead: (id) => aheadTicket(id),
    open: (id, pane, chosen) =>
      ticketPane(pane, id, {
        chosen,
        // Dealt with: it leaves the list when the list is the open ones; else its row says so and the next one opens.
        done: (word, tone, status) => {
          const x = items.find((y) => y.id === id);
          const was = x && { status: x.status, player_reply_at: x.player_reply_at };
          if (x) (x.status = status), (x.player_reply_at = null);
          const leaves = !!(f.status.value && f.status.value !== status) || !!f.reply.value;
          if (leaves) {
            settled.set(id, Date.now());
            const back = b.settle(id, word, tone);
            return (open) => (settled.delete(id), x && was && Object.assign(x, was), back(open));
          }
          paint();
          const order = b.keys();
          const after = order.slice(order.indexOf(id) + 1).find((k) => ticketState(items.find((y) => y.id === k)!)[1] === "warn") ?? order[order.indexOf(id) + 1];
          if (after) b.onward(after);
          else b.again();
          return (open) => (x && was && Object.assign(x, was), paint(), open && b.open(id));
        },
        changed: () => void load(true).catch(() => undefined),
        again: () => b.again(),
      }),
  });
  b.list.append(more);
  fill(root, h("div", { class: "view-bar fb-bar" }, inflow, h("div", { class: "tools" }, chips)), b.el);
  take(await swr<ListAnswer>(path(), (r) => root.isConnected && take(r, true)), true);
  b.start(params.get("at"));
  const unlive = onLive((_s, changed) => changed.has("feedback") && void load(true).catch(() => undefined));
  return () => (unlive(), b.dispose());
};

export interface FeedbackDetail {
  feedback: Omit<FeedbackItem, "screenshot" | "has_context" | "message_length"> & { screenshot: boolean; screenshot_size: number | null; context: unknown; ip_hash: string | null };
  user: { id: string; name: string; provider: string; created_at: number; merged_into: string | null } | null;
  run: { id: string; user_id: string; map: string; style: string; track: number; status: string; reason: string | null; time: number | null; created_at: number } | null;
  history: ModRow[];
  sameIp: number;
  replies?: TicketReply[];
  recipient?: { id: string; name: string; provider: string } | null;
  vetting?: Vetting | null;
  report?: ReportFacts;
}

/** apps/api src/player-reports.ts ReportFacts. */
interface ReportFacts {
  reason: "cheating" | "chat" | null;
  note: string | null;
  player: { id: string; name: string; provider: string; createdAt: number; ageDays: number; verified: number; wrs: number; openFlags: number; shadowed: boolean; role: StaffRole | null } | null;
  otherOpen: number;
  reporters: number;
  run: { id: string; map: string; tier: number | null; style: string; track: number; time: number | null; status: string; rank: number | null; board: number } | null;
  reporter: { id: string; name: string; provider: string; ageDays: number; verified: number; shadowed: boolean } | null;
}

/** A player report: who it's about and where they stand, with the way to their profile, runs, flags and other reports. */
function reportCard(r: ReportFacts | undefined): HTMLElement {
  const p = r?.player;
  if (!r || !p) return h("section", { class: "card" }, h("h2", null, "Reported player"), h("p", { class: "faint" }, "That player no longer exists."));
  const id = encodeURIComponent(p.id);
  const none = (t: string) => h("span", { class: "faint" }, t);
  return h(
    "section",
    { class: "card vetting" },
    h("h2", null, "Reported player"),
    h(
      "dl",
      { class: "kv" },
      h("dt", null, "Player"),
      h("dd", null, playerLink(p.id, p.name), " ", badge(p.provider, p.provider === "guest" ? "warn" : "info"), p.shadowed ? [" ", badge("shadowed", "bad")] : null, p.role ? [" ", badge(p.role, "ok")] : null, h("span", { class: "faint", title: when(p.createdAt) }, ` joined ${ago(p.createdAt)}`)),
      h("dt", null, "Reason"),
      h("dd", null, r.reason === "chat" ? "Chat or name" : r.reason === "cheating" ? "Cheating" : none("not given")),
      ...(r.run
        ? [
            h("dt", null, "Run"),
            h(
              "dd",
              null,
              mapLine(r.run.map, { track: r.run.track }),
              " ",
              h("span", { class: "t-run" }, fmtTime(r.run.time)),
              r.run.rank ? h("span", { class: "faint" }, r.run.rank === 1 ? " WR" : ` #${r.run.rank} of ${r.run.board}`) : null,
              " ",
              badge(r.run.status, r.run.status === "verified" ? "ok" : "bad"),
            ),
          ]
        : []),
      h("dt", null, "Runs"),
      h("dd", null, h("a", { href: `#/runs?user=${id}` }, `${n(p.verified)} verified`), p.wrs ? h("span", { class: "faint" }, `, ${plural(p.wrs, "WR")}`) : null),
      h("dt", null, "Anticheat"),
      h("dd", null, p.openFlags ? [badge(`${plural(p.openFlags, "open flag")}`, "warn"), " ", h("a", { href: `#/suspicious?case=${id}` }, "Case")] : none("no open flags")),
      h("dt", null, "Other reports"),
      h("dd", null, r.otherOpen ? h("a", { href: `#/feedback?about=${id}` }, `${plural(r.otherOpen, "open report")}${r.reporters > 1 ? ` from ${r.reporters} players` : ""}`) : h("a", { class: "faint", href: `#/feedback?about=${id}` }, "none open")),
      ...(r.reporter ? [h("dt", null, "Reporter"), h("dd", null, `${r.reporter.provider === "guest" ? "guest" : r.reporter.provider}, joined ${r.reporter.ageDays ? `${plural(r.reporter.ageDays, "day")} ago` : "today"}, ${plural(r.reporter.verified, "verified run")}`, r.reporter.shadowed ? [" ", badge("shadowed", "bad")] : null)] : []),
    ),
  );
}

interface Vetting {
  user: { id: string; name: string; provider: string; created_at: number };
  role: StaffRole | null;
  lastSeen: number | null;
  discord: string | null;
  runs: { total: number; verified: number; first: number | null };
  level: number;
  xp: number;
  chat: { messages: number; flagged: number };
  activeBans: { room_id: string; until: number | null; reason: string | null; created_at: number }[];
  moderation: { action: string; n: number; last: number }[];
  flags: { blatant: number; suspicious: number; open: number };
  applications: number;
}

const APPLICATION_ANSWERS: [string, string][] = [
  ["discord", "Discord"],
  ["hours", "Timezone and play hours"],
  ["why", "Why they want to help"],
  ["experience", "Moderation experience"],
];

function applicationAnswers(fb: FeedbackDetail["feedback"]): HTMLElement {
  const a = (fb.context && typeof fb.context === "object" ? (fb.context as { application?: Record<string, unknown> }).application : null) ?? null;
  if (!a) return h("div", { class: "fb-msg" }, fb.message);
  return h("dl", { class: "kv fb-answers" }, APPLICATION_ANSWERS.flatMap(([k, label]) => [h("dt", null, label), h("dd", null, typeof a[k] === "string" && a[k] ? (a[k] as string) : h("span", { class: "faint" }, "—"))]));
}

function vettingCard(d: FeedbackDetail, reload: () => void): HTMLElement {
  const v = d.vetting;
  if (!v) return h("section", { class: "card" }, h("h2", null, "Vetting"), h("p", { class: "faint" }, d.vetting === null ? "The applicant's account no longer exists." : "Admins see the vetting and decide."));
  const id = encodeURIComponent(v.user.id);
  const none = (t: string) => h("span", { class: "faint" }, t);
  const flagged = v.flags.blatant + v.flags.suspicious;
  const ban = v.activeBans[0];
  const grant = async () => {
    const ok = await ask({ title: `Make ${v.user.name} a moderator?`, text: "They can then mute, kick, give temporary bans and answer feedback.", confirm: "Make moderator" });
    if (ok && (await act("/admin/staff", { action: "grant", role: "moderator", user: v.user.id, note: `application ${d.feedback.id}` }, `${v.user.name} is now a moderator. Reply to tell them.`))) reload();
  };
  return h(
    "section",
    { class: "card vetting" },
    h("h2", null, "Vetting"),
    h(
      "dl",
      { class: "kv" },
      h("dt", null, "Account"),
      h("dd", null, playerLink(v.user.id, v.user.name), " ", badge(v.user.provider, v.user.provider === "guest" ? "warn" : "info"), h("span", { title: when(v.user.created_at) }, `joined ${ago(v.user.created_at)}`)),
      h("dt", null, "Discord"),
      h("dd", null, v.discord ?? none("not linked")),
      h("dt", null, "Last seen"),
      h("dd", { title: when(v.lastSeen) }, v.lastSeen ? ago(v.lastSeen) : none("never")),
      h("dt", null, "Level"),
      h("dd", null, `${v.level}`, h("span", { class: "faint" }, ` (${n(v.xp)} XP)`)),
      h("dt", null, "Runs"),
      h("dd", null, h("a", { href: `#/runs?user=${id}` }, `${n(v.runs.verified)} verified`), h("span", { class: "faint" }, ` of ${n(v.runs.total)}`)),
      h("dt", null, "Chat"),
      h("dd", null, v.chat.messages ? h("a", { href: `#/chat?user=${id}` }, `${n(v.chat.messages)} lines`) : none("no chat"), v.chat.flagged ? h("span", { class: "faint" }, `, ${n(v.chat.flagged)} filtered or blocked`) : null),
      h("dt", null, "Bans"),
      h("dd", null, ban ? badge(`banned ${ban.until ? `until ${when(ban.until)}` : "for good"}${ban.reason ? `: ${ban.reason}` : ""}`, "bad") : none("none active")),
      h("dt", null, "Moderation"),
      h("dd", null, v.moderation.length ? h("a", { href: `#/log?target=${id}` }, v.moderation.map((m) => `${actionWords(m.action)[0].toLowerCase()} ${m.n}×`).join(", ")) : none("nothing on record")),
      h("dt", null, "Anticheat"),
      h("dd", null, flagged ? [badge(`${plural(flagged, "flagged run")}, ${v.flags.open ? `${v.flags.open} open` : "all reviewed"}`, v.flags.open ? (v.flags.blatant ? "bad" : "warn") : ""), " ", h("a", { href: `#/suspicious?case=${id}` }, "Case")] : none("no flags")),
      ...(v.applications > 1 ? [h("dt", null, "Applications"), h("dd", null, `${v.applications}, this one included`)] : []),
    ),
    v.role ? h("p", { class: "fb-vet-foot" }, badge(`Already ${{ moderator: "a moderator", admin: "an admin", owner: "the owner" }[v.role]}`, "ok")) : may("staff.moderators") ? h("div", { class: "actions fb-vet-foot" }, h("button", { type: "button", class: "primary", onclick: () => void grant() }, "Make moderator")) : null,
  );
}

interface Snippet {
  id: number;
  title: string;
  body: string;
}
let snippetCache: Snippet[] | null = null;
async function snippets(force = false): Promise<Snippet[]> {
  if (!snippetCache || force) snippetCache = (await api<{ snippets: Snippet[] }>("/admin/snippets").catch(() => ({ snippets: [] }))).snippets;
  return snippetCache;
}

/**
 * Saved replies under the composer: "/" in an empty box (or the Saved replies button) lists them as plain lines; up /
 * down, Enter inserts one, Esc closes. "Save as a reply" keeps the current text for everyone.
 */
function snippetPicker(text: HTMLTextAreaElement): { el: HTMLElement; open: () => void } {
  const list = h("div", { class: "snips", role: "listbox", hidden: true });
  let items: Snippet[] = [];
  let sel = 0;
  const close = () => (list.hidden = true);
  const paint = () =>
    fill(list, 
      ...(items.length
        ? items.map((s, i) =>
            h(
              "button",
              { type: "button", class: `snip${i === sel ? " on" : ""}`, role: "option", "aria-selected": String(i === sel), onclick: () => pick(s) },
              h("b", null, s.title),
              h("span", { class: "faint" }, s.body.split("\n")[0].slice(0, 90)),
              h("span", { class: "snip-x", role: "button", title: "Remove this saved reply", onclick: (e: Event) => (e.stopPropagation(), void remove(s)) }, glyph("close")),
            ),
          )
        : [h("p", { class: "faint snip-empty" }, "No saved replies yet. Write one and save it.")]),
    );
  const pick = (s: Snippet) => {
    const v = text.value.replace(/^\/$/, "");
    text.value = v ? `${v}\n${s.body}` : s.body;
    text.dispatchEvent(new Event("input"));
    close();
    text.focus();
  };
  const remove = async (s: Snippet) => {
    if (await act("/admin/snippets", { action: "remove", id: s.id }, "Saved reply removed")) {
      items = await snippets(true);
      sel = Math.min(sel, Math.max(0, items.length - 1));
      paint();
    }
  };
  const open = async () => {
    items = await snippets();
    sel = 0;
    paint();
    list.hidden = false;
  };
  text.addEventListener("input", () => {
    if (text.value === "/") void open();
    else if (!list.hidden && !text.value.startsWith("/")) close();
  });
  text.addEventListener("keydown", (e) => {
    if (list.hidden) return;
    if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), close());
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) (sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length), paint();
    } else if (e.key === "Enter" && items[sel]) (e.preventDefault(), pick(items[sel]));
  });
  return { el: list, open: () => void open() };
}

/**
 * The ticket's reply mode for the thread's composer (thread.ts timeline): who it reaches, the saved replies ("/" in an
 * empty box), the counter, and the send. onSent: after it went (the status it set, "resolved" for Reply and resolve).
 */
export function ticketReplyMode(d: FeedbackDetail, onSent: (status?: string) => void): ReplyMode {
  const fb = d.feedback;
  const to = d.recipient;
  return {
    to: to?.name ?? d.user?.name ?? fb.user_name ?? "the player",
    blocked: to ? null : `${fb.user_id ? "That player no longer exists, so a reply can't reach them." : "Sent without a session, so there's no inbox to reply to."}${fb.contact ? ` They left: ${fb.contact}` : ""}`,
    sendLabel: fb.status === "new" ? "Send, mark triaged" : "Send",
    resolveLabel: fb.status !== "resolved" ? "Reply and resolve" : null,
    send: async (body, resolve) => {
      const status = resolve ? "resolved" : undefined;
      const r = await act<{ status: string }>(`/admin/feedback/${encodeURIComponent(fb.id)}`, { action: "reply", body, ...(status ? { status } : {}) }, resolve ? "Replied and resolved" : "Reply sent");
      if (!r) return false;
      void refreshFeedbackBadge();
      onSent(status);
      return true;
    },
    tools: (text) => {
      const counter = h("span", { class: "faint" }, "0 / 2000");
      text.addEventListener("input", () => (counter.textContent = `${[...text.value].length} / 2000`));
      const picker = snippetPicker(text);
      const save = async () => {
        if (!text.value.trim()) return toast("Write the reply first, then save it.", true);
        const v = await ask({ title: "Save this reply", fields: [{ name: "title", label: "Name it", kind: "text", required: true, value: text.value.trim().split("\n")[0].slice(0, 40) }], confirm: "Save" });
        if (v && (await act("/admin/snippets", { action: "add", title: v.title, body: text.value.trim() }, "Saved for everyone"))) void snippets(true);
      };
      return [
        picker.el,
        h(
          "div",
          { class: "tl-tools-row" },
          to && fb.user_id !== to.id ? h("span", { class: "faint" }, "Goes to ", playerLink(to.id, to.name), " (merged account)") : null,
          counter,
          h("button", { type: "button", class: "ghost small", onclick: () => picker.open() }, "Saved replies"),
          h("button", { type: "button", class: "ghost small", onclick: () => void save() }, "Save as a reply"),
        ),
      ];
    },
  };
}

const CTX_KEYS: [string, string][] = [
  ["map", "Map"],
  ["mapSha256", "Map sha256"],
  ["style", "Style"],
  ["track", "Track"],
  ["timer", "Timer"],
  ["position", "Position"],
  ["velocity", "Velocity"],
  ["speed", "Speed (u/s)"],
  ["tierSuggestion", "Tier"],
  ["runId", "Run"],
  ["room", "Room"],
  ["clientBuild", "Client build"],
  ["webBuild", "Web build"],
  ["page", "Page"],
  ["ua", "Browser"],
  ["screenSize", "Screen"],
  ["viewport", "Viewport"],
  ["gpu", "GPU"],
  ["fps", "FPS"],
  ["settings", "Settings"],
];

/** Exact numbers and builds: with the raw context, behind its fold. */
const CTX_DEEP = new Set(["mapSha256", "position", "velocity", "speed", "webBuild", "viewport", "page"]);

function ctxValue(k: string, v: unknown): Node | string {
  if (v === null || v === undefined) return "—";
  if (k === "map" && typeof v === "string") return h("a", { href: `/maps/${encodeURIComponent(v)}`, target: "_blank", rel: "noopener" }, v);
  if (k === "tierSuggestion" && typeof v === "object") return `${tierLabel((v as { current?: number }).current)} → ${tierLabel((v as { suggested?: number }).suggested)} suggested`;
  if (k === "runId" && typeof v === "string") return h("a", { href: `/replay/${encodeURIComponent(v)}`, target: "_blank", rel: "noopener", class: "mono" }, v);
  if (k === "page" && typeof v === "string") return h("span", { class: "mono" }, v);
  if (k === "timer" && typeof v === "object") {
    const t = v as { status?: string; ticks?: number; inStart?: boolean };
    return `${t.status ?? "?"}${t.ticks ? `, ${t.ticks} ticks (${(t.ticks / 100).toFixed(2)} s)` : ""}${t.inStart ? ", in the start zone" : ""}`;
  }
  if (k === "gpu" && typeof v === "object") {
    const g = v as { renderer?: string; vendor?: string; version?: string };
    return [g.renderer, g.vendor, g.version].filter(Boolean).join(", ");
  }
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "object") return h("span", { class: "ctx-obj" }, Object.entries(v as Record<string, unknown>).map(([a, b]) => h("span", null, h("span", { class: "faint" }, `${a} `), typeof b === "object" ? JSON.stringify(b) : String(b))));
  return String(v);
}

/** Words in a report that look like player names, for an exact lookup (POST /admin/bulk resolve). */
function nameCandidates(text: string): string[] {
  const STOP = new Set(["the", "and", "you", "are", "for", "this", "that", "with", "have", "keeps", "someone", "named", "player", "players", "spamming", "chat", "map", "maps", "east", "west", "server", "please", "when", "what", "there", "their", "they", "just", "like", "from", "into", "every", "time", "tier", "suggested", "reported", "cheating", "name", "run", "normal"]);
  const words = [...new Set(text.match(/[\w.\-]{3,32}/g) ?? [])].filter((w) => !STOP.has(w.toLowerCase()) && !/^\d+$/.test(w));
  // Name-like first: digits, underscores, inner capitals.
  const score = (w: string) => (/\d/.test(w) ? 2 : 0) + (/_/.test(w) ? 2 : 0) + (/[a-z][A-Z]/.test(w) ? 1 : 0);
  return words.sort((a, b) => score(b) - score(a)).slice(0, 12);
}

/** The report's text with the player names it mentions linked. */
function linkedMessage(message: string, names: Map<string, { id: string; name: string }>): Node[] {
  if (!names.size) return [document.createTextNode(message)];
  const re = new RegExp(`(${[...names.keys()].map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return message.split(re).map((part) => (names.has(part) ? playerLink(names.get(part)!.id, part) : document.createTextNode(part)));
}

/** What a host (the Queue, the Feedback list) does with a ticket it opened. */
export interface TicketHost {
  /** The person picked it (it wasn't opened by itself): it counts as read. */
  chosen: boolean;
  /** Dealt with (resolved, won't fix): on to the next. Returns the way back. */
  done: (word: string, tone: Tone, status: string) => WayBack;
  /** Something about it changed that its row shows. */
  changed: () => void;
  /** This ticket again, in place. */
  again: () => void;
}
const ticketPath = (id: string) => `/admin/feedback/${encodeURIComponent(id)}`;
const threadPath = (id: string) => `/admin/cases/thread?kind=report&subject=${encodeURIComponent(id)}`;
/** Asks for a ticket and its thread ahead of opening it. */
export function aheadTicket(id: string): void {
  prefetch(ticketPath(id));
  prefetch(threadPath(id));
}

/**
 * A ticket: the player's words, the thread, the facts around it, and the reply box at the bottom. Beside a list (`o`)
 * dealing with it moves the list on; on its own page the next ticket of the last list opens.
 */
export async function ticketPane(root: HTMLElement, id: string, o: TicketHost | null = null): Promise<Opened> {
  // The ticket and its case timeline in parallel (one wave, not two).
  const get = (kept: boolean) => Promise.all([kept ? ahead<FeedbackDetail>(ticketPath(id)) : api<FeedbackDetail>(ticketPath(id)), (kept ? ahead<ThreadData>(threadPath(id)) : loadThread("report", id)).catch((e: Error) => e)]);
  const fromMemory = isKept(ticketPath(id));
  let [d, t] = await get(true);
  const fb = d.feedback;
  if (!o || o.chosen) markSeen("report", fb.id);
  /** Again with what the server has now (after an action that changes what it shows). */
  const reload = () => (o ? (o.changed(), o.again()) : reroute());
  const ctx = fb.context && typeof fb.context === "object" ? (fb.context as Record<string, unknown>) : null;
  const client = feedbackClient(ctx);
  const errors = ctx && Array.isArray(ctx.errors) ? (ctx.errors as { at?: number; kind?: string; msg?: string; src?: string; stack?: string }[]) : [];
  let shotUrl: string | null = null;
  let gone = false;

  const status = h("select", null, FB_STATUSES.map(([v, l]) => h("option", { value: v, selected: fb.status === v }, l)));
  // The ticket as a case (apps/api src/admin-cases.ts): its board stage, who has it, labels, and the player's pinned note.
  // Staff comments, the player's replies and staff replies are one timeline in the main column (the Thread section).
  const caseSlot = h("div", { class: "fb-case" });
  const pinSlot = h("div", { class: "fb-pin" });
  const paintCase = (th: ThreadData) => {
    const staffReplies = (d.replies ?? []).filter((r) => r.from_actor !== "player");
    const stage = reportStage({ status: d.feedback.status, player_reply_at: d.feedback.player_reply_at, replies: staffReplies.length, last_reply_at: staffReplies.at(-1)?.created_at ?? null }, th.case);
    fill(pinSlot, pinnedLine(th.notes.find((n) => n.pinned), "pin-line big"));
    fill(caseSlot, h("dl", { class: "props" }, caseProps("report", fb.id, { stage, assignee: th.case?.assignee ?? null, labels: th.case?.labels ?? [] }, th.staff, { layout: "list", onChange: (_s, what) => what === "stage" && (void refreshFeedbackBadge(), reload()) })));
  };
  if (t instanceof Error) fill(caseSlot, h("p", { class: "err" }, `Couldn't load the case: ${t.message}`));
  else paintCase(t);
  /** The next ticket of the list this tab last showed (its own page only; beside a list the list knows). */
  const onward = () => {
    const order = loadOrder();
    const nextId = order[order.indexOf(fb.id) + 1];
    if (nextId && order.includes(fb.id)) location.hash = `#/feedback/${encodeURIComponent(nextId)}`;
    else (toast("That was the last ticket in the list."), (location.hash = "#/feedback"));
  };
  let working = false;
  const setStatus = async (s: string) => {
    // `d`, not `fb`: a reply or a colleague's change that came in while it was open counts.
    const fb = d.feedback;
    if (s === fb.status || working) return;
    working = true;
    const word = FB_STATUSES.find(([v]) => v === s)?.[1] ?? s;
    const was = fb.status;
    // Undo puts the status back. It can't put back "the player's reply is waiting" (the API clears that), so a ticket
    // with one is offered none.
    const whole = !fb.player_reply_at;
    let back: WayBack | null = null;
    const undo = whole ? { run: async () => (await undoCall(ticketPath(fb.id), { action: "status", status: was }, `Back to ${FB_STATUSES.find(([v]) => v === was)?.[1].toLowerCase() ?? was}`)) && (void refreshFeedbackBadge(), back ? back(true) : gone ? undefined : o ? o.changed() : reroute()) } : undefined;
    const work = act(ticketPath(fb.id), { action: "status", status: s }, `${fb.user_name ?? "Ticket"}: ${word.toLowerCase()}`, undo);
    const closes = s === "resolved" || s === "wontfix";
    if (o && closes) back = o.done(word, s === "resolved" ? "ok" : "ink", s);
    const ok = await work;
    working = false;
    if (!ok) return back?.(false);
    void refreshFeedbackBadge();
    if (!closes || !o) reload();
  };
  status.onchange = () => void setStatus(status.value);
  const shut = fb.status === "resolved" || fb.status === "wontfix";
  const quick = [
    fb.status === "new" ? h("button", { type: "button", class: "small ghost", title: "t", onclick: () => void setStatus("triaged") }, "Mark triaged") : null,
    fb.status !== "wontfix" ? h("button", { type: "button", class: "small ghost", onclick: () => void setStatus("wontfix") }, "Won't fix") : null,
    fb.status !== "resolved" ? h("button", { type: "button", class: "small", title: "x", onclick: () => void setStatus("resolved") }, glyph("check"), "Resolve") : null,
    shut ? h("button", { type: "button", class: "small ghost", onclick: () => void setStatus("triaged") }, "Reopen") : null,
  ];

  const shot = h("div", { class: "fb-shot" });
  if (fb.screenshot) {
    shot.appendChild(h("p", { class: "muted" }, "Loading the screenshot…"));
    void adminBlobUrl(`/admin/feedback/${encodeURIComponent(fb.id)}/screenshot`)
      .then((url) => {
        shotUrl = url;
        fill(shot, h("a", { href: url, target: "_blank", rel: "noopener", title: "Open full size" }, h("img", { src: url, alt: "The player's screenshot" })), h("div", { class: "faint" }, fb.screenshot_size ? `${Math.round(fb.screenshot_size / 1024)} KB` : ""));
      })
      .catch((e) => fill(shot, h("p", { class: "err" }, `Couldn't load the screenshot: ${(e as Error).message}`)));
  }

  const facts = ctx
    ? h(
        "dl",
        { class: "kv" },
        h("dt", null, "Client"),
        h("dd", null, client.kind === "desktop" ? `Desktop app ${client.version}` : client.kind === "native" ? `Native client${client.version ? ` ${client.version}` : ""}` : client.kind === "browser" ? "Browser" : "Unknown"),
        // The native client's user agent is its menu web view's.
        CTX_KEYS.filter(([k]) => k in ctx && !CTX_DEEP.has(k)).flatMap(([k, label]) => [h("dt", null, client.kind === "native" && k === "ua" ? "Menu web view" : label), h("dd", null, ctxValue(k, ctx[k]))]),
        ...(ctx._truncated ? [h("dt", null, "Truncated"), h("dd", null, badge(`cut: ${String(ctx._truncated)}`, "warn"))] : []),
      )
    : h("p", { class: "faint" }, "No game info attached.");

  const application = fb.category === "application";
  const from = d.user
    ? [playerLink(d.user.id, fb.user_name ?? d.user.name), " ", badge(d.user.provider, d.user.provider === "guest" ? "" : "info"), d.user.name !== fb.user_name ? h("div", { class: "faint" }, `now "${d.user.name}"`) : null]
    : fb.user_id
      ? idCell(fb.user_id)
      : h("span", { class: "faint" }, "anonymous");
  const link = (href: string, text: string, icon: string, ext = false) => h("a", { href, target: ext ? "_blank" : undefined, rel: ext ? "noopener" : undefined }, glyph(icon), text, ext ? glyph("ext") : null);

  const message = h("div", { class: "fb-msg" }, fb.message);
  const mentions = h("div", { class: "fb-mentions" });
  if (!application) {
    const cands = nameCandidates(fb.message);
    if (cands.length)
      void api<{ players: { q: string; id?: string; name?: string }[] }>("/admin/bulk", { action: "resolve", names: cands })
        .then((r) => {
          const hits = new Map(r.players.filter((p) => p.id && p.id !== d.user?.id).map((p) => [p.q, { id: p.id!, name: p.name! }]));
          if (!hits.size) return;
          fill(message, ...linkedMessage(fb.message, hits));
          fill(mentions, 
            h("span", { class: "faint" }, "Mentioned: "),
            ...[...hits.values()].flatMap((p, i) => [i ? ", " : "", playerLink(p.id, p.name), " ", h("a", { class: "faint", href: `#/chat?user=${encodeURIComponent(p.id)}` }, "chat")]),
          );
        })
        .catch(() => undefined);
  }

  const side = h(
    "aside",
    { class: "side" },
    h(
      "dl",
      { class: "props" },
      h("dt", null, "Status"),
      h("dd", null, status),
      h("dt", null, "From"),
      h("dd", null, from),
      h("dt", null, "Contact"),
      h("dd", null, fb.contact ?? h("span", { class: "faint" }, "none")),
      h("dt", null, "Same IP"),
      h("dd", null, d.sameIp ? h("a", { href: `#/feedback?sameIp=${encodeURIComponent(fb.id)}` }, plural(d.sameIp, "other report")) : h("span", { class: "faint" }, "no other reports")),
      ...(d.run
        ? [h("dt", null, "Run"), h("dd", null, mapLine(d.run.map, { track: d.run.track }), " ", h("span", { class: "t-run" }, fmtTime(d.run.time)), " ", badge(d.run.status, d.run.status === "verified" ? "ok" : "bad"))]
        : fb.run_id
          ? [h("dt", null, "Run"), h("dd", { class: "faint" }, "not found")]
          : []),
    ),
    h(
      "div",
      { class: "side-links" },
      d.report?.player ? link(`#/player/${encodeURIComponent(d.report.player.id)}`, `${d.report.player.name} (reported)`, "players") : null,
      d.user ? link(`#/player/${encodeURIComponent(d.user.id)}`, "Player", "players") : null,
      d.user ? link(`#/feedback?user=${encodeURIComponent(d.user.id)}`, "Their feedback", "feedback") : null,
      d.user ? link(`#/chat?user=${encodeURIComponent(d.user.id)}`, "Their chat", "chat") : null,
      fb.map ? link(`/?map=${encodeURIComponent(fb.map)}`, `Play ${fb.map}`, "play", true) : null,
      fb.run_id ? link(`/replay/${encodeURIComponent(fb.run_id)}`, "Replay", "play", true) : null,
      fb.run_id && may("runs.read") ? link(`#/runs?id=${encodeURIComponent(fb.run_id)}`, "The run in admin", "runs") : null,
    ),
    caseSlot,
    h("h3", null, "History"),
    d.history.length
      ? h(
          "ol",
          { class: "mod-list" },
          d.history.map((e) => {
            const [w, k] = actionWords(e.action);
            return h("li", null, h("div", null, h("span", { class: `act-word ${k}` }, w), " ", e.actor_id === "token" ? "admin token" : (e.actor_name ?? e.actor_id), h("span", { class: "faint", title: when(e.created_at) }, `, ${ago(e.created_at)}`)), detailSentence(e.action, e.details, e.room_id) ? h("div", { class: "faint" }, detailSentence(e.action, e.details, e.room_id)) : null);
          }),
        )
      : emptyLine("Nothing yet."),
  );
  // The thread: the player's replies, staff replies and staff comments in one timeline, the composer under it (Reply
  // to the player, or a staff comment). After "Reply and resolve", the next ticket waiting on staff opens.
  const playerName = d.recipient?.name ?? d.user?.name ?? fb.user_name ?? "Player";
  const items = (x: FeedbackDetail) => ticketItems(x.feedback, x.replies ?? [], { player: playerName, waitingSince: x.feedback.player_reply_at ?? null });
  const afterReply = (st?: string) => {
    // A sent reply can't be taken back, so this one offers no Undo: the list just moves on.
    if (st !== "resolved") return reload();
    if (o) o.done("Replied", "ok", "resolved");
    else onward();
  };
  const seen = async () => {
    if (await act(`/admin/feedback/${encodeURIComponent(fb.id)}`, { action: "seen" }, "Marked read")) (void refreshFeedbackBadge(), reload());
  };
  const th: ThreadData = t instanceof Error ? { case: null, cases: 0, user: fb.user_id, events: [], notes: [], staff: [] } : t;
  const tl = timeline("report", fb.id, th, {
    items: items(d),
    legacyNote: fb.admin_note ? { body: fb.admin_note, at: fb.updated_at } : null,
    empty: "No replies or comments yet.",
    reply: ticketReplyMode(d, afterReply),
  });
  const replyCount = (d.replies ?? []).length + th.events.filter((e) => e.kind === "comment").length;
  const threadCard = h(
    "section",
    { class: "card fb-thread-card" },
    h("h2", null, "Thread", replyCount ? h("small", null, String(replyCount)) : null, fb.player_reply_at ? h("button", { type: "button", class: "small ghost", title: "Seen: the player's reply needs no answer", onclick: () => void seen() }, glyph("check"), "Mark read") : null, help("One timeline: the player's report and replies, staff replies (the player reads these in their inbox) and staff comments (only staff see these). The box under it switches between the two: e writes a reply, c a comment.")),
    tl,
  );
  const main = h(
    "div",
    { class: "main-col" },
    pinSlot,
    application ? h("section", { class: "card" }, h("h2", null, "Application"), applicationAnswers(fb)) : [message, mentions],
    application ? vettingCard(d, reload) : null,
    fb.category === "report" ? reportCard(d.report) : null,
    threadCard,
    fb.screenshot ? h("section", { class: "card" }, h("h2", null, "Screenshot"), shot) : null,
    application ? null : h("section", { class: "card" }, h("h2", null, "Game info"), facts),
    errors.length
      ? h(
          "section",
          { class: "card" },
          h("h2", null, "Recent client errors", h("small", null, String(errors.length))),
          table(
            ["When", "Kind", "Message"],
            errors
              .slice()
              .reverse()
              .map((e) => h("tr", null, h("td", { class: "time" }, e.at ? when(e.at) : "—"), h("td", null, badge(e.kind ?? "?", e.kind === "console" ? "warn" : "bad")), h("td", { class: "msg" }, h("div", null, e.msg ?? ""), e.src ? h("div", { class: "raw" }, e.src) : null, e.stack ? h("details", null, h("summary", { class: "faint" }, "Stack"), h("pre", { class: "fb-pre" }, e.stack)) : null))),
          ),
        )
      : null,
    ctx && !application ? h("details", { class: "raw-json" }, h("summary", null, glyph("chevron"), "All of it"), h("dl", { class: "kv" }, CTX_KEYS.filter(([k]) => k in ctx && CTX_DEEP.has(k)).flatMap(([k, label]) => [h("dt", null, label), h("dd", null, ctxValue(k, ctx[k]))])), h("pre", { class: "fb-pre" }, JSON.stringify(ctx, null, 2))) : null,
  );
  const who = d.user ? playerLink(d.user.id, fb.user_name ?? d.user.name) : h("span", null, fb.user_name ?? "anonymous");
  const top = h(
    "div",
    { class: "wb-head" },
    o ? null : h("a", { href: "#/feedback", class: "back-link" }, glyph("back"), "Feedback"),
    h("div", { class: "wb-title" }, h(o ? "h2" : "h1", null, who), h("span", { class: "faint" }, fbCategory(fb.category, fb.message)), fb.map ? h("span", { class: "faint wr-map" }, fb.map) : null, h("span", { class: "faint", title: when(fb.created_at) }, ago(fb.created_at)), fb.status === "new" ? null : fbStatusBadge(fb.status)),
    h("div", { class: "tools" }, ...quick, o ? h("a", { class: "icon-btn", href: `#/feedback/${encodeURIComponent(fb.id)}`, title: "Open on its own page (o)", "aria-label": "Open on its own page" }, glyph("expand")) : idCell(fb.id)),
  );
  fill(root, top, h("div", { class: "wb-scroll" }, h("div", { class: "split ticket-split" }, main, side)), tl.form ? dock(tl.form) : null);
  root.classList.add("ticket");
  // Live: a player's reply (or a colleague's comment) lands in the thread while the ticket is open. A status someone
  // else changed draws it again, unless something is typed in the box.
  // A half-written reply kept from an earlier visit (thread.ts drafts) is not sent by a stray r: first it puts you in
  // the box, where you see it.
  let boxed = false;
  tl.box?.addEventListener("focus", () => (boxed = true));
  const check = () =>
    void get(false).then(([nd, nt]) => {
      if (gone || !root.isConnected) return;
      if (nd.feedback.status !== d.feedback.status && !working && !tl.box?.value.trim() && document.activeElement !== tl.box) return o ? o.again() : reroute();
      d = nd;
      if (!(nt instanceof Error)) (paintCase(nt), tl.update(nt, items(nd)));
      else tl.update(th, items(nd));
      if (!o || o.chosen) markSeen("report", fb.id);
    }, () => undefined);
  const unlive = onLive((_s, changed) => (changed.has("feedback") || changed.has("cases")) && check());
  // Shown from memory (asked for ahead): a colleague may have answered since.
  if (fromMemory) check();
  return {
    keys: {
      e: () => tl.focusMode("reply"),
      c: () => tl.focusMode("comment"),
      t: () => d.feedback.status === "new" && void setStatus("triaged"),
      x: () => d.feedback.status !== "resolved" && void setStatus("resolved"),
      r: () => (boxed && tl.box?.value.trim() ? tl.replyResolve() : tl.focusMode("reply")),
    },
    toBox: ["e", "c"],
    help: [
      ["e", "Write a reply to the player"],
      ["c", "Write a staff comment"],
      ["r", "Reply and resolve (with text in the box)"],
      ["x", "Resolve without a reply"],
      ["t", "Mark triaged"],
      ["Ctrl Enter", "Send what's in the box"],
      ["/", "Saved replies (in an empty reply box)"],
      ["Esc", "Leave the box"],
    ],
    href: `#/feedback/${encodeURIComponent(fb.id)}`,
    close: () => {
      gone = true;
      unlive();
      if (shotUrl) URL.revokeObjectURL(shotUrl);
    },
  };
}

/** A ticket on its own page (a link from Discord, the board or a profile). j / k: through the list this tab last showed. */
const feedbackDetail: View = async (root, _params, rest) => {
  const el = h("div", { class: "wb-item own" });
  const got = await ticketPane(el, rest[0]);
  fill(root, el);
  const go = (step: number) => {
    const order = loadOrder();
    const at = order.indexOf(rest[0]);
    const t = order[at + step];
    if (at >= 0 && t) location.hash = `#/feedback/${encodeURIComponent(t)}`;
    else toast(step > 0 ? "That was the last ticket in the list." : "That was the first ticket in the list.");
  };
  setKeys({ j: () => go(1), k: () => go(-1), ...got.keys }, [["j / k", "Next and previous ticket in the list"], ...(got.help ?? [])]);
  return got.close;
};

export const feedbackView: View = (root, params, rest) => (rest[0] ? feedbackDetail(root, params, rest) : feedbackList(root, params, rest));

// --- Announcements (the players' inbox; apps/api src/inbox.ts)

interface BroadcastRow {
  id: string;
  category: string;
  subject: string;
  body: string;
  audience: "all" | "active";
  active_days: number | null;
  audience_est: number;
  created_by: string;
  created_by_name: string | null;
  created_at: number;
  expires_at: number;
  delivered: number;
  read: number;
}

export const announceView: View = async (root) => {
  const d = await api<{ broadcasts: BroadcastRow[]; audiences: { all: number; active: number; activeDays: number }; now: number }>("/admin/broadcasts");
  const subject = h("input", { type: "text", maxlength: "120", placeholder: "New maps are live", required: true });
  const body = h("textarea", { maxlength: "2000", placeholder: "What players read. Plain text; line breaks are kept.", style: "min-height:7rem" });
  const category = h("select", null, MSG_CATEGORIES.map(([v, l]) => h("option", { value: v }, l)));
  const audience = h("select", null, h("option", { value: "all" }, `Everyone (${n(d.audiences.all)})`), h("option", { value: "active" }, "Players who ran recently"), h("option", { value: "one" }, "One player"));
  const activeDays = h("input", { type: "number", min: "1", max: "365", value: String(d.audiences.activeDays) });
  const userId = h("input", { type: "text", placeholder: "player id" });
  const days = h("input", { type: "number", min: "1", max: "365", value: "30" });
  const est = h("span", { class: "faint" });
  const activeWrap = h("label", null, "Ran in the last N days", activeDays);
  const userWrap = h("label", null, "Player id", userId);
  const daysWrap = h("label", { title: "Players who first open their inbox after this don't get it" }, "Deliver for (days)", days);
  const sync = async () => {
    const a = audience.value;
    activeWrap.hidden = a !== "active";
    userWrap.hidden = a !== "one";
    daysWrap.hidden = a === "one";
    est.textContent = "";
    if (a === "one") return;
    try {
      const r = await api<{ recipients: number }>("/admin/broadcasts", { action: "preview", audience: a, activeDays: Number(activeDays.value) });
      est.textContent = `About ${plural(r.recipients, "player")} would get it.`;
    } catch (e) {
      est.textContent = String((e as Error).message);
    }
  };
  audience.onchange = () => void sync();
  activeDays.onchange = () => void sync();
  const send = async (e: Event) => {
    e.preventDefault();
    if (!subject.value.trim() || !body.value.trim()) return toast("A subject and a message, please.", true);
    if (audience.value === "one") {
      if (!userId.value.trim()) return toast("Enter the player's id.", true);
      if (await act("/admin/messages", { user: userId.value.trim(), subject: subject.value, body: body.value, category: category.value }, "Message sent")) reroute();
      return;
    }
    const who = audience.value === "all" ? "every player" : `players who ran in the last ${activeDays.value} days`;
    const ok = await ask({ title: "Send this announcement?", text: `"${subject.value.trim()}" to ${who}. You can stop it later, not edit it.`, confirm: "Send" });
    if (ok && (await act("/admin/broadcasts", { action: "send", subject: subject.value, body: body.value, category: category.value, audience: audience.value, activeDays: Number(activeDays.value), days: Number(days.value) }, "Announcement sent"))) reroute();
  };
  const stop = async (b: BroadcastRow) => {
    const v = await ask({ title: `Stop "${b.subject}"?`, text: "Nobody else gets it. Players who have it keep it unless you remove it too.", fields: [{ name: "remove", label: `Also remove the ${b.delivered} delivered`, kind: "check" }], confirm: "Stop", danger: true });
    if (v && (await act("/admin/broadcasts", { action: "stop", id: b.id, remove: !!v.remove }, "Stopped"))) reroute();
  };
  const pct = (a: number, b: number) => (b ? ` (${Math.round((a / b) * 100)}%)` : "");
  fill(root, 
    h(
      "section",
      { class: "card compose" },
      h("h2", null, "Write"),
      h(
        "form",
        { class: "fb-note", onsubmit: send },
        h("div", { class: "filters" }, h("label", null, "Audience", audience), activeWrap, userWrap, h("label", null, "Category", category), daysWrap),
        h("label", { class: "field" }, "Subject", subject),
        h("label", { class: "field" }, "Message", body),
        h("div", { class: "actions" }, est, h("span", { style: "flex:1" }), h("button", { type: "submit", class: "primary" }, "Send")),
      ),
    ),
    h(
      "section",
      { class: "card" },
      h(
        "h2",
        null,
        "Sent",
        help("An announcement is stored once. Each player's copy is made the next time their game opens a menu, so Delivered counts players who came back since and Read those who opened it. Players who join later don't get it, and nobody gets it after its delivery window."),
      ),
      table(
        ["When", "Subject", "Category", "Audience", ["Eligible", "num"], ["Delivered", "num"], ["Read", "num"], "Delivering", "By", ""],
        d.broadcasts.map((b) => {
          const live = b.expires_at > d.now;
          return h(
            "tr",
            null,
            h("td", { class: "time", title: when(b.created_at) }, ago(b.created_at)),
            h("td", { class: "msg" }, h("b", null, b.subject), h("div", { class: "raw" }, b.body.length > 160 ? `${b.body.slice(0, 160)}…` : b.body)),
            h("td", null, MSG_CATEGORIES.find(([v]) => v === b.category)?.[1] ?? b.category),
            h("td", { class: "nowrap" }, b.audience === "all" ? "everyone" : `ran in ${b.active_days} days`),
            h("td", { class: "num" }, n(b.audience_est)),
            h("td", { class: "num" }, n(b.delivered), h("span", { class: "faint" }, pct(b.delivered, b.audience_est))),
            h("td", { class: "num" }, n(b.read), h("span", { class: "faint" }, pct(b.read, b.delivered))),
            h("td", { class: "nowrap", title: when(b.expires_at) }, live ? badge(`${Math.ceil((b.expires_at - d.now) / 86_400_000)} days left`, "ok") : badge("ended")),
            h("td", { class: "nowrap" }, b.created_by === "token" ? h("span", { class: "faint" }, "token") : playerLink(b.created_by, b.created_by_name)),
            h("td", { class: "acts" }, live || b.delivered ? h("button", { class: "small", onclick: () => void stop(b) }, "Stop…") : null),
          );
        }),
        "Nothing sent yet.",
      ),
    ),
  );
  void sync();
};
