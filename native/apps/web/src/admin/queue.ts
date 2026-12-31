// Queue: the home page. Everything waiting on staff in one list (bench.ts), by kind: anticheat cases, tickets waiting on
// staff (new, or the player wrote back), flagged names, moderators' term suggestions, runs that failed to verify and
// stage zones Contributors sent (zones.review). Each opens beside the list, complete, and is dealt with right there; the
// next one is open by then. Only the kinds the viewer may act on (GET /admin/queue decides). The scan for flagged names
// is slow, so it is asked for on its own (?part=) and its group joins when it comes. When the last item clears, the hop
// arc lands on "Nothing is waiting".

import { act, ago, api, ask, fill, once, glyph, h, kv, may, n, playerLink, plural, poll, prefetch, swr, timeCell, undoCall, ahead, type Child, type View } from "./core";
import { hopArc } from "./ui";
import { ageEl, bench, dock, type Bench, type Group, type Item, type Opened, type WayBack } from "./bench";
import { setQueueBadge } from "./badges";
import { caseDesk, caseRow } from "./cases";
import { aheadTicket, ticketPane, ticketRow } from "./inbox";
import { chatLines, listSection, runRows, standing, type PlayerDetail } from "./context";
import { recentReasons } from "./dialogs";
import { zoneCard, type Proposal } from "./zones";
import type { Tone } from "./motion";
import { unread } from "./seen";
import { onLive } from "./watch";

interface CaseItem { user_id: string; name: string; score: number; runs: number; blatant: number; since: number; map: string; run: string; headline: string | null }
interface TicketItem { id: string; user_id: string | null; user_name: string | null; category: string; message: string; map: string | null; status: string; created_at: number; player_reply_at: number | null }
interface NameItem { id: string; name: string; problem: string }
interface TermItem { term: string; whole: boolean; by: string | null; byName: string | null; at: number; reason: string | null }
interface ErrorItem { id: string; user_id: string; user_name: string; map: string; style: string; track: number; reason: string | null; attempts: number; created_at: number }
interface ZoneItem { id: number; map: string; author_id: string; author_name: string | null; stage_count: number; note: string | null; created_at: number }
export interface QueueData {
  cases?: { total: number; items: CaseItem[] };
  tickets?: { total: number; items: TicketItem[] };
  names?: { total: number; items: NameItem[] };
  suggestions?: { total: number; items: TermItem[] };
  errors?: { total: number; items: ErrorItem[] };
  zones?: { total: number; items: ZoneItem[] };
}
export type Kind = keyof QueueData;

const PROBLEM: Record<string, string> = { blocked: "Uses a blocked word", reserved: "A reserved name" };
const MAIN = "/admin/queue?part=main";
const NAMES = "/admin/queue?part=names";

/** Failed runs of one player on one map for one reason are one item: they are looked at and sent back together. */
export function groupErrors(items: ErrorItem[]): { key: string; runs: ErrorItem[] }[] {
  const by = new Map<string, ErrorItem[]>();
  for (const r of items) {
    const k = `e:${r.user_id}|${r.map}|${r.reason ?? ""}`;
    const g = by.get(k);
    if (g) g.push(r);
    else by.set(k, [r]);
  }
  return [...by].map(([key, runs]) => ({ key, runs }));
}

/**
 * What still counts: the server's totals less what was dealt with here and is still in its (older) answer. `weight`: how
 * many of a kind an item stands for (a group of failed runs).
 */
export function remaining(data: QueueData, settled: ReadonlyMap<string, number>, keys: Record<Kind, { key: string; weight: number }[]>): Record<Kind, number> {
  const out = {} as Record<Kind, number>;
  for (const k of Object.keys(keys) as Kind[]) out[k] = Math.max(0, (data[k]?.total ?? 0) - keys[k].reduce((sum, x) => sum + (settled.has(x.key) ? x.weight : 0), 0));
  return out;
}

export const queueView: View = async (root, params) => {
  let data: QueueData = {};
  /** Dealt with here, and when: an answer asked for before that (or just after) doesn't bring it back. */
  const settled = new Map<string, number>();
  let b!: Bench;
  let hadItems = false;
  const sub = h("span", { class: "sub" });

  const desk = caseDesk({ review: "open", settle: (uid, word, tone) => settle(`c:${uid}`, word, tone), changed: () => void tick().catch(() => undefined) });

  const keysOf = (): Record<Kind, { key: string; weight: number }[]> => ({
    cases: (data.cases?.items ?? []).map((c) => ({ key: `c:${c.user_id}`, weight: 1 })),
    tickets: (data.tickets?.items ?? []).map((t) => ({ key: `t:${t.id}`, weight: 1 })),
    names: (data.names?.items ?? []).map((x) => ({ key: `n:${x.id}`, weight: 1 })),
    suggestions: (data.suggestions?.items ?? []).map((x) => ({ key: `s:${x.term}`, weight: 1 })),
    errors: groupErrors(data.errors?.items ?? []).map((g) => ({ key: g.key, weight: g.runs.length })),
    zones: (data.zones?.items ?? []).map((z) => ({ key: `z:${z.id}`, weight: 1 })),
  });
  const paintSub = (left: Record<Kind, number>) => {
    const all = Object.values(left).reduce((a, x) => a + x, 0);
    sub.textContent = all ? `${n(all)} waiting` : "";
    setQueueBadge(all);
  };

  const plain = (who: string, what: string, foot: string | null, at: number | null) =>
    h("div", null, h("span", { class: "wr-main" }, h("span", { class: "wr-top" }, h("b", null, who)), h("span", { class: "wr-what" }, what), foot ? h("span", { class: "wr-foot faint" }, foot) : null), at ? ageEl(at) : null);

  const items = (): Item[] => {
    const out: Item[] = [];
    const add = (group: Kind, key: string, sig: unknown, row: () => HTMLElement) => void (settled.has(key) || out.push({ key, group, sig: JSON.stringify(sig), row }));
    for (const c of data.cases?.items ?? []) add("cases", `c:${c.user_id}`, c, () => caseRow({ score: c.score, name: c.name, what: c.headline ?? plural(c.runs, "flagged run"), since: c.since, runs: c.runs, states: [c.blatant ? h("span", { class: "cr-state bad" }, "blatant") : null] }));
    for (const t of data.tickets?.items ?? []) {
      const at = t.player_reply_at ?? t.created_at;
      const isNew = unread("report", t.id, at);
      add("tickets", `t:${t.id}`, [t, isNew], () => ticketRow({ ...t, at, state: t.player_reply_at ? ["Player replied", "warn"] : null, unread: isNew }));
    }
    for (const x of data.names?.items ?? []) add("names", `n:${x.id}`, x, () => plain(x.name, PROBLEM[x.problem] ?? x.problem, null, null));
    for (const x of data.suggestions?.items ?? []) add("suggestions", `s:${x.term}`, x, () => plain(x.term, `From ${x.byName ?? "a moderator"}${x.reason ? `: ${x.reason}` : ""}`, null, x.at));
    for (const g of groupErrors(data.errors?.items ?? [])) add("errors", g.key, g.runs.map((r) => [r.id, r.attempts]), () => plain(g.runs[0].user_name, `${g.runs[0].map}: ${g.runs[0].reason ?? "verifier error"}`, g.runs.length > 1 ? plural(g.runs.length, "run") : null, Math.min(...g.runs.map((r) => r.created_at))));
    for (const z of data.zones?.items ?? []) add("zones", `z:${z.id}`, z, () => plain(z.map, `${plural(z.stage_count, "stage")} from ${z.author_name ?? z.author_id}`, z.note, z.created_at));
    return out;
  };
  const paint = () => {
    const left = remaining(data, settled, keysOf());
    const groups: Group[] = [
      { id: "cases", title: "Anticheat cases", count: left.cases, href: "#/suspicious" },
      { id: "tickets", title: "Tickets", count: left.tickets, href: "#/feedback?reply=awaiting" },
      { id: "names", title: "Flagged names", count: left.names, href: "#/names" },
      { id: "suggestions", title: "Term suggestions", count: left.suggestions },
      { id: "errors", title: "Runs that failed to verify", count: left.errors, href: "#/runs?status=error" },
      { id: "zones", title: "Stage zones", count: left.zones, href: "#/zones" },
    ];
    const list = items();
    hadItems ||= list.length > 0;
    b.set(list, groups);
    paintSub(left);
  };

  /** Dealt with: the row leaves with its word, the next one opens, the numbers follow. Returns the way back. */
  const settle = (key: string, word: string, tone: Tone): WayBack => {
    settled.set(key, Date.now());
    const back = b.settle(key, word, tone);
    paint();
    return (open) => {
      settled.delete(key);
      back(open);
      // The server may have dropped it from its answer meanwhile.
      void tick().catch(() => undefined);
    };
  };

  // --- the small kinds: a few facts, and the buttons in the dock
  const small = (pane: HTMLElement, title: Child, sub2: Child, body: Child[], acts: Child[]) => fill(pane, h("div", { class: "wb-head" }, h("div", { class: "wb-title" }, h("h2", null, title), h("span", { class: "faint" }, sub2))), h("div", { class: "wb-scroll" }, h("div", { class: "small-item" }, body)), acts.some(Boolean) ? dock(...acts) : null);
  const key = (k: string) => h("kbd", { class: "act-key", "aria-hidden": "true" }, k);

  const openName = (x: NameItem, pane: HTMLElement): Opened => {
    const rename = once(async () => (await act("/admin/names", { action: "rename", user: x.id, reason: "flagged name" }, `Renamed ${x.name}`)) && settle(`n:${x.id}`, "Renamed", "ink"));
    // The player sees it and there is no Undo, and r means "reply" one row up: the key asks first.
    const askRename = async () => (await ask({ title: `Rename ${x.name} to the default name?`, text: "They see the new name at once. They can pick another one themselves.", confirm: "Rename" })) && rename();
    const facts = h("div", { class: "ctx-grid" }, h("div", { class: "sk-block sm" }));
    small(pane, playerLink(x.id, x.name), PROBLEM[x.problem] ?? x.problem, [facts], [may("names.rename") ? h("button", { type: "button", class: "primary", onclick: () => void rename() }, "Rename to default", key("r")) : null, h("a", { class: "btn", href: `#/names` }, "Blocked words")]);
    void ahead<PlayerDetail>(`/admin/players/${encodeURIComponent(x.id)}?lite=1`).then(
      (d) => fill(facts, h("p", { class: "small-lead" }, standing(d)), listSection("Runs", runRows(d.runs), "No runs."), listSection("Chat", chatLines(d.chat, 8), "No chat.")),
      () => facts.remove(),
    );
    return { href: `#/player/${encodeURIComponent(x.id)}`, keys: { r: () => may("names.rename") && void askRename() }, help: may("names.rename") ? [["r", "Rename to the default name"]] : [] };
  };
  const openTerm = (x: TermItem, pane: HTMLElement): Opened => {
    const id = `s:${x.term}`;
    const block = once(async () => {
      let back: WayBack | null = null;
      if (await act("/admin/names", { action: "block-term", term: x.term, whole: x.whole }, `Blocked "${x.term}"`, { run: async () => (await undoCall("/admin/names", { action: "unblock-term", term: x.term }, `Unblocked "${x.term}"`)) && back?.(true) })) back = settle(id, "Blocked", "warn");
    });
    const dismiss = once(async () => (await act("/admin/names", { action: "dismiss-term", term: x.term }, `Turned down "${x.term}"`)) && settle(id, "Dismissed", "ink"));
    const mine = may("names.terms");
    small(pane, h("span", { class: "mono" }, x.term), `Suggested ${ago(x.at)}`, [
      kv([["From", x.by ? playerLink(x.by, x.byName) : (x.byName ?? "a moderator")], ["Matches", x.whole ? "The whole word only" : "Anywhere in a word"], ["Why", x.reason]]),
      mine ? null : h("p", { class: "faint" }, "An admin decides."),
    ], mine ? [h("button", { type: "button", class: "primary", onclick: () => void block() }, "Block it", key("b")), h("button", { type: "button", onclick: () => void dismiss() }, "Dismiss", key("x"))] : []);
    return { keys: mine ? { b: () => void block(), x: () => void dismiss() } : {}, help: mine ? [["b", "Block the term"], ["x", "Dismiss it"]] : [] };
  };
  const openErrors = (id: string, runs: ErrorItem[], pane: HTMLElement): Opened => {
    const r = runs[0];
    const again = once(async () => {
      const ids = runs.map((x) => x.id);
      for (let i = 0; i < ids.length; i += 100) if (!(await act("/admin/runs", { action: "reverify", ids: ids.slice(i, i + 100) }, i + 100 >= ids.length ? `${plural(ids.length, "run")} back in the verify queue` : ""))) return;
      settle(id, "Queued", "ink");
    });
    small(pane, playerLink(r.user_id, r.user_name), `${r.map}, ${plural(runs.length, "run")}`, [
      h("p", { class: "small-lead err-text" }, r.reason ?? "verifier error"),
      h("div", { class: "tablewrap" }, h("table", { class: "cards" }, h("thead", null, h("tr", null, ["Sent", "Style", "Tries", ""].map((t) => h("th", null, t)))), h("tbody", null, runs.map((x) => h("tr", null, timeCell(x.created_at), h("td", null, x.style, x.track ? ` bonus ${x.track}` : ""), h("td", { class: "num" }, String(x.attempts)), h("td", null, h("a", { href: `#/runs?id=${encodeURIComponent(x.id)}` }, "Run"))))))),
    ], [h("button", { type: "button", class: "primary", onclick: () => void again() }, glyph("refresh"), runs.length > 1 ? `Re-verify ${runs.length}` : "Re-verify", key("v"))]);
    return { href: `#/runs?status=error&user=${encodeURIComponent(r.user_id)}`, keys: { v: () => void again() }, help: [["v", "Verify again"]] };
  };
  const openZone = async (z: ZoneItem, pane: HTMLElement): Promise<Opened> => {
    const { proposals } = await ahead<{ proposals: Proposal[] }>("/admin/zones");
    const p = proposals.find((x) => x.id === z.id);
    fill(pane, h("div", { class: "wb-scroll" }, p ? zoneCard(p, (word) => settle(`z:${z.id}`, word, word === "Approved" ? "ok" : "ink")) : h("p", { class: "faint" }, "Someone has decided this one.")));
    return { href: "#/zones" };
  };

  const calm = () => h("div", { class: `calm-state${hadItems ? " land" : ""}` }, hopArc({ size: 120, cls: hadItems ? "" : "still" }), h("p", null, "Nothing is waiting."));
  b = bench({
    label: "Waiting on staff",
    back: "Queue",
    hash: () => "#/queue",
    empty: calm,
    ahead: (id) => {
      const v = id.slice(2);
      if (id[0] === "c") desk.ahead(v);
      else if (id[0] === "t") aheadTicket(v);
      else if (id[0] === "n") prefetch(`/admin/players/${encodeURIComponent(v)}?lite=1`);
      else if (id[0] === "z") prefetch("/admin/zones");
    },
    open: (id, pane, chosen) => {
      const v = id.slice(2);
      if (id[0] === "c") return desk.open(v, pane, { chosen });
      if (id[0] === "t")
        return ticketPane(pane, v, { chosen, done: (word, tone) => settle(id, word, tone), changed: () => void tick().catch(() => undefined), again: () => b.again() });
      const name = data.names?.items.find((x) => x.id === v);
      if (id[0] === "n" && name) return openName(name, pane);
      const term = data.suggestions?.items.find((x) => x.term === v);
      if (id[0] === "s" && term) return openTerm(term, pane);
      const errs = groupErrors(data.errors?.items ?? []).find((g) => g.key === id);
      if (errs) return openErrors(id, errs.runs, pane);
      const z = data.zones?.items.find((x) => String(x.id) === v);
      if (id[0] === "z" && z) return openZone(z, pane);
      fill(pane, h("div", { class: "wb-scroll" }, h("p", { class: "faint" }, "This one is dealt with.")));
      return {};
    },
  });
  fill(root, h("div", { class: "view-bar" }, sub), h("datalist", { id: "case-reasons" }, recentReasons().map((x) => h("option", { value: x }))), b.el);

  /** An answer lands. `asked`: when it was asked for; what was settled well before that, the server knows about. */
  const take = (next: QueueData, asked: number) => {
    for (const [k, at] of settled) if (asked > at + 5000) settled.delete(k);
    // A case that is new here or says something else (another run was flagged): what the desk kept of it is old.
    const was = new Map((data.cases?.items ?? []).map((c) => [c.user_id, JSON.stringify(c)]));
    for (const c of next.cases?.items ?? []) if (was.get(c.user_id) !== JSON.stringify(c)) desk.outdated(c.user_id);
    data = { ...data, ...next };
    paint();
  };
  const names = () => {
    const asked = Date.now();
    // Only the names from this answer (an API without ?part= sends every kind).
    return swr<QueueData>(NAMES, (r) => b.el.isConnected && take({ names: r.names }, asked)).then((r) => b.el.isConnected && take({ names: r.names }, asked));
  };
  const asked = Date.now();
  const { names: _late, ...first } = await swr<QueueData>(MAIN, ({ names: _n, ...r }) => root.isConnected && take(r, asked));
  take(first, asked);
  b.start(params.get("at"));
  let nameless = true;
  void names().then(() => (nameless = false), () => undefined);

  // Fresh when the live stamp moves (watch.ts), and once a minute for the kinds it doesn't watch (suggestions, verify
  // errors). Rows are patched in place, so what is open, typed or focused stays.
  let ticks = 0;
  async function tick(): Promise<void> {
    const at = Date.now();
    const { names: _n, ...r } = await api<QueueData>(MAIN);
    if (!b.el.isConnected) return;
    take(r, at);
    // The names change slowly (the server keeps its scan for an hour).
    if (nameless || ++ticks % 10 === 0) await names().then(() => (nameless = false), () => undefined);
  }
  const stop = poll(tick, 60_000);
  const unlive = onLive((_s, _c, initial) => !initial && void tick().catch(() => undefined));
  return () => (stop(), unlive(), b.dispose());
};
