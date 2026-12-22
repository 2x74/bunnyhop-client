// Under Next up on your own page (ui/profile.ts): what the next level and the next rank title need (next-steps.ts).

import "./next-steps.css";
import type { Profile } from "../api";
import { nextLevel, nextRank, nextRankText } from "../next-steps";
import { bar } from "./achievements";
import { h } from "./dom";
import { cosmeticList } from "./unlocks";

/** The two rows; null when neither is known. */
export function nextStepsList(p: Pick<Profile, "level" | "rank">): HTMLElement | null {
  const level = nextLevel(p.level);
  const rank = nextRank(p.rank);
  const row = (name: string, text: string, f: number | null, color?: string) => h("div.ach-step", color ? { style: `--c:${color}` } : null, h("b", null, name), h("span", null, text), f === null ? null : bar(f));
  const rows = [
    level ? row(`Level ${level.level}`, `${level.left.toLocaleString("en-US")} XP to go${level.unlocks.length ? `, unlocks ${cosmeticList(level.unlocks, 2)}` : ""}`, level.fraction) : null,
    rank ? row(rank.group.name, nextRankText(rank, p.rank), null, rank.group.color) : null,
  ].filter((x) => x !== null);
  return rows.length ? h("div.ach-next", null, ...rows) : null;
}
