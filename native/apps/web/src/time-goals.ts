// Time goals: finish a map under a time. The first four are listed in progression.ts TIME_GOALS; this file says what a
// goal is and holds the ones that came with v0.1.2 (sdot: "that type of goal feels the most fun"): more steps on the maps
// people finish most, one for each classic style, and a few that take several styles on one map.
//
// Every time was picked from the live boards on 2026-12-30 (the share of the map's finishers already under it is beside
// it), and the ring, which sets the XP, follows the share: about half of them bronze, a fifth to a quarter silver, one in
// ten to one in forty gold, one in fifty or fewer prism. A longer or harder map counts one ring up, and so do the styles
// where only a few dozen people have finished anything.

import { earnsProgression, STYLE_DEFS, styleLabel, type StyleId } from "./styles";
import type { AchievementDef, ProgressStats, Ring } from "./progression";

export interface TimeGoal {
  map: string;
  /** The best time has to be under this. */
  seconds: number;
  name: string;
  ring: Ring;
  title?: string;
  /** Any one style that earns progression counts, not only Normal. */
  anyStyle?: boolean;
  /** Under the time in every one of these styles. */
  styles?: readonly StyleId[];
  /** Under the time in this many different styles that earn progression, whichever they are. */
  inStyles?: number;
  /** An id that isn't made from the rest (user_achievements rows carry it). */
  id?: string;
}

/** "25s", "1:15", "15:00". */
export const fmtGoal = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`);

const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const whose = (g: TimeGoal): string => {
  if (g.styles) return ` in ${listed(g.styles.map(styleLabel))}`;
  if (g.inStyles) return ` in ${g.inStyles} different styles (any that earn XP)`;
  return g.anyStyle ? " (any style that earns XP)" : " (Normal)";
};

/** time_<map>_<seconds>, then the styles: time_bh_aztec_10_5, time_bhop_bfur_11_sideways, time_bhop_16384_30_4styles. */
export const timeGoalId = (g: TimeGoal): string =>
  g.id ?? [`time_${g.map}_${String(g.seconds).replace(".", "_")}`, ...(g.styles ?? []), ...(g.inStyles ? [`${g.inStyles}styles`] : [])].join("_");

/** The styles a goal can be reached in, and how many of them it takes. */
const CLASSIC: readonly StyleId[] = STYLE_DEFS.map((d) => d.id).filter(earnsProgression);
const under = (s: ProgressStats, g: TimeGoal): number => {
  if (!g.styles && !g.inStyles) {
    const best = (g.anyStyle ? s.bestClassic : s.bestNormal)?.[g.map];
    return best !== undefined && best < g.seconds ? 1 : 0;
  }
  const times = s.bestByStyle?.[g.map] ?? {};
  return (g.styles ?? CLASSIC).filter((id) => (times[id] ?? Infinity) < g.seconds).length;
};

/** Badge drawings of the styles (badge-glyphs.ts); several styles have the four squares. */
const STYLE_ICON: Partial<Record<StyleId, string>> = { legit: "scroll", scroll: "scroll", wonly: "w", sideways: "sw", hsw: "hsw", backwards: "bw", adonly: "ad" };

export function timeGoal(g: TimeGoal): AchievementDef {
  const goal = g.styles?.length ?? g.inStyles ?? 1;
  return {
    id: timeGoalId(g),
    name: g.name,
    desc: `Finish ${g.map} under ${fmtGoal(g.seconds)}${whose(g)}`,
    goal: g.anyStyle ? `${g.map} under ${fmtGoal(g.seconds)}` : undefined,
    group: "time",
    icon: goal > 1 ? "styles" : ((g.styles && STYLE_ICON[g.styles[0]]) ?? "clock"),
    ring: g.ring,
    title: g.title,
    progress: (s) => [Math.min(under(s, g), goal), goal],
  };
}

export const MORE_TIME_GOALS: readonly TimeGoal[] = [
  // Tier 1, the most finished maps: steps on one map.
  { map: "bh_aztec", seconds: 25, name: "Sunrise", ring: 0 }, // 49% of 5,128
  { map: "bh_aztec", seconds: 15, name: "Aztec Gold", ring: 1 }, // 21%
  { map: "bh_aztec", seconds: 12, name: "Feathered Serpent", ring: 2 }, // 3.7%
  { map: "bh_aztec", seconds: 10.5, name: "El Dorado", ring: 3 }, // 0.7%
  { map: "bhop_ambience", seconds: 32, name: "Background Music", ring: 0 }, // 50% of 5,079
  { map: "bhop_ambience", seconds: 25, name: "Easy Listening", ring: 1 }, // 18%
  { map: "bhop_ambience", seconds: 21, name: "Perfect Pitch", ring: 2 }, // 2.5%
  { map: "bhop_2_easy", seconds: 17, name: "Too Easy", ring: 0 }, // 50% of 2,475
  { map: "bhop_2_easy", seconds: 9, name: "Way Too Easy", ring: 2 }, // 5.1%
  { map: "bhop_easyhop", seconds: 22, name: "Light Feet", ring: 1 }, // 21% of 2,284
  { map: "bhop_16384", seconds: 20, name: "Power of Two", ring: 2 }, // 10% of 767
  { map: "bhop_eazy", seconds: 40, name: "Eazy Rider", ring: 3 }, // 1.9% of 617
  // Ours.
  { map: "bhop_lol_meadow", seconds: 14.5, name: "Skylark", ring: 3 }, // 1.5% of 1,807
  { map: "bhop_lol_updraft", seconds: 30, name: "Thermal", ring: 1 }, // 24% of 131
  { map: "bhop_lol_aria", seconds: 30, name: "High Note", ring: 1 }, // 18% of 108
  { map: "bhop_lol_canyon", seconds: 22, name: "Echo", ring: 1 }, // 16% of 97
  // Tier 2 and tier 3.
  { map: "bhop_adventure_final", seconds: 75, name: "Short Adventure", ring: 2 }, // 15% of 124
  { map: "bhop_arcane_v2", seconds: 900, name: "Arcane Arts", ring: 2 }, // 22% of 116
  // The Wireframe camo, finish and gloves (item-set.ts). The owner picked map, time and ring.
  { map: "bhop_bfur", seconds: 10.4, name: "Totally Legit", ring: 3 }, // 13% of 784
  // One for each classic style.
  { map: "bh_aztec", seconds: 13, name: "On a Roll", ring: 1, styles: ["legit"] }, // 18% of 78
  { map: "bh_aztec", seconds: 16, name: "By Hand", ring: 2, styles: ["scroll"] }, // 27% of 30
  { map: "bhop_bfur", seconds: 11, name: "Side Hustle", ring: 1, styles: ["sideways"] }, // 36% of 33
  { map: "bh_aztec", seconds: 12, name: "Half Measures", ring: 1, styles: ["hsw"] }, // 31% of 16
  { map: "bhop_16384", seconds: 25, name: "Just W", ring: 2, styles: ["wonly"] }, // 23% of 22
  { map: "bhop_16384", seconds: 25, name: "Left, Right, Left", ring: 1, styles: ["adonly"] }, // 36% of 14
  { map: "bhop_16384", seconds: 20, name: "In Reverse", ring: 2, styles: ["backwards"] }, // 14% of 22
  // Several styles on one map.
  { map: "bhop_bfur", seconds: 13, name: "Every Angle", ring: 2, styles: ["autohop", "sideways", "hsw"] }, // 4 of the 11 with both
  { map: "bh_aztec", seconds: 16, name: "Hat Trick", ring: 2, styles: ["autohop", "legit", "scroll"] }, // 5 of the 15 with both
  { map: "bhop_16384", seconds: 30, name: "Four Corners", ring: 2, inStyles: 4 }, // 9 players
  { map: "bhop_16384", seconds: 25, name: "Swiss Army Knife", ring: 3, inStyles: 5 }, // 3 players
];

export const TIME_SET: readonly AchievementDef[] = MORE_TIME_GOALS.map(timeGoal);
