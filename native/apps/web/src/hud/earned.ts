// What the last verified run earned beside its place, points and XP, as rows for the pause menu's "Last run": the overall
// place with the way to the next rank title, the title, the level, achievements and items (hud/earned-plan.ts). During play
// each is a small popup instead (hud/pops.ts); this list has all of it, told or not.

import "./earned.css";
import { api } from "../api";
import { sfx } from "../audio";
import type { CosmeticDef } from "../progression";
import type { LiveEmblem } from "../notify/item3d";
import type { StandingChange } from "../overall";
import { badgeToken } from "../ui/badges";
import { isLoadoutSlot, loadoutSwatch } from "../ui/loadout-ui";
import { h } from "../ui/dom";
import { equipNow } from "../equip-now";
import { cosmeticList, itemKind } from "../ui/unlocks";
import { rareText, type AchievementBeat, type Beat, type ItemBeat, type LevelBeat } from "./earned-plan";
import { lastRunReel } from "./reel";

const num = (n: number) => n.toLocaleString("en-US");
const place = (n: number) => `#${num(n)}`;
const ORDER: Record<Beat["kind"], number> = { title: 0, overall: 1, level: 2, achievement: 3, item: 4 };

let last: { run: string; beats: Beat[] } = { run: "", beats: [] };
/** What the run `run` earned; its standing comes a moment later (`more`). */
export function noteEarned(run: string, beats: readonly Beat[], more = false): void {
  if (!more) last = { run, beats: [...beats] };
  else if (last.run === run) last.beats = [...beats, ...last.beats];
}

// ---------------------------------------------------------------------------------------------
// The rows

function rowOf(b: Beat): HTMLElement {
  if (b.kind === "title") return titleRow(b.change);
  if (b.kind === "overall") return overallRow(b.change);
  if (b.kind === "level") return levelRow(b);
  return b.kind === "achievement" ? achievementRow(b) : itemRow(b);
}

const line = (mark: Node | null, name: string, sub: string | null, end: Node | null = null) => h("div.er-row", null, h("span.er-mark", null, mark), h("div.er-text", null, h("b", null, name), sub ? h("span", null, sub) : null), end);

function wayOf(p: { text: string }, from: string, fraction: number): HTMLElement {
  const ball = h("span.er-run", { "aria-hidden": "true", style: `transform:translateX(${fraction * 100}%)` }, h("span.er-lift", null, h("i.er-ball")));
  const fill = h("i.er-fill", { style: `transform:scaleX(${fraction})` });
  return h("div.er-way", null, h("div.er-bar", { "aria-hidden": "true" }, h("span.er-track", null, fill), ball), h("div.er-ends", null, h("span", null, from), h("span", null, p.text)));
}

function overallRow(c: StandingChange): HTMLElement {
  const p = c.places!;
  const up = p.from === null ? 0 : p.from - p.to;
  const sub = p.from === null ? "Your first place overall" : `Up ${num(up)} ${up === 1 ? "place" : "places"} overall`;
  const way = c.progress ? wayOf(c.progress, c.group.name, c.progress.fraction) : null;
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

/** The item: its model over its flat swatch, which shows until the model is there (or stays, without one). */
export function itemMark(c: CosmeticDef, model: LiveEmblem | null = null): HTMLElement {
  const flat = h("span.er-flat", { "aria-hidden": "true" }, isLoadoutSlot(c.slot) ? loadoutSwatch(c, c.slot) : h("span.pf-sw.pf-sw-dot", { style: `--sw:${c.color ?? "var(--amber)"}` }));
  const mark = h("span.er-item", null, flat, model?.el ?? null);
  if (model && model.el.dataset.state !== "off") mark.classList.add("has-model");
  return mark;
}

function itemRow(b: ItemBeat): HTMLElement {
  const [c, ...more] = b.items;
  const end = api.available() ? h("span.er-equip", { role: "status" }, h("button.btn.small", { type: "button", onclick: () => void wear(c, (text, ok) => ((end!.textContent = text), end!.classList.toggle("done", ok))) }, "Equip")) : null;
  const r = line(itemMark(c), c.name, [itemKind(c), b.why && `for ${b.why}`].filter(Boolean).join(" "), end);
  if (more.length) r.querySelector(".er-text")!.append(h("span", null, `Also ${cosmeticList(more, 1)}`));
  r.classList.add("er-unlock");
  return r;
}

/** Puts an item on and has `say` tell how it went. */
export async function wear(c: CosmeticDef, say: (text: string, done: boolean) => void): Promise<void> {
  sfx("ui_confirm");
  say("Equipped", true);
  if (await equipNow(c)) return;
  sfx("ui_error");
  say("Couldn't equip it", false);
}

/** Everything the last verified run earned; null when it earned nothing. */
export function lastRunEarned(): HTMLElement | null {
  const reel = lastRunReel();
  if (!reel && !last.beats.length) return null;
  const beats = [...last.beats].sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  return h("div.ec-earned.earned-still", null, reel, ...beats.map(rowOf));
}
