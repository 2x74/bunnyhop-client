import { closeMenus } from "../../web/src/social/menu";
import { roomRaceTag } from "./room-race";
import { NativeRaceGhosts } from "./race-ghosts";
import { getPB, loadPBReplay } from "../../web/src/pb";
import { base64Bytes } from "./base64";
import { applyHostSkies } from "./sky-settings";
import { applySemanticPalette } from "./semantic-palette";
import { NativeWorldRecord } from "./world-record";
import { NativeHudLeaderboard, type BoardContext } from "./hud-leaderboard";
import { forgetBoards, placeBoard, worldRecord } from "../../web/src/shared-reads";
import "../../web/src/style.css";
import "./native.css";
import { paintLoading } from "./loading-panel";
import { api } from "../../web/src/api";
import {
  accountChanged,
  myProfile,
  onMyProfile,
  refreshMyProfile,
  setReplayIntro,
} from "../../web/src/ui/account-state";
import { noteStanding } from "../../web/src/overall";
import { equipNow } from "../../web/src/equip-now";
import { noteVerifiedRun } from "../../web/src/ui/share";
import { lastKnownMe } from "../../web/src/api";
import { NativeRunEarned } from "./run-earned";
import { NativeMapMedals, verdictMedal } from "./map-medals";
import { finishOf, NativeNextMap } from "./next-map";
import { TUTORIAL_MAP } from "./tutorial-entry";
import { localName, me } from "../../web/src/ui/account";
import { h } from "../../web/src/ui/dom";
import { fetchMapIndex, mapBrowser, closeMapPanel, mapTier, onlineMaps } from "../../web/src/ui/maps";
import { MapZoneWarning } from "./map-zone-warning";
import { onNavigate } from "../../web/src/ui/nav";
import { recapPath } from "../../web/src/recap";
import { h2hFromPath, onViewerRequest } from "../../web/src/viewer/request";
import { onRaceRequest } from "../../web/src/player/race";
import { applyState, openAuth, openExternal, runSeconds, send, state, onBeforeSend, LIVE_ORIGIN } from "./bridge";
import { NativeActivityService } from "./activity-service";
import { accountGeneration } from "../../web/src/ui/account-state";
import { countJump, recordMapPlayed } from "../../web/src/ui/stats";
import { mapTime } from "../../web/src/map-time";
import { NativeRunService } from "./run-service";
import { nativeUploadStore } from "./pending-upload-host";
import { profileDpi } from "./profile-mouse";
import { formatTime } from "../../web/src/timer";
import { isStyleId, type StyleId } from "../../web/src/styles";
import { onStyleChange, setSelectedStyle } from "../../web/src/ui/style-picker";
import { settingsPanel, focusSettingsSection } from "./settings-panel";
import { watchForAntipiracy } from "./antipiracy";
import {
  replayPanel,
  replayViewer,
  watchRequest,
  raceRequest,
  gauntletWatchDeps,
  sendReplay,
  playLocalReplay,
} from "./replays";
import { applyReplayHostState, applyReplayTimeline } from "./replay-host";
import { applyVideoQueueState } from "./video-queue";
import { practiceFromReplay } from "./replay-practice";
import { applyChatFeatures } from "./chat-features";
import { AvatarFeed, decodeAvatar, listServers } from "./avatar-feed";
import { hostScoreboard, ScoreboardFeed } from "./host-decoration";
import { legalLinks } from "../../web/src/ui/legal";
import { installMuteButton } from "./mute-button";
import { installTutorialProgress } from "./tutorial-entry";
import { watchGauntletSplit } from "./gauntlet-watch";
import { NativeRoomService } from "./room-service";
import { RoomConnection } from "../../web/src/net/room";
import { installVoicePeople, voicePeople } from "./voice-people";
import { leaveRoomBefore } from "./room-message-policy";
import { setRoomPresence, setRaceTag, currentRoom, currentRace } from "../../web/src/net/presence";
import { serverBrowser } from "../../web/src/ui/servers";
import { keyLabel, prefs } from "../../web/src/ui/settings";
import { setLookMapNow } from "../../web/src/map-look";
import { roomPanel } from "./rooms-panel";
import { safeNativeChatUrl } from "./chat-links";
import { installLobbyPaste, openRoom } from "./lobby-links";
import { lobbyIdFromParam } from "../../web/src/net/lobby";
import { NativeChatService, type ChatAction } from "./chat-service";
import { RoomAccountBoundary } from "./room-account";
import { installNativeUiAudio } from "./audio";
import { initDock } from "../../web/src/social/dock";
import { friendsView, initSocial, refreshFriends, setPlaying, setWatching } from "../../web/src/social/state";
import { ranksScreen, leaveRanksUrl } from "../../web/src/ui/ranks";
import { fullLink } from "../../web/src/ui/your-place";
import { statsScreen } from "../../web/src/ui/stats-screen";
import { profilePanel } from "./profile-panel";
import type { ProfileOpen } from "../../web/src/ui/profile";
import { nativeSupportScreen } from "./support-panel";
import { openAccountPanel } from "./account-panel";
import { takePasswordReset } from "../../web/src/ui/account-password";
import { keepRunOffer } from "../../web/src/ui/keep-run";
import { releaseKeepRunField } from "./keep-run-focus";
import { tutorialPanel } from "./tutorial-panel";
import { nativeNavigate } from "./navigation";
import { cosmeticsPanel, initCosmetics, setKnifePick } from "./cosmetics";
import { getHeldLoadout, onHeldLoadout } from "../../web/src/player/cosmetics";
import { creditsPanel } from "./credits";
import { homeScreen, watchMenuMotion, LAST_MAP } from "./home-menu";
import { NativeDaily } from "./daily-native";
import { dailyStyle, isDay } from "../../web/src/daily/state";
import type { RoomDaily } from "../../web/src/net/protocol";
import { NativeGainLogs } from "./gain-logs-native";
import { gainLogs } from "../../web/src/ssj";

import { pauseScreen } from "./pause-menu";
import { NativeRunGuard } from "./run-guard-native";
import { SoloTier } from "./solo-tier";
import { noteSubmittedRun, setGameInfo } from "../../web/src/feedback/state";
import { latestMouseDiagnostics } from "./mouse-diagnostics";
import { installMenuBackdrop, syncBackdrop } from "./menu-backdrop";
import { installMenuMaps, showMenuBackground, syncMenuMaps } from "./menu-maps";
import {
  gauntletResult,
  gauntletScreen,
  gauntletsScreen,
  leaveGauntletUrl,
  type GauntletScreens,
} from "../../web/src/ui/gauntlets";
import { isAttemptId } from "../../web/src/gauntlet/state";
import { watchFromUrl } from "../../web/src/gauntlet/watch";
import { practiceReason } from "../../web/src/practice";
import { NativeGauntlet } from "./gauntlet-native";
import { installNowPlaying } from "./music-now";
import { leaveMapTeardown } from "./map-lifecycle";
import { pickMap } from "./map-pick";
import { installMenuErrorLog, logToHost } from "./menu-log";
import { initCustomCss } from "./custom-css/custom-css";
import { installHudTheme } from "./custom-css/hud-theme";
import { installNativeConsole } from "./console-panel";
import { exitGame, uploadingStatus } from "./exit-game";
import { confirmDialog } from "../../web/src/ui/settings-transfer";

import { installGamepadNavigation } from "./gamepad";
import { maybeStartOnboarding, openOnboarding } from "./onboarding";

installMenuErrorLog();

type Screen =
  | "support"
  | "home"
  | "maps"
  | "settings"
  | "profile"
  | "replays"
  | "servers"
  | "room"
  | "ranks"
  | "stats"
  | "tutorial"
  | "loadout"
  | "credits"
  | "gauntlets"
  | "gauntlet";
const SCREENS: readonly Screen[] = [
  "support",
  "home",
  "maps",
  "settings",
  "profile",
  "replays",
  "servers",
  "room",
  "ranks",
  "stats",
  "tutorial",
  "loadout",
  "credits",
  "gauntlets",
  "gauntlet",
];
/** The gauntlet screen's gauntlet, and the attempt whose result it shows (web menu.ts S.gauntlet). */
let gauntletView: { slug: string; attempt: string | null } = { slug: "", attempt: null };
/** The gauntlet split line under the finish (gauntlet-native.ts), and whether it's a split. */
let gauntletLine: { text: string; ok: boolean } | null = null;
let screen: Screen = "home";
let profileId = "";
let profileOpen: ProfileOpen = {};
/** The Loadout screen's category (web nav "loadout" slot: the unlock celebration's Equip). */
let loadoutSlot: string | null = null;
function openProfile(id: string, tab?: string | null, slot?: string | null): void {
  profileId = id;
  profileOpen = {
    slot,
    ...(["overview", "loadout", "runs", "card", "customise"].includes(tab ?? "")
      ? { tab: tab as ProfileOpen["tab"] }
      : {}),
  };
  show("profile");
}
/**
 * The year recap (profile row) opens on the website: its card is an image the page downloads as a file, which the
 * menu's webview can't save. Your own recap goes by your id, so it opens whether or not the browser is signed in.
 */
async function openRecap(id: string | null): Promise<void> {
  const player = id ?? (await api.me().catch(() => null))?.id ?? null;
  const url = LIVE_ORIGIN + (player ? recapPath(player) : "/recap");
  if (!openExternal(url)) notice("The recap is on the website.");
}
async function ownProfile(tab?: string, slot?: string): Promise<void> {
  const generation = renderGeneration;
  const user = await api.me();
  if (generation !== renderGeneration || api.meStale()) return;
  if (user) openProfile(user.id, tab, slot);
  else openAccountPanel("save");
}
let rankScope = "all",
  rankPage = 1,
  focusMap: string | undefined;
let syncingStyle = false;
let browser: HTMLElement | null = null;
let renderGeneration = 0;
interface FinishSummary {
  seconds: number;
  jumps?: number;
  strafes?: number;
  sync?: number;
}
let finishSummary: FinishSummary | null = null;
/** The host's timer status (1 while a timed run is going) and the run service's latest status: Exit game reads both. */
let timerStatus = 0;
let runServiceStatus: string | null = null;
const RUN_TIMER_RUNNING = 1;
/** Long run guard (run-guard-native.ts): typed commands and the pause menu's rows that end or taint a long run ask. */
const runGuard = new NativeRunGuard({
  prefs: () => {
    const p = prefs.get();
    return { always: p.holdRestart, afterMin: p.holdRestartAfter };
  },
  confirm: (dialog) => confirmDialog(dialog),
});
const app = document.getElementById("menu")!;
const status = document.getElementById("native-status")!;
const flash = document.getElementById("native-notice")!;

function notice(text: string): void {
  flash.textContent = text;
}
function readFinish(value: unknown): FinishSummary | null {
  if (!value || typeof value !== "object") return null;
  const timer = value as Record<string, unknown>;
  if (timer.status !== 2 || typeof timer.seconds !== "number" || !Number.isFinite(timer.seconds) || timer.seconds < 0)
    return null;
  // The score in whole milliseconds, as the server and the web show it (timer.seconds on older hosts).
  const summary: FinishSummary = {
    seconds: runSeconds({ seconds: timer.seconds, timeMs: timer.timeMs }) ?? timer.seconds,
  };
  if (Number.isSafeInteger(timer.jumps) && Number(timer.jumps) >= 0) summary.jumps = Number(timer.jumps);
  if (Number.isSafeInteger(timer.strafes) && Number(timer.strafes) >= 0) summary.strafes = Number(timer.strafes);
  if (typeof timer.sync === "number" && Number.isFinite(timer.sync) && timer.sync >= 0 && timer.sync <= 100)
    summary.sync = timer.sync;
  return summary;
}
function paintFinish(): void {
  const host = document.getElementById("native-finish-result");
  if (!host) return;
  if (!finishSummary) {
    host.replaceChildren();
    return;
  }
  const stats: string[] = [];
  if (finishSummary.jumps !== undefined) stats.push(`${finishSummary.jumps} jumps`);
  if (finishSummary.strafes !== undefined) stats.push(`${finishSummary.strafes} strafes`);
  if (finishSummary.sync !== undefined) stats.push(`${finishSummary.sync.toFixed(1)}% sync`);
  // A practice finish (web hud/result.ts): yellow, and its line says it wasn't submitted.
  const practice = state.practice.active
    ? practiceReason({
        debug: false,
        thirdPerson: state.practice.thirdPerson,
        scripted: false,
        lesson: false,
        mode: state.practice.mode && !state.practice.tool,
        tool: state.practice.tool,
      })
    : null;
  host.replaceChildren(
    h(
      `section.native-finish${practice ? ".practice" : ""}`,
      { "aria-label": "Finished run" },
      h("p.native-finish-label", null, "Finished"),
      h("strong.native-finish-time", null, formatTime(finishSummary.seconds)),
      stats.length ? h("p.dim.native-finish-stats", null, stats.join(" · ")) : null,
      practice ? h("p.dim.native-finish-sub", null, `Not submitted: ${practice}.`) : null,
      gauntletLine ? h(`p.native-finish-sub.${gauntletLine.ok ? "ok" : "dim"}`, null, gauntletLine.text) : null,
    ),
  );
}
const nativeDaily = new NativeDaily({ line: (line) => send({ type: "daily", line }) });
/** Play the day's map from the Daily entry, in the day's style (the host keeps it as the selected style). */
/** The player's own style while the Daily plays in the day's: the next map goes back to it (web: the page's style). */
let styleBeforeDaily: StyleId | null = null;
function playDaily(day: string, map: string, style?: string, endsAt?: number): void {
  if (state.map && map !== state.map) {
    void runGuard.menu("menuLeave", () => playDailyNow(day, map, style, endsAt));
    return;
  }
  playDailyNow(day, map, style, endsAt);
}
function playDailyNow(day: string, map: string, style?: string, endsAt?: number): void {
  styleBeforeDaily ??= state.style;
  selectMapIn(map, nativeDaily.play(day, map, style, endsAt) as StyleId, false, false);
}
/**
 * A Daily room plays the day's style, as the Daily entry does, without making it the saved style (web: the room's
 * ?daily=<day>, net/daily-room.ts). Called before the host loads the room's map; the next map picked goes back.
 */
function playDailyRoom(daily: RoomDaily): void {
  if (!isDay(daily.day)) return;
  const style = dailyStyle(daily.style);
  if (style === state.style) return;
  if (state.loading) {
    logToHost(`daily room style ${style} skipped: a map is loading`);
    return;
  }
  styleBeforeDaily ??= state.style;
  state.style = style;
  send({ type: "style", id: style, remember: false });
}
/** `ask`: another map ends the run, so a long one asks first; the console's typed `map` goes at once. */
function selectMap(id: string, ask = true): void {
  const style = styleBeforeDaily ?? state.style;
  styleBeforeDaily = null;
  selectMapIn(id, style, true, ask);
}
function selectMapIn(id: string, style: StyleId, remember = true, ask = true): void {
  if (ask && state.map && id !== state.map) {
    void runGuard.menu("menuLeave", () => selectMapIn(id, style, remember, false));
    return;
  }
  pickMap(id, {
    map: () => state.map,
    leaving: [
      () => roomService.leave(),
      // Another map than the attempt's: the attempt stays open on the server (Resume on its page), this client lets it go.
      () => {
        if (gauntlet.id && id !== gauntlet.map) gauntlet.leave();
      },
      () => {
        try {
          localStorage.setItem(LAST_MAP, id);
        } catch {
          /* private storage: no Continue */
        }
      },
    ],
    resume: () => {
      if (LEAVE_FOR_GAME.has(screen)) {
        backStack = [];
        screen = "home";
      }
      send({ type: "resume" });
    },
    // The host owns loading/error status and clears it when the download settles.
    request: (map) => send({ type: "selectMap", id: map, style, track: 0, ...(remember ? {} : { remember: false }) }),
    refuse: (text) => {
      notice(text);
      logToHost(`map pick refused: ${text}`);
    },
    log: logToHost,
  });
}
/**
 * Screens form a stack under home, as on the web (menu.ts push/pop): Back and Esc return to the screen a profile,
 * board or page was opened from. Home is the root and clears it. An entry keeps what its screen was showing.
 */
interface BackEntry {
  screen: Screen;
  profileId: string;
  profileOpen: ProfileOpen;
  gauntletView: typeof gauntletView;
  loadoutSlot: string | null;
}
let backStack: BackEntry[] = [];
const BACK_LIMIT = 16;
function show(next: Screen, o: { back?: boolean; slot?: string | null } = {}): void {
  closeMenus();
  if (screen === "ranks" && next !== "ranks") leaveRanksUrl();
  if (next !== "gauntlets" && next !== "gauntlet" && next !== "profile") leaveGauntletUrl();
  if (next === "home") backStack = [];
  else if (!o.back && screen !== next && screen !== "home")
    backStack = [...backStack, { screen, profileId, profileOpen, gauntletView, loadoutSlot }].slice(-BACK_LIMIT);
  if (next === "loadout" && !o.back) loadoutSlot = o.slot ?? null;
  screen = next;
  notice("");
  render();
}
/** Back (the header arrow, Esc): the screen this one was opened from, else the screen's own parent. */
function back(): void {
  const entry = backStack.pop();
  if (!entry) {
    show(backOf(screen), { back: true });
    return;
  }
  ({ profileId, profileOpen, gauntletView, loadoutSlot } = entry);
  show(entry.screen, { back: true });
}
/** Browse screens a map is picked from: once that map is up, Esc in game opens the pause menu (web: the game replaces the stack). */
const LEAVE_FOR_GAME: ReadonlySet<Screen> = new Set([
  "maps",
  "profile",
  "ranks",
  "stats",
  "servers",
  "loadout",
  "gauntlets",
  "gauntlet",
  "support",
  "credits",
]);
/** Settings, scrolled to one of its sections (the pause tabs' "All HUD settings" / "Every key"). */
function openSettings(section: string): void {
  show("settings");
  document.getElementById(`nset-${section}`)?.scrollIntoView({ block: "start" });
}
/** A gauntlet's page, or an attempt's result (ui/gauntlets.ts); replaces the gauntlet screen if it's showing. */
function openGauntlet(slug: string, attempt: string | null): void {
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) return;
  gauntletView = { slug, attempt: isAttemptId(attempt) ? attempt : null };
  if (screen === "gauntlet") render();
  else show("gauntlet");
}
const sendChatAction = (action: ChatAction): void => send(action as unknown as Parameters<typeof send>[0]);
const gauntletActions: GauntletScreens = { open: (slug, attempt) => openGauntlet(slug, attempt ?? null) };
/** Where Back (and Esc) goes from a screen: a gauntlet's page back to the list, everything else home. */
const backOf = (from: Screen): Screen => (from === "gauntlet" && !state.map ? "gauntlets" : "home");
/** Route shared footer destinations into native screens; other trusted pages use the browser. */
function openWeb(path: string): void {
  const url = new URL(path, LIVE_ORIGIN);
  if (url.origin === LIVE_ORIGIN && url.searchParams.has("support")) {
    show("support");
    return;
  }
  if (!openExternal(url.href)) notice("This page is not available in the native menu.");
}
const BACK_ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H5M11 5.5 4.5 12 11 18.5"/></svg>';
/** A screen's header. `sub` is a line under the title, or the screen's tabs (web menu.ts header). */
function heading(title: string, sub?: string | HTMLElement | null, inner?: () => boolean): HTMLElement {
  const goBack = (): void => {
    if (!inner?.()) back();
  };
  const backOptions = { type: "button", "aria-label": "Back", title: "Back (Esc)", onclick: goBack, html: BACK_ARROW };
  const backButton = h("button.screen-back", backOptions);
  const below = typeof sub === "string" ? h("small", null, sub) : (sub ?? null);
  return h("header.screen-head", null, backButton, h("div.screen-title", null, h("h2", null, title), below));
}

/** A screen whose tabs sit in its header, as on the web: Profile, Stats, Support. */
function tabbedHeading(title: string): { head: HTMLElement; tabs: HTMLElement } {
  const tabs = h("div.pf-tabs-host");
  return { head: heading(title, tabs), tabs };
}

function playMap(map: string, style?: string): void {
  if (isStyleId(style)) setSelectedStyle(style);
  selectMap(map);
}
let shown = "";
/** The replay viewer while it's up: it sits over the page, not in #menu (web viewer.css #rv, body.viewer-open). */
let viewer: { el: HTMLElement; dispose: () => void } | null = null;
function closeViewer(): void {
  if (!viewer) return;
  viewer.dispose();
  viewer.el.remove();
  viewer = null;
  document.body.classList.remove("viewer-open");
}
/** Replays while a replay plays is the viewer; otherwise the vault. */
function showViewer(): void {
  if (!viewer) {
    viewer = replayViewer(notice);
    document.body.append(viewer.el);
  }
  document.body.classList.add("viewer-open");
  app.replaceChildren();
}
function render(): void {
  ++renderGeneration;
  if (screen !== "replays" || !state.playback.active) closeViewer();
  const root = screen === "home" ? (state.map ? "pause" : "home") : screen;
  document.body.dataset.screen = screen === "room" ? "pause" : root;
  document.body.dataset.map = state.map ?? "";
  document.body.classList.toggle("in-game", !!state.map);
  // The same screen drawn again for a host update (loading, an error) doesn't replay its entrance.
  app.className = `screen-${root}${shown === root ? " native-steady" : ""}`;
  shown = root;
  browser = null;
  status.textContent =
    state.error || (typeof state.loading === "string" ? state.loading : state.loading ? "Loading map…" : "");
  status.dataset.kind = state.error ? "error" : "";
  syncBackdrop();
  syncMenuMaps();
  paintLoading();
  if (screen === "home" && state.map) {
    // The newest local replay of this map and track: the Replays tab's "last run".
    const last = state.replays
      .filter((item) => item.map === state.map && item.track === state.track)
      .sort((x, y) => y.recordedAt - x.recordedAt)[0];
    if (!app.classList.contains("native-steady")) send({ type: "replays", action: "list" });
    // Practice works where the host says (web rules.ts practiceUnavailable): rooms too, never a gauntlet or a replay.
    const practice =
      state.practice.available && !state.practice.unavailable && !gauntlet.id && !state.playback.active
        ? {
            on: state.practice.mode,
            count: state.practice.count,
            toggle: () => {
              const toggle = () => {
                send({ type: "practice", action: "toggle" });
                send({ type: "resume" });
              };
              if (state.practice.mode) toggle();
              else void runGuard.menu("menuPractice", toggle);
            },
            checkpoints: () => {
              send({ type: "practice", action: "menu" });
              send({ type: "resume" });
            },
            timescale:
              state.practice.timescale !== undefined &&
              !roomService.view.id &&
              state.style !== "segmented" &&
              state.style !== "tas"
                ? {
                    value: state.practice.timescale,
                    set: (value: number) => sendChatAction({ type: "chatAction", action: "timescale", value }),
                  }
                : null,
          }
        : null;
    const pause = pauseScreen({
      map: state.map,
      style: state.style,
      track: state.track,
      room: !!roomService.view.id,
      restartKey: state.settings.binds.restart?.[0],
      resume: () => send({ type: "resume" }),
      restart: () => void runGuard.menu("menuRestart", () => send({ type: "restart" })),
      leave: () => void runGuard.menu("menuLeave", leaveMap),
      quit: () => exitFromMenu(true),
      practice,
      binds: state.settings.binds,
      bonuses: state.bonusTracks ?? [],
      // As !main and !b1 do it: the host restarts on the track in place.
      playTrack: gauntlet.id
        ? null
        : (track) =>
            void runGuard.menu("menuTrack", () => {
              sendChatAction({ type: "chatAction", action: "restart", track });
              send({ type: "resume" });
            }),
      clearStart: state.startPoint
        ? () => {
            sendChatAction({ type: "chatAction", action: "clearStart" });
            send({ type: "resume" });
          }
        : null,
      pick: (id) => selectMap(id),
      replayTab: {
        watchPB: () => void watchRequest({ target: { pb: true } }).catch((error) => notice((error as Error).message)),
        watchLast: last ? () => playLocalReplay(last.id) : null,
        exportLast: last ? () => send({ type: "replay", action: "export", id: last.id }) : null,
        load: (file) => {
          void file
            .arrayBuffer()
            .then((bytes) => sendReplay(new Uint8Array(bytes), "play", file.name))
            .catch((error) => notice((error as Error).message));
        },
      },
      screen: {
        values: {
          hud: state.settings.hud,
          crosshair: state.settings.crosshair,
          viewmodel: state.settings.viewmodel,
          jumpStats: state.settings.jumpStats,
          strafeTrainer: state.settings.strafeTrainer,
        },
        set: (key, on) => send({ type: "settings", patch: { [key]: on } }),
        allHud: () => openSettings("hud"),
        editLayout: () => send({ type: "hudEditor" }),
      },
      keys: () => openSettings("keys"),
      servers: () => show(roomService.view.id ? "room" : "servers"),
      maps: () => show("maps"),
      learn: () => show("tutorial"),
      loadout: () => show("loadout"),
      settings: () => show("settings"),
      profile: (id) => openProfile(id),
      ranks: () => show("ranks"),
      replays: () => show("replays"),
      setStyle: (id) => {
        if (state.loading) return;
        if (gauntlet.modeLock && id !== state.style) {
          notice(gauntlet.modeLock);
          return;
        }
        const pick = () => {
          setSelectedStyle(id);
          render();
        };
        if (id === state.style) pick();
        else void runGuard.menu("menuStyle", pick);
      },
      web: openWeb,
    });
    pause.querySelector(".pause-head")?.append(h("div#native-finish-result"));
    for (const control of pause.querySelectorAll<HTMLButtonElement>(".rail-list button"))
      control.disabled = !!state.loading;
    app.replaceChildren(pause);
    if (!app.classList.contains("native-steady"))
      pause.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
    paintFinish();
  } else if (screen === "home") {
    // (Tiles land after the map index: a click during a load is refused here, not by a disabled state they missed.)
    const home = homeScreen({
      style: state.style,
      play: () => show("maps"),
      pick: (id) => {
        if (state.loading) logToHost(`map pick ${id} ignored: another map is loading`);
        else selectMap(id);
      },
      settings: () => show("settings"),
      loadout: () => show("loadout"),
      profile: (id) => openProfile(id),
      ranks: () => show("ranks"),
      stats: () => show("stats"),
      servers: () => show(roomService.view.id ? "room" : "servers"),
      learn: () => show("tutorial"),
      replays: () => show("replays"),
      credits: () => show("credits"),
      quit: () => exitFromMenu(false),
      web: openWeb,
      gauntlets: () => show("gauntlets"),
      recap: () => void openRecap(null),
      playDaily: (day, map, style, endsAt) => {
        if (state.loading) logToHost(`daily ${map} ignored: another map is loading`);
        else playDaily(day, map, style, endsAt);
      },
      background: () => void showMenuBackground(),
    });
    for (const control of home.querySelectorAll<HTMLButtonElement>(".home-menu button, .home-tile"))
      control.disabled = !!state.loading;
    app.replaceChildren(home);
    if (!app.classList.contains("native-steady"))
      home.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  } else if (screen === "maps") {
    const maps = mapBrowser({
      current: state.map,
      style: state.style,
      onPick: selectMap,
      focus: focusMap,
    });
    browser = maps;
    focusMap = undefined;
    const head = heading("Choose a map", state.map ? `playing ${state.map}` : null, () => closeMapPanel(maps));
    if (api.available()) head.append(fullLink("Gauntlets", () => show("gauntlets")));
    app.replaceChildren(h("section.panel.panel-wide.panel-maps.native-maps", null, head, maps));
  } else if (screen === "gauntlets") {
    app.replaceChildren(
      h("section.panel.panel-wide.panel-gauntlets", null, heading("Gauntlets"), gauntletsScreen(gauntletActions)),
    );
  } else if (screen === "gauntlet") {
    // (The title is the gauntlet's once it has loaded.)
    const head = heading("Gauntlet"),
      title = (text: string) => void (head.querySelector("h2")!.textContent = text);
    const g = gauntletView;
    app.replaceChildren(
      h(
        "section.panel.panel-wide.panel-gauntlet",
        null,
        head,
        g.attempt
          ? gauntletResult(g.slug, g.attempt, gauntletActions, { title })
          : gauntletScreen(g.slug, gauntletActions, { title }),
      ),
    );
  } else if (screen === "support") {
    const { head, tabs } = tabbedHeading("Support");
    const support = nativeSupportScreen({
      tabsHost: tabs,
      loadout: () => void ownProfile("loadout"),
      editCard: () => void ownProfile("card"),
    });
    app.replaceChildren(h("section.panel.panel-wide.panel-support.native-support", null, head, support));
  } else if (screen === "settings") {
    app.replaceChildren(h("section.panel.native-settings", null, heading("Settings"), settingsPanel()));
  } else if (screen === "credits") {
    app.replaceChildren(h("section.panel.panel-wide.native-credits", null, heading("Credits"), creditsPanel()));
  } else if (screen === "replays" && state.playback.active) {
    showViewer();
  } else if (screen === "replays") {
    app.replaceChildren(
      h("section.panel.panel-wide.native-replay-screen", null, heading("Replays"), replayPanel(notice)),
    );
  } else if (screen === "servers") {
    app.replaceChildren(
      h(
        "section.panel.panel-wide.native-servers",
        null,
        heading("Play online"),
        serverBrowser({ map: state.map, onSolo: () => show("maps"), profile: (id) => openProfile(id) }),
      ),
    );
  } else if (screen === "room") {
    app.replaceChildren(
      h(
        "section.panel.panel-wide.native-room-screen",
        null,
        heading("Current room"),
        roomPanel(
          roomService,
          (id) => openProfile(id),
          notice,
          (text) => chatService.submit(text),
        ),
      ),
    );
  } else if (screen === "ranks") {
    app.replaceChildren(
      h(
        "section.panel.panel-wide.panel-ranks.native-ranks",
        null,
        heading("Ranks"),
        ranksScreen(rankScope, {
          page: rankPage,
          onChange: (scope, page) => {
            rankScope = scope;
            rankPage = page;
          },
        }),
      ),
    );
  } else if (screen === "stats") {
    const head = heading("Stats");
    if (api.available()) head.append(fullLink("Your stats", () => void ownProfile("stats")));
    app.replaceChildren(h("section.panel.panel-wide.panel-stats.native-stats", null, head, statsScreen()));
  } else if (screen === "loadout") {
    // The web's Loadout is your profile's Loadout tab (signed out: that tab alone), under "Profile".
    const { head, tabs } = tabbedHeading("Profile");
    app.replaceChildren(
      h(
        "section.panel.panel-wide.panel-profile.native-loadout",
        null,
        head,
        cosmeticsPanel(playMap, loadoutSlot, tabs),
      ),
    );
  } else if (screen === "tutorial") {
    app.replaceChildren(
      h("section.panel.panel-wide.native-tutorial-screen", null, heading("Tutorial"), tutorialPanel()),
    );
  } else {
    const { head, tabs } = tabbedHeading("Profile");
    const profile = profilePanel(profileId, playMap, () => show("loadout"), { ...profileOpen, tabsHost: tabs });
    app.replaceChildren(h("section.panel.panel-wide.panel-profile.native-profile", null, head, profile));
  }
  // Privacy · Terms · Credits under every panel screen (web menu.ts render).
  if (screen !== "home") app.querySelector(":scope > .panel")?.append(legalLinks());
  if (screen !== "home" && screen !== "maps" && !app.classList.contains("native-steady")) focusFirstControl();
}
/** A screen opens with its first control focused, as on the web (menu.ts render): the keyboard and pad start there. */
function focusFirstControl(): void {
  const first =
    app.querySelector<HTMLElement>("[data-autofocus]") ??
    app.querySelector<HTMLElement>("button:not([disabled]), [href], input, select");
  first?.focus({ preventScroll: true });
}

const activityService = new NativeActivityService({
  store: {
    read: () => JSON.parse(localStorage.getItem("bunnyhop:native-playtime-pending") ?? "null"),
    write: (value) => {
      if (value) localStorage.setItem("bunnyhop:native-playtime-pending", JSON.stringify(value));
      else localStorage.removeItem("bunnyhop:native-playtime-pending");
    },
  },
  now: () => Date.now(),
  generation: accountGeneration,
  account: async () => {
    const user = await api.me();
    return api.meStale() ? undefined : (user?.id ?? null);
  },
  report: (seconds, dispatch) => api.reportPlaytime(seconds, dispatch),
  local: (delta) => {
    if (delta.loaded) recordMapPlayed(delta.map);
    for (let i = 0; i < delta.jumps; i++) countJump();
    if (delta.map !== "bhop_lol_tutorial") {
      mapTime.played(delta.map, delta.seconds);
      for (let i = 0; i < delta.attempts; i++) mapTime.attempt(delta.map);
    }
  },
});
void activityService.refreshAccount();
window.addEventListener("bunnyhop:account", () => {
  void activityService.refreshAccount();
});
const keepRunLineMs = 8000;
function refreshAccount(): void {
  accountChanged();
  // A "forgot password" sign-in that landed: straight to setting the new one. Abandoned ones have no window open.
  if (!takePasswordReset()) return;
  void api.account().then(
    (view) => {
      if (view.password.resetUntil) openAccountPanel("password");
    },
    () => undefined,
  );
}
const raceGhosts = new NativeRaceGhosts({
  pb: ({ map, style, track }) => loadPBReplay(map, style, track),
  wr: async ({ map, style, track }) => {
    if (!api.available()) return null;
    const top = await worldRecord(map, style, track);
    return top ? api.replay(top.runId) : null;
  },
  base64: base64Bytes,
  send,
});
function updateRaceGhosts(): void {
  raceGhosts.update(
    state.map && !state.loading && !state.playback.active && !state.tutorial.active
      ? { map: state.map, style: state.style, track: state.track, generation: state.ghostGeneration }
      : null,
    prefs.get(),
    state.ghosts,
    state.replays,
  );
}
prefs.watch(updateRaceGhosts);
window.addEventListener("bunnyhop:account", () => {
  raceGhosts.refresh();
  updateRaceGhosts();
});
const nativeWorldRecord = new NativeWorldRecord(worldRecord, (context, seconds) =>
  send({ type: "worldRecord", ...context, seconds }),
);
const hudLeaderboard = new NativeHudLeaderboard(placeBoard, (message) => send(message));
const mapMedals = new NativeMapMedals({
  map: async (map, style) => (await onlineMaps(style))?.get(map),
  best: (map, style) => getPB(map, style),
  send,
});
window.addEventListener("bunnyhop:pbs", () => mapMedals.refresh());
/** After your own verified run or an account change the cached board's `me` row is out of date. */
function refreshHudLeaderboard(): void {
  forgetBoards();
  hudLeaderboard.refresh();
}
// Also after your own verified run: the run service's refreshAccount fires this event.
window.addEventListener("bunnyhop:account", refreshHudLeaderboard);
/** The board and attempt a host report names: null with no map or no service, undefined if it doesn't say. */
function reportedBoard(report: Record<string, unknown>): BoardContext | null | undefined {
  const { map, style, track, runGeneration } = report;
  if (typeof map !== "string" || typeof style !== "string") return undefined;
  if (!Number.isSafeInteger(track) || !Number.isSafeInteger(runGeneration)) return undefined;
  if (!map || report.loading || !api.available()) return null;
  return { map, style, track: Number(track), generation: Number(runGeneration) };
}
const mapZoneWarning = new MapZoneWarning(
  async (map) => (await fetchMapIndex()).find((entry) => entry.name === map)?.zoneWarning,
  (text, ms) => send({ type: "hudToast", text, ms }),
);

/** The solo Tab board's tier (solo-tier.ts). */
const soloTier = new SoloTier(mapTier, (map, tier) => send({ type: "mapTier", map, tier }));

function receive(value: unknown): void {
  const report = value as Record<string, unknown> | null;
  const board = report ? reportedBoard(report) : undefined;
  if (board !== undefined) {
    nativeWorldRecord.update(board);
    // The tutorial has no board (the website's HUD skips it too).
    const ranked = board && board.map !== "bhop_lol_tutorial" ? board : null;
    hudLeaderboard.update(ranked);
    mapMedals.update(ranked);
  }

  if (value && typeof value === "object" && (value as { type?: string }).type === "auth") {
    refreshAccount();
    return;
  }
  const structural = () =>
    JSON.stringify({
      map: state.map,
      loading: state.loading,
      error: state.error,
      paused: state.paused,
      style: state.style,
      track: state.track,
      playback: state.playback.active,
    });
  const before = structural(),
    mapBefore = state.map;
  if (value && typeof value === "object" && (value as { paused?: unknown }).paused === false) releaseKeepRunField();
  let finishChanged = false;
  if (value && typeof value === "object" && "timer" in value) {
    const timer = (value as { timer: unknown }).timer;
    const next = readFinish(timer);
    timerStatus = Number((timer as { status?: unknown } | null)?.status) || 0;
    const seconds = Number((timer as { seconds?: unknown } | null)?.seconds) || 0;
    // (This report's practice, when it has one: state may not have taken it yet.)
    const practice = (value as { practice?: { active?: unknown } }).practice;
    const practicing = practice ? practice.active === true : state.practice.active;
    runGuard.timer(seconds, timerStatus === RUN_TIMER_RUNNING, practicing);
    finishChanged = JSON.stringify(next) !== JSON.stringify(finishSummary);
    finishSummary = next;
  }
  // The pause screen also follows practice, the local replays (its Replays tab's last run) and the HUD switches.
  const paused = () =>
    JSON.stringify([
      state.practice,
      state.replays.length,
      state.replays[0]?.id,
      state.settings.hud,
      state.settings.crosshair,
      state.settings.viewmodel,
      state.settings.jumpStats,
      state.settings.strafeTrainer,
    ]);
  const pauseBefore = paused();
  const applied = applyState(value);
  updateRaceGhosts();
  mapZoneWarning.mapChanged(state.map);
  soloTier.mapChanged(state.map);
  // The vendored Settings and pause rows for this map's own look read it from here (web main.ts sets it per page).
  setLookMapNow(state.map);
  applyReplayHostState(value);
  applyVideoQueueState(value);
  applyHostSkies(value);
  applyChatFeatures(value);
  if (applied) applySemanticPalette(state.settings.colorBlind);
  // A newly picked map is up: the next Esc in game is the pause menu, not the browser it was picked from.
  if (applied && state.map && state.map !== mapBefore) nextMap.opened(state.style);
  if (applied && state.map && state.map !== mapBefore && !state.playback.active && LEAVE_FOR_GAME.has(screen)) {
    backStack = [];
    screen = "home";
  }
  if (applied && structural() !== before) render();
  else if (screen === "home" && state.map && paused() !== pauseBefore) render();
  else if (finishChanged && screen === "home") paintFinish();
  paintLoading();
  if (finishChanged && !finishSummary) gauntletLine = null;
  gauntlet.onHostState();
  roomService.hostMap(state.map, !!state.loading);
  // The Daily room shows the day's HUD line as solo play does; other rooms have their own.
  nativeDaily.update(
    state.loading ? null : state.map,
    state.style,
    !!roomService.view.id && !roomService.view.room?.daily,
  );
  syncingStyle = true;
  setSelectedStyle(state.style);
  syncingStyle = false;
  if (state.map) setPlaying(state.map, state.style);
  setWatching(state.playback.active ? state.map : false);
  window.dispatchEvent(new CustomEvent("bunnyhop:host-state", { detail: state }));
}
/** The chat bind's first key, as players read it ("Y"), or null while chat has no key. */
function chatKeyLabel(): string | null {
  const code = state.settings.binds.chat?.[0];
  return code ? keyLabel(code) : null;
}
const nativeGainLogs = new NativeGainLogs(
  gainLogs,
  { relayLog: (log) => roomService.relayLog(log) },
  () => prefs.get().hud.logs,
);
const roomService = new NativeRoomService({
  gainLogs: nativeGainLogs.roomSide(
    (id) => voicePeople.muted(id) || !!friendsView()?.blocked.some((blocked) => blocked.id === id),
  ),
  chatKey: chatKeyLabel,
  heldKnife: getHeldLoadout,
  connect: (id, handlers) => new RoomConnection(id, () => state.style, handlers),
  voiceEnabled: () => state.settings.voiceEnabled,
  chatJoins: () => prefs.get().hud.chat.joins,
  dailyRoom: (daily) => playDailyRoom(daily),
  ensureAccount: async () => {
    try {
      const user = await api.me();
      if (api.meStale()) return false;
      roomAccount.capture(user?.id ?? null);
      return !!user;
    } catch {
      return false;
    }
  },
  send,
});
onHeldLoadout(() => roomService.heldKnifeChanged());
// !logs, cl_logs and Settings change the bar the room is asked for.
prefs.watch(() => roomService.syncLogs());
prefs.watch(() => roomService.syncKeyLine());
const chatService = new NativeChatService(
  roomService,
  () => {
    send({ type: "chatAction", action: "openRoom" } as unknown as Parameters<typeof send>[0]);
    show("room");
  },
  runGuard,
);
/** Exit game (exit-game.ts): the main menu and the console never ask; the pause menu asks during a timed run. */
function exitFromMenu(ask: boolean): void {
  void exitGame(
    {
      runInProgress: () => !!state.map && timerStatus === RUN_TIMER_RUNNING,
      uploading: () => uploadingStatus(runServiceStatus),
      confirm: () =>
        confirmDialog({ title: "Exit the game?", body: "The run you're on won't be saved.", confirm: "Exit game" }),
      waiting: () => notice("Sending your run first."),
      quit: () => send({ type: "quit" }),
    },
    ask,
  );
}
installNativeConsole({
  quit: () => exitFromMenu(false),
  action: (action, down) => {
    if (down !== undefined) {
      send({ type: "consoleAction", action, down });
      return true;
    }
    if (action === "jumpToggle") {
      send({ type: "consoleAction", action, down: true });
      return true;
    }
    if (action === "restart" || action === "restartMain") send({ type: "restart" });
    else if (action === "noclip") send({ type: "practice", action: "noclip" });
    else if (action === "practice") send({ type: "practice", action: "toggle" });
    else if (action === "cpSave") send({ type: "practice", action: "save" });
    else if (action === "cpTeleport") send({ type: "practice", action: "tele" });
    else if (action === "cpPrev") send({ type: "practice", action: "prev" });
    else if (action === "cpNext") send({ type: "practice", action: "next" });
    else if (state.map) {
      // Every other action (paint_clear, measure, thirdperson, slot1, drop...): the host's act() knows them all.
      // A typed or bound once-command is a press; inspect and paint also get the release a key would send.
      send({ type: "consoleAction", action, down: true });
      if (action === "inspect" || action === "paint") send({ type: "consoleAction", action, down: false });
    } else return false;
    return true;
  },
  chat: (line, reply) => {
    if (!state.map) return false;
    chatService.submit(line);
    return true;
  },
  map: (name) => {
    const id = name.trim().toLowerCase();
    if (!/^[\w.-]{1,64}$/.test(id)) return `"${name}" isn't a map name.`;
    selectMap(id, false);
    return null;
  },
  maps: async () => (await fetchMapIndex()).map((entry) => entry.name),
  menu: () => {
    if (!state.map) return false;
    leaveMap();
    return true;
  },
  notice,
});
const roomAccount = new RoomAccountBoundary(() => chatService.resetAccount());
roomService.subscribe(() => {
  const view = roomService.view;
  setRoomPresence(view.id && view.room ? { id: view.id, name: view.room.name } : null);
});
// The Tab board the host draws in game: the room screen's rows (host-decoration.ts).
const scoreboardFeed = new ScoreboardFeed((board) => send(board));
const avatarFeed = new AvatarFeed(
  { listing: listServers, decode: decodeAvatar, post: (picture) => send(picture), now: () => performance.now() },
  sendScoreboard,
);
function sendScoreboard(): void {
  const clock = {
    now: roomService.clockNow(),
    server: roomService.serverNow(),
    ping: roomService.ping(),
    at: Date.now(),
  };
  scoreboardFeed.update(hostScoreboard(roomService.view, clock, chatKeyLabel(), (id) => avatarFeed.nameOf(id)));
}
roomService.subscribe(() => {
  const view = roomService.view;
  if (view.id) {
    avatarFeed.update(
      view.players.map((player) => player.id),
      !view.room?.private,
    );
  }
  sendScoreboard();
});
function sendOwnAvatar(): void {
  void me().then(
    (user) => avatarFeed.yours(user),
    () => undefined,
  );
}
window.addEventListener("bunnyhop:account", sendOwnAvatar);
sendOwnAvatar();
onBeforeSend((message) => {
  // Replay playback and !spec keep the room transport alive. The native viewer overlays the current screen;
  // detaching the room here made every replay opened from a room look like an explicit leave.
  if (roomService.view.id && leaveRoomBefore(message)) roomService.leave();
});
setRaceTag((board) => {
  const roomTag = roomRaceTag(roomService.view.roomRace, board);
  if (roomTag) return roomTag;
  const race = roomService.view.race;
  return race &&
    race.state === "live" &&
    race.map === board.map &&
    race.style === board.style &&
    race.track === board.track
    ? race.id
    : null;
});
/** Everything running for the map stops (map-lifecycle.ts). The host calls it as onLeaveMap for every leave_map. */
const teardownMap = leaveMapTeardown({
  room: roomService,
  gauntlet: { leave: () => gauntlet.leave() },
  clear: () => {
    finishSummary = null;
    gauntletLine = null;
    paintFinish();
    if (screen === "room") show("home");
  },
});
function leaveMap(): void {
  if (!state.map) return;
  runGuard.clear();
  teardownMap();
  send({ type: "leaveMap" });
}
const gauntlet = new NativeGauntlet({
  api,
  send,
  map: () => state.map,
  loading: () => !!state.loading,
  notice,
  account: async () => {
    const user = await api.me();
    return api.meStale() ? undefined : (user?.id ?? null);
  },
  result: (slug, attempt) => openGauntlet(slug, attempt),
  line: (text, ok) => {
    gauntletLine = text ? { text, ok } : null;
    paintFinish();
  },
  // Enter or a click goes to the next map at once (web gauntlet/mode.ts goTo).
  listenGo: (go) => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === "Enter" || event.code === "NumpadEnter") {
        event.preventDefault();
        go();
      }
    };
    const onClick = (event: MouseEvent) => {
      if (event.button === 0) go();
    };
    addEventListener("keydown", onKey, true);
    addEventListener("mousedown", onClick, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      removeEventListener("mousedown", onClick, true);
    };
  },
});
const gameBinds = () => ({ binds: state.settings.binds, cmdBinds: state.settings.cmdBinds });
// The overall place and rank title before a run: every fresh own profile says them (web online.ts).
onMyProfile(noteStanding);
/** What a verified run earned, on the finish card and in the popups after it. */
const runEarned = new NativeRunEarned({
  send,
  profile: myProfile,
  forget: () => {
    refreshMyProfile();
    forgetBoards();
  },
  account: () => lastKnownMe()?.id ?? null,
  binds: gameBinds,
  keyLabel,
  equip: equipNow,
});
/** Enter on the finish card. */
const nextMap = new NativeNextMap({
  send,
  index: fetchMapIndex,
  online: (style) => onlineMaps(style),
  kind: (run) => ({
    practice: state.practice.active || run.map === TUTORIAL_MAP,
    multiplayer: !!roomService.view.id,
    racing: currentRace(run) !== null,
    gauntlet: !!gauntlet.id,
    queued: false,
  }),
  bound: (code) => {
    const { binds, cmdBinds } = gameBinds();
    return !!cmdBinds[code] || Object.values(binds).some((keys) => keys.includes(code));
  },
  open: (map) => selectMap(map),
});
const runService = new NativeRunService({
  api,
  dpi: profileDpi,
  // The end card's line for a guest. The field itself is in the pause menu, where game keys don't go.
  verifiedBest: () =>
    void keepRunOffer().then((line) => {
      if (line) send({ type: "hudToast", text: line, ms: keepRunLineMs });
    }),
  account: async () => {
    const user = await api.me();
    return api.meStale() ? null : (user?.id ?? null);
  },
  context: (identity, generation) => ({
    room: currentRoom(),
    race: currentRace(identity),
    gauntlet: gauntlet.tag(identity, generation, finishSummary?.seconds ?? null),
    daily: nativeDaily.entry(identity),
  }),
  dailyLine: (result, run) => nativeDaily.result(result, run),
  holdGauntlet: (attempt, generation) => gauntlet.holds(attempt, generation),
  verified: (generation, result, run) => {
    void runEarned.verified(generation, result);
    mapMedals.verdict(run, verdictMedal(result));
    noteSubmittedRun(result.id);
    if (!run) return;
    noteVerifiedRun({
      runId: result.id,
      map: run.map,
      style: run.style,
      track: run.track,
      time: result.time ?? finishSummary?.seconds ?? 0,
      rank: result.pb ? (result.rank ?? null) : null,
    });
  },
  savedRunUploaded: (map) => send({ type: "hudToast", text: `Your saved run on ${map} was uploaded.`, ms: 5000 }),
  uploads: nativeUploadStore,
  version: () => api.version(),
  origin: () => location.origin,
  send: (message) => {
    send(message);
    runServiceStatus = message.status;
    gauntlet.onRunStatus(message, finishSummary?.seconds ?? null);
    if (message.message) notice(message.message);
    if (message.status === "verified") refreshAccount();
  },
});
window.addEventListener("online", () => setTimeout(() => runService.online(), 1500 + Math.random() * 3000));
// Replay headers carry the display name the web stamps on its own (account.ts's local name, "player" when signed out
// or a guest without one). Sent at start, on account changes and whenever a rename lands, never repeated otherwise.
let sentPlayerName: string | null = null;
const syncPlayerName = () => {
  const name = localName();
  if (name !== sentPlayerName) {
    sentPlayerName = name;
    send({ type: "playerName", name });
  }
};
syncPlayerName();
setInterval(syncPlayerName, 2000);
window.addEventListener("bunnyhop:account", () => {
  void roomAccount.refresh(async () => {
    const user = await api.me();
    return api.meStale() ? undefined : (user?.id ?? null);
  });
  syncPlayerName();
  runService.refreshAccount();
  void api.me().then(
    (user) => {
      if (!api.meStale()) gauntlet.onAccount(user?.id ?? null);
    },
    () => {},
  );
});
const onGamepad = installGamepadNavigation(() => !state.map || state.paused);
const introHooks = {
  play: selectMap,
  learn: () => show("tutorial"),
  active: () => screen === "home" && !state.map && !state.loading,
};
setReplayIntro(() => openOnboarding(introHooks));
window.addEventListener("bunnyhop:intro", () => openOnboarding(introHooks));
window.bunnyhopNativeMenu = {
  onGamepad,
  onActivity: (value) => activityService.receive(value),
  onState: receive,
  onAuth: refreshAccount,
  onGainLog: (value) => nativeGainLogs.own(value),
  onRunEvent: (value) => {
    void runService.receive(value);
    const run = finishOf(value);
    if (run) void nextMap.finished(run);
  },
  open: (next, focus) => {
    if (next === "intro") {
      openOnboarding(introHooks);
      return;
    }
    if (next === "rooms") next = "servers";
    if (next === "leave") {
      leaveMap();
      return;
    }
    if (next === "gauntlet" && !gauntletView.slug) next = "gauntlets";
    if (next === "loadout") show("loadout", { slot: typeof focus === "string" ? focus : null });
    else if (SCREENS.includes(next as Screen)) show(next as Screen);
    if (next === "settings" && focus) focusSettingsSection(app, focus);
    if (next === "room" && focus === "chat")
      document.querySelector<HTMLInputElement>(".native-room-chat-form input")?.focus();
  },
  onChatSubmit: (value: unknown) => chatService.submit(value),
  onChatSuggest: (value: unknown) => chatService.suggest(value),
  onRoomControl: (value: unknown) => chatService.control(value),
  onKnifePick: setKnifePick,
  onRoomPose: (value) => {
    roomService.pose(value);
  },
  onRoomCommand: (value) => {
    roomService.command(value);
  },
  onRunClock: (value) => runGuard.update(value),
  onRoomPractice: (value, speed) => roomService.practice(value === true, typeof speed === "number" ? speed : 1),
  onVoiceUp: (value) => void roomService.voice.up(value),
  // A friend pressed Join on your Discord activity. The host has already checked the secret.
  settle,
  onLeaveMap: teardownMap,
  onReplayTimeline: applyReplayTimeline,
  onPop: (id, shown) => runEarned.onPop(id, shown),
  onResultEquip: (id) => void runEarned.onEquip(id),
  onResultNext: () => nextMap.go(),
  onCopyStartResult: (value) => chatService.copyStart.receive(value),
  onCopyStartPlayer: (slot) => {
    void chatService.copyStart.player(slot);
  },
  onPracticeFromReplayResult: (value) => practiceFromReplay.receive(value),
  joinRoom: (id) => {
    if (typeof id !== "string" || !/^(?:[a-z0-9][a-z0-9-]{0,31}|p-[a-z2-7]{10})$/.test(id)) return;
    void runGuard.menu("menuLeave", () => {
      void roomService.join(id).catch(() => notice("Couldn't join that room."));
      show("room");
    });
  },
  onChatLink: (raw: string) => {
    const url = safeNativeChatUrl(raw);
    if (url) nativeNavigate(url);
  },
  version: 2,
};
window.addEventListener("bunnyhop:native-state", (event) => receive((event as CustomEvent).detail));
window.addEventListener("bunnyhop:native-auth", refreshAccount);
window.addEventListener("bunnyhop-native-auth", (event) => {
  if ((event as CustomEvent<{ status?: string }>).detail?.status === "complete") refreshAccount();
});
onNavigate((request) => {
  if (request.screen === "profile") openProfile(request.id, request.tab, request.slot);
  else if (request.screen === "maps") {
    focusMap = request.focus;
    show("maps");
  } else if (request.screen === "servers") show("servers");
  else if (request.screen === "ranks") {
    rankScope = request.scope ?? "all";
    rankPage = request.page ?? 1;
    show("ranks");
  } else if (request.screen === "stats") show("stats");
  else if (request.screen === "loadout") show("loadout", { slot: request.slot ?? null });
  else if (request.screen === "gauntlets") show("gauntlets");
  else if (request.screen === "gauntlet") openGauntlet(request.slug, request.attempt ?? null);
  else if (request.screen === "support") show("support");
  else if (request.screen === "recap") void openRecap(request.id ?? null);
  else notice("This screen is not available in the native menu yet.");
});
// These existing UI request buses must never fall back to a web-game navigation.
onViewerRequest((request) => {
  void watchRequest(request).catch((error) => notice(error.message));
});
onRaceRequest((request) => {
  void raceRequest(request).catch((error) => notice(error.message));
});
onStyleChange((id) => {
  if (syncingStyle) return;
  state.style = id;
  send({ type: "style", id });
});
document.addEventListener(
  "click",
  (event) => {
    const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
    if (!anchor) return;
    event.preventDefault();
    // A link within the page (the credits' contents): scroll to it.
    const hash = anchor.getAttribute("href") ?? "";
    if (hash.startsWith("#")) {
      document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: "start" });
      return;
    }
    nativeNavigate(anchor.href);
  },
  true,
);
document.addEventListener("keydown", (event) => {
  if (event.key === "F10") {
    event.preventDefault();
    show("settings");
    focusSettingsSection(app, "display");
    return;
  }
  if (event.key === "Enter" && event.altKey) {
    event.preventDefault();
    if (!event.repeat) send({ type: "window", action: "toggleFullscreen" });
    return;
  }
  if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
  event.preventDefault();
  if (browser && closeMapPanel(browser)) return;
  if (screen !== "home") back();
  else if (state.map && !state.loading) send({ type: "resume" });
});
watchForAntipiracy();
installLobbyPaste(notice);
window.addEventListener("bunnyhop:tutorial", () => show("tutorial"));
window.addEventListener("bunnyhop:navigate", (event) => {
  let url: URL;
  try {
    url = new URL((event as CustomEvent<{ url: string }>).detail.url, "https://bunnyhop.lol");
  } catch {
    return;
  }
  // Another site (the Discord invite): the browser, if it's one the client opens at all.
  if (url.origin !== "https://bunnyhop.lol") {
    if (!openExternal(url.href)) notice("This external link is not available in the native menu.");
    return;
  }
  if (url.pathname.startsWith("/api/auth/")) {
    openAuth(url.href);
    return;
  }
  const room = url.searchParams.get("server");
  // An invite (/?lobby=<code>, from chat or a message): asked for first, then it comes back here as its room.
  const lobby = room ? null : lobbyIdFromParam(url.searchParams.get("lobby"));
  if (lobby) {
    void openRoom(lobby, notice);
    return;
  }
  if (room) {
    void runGuard.menu("menuLeave", () => {
      show("room");
      void roomService.join(room).catch((error) => notice(error.message));
    });
    return;
  }
  // A gauntlet attempt (ui/gauntlets.ts Start / Resume: /?map=<map>&gauntlet=<id>): played here, not in the browser.
  const attempt = url.searchParams.get("gauntlet");
  if (isAttemptId(attempt)) {
    show("home");
    void gauntlet.start(attempt, url.searchParams.get("map"));
    return;
  }
  // Watching an attempt (/g/<slug>/watch/<id>[?i=n]): split n's replay in native playback.
  const watch = watchFromUrl(url);
  if (watch) {
    void watchGauntletSplit(gauntletWatchDeps, watch.attemptId, watch.idx).catch((error) =>
      notice((error as Error).message),
    );
    return;
  }
  const page = /^\/g\/([a-z0-9-]+)\/?$/.exec(url.pathname);
  if (page) {
    openGauntlet(page[1], url.searchParams.get("attempt"));
    return;
  }
  if (url.pathname === "/gauntlets") {
    show("gauntlets");
    return;
  }
  // Head to head: run A in the native viewer with run B as its compare ghost (replays.ts).
  const pair = h2hFromPath(url.pathname);
  if (pair) {
    void watchRequest({ target: { runId: pair.a }, h2h: { runId: pair.b } }).catch(() => openWeb(url.pathname));
    return;
  }
  const replay = /^\/replay\/([\w-]+)$/.exec(url.pathname);
  if (replay) {
    void watchRequest({ target: { runId: replay[1] } }).catch((error) => notice(error.message));
    return;
  }
  const player = /^\/u\/([\w-]+)$/.exec(url.pathname);
  if (player) {
    openProfile(player[1], url.searchParams.get("tab"), url.searchParams.get("slot"));
    return;
  }
  if (url.searchParams.has("support")) {
    show("support");
    return;
  }
  const user = url.searchParams.get("u");
  if (user) {
    openProfile(user, url.searchParams.get("tab"), url.searchParams.get("slot"));
    return;
  }
  const map = url.searchParams.get("map");
  if (map) {
    if (isStyleId(url.searchParams.get("style"))) setSelectedStyle(url.searchParams.get("style") as typeof state.style);
    selectMap(map);
    return;
  }
  if (url.pathname === "/credits") {
    show("credits");
    return;
  }
  if (url.pathname === "/servers") show("servers");
  else if (url.pathname === "/ranks") show("ranks");
  else if (url.pathname === "/stats") show("stats");
  else if (url.pathname.startsWith("/maps")) {
    focusMap = url.pathname.split("/")[2];
    show("maps");
  } else if (url.pathname === "/" && !url.search) show("home");
  // A page only the website has (About, Support): opened there.
  else openWeb(url.pathname + url.search);
});
// WebKit stops a hidden page's animation clock (the host's menu view before it's shown, a hidden smoke window, an
// occluded window): every entrance, the tiles' landing and the backdrop's fade would wait at their first frame, opacity
// 0, and a snapshot shows an empty menu. While the clock stands still, html.native-clock-stopped ends them at once
// (native.css); once it runs again they play as on the web.
let clockCheck = 0;
function endAnimations(): number {
  // Ones already started (the backdrop's fade, a picture's fade-in, rows landing) jump to their end.
  let ended = 0;
  for (const animation of document.getAnimations())
    if (animation.playState !== "finished" && Number.isFinite(animation.effect?.getComputedTiming().endTime)) {
      animation.finish();
      ended++;
    }
  // An async decode waits for a paint that may never come: pictures decode with the next snapshot instead.
  for (const image of document.querySelectorAll<HTMLImageElement>('img[decoding="async"]')) image.decoding = "sync";
  return ended;
}
/**
 * For a screenshot: the menu as it will rest. Every entrance, fade and landing row ends now, pictures on screen finish
 * loading (up to `timeoutMs`), and anything those started ends too. The live app never calls it; the web's animations
 * play as usual.
 */
async function settle(timeoutMs = 3000): Promise<{ ended: number; pendingImages: number }> {
  let ended = endAnimations();
  const deadline = performance.now() + Math.max(0, Math.min(timeoutMs, 10000));
  const pending = () =>
    [...document.images].filter((image) => image.isConnected && !!image.currentSrc && !image.complete);
  while (pending().length && performance.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
  await new Promise((resolve) => setTimeout(resolve, 0));
  ended += endAnimations();
  return { ended, pendingImages: pending().length };
}
function watchAnimationClock(delay = 300): void {
  window.clearTimeout(clockCheck);
  const start = document.timeline.currentTime;
  clockCheck = window.setTimeout(() => {
    const stopped = document.timeline.currentTime === start;
    document.documentElement.classList.toggle("native-clock-stopped", stopped);
    // SMIL (the hop trail's dot) has its own clock: to its end, where the web's comes to rest.
    if (stopped) endAnimations();
    watchAnimationClock(stopped ? 1000 : 5000);
  }, delay);
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") document.documentElement.classList.remove("native-clock-stopped");
  watchAnimationClock();
});
watchAnimationClock();
// Feedback form ("Attach game info", feedback/modal.ts gameContext): what the native host says, its own settings.
setGameInfo(() => ({
  inGame: !!state.map,
  client: "native",
  ...(state.map ? { map: state.map, style: state.style, track: state.track, paused: state.paused } : {}),
  ...(state.playback.active ? { watchingReplay: true } : {}),
  // The game's own window, version and GPU (the modal would otherwise report the menu web view's).
  ...(state.client
    ? {
        nativeVersion: state.client.version,
        nativeBuild: state.client.build,
        gpu: { renderer: state.client.gpu },
        ...(state.client.viewport[0] ? { viewport: `${state.client.viewport[0]}x${state.client.viewport[1]}` } : {}),
        dpr: state.client.dpr,
      }
    : {}),
  nativeSettings: {
    sensitivity: state.settings.sensitivity,
    fov: state.settings.fov,
    vsync: state.settings.vsync,
    fpsLimit: state.settings.fpsLimit,
    limitQueuedFrames: state.settings.limitQueuedFrames,
  },
  // Mouse, frame-time and input-queue diagnostics, when the overlay has produced a sample.
  ...(latestMouseDiagnostics() ? { inputDiagnostics: latestMouseDiagnostics() } : {}),
}));
initSocial();
initDock();
initCosmetics();
installNowPlaying();
installNativeUiAudio();
installMuteButton();
installTutorialProgress();
installHudTheme();
initCustomCss();
installMenuBackdrop();
installMenuMaps();
watchMenuMotion();
render();
void maybeStartOnboarding(introHooks);
const graphics = window.__nativeMenuGraphics;
send({
  type: "ready",
  origin: location.origin,
  webglContexts: graphics?.contexts ?? 0,
  webglAttempts: graphics?.attempts ?? 0,
});

window.addEventListener("bunnyhop:host-state", () => chatService.copyStart.update());
// Voice on or off in settings: the room hears whether this socket listens.
window.addEventListener("bunnyhop:host-state", () => roomService.voice.sync());
installVoicePeople(send);
