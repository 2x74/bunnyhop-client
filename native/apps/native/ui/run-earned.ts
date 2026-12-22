// What a verified run earned, for the finish card in the game (src/hud_earned.hpp). The website draws its result itself
// (web hud/earned.ts); here the game draws it, so this works the rows out with the website's own rules (hud/earned-plan.ts,
// overall.ts) and sends them as finished lines, colours and sounds:
//   runEarned    the points, the XP and the run's own rewards, right after the verdict;
//   runStanding  the overall place and a new rank title, once the profile was read, half a second later;
//   runLater     one small card for what a restart took away before its turn.
// The game says which rows never had their turn (onEarnedLeft) and when the card was shown (onLaterTold).
import type { Profile, Submission } from "../../web/src/api";
import { noteEarned, newsBeats } from "../../web/src/hud/earned";
import {
  beatMs,
  laterCardOf,
  rareText,
  rewardBeats,
  type AchievementBeat,
  type Beat,
  type ItemBeat,
} from "../../web/src/hud/earned-plan";
import { equipKeyFor } from "../../web/src/hud/equip-key";
import { noteReel } from "../../web/src/hud/reel";
import { closeLevel } from "../../web/src/next-steps";
import { knownStanding, standingNews, type StandingChange } from "../../web/src/overall";
import { isSecret, RARITY, type CosmeticDef } from "../../web/src/progression";
import { RANK_GROUPS } from "../../web/src/ranking";
import { cosmeticList, itemKind, recordNotices, rewardsShown, runRewards } from "../../web/src/ui/unlocks";
import { hostCue, rankGroupImproved, uiSound, type SfxId } from "./audio";

/** The host's limits (hud_earned.hpp): bytes of a name, bytes and characters of a line, lines in a row. */
const NAME_BYTES = 95;
const LINE_BYTES = 111;
const LINE_CHARS = 57;
const MAX_LINES = 3;
/** The profile is read this soon after the verdict (web online.ts STANDING_READ_MS). */
const STANDING_READ_MS = 500;
/** A run's standing that never comes holds the later card back this long (web hud/earned.ts STANDING_WAIT). */
const STANDING_WAIT_MS = 2200;
const RING_COLORS = ["#c98a50", "#b9c3d6", "#f2b628", "#b98cff"] as const;
const AMBER = "#ffb43c";
const LATER_CHARS = 120;

export interface EarnedCue {
  id: string;
  ms?: number;
  gain?: number;
  rate?: number;
}
/** One row, as src/hud_earned.hpp EarnedBeat::parse reads it. */
export interface EarnedRow {
  id: number;
  kind: Beat["kind"];
  ms: number;
  name?: string;
  lines: string[];
  color?: string;
  from?: number;
  to?: number;
  way?: { was: number; now: number; from: string; to: string };
  oldName?: string;
  oldColor?: string;
  badges?: string[];
  side?: string;
  key?: string;
  code?: string;
  cues: EarnedCue[];
}
export type EarnedMessage =
  | {
      type: "runEarned";
      generation: number;
      points: number;
      xp: number;
      xpNext: string;
      beats: EarnedRow[];
    }
  | {
      type: "runStanding";
      generation: number;
      beats: EarnedRow[];
      /** Achievements the verdict had missed: they join the row `replaces` while it's to come, else `own` follows it. */
      merge?: { replaces: number; joined: EarnedRow; own: EarnedRow };
    }
  | { type: "runWorn"; generation: number; id: number; ok: boolean }
  | { type: "runLater"; title: string; text: string; sound: string; gain: number; rate: number };

const encoder = new TextEncoder();

/** Cut to `bytes` of UTF-8 on a character boundary, so the host's byte cut never splits a character. */
export function clipUtf8(text: string, bytes: number): string {
  if (encoder.encode(text).length <= bytes) return text;
  let kept = "";
  let used = 0;
  for (const character of text) {
    used += encoder.encode(character).length;
    if (used > bytes) break;
    kept += character;
  }
  return kept;
}

/** Whole words on up to `max` lines; what doesn't fit ends in "…". */
export function wrapLines(text: string, chars: number, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (longer.length <= chars) line = longer;
    else if (lines.length + 1 < max) {
      if (line) lines.push(line);
      line = word;
    } else {
      line = `${longer.slice(0, chars - 1).trimEnd()}…`;
      break;
    }
  }
  if (line) lines.push(line);
  return lines.map((x) => clipUtf8(x.length > chars ? `${x.slice(0, chars - 1)}…` : x, LINE_BYTES));
}

const linesOf = (...parts: (string | null | undefined)[]): string[] => {
  const texts = parts.filter((part): part is string => !!part);
  const lines: string[] = [];
  texts.forEach((text, i) => {
    const room = MAX_LINES - lines.length - (texts.length - 1 - i);
    if (room > 0) lines.push(...wrapLines(text, LINE_CHARS, room));
  });
  return lines;
};
const num = (n: number): string => n.toLocaleString("en-US");
const cue = (id: SfxId, ms = 0, gain = 1, rate = 1): EarnedCue => ({ ...hostCue(id, gain, rate), ms });
const newOnes = (extras: CosmeticDef[]): string | null => (extras.length ? `New: ${cosmeticList(extras)}` : null);

/** Hops of the ball along the way to the next title (web earned.ts hopBar): each fifth of the bar, three at most. */
const wayHops = (was: number, now: number): number => Math.max(1, Math.min(3, Math.ceil(Math.abs(now - was) * 5)));

function overallRow(change: StandingChange): Partial<EarnedRow> {
  const { from, to } = change.places!;
  const up = from === null ? 0 : from - to;
  const { title, progress } = change;
  const was = change.was?.fraction ?? 0;
  const way = title?.from
    ? { was, now: 1, from: title.from.name, to: title.to.name }
    : progress
      ? { was: title ? 0 : was, now: progress.fraction, from: change.group.name, to: progress.text }
      : undefined;
  const cues = [cue("place_up", from === null ? 120 : 560)];
  if (way) {
    const hops = wayHops(way.was, way.now);
    for (let i = 1; i <= Math.min(2, hops); i++) cues.push(cue("count_tick", 30 + 260 * i, 1, 1 + i * 0.12));
  }
  return {
    lines: [from === null ? "Your first place overall" : `Up ${num(up)} ${up === 1 ? "place" : "places"} overall`],
    ...(from === null ? {} : { from }),
    to,
    ...(way ? { way: { ...way, from: clipUtf8(way.from, 47), to: clipUtf8(way.to, 47) } } : {}),
    cues,
  };
}

function titleRow(change: StandingChange): Partial<EarnedRow> {
  const { from, to } = change.title!;
  const next = change.places ? null : change.progress?.text;
  return {
    name: to.name,
    color: to.color,
    ...(from ? { oldName: from.name, oldColor: from.color } : {}),
    lines: [`${from ? `New rank, up from ${from.name}` : "New rank"}${next && !from ? `. ${next}` : ""}`],
    cues: [cue("rank_up", from ? 320 : 0)],
  };
}

function achievementRow(beat: AchievementBeat): Partial<EarnedRow> {
  const [first] = beat.list;
  const names = beat.list.map((a) => a.name);
  const many = names.length > 1;
  const listed = names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", ");
  const shown = beat.list.slice(0, 4);
  return {
    name: many ? `${names.length} achievements` : first.name,
    lines: linesOf(many ? listed : first.desc, newOnes(beat.extras), rareText(beat)),
    badges: shown.map((a) => RING_COLORS[a.ring]),
    cues: [
      cue(beat.list.some((a) => a.ring >= 2) ? "achievement_rare" : "achievement", 90),
      ...shown.slice(1).map((_, i) => cue("count_tick", 190 + i * 130, 1, 1 + (i + 1) * 0.12)),
    ],
  };
}

function itemRow(beat: ItemBeat, equip: { code: string; label: string } | null): Partial<EarnedRow> {
  const [item, ...more] = beat.items;
  return {
    name: item.name,
    color: item.color ?? (item.rarity ? RARITY[item.rarity].color : AMBER),
    lines: linesOf(
      [itemKind(item), beat.why && `for ${beat.why}`].filter(Boolean).join(" "),
      more.length ? `Also ${cosmeticList(more, 1)}` : null,
    ),
    ...(equip ? { side: "Equip", key: equip.label, code: equip.code } : {}),
    cues: [cue("unlock", 90)],
  };
}

/** A beat as the game draws it. `equip`: the key that puts the item on; null when none is free. */
export function earnedRow(id: number, beat: Beat, equip: { code: string; label: string } | null): EarnedRow {
  const row = ((): Partial<EarnedRow> => {
    switch (beat.kind) {
      case "overall":
        return overallRow(beat.change);
      case "title":
        return titleRow(beat.change);
      case "achievement":
        return achievementRow(beat);
      case "item":
        return itemRow(beat, equip);
      case "level": {
        const steps = Math.min(3, Math.max(1, beat.to - beat.from));
        const ticks = Array.from({ length: steps - 1 }, (_, i) =>
          cue("count_tick", 200 + i * 150, 1, 1 + (i + 1) * 0.12),
        );
        return {
          name: "Level up",
          from: beat.from,
          to: beat.to,
          lines: linesOf(
            newOnes(beat.extras) ?? (beat.left > 0 ? `${num(beat.left)} XP to level ${beat.to + 1}` : null),
          ),
          cues: [...ticks, cue("level_up", 130 + (steps - 1) * 150)],
        };
      }
    }
  })();
  return {
    id,
    kind: beat.kind,
    ms: beatMs(beat),
    lines: [],
    cues: [],
    ...row,
    ...(row.name ? { name: clipUtf8(row.name, NAME_BYTES) } : {}),
  };
}

export interface RunEarnedDependencies {
  send(message: EarnedMessage): void;
  /** Your own profile, read again (web ui/account-state.ts myProfile after refreshMyProfile). */
  profile(): Promise<Profile | null>;
  /** After a verified run: the profile and the boards are read again when they're next needed. */
  forget(): void;
  account(): string | null;
  binds(): { binds: Record<string, string[]>; cmdBinds?: Record<string, string> };
  keyLabel(code: string): string;
  equip(item: CosmeticDef): Promise<boolean>;
  sleep?(ms: number): Promise<void>;
}

/** Rewards of a run as the result lists them. A hidden achievement has a row here like any other: the website's stage
 * for it is part of its page, which is behind the game when a run ends. */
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

export class NativeRunEarned {
  private nextId = 1;
  /** Beats the game may still ask about, newest last. */
  private readonly beats = new Map<number, { beat: Beat; generation: number }>();
  /** What has to be told later, and the runs whose standing is still on its way. */
  private owed: Beat[] = [];
  private readonly waiting = new Set<string>();
  private readonly told = new Set<string>();

  constructor(private readonly deps: RunEarnedDependencies) {}

  private rows(generation: number, beats: readonly Beat[]): EarnedRow[] {
    const code = equipKeyFor(this.deps.binds());
    const equip = code ? { code, label: this.deps.keyLabel(code) } : null;
    return beats.map((beat) => {
      const id = this.nextId++;
      this.beats.set(id, { beat, generation });
      for (const old of this.beats.keys()) {
        if (this.beats.size <= 48) break;
        this.beats.delete(old);
      }
      return earnedRow(id, beat, equip);
    });
  }

  /** A run was verified: its rewards now, its standing a moment later. Each run once. */
  async verified(generation: number, result: Submission): Promise<void> {
    if (!result.id || this.told.has(result.id)) return;
    this.told.add(result.id);
    const run = result.id;
    const rewards = rewardsOf(result, this.deps.account());
    const left = result.level ? Math.max(0, Math.ceil(result.level.need - result.level.into)) : 0;
    const beats = rewardBeats(rewards, left);
    const xp = Number.isSafeInteger(result.xp) && result.xp! > 0 ? result.xp! : 0;
    const next = result.level && !rewards.levelUp ? closeLevel(result.level) : null;
    noteReel({ xp, next });
    noteEarned(run, beats);
    this.waiting.add(run);
    const rows = this.rows(generation, beats);
    this.deps.send({
      type: "runEarned",
      generation,
      points: Math.max(0, Math.round(result.points ?? 0)),
      xp,
      xpNext: next ? `${num(next.left)} XP to level ${next.level}` : "",
      beats: rows,
    });
    const before = knownStanding();
    this.deps.forget();
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    void sleep(STANDING_WAIT_MS).then(() => this.settled(run));
    await sleep(STANDING_READ_MS);
    const profile = await this.deps.profile().catch(() => null);
    const news = profile?.mine
      ? standingNews(run, before, profile, result.achievements ?? [], this.titleUp(profile))
      : { run, change: null, late: [] };
    this.standing(generation, run, beats, rows, newsBeats(news));
  }

  private titleUp(profile: Profile): boolean {
    const index = RANK_GROUPS.findIndex((group) => group.id === profile.rank.group.id);
    // (Unranked sorts below every group.)
    return rankGroupImproved(profile.player.id, index < 0 ? RANK_GROUPS.length : index);
  }

  private standing(generation: number, run: string, had: Beat[], rows: EarnedRow[], news: Beat[]): void {
    const late = news.find((beat): beat is AchievementBeat => beat.kind === "achievement");
    const at = had.findIndex((beat) => beat.kind === "achievement");
    const alone = late && at >= 0 ? news.filter((beat) => beat !== late) : news;
    let kept = had;
    let merge: Extract<EarnedMessage, { type: "runStanding" }>["merge"];
    if (late && at >= 0) {
      const own = had[at] as AchievementBeat;
      const both: AchievementBeat = {
        kind: "achievement",
        list: [...own.list, ...late.list],
        extras: [...own.extras, ...late.extras],
        shares: late.shares ?? own.shares,
      };
      kept = had.map((beat, i) => (i === at ? both : beat));
      const [joined, separate] = this.rows(generation, [both, late]);
      merge = { replaces: rows[at].id, joined, own: separate };
    }
    noteEarned(run, [...alone, ...kept]);
    this.deps.send({
      type: "runStanding",
      generation,
      beats: this.rows(generation, alone),
      ...(merge ? { merge } : {}),
    });
    this.settled(run);
  }

  private settled(run: string): void {
    if (this.waiting.delete(run)) this.tellLater();
  }

  /** Rows that never had their turn: the player restarted, or the result wasn't up any more. */
  onLeft(value: unknown): void {
    const ids = (value as { ids?: unknown } | null)?.ids;
    if (!Array.isArray(ids)) return;
    for (const id of ids) {
      const left = this.beats.get(Number(id));
      if (left) this.owed.push(left.beat);
      this.beats.delete(Number(id));
    }
    this.tellLater();
  }

  /** One card for all of it, sent once every standing is in. Only places or a level: the pause menu's Last run has them. */
  private tellLater(): void {
    if (this.waiting.size || !this.owed.length) return;
    const card = laterCardOf(this.owed);
    if (!card) {
      this.owed = [];
      return;
    }
    const title = card.title
      ? `New rank: ${card.heading}`
      : card.item
        ? `${itemKind(card.item.items[0])}: ${card.heading}`
        : card.achievements.length > 1
          ? card.heading
          : `Achievement: ${card.heading}`;
    const sound: SfxId = card.title
      ? "rank_up"
      : card.item
        ? "unlock"
        : card.achievements.some((a) => a.ring >= 2)
          ? "achievement_rare"
          : "achievement";
    const { id, gain, rate } = hostCue(sound, 1, 1);
    const [text = ""] = wrapLines(card.detail ?? "", LATER_CHARS, 1);
    this.deps.send({ type: "runLater", title: clipUtf8(title, 79), text, sound: id, gain, rate });
  }

  onTold(): void {
    this.owed = [];
  }

  /** The item's key was pressed on the result. */
  async onEquip(value: unknown): Promise<void> {
    const pressed = this.beats.get(Number(value));
    if (pressed?.beat.kind !== "item") return;
    uiSound("ui_confirm");
    const ok = await this.deps.equip(pressed.beat.items[0]).catch(() => false);
    if (!ok) uiSound("ui_error");
    this.deps.send({ type: "runWorn", generation: pressed.generation, id: Number(value), ok });
  }
}
