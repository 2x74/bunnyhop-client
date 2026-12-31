// The achievements as a player reads them (ui/achievements.ts): steps of the same thing folded into one line ("Clear 10,
// 25, 50 ... maps"), the lines in groups. Every achievement in the catalogue is on exactly one line
// (test/achievement-lines.test.ts); a new one that nobody placed here gets its own line at the end of its group.
// DOM-free.

import { achievement, ACHIEVEMENTS, isSecret, type AchievementDef, type AchievementGroup } from "./progression";

/** Steps in the order they're earned; one id = a line of its own. */
type LineIds = readonly string[];

const n = (prefix: string, ...steps: (number | string)[]) => steps.map((s) => `${prefix}_${s}`);

export const ACHIEVEMENT_GROUPS: { id: string; label: string; lines: LineIds[] }[] = [
  { id: "start", label: "First steps", lines: [["first_finish"], n("improve", 1, 25), ["cut_25"], ["country_flag"], ["discord_link"], ["discord_member"]] },
  { id: "maps", label: "Maps", lines: [n("maps", 2, 5, 10, 25, 50, 100, 150, 250, 500), n("bonus", 1, 10, 25), ["day_trip"], ["home_turf"], ["true_architect"]] },
  {
    id: "tiers",
    label: "Tiers",
    lines: [
      n("tier", 1, 2, 3, 4, 5, 6, 7, 8, 9, 10),
      ["t1_clears_10", "sweep_1"], ["t2_clears_10", "t2_clears_25", "sweep_2"], ["t3_clears_10", "sweep_3"], ["t4_clears_5", "sweep_4"],
      ["sweep_5"], ["sweep_6"], ["sweep_7"], ["t8_clears_5", "sweep_8"], ["t9_clears_3", "sweep_9"], ["sweep_10"],
    ],
  },
  {
    id: "speed",
    label: "Speed",
    lines: [n("chain", 10, 25, 50), n("speed", 700, 1000, 1500), ["sync_90"]],
  },
  {
    id: "goals",
    label: "Time goals",
    lines: [
      n("time_bh_aztec", 25, 15, 12, "10_5"), n("time_bhop_ambience", 32, 25, 21), n("time_bhop_2_easy", 17, 9), ["time_bhop_easyhop_22"], ["time_bhop_16384_20"], n("time_bhop_eazy", 30, 40),
      n("time_bhop_lol_meadow", 16, "14_5"), ["time_bhop_lol_aero_35"], ["time_bhop_lol_updraft_30"], ["time_bhop_lol_aria_30"], ["time_bhop_lol_canyon_22"], ["time_bhop_ambience_xmas_22"],
      ["time_bhop_adventure_final_75"], ["time_bhop_arcane_v2_900"], ["time_bhop_bfur_10_4"],
      ["time_bh_aztec_13_legit"], ["time_bh_aztec_16_scroll"], ["time_bhop_16384_25_wonly"], ["time_bhop_bfur_11_sideways"], ["time_bh_aztec_12_hsw"], ["time_bhop_16384_25_adonly"], ["time_bhop_16384_20_backwards"],
      ["time_bhop_bfur_13_autohop_sideways_hsw"], ["time_bh_aztec_16_autohop_legit_scroll"], ["time_bhop_16384_30_4styles", "time_bhop_16384_25_5styles"],
    ],
  },
  { id: "medals", label: "Medals", lines: [n("medal", 1, 25, 100, 250), n("silver", 1, 50, 100), n("gold", 1, 24, 100), n("diamond", 1, 5, 10, 20, 50)] },
  { id: "records", label: "Records", lines: [n("pbs", 10, 50), n("top10", 1, 10, 25), n("wr", 1, 5, 10), ["beat_mapper"]] },
  {
    id: "styles",
    label: "Styles",
    lines: [
      ["style_legit", "scroll_10"], ["style_scroll", "legitscroll_10"], ["style_wonly", "wonly_10"], ["style_sideways", "sideways_10"], ["style_hsw", "hsw_10"],
      ["style_adonly", "adonly_10"], ["style_backwards", "backwards_10"], ["style_all"], ["styles_5"], ["offstyle_25"], ["style_t4"],
    ],
  },
  {
    id: "daily",
    label: "Daily Challenge and gauntlets",
    lines: [
      n("daily", 1, 5, 15, 30, 60, 100), ["daily_better"], ["daily_top_half", "daily_podium", "daily_win", "daily_win_10"], ["gauntlet_1", "gauntlet_5", "gauntlet_every"],
      ["weekly_podium", "weekly_win"], ["gauntlet_mini"], ["gauntlet_classic", "gauntlet_classic_fast"],
    ],
  },
  { id: "time", label: "Time played", lines: [n("days", 3, 10, 30, 100), n("jumps", "1k", "10k", "25k", "100k"), n("clock", "1h", "10h", "25h", "50h", "100h"), n("dist", "5k", "42k", "250k"), n("level", 10, 25, 35, 40, 50)] },
  {
    id: "others",
    label: "With others",
    lines: [["room_1"], n("race", 1, 10), ["play_with_owner"], ["views_100"], ["bug_fixed"], ["zones_1"], ["discord_booster"], ["supporter"], n("gift", 1, 5, 25, 100), ["early_hopper"]],
  },
  { id: "phone", label: "On a phone", lines: [n("phone", 1, 5, 25, 100), ["phone_pb"], ["phone_room"], ["phone_both"], ["phone_days_10"]] },
  { id: "seasons", label: "Seasons", lines: [n("halloween", 5, 10), n("winter", 5, 10)] },
];

const HOME: Record<AchievementGroup, string> = {
  start: "start", tier: "tiers", sweep: "tiers", maps: "maps", records: "records", style: "styles", time: "speed", lifetime: "time", level: "time", social: "others", phone: "phone", gauntlet: "daily", event: "seasons", medals: "medals",
};
const HIDDEN = { id: "hidden", label: "Hidden" };

/** The groups with every achievement of the catalogue placed: the lines above, then what they don't name. */
export function allLines(): { id: string; label: string; lines: AchievementDef[][] }[] {
  const placed = new Set(ACHIEVEMENT_GROUPS.flatMap((g) => g.lines.flat()));
  const loose = ACHIEVEMENTS.filter((a) => !a.hidden && !placed.has(a.id));
  return [
    ...ACHIEVEMENT_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      lines: [
        ...g.lines.map((l) => l.map(achievement).filter((a): a is AchievementDef => !!a && !a.hidden)).filter((l) => l.length),
        ...loose.filter((a) => HOME[a.group] === g.id).map((a) => [a]),
      ],
    })),
    { ...HIDDEN, lines: ACHIEVEMENTS.filter((a) => a.hidden).map((a) => [a]) },
  ];
}

export interface AchievementStep {
  a: AchievementDef;
  got: { id: string; unlockedAt: string; map?: string; past?: boolean } | null;
}
export interface AchievementLine {
  steps: AchievementStep[];
  /** The furthest one earned; null: none yet. */
  top: AchievementStep | null;
  /** The first one still to earn; null: all done, or someone else's profile (they show what's earned only). */
  next: AchievementStep | null;
  /** [current, goal] of `next`, on your own profile. */
  progress: [number, number] | null;
}
export interface AchievementGroupView {
  id: string;
  label: string;
  earned: number;
  total: number;
  lines: AchievementLine[];
}

interface From {
  achievements: { id: string; unlockedAt: string; map?: string; past?: boolean }[];
  progress: Record<string, [number, number]> | null;
}

/** Things that cost money are on the page once you have them, never as a goal to chase. */
export const PAID: ReadonlySet<string> = new Set(["supporter", "discord_booster", "gift_1", "gift_5", "gift_25", "gift_100"]);

/**
 * A profile's achievements in groups. Your own (`mine`): every line, with the next step and how far along it is.
 * Someone else's: only what they earned. `open`: whether an achievement can be earned right now (ui/community.ts
 * availableNow); one that can't is listed only once earned.
 */
export function achievementGroups(p: From, mine: boolean, open: (a: AchievementDef) => boolean = () => true): AchievementGroupView[] {
  const got = new Map(p.achievements.map((x) => [x.id, x]));
  const out: AchievementGroupView[] = [];
  for (const g of allLines()) {
    const lines: AchievementLine[] = [];
    for (const l of g.lines) {
      const steps = l.map((a) => ({ a, got: got.get(a.id) ?? null })).filter((s) => s.got || (mine && open(s.a) && !PAID.has(s.a.id)));
      if (!steps.length) continue;
      const top = steps.filter((s) => s.got).at(-1) ?? null;
      const next = steps.find((s) => !s.got) ?? null;
      lines.push({ steps, top, next, progress: next && !isSecret(next.a) ? (p.progress?.[next.a.id] ?? null) : null });
    }
    if (!lines.length) continue;
    const steps = lines.flatMap((l) => l.steps);
    out.push({ id: g.id, label: g.label, earned: steps.filter((s) => s.got).length, total: steps.length, lines });
  }
  return out;
}

/**
 * The `count` achievements you're closest to (your own profile): the next step of a line that counts something and has
 * begun, furthest along first. Levels aren't here: the level has its own line (next-steps.ts).
 */
export function nearest(groups: AchievementGroupView[], count: number): AchievementLine[] {
  const f = (l: AchievementLine) => l.progress![0] / l.progress![1];
  return groups
    .flatMap((g) => g.lines)
    .filter((l) => l.next && l.next.a.group !== "level" && !l.next.a.hidden && l.progress && l.progress[1] > 1 && l.progress[0] > 0)
    .sort((a, b) => f(b) - f(a))
    .slice(0, count);
}
