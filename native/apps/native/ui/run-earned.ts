// What a verified run earned, for the finish card in the game and the popups beside it. The website draws both itself (web
// hud/result.ts, hud/pops.ts); here the game does, so this works them out with the website's own rules:
//   runEarned  the points and the XP, right after the verdict (src/hud_result.hpp);
//   runPops    the new rank, level, achievements and items, as finished words (run-pops.ts).
import type { Profile, Submission } from "../../web/src/api";
import { noteEarned } from "../../web/src/hud/earned";
import { rewardBeats, standingBeats, type AchievementBeat, type Beat } from "../../web/src/hud/earned-plan";
import { noteReel } from "../../web/src/hud/reel";
import { closeLevel } from "../../web/src/next-steps";
import { knownShares, knownStanding, standingNews, type StandingNews } from "../../web/src/overall";
import { isSecret, type CosmeticDef } from "../../web/src/progression";
import { RANK_GROUPS } from "../../web/src/ranking";
import { recordNotices, rewardsShown, runRewards } from "../../web/src/ui/unlocks";
import { rankGroupImproved, uiSound } from "./audio";
import { RunPops, type Binds, type PopsMessage } from "./run-pops";

/** The profile is read this soon after the verdict (web online.ts STANDING_READ_MS). */
const STANDING_READ_MS = 500;
/** The popups wait this long for a run's standing (web hud/pops.ts STANDING_WAIT). */
const STANDING_WAIT_MS = 2200;

export type EarnedMessage = { type: "runEarned"; generation: number; points: number; xp: number } | PopsMessage;

export interface RunEarnedDependencies {
  send(message: EarnedMessage): void;
  /** Your own profile, read again (web ui/account-state.ts myProfile after refreshMyProfile). */
  profile(): Promise<Profile | null>;
  /** After a verified run: the profile and the boards are read again when they're next needed. */
  forget(): void;
  account(): string | null;
  binds(): Binds;
  keyLabel(code: string): string;
  equip(item: CosmeticDef): Promise<boolean>;
  sleep?(ms: number): Promise<void>;
}

/** Rewards of a run as the popups tell them. A hidden achievement has one like any other: the website's stage for it is
 * part of its page, which is behind the game when a run ends. */
function rewardsOf(result: Submission, account: string | null) {
  const rewards = runRewards(result);
  if (!rewards.achievements.some(isSecret)) return rewardsShown(rewards);
  if (account)
    recordNotices(
      account,
      [...rewards.achievements, ...rewards.cosmetics].map((x) => x.id),
    );
  return rewards;
}

/** Beats of the standing news, with the achievements the verdict had missed. */
function standingNewsBeats(news: StandingNews): Beat[] {
  if (!news.late.length) return standingBeats(news.change);
  const missed = runRewards({ achievements: news.late, achievementShares: knownShares() });
  return [...standingBeats(news.change), ...rewardBeats({ ...rewardsShown(missed), levelUp: null })];
}

/** All of it for the pause menu's Last run, where achievements have one row. */
function lastRunBeats(own: readonly Beat[], news: readonly Beat[]): Beat[] {
  const rows = [...news, ...own];
  const achievements = rows.filter((beat): beat is AchievementBeat => beat.kind === "achievement");
  if (achievements.length < 2) return rows;
  const joined: AchievementBeat = {
    kind: "achievement",
    list: achievements.flatMap((beat) => beat.list),
    extras: achievements.flatMap((beat) => beat.extras),
    shares: achievements.find((beat) => beat.shares)?.shares,
  };
  const first = achievements[0];
  return rows
    .filter((beat) => beat.kind !== "achievement" || beat === first)
    .map((beat) => (beat === first ? joined : beat));
}

const wholePositive = (value: number | null | undefined): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;

export class NativeRunEarned {
  private readonly told = new Set<string>();
  private readonly pops: RunPops;

  constructor(private readonly deps: RunEarnedDependencies) {
    this.pops = new RunPops(deps);
  }

  /** A run was verified: its rewards now, its standing a moment later. Each run once. */
  async verified(generation: number, result: Submission): Promise<void> {
    if (!result.id || this.told.has(result.id)) return;
    this.told.add(result.id);
    const run = result.id;
    const rewards = rewardsOf(result, this.deps.account());
    const left = result.level ? Math.max(0, Math.ceil(result.level.need - result.level.into)) : 0;
    const beats = rewardBeats(rewards, left);
    const xp = wholePositive(result.xp);
    noteReel({ xp, next: result.level && !rewards.levelUp ? closeLevel(result.level) : null });
    noteEarned(run, beats);
    this.deps.send({ type: "runEarned", generation, points: wholePositive(result.points), xp });
    this.pops.add(run, beats, true);
    const before = knownStanding();
    this.deps.forget();
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    void sleep(STANDING_WAIT_MS).then(() => this.pops.settle(run));
    await sleep(STANDING_READ_MS);
    const profile = await this.deps.profile().catch(() => null);
    const news = profile?.mine
      ? standingNewsBeats(standingNews(run, before, profile, result.achievements ?? [], this.titleUp(profile)))
      : [];
    if (news.length) noteEarned(run, lastRunBeats(beats, news));
    this.pops.add(run, news, false);
  }

  private titleUp(profile: Profile): boolean {
    const index = RANK_GROUPS.findIndex((group) => group.id === profile.rank.group.id);
    // (Unranked sorts below every group.)
    return rankGroupImproved(profile.player.id, index < 0 ? RANK_GROUPS.length : index);
  }

  onPop(id: unknown, shown: unknown): void {
    this.pops.onPop(id, shown);
  }

  /** The item's key was pressed while its popup was up. */
  async onEquip(id: unknown): Promise<void> {
    const item = this.pops.item(id);
    if (!item) return;
    uiSound("ui_confirm");
    const ok = await this.deps.equip(item).catch(() => false);
    if (!ok) uiSound("ui_error");
    this.deps.send({ type: "runWorn", id: Number(id), ok });
  }
}
