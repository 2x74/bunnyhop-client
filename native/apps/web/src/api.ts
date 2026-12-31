import { appHref } from "./platform/navigation";
import type { PageStatus, ProfilePage } from "./profile-page";
import { AVATAR_RENDER_VERSION, type AvatarSpec } from "./avatar/spec";
import type { PlayerGlow } from "./player/glow-config";
import type { MapBgView } from "./map-bg";
import { cleanLoadout, type CosmeticLoadout } from "./loadout";
// Client contract for the bunnyhop.lol backend (apps/api). UI code depends only on these signatures.
// When VITE_API_URL is unset (or the API is unreachable) callers should degrade gracefully:
// leaderboards show "offline", submissions stay local.
//
// Identity is guest-first: the first call to me() issues a guest identity (HttpOnly session cookie set by the API,
// display name like "guest-1234"). discordLoginUrl() optionally links a Discord account so progress is saved
// across devices; existing guest runs carry over. All requests use credentials: "include".
//
// Session creation and run submissions carry the device id and fingerprint hash (device.ts: x-bh-device / x-bh-fp; the server's
// network / device bans and ban-evasion checks, apps/api src/network.ts). Reads carry the device id in its cookie.

import type { NameColorId, NameEffect, PlayerMarks, ProfileLink, ProfileLinks } from "./creators";
import type { AvatarDecoId, CardBorderId, CardEffectId, HoverFxId, NameFontId, NameStyle } from "./supporter-looks";
import { fetchBytes, FetchFailure } from "./content/fetch";
import { deviceHeaders } from "./device";
import { uploadLimitMs } from "./uploads";
import { GUEST_REFUSED_MS, resolveMe } from "./me-rules";
import { landingRef } from "./landing-ref";
import { WAVEDASH } from "./platform/env";
import { glExtensions, gpuInfo } from "./gpu-info";
import { TOUCH_PLAY } from "./touch/mode";
import { pcTextures, phoneAgent, type PhoneReport } from "./touch/phone";
import { wavedashCredentials, wavedashUserId } from "./platform/wavedash";
import type { GiftTarget, GiftWallet, GiftPreview, GiftDelivery } from "./gifting";
import { WIRE_STYLES, type RoomDaily } from "./net/protocol";
import type { PrivacyRequestKind } from "./privacy-request";
import type { Medal, MedalResult, MedalTimes } from "./medals";

/** What a phone says about itself, with a run, and with a new guest when its browser calls itself a computer (an iPad). */
const phoneReport = (): PhoneReport => ({ gpu: gpuInfo(true)?.renderer ?? "", points: navigator.maxTouchPoints, platform: navigator.platform, pc: pcTextures(glExtensions()) });

/** Account-owned name badge selection and Prism appearance. */
/** One of your map groups (map-groups.ts; GET / POST /me/map-groups). */
export interface ApiMapGroup {
  id: string;
  name: string;
  maps: string[];
}
/** A change to one map group: {id, delete: true}, or a name (creates or renames) and maps to add / remove. */
export type ApiMapGroupChange = { id: string; delete: true } | { id: string; name?: string; add?: string[]; remove?: string[] };

export interface GameStats {
  now: number;
  /** null until the server has counted once (the first minutes after an update). */
  totals: { maps: number; players: number; playersWhoJumped: number; verifiedRuns: number; mapsCompleted: number; jumps: number; playtimeSeconds: number; runTimeMs: number; replayViews?: number } | null;
  concurrency: { current: number | null; peak24h: { count: number; at: number } | null; peakAllTime: { count: number; at: number } | null; trackingSince: number | null; windowMs: number; unit: string; history?: { at: number; count: number }[] } | null;
  mostWatched?: MostWatchedEntry[];
}

export interface MostWatchedEntry { rank: number; views: number; player: ApiPlayer }
/** The Stats screen's player leaderboards (apps/api src/stat-boards.ts). */
export type StatBoardId = "wrs" | "level" | "hardest" | "maps" | "finishes" | "playtime" | "views" | "gifts" | "likes" | "likedruns" | MedalBoardId;
/** Most medals: all of them, or of one kind. */
export type MedalBoardId = "medals" | "medals-diamond" | "medals-gold" | "medals-silver" | "medals-bronze";
/** Medals of one kind each: Diamond, Gold, Silver, Bronze. */
export type MedalFour = [diamond: number, gold: number, silver: number, bronze: number];
/** value: the count (hardest clears: maps at `tier`, the highest tier cleared; level: the level, `xp` the total XP; medals: all of them; diamonds: those, `medals` each kind). */
export interface StatBoardEntry { rank: number; value: number; tier?: number; xp?: number; medals?: MedalFour; run?: StatBoardRun; player: ApiPlayer }
/** The run of a row on the most liked runs board. */
export interface StatBoardRun { id: string; map: string; tier: number | null; style: string; track: number; time: number; medal?: Medal; rank?: 1 }
export interface StatBoardPage { total: number; offset: number; entries: StatBoardEntry[]; me: StatBoardEntry | null; matches?: number }

export interface NameBadgeSettings {
  staff?: import("./creators").StaffBadge | null;
  /** A moderator holding Contributor: picking it wears it in the shield's place. */
  contributorForStaff?: boolean;
  nameBadges: string[];
  owned: string[];
  giftsSent: number;
  gifterColors: string[];
  gifterAnimated: boolean;
}

/** A supporter's own settings (apps/api src/supporters.ts). */
export interface SupporterSettings {
  playerGlow: PlayerGlow;
  since: string;
  nameColor: NameColorId | null;
  /** Name effect (creators.ts NAME_EFFECTS), null = plain. */
  nameEffect: NameEffect | null;
  /** The gradient's second colour, null = automatic. */
  nameColor2: NameColorId | null;
  /** v0.0.37 (supporter-looks.ts): name font, avatar decoration, card border and card effect; null = off. Absent from older APIs. */
  nameFont?: NameFontId | null;
  /** v0.0.40: bold / italic (supporter-looks.ts NameStyle); null = plain. Absent from older APIs. */
  nameStyle?: NameStyle | null;
  avatarDeco?: AvatarDecoId | null;
  cardBorder?: CardBorderId | null;
  cardEffect?: CardEffectId | null;
  /** v0.0.40: how their mini profile comes in (supporter-looks.ts HOVER_FX); null = the plain fade. Absent from older APIs. */
  hoverFx?: HoverFxId | null;
  showBadge: boolean;
  /** On Top supporters and the About page's thank-you list (shown by default). */
  showOnBoard: boolean;
}

/** One row of Top supporters (GET /supporters): biggest total first, ties to the earliest supporter. */
export interface TopSupporter {
  id: string;
  name: string;
  /** Total contributed, whole US dollars. */
  dollars: number;
  /** Supporter since (ms). */
  since: number;
  nameColor: NameColorId | null;
  nameEffect: NameEffect | null;
  nameColor2: NameColorId | null;
  /** v0.0.37; absent from older APIs. */
  nameFont?: NameFontId | null;
  /** v0.0.40; absent from older APIs. */
  nameStyle?: NameStyle | null;
  /** The supporter badge shows (not hidden by the player). */
  badge: boolean;
}

/** GET /me/supporter: your support (null = not a supporter yet), the minimum payment and whether payments are open. */
export interface MySupport {
  supporter: SupporterSettings | null;
  minUsd: number;
  /** Stripe payments are open (the API has its key); else the Support page shows "Coming soon". */
  payments?: boolean;
  /** Your player glow when you may wear it without being a supporter (the owner and admins); else absent / null. */
  glow?: PlayerGlow | null;
}

/** Profile links as the owner edits them: handles per platform and the "show on my profile" switch. */
export interface LinkSettings {
  links: ProfileLinks;
  show: boolean;
}

export interface User {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** "guest" | "discord" (more providers may be added). */
  provider: string;
  /**
   * Own account only (me()), Discord linked: the Discord avatar (null: Discord's default one, so the letter shows) and
   * whether it's shown publicly as avatarUrl.
   */
  discordAvatarUrl?: string | null;
  useDiscordAvatar?: boolean;
  /** Own account only: staff removed the Discord avatar and blocked turning it back on. */
  discordAvatarBlocked?: boolean;
  /** Own account only: onboarding finished or skipped (ui/onboarding.ts). */
  onboarded?: boolean;
  /** Own account only: a supporter (the reserved slot in a full room, ui/servers.ts). Absent = no. */
  supporter?: boolean;
  /** Own account only: the saved bunny avatar was drawn with an older look; avatar/refresh.ts re-renders it. */
  bunnyAvatarStale?: boolean;
  /** setDisplayName(): a guest asked for a taken name and got a numbered variant. */
  nameAdjusted?: boolean;
  /** setDisplayName(): the name left behind, kept for this player until then (ISO; apps/api src/names.ts holds). */
  oldNameHeld?: { name: string; until: string };
}

/** GET /names/check (rules: moderation/names.ts; policy: apps/api/src/names.ts). */
export interface NameCheck {
  ok: boolean;
  /** As it would be saved (trimmed, folded). */
  name?: string;
  available?: boolean;
  error?: string;
  message?: string;
  /** A free numbered variant when taken. */
  suggestion?: string | null;
  /** Saving would use `suggestion` automatically (guests). */
  adjusts?: boolean;
  /** Available because it is this player's own held old name. */
  heldForYou?: boolean;
}

export interface SignInMethod {
  /** "wavedash": the player's Wavedash account (the Wavedash build signs in with it). */
  provider: "discord" | "email" | "wavedash" | "password";
  label: string;
  since: string;
}

export interface OnboardingState {
  done: boolean;
  at: string | null;
  steps: Record<string, number>;
}

/** GET /me/account */
export interface AccountView {
  user: User;
  methods: SignInMethod[];
  canUnlink: Record<string, boolean>;
  /** held: the player's previous name, kept for them until then (ISO). */
  name: { isDefault: boolean; changesLeft: number; limit: number; resetAt: string | null; held: { name: string; until: string } | null };
  /**
   * resetUntil: until when this browser may set a new password without the old one (ISO), else null. alias: staff renamed
   * this player and their old name still signs in, until they rename themself.
   */
  password: { set: boolean; resetUntil: string | null; alias: boolean };
  onboarding: OnboardingState;
}

export interface EmailStart {
  ok: boolean;
  expiresIn: number;
  /** Local dev only: the API logs instead of sending and hands these back. */
  devCode?: string;
  devLink?: string;
}

/** GET /runs/:id (apps/api runs.ts runView): a run's public facts. 404 for runs that don't exist or aren't public. */
export interface RunInfo {
  id: string;
  map: string;
  style: string;
  track: number;
  status: string;
  player: { id: string; name: string; playerGlow?: PlayerGlow | null };
  ticks: number | null;
  time: number | null;
  jumps: number | null;
  sync: number | null;
  physics: number;
  date: string;
  rank: number | null;
  /** Its map medal (medals.ts), when it has one. */
  medal?: Medal;
}

export interface LeaderboardEntry {
  rank: number;
  runId: string;
  /** `provider` is "guest" for guest players (show a badge). */
  player: ApiPlayer;
  /** Verified time in ticks and seconds (server-computed from the replay). */
  ticks: number;
  time: number;
  /** ISO date the run was verified. */
  date: string;
  jumps: number;
  strafes?: number | null;
  perf?: number | null;
  sync: number;
  /** Physics version the run was played with (core.ts PHYSICS_*; absent from APIs before physics versions = 1). */
  physics?: number;
  /**
   * What the record scores towards the overall rank now, from this board read (apps/api boards.ts withPoints). Absent
   * on unrated maps, styles with no overall weight, and from servers before v0.0.36.
   */
  points?: number;
  /** Hearts on the run (apps/api src/run-likes.ts). Absent when it has none. */
  likes?: number;
  /** Its map medal (medals.ts), when it has one. */
  medal?: Medal;
}

/**
 * A board row's stats card (GET /runs/:id/stats, apps/api src/run-stats.ts; ui/run-stats.ts). Optional parts are absent
 * when the run didn't record them (older runs, other clients).
 */
export interface RunStats {
  id: string;
  style: string;
  track: number;
  /** When the run was submitted, ISO. */
  date: string;
  ticks: number | null;
  jumps: number | null;
  strafes: number | null;
  sync: number | null;
  perf: number | null;
  /** Replay views (since views began, one per network a day). */
  views: number;
  /** Horizontal speed (u/s) at the start, the top and the mean over the run, and the mean gain (%) over its jumps: the
   * replay viewer's numbers, stored when the run was verified (v0.0.43 on; older runs lack them). */
  speed?: { start: number; top: number; avg: number };
  gain?: number;
  /** What this record is worth now, before the player's total weighs their records. Left out when it has none yet. */
  points?: number;
  client?: { kind: "native" | "desktop" | "browser"; label: string };
  version?: string;
  fps?: number;
  /** `vertical`: a vertical sensitivity set apart from the sensitivity; `invertY`: mouse Y inverted (v0.0.36+). */
  mouse?: { sensitivity?: number; dpi?: number; pollHz?: number; raw?: boolean; vertical?: number; invertY?: boolean };
  turn?: { yawSpeed: number; angleSpeedKey: number };
  play?: { attempt?: number; seconds?: number; session?: number; sessionSeconds?: number };
  /** The runner's view (native client): the shape drawn (width / height), how it filled the monitor, the FOV. */
  view?: { aspect: number; fill: "native" | "stretched" | "bars"; fov: number };
}

export interface Leaderboard {
  /** 0 = main, N = bonus N. */
  track?: number;
  map: string;
  style: string;
  /** Total ranked players on this board. */
  total: number;
  entries: LeaderboardEntry[];
  /** The signed-in player's own entry, if ranked (may be outside `entries`). */
  me: LeaderboardEntry | null;
  /** First row returned (differs from the request only with `around`). Absent from older APIs. */
  offset?: number;
  /** The board's first row (world record), on every page. Absent from older APIs. */
  wr?: LeaderboardEntry | null;
  /** With `near` (signed in, on the board): the rows on either side of yours, in board order. Absent from older APIs. */
  near?: { ahead: LeaderboardEntry[]; behind: LeaderboardEntry[] };
  /** With `q`: the search echoed back and how many players match (entries = the first matches). */
  query?: string;
  matches?: number;
}

/**
 * Board read options (GET /leaderboards/..., /ranks/...). `around`: return the page of `limit` rows holding this
 * player, on the page grid that starts at `offset`. `q`: player-name search (case-insensitive, at most 20 matches).
 */
export interface BoardReadOptions {
  offset?: number;
  limit?: number;
  around?: string;
  q?: string;
  /** Map boards: "following" = only the players you follow, and you (true ranks). */
  scope?: "following";
  /** Map boards: also this many rows on either side of yours (`near` in the answer, at most 3). */
  near?: number;
}

/** error: the server couldn't verify the run (a problem on our side, after retries); not a verdict on the run. */
export type SubmissionStatus = "queued" | "verifying" | "verified" | "rejected" | "error";

export interface Submission {
  /** Immutable verified finish cue; rank can change later or tie another run. */
  announcer?: "pb" | "wr" | null;
  pb?: boolean;
  /** Empty when the server refused the upload outright (status "rejected", see `reason`). */
  id: string;
  status: SubmissionStatus;
  /** While a long run is verifying: the share of its replay re-simulated so far (0-1). */
  progress?: number;
  /** Present once verified. */
  rank?: number;
  /** Players on the board, as you see it. */
  rankOf?: number;
  /** The place your old PB held, only when this run moved you up (hud/rank-change.ts). */
  prevRank?: number;
  time?: number;
  /** Present when rejected (desync, wrong map hash, zone mismatch, ...). */
  reason?: string;
  /** Machine-readable rejection code for refused uploads (e.g. "unranked_map", "zones_mismatch", "rate_limited"). */
  code?: string;
  // --- progression (verified runs): XP earned, points the run holds, achievements it unlocked, the player's level
  xp?: number;
  points?: number | null;
  achievements?: string[];
  /** How many players have each of those (achievement-share.ts shareHave says it); absent when there is nothing to say. */
  achievementShares?: import("./achievement-share").AchievementShares | null;
  level?: LevelView;
  /** Verified, main course, on a map with medals in this style: its four times, and your medal before and after this run. */
  medal?: MedalResult;
  /** POST /runs?gauntlet=<attemptId> only: whether the run became the attempt's next split (apps/api src/gauntlets.ts). */
  gauntlet?: GauntletSplitResult;
  /**
   * The Daily Challenge (apps/api src/daily.ts): the run counts for this day. On the upload's reply only the day; once
   * verified, your place on the day's board, of how many, and whether this run is your time of the day.
   */
  /** `guest`: the run is kept, and is not on the board until you have an account; `rank` of `of` is where it would be. */
  daily?: { day: string; rank?: number; of?: number; best?: boolean; time?: number; endsAt?: number; guest?: boolean };
}

// ---------------------------------------------------------------------------------------------
// The Daily Challenge (apps/api src/daily.ts): one map a day (16:00 UTC to 16:00 UTC), with its own board.

export interface DailyMapInfo {
  name: string;
  tier: number | null;
  thumbnailUrl: string | null;
}
export interface DailyEntry {
  rank: number;
  player: ApiPlayer;
  runId: string;
  timeMs: number;
  time: number;
  /** When the run arrived (ms). */
  date: number;
  /** false: the run's replay is gone, so there is nothing to watch (only said then). */
  watch?: false;
  /** false: the run itself is gone, so there is no stats card either. The time stays. */
  stats?: false;
}
export interface DailyDayHead {
  /** The day's key: the UTC date it starts on ("2026-11-17"). */
  day: string;
  /** "Nov 17". */
  label: string;
  map: DailyMapInfo;
  /** The one style whose runs count that day (styles.ts id): "autohop" (Normal) unless staff set another. */
  style: string;
  startsAt: number;
  endsAt: number;
  /** The podium is final. */
  closed: boolean;
}
/** Your time of a day and its place. `guest`: set without an account, so it isn't on the board; `rank` is where it would be. */
export interface DailyMine {
  rank: number;
  runId: string;
  timeMs: number;
  time: number;
  date: number;
  guest?: boolean;
}
/** GET /daily: today (its top three), yesterday (its podium) and your time today. `enabled` false: no daily right now. */
export type DailyView =
  | { enabled: false }
  | {
      enabled: true;
      /** The server's clock (ms) when it answered. */
      now: number;
      today: DailyDayHead & { players: number; top: DailyEntry[] };
      yesterday: (DailyDayHead & { players: number | null; podium: DailyEntry[] }) | null;
      me: DailyMine | null;
      /** Taking part: the days you have finished in all (null: none yet, or signed out). */
      progress: { days: number; improved: number; topHalf: number } | null;
    };
/** GET /daily/board. `podium`: a closed day's final top three accounts. */
export interface DailyBoard extends DailyDayHead {
  total: number;
  offset: number;
  entries: DailyEntry[];
  me: DailyMine | null;
  podium: DailyEntry[] | null;
}
/** GET /daily/days: the last two weeks, newest first. `older`: the month to open for the days before these. */
export interface DailyDays {
  days: (DailyDayHead & { players: number | null; podium: DailyEntry[] })[];
  older?: string | null;
}
/** GET /daily/days?month=YYYY-MM: a month's started days, newest first, and the months to page to. */
export interface DailyMonth extends DailyDays {
  month: string;
  /** "October 2026". */
  label: string;
  prev: string | null;
  next: string | null;
}

// ---------------------------------------------------------------------------------------------
// Gauntlets (apps/api src/gauntlets.ts, research/GAUNTLETS.md): a fixed, ordered list of maps cleared in one attempt.
// Times in seconds (ticks x tick interval) like map boards; dates in ms since the epoch.

export type GauntletAttemptState = "open" | "finished_pending" | "complete" | "failed" | "expired" | "abandoned";

/** The 202 reply's `gauntlet` for a run submitted with ?gauntlet=. */
export interface GauntletSplitResult {
  attemptId: string;
  /** The split's index, or null: not a split (`reason`). */
  split: number | null;
  reason?: string;
  state?: GauntletAttemptState;
}

interface GauntletHead {
  slug: string;
  title: string;
  official: boolean;
  style: string;
  startsAt: number | null;
  endsAt: number | null;
  publishedAt: number | null;
  maxMs: number;
  /** permanent | weekly (Monday to Monday, `week` its Monday) | event (dated). Absent from a pre-0.0.25 server. */
  kind?: GauntletKind;
  week?: string | null;
}

export type GauntletKind = "permanent" | "weekly" | "event";

export interface GauntletListItem extends GauntletHead {
  maps: number;
  finishers: number;
  /** The world record's total (seconds), null without finishers. */
  wrTime?: number | null;
  /** Your rank and total (seconds) on it, when you have finished it. */
  me?: { rank: number; time: number } | null;
}

/** GET /gauntlets: this week's weekly, the permanent ones and events, past weeks with their winner. */
export interface GauntletHub {
  weekly: (GauntletListItem & {
    mapList: { idx: number; map: string; title: string; tier: number | null }[];
    top: { rank: number; player: ApiPlayer; time: number }[];
  }) | null;
  /** `wrPlayer`: who holds the record. Absent from a pre-0.0.34 server. */
  gauntlets: (GauntletListItem & { wrPlayer?: ApiPlayer | null })[];
  past: (GauntletListItem & { winner: { player: ApiPlayer; time: number } | null })[];
}

/** GET /gauntlets/attempts/:id/watch: an attempt to watch whole (gauntlet/watch.ts, viewer/gauntlet-layer.ts). */
export interface GauntletWatchPlan {
  attemptId: string;
  state: GauntletAttemptState;
  gauntlet: { slug: string; title: string; kind: GauntletKind; maps: number };
  player: ApiPlayer;
  totalTicks: number | null;
  realMs: number | null;
  finishedAt: number | null;
  /** In order; `mapSha256`: the build the run was played on (its replay re-simulates on that BSP). */
  splits: { idx: number; map: string; runId: string; ticks: number; time: number; mapSha256: string; verified: boolean }[];
  record: { attemptId: string; player: ApiPlayer; splits: { idx: number; time: number }[] } | null;
}

/** GET /players/:id/gauntlets. */
export interface PlayerGauntlets {
  pbs: { slug: string; title: string; kind: GauntletKind; week: string | null; attemptId?: string; rank: number; of: number; ticks: number; time: number; at: number }[];
  /** Weekly podiums (rank 1-3), latest first. */
  weeklyWins: { week: string; slug: string; title: string; rank: number; time: number }[];
}

export interface GauntletSplit {
  idx: number;
  map: string;
  runId: string;
  ticks: number;
  time: number;
}

export interface GauntletEntry {
  rank: number;
  attemptId: string;
  player: ApiPlayer;
  totalTicks: number;
  /** Sum of the splits' run times (s): the ranked total. */
  time: number;
  /** First start to last arrival (ms), shown, never ranked. */
  realMs: number;
  date: number;
  splits: GauntletSplit[];
}

export interface GauntletDetail extends GauntletHead {
  maps: { idx: number; map: string; title: string; tier: number | null; track: number }[];
  finishers: number;
  wr: GauntletEntry | null;
  /** Your gauntlet PB (null: none, or signed out). */
  me: GauntletEntry | null;
}

export interface GauntletBoard {
  slug: string;
  total: number;
  offset: number;
  entries: GauntletEntry[];
  me: GauntletEntry | null;
}

export interface GauntletAttempt {
  id: string;
  gauntlet: { slug: string; title: string; maxMs: number };
  state: GauntletAttemptState;
  step: number;
  startedAt: number;
  lastPingAt: number;
  expiresAt: number | null;
  finishedAt: number | null;
  realMs: number | null;
  totalTicks: number | null;
  maps: { idx: number; map: string; track: number }[];
  /** The map to play now (open attempts), else null. */
  next: { idx: number; map: string } | null;
  splits: (GauntletSplit & { arrivedAt: number; verified: boolean })[];
}

// ---------------------------------------------------------------------------------------------
// Profiles, ranks, cosmetics (apps/api/src/profile.ts). Formula + titles: ranking.ts; XP/achievements: progression.ts.

export interface LevelView {
  level: number;
  xp: number;
  into: number;
  need: number;
  fraction: number;
}

export interface RankView {
  /** "all" (overall) or a style id. */
  scope: string;
  points: number;
  rank: number | null;
  ranked: number;
  records: number;
  wrs: number;
  top10s: number;
  group: { id: string; name: string; color: string };
}

/** GET /players/:id/card: what the hover card adds to a board row's name, picture and marks (ui/hover-card.ts). */
export interface PlayerCardView {
  id: string;
  cosmetics: { frame: string | null; background: string | null; title: string | null };
  level: LevelView;
  rank: RankView;
  /** v0.1.0: the status they picked (profile-page.ts); null / absent otherwise. */
  status?: PageStatus | null;
  /** Top 3 records by points (distinct maps when possible), with `points` each. */
  top: RunCard[];
  /** v0.0.37: a supporter's card border and effect (supporter-looks.ts); null / absent otherwise. */
  cardBorder?: CardBorderId | null;
  cardEffect?: CardEffectId | null;
  /** v0.0.40: a supporter's hover effect (supporter-looks.ts HOVER_FX); null / absent otherwise. */
  hoverFx?: HoverFxId | null;
  /** v0.0.43: the map background while its world record is held (map-bg.ts); null / absent otherwise. */
  mapBg?: MapBgView | null;
}

/** GET /me/map-backgrounds: `maps` you can use now (newest record first), `choice` the stored one (`held` false = lost). */
export interface MapBackgrounds {
  maps: (MapBgView & { since: string })[];
  choice: { map: string; held: boolean; hero: string | null; card: string | null; dim: number } | null;
}

/** The orders of a player's runs (apps/api/src/profile.ts RUN_SORTS; newest is what it gives unasked). */
export type RunSort = "newest" | "place" | "points" | "time" | "tier" | "likes";
export interface RunsQuery {
  offset?: number;
  limit?: number;
  pbOnly?: boolean;
  style?: string | null;
  map?: string;
  sort?: RunSort;
}
export interface PlayerRuns {
  total: number;
  runs: RunCard[];
}

/** A verified run on a profile (featured, recent PBs, replay list). */
export interface RunCard {
  runId: string;
  map: string;
  tier: number | null;
  style: string;
  track: number;
  ticks: number;
  time: number;
  jumps: number;
  strafes: number;
  sync: number;
  date: string;
  rank: number | null;
  players: number | null;
  points: number | null;
  pb: boolean;
  /** Counted replay views (absent from older APIs). */
  views?: number;
  /** Hearts on the run, when it has any. */
  likes?: number;
  /** v0.0.44, featured runs: the tile's rim (feat-edge.ts), absent when none applies. */
  edge?: import("./feat-edge").FeatEdge;
  /** Its map medal (medals.ts), when it has one: the one the player holds for their best run, else what its time is good for. */
  medal?: Medal;
}

/** GET /players/:id/points: the records giving the most points on a rank board (scope "all" or a style). */
export interface PointsRecord {
  map: string;
  tier: number;
  style: string;
  track: number;
  rank: number;
  players: number;
  runId: string;
  /** Its time (absent from older APIs). */
  ms?: number | null;
  /** What the record scores on that board (Overall: style-weighted; a style: raw). */
  points: number;
  /** What it adds to the total after the per-place weighting (RECORD_WEIGHTING). */
  counted: number;
  /** What the board's WR scores: the most the board gives (absent from servers before v0.0.36). */
  wr?: number;
  medal?: Medal;
}

/** A page of a player's top points (GET /players/:id/points). `more`: rows after this page (servers from v0.0.36). */
export interface PointsPage {
  scope: string;
  records: PointsRecord[];
  offset?: number;
  more?: boolean;
}

/** One board in a compare: each side's PB there (time in ms, place, run), null for a player who hasn't finished it. */
export interface CompareBoard {
  map: string;
  tier: number;
  style: string;
  track: number;
  players: number;
  a: { ms: number; rank: number; runId: string; medal?: Medal } | null;
  b: { ms: number; rank: number; runId: string; medal?: Medal } | null;
}
/** GET /players/:id/compare/:other. */
export interface PlayerCompare {
  a: { id: string; name: string };
  b: { id: string; name: string };
  boards: CompareBoard[];
}

/** A player's overall place per day (GET /players/:id/rank-history, oldest first) and the best place held. */
export interface RankHistory {
  player: string;
  days: { day: string; rank: number; points: number }[];
  peak: { rank: number; day: string } | null;
}

/** GET /players/:id/history/:map: every finish of a player on one board, oldest first (api/src/run-history.ts). */
export interface RunHistory {
  player: string;
  map: string;
  style: string;
  track: number;
  runs: { id: string; ms: number; at: number }[];
  /** This many at the start stand apart: finishes between them and the rest were left out. 0: all are here. */
  apart: number;
  /** There are finishes on an earlier build of the map or with earlier zones. */
  older: boolean;
}

/** GET /me/gains: a run of yours where a better time gains the most points (api/src/point-gains.ts). */
export interface PointGain {
  map: string;
  tier: number;
  style: string;
  track: number;
  ms: number;
  rank: number;
  players: number;
  runId: string;
  /** What to aim for, and the medal it earns when it is one's time. */
  to: { ms: number; rank: number; medal?: Medal };
  gain: number;
}

export type CosmeticChoice = Record<"background" | "frame" | "title" | "ghost" | "trail" | "shape" | "outfit" | "knife" | "finish" | "glove" | "hilt" | "hat" | "body" | "camo" | "back" | "worn" | "hop" | "charm", string | null> & {
  /** A wig's hair colour ("#rrggbb"), kept for players who own one; absent = the default. */
  hairColor?: string | null;
  /** The ponytail's length (a whole percent, progression.ts HAIR_LENGTH), kept for wig owners; absent = 100. */
  hairLength?: number | null;
  /** A wig's highlight colour ("#rrggbb" on the highlight grid, progression.ts highlightHexOf), kept for wig owners; absent = none. */
  hairHighlight?: string | null;
  /** The Kitsune Mask over the face instead of pushed up on the side of the head; absent = pushed up. */
  maskOn?: boolean | null;
  /** The Cape's length (a percent, progression.ts CAPE_LENGTH) and colours ("#rrggbb"), kept for its owners; absent = the defaults. */
  capeLength?: number | null;
  capeColor?: string | null;
  capeLining?: string | null;
  /** The Robe's pattern (1 .. 4), whether it is tied, and its colours ("#rrggbb"), kept for its owners; absent = the defaults. */
  robePattern?: number | null;
  robeTied?: boolean | null;
  robeColor?: string | null;
  robePrint?: string | null;
  /** The charm's cord length, size, swing (whole numbers on progression.ts CHARM_* steps) and pommel place; absent = the defaults. */
  charmLength?: number | null;
  charmSize?: number | null;
  charmSwing?: number | null;
  charmPommel?: boolean | null;
  /** The sleeves drawn like the Wireframe gloves, kept for their owners; absent = the outfit's own. */
  wireSleeves?: boolean | null;
  /** Knives (with their finishes) the game swaps between (progression.ts KnifePool); absent = none. */
  knifePool?: import("./progression").KnifePool | null;
  /** The overall Number One's title colour ("#rrggbb", ranking.ts shownRankColor); absent = the title's own. */
  rankColor?: string | null;
  /** v0.0.43: the map whose world record you hold, shown as your card background while you hold it (map-bg.ts). */
  mapBg?: string | null;
};

/**
 * A player as boards, ranks, records and profiles name them. verified / creator: admin-granted marks (creators.ts),
 * decided by the server; absent from older APIs.
 */
export interface ApiPlayer extends PlayerMarks {
  playerGlow?: PlayerGlow | null;
  country?: string | null;
  id: string;
  name: string;
  avatarUrl: string | null;
  provider?: string;
}

/** GET /players/:id/recap (apps/api src/recap.ts RecapView). */
export interface RecapView {
  year: number;
  player: ApiPlayer;
  /** Their bunny colourway's colour ("#rrggbb"), or null. */
  colour: string | null;
  mine: boolean;
  recap: import("./recap").Recap | null;
  /** Finished runs in the year, and how many a recap takes. */
  runs: number;
  need: number;
}

/** Staff role the API reports for a player (progression.ts StaffRole): "owner" | "admin" | "moderator". */
export type ApiStaffRole = "owner" | "admin" | "moderator";

export interface Profile {
  /** v0.1.0: status, favourite map and section order (profile-page.ts); absent from older APIs. */
  page?: ProfilePage;
  nameBadgeSettings?: NameBadgeSettings | null;
  /** player.previousNames: names the player chose and later left, newest first (at most 5); the card shows them on hover. */
  player: ApiPlayer & { provider: string; since: string; supporterSince?: string; previousNames?: string[]; cardBorder?: CardBorderId | null; cardEffect?: CardEffectId | null; hoverFx?: HoverFxId | null; mouse?: import("./mouse-settings").MouseSettings & { updatedAt?: number } | null };
  /**
   * Your own profile while you boost the Discord server: the "Show booster badge" switch (Edit card → Badges). null /
   * absent otherwise (older APIs too).
   */
  boosterSettings?: { show: boolean } | null;
  /**
   * Your own profile while you're a supporter: the name colour (null = white), the "Show supporter badge" switch and the
   * About page listing (Edit card → Name, Badges). null / absent otherwise.
   */
  supporterSettings?: SupporterSettings | null;
  /** Staff role ("owner" / "admin"), decided by the server; null / absent (older APIs) = none. */
  role?: ApiStaffRole | null;
  /** The viewer is this player. */
  mine: boolean;
  /** Profile links the player shows (URLs built by the server from allowlisted domains). Absent from older APIs. */
  links?: ProfileLink[];
  /** Your own profile: the link editor's state (Customise → Links). */
  linkSettings?: LinkSettings | null;
  level: LevelView;
  rank: RankView;
  styles: RankView[];
  /** How many map medals of each kind in all styles; Normal's per tier (index 0: maps without one), and the other styles' that have any. Absent from older APIs. */
  medals?: Record<Medal, number> & { tiers: MedalFour[]; styles?: Record<string, MedalFour> };
  stats: {
    clearsByTier: number[];
    rankedByTier: number[];
    maps: number;
    pbs: number;
    wrs: number;
    top10s: number;
    bonuses: number;
    runs: number;
    jumps: number;
    /** Seconds on the clock in verified finishes (Clocked In / Overtime). */
    seconds: number;
    /** Seconds actually played (apps/api src/playtime.ts): the card's "12.4h played". */
    playtime: number;
    replayViews: number;
    styleMaps: Record<string, number>;
    clearedMaps: string[];
  };
  /** The author names staff linked to this player and the maps carrying them (apps/api src/mappers.ts); null when not a mapper. */
  mapper?: { authors: string[]; maps: { name: string; title: string; tier: number | null; ranked: boolean; author: string }[] } | null;
  /**
   * Followers / following / friends (apps/api src/social.ts followCounts); `you`: how a signed-in visitor stands with
   * this player. Absent from older APIs.
   */
  social?: ProfileSocial;
  cosmetics: CosmeticChoice;
  /**
   * v0.0.43 (absent while the server's MAP_BG is off): the map background while its world record is held for this
   * viewer (map-bg.ts), null = none. Your own profile: mapBgChoice, the stored map, held or not.
   */
  mapBg?: MapBgView | null;
  mapBgChoice?: string | null;
  badges: string[];
  /** map: where the run that earned it was (absent when no run did: level-ups, community rewards, older records). */
  /** `past`: given for older runs when its set arrived (v0.1.0), not earned on a run just now. */
  achievements: { id: string; unlockedAt: string; map?: string; past?: boolean }[];
  /** How many players have each achievement (achievement-share.ts): all of them on your own profile, the earned ones on someone else's. null / absent: not counted yet. */
  achievementShares?: import("./achievement-share").AchievementShares | null;
  /** Owner only: [current, goal] for locked achievements. */
  progress: Record<string, [number, number]> | null;
  /**
   * Your own profile: unlock notices already shown on any device (notices.ts; ui/unlocks.ts celebrates nothing in it).
   * null / absent: unknown (someone else's profile, an older API, or it couldn't be read).
   */
  notices?: string[] | null;
  featured: RunCard[];
  /** No picks saved: featured = best records by points. */
  featuredAuto: boolean;
  recentPBs: RunCard[];
  suggestions: { map: string; tier: number; reason: string }[];
}

export interface RankEntry extends RankView {
  player: ApiPlayer & { provider: string };
  level: number;
  title: string | null;
}

export interface RankBoard {
  scope: string;
  total: number;
  entries: RankEntry[];
  me: RankEntry | null;
  /** First row returned (differs from the request only with `around`). Absent from older APIs. */
  offset?: number;
  /** The row just above the page (for "points to the next place"); null on the first page. */
  above?: RankEntry | null;
  /** With `q`: the search echoed back and how many players match. */
  query?: string;
  matches?: number;
}

export interface MapSummary {
  name: string;
  title: string;
  author: string;
  thumbnailUrl: string | null;
  /** Ranked boards exist for this map (zones pinned). */
  ranked: boolean;
  tier: number | null;
  /** `id`: the holder's player id (absent from older APIs). */
  wr: { player: string; time: number; id?: string | null } | null;
  /** Players on the main-track board in this style (absent from older APIs). */
  runners?: number;
  /** When the map came to bunnyhop.lol, ms (absent from older APIs). */
  added?: number;
  /** Hearts on the map, when it has any (apps/api src/map-likes.ts). */
  likes?: number;
  /** The medal times in ms of the style asked for, Diamond first (map-medals.ts medalTimes reads them). Absent: it has none there. */
  medals?: [diamond: number | null, gold: number, silver: number, bronze: number];
}

/** Per style, the medal times of every map a list or a map's page was read for (map-medals.ts). */
export const readMedalTimes = new Map<string, Map<string, MedalTimes>>();
export function noteMedals(m: MapSummary, style: string): void {
  let of = readMedalTimes.get(style);
  if (!of) readMedalTimes.set(style, (of = new Map()));
  const t = m.medals;
  const isTime = (ms: unknown, i: number): boolean => Number.isFinite(ms) || (i === 0 && ms === null);
  if (Array.isArray(t) && t.length === 4 && t.every(isTime)) of.set(m.name, { diamond: t[0], gold: t[1], silver: t[2], bronze: t[3] });
  else of.delete(m.name);
}

/** GET /records/wrs: the home screen's recent world records (apps/api/src/recent-wrs.ts), newest first, every style. */
export interface RecentWr {
  runId: string;
  map: string;
  /** The map's tier (clamped), null: unrated. */
  tier: number | null;
  thumbnailUrl: string | null;
  style: string;
  time: number;
  ticks: number;
  /** ISO date the run was set. */
  date: string;
  /** Hearts on the run, when it has any. */
  likes?: number;
  player: ApiPlayer;
  medal?: Medal;
}
/** One of the runs most liked this week, in the same answer (apps/api src/most-liked.ts): `week` of its `likes` are this week's. */
export interface WeekRun extends RecentWr {
  /** The record of its board: the medal wears the crown. */
  rank?: 1;
  track: number;
  likes: number;
  week: number;
}

/** Where a live stream is (apps/api src/live.ts): the platforms /live posts for. */
export type LivePlatform = "twitch" | "youtube" | "tiktok";

/**
 * GET /live: a player streaming right now (a Streamer on the Discord server, linked to their bunnyhop.lol account).
 * The url is the platform's own (twitch.tv, youtube.com, tiktok.com), built by the server from the profile's handle.
 */
export interface LiveStream {
  player: ApiPlayer;
  platform: LivePlatform;
  url: string;
  /** The stream's title (Twitch's, or what the streamer typed with /live), null: none. */
  title: string | null;
  /** The category Twitch reports ("Counter-Strike: Source"), null: unknown. */
  game: string | null;
  /** When it started (ms). */
  startedAt: number;
}

/** GET /maps/:name — summary plus the current build and its pinned (ranked) zone set. */
export interface MapDetail extends MapSummary {
  gamebananaId: number | null;
  license: string | null;
  sha256: string | null;
  size: number | null;
  /** Canonical zones JSON ({ map, zones }, see zones.ts) pinned for ranked runs, or null (unranked). */
  zones: unknown | null;
  /** Tracks of the pinned zone set: 0 = main, N = bonus N. Each has its own board (leaderboard opts.track). */
  tracks: number[];
}

/** GET /servers row (apps/api/src/rooms/routes.ts). */
export interface ServerListing {
  id: string;
  name: string;
  region: string;
  tiers: [number, number];
  maxPlayers: number;
  timeLimitMinutes: number;
  /** The room answered (false: shown greyed out). */
  online: boolean;
  players: number;
  map: string | null;
  tier: number | null;
  /** Time left on the current map when listed (ms); null while changing / offline. */
  timeLeftMs: number | null;
  /** Map the room is switching to right now, if any. */
  changing: string | null;
  /**
   * Everyone in the room, first to join first, each as the room's scoreboard shows them to the others (`players` has the
   * count). Absent from an offline room and from older APIs: the row then has just its count.
   */
  who?: ListingPerson[];
  /**
   * (0.0.44) A Daily room: it plays the day's Daily Challenge map all day (net/protocol.ts RoomDaily). Absent from every
   * other room.
   */
  daily?: RoomDaily;
}

/** A player in ServerListing.who (apps/api/src/rooms/who.ts): only what differs from a plain player is there. */
export interface ListingPerson extends PlayerMarks {
  id: string;
  name: string;
  /** Their public picture; absent: the default bunny their id picks. */
  avatarUrl?: string;
}

/** A private lobby as an invite shows it (GET /lobbies/:id, POST /lobbies; apps/api/src/rooms/room.ts LobbyInfo). */
export interface LobbyInfo {
  id: string;
  name: string;
  region: string;
  hostId: string;
  hostName: string;
  map: string | null;
  tier: number | null;
  /** The map it is switching to right now (join on that one). */
  changing: string | null;
  players: number;
  maxPlayers: number;
  createdAt: number;
}

// --- friends (apps/api src/social.ts) ---

export interface ProfileSocial {
  followers: number;
  following: number;
  friends: number;
  you?: { following: boolean; followsYou: boolean; blocked: boolean };
}
export type FollowList = "followers" | "following" | "friends";

/** Where a friend is (a private lobby comes without its id: friends ask to join). */
export type FriendWhere =
  | { k: "menu" }
  | { k: "solo"; map: string; style?: string }
  | { k: "server"; id: string; name?: string; map?: string }
  | { k: "lobby"; map?: string }
  | { k: "replay"; map?: string };

export interface Friend extends ApiPlayer {
  since: number;
  where: FriendWhere | null;
  lastSeen: number | null;
  unread: number;
  /** You muted them: no badge or notice from them. */
  muted?: boolean;
}

/** Who may send you challenges (apps/api src/run-cards.ts); "nobody" turns messages off too. */
export type Contact = "everyone" | "friends" | "nobody";

/** A run's hearts as you see them (GET / POST /runs/:id/like, apps/api src/run-likes.ts). */
export interface RunLike {
  likes: number;
  liked: boolean;
  /** Your own run: its count is only to read. */
  own?: boolean;
}

/** One of your runs and who likes it (GET /me/inbox?likes=1): one row a run, however many do. */
export interface LikedRun {
  run: { id: string; map: string; tier: number | null; style: string; track: number; time: number; medal?: Medal };
  likes: number;
  /** The newest, at most three. */
  players: ApiPlayer[];
  at: number;
  unread: boolean;
}

/** A run sent to a player, or a challenge to beat it (GET /me/inbox?cards=1, {t:"card"} on the social socket). */
export interface RunCardMsg {
  id: number;
  kind: "run" | "challenge";
  /** You sent it (challenges only). */
  mine: boolean;
  at: number;
  /** The other player: who sent it, or who it went to. */
  player: ApiPlayer;
  run: { id: string; map: string; tier: number | null; style: string; track: number; time: number; rank: number | null; by: { id: string; name: string } | null; medal?: Medal };
  state: "sent" | "open" | "beaten" | "over" | "gone";
  expiresAt: number | null;
  /** Challenges: the best verified time on the board since it was sent. */
  best: { time: number; run: string } | null;
  /** Received ones: your PB there, seconds. */
  yours: number | null;
  unread: boolean;
}

/** A world record of yours somebody took (GET /me/losses; apps/api src/record-losses.ts). Main course only. */
export interface LostRecord {
  map: string;
  tier: number | null;
  thumbnailUrl: string | null;
  style: string;
  at: number;
  /** Who took it, and their time there now. */
  player: ApiPlayer;
  run: { id: string; time: number };
  /** Your time there, seconds. */
  yours: number;
}
/** Newest first (30 at most, `total` counts them all). `at`: hand it back to lossesSeen. */
export interface LostRecords {
  at: number;
  total: number;
  losses: LostRecord[];
}

/** GET /players/:id/common: the boards you and they both have a time on, closest first. */
export interface PlayerCommon {
  player: string;
  ahead: number;
  behind: number;
  level: number;
  boards: { map: string; tier: number; style: string; track: number; players: number; you: { ms: number; rank: number; runId: string; medal?: Medal }; them: { ms: number; rank: number; runId: string; medal?: Medal } }[];
}

export interface FriendsView {
  appearOffline: boolean;
  /** Absent from older APIs. */
  contact?: Contact;
  /** Signed in (guests can't send messages). */
  canMessage: boolean;
  friends: Friend[];
  /** You follow them; they don't follow you back. */
  following: (ApiPlayer & { since: number; muted?: boolean })[];
  /** They follow you; you don't follow back. */
  followers: (ApiPlayer & { since: number })[];
  blocked: { id: string; name: string }[];
  unreadNotes: number;
}

export type DmKind = "text" | "map" | "replay" | "profile" | "lobby";
export interface Dm {
  id: number;
  from: string;
  to: string;
  kind: DmKind;
  body: string;
  ref: string | null;
  at: number;
  read: boolean;
}
export interface Conversation {
  with: { id: string; name: string };
  friends: boolean;
  messages: Dm[];
  more: boolean;
}

export type NoteFilter = "all" | "invites" | "friends" | "records";
export interface Note {
  id: number;
  kind: "follow" | "invite" | "ask" | "beat";
  at: number;
  read: boolean;
  actor: ApiPlayer;
  data: Record<string, unknown> | null;
  expired?: boolean;
  /** You follow the actor (follow notes: "Follow back"). */
  following?: boolean;
}
export interface NotesView {
  notes: Note[];
  unread: number;
  more: boolean;
}

export const API_URL: string | null = ((import.meta.env?.VITE_API_URL as string | undefined) || null)?.replace(/\/+$/, "") ?? null;

export class ApiUnavailable extends Error {
  constructor() {
    super("API unavailable");
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    /** The whole error body (extra fields such as a name `suggestion` or `attemptsLeft`). */
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function base(): string {
  if (API_URL === null) throw new ApiUnavailable();
  return API_URL;
}

/** Only handlers calling requestOrigin() need device headers. Diagnostics carry components in their body;
 * gifting's "fingerprint" is its transaction target JSON, not a browser fingerprint. */
/** `answerMs`: give up (ApiUnavailable) when the server hasn't started to answer by then. Default: no limit. */
type ApiRequestInit = RequestInit & { device?: boolean; answerMs?: number };
/** For what a page waits on before it can show anything (a replay, room, lobby or gauntlet link). */
const PAGE_ANSWER_MS = 15_000;
async function withDevice(init: ApiRequestInit): Promise<RequestInit> {
  const { device, answerMs: _limit, ...plain } = init;
  if (!device) return plain;
  const h = new Headers(plain.headers);
  for (const [k, v] of Object.entries(await deviceHeaders())) h.set(k, v);
  return { ...plain, headers: h };
}

/**
 * Writes sent from this page (anything but GET / HEAD, counted as they go out): a read shared between screens
 * (account-state.ts profileFor, shared-reads.ts) is reused only while no write went out after it was asked.
 */
let writes = 0;
const countWrite = (init: RequestInit) => {
  const m = (init.method ?? "GET").toUpperCase();
  if (m !== "GET" && m !== "HEAD") writes++;
};

/** Optional ownership fence around the actual fetch, after asynchronous headers. */
export type RequestDispatch = ((send: () => Promise<Response>) => Promise<Response>) & {current?:()=>boolean};
/** Recheck ownership after a streamed body, before any API cache effects. */
export async function readOwnedJson(res:Response,dispatch?:RequestDispatch,init?:ApiRequestInit):Promise<unknown> {
  const body=await (init?readBody(res,init):res.json().catch(()=>null));
  if(dispatch?.current&&!dispatch.current())throw new Error("Account changed. Reopen this profile.");
  return body;
}

async function request(path: string, init: ApiRequestInit = {}, dispatch?: RequestDispatch): Promise<Response> {
  countWrite(init);
  let res: Response;
  const ctl = init.answerMs ? new AbortController() : null;
  const limit = ctl && setTimeout(() => ctl.abort(), init.answerMs);
  try {
    const url = base() + path;
    const prepared = { credentials: "include" as const, ...(await withDevice(init)), ...(ctl ? { signal: ctl.signal } : {}) };
    const send = () => fetch(url, prepared);
    res = await (dispatch ? dispatch(send) : send());
  } catch (e) {
    if (e instanceof ApiUnavailable) throw e;
    throw new ApiUnavailable();
  } finally {
    if (limit) clearTimeout(limit);
  }
  if (res.status >= 500) throw new ApiUnavailable();
  return res;
}

/**
 * A read whose body never came whole: the connection dropped, or the screen that asked moved on and aborted it (the map
 * list, map after map). No answer, like a failed request; as `null` it passed for one, was kept for 30 s
 * (shared-reads.ts) and broke whoever opened it. An empty body and a real JSON null stay null.
 */
async function readBody(res: Response, init: ApiRequestInit): Promise<unknown> {
  try {
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } catch {
    if (res.ok && (init.method ?? "GET").toUpperCase() === "GET") throw new ApiUnavailable();
    return null;
  }
}

async function json<T>(path: string, init: ApiRequestInit = {}, dispatch?: RequestDispatch): Promise<T> {
  const res = await request(path, init, dispatch);
  const body = (await readOwnedJson(res, dispatch, init)) as (T & { error?: string; message?: string }) | null;
  if (!res.ok) throw new ApiError(res.status, body?.error ?? "error", body?.message ?? `HTTP ${res.status}`, (body ?? {}) as Record<string, unknown>);
  return body as T;
}

/** Like json(), but 5xx answers with an error body (email_failed, email_unavailable) become ApiErrors too. */
async function jsonOr5xx<T>(path: string, init: ApiRequestInit, dispatch?:RequestDispatch): Promise<T> {
  countWrite(init);
  let res: Response;
  try {
    const prepared=await withDevice(init);
    const send=()=>fetch(base()+path,{credentials:"include",...prepared});
    res=await (dispatch?dispatch(send):send());
  } catch (e) {
    if (e instanceof ApiUnavailable) throw e;
    throw new ApiUnavailable();
  }
  const body = (await readOwnedJson(res, dispatch, init)) as (T & { error?: string; message?: string }) | null;
  if (!res.ok) {
    if (!body?.error) throw new ApiUnavailable();
    throw new ApiError(res.status, body.error, body.message ?? `HTTP ${res.status}`, body as Record<string, unknown>);
  }
  return body as T;
}

const post = (body?: unknown, device = false): ApiRequestInit => ({
  device,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

// ---------------------------------------------------------------------------------------------
// Who's playing. Only the server's explicit "no session" (GET /me answering null, twice for a browser that was signed in
// to an account) means signed out; a failed request (offline, 5xx, a cut-off body) never does. Until an answer comes the
// player is the last one this browser saw (lastKnownMe), so the account chip doesn't flip to "guest" over a blip.
// The decision itself: me-rules.ts.

const LAST_ME_KEY = "bunnyhop:last-me";
/** The player this browser last had a confirmed answer for (public fields only); null if none or signed out. */
export function lastKnownMe(): User | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_ME_KEY) ?? "null") as Partial<User> | null;
    if (!v || typeof v.id !== "string" || typeof v.name !== "string" || typeof v.provider !== "string") return null;
    return { id: v.id, name: v.name, avatarUrl: typeof v.avatarUrl === "string" ? v.avatarUrl : null, provider: v.provider };
  } catch {
    return null;
  }
}

function rememberMe(u: User | null): void {
  try {
    if (u) localStorage.setItem(LAST_ME_KEY, JSON.stringify({ id: u.id, name: u.name, avatarUrl: u.avatarUrl, provider: u.provider }));
    else localStorage.removeItem(LAST_ME_KEY);
  } catch {
    /* storage blocked */
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let guestRefusedUntil = 0;

/**
 * One GET /me with a definite answer: the player, or null for "no session". Anything else throws (ApiUnavailable: no
 * answer; ApiError: a 4xx), including a 200 whose body isn't JSON (cut off): that's not the server saying null.
 */
async function askMe(): Promise<User | null> {
  const res = await request("/me", { cache: "no-store" });
  if (!res.ok) throw new ApiError(res.status, "error", `HTTP ${res.status}`);
  let body: unknown;
  try {
    body = JSON.parse(await res.text());
  } catch {
    throw new ApiUnavailable();
  }
  if (body === null) return null;
  if (body && typeof body === "object" && typeof (body as User).id === "string") return body as User;
  throw new ApiUnavailable();
}

let meCache: Promise<User | null> | null = null;
/** The last me() answer was the remembered player because the API couldn't be reached (account-state.ts re-checks). */
let meStale = false;

/** Sets the cached player (after a rename, sign-in, unlink, ...). */
function setMe(u: User | null): void {
  meCache = Promise.resolve(u);
  meStale = false;
  rememberMe(u);
}

/**
 * The Wavedash build's sign-in: the player's Wavedash JWT for a session. null: carry on like the site (no Wavedash
 * player, or the API turned the token down for good). A failure that may pass (offline, 5xx, rate limited, the SDK
 * slow to answer) throws, so me() keeps no guest and tries again later (account-state.ts recheckLater) rather than
 * starting this player as a guest. Once it has answered, later me() calls in the page (after a sign-in or sign-out
 * there) ask GET /me like the site.
 */
let wavedashDone = false;
async function wavedashSession(): Promise<User | null> {
  if (wavedashDone) return null;
  // A few quick tries in place (a slow SDK, a blip): the player shouldn't sit signed out for the recheck's 5 s+.
  for (let attempt = 0; ; attempt++) {
    try {
      const c = await wavedashCredentials();
      if (!c) return ((wavedashDone = true), null);
      const r = await json<{ user: User; outcome: string }>("/auth/wavedash", post(c, true));
      wavedashDone = true;
      return r.user;
    } catch (e) {
      if (e instanceof ApiError && e.status !== 429 && e.status < 500) return ((wavedashDone = true), null);
      if (attempt >= 3) throw new ApiUnavailable();
      await sleep(1000 * 2 ** attempt);
    }
  }
}

/**
 * Wavedash build: the player has a Wavedash account, so the game never starts them as a guest (a guest would lose the
 * name and progress to the account, and counts against the network's guest limit): until the account signs in, the
 * player is "not answered yet" and me() tries again.
 */
const wavedashPlayer = () => WAVEDASH && !!wavedashUserId();

export const api = {
  async personalBests(after: string | null = null): Promise<{ user: string; pbs: import("./pb").ServerPB[]; next: string | null }> {
    return json(`/me/pbs${after ? `?after=${encodeURIComponent(after)}` : ""}`);
  },
  /** Your live place and time on every style's board of a map's track. */
  async myPlaces(map: string, track: number): Promise<{ places: Record<string, { rank: number; ms: number }> }> {
    return json(`/me/places/${encodeURIComponent(map)}${track ? `?track=${track}` : ""}`);
  },
  available(): boolean {
    return API_URL !== null;
  },
  /** How many writes this page has sent (see countWrite): a cached read asked before the last one may be stale. */
  writes(): number {
    return writes;
  },
  /**
   * The current player; issues a guest identity on first visit. Never throws: without an answer from the API (offline,
   * 5xx) it's the last player this browser had (lastKnownMe, possibly null) and meStale() is true until one comes.
   */
  async me(): Promise<User | null> {
    if (!api.available()) return null;
    if (!meCache) {
      // The Wavedash build signs in with the player's Wavedash account first (no guest is made for them); without one
      // (no SDK, a signed-out Wavedash visitor, the API refusing) it carries on like the site.
      const platform = WAVEDASH ? wavedashSession() : Promise.resolve(null);
      const pending: Promise<User | null> = platform.then((signedIn) => signedIn ?? resolveMe<User>({
        ask: askMe, transient: (e) => e instanceof ApiUnavailable,
        guest: () => {
          // A superseded lookup must never replace a newly signed-in session with a guest cookie.
          if (meCache !== pending || wavedashPlayer() || Date.now() < guestRefusedUntil) throw new ApiUnavailable();
          return json<User>("/auth/guest", post({ ref: landingRef(), ...(TOUCH_PLAY && !phoneAgent(navigator.userAgent) ? { phone: phoneReport() } : {}) }, true)).catch((e: unknown) => {
            if (e instanceof ApiError && e.status === 429) guestRefusedUntil = Date.now() + GUEST_REFUSED_MS;
            throw e;
          });
        }, known: lastKnownMe,
        forget: () => { if (meCache === pending) rememberMe(null); }, wait: sleep,
      })).then(
        (u) => {
          if (meCache === pending) { meStale = false; rememberMe(u); }
          return u;
        },
        () => {
          if (meCache === pending) { meCache = null; meStale = true; }
          return lastKnownMe();
        },
      );
      meCache = pending;
    }
    return meCache;
  },
  /** The last me() came from memory, not from the server (it couldn't be reached). */
  meStale(): boolean {
    return meStale;
  },
  /** Sets the cached player after an account change made in the page (account-state.ts accountChanged). */
  setMe(u: User | null): void {
    setMe(u);
  },
  /**
   * Full-page navigation target for "Save progress with Discord". Returns to `returnTo` with ?login=discord or
   * ?login_error=… (The community server rewards need nothing here: the API's bot looks the account up on sign-in.)
   */
  /** The phone app's Discord sign-in: the code its browser came back with, and this page's secret (platform/app-signin.ts). */
  async appSignIn(code: string, verifier: string): Promise<void> {
    await json("/auth/discord/app", post({ code, verifier }));
  },
  discordLoginUrl(returnTo: string): string {
    return `${base()}/auth/discord/login?returnTo=${encodeURIComponent(returnTo)}`;
  },
  /**
   * Sets the display name (rules: moderation/names.ts). Throws ApiError 400 <problem> (too_short, charset, blocked,
   * reserved, ...), 409 "taken" / "held" (body.suggestion; registered players), 429 "rename_limit". Guests asking for a
   * taken name get a numbered variant: the result has nameAdjusted. oldNameHeld: the name left behind is kept for them.
   */
  async setMouseSettings(mouse: import("./mouse-settings").MouseSettings, dispatch?: RequestDispatch): Promise<import("./mouse-settings").MouseSettings> {
    return json("/me/mouse", post(mouse), dispatch);
  },
  async countrySettings(): Promise<{ country: string | null; detected: string | null }> {
    return json("/me/country");
  },
  async setCountry(country: string | null, dispatch?: RequestDispatch): Promise<{ country: string | null }> {
    return json("/me/country", post({ country }), dispatch);
  },
  async setDisplayName(name: string, dispatch?: RequestDispatch): Promise<User> {
    // Without a session the server would make a guest for the name: a Wavedash player names their account instead.
    if (wavedashPlayer() && !(await api.me())) throw new ApiUnavailable();
    const user = await json<User>("/me/name", post({ name }), dispatch);
    setMe(user);
    return user;
  },
  /** What saving `name` would do (live validation while typing). */
  async checkName(name: string): Promise<NameCheck> {
    return json<NameCheck>(`/names/check?name=${encodeURIComponent(name)}`, { cache: "no-store" });
  },
  /** Sign-in methods the server offers. */
  async providers(): Promise<{ discord: boolean; email: boolean }> {
    return json("/auth/providers");
  },
  /**
   * Public site config: the community Discord invite (null = none, hide the links), and whether the community server's
   * membership rewards can be earned (false / absent: hide them). `phones` false: the Mobile beta is off for now.
   */
  async config(): Promise<{ discordInvite: string | null; discordMembership?: boolean; phones?: boolean }> {
    return json("/config");
  },
  /** Profile links (Customise → Links): handles per platform + "show on my profile". */
  async links(): Promise<LinkSettings> {
    return json("/me/links", { cache: "no-cache" });
  },
  /** Strict: 400 bad_links names the platform (`body.platform`) and what's wrong. */
  async saveLinks(s: Partial<LinkSettings>, dispatch?: RequestDispatch): Promise<LinkSettings> {
    return json("/me/links", post(s), dispatch);
  },
  /** The "Show booster badge" switch; `boosting`: the badge would show now (the bot's latest read). */
  async saveBooster(show: boolean, dispatch?: RequestDispatch): Promise<{ show: boolean; boosting: boolean }> {
    return json("/me/booster", post({ show }), dispatch);
  },
  /** Your support (Settings → Account, the Support page). 401 without a session. */
  async mySupport(): Promise<MySupport> {
    return json("/me/supporter", { cache: "no-store" });
  },
  async giftWallet(): Promise<GiftWallet> {
    return json("/me/gifts", { cache: "no-store" });
  },
  async giftPreview(target: GiftTarget, dispatch?: RequestDispatch): Promise<GiftPreview> {
    return json("/me/gifts/preview", post(target), dispatch);
  },
  async sendGifts(target: GiftTarget, requestId: string, maxCost: number, dispatch?: RequestDispatch): Promise<GiftDelivery> {
    return json("/me/gifts", post({ ...target, requestId, maxCost }), dispatch);
  },
  async myNameBadges(): Promise<NameBadgeSettings> {
    return json("/me/name-badges", { cache: "no-store" });
  },
  async saveNameBadges(settings: { nameBadges: string[]; gifterColors?: string[]; gifterAnimated?: boolean }, dispatch?: RequestDispatch): Promise<NameBadgeSettings> {
    return json("/me/name-badges", post(settings), dispatch);
  },
  /** May this player send stage zones for `map` (Contributors and zones.review staff; apps/api/src/zone-proposals.ts). */
  async zoneAccess(map: string): Promise<{ allowed: boolean; reason?: string; sha256?: string; base?: string }> {
    return json(`/zones/access?map=${encodeURIComponent(map)}`, { cache: "no-store" });
  },
  /** Sends stage zones to staff (!zones, zone-editor.ts stages mode). ApiError: not_zoner, outdated_map_version, rate_limited, bad_request. */
  async proposeStages(p: { map: string; sha256: string; base: string | null; stages: unknown[]; note?: string }): Promise<{ id: number; stages: number }> {
    return json("/zones/proposals", post(p));
  },
  /** A supporter's name look, badge switch, About listing (403 not_supporter for everyone else). */
  async saveSupporter(s: Partial<Pick<SupporterSettings, "nameColor" | "nameEffect" | "nameColor2" | "nameFont" | "nameStyle" | "avatarDeco" | "cardBorder" | "cardEffect" | "hoverFx" | "showBadge" | "showOnBoard" | "playerGlow">>, dispatch?: RequestDispatch): Promise<SupporterSettings> {
    return json("/me/supporter", post(s), dispatch);
  },
  /**
   * A Stripe Checkout page for a one-time payment of `amountCents` (the Support page sends the player there). ApiError:
   * signin_required (guests), bad_amount, payments_closed, rate_limited, checkout_failed.
   */
  async supportCheckout(amountCents: number, dispatch?: RequestDispatch): Promise<{ url: string }> {
    // checkout_failed (502) and payments_closed (503) carry their message: show it rather than "offline".
    return jsonOr5xx("/support/checkout", post({ amountCents }), dispatch);
  },
  /** The About page's thank-you list (names of supporters who opted in). */
  async supporters(): Promise<{ names: string[]; top: TopSupporter[] }> {
    return json("/supporters");
  },
  /** Your sign-in methods, unlink rules, renames left, onboarding. 401 without a session. */
  async account(): Promise<AccountView> {
    return json<AccountView>("/me/account", { cache: "no-store" });
  },
  /** Removes a sign-in method (refused for the last one: ApiError 400 "last_method"). A password needs `current` (or the recovery window). */
  async unlink(provider: SignInMethod["provider"], current?: string, dispatch?: RequestDispatch): Promise<AccountView> {
    const v = await jsonOr5xx<AccountView>("/me/unlink", post({ provider, current }), dispatch);
    setMe(v.user);
    return v;
  },
  /**
   * Signs in with a name or email and a password. ApiError: invalid_login (the one answer for a wrong name or password),
   * turnstile_required (body.siteKey: pass the check and send its token), turnstile_unavailable, password_capacity (both:
   * the message points elsewhere), rate_limited, auth_busy.
   */
  async passwordLogin(login: string, password: string, turnstile?: string): Promise<{ user: User; outcome: "linked" | "signed_in" | "merged" | "created"; aliasUsed?: boolean }> {
    const r = await jsonOr5xx<{ user: User; outcome: "linked" | "signed_in" | "merged" | "created"; aliasUsed?: boolean }>("/auth/password/login", post({ login, password, turnstile }, true));
    setMe(r.user);
    return r;
  },
  /**
   * Sets this player's password. Changing one needs `current`, unless the session is in its recovery window.
   * ApiError: password_short, password_long, password_name, password_breached, name_required, wrong_password,
   * rate_limited, auth_busy.
   */
  async setPassword(password: string, current?: string): Promise<AccountView> {
    const v = await jsonOr5xx<AccountView>("/me/password", post({ password, current }, true));
    setMe(v.user);
    return v;
  },
  /** Emails a 6-digit code + link. ApiError: bad_email, rate_limited, email_busy, email_failed, undeliverable, email_unavailable. */
  async emailStart(email: string, returnTo = appHref()): Promise<EmailStart> {
    return jsonOr5xx<EmailStart>("/auth/email/start", post({ email, returnTo }));
  },
  /**
   * Verifies the code (this browser) or a link token. ApiError: bad_code (body.attemptsLeft), code_expired, link_expired,
   * confirm_switch (409: a link this browser didn't ask for would leave its player; body.email masked, body.current;
   * re-post with confirm: true after asking).
   */
  async emailVerify(v: { code: string } | { token: string; confirm?: boolean }): Promise<{ user: User; outcome: "linked" | "signed_in" | "merged" | "created"; keptGuest?: boolean }> {
    const r = await json<{ user: User; outcome: "linked" | "signed_in" | "merged" | "created"; keptGuest?: boolean }>("/auth/email/verify", post(v, true));
    setMe(r.user);
    return r;
  },
  /** Settings saved with the account (platform/settings-sync.ts): the Settings document, or null. */
  async savedSettings(): Promise<{ doc: unknown; updatedAt?: number }> {
    return json("/me/settings", { cache: "no-store" });
  },
  async saveSettings(doc: unknown): Promise<{ updatedAt: number }> {
    return json("/me/settings", post({ doc }));
  },
  async onboarding(): Promise<OnboardingState> {
    return json<OnboardingState>("/me/onboarding", { cache: "no-store" });
  },
  /** Records finished steps; done: true = finished/skipped, false = show it again. */
  async saveOnboarding(o: { steps?: Record<string, boolean>; done?: boolean }): Promise<OnboardingState> {
    return json<OnboardingState>("/me/onboarding", post(o));
  },
  /** Discord-linked players: show (or hide) their Discord avatar publicly. Off by default; there are no uploads. */
  async setUseDiscordAvatar(on: boolean, dispatch?: RequestDispatch): Promise<User> {
    const user = await json<User>("/me/avatar", post({ useDiscord: on }), dispatch);
    setMe(user);
    return user;
  },
  /** Ends the session (everywhere: on every device); the next me() issues a fresh guest. */
  async logout(everywhere = false, dispatch?: RequestDispatch): Promise<void> {
    // A guarded native dialog must finish its captured session request before
    // clearing account memory; an old response cannot log out a new identity.
    if (api.available()) await request("/auth/logout", post(everywhere ? { everywhere: true } : {}), dispatch);
    meCache = null;
    rememberMe(null);

  },
  /** Forget the cached player (after signing in elsewhere in the page). */
  forgetMe(): void {
    meCache = null;
  },
  /** All maps; `wr` is the main-track world record in `style`. */
  async reportPlaytime(seconds:number,dispatch?:RequestDispatch):Promise<unknown> {
    return json("/me/playtime",post({seconds}),dispatch);
  },
  /**
   * `sync`: the player's average sync over their Normal PB runs, sent for your own stats and for a player who shows it
   * on their profile (else null). `syncPublic`: your own stats only, the "Show average sync on my profile" switch.
   */
  async playerStats(id: string): Promise<{ totals: { verifiedRuns: number; jumps: number; playtimeSeconds: number; runTimeMs: number; mapsCompleted: number; likes?: number }; styles: { style: string; runs: number; maps: number }[]; maps: { map: string; runs: number }[]; activity: { at: number; runs: number }[]; sync?: { avg: number; runs: number } | null; syncPublic?: boolean }> {
    return json(`/players/${encodeURIComponent(id)}/stats`);
  },
  /** "Show average sync on my profile" (Stats, Your stats): off by default. */
  async saveSyncPublic(show: boolean): Promise<{ show: boolean }> {
    return json("/me/sync", post({ show }));
  },
  async statBoard(board: StatBoardId, opts: BoardReadOptions = {}, init: RequestInit = {}): Promise<StatBoardPage> {
    const p = new URLSearchParams();
    for (const [key, value] of Object.entries(opts)) if (value !== undefined) p.set(key, String(value));
    return json(`/stats/boards/${board}?${p}`, init);
  },
  async stats(): Promise<GameStats> {
    return json("/stats", { cache: "no-store" });
  },
  async maps(style = "autohop"): Promise<MapSummary[]> {
    const list = await json<MapSummary[]>(`/maps?style=${encodeURIComponent(style)}`);
    for (const m of list) noteMedals(m, style);
    return list;
  },
  /** Linked author names -> the player (apps/api src/mappers.ts), keyed by the lowercased author. */
  async mappers(): Promise<Record<string, { author: string; id: string; name: string }>> {
    return (await json<{ authors: Record<string, { author: string; id: string; name: string }> }>("/mappers")).authors;
  },
  /** Standing world records set lately, every style, newest first (the home screen's list). */
  /** `liked`: with the runs most liked this week (an older API leaves them out). */
  async recentWrs(limit = 8, liked = false): Promise<{ at: number; records: RecentWr[]; liked?: WeekRun[] }> {
    return json<{ at: number; records: RecentWr[]; liked?: WeekRun[] }>(`/records/wrs?limit=${limit}${liked ? "&liked=1" : ""}`);
  },
  /** Players streaming right now (the home screen's Live now, the LIVE marks in rooms: src/live.ts). */
  async live(): Promise<{ at: number; streams: LiveStream[] }> {
    return json<{ at: number; streams: LiveStream[] }>("/live");
  },
  /** `style`: whose record, player count and medal times it carries. */
  async mapDetail(name: string, style = "autohop"): Promise<MapDetail> {
    // (Normal without a parameter: most pages share that one address at the edge.)
    const d = await json<MapDetail>(`/maps/${encodeURIComponent(name)}${style === "autohop" ? "" : `?style=${encodeURIComponent(style)}`}`);
    noteMedals(d, style);
    return d;
  },
  /** Board of one track (0 = main, default; N = bonus N). */
  async leaderboard(map: string, style: string, opts?: BoardReadOptions & { track?: number }, init: RequestInit = {}): Promise<Leaderboard> {
    const q = new URLSearchParams();
    if (opts?.offset !== undefined) q.set("offset", String(opts.offset));
    if (opts?.limit !== undefined) q.set("limit", String(opts.limit));
    if (opts?.track) q.set("track", String(opts.track));
    if (opts?.around) q.set("around", opts.around);
    if (opts?.q) q.set("q", opts.q);
    if (opts?.scope) q.set("scope", opts.scope);
    if (opts?.near) q.set("near", String(opts.near));
    // Always revalidate: boards change after every verified run and `me` depends on the session cookie.
    return json<Leaderboard>(`/leaderboards/${encodeURIComponent(map)}/${encodeURIComponent(style)}${q.size ? `?${q}` : ""}`, { cache: "no-cache", ...init });
  },
  /**
   * Uploads a finished run's replay (gzip .bhr bytes). Verification is asynchronous: poll submission(id).
   * Uploads the server refuses outright (unranked map, zone/build mismatch, rate limit, ...) resolve to
   * { id: "", status: "rejected", reason, code } rather than throwing.
   */
  async submitRun(replay: Uint8Array, opts: { room?: string | null; race?: string | null; gauntlet?: string | null; daily?: string | null; beats?: string[]; mouse?: import("./mouse-settings").MouseSettings | null; dispatch?: RequestDispatch } = {}): Promise<Submission> {
    // ?room=<id>: played in a multiplayer room, so the room announces the verified result (PB / top 10 / SR / WR).
    // &race=<id>: a run for the room's race you're in (net/race.ts): the room ties it to the race.
    // ?gauntlet=<attemptId>: a run in a gauntlet attempt (gauntlet/): the reply says whether it became the next split.
    const q = new URLSearchParams();
    if (opts.room) q.set("room", opts.room);
    if (opts.room && opts.race) q.set("race", opts.race);
    if (opts.gauntlet) q.set("gauntlet", opts.gauntlet);
    // ?daily=<day>: played from the Daily Challenge entry (daily/state.ts). The server decides what counts.
    if (opts.daily) q.set("daily", opts.daily);
    const path = q.size ? `/runs?${q}` : "/runs";
    // With run-session tokens (run-clock.ts): multipart, the replay plus a `beats` field (JSON array). Without: the raw
    // bytes, as before.
    let init: RequestInit = { method: "POST", headers: { "content-type": "application/octet-stream" }, body: replay as Uint8Array<ArrayBuffer> };
    if (opts.beats?.length || opts.mouse || TOUCH_PLAY) {
      const form = new FormData();
      form.append("replay", new Blob([replay as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }), "run.bhr");
      if (opts.beats?.length) form.append("beats", JSON.stringify(opts.beats));
      if (opts.mouse) form.append("mouse", JSON.stringify(opts.mouse));
      // A Mobile run has to come from a phone (touch/phone.ts).
      if (TOUCH_PLAY) form.append("phone", JSON.stringify(phoneReport()));
      init = { method: "POST", body: form };
    }
    const res = await request(path, { ...init, device: true, answerMs: uploadLimitMs(replay.byteLength) }, opts.dispatch);
    const body = (await res.json().catch(() => null)) as (Submission & { error?: string; message?: string }) | null;
    // A 429 without our JSON (the edge's own limit) is still "not yet", not a verdict on the run (uploads.ts holds).
    if (!res.ok || !body) return { id: "", status: "rejected", reason: body?.message ?? `HTTP ${res.status}`, code: body?.error ?? (res.status === 429 ? "rate_limited" : "error") };
    meCache = null; // the server may have just issued a guest identity
    return body;
  },
  /** A run-session heartbeat (run-clock.ts): the server signs what was recorded so far. */
  async runBeat(body: { sid: string | null; map: string; track: number; style: string; tick: number; hash: string; paused: boolean; att?: [number, number, number, number] }, dispatch?: RequestDispatch): Promise<{ sid: string; token: string }> {
    return json("/runs/beat", { ...post(body, true), keepalive: true }, dispatch);
  },
  // --- the Daily Challenge
  async daily(): Promise<DailyView> {
    const r = await json<DailyView>("/daily", { cache: "no-cache" });
    return r && r.enabled && r.today ? r : { enabled: false };
  },
  async dailyBoard(day: string, offset = 0, init: RequestInit = {}): Promise<DailyBoard> {
    return json<DailyBoard>(`/daily/board?day=${encodeURIComponent(day)}${offset ? `&offset=${offset}` : ""}`, { cache: "no-cache", ...init });
  },
  async dailyDays(): Promise<DailyDays> {
    const r = await json<Partial<DailyDays>>("/daily/days");
    return { days: r.days ?? [], older: r.older ?? null };
  },
  async dailyMonth(month: string): Promise<DailyMonth> {
    return json<DailyMonth>(`/daily/days?month=${encodeURIComponent(month)}`);
  },
  // --- gauntlets
  async gauntlets(): Promise<GauntletHub> {
    const r = await json<Partial<GauntletHub>>("/gauntlets", { cache: "no-cache" });
    return { weekly: r.weekly ?? null, gauntlets: r.gauntlets ?? [], past: r.past ?? [] };
  },
  async gauntletWatch(attemptId: string): Promise<GauntletWatchPlan> {
    return json<GauntletWatchPlan>(`/gauntlets/attempts/${encodeURIComponent(attemptId)}/watch`, { answerMs: PAGE_ANSWER_MS });
  },
  async playerGauntlets(id: string): Promise<PlayerGauntlets> {
    return json<PlayerGauntlets>(`/players/${encodeURIComponent(id)}/gauntlets`);
  },
  async gauntlet(slug: string, init: RequestInit = {}): Promise<GauntletDetail> {
    return json<GauntletDetail>(`/gauntlets/${encodeURIComponent(slug)}`, { cache: "no-cache", ...init });
  },
  async gauntletBoard(slug: string, offset = 0, init: RequestInit = {}): Promise<GauntletBoard> {
    return json<GauntletBoard>(`/gauntlets/${encodeURIComponent(slug)}/board${offset ? `?offset=${offset}` : ""}`, { cache: "no-cache", ...init });
  },
  /** Opens an attempt (your open one, on any gauntlet, is abandoned). ApiError 409 gauntlet_closed outside its dates. */
  async startGauntlet(slug: string): Promise<GauntletAttempt> {
    return json<GauntletAttempt>(`/gauntlets/${encodeURIComponent(slug)}/attempts`, post());
  },
  /** Your attempt (ApiError 404 unknown_attempt for anyone else's, 401 without a session). */
  async gauntletAttempt(id: string): Promise<GauntletAttempt> {
    return json<GauntletAttempt>(`/gauntlets/attempts/${encodeURIComponent(id)}`, { cache: "no-store", answerMs: PAGE_ANSWER_MS });
  },
  async pingGauntlet(id: string): Promise<{ id: string; state: GauntletAttemptState; step: number; expiresAt: number | null }> {
    return json(`/gauntlets/attempts/${encodeURIComponent(id)}/ping`, { ...post(), keepalive: true });
  },
  async abandonGauntlet(id: string): Promise<GauntletAttempt> {
    return json<GauntletAttempt>(`/gauntlets/attempts/${encodeURIComponent(id)}/abandon`, post());
  },
  async submission(id: string): Promise<Submission> {
    return json<Submission>(`/submissions/${encodeURIComponent(id)}`);
  },
  /**
   * Attaches the client's diagnostics to a run it just uploaded (selfcheck.ts: its own re-simulation + session
   * numbers). Triage only; the server never verifies with it. Best effort: never throws.
   */
  async runDiagnostics(id: string, diagnostics: object): Promise<void> {
    try {
      await request(`/runs/${encodeURIComponent(id)}/diagnostics`, { ...post(diagnostics), keepalive: true });
    } catch {
      /* offline: diagnostics are optional */
    }
  },
  /** What's deployed (update.ts): VERSION, the web build (entry script path, null without a site build) and the sim build. */
  async version(): Promise<{ version: string; build: string | null; wasm: string }> {
    return json(`/version`, { cache: "no-store" });
  },
  // --- profiles + ranks
  /** A player's year recap as you may see it (apps/api src/recap.ts): null numbers under the floor of finished runs. */
  async playerRecap(id: string): Promise<RecapView> {
    return json<RecapView>(`/players/${encodeURIComponent(id)}/recap`, { cache: "no-cache" });
  },
  /** The recap's card as a JPEG, drawn for you (GET /players/:id/recap.jpg); null when there is none or it can't be had. */
  async recapImage(id: string): Promise<Blob | null> {
    const res = await request(`/players/${encodeURIComponent(id)}/recap.jpg`);
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
    return res.blob();
  },
  async profile(id: string): Promise<Profile> {
    return json<Profile>(`/players/${encodeURIComponent(id)}`, { cache: "no-cache" });
  },
  /** Verified runs, newest first unless `sort` says otherwise (pbOnly: current PBs only; map: words of its name). */
  async playerRuns(id: string, o: RunsQuery = {}): Promise<PlayerRuns> {
    const q = new URLSearchParams({ offset: String(o.offset ?? 0), limit: String(o.limit ?? 20) });
    if (o.pbOnly) q.set("pb", "1");
    if (o.style) q.set("style", o.style);
    if (o.map) q.set("q", o.map);
    if (o.sort && o.sort !== "newest") q.set("sort", o.sort);
    return json(`/players/${encodeURIComponent(id)}/runs?${q}`);
  },
  /** Overall ("all") or per-style rank leaderboard. */
  async ranks(scope = "all", opts: BoardReadOptions = {}, init: RequestInit = {}): Promise<RankBoard> {
    const q = new URLSearchParams({ offset: String(opts.offset ?? 0), limit: String(opts.limit ?? 50) });
    if (opts.around) q.set("around", opts.around);
    if (opts.q) q.set("q", opts.q);
    return json<RankBoard>(`/ranks/${encodeURIComponent(scope)}?${q}`, { cache: "no-cache", ...init });
  },
  /**
   * Records unlock notices shown to `user` (notices.ts; unknown ids are ignored). ApiError 401 without a session, 409
   * wrong_account when the session is another player's.
   */
  async addNotices(user: string, ids: string[]): Promise<void> {
    await json("/me/notices", { ...post({ user, ids }), keepalive: ids.length <= 200 });
  },
  /** Your favorite maps (favorites.ts). ApiError 401 without a session. */
  async favorites(): Promise<string[]> {
    return (await json<{ maps: string[] }>("/me/favorites", { cache: "no-store" })).maps;
  },
  /**
   * Stars / unstars maps for `user`; the list after the change. ApiError 401 without a session, 409 wrong_account (the
   * session is another player's) or favorites_full, 429 rate_limited.
   */
  async saveFavorites(user: string, add: string[], remove: string[]): Promise<string[]> {
    return (await json<{ maps: string[] }>("/me/favorites", { ...post({ user, add, remove }), keepalive: true })).maps;
  },
  /** Your map groups (map-groups.ts), oldest first. ApiError 401 without a session. */
  async mapGroups(): Promise<ApiMapGroup[]> {
    return (await json<{ groups: ApiMapGroup[] }>("/me/map-groups", { cache: "no-store" })).groups;
  },
  /**
   * Creates, renames and deletes `user`'s map groups and changes their maps; the groups after the change. ApiError 401
   * without a session, 409 wrong_account (the session is another player's), groups_full or group_full, 429 rate_limited.
   */
  async saveMapGroups(user: string, changes: ApiMapGroupChange[]): Promise<ApiMapGroup[]> {
    return (await json<{ groups: ApiMapGroup[] }>("/me/map-groups", { ...post({ user, changes }), keepalive: true })).groups;
  },
  /**
   * Your bunny avatar (avatar/spec.ts): the saved one, or your default; `url` is its picture, `render` the look it was
   * drawn with (AVATAR_RENDER_VERSION; null on the default). ApiError 401 without a session.
   */
  async bunnyAvatar(): Promise<{ spec: AvatarSpec; custom: boolean; url: string; render?: number | null }> {
    return json("/me/avatar/bunny", { cache: "no-store" });
  },
  /**
   * Saves a bunny avatar: its spec and the editor's 256 px WebP render (base64), drawn with this build's look (`render`,
   * spec.ts AVATAR_RENDER_VERSION). ApiError 400 bad_cosmetic names a slot when an item isn't yours, 429 rate_limited.
   */
  async saveBunnyAvatar(spec: AvatarSpec, image: string): Promise<{ spec: AvatarSpec; custom: boolean; url: string; render?: number }> {
    return json("/me/avatar/bunny", post({ spec, image, render: AVATAR_RENDER_VERSION }));
  },
  /** Back to the default avatar (your colourway, the pose your id picks). */
  async resetBunnyAvatar(): Promise<{ spec: AvatarSpec; custom: boolean; url: string }> {
    return json("/me/avatar/bunny", { method: "DELETE" });
  },
  async myCosmetics(): Promise<{ level: number; choice: CosmeticChoice; unlocked: string[]; role?: ApiStaffRole | null; playerGlow?: PlayerGlow | null }> {
    return json("/me/cosmetics", { cache: "no-cache" });
  },
  /** Partial update; throws ApiError(400, "bad_cosmetic") naming the slot when an item is locked or unknown. */
  async saveCosmetics(patch: Partial<CosmeticChoice>, dispatch?: RequestDispatch): Promise<CosmeticChoice> {
    return json<CosmeticChoice>("/me/cosmetics", post(patch), dispatch);
  },
  /** Up to 5 of your verified run ids ([] = automatic). */
  async saveFeatured(runs: string[], dispatch?: RequestDispatch): Promise<string[]> {
    return (await json<{ runs: string[] }>("/me/featured", post({ runs }), dispatch)).runs;
  },
  /** Your page's status, favourite map and section order (profile-page.ts): only the fields named change, null clears one. */
  async savePage(patch: Partial<ProfilePage>, dispatch?: RequestDispatch): Promise<ProfilePage> {
    return (await json<{ page: ProfilePage }>("/me/page", post(patch), dispatch)).page;
  },
  /** Up to 3 earned achievement ids to showcase ([] = automatic). */
  async saveBadges(badges: string[], dispatch?: RequestDispatch): Promise<string[]> {
    return (await json<{ badges: string[] }>("/me/badges", post({ badges }), dispatch)).badges;
  },
  /** Public URL of a verified run's replay (watch links: ?replay=<url>). */
  replayUrl(runId: string): string {
    return `${base()}/runs/${encodeURIComponent(runId)}/replay`;
  },
  // --- multiplayer rooms (apps/api/src/rooms; client: net/*)
  /** Persistent servers with live player counts and their current map. */
  async servers(): Promise<ServerListing[]> {
    return json<ServerListing[]>("/servers", { cache: "no-cache", answerMs: PAGE_ANSWER_MS });
  },
  /**
   * Your private lobby (signed in only: ApiError 403 signin_required for guests, 429 lobby_limit). While yours is open it
   * answers with that one ({existing: true}). `map`: where a new lobby starts (any map; else a random one).
   */
  async createLobby(map?: string | null): Promise<LobbyInfo & { existing: boolean }> {
    return json("/lobbies", post(map ? { map } : {}));
  },
  /** The lobby an invite points at; ApiError 404 lobby_closed once it has closed. */
  async lobby(id: string): Promise<LobbyInfo> {
    return json<LobbyInfo>(`/lobbies/${encodeURIComponent(id)}`, { cache: "no-store", answerMs: PAGE_ANSWER_MS });
  },
  /** Round trip (ms) through the API to the room's Durable Object: the server browser's ping column. */
  async serverPing(id: string): Promise<number> {
    const t0 = performance.now();
    await json(`/servers/${encodeURIComponent(id)}/ping`, { cache: "no-store" });
    return performance.now() - t0;
  },
  /** WebSocket URL of a room (the session cookie authenticates it). */
  roomSocketUrl(id: string, version: number, style: string): string {
    const u = new URL(`${base()}/servers/${encodeURIComponent(id)}/ws`, location.href);
    u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
    u.searchParams.set("v", String(version));
    u.searchParams.set("style", style);
    // The wire styles this build decodes (protocol.ts LEGACY_META_STYLES): without it the room sends the legacy form.
    u.searchParams.set("roomrace", "1");
    u.searchParams.set("bonusstyles", "1");
    u.searchParams.set("wire", String(WIRE_STYLES.length));
    return u.toString();
  },
  /** Gzip .bhr bytes of a verified run, for ghosts and watch mode. */
  /** A run's player as the server knows them (a replay's own player name is whatever its client wrote). */
  /** A run as the server shows it (GET /runs/:id): head to head checks both runs are verified and on one map. */
  async runInfo(id: string): Promise<RunInfo> {
    return json<RunInfo>(`/runs/${encodeURIComponent(id)}`);
  },
  /** The run's player and medal; `look`: also their bunny as it is now (colourway + loadout, for replays that don't record it). */
  async runPlayer(id: string, look = false): Promise<{ id: string; name: string; playerGlow: PlayerGlow | null; look: { outfit: string; loadout: CosmeticLoadout } | null; medal: Medal | null; record: boolean }> {
    const run = await json<{ medal?: Medal; rank?: number | null; player: { id: string; name: string; playerGlow?: PlayerGlow | null; look?: { outfit?: unknown; loadout?: unknown } } }>(`/runs/${encodeURIComponent(id)}${look ? "?look=1" : ""}`);
    const p = run.player;
    const l = p.look && typeof p.look.outfit === "string" ? { outfit: p.look.outfit, loadout: cleanLoadout(p.look.loadout) } : null;
    return { id: p.id, name: p.name, playerGlow: p.playerGlow ?? null, look: l?.loadout ? { outfit: l.outfit, loadout: l.loadout } : null, medal: run.medal ?? null, record: run.rank === 1 };
  },
  /** The hover card's data (the server shares the public body a minute); revalidated like the profile. */
  /**
   * GET /me/map-backgrounds (v0.0.43, Edit card → Background): the maps whose world record you hold now, newest first,
   * and your stored choice (held or lost). 404 while the server's MAP_BG switch is off.
   */
  async mapBackgrounds(): Promise<MapBackgrounds> {
    return json<MapBackgrounds>("/me/map-backgrounds", { cache: "no-store" });
  },
  async playerCard(id: string): Promise<PlayerCardView> {
    return json(`/players/${encodeURIComponent(id)}/card`, { cache: "no-cache" });
  },
  async playerPoints(id: string, scope = "all", page: { offset?: number; limit?: number } = {}): Promise<PointsPage> {
    const q = `${page.offset ? `&offset=${page.offset}` : ""}${page.limit ? `&limit=${page.limit}` : ""}`;
    return json(`/players/${encodeURIComponent(id)}/points?scope=${encodeURIComponent(scope)}${q}`);
  },
  /** Two players' records by board (the profile's Compare): `id` is side a, `other` side b. */
  async playerCompare(id: string, other: string): Promise<PlayerCompare> {
    return json(`/players/${encodeURIComponent(id)}/compare/${encodeURIComponent(other)}`);
  },
  async playerRankHistory(id: string): Promise<RankHistory> {
    return json(`/players/${encodeURIComponent(id)}/rank-history`);
  },
  async runHistory(id: string, map: string, style: string, track = 0): Promise<RunHistory> {
    return json(`/players/${encodeURIComponent(id)}/history/${encodeURIComponent(map)}?style=${encodeURIComponent(style)}${track ? `&track=${track}` : ""}`);
  },
  async myGains(): Promise<{ gains: PointGain[] }> {
    return json("/me/gains");
  },
  /** A board row's stats card (cached at the edge; 404 for runs that aren't on a public board). */
  async runStats(runId: string, signal?: AbortSignal): Promise<RunStats> {
    return json(`/runs/${encodeURIComponent(runId)}/stats`, { signal });
  },
  async replayViews(runId: string): Promise<number> {
    return (await json<{views:number}>(`/runs/${encodeURIComponent(runId)}/views`)).views;
  },
  async startReplayView(runId: string): Promise<string | null> {
    return (await json<{token:string|null}>(`/runs/${encodeURIComponent(runId)}/views/start`,post({}))).token;
  },
  async recordReplayView(runId: string, token: string): Promise<{views:number;counted:boolean}> {
    return json(`/runs/${encodeURIComponent(runId)}/views`,post({token}));
  },
  async replay(runId: string): Promise<Uint8Array> {
    // No limit on the whole download (an 8 h run on a slow line), only on silence.
    try {
      return await fetchBytes(`${base()}/runs/${encodeURIComponent(runId)}/replay`, { attempts: 1, headerTimeoutMs: PAGE_ANSWER_MS, idleTimeoutMs: PAGE_ANSWER_MS, init: { credentials: "include" } });
    } catch (e) {
      const status = e instanceof FetchFailure ? e.status : null;
      if (status !== null && status < 500) throw new ApiError(status, "not_found", "replay not available");
      throw new ApiUnavailable();
    }
  },
  /** Owner-only privacy intake: no screenshot, game context or device headers. */
  async sendPrivacyRequest(body: PrivacyRequestBody): Promise<{ ok: boolean; id: string; duplicate?: boolean }> {
    return json("/feedback", post({ category: "privacy", kind: body.kind, note: body.note, contact: body.contact }));
  },

  /**
   * In-game feedback (POST /feedback; apps/api src/feedback.ts). Works with or without a session. With a screenshot
   * the body is multipart (data = the JSON, screenshot = image/jpeg). Throws ApiError 400 <problem> / 429
   * rate_limited, ApiUnavailable when the API can't be reached.
   */
  async sendFeedback(body: FeedbackBody, screenshot?: Blob | null): Promise<{ ok: boolean; id: string }> {
    if (!screenshot) return json("/feedback", post(body));
    const form = new FormData();
    form.set("data", JSON.stringify(body));
    form.set("screenshot", screenshot, "screenshot.jpg");
    return json("/feedback", { method: "POST", body: form });
  },
  /**
   * The player's inbox (GET /me/inbox; apps/api src/inbox.ts): their feedback tickets with staff replies, announcements
   * and system letters. Never creates a guest (no session: signedIn false, nothing in it). ApiError 429 when polled
   * too often.
   */
  async inbox(): Promise<InboxView> {
    return json<InboxView>("/me/inbox?cards=1&likes=1", { cache: "no-store" });
  },
  /** Just the counts (the menu badge poll): unread, and world records of yours that were taken and not told yet. */
  async inboxCount(): Promise<{ unread: number; likes: number; lost: number }> {
    const r = await json<{ unread: number; likes?: number; lost?: number }>("/me/inbox?view=count&cards=1&likes=1", { cache: "no-store" });
    return { unread: r.unread, likes: r.likes ?? 0, lost: r.lost ?? 0 };
  },
  /** World records you lost in the last two weeks and haven't taken back; `onlyNew`: those not told yet. */
  async losses(onlyNew = false): Promise<LostRecords> {
    return json<LostRecords>(`/me/losses${onlyNew ? "?new=1" : ""}`, { cache: "no-store" });
  },
  /** They were shown (up to `at`, LostRecords.at): each is told once. */
  async lossesSeen(at: number): Promise<void> {
    await json("/me/losses/seen", post({ at }));
  },
  /** Marks those message ids (or, without ids, everything) read. Returns the new unread count. */
  async markInboxRead(ids?: number[]): Promise<number> {
    return (await json<{ unread: number }>("/me/inbox/read", post(ids ? { ids } : {}))).unread;
  },
  /**
   * The player answers staff on their own ticket (POST /feedback/:id/reply; apps/api src/inbox.ts). Returns the stored
   * reply (from "you") and the ticket's status. ApiError 400 missing_field | body_too_long | blocked_words, 404 (not
   * their ticket), 409 nothing_to_answer, 429 rate_limited.
   */
  async replyToTicket(id: string, body: string): Promise<{ reply: InboxReply; status: Extract<InboxThread, { type: "ticket" }>["status"] }> {
    return json(`/feedback/${encodeURIComponent(id)}/reply`, post({ body }));
  },
  // --- friends (apps/api src/social.ts; client: social/) ---
  /** Players with a chosen name starting with `q` (at most 8). */
  async searchPlayers(q: string, init: RequestInit = {}): Promise<ApiPlayer[]> {
    return (await json<{ players: ApiPlayer[] }>(`/players/search?q=${encodeURIComponent(q)}`, init)).players;
  },
  /** Sends a run to a friend, or (challenge) your own run to a player to beat. ApiError carries a sentence to show. */
  async sendRun(to: string, run: string, challenge: boolean): Promise<RunCardMsg> {
    return (await json<{ card: RunCardMsg }>("/me/cards", post({ to, run, challenge }))).card;
  },
  /** The inbox was opened: runs, challenges and results are read. */
  /** A run's hearts, and whether yours is one of them (`own`: it's your run). */
  async runLike(runId: string): Promise<RunLike> {
    return json<RunLike>(`/runs/${encodeURIComponent(runId)}/like`);
  },
  async setLike(runId: string, like: boolean): Promise<RunLike> {
    return json<RunLike>(`/runs/${encodeURIComponent(runId)}/like`, post({ like }));
  },
  async setMapLike(map: string, like: boolean): Promise<RunLike> {
    return json<RunLike>(`/maps/${encodeURIComponent(map)}/like`, post({ like }));
  },
  /** Ids of the runs you like, newest first (the server gives at most 1,000), and the names of the maps. */
  async myLikes(): Promise<{ runs: string[]; maps: string[] }> {
    const l = await json<{ runs: string[]; maps?: string[] }>("/me/likes", { cache: "no-store" });
    return { runs: l.runs, maps: l.maps ?? [] };
  },
  /** Everybody who likes one of your runs, newest first. */
  async runLikers(runId: string): Promise<{ likes: number; players: ApiPlayer[] }> {
    return json(`/runs/${encodeURIComponent(runId)}/likes`, { cache: "no-store" });
  },
  async likesSeen(): Promise<void> {
    await json("/me/likes/seen", post({}));
  },
  async cardsSeen(): Promise<void> {
    await json("/me/cards/seen", post({}));
  },
  async removeCard(id: number): Promise<void> {
    await json(`/me/cards/${id}/remove`, post({}));
  },
  async setContact(contact: Contact): Promise<{ contact: Contact }> {
    return json("/me/contact", post({ contact }));
  },
  async playerCommon(id: string): Promise<PlayerCommon> {
    return json(`/players/${encodeURIComponent(id)}/common`, { cache: "no-store" });
  },
  async friends(): Promise<FriendsView> {
    return json<FriendsView>("/me/friends", { cache: "no-store" });
  },
  async follow(id: string, on = true): Promise<{ following: boolean; mutual?: boolean }> {
    return json(`/me/follows/${encodeURIComponent(id)}`, post(on ? {} : { follow: false }));
  },
  /** Hide (or show again) a follower you don't follow back from your Friends panel. */
  async mute(id: string, on = true): Promise<{ muted: boolean }> {
    return json(`/me/mutes/${encodeURIComponent(id)}`, post({ mute: on }));
  },
  async dismissFollower(id: string, on = true): Promise<{ dismissed: boolean }> {
    return json(`/me/followers/${encodeURIComponent(id)}/${on ? "dismiss" : "undismiss"}`, post({}));
  },
  async block(id: string, on = true): Promise<{ blocked: boolean }> {
    return json(`/me/blocks/${encodeURIComponent(id)}`, post(on ? {} : { block: false }));
  },
  async setAppearOffline(on: boolean): Promise<{ appearOffline: boolean }> {
    return json("/me/social", post({ appearOffline: on }));
  },
  async conversation(id: string, before?: number): Promise<Conversation> {
    return json<Conversation>(`/me/dms/${encodeURIComponent(id)}${before ? `?before=${before}` : ""}`, { cache: "no-store" });
  },
  async sendDm(id: string, m: { body: string } | { kind: Exclude<DmKind, "text">; ref: string }): Promise<{ message: Dm }> {
    return json(`/me/dms/${encodeURIComponent(id)}`, post(m));
  },
  async readDms(id: string): Promise<void> {
    await json(`/me/dms/${encodeURIComponent(id)}/read`, post({}));
  },
  async notes(filter: NoteFilter = "all", before?: number): Promise<NotesView> {
    const q = new URLSearchParams();
    if (filter !== "all") q.set("filter", filter);
    if (before) q.set("before", String(before));
    return json<NotesView>(`/me/notes${q.size ? `?${q}` : ""}`, { cache: "no-store" });
  },
  async readNotes(ids?: number[]): Promise<void> {
    await json("/me/notes/read", post(ids ? { ids } : {}));
  },
  async invite(to: string): Promise<void> {
    await json("/social/invite", post({ to }));
  },
  async askToJoin(to: string): Promise<void> {
    await json("/social/ask", post({ to }));
  },
  /** A player's followers / following / friends, newest first (at most 100). */
  async followList(id: string, list: FollowList): Promise<ApiPlayer[]> {
    return (await json<{ players: ApiPlayer[] }>(`/players/${encodeURIComponent(id)}/follows?list=${list}`, { cache: "no-store" })).players;
  },
  /** The live socket's URL (wss), or null offline. */
  socialSocketUrl(): string | null {
    if (API_URL === null) return null;
    const u = new URL(API_URL + "/social/ws", location.href);
    u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
    return u.toString();
  },
};

/** A message under a ticket. `from` is "staff" | "system" | "you" (the player's own reply), never a person's name. Times are unix ms. */
export interface InboxReply {
  id: number;
  body: string;
  from: string;
  created_at: number;
  read_at: number | null;
}

export type InboxThread =
  | { type: "ticket"; id: string; category: string; message: string; status: "new" | "triaged" | "resolved" | "wontfix"; created_at: number; updated_at: number; replies: InboxReply[] }
  | { type: "announcement" | "system"; id: number; subject: string | null; body: string; category: string | null; from: string; created_at: number; read_at: number | null };

export interface InboxView {
  signedIn: boolean;
  unread: number;
  /** Newest activity first. */
  threads: InboxThread[];
  /** Runs and challenges, newest first (absent from older APIs). */
  cards?: RunCardMsg[];
  /** Your runs somebody likes, by the newest heart (absent from older APIs). */
  likes?: LikedRun[];
}

export type { PrivacyRequestKind };
export interface PrivacyRequestBody {
  kind: PrivacyRequestKind;
  note?: string;
  contact?: string;
}

export interface FeedbackBody {
  category: "bug" | "physics" | "map" | "tier" | "multiplayer" | "idea" | "other" | "application" | "report";
  /** Ignored for applications: the server writes it from `application`. Optional (may be "") for "tier". */
  message: string;
  /** category "tier": the map and the tier the player thinks it should be (the server writes the "Tier:" line). */
  tier?: { map: string; current: number | null; suggested: number };
  /** category "report" (apps/api src/player-reports.ts): who (id, else full name, else the run's player) and why. The
   * message is optional; the server writes the "Reported:" line. */
  report?: { player?: string; name?: string; runId?: string; reason: "cheating" | "chat" };
  /** category "application": the moderator application's answers, each optional (the API needs a few words in all). */
  application?: { discord?: string; hours?: string; why?: string; experience?: string };
  contact?: string;
  /** Game info (feedback/modal.ts gameContext); omitted when the player unticks "attach game info". */
  context?: Record<string, unknown>;
}
