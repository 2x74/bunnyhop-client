// Medal goals (v0.1.2): achievements for collecting map medals (medals.ts), and what the server counts for them. What
// they unlock is medal-items.ts. Ids are stable forever: players hold them, items point at them.
//
// A medal counts for its own colour and every colour below it (a Gold is a Silver and a Bronze too), so a better medal
// never costs progress. One for each map and style, in the styles that count for achievements (styles.ts
// earnsProgression), on the maps' current boards, as the profile counts them.
//
// The share of players who had it when the goals were made (2026-12-30, Normal alone, of about 19,900 with a finish) is
// beside each; the ring, which sets the XP, follows it.

import { MEDAL_IDS, MEDAL_LOOK, medalRank, type Medal } from "./medals";
import { earnsProgression } from "./styles";
import type { AchievementDef, Ring } from "./progression";

/** How many medals a player holds of each colour or better. */
export type MedalsHeld = Readonly<Record<Medal, number>>;

/** From a player's rows on current boards (player_medals): `medal` is 1 Bronze .. 4 Diamond, 0 none. */
export function medalsHeld(rows: readonly { style: string; medal: number }[]): MedalsHeld {
  const own = rows.filter((r) => earnsProgression(r.style)).map((r) => r.medal);
  return Object.fromEntries(MEDAL_IDS.map((m) => [m, own.filter((n) => n >= medalRank(m)).length])) as Record<Medal, number>;
}

/** The first step of a colour is the colour itself; "medal" is any of them. */
export interface MedalGoal { medal: Medal; n: number; name: string; ring: Ring; title?: true }

export const MEDAL_GOALS: readonly MedalGoal[] = [
  { medal: "bronze", n: 1, name: "First Carrot", ring: 0 }, // 7,614
  { medal: "bronze", n: 25, name: "Carrot Farmer", ring: 1, title: true }, // 172
  { medal: "bronze", n: 100, name: "Bronze Age", ring: 2 }, // 53
  { medal: "bronze", n: 250, name: "Root Cellar", ring: 3 }, // 13
  { medal: "silver", n: 1, name: "Silver Lining", ring: 0 }, // 2,663
  { medal: "silver", n: 50, name: "Silver Service", ring: 2 }, // 53
  { medal: "silver", n: 100, name: "Sterling", ring: 3, title: true }, // 24
  { medal: "gold", n: 1, name: "Struck Gold", ring: 1 }, // 496
  { medal: "gold", n: 24, name: "24 Carrot", ring: 2, title: true }, // 36
  { medal: "gold", n: 100, name: "The Vault", ring: 3 }, // 7
  { medal: "diamond", n: 1, name: "In the Rough", ring: 2 }, // 89
  { medal: "diamond", n: 5, name: "Shine", ring: 3 }, // 32
  { medal: "diamond", n: 10, name: "Diamond Hands", ring: 3, title: true }, // 22
  { medal: "diamond", n: 20, name: "Iced Out", ring: 3 }, // 16
  { medal: "diamond", n: 50, name: "Flawless", ring: 3, title: true }, // 6
];

/** medal_25, silver_50, gold_24, diamond_10. */
export const medalGoalId = (g: Pick<MedalGoal, "medal" | "n">): string => `${g.medal === "bronze" ? "medal" : g.medal}_${g.n}`;

/** "a medal", "25 medals", "a Silver medal or better", "10 Diamond medals". */
function what(g: MedalGoal): string {
  const colour = g.medal === "bronze" ? "" : `${MEDAL_LOOK[g.medal].label} `;
  return `${g.n === 1 ? "a" : g.n} ${colour}medal${g.n === 1 ? "" : "s"}${g.medal === "silver" || g.medal === "gold" ? " or better" : ""}`;
}

export const MEDAL_SET: readonly AchievementDef[] = MEDAL_GOALS.map((g) => ({
  id: medalGoalId(g),
  name: g.name,
  desc: `Earn ${what(g)} in ${g.n === 1 ? "an unassisted style" : "unassisted styles"}`,
  goal: `Earn ${what(g)}`,
  group: "medals",
  icon: `carrot_${g.medal}`,
  ring: g.ring,
  ...(g.title ? { title: g.name } : {}),
  progress: (s) => [Math.min(s.medals?.[g.medal] ?? 0, g.n), g.n],
}));

/** What one more medal of a colour takes: how many Bronze or better there were for each on 2026-12-30. */
const EFFORT: Readonly<Record<Medal, number>> = { bronze: 1, silver: 2.4, gold: 8, diamond: 31 };

/**
 * The goal a player is closest to, by what the missing medals take, among the next step of each colour. `progress`: their
 * own profile's ([have, goal] of every goal they don't have yet). Null: none left.
 */
export function nearestMedalGoal(progress: Readonly<Record<string, readonly [number, number]>>): { id: string; left: number; what: string } | null {
  const next = MEDAL_IDS.flatMap((m) => {
    const g = MEDAL_GOALS.find((x) => x.medal === m && progress[medalGoalId(x)]);
    return g ? [{ g, left: Math.max(1, g.n - progress[medalGoalId(g)]![0]) }] : [];
  });
  if (!next.length) return null;
  const { g, left } = next.reduce((a, b) => (b.left * EFFORT[b.g.medal] < a.left * EFFORT[a.g.medal] ? b : a));
  const colour = g.medal === "bronze" ? "" : `${MEDAL_LOOK[g.medal].label} `;
  const words = `${g.n === 1 ? "A" : `${left} more`} ${colour}medal${left === 1 ? "" : "s"}${g.medal === "silver" || g.medal === "gold" ? " or better" : ""}`;
  return { id: medalGoalId(g), left, what: g.medal === "bronze" && g.n === 1 ? `${words} in an unassisted style` : words };
}

const IDS = new Set(MEDAL_SET.map((a) => a.id));
export const isMedalGoal = (id: string): boolean => IDS.has(id);
