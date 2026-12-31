// DEV ONLY card lab (cardlab.html, not a build input): the real player card and hover card with a made-up player, for
// looking at backgrounds and frames before they are in the catalogue.
//
//   /cardlab.html?cards=bg-diamond+frame-diamond,bg-vault+frame-vault&w=888          the profile card, `w` wide
//   &hover=1      the hover card of each beside it (&only=hover: that alone)
//   &at=0.8,0.2   the pointer there (0..1): the tilt and the layers that follow it
//   &long=1       a long name and long map names · &name=... · &potato=1

import "../style.css";
import "./profile.css";
import "./hover-card.css";
import type { PlayerCardView, Profile, RunCard } from "../api";
import { setPointer } from "./card-fx";
import { playerCard } from "./card";
import { h } from "./dom";
import { hoverCardBody } from "./hover-card";

const q = new URLSearchParams(location.search);
if (q.get("potato")) document.body.classList.add("potato");
const long = q.get("long") === "1";
const run = (map: string, tier: number, time: number, rank: number, points: number, edge?: string): RunCard =>
  ({ runId: map, map, tier, style: "autohop", track: 0, ticks: Math.round(time * 100), time, jumps: 90, strafes: 180, sync: 88, date: "2026-12-12T10:00:00Z", rank, players: 240, points, pb: true, ...(edge ? { edge } : {}) }) as RunCard;
const player = { id: "lab", name: q.get("name") ?? (long ? "TheVelvetBurrowKeeper" : "clovermint"), avatarUrl: null, verified: true, country: "se", provider: "discord", since: "2026-08-14T00:00:00Z" };
const top = long ? [run("bhop_lego2_extended_v2", 6, 92.48, 1, 1840), run("bhop_monster_jam_final", 5, 61.02, 3, 1312), run("bhop_eazy_csgo_remastered", 4, 48.77, 2, 1105)] : [run("bhop_lol_aria", 4, 31.24, 1, 1840), run("bhop_arcane", 5, 44.9, 3, 1312), run("bhop_eazy", 3, 28.61, 2, 905)];
const level = { level: 64, xp: 182_400, into: 1200, need: 4200, fraction: 0.29 };
const rank = { scope: "all", points: 48_210, rank: 27, ranked: 4120, records: 310, wrs: 14, top10s: 96, group: { id: "diamond", name: "Diamond", color: "#79d2ff" } };
const profile = {
  player, level, rank, styles: [], mine: false, badges: [], achievementShares: {}, achievements: [], featured: top, previous: [],
  stats: { clearsByTier: [0, 62, 71, 58, 39, 21, 9, 3, 0, 0, 0], rankedByTier: [0, 90, 110, 96, 70, 48, 30, 14, 6, 3, 2], maps: 263, pbs: 310, wrs: 14, top10s: 96, bonuses: 12, runs: 8421, jumps: 1_204_880, seconds: 400_000, playtime: 612_000, replayViews: 1893, styleMaps: {}, clearedMaps: [] },
  cosmetics: { title: null },
} as unknown as Profile;

const lab = document.getElementById("lab")!;
const w = Number(q.get("w") ?? 888), at = (q.get("at") ?? "").split(",").map(Number);
for (const c of (q.get("cards") ?? "bg-night+frame-plain").split(",")) {
  // (A space is what "+" reads as in a query.)
  const ids = c.split(/[ +]/), cosmetics = { title: null, background: ids.find((i) => i.startsWith("bg-")) ?? null, frame: ids.find((i) => i.startsWith("frame-")) ?? null };
  const out: HTMLElement[] = [];
  if (q.get("only") !== "hover") {
    const stage = playerCard({ ...profile, cosmetics } as Profile);
    const card = stage.querySelector<HTMLElement>(".pc")!;
    if (at.length === 2) {
      card.classList.add("is-live");
      setPointer(card, at[0], at[1]);
      card.style.transform = `rotateX(${(0.5 - at[1]) * 6}deg) rotateY(${(at[0] - 0.5) * 6}deg)`;
    }
    out.push(h("div", { style: `width:${w}px` }, stage));
  }
  if (q.get("hover") || q.get("only") === "hover") {
    const body = hoverCardBody(player as never, { id: "lab", cosmetics, level, rank, top } as unknown as PlayerCardView);
    out.push(h("div.hc-pop", { style: "position:relative;width:23rem" }, body));
  }
  lab.append(...out);
}
Object.assign(window, { __cardlab: { point: (x: number, y: number) => document.querySelectorAll<HTMLElement>(".pc, .hc").forEach((c) => (c.classList.add("is-live"), setPointer(c, x, y))) } });
