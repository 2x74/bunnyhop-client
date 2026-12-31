// Overlay menu shell (#overlay): main menu, map browser, settings, controls help, loading screen
// and the in-game pause menu (with leaderboard + replay actions). Screens form a stack; Esc pops
// one level, and on the pause root Esc resumes. Session code feeds run/replay actions through
// renderMenu() (its contract predates this shell and is kept as is).

import { appHref, appLocation } from "./platform/navigation";
import { RANKED_MAX_HOURS } from "./run-limits";
import { getPB } from "./pb";
import { formatTime } from "./timer";
import { accountChip } from "./ui/account";
import { hopLoader, leapIntoMap } from "./brand/motion";
import { wordmark } from "./ui/brand";
import { afterPaint, arrowNav, h } from "./ui/dom";
import { statsScreen } from "./ui/stats-screen";
import { homeScreen } from "./ui/home";
import { itemSlug } from "./ui/item-slug";
import { leaderboardPanel } from "./ui/leaderboard";
import { closeMapPanel, fetchMapIndex, mapBrowser, mapHeartButton, onlineMaps, type MapEntry } from "./ui/maps";
import { queueLine, readQueue } from "./map-queue";
import { mapArt, mapImages } from "./ui/thumbs";
import { cancelBindCapture, settingsPanel } from "./ui/settings-panel";
import { ACTIONS, keyLabel, prefs, type Action } from "./ui/settings";
import { fullLink } from "./ui/your-place";
import { openStyleGuide } from "./ui/style-guide";
import { pauseMap } from "./ui/pause-map";
import { selectedStyle, setSelectedStyle } from "./ui/style-picker";
// --- profiles / ranks / tiers
import { api, type RunCard } from "./api";
import { raceRun, requestRace, requestRaceAfterReload, setRaceRunner, type RaceRequest } from "./player/race";
import { openReplayViewer } from "./viewer/request";
import { me, myProfile } from "./ui/account";
import { profileNotices } from "./ui/unlocks";
import { openGiftDialog } from "./ui/gifting";
import { scrollCue } from "./ui/scroll-cue";
import { mapAuthor, mapTier, tierBadge } from "./ui/maps";
import { clampTier, tierLabel, tierName } from "./tiers";
import { claimNextPop, onNavigate, requestSaveProgress, routeFromUrl, type NavRequest } from "./ui/nav";
import { ProfileHistory } from "./ui/profile-history";
import { profileScreen, type ProfileActions, type ProfileOpen, type ProfileTab } from "./ui/profile";
import { leaveRanksUrl, ranksScreen } from "./ui/ranks";
import { keepMapsUrl, leaveMapsUrl } from "./ui/maps-url";
import { gauntletResult, gauntletScreen, gauntletsScreen, leaveGauntletUrl, type GauntletScreens } from "./ui/gauntlets";
import { dailyScreen, leaveDailyUrl } from "./ui/daily";
import { leaveRecapUrl, recapScreen } from "./ui/recap";
import { dailyPlayHref } from "./daily/state";
import { stylePointsLine } from "./ranking";
import { OPEN_STYLES, playableStyles, STYLE_LINES, styleForTrack, styleLabel, trackStyleLocked, type StyleId } from "./styles";
import { gpuInfo } from "./gpu-info";
import { probedGpu, TOUCH_PLAY } from "./touch/mode";
import { hiddenDraws } from "./graphics/hidden-draws";
import { startLightModels } from "./graphics/light-models";
import type { PausePanel, PhoneHost, PhonePlace, PhoneScreen } from "./phone/index";
import { askStart } from "./phone/start";
import { chatCommands } from "./chat-commands";
import { helpPanelGroups } from "./chat-help";
import { trackName } from "./zones";
import type { PracticeReplayMeta } from "./practice-mode/replays";
import { TIMESCALE_STEPS, timescaleLabel } from "./practice-mode/timescale";
import { roomHeader, serverBrowser } from "./ui/servers";
import { onRoomPresence, roomActions, roomPresence } from "./net/presence";
import { audioCredits, sfx, uiOpen, uiSound } from "./audio";
import { attractLeave } from "./attract";
import { initGamepadNav } from "./ui/gamepad";
import { handleAuthReturn } from "./ui/account-email";
import { takePasswordReset } from "./ui/account-password";
import { lastVerifiedRun } from "./ui/share";
import { openSendRun } from "./social/send-run";
import { lostSlot } from "./social/lost-records";
import { accountChanged, onboardingMaybeNeeded, openAccount, setReplayIntro } from "./ui/account-state";
import { keepRunBlock } from "./ui/keep-run";
import { dailyGuestBlock } from "./ui/daily-guest";
import { openFeedback } from "./feedback/state";
import { openInbox, withInboxBadge } from "./inbox/state";
import { versionButton } from "./ui/changelog";
import { supportScreen } from "./ui/support";
import { legalLinks } from "./ui/legal";
import { discordLink, supportLink } from "./ui/community";
import { group } from "./ui/controls";
import { hideUiSwitch, quickGrid } from "./ui/quick-toggles";
import { mapLookRows } from "./ui/map-look-rows";
import { hudEditorAvailable, openHudEditor } from "./hud/editor";
import { icon, type IconName } from "./ui/icons";
import { lastRunEarned } from "./hud/earned";
import { hopIndicator } from "./ui/hop";
import { setBackdropFrozen } from "./ui/backdrop";
import { openTutorial, TUTORIAL_BOARD, TUTORIAL_MAP, tutorialPrompt } from "./tutorial/entry";
import { dismissKey, mascot, toast as notifyToast } from "./notify";
import { allowLeave, attemptInProgress, modalOpen } from "./play-lock";
import type { GuardAction } from "./run-guard";
import { askEndRun } from "./ui/end-run-ask";
import { saveItem } from "./storage-guard";
import { exitGame, exitGameShown } from "./exit-game";
import { confirmDialog } from "./ui/settings-transfer";
import { stopMenuWork, menuIdleAllowed } from "./ui/menu-work";
import { inputCheckHoldsLock } from "./input-check/active";

// The intro (ui/onboarding.ts) loads on demand: first visits, ?intro=1, or "Replay the intro" in the account panel.
const loadOnboarding = () => import("./ui/onboarding");
setReplayIntro(() => void loadOnboarding().then((m) => m.openOnboarding()));

export { fetchMapIndex, type MapEntry };

export interface MenuActions {
  map: string;
  /** Selected (main-track) style. */
  style: string;
  /** Track currently being run (0 = main, N = bonus N). */
  currentTrack?: () => number;
  /** Bonus tracks of the map (empty: no bonus UI). */
  bonuses?: number[];
  /** Pick a style (restarts on the main track in it). */
  onStyle?: (id: StyleId) => void;
  /** Restart onto a track (0 = main, N = bonus N). */
  onTrack?: (track: number) => void;
  onWatchPB: (() => void) | null;
  /** Open the run just finished in the replay viewer. */
  onWatchLast?: (() => void) | null;
  onExportLast: (() => void) | null;
  onLoadReplay: (file: File) => void;
  /** Practice mode (practice-mode/controller.ts): the rail's Practice item. Null where it isn't available (rooms, the
   * tutorial). */
  practice?: { on: boolean; toggle: () => void; timescale?: { value: number; set: (scale: number) => void } | null } | null;
  /** Asked at each draw: clears the start point and restarts, when this attempt is on one that doesn't count (session.ts onPracticeSpawn). */
  clearStart?: () => (() => void) | null;
  /** Asked at each draw: this map's practice replays kept on this device, newest first (practice-mode/replays.ts). */
  practiceReplays?: () => { meta: PracticeReplayMeta; watch: () => void }[];
  /** Asked at each draw: keeps this attempt as a practice replay (session.ts keepAttempt), or why it can't. */
  keepAttempt?: () => { go: (() => void) | null; why: string | null };
  /** Asked at each draw: sends the last practice finish to the Segmented board (session.ts submitSegmented), when it can go. */
  submitSegmented?: () => (() => void) | null;
  onClearPracticeReplays?: () => void;
}

type Screen = "home" | "maps" | "settings" | "controls" | "pause" | "loading" | "profile" | "ranks" | "servers" | "support" | "stats" | "gauntlets" | "gauntlet" | "daily" | "recap";

interface ShellHooks {
  /** Request pointer lock (resume play). */
  resume: () => void;
  restart: () => void;
  /** True while a replay is being watched (the watch bar owns input; the menu stays out). */
  watching: () => boolean;
  /** True while pointer-locked. */
  locked: () => boolean;
}

const LAST_MAP = "bunnyhop:last-map";

const S = {
  stack: [] as Screen[],
  hooks: null as ShellHooks | null,
  actions: null as MenuActions | null,
  inGame: false,
  started: false,
  pickResolve: null as ((name: string) => void) | null,
  /** Profile screen's player id / rank board scope. */
  profileId: "",
  /** Tab / Customise slot to open the profile on (end-of-run "new unlock", home "new" dot); then the last tab used. */
  profileOpen: {} as ProfileOpen,
  ranksScope: "all",
  /** Rank board page (kept for Back from a profile opened off the board). */
  ranksPage: 1,
  /** The gauntlet screen's gauntlet, and the attempt whose result it shows (ui/gauntlets.ts). */
  gauntlet: { slug: "", attempt: null } as { slug: string; attempt: string | null },
  /** The daily screen's day (ui/daily.ts); null: today. */
  dailyDay: null as string | null,
  /** The recap screen's player (ui/recap.ts); null: you. */
  recapId: null as string | null,
  /** Map the browser previews when it opens (a /maps/<name> link). */
  mapsFocus: null as string | null,
  /** Current map's tier (pause menu + loading screen). undefined = not looked up yet. */
  tier: undefined as number | null | undefined,
  lockLostAt: 0,
  /** Pause menu panel tab (kept across re-renders). */
  pauseTab: null as "map" | "board" | "replays" | "server" | "screen" | "help" | null,
  loading: null as { root: HTMLElement; title: HTMLElement; stage: HTMLElement; bar: HTMLElement; detail: HTMLElement; fill: HTMLElement; dot: HTMLElement; art: HTMLElement; sub: HTMLElement } | null,
  /** Leaving for a map (startLeave): the background keeps rendering for the camera's push until the art covers it. */
  leaveLive: false,
  /** A phone's menus (phone/shell.ts, phone/pause.ts): the place on show, the map whose sheet is open, the pause panel. */
  phone: { tab: "front" as PhonePlace, focus: null as string | null, pauseTab: "players" as PausePanel },
};

const overlay = () => document.getElementById("overlay")!;

function root(): HTMLElement {
  const o = overlay();
  let m = document.getElementById("menu");
  if (!m) {
    m = h("div#menu");
    o.replaceChildren(m);
  }
  return m;
}

function setVisible(v: boolean): void {
  overlay().classList.toggle("hidden", !v);
  document.body.classList.toggle("menu-open", v);
  syncBackdrop();
}

/** Screens that show the 3D scene behind them: home's live background, the pause menu, Settings' live previews. */
const LIVE_BEHIND = new Set<Screen>(["home", "pause", "settings"]);
/** Every other screen covers it: the scene is frozen into a blurred still while it shows (ui/backdrop.ts). */
function syncBackdrop(): void {
  const s = top();
  setBackdropFrozen(!overlay().classList.contains("hidden") && !!s && !LIVE_BEHIND.has(s) && !(s === "loading" && S.leaveLive), S.inGame ? "game" : "menu");
}

function top(): Screen | undefined {
  return S.stack[S.stack.length - 1];
}

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Screen changes animate with the View Transitions API where available (#menu is the only captured element, so the
 * live map background keeps rendering), else with the CSS enter animations on the new screen. The loading screen has
 * its own entrance (startLeave). The new screen is built synchronously (callers such as showLoading() fill it in right
 * away) and attached when the transition swaps.
 */
type VTDoc = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
let renderSeq = 0;
const canMorph = () => !!(document as VTDoc).startViewTransition && !reducedMotion() && !overlay().classList.contains("hidden") && !!root().firstElementChild;

/** Focused control per stacked screen, restored when you come back to it (keyboard flow). */
const focusMemo: (number | null)[] = [];
const focusables = () => [...root().querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, select")];

function push(s: Screen): void {
  const i = focusables().indexOf(document.activeElement as HTMLElement);
  focusMemo[S.stack.length - 1] = i >= 0 ? i : null;
  S.stack.push(s);
  render("in", true);
}

let profileBackPending = false;
function pop(): void {
  if (profileBackPending) return;
  if (S.stack.length > 1) {
    const profileBack = top() === "profile" && profileHistory.back();
    if (profileBack) {
      // Keep the live source screen (some map boards have no URL). After a reload the source is restored by main.ts.
      // (main.ts reloads on any other popstate; its listener runs first, so it asks before reloading.)
      if (profileBack === "local") {
        profileBackPending = true;
        claimNextPop(() => {
          profileBackPending = false;
          S.stack.pop();
          render("out", true);
        });
      }
      return;
    }
    S.stack.pop();
    render("out", true);
  }
}

function reset(s: Screen, animate = false): void {
  S.stack = [s];
  render("in", animate);
}

const BACK_ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H5M11 5.5 4.5 12 11 18.5"/></svg>';

/** `inner`: a step back inside the screen, taken before leaving it (true when it took one). */
function header(title: string, sub?: string | HTMLElement | null, inner?: () => boolean): HTMLElement {
  // The back arrow sits in the title's own type (Esc works everywhere, so no key chip).
  const back = h("button.screen-back", { type: "button", "aria-label": "Back", title: "Back (Esc)", onclick: () => inner?.() || pop(), html: BACK_ARROW });
  return h("header.screen-head", null, back, h("div.screen-title", null, h("h2", null, title), sub ? (typeof sub === "string" ? h("small", null, sub) : sub) : null));
}

// ---------------------------------------------------------------------------------------------
// Phones (TOUCH_PLAY): the main menu, the pause menu and the map list and ranks opened over another screen are screens
// of their own (phone/index.ts), loaded on a phone only. Every other screen is the one below.

// (The Loadout from the front menu, where main.ts never runs. An iPhone isn't asked for its chip: they are all alike.)
if (TOUCH_PLAY) (hiddenDraws.on = false), startLightModels(probedGpu() || (/Android/.test(navigator.userAgent) ? gpuInfo(true)?.renderer : "") || "");
const loadPhone = TOUCH_PLAY ? import("./phone/index") : null;

function phoneHost(): PhoneHost {
  return {
    inGame: S.inGame,
    started: S.started,
    actions: S.actions,
    tier: S.tier,
    room: roomPresence() ? roomActions() : null,
    get tab() { return S.phone.tab; },
    set tab(t) { S.phone.tab = t; },
    get focus() { return S.phone.focus; },
    set focus(m) { S.phone.focus = m; },
    setTab: phoneTab,
    get pauseTab() { return S.phone.pauseTab; },
    setPauseTab: (t) => (S.phone.pauseTab = t),
    pick: (map) => (askStart(map), pickMap(map)),
    resume: () => S.hooks?.resume(),
    restart: (track) => (track === undefined ? guardedResume("menuRestart", () => S.hooks?.restart()) : guardedResume("menuTrack", () => S.actions?.onTrack?.(track)))(),
    leave: guarded("menuLeave", goToMainMenu),
    leaveRoom: guarded("menuLeave", () => roomActions()?.leave()),
    maps: () => ((S.phone.focus = null), push("maps")),
    rooms: () => push("servers"),
    open: (screen) => push(screen),
    back: pop,
    profile: (id) => openProfile(id),
    loadout: () => openLoadout(),
  };
}

/** Goes to a place of the phone's main menu (and a map's sheet on Maps); over a map, to the map list or the room list. */
function phoneTab(tab: PhonePlace, focus: string | null = null): void {
  S.phone.tab = tab;
  S.phone.focus = focus;
  if (top() === "home") render();
  else if (S.inGame && tab === "maps" && top() !== "maps") push("maps");
  else if (S.inGame && tab === "online" && top() !== "servers") push("servers");
}

/** The phone's own screen for `s`, filled in once its code is here (it is asked for as the page starts); null: the screen below. */
function phoneScreen(s: Screen | undefined): HTMLElement | null {
  if (!loadPhone) return null;
  const kind: PhoneScreen | null = s === "home" || s === "maps" || s === "ranks" || s === "servers" || s === "pause" ? s : null;
  if (!kind) return null;
  const host = h("section.ph-host");
  void loadPhone.then((m) => {
    host.replaceChildren(m.phoneScreen(kind, phoneHost()));
    if (host.isConnected && (!document.activeElement || document.activeElement === document.body)) host.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  });
  return host;
}

function build(s: Screen | undefined): HTMLElement | null {
  const phone = phoneScreen(s);
  if (phone) return phone;
  switch (s) {
    case "home":
      prewarmLoadoutStartSoon();
      return homeScreen({
        play: () => ((S.mapsFocus = null), push("maps")),
        pick: pickMap,
        settings: () => push("settings"),
        loadout: () => openLoadout(),
        controls: () => push("controls"),
        profile: (id, tab) => openProfile(id, tab ? { tab: tab as ProfileOpen["tab"] } : {}),
        ranks: () => openRanks("all"),
        servers: () => push("servers"),
        gauntlets: api.available() ? () => push("gauntlets") : undefined,
        daily: api.available() ? (day) => openDaily(day ?? null) : undefined,
        recap: api.available() ? () => openRecap(null) : undefined,
        playDaily,
        support: () => push("support"),
        stats: () => push("stats"),
        // The tutorial lives at the top of the map list (tutorial/learn.ts): the home link opens the list on it.
        learn: () => ((S.mapsFocus = TUTORIAL_MAP), push("maps")),
        exit: exitGameShown() ? () => void exitFromMenu() : undefined,
      });
    case "stats": {
      const head = header("Game stats");
      // Your own numbers are your profile's Stats tab.
      if (api.available()) head.append(fullLink("Your stats", () => openMyProfile({ tab: "stats" })));
      return h("section.panel.panel-wide.panel-stats", null, head, statsScreen());
    }
    case "servers":
      return h("section.panel.panel-wide", null, header("Play online"), serverBrowser({ onSolo: () => push("maps"), map: S.actions?.map ?? null, profile: (id) => openProfile(id) }));
    case "support": {
      prewarmLoadoutSoon();
      // Its tabs sit in the header too (ui/support.ts fills the slot), like the profile's.
      const tabs = h("div.pf-tabs-host");
      return h(
        "section.panel.panel-wide.panel-support",
        null,
        header("Support", tabs),
        supportScreen({ loadout: () => openLoadout(), editCard: () => openMyProfile({ tab: "card" }), tabsHost: tabs }),
      );
    }
    case "profile": {
      prewarmLoadoutSoon();
      // The profile's tabs sit in the header (ui/profile.ts fills the slot), so they stay put whatever the tab shows.
      const tabs = h("div.pf-tabs-host");
      return h("section.panel.panel-wide.panel-profile", null, header("Profile", tabs), profileScreen(S.profileId, profileActions(), { ...S.profileOpen, tabsHost: tabs }));
    }
    case "ranks":
      return h(
        "section.panel.panel-wide.panel-ranks",
        null,
        header("Ranks"),
        ranksScreen(S.ranksScope, { page: S.ranksPage, onChange: (scope, page) => ((S.ranksScope = scope), (S.ranksPage = page)) }),
      );
    case "maps": {
      // On a phone a picked map's panel covers the list: Back closes it first, like Esc.
      const browser = mapBrowser({ current: S.actions?.map ?? null, focus: S.mapsFocus, style: S.actions?.style ?? selectedStyle(), onPick: pickMap });
      const head = header("Choose a map", S.actions ? playingLine(S.actions.map) : null, () => closeMapPanel(browser));
      // Gauntlets (ui/gauntlets.ts): fixed lists of maps run in one go. Another screen, so a link beside the title.
      if (api.available()) head.append(fullLink("Gauntlets", () => push("gauntlets")));
      return h("section.panel.panel-wide.panel-maps", null, head, browser);
    }
    case "gauntlets":
      return h("section.panel.panel-wide.panel-gauntlets", null, header("Gauntlets"), gauntletsScreen(gauntletActions()));
    case "daily":
      return h("section.panel.panel-wide.panel-daily", null, header("Daily Challenge"), dailyScreen(S.dailyDay, { open: openDaily, play: playDaily }));
    case "recap": {
      // (The title says whose once it has loaded.)
      const head = header("Recap");
      return h("section.panel.panel-wide.panel-recap", null, head, recapScreen(S.recapId, { title: (t) => void (head.querySelector("h2")!.textContent = t) }));
    }
    case "gauntlet": {
      const g = S.gauntlet;
      // (The title is the gauntlet's once it has loaded.)
      const head = header("Gauntlet");
      const title = (t: string) => void (head.querySelector("h2")!.textContent = t);
      const body = g.attempt ? gauntletResult(g.slug, g.attempt, gauntletActions(), { title }) : gauntletScreen(g.slug, gauntletActions(), { title });
      return h("section.panel.panel-wide.panel-gauntlet", null, head, body);
    }
    case "settings":
      return h("section.panel.panel-wide.panel-settings", null, header("Settings"), settingsPanel({ openControls: () => push("controls") }));
    case "controls":
      return h("section.panel.panel-controls", null, header("Controls"), controlsHelp());
    case "pause":
      return pauseScreen();
    case "loading":
      return loadingScreen();
    default:
      return null;
  }
}

/**
 * The Loadout is a click away (a profile, Support): its code loads and its models build in idle time now
 * (ui/loadout-stage.ts prewarmLoadout), so opening it doesn't build them in its first frames. Not in game, where idle
 * work could land between frames of a run.
 */
function prewarmLoadoutSoon(): void {
  if (S.inGame) return;
  const go = () => {
    if (!menuIdleAllowed()) return;
    void import("./ui/loadout-stage").then((m) => {
      if (menuIdleAllowed()) return m.prewarmLoadout();
    }).catch(() => {});
  };
  if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 3000 });
  else setTimeout(go, 500);
}

/**
 * From the main menu, once it's idle: what the first frame of Support or the Loadout needs (your bunny, your hands and
 * knife), built in the prebuild worker (player/bunny/prebuild.ts prebuildLoadoutStart), so that click doesn't build
 * them on the main thread. Once per page; not in game.
 */
let startPrewarmed = false;
function prewarmLoadoutStartSoon(): void {
  if (S.inGame || startPrewarmed) return;
  const go = () => {
    if (S.inGame || startPrewarmed || !menuIdleAllowed()) return;
    startPrewarmed = true;
    void Promise.all([import("./player/bunny/prebuild"), import("./player/cosmetics"), import("./viewmodel/knives/index"), import("./viewmodel/knives/carrot"), import("./loadout"), import("./support-page")])
      .then(([pre, cos, knives, c, lo, support]) => {
        const build = () => {
          if (S.inGame || !menuIdleAllowed()) return;
          const l = cos.getLoadout();
          const knife = knives.knifeById(l.knife) ?? c.carrot;
          void pre.prebuildLoadoutStart(cos.getOutfit(), l, knife, lo.gloveStyle(l.glove).style, c.carrot);
          // What the Support page's Loadout opens wearing: the first Supporter item of each slot, on your own knife
          // (support-page.ts startLoadout, the same list ui/support-loadout.ts starts from).
          const sup = support.startLoadout();
          const glove = sup.glove ?? l.glove;
          void pre.prebuildLoadoutStart(sup.outfit ?? cos.getOutfit(), { ...l, finish: sup.finish ?? l.finish, glove, hat: sup.hat ?? l.hat }, knife, lo.gloveStyle(glove).style, c.carrot);
        };
        build();
        // The account's own loadout and colourway often arrive after this (its profile loads): those too (cached
        // pieces are skipped).
        cos.onLoadout(build);
        cos.onOutfit(build);
      })
      .catch(() => {});
  };
  if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 4000 });
  else setTimeout(go, 1000);
}

function render(dir: "in" | "out" = "in", animate = false): void {
  cancelBindCapture();
  const s = top();
  const body = build(s);
  if (!body) return;
  // Shared documents remain reachable from maps, settings, profiles and other menu screens.
  if (s !== "home" && s !== "pause" && s !== "loading" && !body.classList.contains("ph-host")) body.append(legalLinks());
  syncProfileUrl(s);
  // The rank board keeps its page in the address while it's open, and so do the gauntlet screens (a profile opened from
  // them stacks on top of their address, so Back returns there).
  if (s !== "ranks" && s !== "profile") leaveRanksUrl();
  if (s !== "gauntlets" && s !== "gauntlet" && s !== "profile") leaveGauntletUrl();
  if (s !== "daily" && s !== "profile") leaveDailyUrl();
  if (s !== "recap" && s !== "profile") leaveRecapUrl();
  if (s !== "maps" && s !== "profile" && s !== "loading") leaveMapsUrl();
  const seq = ++renderSeq;
  const r = root();
  // Into a map: no view transition (it holds the page while it captures); the screen you were on takes off under the
  // loading screen's own entrance (startLeave).
  const leaving = s === "loading" && animate ? startLeave(r) : null;
  const morphing = animate && s !== "loading" && canMorph();
  const commit = () => {
    if (seq !== renderSeq) return;
    if (s !== "loading") endLeave();
    const another = document.body.dataset.screen !== (s ?? "");
    r.className = `screen-${s} enter-${dir}${morphing ? " morph" : ""}${leaving ? ` ${leaving.screens} leaving` : ""}`;
    document.body.dataset.screen = s ?? "";
    syncBackdrop();
    if (leaving) r.append(body);
    else r.replaceChildren(body);
    // #menu is the scroller on small windows (a stacked screen, the home column): another screen starts at its top, not
    // at the scroll position the last one was left at (Support opened from the home footer used to open half way down).
    // A screen redrawn in place (the pause menu after a PB) keeps its place.
    if (another && !leaving) r.scrollTop = 0;
    const memo = dir === "out" ? focusMemo[S.stack.length - 1] : null;
    const back = memo !== null && memo !== undefined ? focusables()[memo] : null;
    if (s !== "maps") (back ?? r.querySelector<HTMLElement>("[data-autofocus]") ?? r.querySelector<HTMLElement>("button:not([disabled]), [href], input, select"))?.focus({ preventScroll: true });
  };
  // A screen dropping in comes with a little air (Back has its own landing sound).
  if (animate && dir === "in" && s !== "loading" && s !== "pause") uiOpen();
  if (!morphing) return commit();
  const de = document.documentElement;
  de.dataset.vt = [dir, s === "pause" && S.stack.length === 1 ? "ready" : ""].filter(Boolean).join(" ");
  const t = (document as VTDoc).startViewTransition!(commit);
  void t.finished.finally(() => {
    if (seq === renderSeq) delete de.dataset.vt;
  });
}

/** Opens map `name` (the console's `map`): the same as picking it in the map browser. */
export const openMap = (name: string): void => pickMap(name);

function pickMap(name: string): void {
  // In game, another map ends the run: a long one asks first (ui/end-run-ask.ts).
  if (!S.pickResolve && S.actions && name !== S.actions.map) return void askEndRun("menuLeave").then((ok) => ok && pickMapNow(name));
  pickMapNow(name);
}

function pickMapNow(name: string): void {
  saveItem(LAST_MAP, name);
  dropRouteParams();
  if (S.pickResolve) {
    const r = S.pickResolve;
    S.pickResolve = null;
    const url = new URL(appHref());
    if (/^\/maps(\/|$)/.test(url.pathname)) url.pathname = "/"; // from a /maps/<name> link: Back returns to it
    url.searchParams.set("map", name);
    history.pushState(null, "", url);
    r(name);
    return;
  }
  if (S.actions && name === S.actions.map) {
    reset("pause", true);
    return;
  }
  const url = new URL(appHref());
  url.searchParams.set("map", name);
  url.searchParams.delete("replay");
  url.searchParams.delete("server"); // picking a map yourself leaves the multiplayer room
  url.searchParams.delete("daily"); // ... and the Daily Challenge's entry (daily/mode.ts)
  url.searchParams.delete("collision"); // "play unranked" was for the map before
  // In game the page reloads into the map: the menu takes off while the next page is fetched (no wait added).
  if (!reducedMotion()) root().classList.add("nav-leave");
  location.href = url.toString();
}

// ---------------------------------------------------------------------------------------------
// Screens

// ---------------------------------------------------------------------------------------------
// Pause menu: a short rail of actions on the left (Play / Resume and the run's actions, then places to go, Main menu
// last, above the account), a panel on the right with its own tabs (server, leaderboard, style & bonus, replays, on
// screen, help). Nothing scrolls: the whole rail fits down to 1280×720 at 125 % zoom.
// Keys: ↑/↓ move in the rail (↓ from its last row reaches Main menu), → / ← between rail and panel (→ lands on the
// panel's tabs, ←/→ there switch tabs, ↓ enters the tab), Q / E previous / next tab, Backspace main menu, Esc resumes.

type PauseTab = "map" | "board" | "replays" | "server" | "screen" | "help";

interface RailOpts {
  primary?: boolean;
  hint?: string;
  sub?: string;
  /** An icon name (ui/icons.ts). */
  icon?: IconName;
}

function railItem(label: string, fn: (() => void) | null, o: RailOpts = {}): HTMLElement {
  return h(
    `button.rail-item${o.primary ? ".primary" : ""}`,
    // data-item: a hook custom CSS may rely on (/custom-css). Renaming a label? Keep its old data-item.
    { type: "button", disabled: !fn, onclick: fn ?? undefined, "data-autofocus": o.primary ? "" : undefined, "data-item": itemSlug(label) },
    o.icon ? h("span.ri-icon", { "aria-hidden": "true" }, icon(o.icon, { size: "1.05rem" })) : null,
    h("span.ri-label", null, label, o.sub ? h("small", null, o.sub) : null),
    o.hint ? h("kbd", null, o.hint) : null,
  );
}

/** A small trailing chevron for a text link ("All HUD settings ›"), sat on the text's centre line. */
function chev(): SVGSVGElement {
  const c = icon("chevronRight", { size: "0.95em" });
  c.style.cssText = "display:inline-block;vertical-align:-0.14em;margin-left:0.15em";
  return c;
}

/**
 * A row of a panel's list (the Replays and Server tabs), in the rail's look: an amber bar and a chevron under the
 * pointer. A row that can't be used yet (no `fn`) says why in a line of its own; `sub` is a line a usable row keeps.
 */
function listRow(label: string, fn: (() => void) | null, o: { why?: string; sub?: string; detail?: string; hint?: string } = {}): HTMLButtonElement {
  const small = fn ? o.sub : o.why;
  return h(
    "button.list-row",
    { type: "button", disabled: !fn, onclick: fn ?? undefined, "data-item": itemSlug(label) },
    h("span.lr-text", null, label, small ? h("small", null, small) : null),
    fn && o.detail ? h("span.lr-detail", null, o.detail) : null,
    fn && o.hint ? h("kbd", null, o.hint) : null,
    fn ? icon("chevronRight", { size: "1rem" }) : null,
  );
}

/** ↑ / ↓ along a vertical list of buttons (← is left alone: it goes back to the panel's tabs). */
function upDown(list: HTMLElement): void {
  list.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const items = [...list.querySelectorAll<HTMLElement>("button:not([disabled])")];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    items[Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
  });
}

function loadReplayRow(a: MenuActions): HTMLElement {
  const input = h("input", { type: "file", accept: ".bhr,application/octet-stream", hidden: true, tabindex: "-1" });
  input.addEventListener("change", () => input.files?.[0] && a.onLoadReplay(input.files[0]));
  const b = listRow("Load replay file", () => input.click());
  b.append(input);
  return b;
}

/**
 * The pause menu's key for Main menu: Backspace (the usual "back" key; nothing in the pause menu uses it, and in game
 * it's unbound except as the tutorial's previous lesson), plus whatever the Main menu bind (Settings → Keys, unbound by
 * default) is on, unless that's a key the pause menu already uses.
 */
const MAIN_MENU_KEY = "Backspace";
const PAUSE_KEYS = new Set(["Escape", "KeyQ", "KeyE", "Enter", "NumpadEnter", "Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);
const mainMenuKeys = (): string[] => [MAIN_MENU_KEY, ...(prefs.get().binds.mainMenu ?? []).filter((c) => !c.startsWith("Mouse") && !c.startsWith("MWheel") && !PAUSE_KEYS.has(c))];

/**
 * Leaves for the main menu: a page load without the map / room / replay params. The pause menu's Main menu button
 * and its key, and the in-game Main menu bind (main.ts, which asks once during a timed run: leave-confirm.ts).
 */
export function goToMainMenu(): void {
  allowLeave(); // a deliberate navigation (also from a key): no "Leave site?" prompt
  const url = new URL(appHref());
  url.search = "";
  location.href = url.toString();
}

/**
 * Exit game (exit-game.ts; the desktop app only): the main menu's last entry and the pause menu's last row. During a
 * timed run it asks once, in the game's yes / no dialog, since the run would be lost; the main menu never asks.
 */
function exitFromMenu(): Promise<boolean> {
  return exitGame({
    runInProgress: attemptInProgress,
    confirm: () => confirmDialog({ title: "Exit the game?", body: "The run you're on won't be saved.", confirm: "Exit game" }),
    allowLeave,
  });
}

const bindHint = (a: Action) => {
  const c = prefs.get().binds[a]?.[0];
  return c ? keyLabel(c) : undefined;
};

function resumeAnd(fn: () => void): () => void {
  return () => (fn(), S.hooks?.resume());
}

/** resumeAnd behind the long run guard's dialog (ui/end-run-ask.ts). */
function guardedResume(a: GuardAction, fn: () => void): () => void {
  return () =>
    void askEndRun(a).then((ok) => {
      if (ok) (fn(), S.hooks?.resume());
    });
}

/** `fn` behind askEndRun (a row that leaves the map). */
function guarded(a: GuardAction, fn: () => void): () => void {
  return () => void askEndRun(a).then((ok) => ok && fn());
}

/**
 * This map tab, right: the map's tracks and practice mode's timescale, then every style with your time, the picked one's
 * rule under it and how to play it.
 */
function styleColumn(a: MenuActions, track: number): HTMLElement {
  const selected = (a.style ?? "autohop") as StyleId;
  const bonuses = a.bonuses ?? [];
  const cycle = bindHint("cycleStyle");
  const tracks = a.onTrack && bonuses.length ? [0, ...bonuses] : [];
  const pickStyle = (id: StyleId) => guarded("menuStyle", () => a.onStyle!(id))();
  const head = (title: string, sub?: string) => h("header.sec-head", null, h("h3", null, title), sub ? h("span.sec-sub", null, sub) : null);
  let styles: HTMLElement | null = null;
  if (a.onStyle && trackStyleLocked(track, a.map)) {
    styles = h("p.style-note", null, `The final course is always ${styleLabel(styleForTrack(selected, track, a.map))} style.`);
  } else if (a.onStyle) {
    // One line under the list, as under Settings: what changing does, or the full rule of the row under the pointer.
    const rest = `Changing style restarts the run.${cycle ? ` ${cycle} picks the next one in game.` : ""}`;
    const note = h("p.style-note", null, rest);
    const list = h(
      "div.style-list",
      { role: "radiogroup", "aria-label": "Style" },
      ...playableStyles(TOUCH_PLAY).flatMap((d) => {
        const pb = getPB(a.map, d.id, track);
        const on = d.id === selected;
        const row = h(
          `button.style-row${on ? ".on" : ""}`,
          { type: "button", role: "radio", "aria-checked": String(on), tabindex: on ? "0" : "-1", "data-style": d.id, onclick: () => pickStyle(d.id) },
          h("b.sr-name", null, d.name),
          pb ? h("span.sr-pb", { title: "Your best time" }, formatTime(pb.time)) : h("span.sr-pb.none", { title: "No time yet" }, "–"),
        );
        if (!on) return [row];
        const how = h("button.link-btn.style-how", { type: "button", onclick: () => openStyleGuide({ map: a.map, track, style: selected, onPlay: pickStyle }) }, "How to play it", icon("chevronRight"));
        return [row, h("div.style-rule", null, h("p", null, `${STYLE_LINES[d.id]} ${stylePointsLine(d.id, track)}`), how)];
      }),
    );
    const explain = (e: Event) => {
      const id = e.type === "pointerover" || e.type === "focusin" ? (e.target as HTMLElement).closest<HTMLElement>(".style-row")?.dataset.style : undefined;
      const d = OPEN_STYLES.find((s) => s.id === id);
      note.textContent = d ? `${d.rule} ${stylePointsLine(d.id, track)}` : rest;
    };
    for (const type of ["pointerover", "pointerleave", "focusin", "focusout"]) list.addEventListener(type, explain);
    upDown(list);
    styles = h("section", null, head("Style", "your time"), list, note);
  }
  const nextTrack = bindHint("restartBonus");
  const trackGroup = tracks.length
    ? h(
        "section",
        null,
        head("Track"),
        h(
          "div.track-list",
          { role: "group", "aria-label": "Tracks" },
          ...tracks.map((t) =>
            h(`button.track-btn${t === track ? ".on" : ""}`, { type: "button", onclick: guardedResume("menuTrack", () => a.onTrack!(t)), "aria-pressed": String(t === track), title: t === track ? "Restart this track" : undefined }, t ? trackName(t) : "Main"),
          ),
        ),
        h("p.style-note", null, `${bonuses.length > 1 ? "Bonuses are" : "The bonus is"} played in the style you pick.${nextTrack ? ` ${nextTrack} goes to the next track in game.` : ""}`),
      )
    : null;
  // (The styles last: the line under them grows with the rule it shows, and nothing under it may move.)
  return h("div.pp-style", null, trackGroup, a.practice?.on && a.practice.timescale ? timescaleGroup(a.practice.timescale) : null, styles);
}

/** Practice timescale (practice-mode/timescale.ts), in practice mode only: the Track row's buttons; the menu stays up. */
function timescaleGroup(t: { value: number; set: (scale: number) => void }): HTMLElement {
  const buttons = TIMESCALE_STEPS.map((v) =>
    h("button.track-btn", { type: "button", "data-v": String(v), onclick: () => (t.set(v), paint()) }, timescaleLabel(v)),
  );
  const paint = () => {
    for (const b of buttons) {
      const on = Number(b.dataset.v) === t.value;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
  };
  paint();
  return h(
    "section",
    null,
    h("header.sec-head", null, h("h3", null, "Timescale")),
    h("div.track-list", { role: "group", "aria-label": "Timescale" }, ...buttons),
    h("p.style-note", null, "The game's speed while practice mode is on. !timescale picks any speed from 0.1."),
  );
}

function replaysTab(a: MenuActions, pb: ReturnType<typeof getPB>): HTMLElement {
  // What the last verified run earned, all of it, if it was restarted before the result had said it (hud/earned.ts).
  const reel = lastRunEarned();
  // Share: the last verified run of this session (its /replay/<id> page unfurls with the run's card).
  const shared = lastVerifiedRun();
  const list = h(
    "div.list-rows",
    null,
    listRow("Watch PB replay", a.onWatchPB, { why: "No PB on this track yet.", detail: pb ? formatTime(pb.time) : undefined }),
    listRow("Watch last run", a.onWatchLast ?? null, { why: "Finish a run first.", hint: "V" }),
    listRow("Export last run", a.onExportLast, { why: "Finish a run first." }),
    loadReplayRow(a),
    shared ? listRow("Send or share last run", () => openSendRun({ run: { ...shared, mine: true } }), { detail: formatTime(shared.time) }) : null,
  );
  upDown(list);
  return h(
    "div.pp-replays",
    null,
    reel ? h("section.pp-lastrun", null, h("h3", null, "Last run"), reel) : null,
    list,
    practiceSection(a),
    h("p.pp-foot.dim", null, "Press E in the viewer to export a video."),
  );
}

/**
 * Practice replays (practice-mode/replays.ts): keep this attempt, and the ones kept on this map. Only on this device:
 * never uploaded or on a board.
 */
function practiceSection(a: MenuActions): HTMLElement | null {
  const keep = a.keepAttempt?.();
  if (!keep) return null;
  const submit = a.submitSegmented?.() ?? null;
  const kept = a.practiceReplays?.() ?? [];
  const sentence = (s: string) => s[0].toUpperCase() + s.slice(1) + ".";
  const day = new Date().toDateString();
  const when = (at: number) => {
    const d = new Date(at);
    return d.toDateString() === day ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };
  const list = h(
    "div.list-rows",
    null,
    ...(submit ? [listRow("Submit last run to Segmented", submit, { sub: "It loaded checkpoints and nothing else made it practice" })] : []),
    listRow("Keep this attempt", keep.go, { why: keep.why ? sentence(keep.why) : undefined }),
    ...kept.map(({ meta: m, watch }) => {
      const sub = [
        // A run longer than the leaderboard takes (run-limits.ts), kept here instead of uploaded.
        m.long ? `Not ranked: over ${RANKED_MAX_HOURS} hours` : "",
        m.track ? trackName(m.track) : "",
        m.time === null ? (m.at === null ? "Before the start" : `At ${formatTime(m.at)}`) : "",
        m.teleports ? `${m.teleports} teleport${m.teleports === 1 ? "" : "s"}` : "",
        m.scale ? `Timescale ${timescaleLabel(m.scale)}` : "",
      ].filter(Boolean).join(", ");
      return listRow(m.time === null ? "Not finished" : formatTime(m.time), watch, { sub: sub || undefined, detail: when(m.savedAt) });
    }),
  );
  upDown(list);
  let armed = false;
  const clear = kept.length && a.onClearPracticeReplays
    ? h("button.link-btn", {
        type: "button",
        onclick: (e: Event) => {
          if (armed) return a.onClearPracticeReplays!();
          armed = true;
          (e.currentTarget as HTMLElement).textContent = `Click again to delete ${kept.length === 1 ? "it" : `all ${kept.length}`}`;
        },
      }, "Delete practice replays")
    : null;
  return h("section.pp-practice", null, h("h3", null, "Practice replays"), list, clear);
}

/**
 * Pause rail's way into the profile. No "new unlocks" line (the profile's dots mark them); loading your profile here
 * still brings up the cards for rewards no run announces (ui/unlocks.ts).
 */
function profileItem(): HTMLElement {
  void myProfile().then(profileNotices);
  return railItem("Profile & ranks", () => void me().then((u) => (u ? openProfile(u.id) : openRanks("all"))), { icon: "account" });
}

/**
 * On screen: the keys overlay and the other HUD pieces players switch most, one click each (ui/quick-toggles.ts: the
 * same switches as the top of Settings → HUD, writing the same prefs; the paused game behind shows the change).
 */
function screenTab(map?: string): HTMLElement {
  const editKey = bindHint("hudEditor");
  return h(
    "div.pp-screen.quick-set",
    null,
    group(null, quickGrid()),
    group(null, hideUiSwitch()),
    h(
      "div.pp-screen-foot",
      null,
      hudEditorAvailable() ? h("button.btn.btn-sm", { type: "button", onclick: () => openHudEditor() }, "Edit layout", editKey ? h("kbd", null, editKey) : null) : null,
      h("button.link-btn", { type: "button", onclick: () => (sessionStorage.setItem("bunnyhop:settings-tab", "hud"), push("settings")) }, "All HUD settings", chev()),
    ),
    // This map's Brightness / Fullbright: the !bright menu's choices (ui/map-look-rows.ts).
    map ? mapLookRows(map) : null,
  );
}

/**
 * Help tab: the chat commands and your keys in the same groups as !help (chat-help.ts helpPanelGroups), two columns
 * that fit without scrolling. Every other key and the bhop basics are a link away (Controls).
 */
function helpTab(inRoom: boolean): HTMLElement {
  const groups = helpPanelGroups(chatCommands(), { where: inRoom ? "room" : "solo", game: { key: (a) => bindHint(a as Action) ?? null } });
  const table = (g: (typeof groups)[number]) =>
    h(
      "section.pp-help-group",
      null,
      h("h3", null, g.label),
      h(
        `table.keys-table${g.rows.some((r) => r.key) ? "" : ".no-keys"}`,
        null,
        h("tbody", null, ...g.rows.map((r) => h("tr", null, h("th", null, r.what), h("td.pp-help-cmd", null, ...(r.cmd ?? "").split(/(?<=\|)/).flatMap((part, i) => (i ? [h("wbr"), part] : [part]))), h("td", null, r.key ? h("kbd", null, r.key) : "")))),
      ),
    );
  return h(
    "div.pp-help",
    null,
    h("div.pp-help-cols", null, ...groups.map(table)),
    h(
      "div.pp-screen-foot",
      null,
      h("span.dim", null, `Type these in chat (${bindHint("chat") ?? "bind a chat key in Settings → Keys"}). !help <topic> explains one.`),
      h("button.link-btn", { type: "button", onclick: () => push("controls") }, "Every key and how to bhop", chev()),
    ),
  );
}

/**
 * Server tab (in a room): the room's line of the Play online table, then what you can do here as list rows. A row
 * shows its key or chat command under the pointer, the way the rail shows its keys.
 */
function serverTab(): HTMLElement | null {
  const a = roomActions();
  if (!a) return null;
  const s = a.summary();
  // Back in the game first: the numbered menus take the digit keys once the pointer is locked again.
  const inGame = (fn: () => void) => () => {
    S.hooks?.resume();
    setTimeout(fn, 120);
  };
  const list = h(
    "div.list-rows",
    null,
    s.lobby ? listRow("Copy invite link", () => a.invite(), { hint: "!invite" }) : null,
    s.host ? listRow("Change lobby map", inGame(() => a.changeMap()), { hint: "!map" }) : null,
    listRow("Scoreboard", inGame(() => a.scoreboard()), { hint: "Tab" }),
    listRow(s.spectating ? "Spectate or respawn" : "Spectate", inGame(() => a.spectate()), { hint: "N" }),
    listRow("Race a player", inGame(() => a.race()), { hint: "!race" }),
    // (The Daily room plays the day's map all day: nothing to nominate or vote on.)
    s.daily ? null : listRow("Nominate a map", inGame(() => a.nominate()), { hint: "!nominate" }),
    s.daily ? null : listRow("Rock the vote", resumeAnd(() => a.rtv()), { detail: `${s.rtv.count} of ${s.rtv.needed}`, hint: "!rtv" }),
    listRow("Gift Supporter", () => openGiftDialog({ roomId: s.id })),
    // (Its own group, a gap above: these two take you out of the room.)
    listRow("Switch server", () => push("servers")),
    listRow("Leave server", guarded("menuLeave", () => a.leave()), { sub: "You keep playing this map solo." }),
  );
  upDown(list);
  return h("div.pp-room", null, roomHeader(s), list);
}

function pauseScreen(): HTMLElement {
  const a = S.actions;
  const map = a?.map ?? "…";
  const selected = a?.style ?? "autohop";
  const track = a?.currentTrack?.() ?? 0;
  const runStyle = styleForTrack(selected as StyleId, track, a?.map);
  const pb = a ? getPB(a.map, runStyle, track) : null;
  const restartKey = prefs.get().binds.restart[0];
  const inRoom = !!roomPresence();
  const bonuses = a?.bonuses ?? [];
  const tabs: PauseTab[] = [...(inRoom ? ["server" as const] : []), ...(a ? ["map" as const] : []), "board", ...(a ? ["replays" as const] : []), "screen", "help"];
  if (!S.pauseTab || !tabs.includes(S.pauseTab)) S.pauseTab = tabs[0];

  // --- the panel: its tabs along the top, the tab below
  const labels: Record<PauseTab, string> = {
    server: "Server",
    map: "This map",
    board: "Leaderboard",
    replays: "Replays",
    screen: "On screen",
    help: "Help",
  };
  // (The icons these had as rail rows.)
  const tabIcons: Record<PauseTab, IconName> = { server: "server", map: "diamond", board: "board", replays: "play", screen: "hud", help: "help" };
  const tabBar = h(
    "div.pp-tabs",
    { role: "tablist", "aria-label": "Panel" },
    ...tabs.map((t) =>
      h(
        "button.pp-tab",
        { type: "button", role: "tab", id: `pp-tab-${t}`, "data-ptab": t, "aria-controls": "pause-panel", onclick: () => show(t) },
        h("span.ri-icon", { "aria-hidden": "true" }, icon(tabIcons[t], { size: "1rem" })),
        labels[t],
      ),
    ),
  );
  tabBar.classList.add("hop-host");
  hopIndicator(tabBar, ".pp-tab", { axis: "x", side: "end", inset: 4, selected: ".on" });
  const panelBody = h("div.pp-body", { id: "pause-panel", role: "tabpanel" });
  scrollCue(panelBody); // Help and On screen run past the panel on most windows, with nothing to say so
  const show = (t: PauseTab, animate = true) => {
    const changed = t !== S.pauseTab || !panelBody.firstElementChild;
    S.pauseTab = t;
    for (const b of tabBar.querySelectorAll<HTMLElement>(".pp-tab")) {
      const on = b.dataset.ptab === t;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    panelBody.setAttribute("aria-labelledby", `pp-tab-${t}`);
    if (!changed) return;
    let content: HTMLElement | null = null;
    // (The tutorial: only its final course has a board; its main track, the lessons, is never submitted.)
    if (t === "board") content = a ? leaderboardPanel(a.map, selected, a.map === TUTORIAL_MAP ? TUTORIAL_BOARD : { tracks: [0, ...bonuses], track }) : null;
    else if (t === "map" && a)
      content = pauseMap({
        map: a.map, style: runStyle, track, board: a.map !== TUTORIAL_MAP || track > 0, next: !inRoom,
        onFull: () => show("board"), onAllMaps: () => push("maps"), onPick: pickMap, side: styleColumn(a, track),
      });
    else if (t === "replays" && a) content = replaysTab(a, pb);
    else if (t === "server") content = serverTab();
    else if (t === "screen") content = screenTab(a?.map);
    else if (t === "help") content = helpTab(inRoom);
    panelBody.replaceChildren(...(content ? [content] : []));
    if (animate && !reducedMotion()) {
      panelBody.classList.remove("swap");
      void panelBody.offsetWidth;
      panelBody.classList.add("swap");
    }
  };
  const panel = h(
    "section.pause-panel",
    { "aria-label": "Pause menu panel" },
    // One ask at a time: the Daily Challenge's offer for a guest's run (ui/daily-guest.ts), else "Keep this run".
    dailyGuestBlock() ?? keepRunBlock(),
    h("header.pp-head", null, tabBar),
    panelBody,
  );

  // --- the rail: Play / Resume and the run's own actions, then places to go, then Main menu as the last row (pinned
  // above the account, well away from Play, in its own colour: it leaves the map and ends the run), and in the desktop app
  // Exit game under it
  const homeKey = mainMenuKeys();
  const home = railItem("Main menu", guarded("menuLeave", goToMainMenu), { hint: keyLabel(homeKey[1] ?? homeKey[0]), icon: "leave" });
  home.classList.add("pause-home");
  const sep = () => h("div.rail-sep", { role: "separator" });
  const clearStart = a?.clearStart?.() ?? null;
  const feedback = api.available() ? railItem("Feedback", () => openFeedback(), { icon: "pen" }) : null;
  const inbox = api.available() ? withInboxBadge(railItem("Inbox", () => openInbox(), { icon: "mail" })) : null;
  const rail = h(
    "nav.rail-list",
    { "aria-label": "Pause menu" },
    railItem(S.started ? "Resume" : "Play", () => S.hooks?.resume(), { primary: true, hint: S.started ? "Esc" : undefined, icon: "play" }),
    S.started ? railItem("Restart", guardedResume("menuRestart", () => S.hooks?.restart()), { hint: restartKey ? keyLabel(restartKey) : undefined, icon: "restart", sub: track ? trackName(track) : undefined }) : null,
    a && track && a.onTrack ? railItem("Main track", guardedResume("menuTrack", () => a.onTrack!(0)), { hint: bindHint("restartMain"), icon: "home" }) : null,
    clearStart && S.started
      ? railItem("Clear start point", resumeAnd(clearStart), { hint: bindHint("clearStart"), icon: "restart", sub: "This one doesn't count" })
      : null,
    a?.practice && S.started
      ? railItem(a.practice.on ? "Leave practice" : "Practice", guardedResume("menuPractice", a.practice.toggle), {
          hint: bindHint("practice"),
          icon: "flag",
          sub: a.practice.on ? "Back to the start" : "Every run is practice",
        })
      : null,
    sep(),
    inRoom ? null : railItem("Play online", () => push("servers"), { icon: "globe", sub: api.available() ? undefined : "offline" }),
    railItem("Change map", () => push("maps"), { icon: "grid", sub: inRoom ? "leaves the server" : undefined }),
    // (Unless the player hid the tutorial: tutorial/flag.ts. "Change map" still has it at the top, or a search away.)
    tutorialPrompt() && !inRoom && map !== TUTORIAL_MAP ? railItem("Learn to bhop", () => openTutorial(), { icon: "spark" }) : null,
    sep(),
    railItem("Loadout", () => openLoadout(), { icon: "viewmodel" }),
    railItem("Settings", () => push("settings"), { icon: "tune" }),
    profileItem(),
    feedback || inbox ? sep() : null,
    feedback || inbox ? h("div.rail-pair", null, feedback, inbox) : null,
    h("div.rail-fill", { "aria-hidden": "true" }),
    lostSlot("pause"),
    home,
    exitGameShown() ? railItem("Exit game", () => void exitFromMenu(), { icon: "power" }) : null,
  );
  arrowNav(rail, "button");
  rail.classList.add("hop-host");
  hopIndicator(rail, ".rail-item", { inset: 6, rest: () => rail.querySelector<HTMLElement>(".rail-item.primary") });

  // Who made it, under its name (the index is in by now, so this is there at the first draw or right after it).
  const author = h("p.pause-by");
  void fetchMapIndex().then((maps) => {
    const by = mapAuthor(maps.find((m) => m.name === map));
    if (by) author.prepend(by);
  });
  // The map's heart, on the same line. (Not where there is no answer to press for: offline, the tutorial.)
  void onlineMaps().then((online) => {
    const heart = mapHeartButton(map, online);
    if (heart) author.append(heart);
  });
  const left = h(
    "div.pause-rail",
    null,
    h(
      "header.pause-head",
      null,
      h("div.pause-top", null, wordmark("sm")),
      h("h2.pause-map", { title: map }, map),
      author,
      // The style under the map name opens This map ("how do you change the mode?"): the name is the way in.
      h("p.pause-meta", null, S.tier !== undefined ? tierBadge(S.tier) : null, a ? h("button.pause-style", { type: "button", title: "Change style", onclick: () => show("map") }, `${track ? trackName(track) + " · " : ""}${styleLabel(runStyle)}`) : h("span", null, `${track ? trackName(track) + " · " : ""}${styleLabel(runStyle)}`), pb ? h("span.pause-pb", null, "PB ", h("b", null, formatTime(pb.time))) : null),
    ),
    rail,
    // (Discord: players in rooms keep asking whether there is one; a quiet word next to Support, hidden without an invite.)
    h("footer.pause-foot", null, accountChip({ quiet: true }), versionButton(), h("div.pause-links", null, supportLink("pause-support"), discordLink("pause-discord", "Discord", { icon: false })), legalLinks()),
  );
  const screen = h("section.pause", null, left, panel);

  // --- keys: ↑ / ↓ along the rail (Main menu is its last row); → from the rail lands on the panel's tabs, where ← / →
  // switch tabs (← from the first returns to the rail) and ↓ enters the tab; ← from a tab's leftmost control returns to
  // its tab; Q / E cycle tabs from anywhere; Backspace (or the Main menu bind) leaves for the main menu.
  const railButtons = () => [...rail.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
  let lastRail: HTMLElement | null = null;
  rail.addEventListener("focusin", (e) => (lastRail = e.target as HTMLElement));
  const focusTab = () => tabBar.querySelector<HTMLElement>(".pp-tab.on")?.focus({ preventScroll: true });
  const focusRail = () => (lastRail?.isConnected ? lastRail : railButtons()[0])?.focus({ preventScroll: true });
  // (→ in the capture phase: before arrowNav, which takes → as "next item" and would move the remembered item.)
  rail.addEventListener("keydown", (e) => e.key === "ArrowRight" && (e.preventDefault(), e.stopPropagation(), focusTab()), { capture: true });
  tabBar.addEventListener("keydown", (e) => {
    const i = tabs.indexOf(S.pauseTab!);
    if (e.key === "ArrowDown") {
      const first = panelBody.querySelector<HTMLElement>("button:not([disabled]), [href], input, select");
      if (first) (e.preventDefault(), first.focus());
      return;
    }
    const j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (j === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (j < 0) return focusRail();
    show(tabs[Math.min(j, tabs.length - 1)]);
    focusTab();
  });
  panelBody.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" || e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement || t.closest(".style-seg, .lb-tabrow, .track-list") && !isFirstInRow(t)) return;
    e.preventDefault();
    focusTab();
  });
  const onKey = (e: KeyboardEvent) => {
    if (!screen.isConnected) return removeEventListener("keydown", onKey);
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target as HTMLElement) instanceof HTMLInputElement) return;
    // Main menu: only while this menu is what's showing (not in game behind the hidden overlay, not under a dialog or
    // in a text box).
    if (homeKey.includes(e.code)) {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || t.closest?.("textarea, select, [contenteditable]") || document.querySelector("dialog[open]")) return;
      if (overlay().classList.contains("hidden") || S.hooks?.locked() || S.hooks?.watching() || top() !== "pause") return;
      e.preventDefault();
      void askEndRun("menuLeave").then((ok) => ok && goToMainMenu());
      return;
    }
    const k = e.key.toLowerCase();
    if (k !== "q" && k !== "e") return;
    const i = tabs.indexOf(S.pauseTab!);
    show(tabs[(i + (k === "e" ? 1 : -1) + tabs.length) % tabs.length]);
    if ((document.activeElement as HTMLElement)?.closest(".pp-tabs")) focusTab();
  };
  addEventListener("keydown", onKey);
  show(S.pauseTab, false);
  return screen;
}

/** Leftmost focusable of a horizontal group (← from there leaves the panel). */
function isFirstInRow(t: HTMLElement): boolean {
  const g = t.closest<HTMLElement>(".style-seg, .lb-tabrow, .track-list");
  if (!g) return true;
  const items = [...g.querySelectorAll<HTMLElement>("button:not([disabled])")];
  const left = Math.min(...items.map((x) => x.getBoundingClientRect().left));
  return t.getBoundingClientRect().left <= left + 1;
}

function controlsHelp(): HTMLElement {
  const b = prefs.get().binds;
  const keys = (codes: string[]) => (codes.length ? codes.map((c) => h("kbd", null, keyLabel(c))) : [h("span.dim", null, "unbound")]);
  const rows: [string, HTMLElement[]][] = ACTIONS.map((a) => [a.label, keys(b[a.id])]);
  rows.push(["Pause / menu", [h("kbd", null, "Esc")]]);
  return h(
    "div.controls",
    null,
    h(
      "div.tips",
      null,
      h("h3", null, "Keys"),
      h("table.keys-table", null, h("tbody", null, ...rows.map(([label, k]) => h("tr", null, h("th", null, label), h("td", null, ...k))))),
      h("button.btn.btn-sm", { type: "button", onclick: () => push("settings") }, "Rebind keys…"),
    ),
    h(
      "div.tips",
      null,
      h("h3", null, "How to bhop"),
      h(
        "ol",
        null,
        h("li", null, "Hold jump (autohop) or scroll to jump the moment you land."),
        h("li", null, "In the air, don't hold W. Hold ", h("kbd", null, "A"), " while moving the mouse left, ", h("kbd", null, "D"), " while moving it right."),
        h("li", null, "Smooth, synced strafes gain speed; the speedometer turns green while you gain."),
        h("li", null, "Stand in the green start zone, then run or jump out to start the timer (a jump counts from takeoff); touch the red end zone to finish. Prespeed is capped at 290 u/s."),
        h("li", null, "Cyan / magenta zones are bonus tracks, timed and ranked separately in every style. Orange zones are stage splits."),
      ),
      h("h3", null, "Styles"),
      h(
        "p.dim",
        null,
        "Pick one in the map browser or the pause menu, or press ",
        ...keys(b.cycleStyle ?? ["F3"]),
        " to cycle. Normal: autohop. EZ Scroll: press jump for every hop. Legit Scroll: 250 run speed, 100 AA and stamina. W-Only: only W in the air. Sideways: only W/S. Half-Sideways: W plus A or D. Keys are only restricted in the air; each style has its own PBs and leaderboards.",
      ),
    ),
    h(
      "div.tips",
      null,
      h("h3", null, "Replays"),
      h("p.dim", null, "Every finished run keeps a tick-exact replay. The viewer (", h("kbd", null, "V"), " after a run, Watch PB, leaderboard Watch) has a timeline with speed graph, 0.1×–4× speed, tick stepping, five cameras, compare mode and MP4 export (", h("kbd", null, "E"), "). Press ", h("kbd", null, "?"), " in the viewer for every key."),
      h("h3", null, "HUD layout"),
      h("p.dim", null, "Press ", ...keys(b.hudEditor ?? ["F2"]), " in game to drag, resize and toggle HUD elements, apply presets or share your layout as a code."),
      h("h3", null, "Credits"),
      h(
        "p.dim",
        null,
        "Maps © their authors. Timer zones and tiers: ",
        h("a", { href: "https://github.com/srcwr/zones-cstrike", target: "_blank", rel: "noopener" }, "srcwr/zones-cstrike"),
        " (cutehops by may/lilac, sourcejump by Eric).",
      ),
      ...audioCredits().map((c) => h("p.dim.credit-audio", null, c)),
    ),
  );
}

/**
 * Loading a map: its art full-bleed on a leaning plate (an amber edge leading it) that slides in over the screen you
 * left, then pushes in slowly while you wait; the name huge at the bottom left, landing with a hop, the tier as coloured
 * text over it, one dim stage line under it; progress is a 2 px line along the very bottom edge with the white dot
 * riding its tip. One tip, no "Tip:".
 */
function loadingScreen(): HTMLElement {
  const title = h("h2.load-name", null, "");
  const art = h("div.load-art");
  const sub = h("div.load-sub");
  const stage = h("span.load-stage", null, "Starting…");
  const detail = h("span.load-detail", null, "");
  const fill = h("div.load-fill");
  const dot = h("i.load-dot", { "aria-hidden": "true" });
  const bar = h("div.load-bar", { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "0", "aria-label": "Loading map" }, fill);
  const root = h(
    "section.loading",
    null,
    h("div.load-plate", { "aria-hidden": "true" }, h("div.load-plate-in", null, art, h("div.load-shade"))),
    h("div.load-text", null, hopLoader(), sub, title, h("div.load-row", null, stage, detail)),
    h("p.load-tip", null, tip()),
    bar,
    dot,
  );
  S.loading = { root, title, stage, bar, detail, fill, dot, art, sub };
  return root;
}

/** Full motion: not under prefers-reduced-motion or body.potato (those get plain fades). */
const fullMotion = () => !reducedMotion() && !document.body.classList.contains("potato");

/**
 * Leaving a screen for a map (render, before the loading screen goes in): the screen stays where it is and takes off
 * under the loading screen's entrance, the background camera pulls back and pushes in (attract.ts leave; a frozen or
 * still background gets the push in CSS), the scrim lifts so you see it. Overlaps the download, never delays it.
 * Returns the old screen's #menu classes (kept until it's gone) or null when there's nothing to leave or no motion.
 */
let leaveTimer = 0;
function startLeave(r: HTMLElement): { screens: string } | null {
  const old = r.firstElementChild as HTMLElement | null;
  if (!old || old.classList.contains("loading") || reducedMotion()) return null;
  endLeave();
  const screens = [...r.classList].filter((c) => c.startsWith("screen-")).join(" ");
  leapIntoMap(old);
  old.classList.add("menu-leave");
  old.inert = true;
  const b = document.body.classList;
  b.add("leaving");
  if (fullMotion()) {
    S.leaveLive = attractLeave();
    if (!S.leaveLive) b.add("leave-push");
  }
  uiOpen();
  // The plate has covered everything by now: drop the old screen, freeze what's behind (ui/backdrop.ts).
  leaveTimer = window.setTimeout(() => {
    old.remove();
    r.classList.remove("leaving", ...screens.split(" ").filter(Boolean));
    endLeave();
  }, 700);
  return { screens };
}

function endLeave(): void {
  clearTimeout(leaveTimer);
  root().querySelectorAll(":scope > .menu-leave").forEach((el) => el.remove());
  document.body.classList.remove("leaving", "leave-push");
  if (S.leaveLive) {
    S.leaveLive = false;
    syncBackdrop();
  }
}

/**
 * Loading done (showReady): the loading screen moves out of the menu to a layer over the game, and lifts off when the
 * game has drawn its first frames (revealGame; heavy maps can take a few hundred ms for the first ones). Null when
 * there's no loading screen up.
 */
let liftFallback = 0;
function liftLoading(): HTMLElement | null {
  const l = S.loading?.root;
  if (!l?.isConnected) return null;
  endLeave();
  document.getElementById("load-lift")?.remove();
  // Moving it restarts its CSS animations: hold everything where it is (the art's push-in included) instead.
  const art = l.querySelector<HTMLElement>(".load-art");
  if (art) art.style.transform = getComputedStyle(art).transform;
  l.classList.add("lifted");
  const layer = h("div#load-lift", { "aria-hidden": "true" }, l);
  document.body.append(layer);
  document.body.classList.add("arrive-wait");
  liftFallback = window.setTimeout(revealGame, 2500);
  return layer;
}

/**
 * main.ts, once the game has drawn a few frames: the loading screen lifts off (the text takes off, the plate grows and
 * fades) while the arrival camera swoops down into first person under it; body.arrive lands the HUD and brings the
 * pause menu / "Click to start" in after it.
 */
export function revealGame(): void {
  clearTimeout(liftFallback);
  const layer = document.getElementById("load-lift");
  const l = layer?.firstElementChild;
  if (!layer || !l || l.classList.contains("lift-go")) return;
  const b = document.body.classList;
  b.remove("arrive-wait");
  b.add("arrive");
  l.classList.add("lift-go");
  const done = () => layer.remove();
  l.querySelector(".load-plate")?.addEventListener("animationend", done, { once: true });
  window.setTimeout(done, 900);
  window.setTimeout(() => b.remove("arrive"), 1600);
}

const TIPS = [
  "The scroll wheel jumps too. Rebind it in Settings → Keys.",
  "The speedometer turns green while you gain speed. Smooth, synced strafes beat a fast mouse.",
  "Your PB ghost races you on every attempt. Add the WR or any leaderboard run in Settings → Ghosts & players.",
  "Type !cp for the checkpoint menu. A teleport or noclip makes the run practice until you restart.",
  "Sensitivity uses CS:S units, so your config value works as is.",
];
function tip(): string {
  return TIPS[Math.floor(Math.random() * TIPS.length)];
}

// ---------------------------------------------------------------------------------------------
// Profiles + ranks (ui/profile.ts, ui/ranks.ts)

function dropRouteParams(): void {
  const url = new URL(appHref());
  if (!url.searchParams.has("u") && !url.searchParams.has("ranks")) return;
  url.searchParams.delete("u");
  url.searchParams.delete("ranks");
  history.replaceState(null, "", url);
}

/**
 * A profile is a page of its own: opening one pushes /u/<id> (so the browser's Back returns to the board it came from
 * and the address is shareable); another profile replaces it; leaving puts the previous address back. Not over a
 * running game (its address carries the map).
 */
// The app's address (platform/navigation.ts: the Wavedash build's frame keeps it in ?bh=); the real one on the site.
const profileHistory = new ProfileHistory({ get location() { return appLocation(); }, history });
function syncProfileUrl(s: Screen | undefined): void {
  profileHistory.sync(s === "profile" ? S.profileId : null);
}

function openProfile(id: string, open: ProfileOpen = {}): void {
  if (id !== S.profileId || open.tab) S.profileOpen = open;
  S.profileId = id;
  if (top() === "profile") render();
  else push("profile");
}

function openRoute(r: NavRequest): void {
  // A phone's main menu has the map list, the ranks and the rooms as sections of its own.
  if (loadPhone && top() === "home" && (r.screen === "maps" || r.screen === "ranks" || r.screen === "servers")) return phoneTab(r.screen === "servers" ? "online" : r.screen, r.screen === "maps" ? (r.focus ?? null) : null);
  if (r.screen === "profile") openProfile(r.id, { tab: r.tab as ProfileOpen["tab"], slot: r.slot });
  else if (r.screen === "stats") { if (top() !== "stats") push("stats"); }
  else if (r.screen === "ranks") openRanks(r.scope ?? "all", r.page);
  else if (r.screen === "maps") {
    S.mapsFocus = r.focus ?? null;
    if (top() !== "maps") push("maps");
    else render();
  } else if (r.screen === "loadout") openLoadout(r.slot);
  else if (r.screen === "support") {
    if (top() !== "support") push("support");
  } else if (r.screen === "gauntlets") {
    if (top() !== "gauntlets") push("gauntlets");
  } else if (r.screen === "gauntlet") openGauntlet(r.slug, r.attempt ?? null);
  else if (r.screen === "daily") openDaily(r.day ?? null);
  else if (r.screen === "recap") openRecap(r.id ?? null);
  else if (top() !== "servers") push("servers");
}

/**
 * The Loadout (knife, finish, gloves), optionally on a slot: your profile's Loadout tab. Offline, or before the account
 * answers, the profile screen shows the Loadout alone (kept on this device).
 */
function openLoadout(slot?: string | null): void {
  const go = (id: string) => openProfile(id, { tab: "loadout", slot: slot ?? null });
  if (!api.available()) return go("");
  void me().then((u) => go(u?.id ?? ""), () => go(""));
}

/** Your own profile, on a tab ("card": the card editor). Offline: the Loadout alone. */
function openMyProfile(open: ProfileOpen): void {
  if (!api.available()) return openProfile("", { tab: "loadout" });
  void me().then((u) => openProfile(u?.id ?? "", u ? open : { tab: "loadout" }), () => openProfile("", { tab: "loadout" }));
}

function openRanks(scope: string, page = 1): void {
  S.ranksScope = scope;
  S.ranksPage = page;
  if (top() === "ranks") render();
  else push("ranks");
}

/** A gauntlet's page, or an attempt's result (ui/gauntlets.ts); replaces the gauntlet screen if it's showing. */
function openGauntlet(slug: string, attempt: string | null): void {
  S.gauntlet = { slug, attempt };
  if (top() === "gauntlet") render("in", true);
  else push("gauntlet");
}

/** The Daily Challenge screen (ui/daily.ts) on a day's board; replaces itself when it is already showing. */
function openDaily(day: string | null): void {
  S.dailyDay = day;
  if (top() === "daily") render("in", true);
  else push("daily");
}

/** The year recap (ui/recap.ts): a player's, or your own (null); replaces itself when it is already showing. */
function openRecap(id: string | null): void {
  S.recapId = id;
  if (top() === "recap") render("in", true);
  else push("recap");
}

/**
 * Plays the day's map from the Daily entry: the map with ?daily=<day> (main.ts runs it in the day's style, daily/mode.ts
 * tags its runs). A day that isn't Normal carries its style in the address. From the home screen the page goes on into
 * the map; in game it loads the map again.
 */
function playDaily(day: string, map: string, style?: string): void {
  if (!S.pickResolve) return void askEndRun("menuLeave").then((ok) => ok && playDailyNow(day, map, style));
  playDailyNow(day, map, style);
}

function playDailyNow(day: string, map: string, style?: string): void {
  saveItem(LAST_MAP, map);
  dropRouteParams();
  const url = new URL(dailyPlayHref(day, map, style), location.origin);
  if (S.pickResolve) {
    const r = S.pickResolve;
    S.pickResolve = null;
    history.pushState(null, "", url);
    r(map);
    return;
  }
  allowLeave();
  if (!reducedMotion()) root().classList.add("nav-leave");
  location.href = url.toString();
}

function gauntletActions(): GauntletScreens {
  return { open: (slug, attempt) => openGauntlet(slug, attempt ?? null) };
}

/** The map list's header in game: the map, and where a set played in order is (map-queue.ts). */
function playingLine(map: string): string {
  const q = readQueue();
  return q && q.maps[q.at] === map ? `playing ${map}, ${queueLine(q)}` : `playing ${map}`;
}

/** A toast from a menu screen (notify/: the one notification system; bottom centre over menus). */
export function menuToast(msg: string, ms?: number): void {
  notifyToast(msg, { ms });
}

function goToMap(map: string, style?: string, extra: Record<string, string> = {}): void {
  if (style) setSelectedStyle(style as Parameters<typeof setSelectedStyle>[0]);
  if (!Object.keys(extra).length) return pickMap(map);
  void askEndRun("menuLeave").then((ok) => ok && goToMapNow(map, style, extra));
}

function goToMapNow(map: string, style: string | undefined, extra: Record<string, string>): void {
  const url = new URL(location.origin + "/");
  url.searchParams.set("map", map);
  if (style) url.searchParams.set("style", style);
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
  location.href = url.toString();
}

/** Guests' "save progress": the account flow's entry point (ui/nav.ts onSaveProgress), else link Discord. */
function saveProgress(): void {
  requestSaveProgress(() => {
    try {
      location.href = api.discordLoginUrl(appHref());
    } catch {
      menuToast("Accounts are offline");
    }
  });
}

/** A run as your ghost: on the map being played at once, else that map (in the run's style) with the ghost loaded. */
setRaceRunner((r) => {
  const req: Extract<RaceRequest, { kind: "run" }> = { kind: "run", runId: r.runId, name: r.name, track: r.track, time: r.time };
  document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach((d) => d.close());
  if (S.inGame && S.actions?.map === r.map && (r.track > 0 || selectedStyle() === r.style)) {
    requestRace(req);
    menuToast(`Racing ${r.name}'s ghost`);
    reset("pause");
  } else if (!S.inGame) {
    requestRace(req); // queued until the session starts listening
    goToMap(r.map, r.style);
  } else {
    requestRaceAfterReload(req);
    goToMap(r.map, r.style, { race: "1" });
  }
});

function profileActions(): ProfileActions {
  return {
    play: (map, style) => goToMap(map, style),
    // Replay viewer (viewer/request.ts): opens in place on this map, else loads the run's map with the viewer open.
    watch: (r: RunCard) => openReplayViewer({ runId: r.runId }),
    race: (r: RunCard, player: string) => raceRun({ runId: r.runId, map: r.map, style: r.style, track: r.track, time: r.time, name: player }),
    ranks: (scope) => openRanks(scope ?? "all"),
    toast: (m) => menuToast(m),
    // Guests: the account flow's entry point (ui/account.ts owns it; today that's linking Discord).
    saveProgress: api.available() ? () => saveProgress() : null,
    onTab: (tab: ProfileTab) => (S.profileOpen = { tab }),
  };
}

// ---------------------------------------------------------------------------------------------
// Public API (main.ts)

/** Installs Esc / pointer-lock / backdrop handling. Call once at startup. */
export function initMenu(hooks: ShellHooks): void {
  S.hooks = hooks;
  initGamepadNav(() => !overlay().classList.contains("hidden") && !hooks.locked() && !hooks.watching());
  // Joined / left a multiplayer room: the pause screen gains / loses its room block.
  onRoomPresence((r) => {
    S.pauseTab = r ? "server" : null;
    if (top() === "pause" && S.inGame) render();
  });
  // Profile links from anywhere (leaderboard rows, ranks, account chip).
  onNavigate((r) => {
    setVisible(true);
    openRoute(r);
  });
  overlay().addEventListener("click", (e) => {
    // Clicking the dimmed backdrop (outside any panel) resumes play, like the old "click to play".
    if (e.target === overlay() && S.inGame && top() === "pause") hooks.resume();
  });
  document.addEventListener("pointerlockchange", () => {
    // (The input check's own lock: the game wasn't resumed or paused.)
    if (hooks.watching() || inputCheckHoldsLock()) return;
    if (hooks.locked()) {
      S.started = true;
      setVisible(false);
    } else if (S.inGame) {
      S.lockLostAt = performance.now();
      reset("pause");
      setVisible(true);
    }
  });
  document.addEventListener("keydown", (e) => {
    // Not a held Esc's repeats (one press, one toggle), not an Esc something else already handled (a dialog, the
    // play-lock veil, Esc-to-pause under keyboard lock).
    if (e.key !== "Escape" || e.repeat || e.defaultPrevented || hooks.watching() || hooks.locked() || overlay().classList.contains("hidden")) return;
    // Esc in a modal dialog over the menu closes the dialog only.
    if (modalOpen()) return;
    const t = top();
    if (t === "loading") return;
    if (S.stack.length > 1) {
      e.preventDefault();
      pop();
    } else if (t === "pause" && performance.now() - S.lockLostAt > 400) {
      // The Esc that released pointer lock also lands here; ignore it, resume on the next one. If the browser refuses
      // the lock (Esc isn't user activation), play-lock.ts swaps the menu for its "Click to resume" veil.
      e.preventDefault();
      hooks.resume();
    }
  });
}

/** Back on a phone over a map: a screen above the pause menu goes back one; false when there is none. */
export function menuBack(): boolean {
  if (!S.inGame || S.stack.length < 2 || overlay().classList.contains("hidden")) return false;
  pop();
  return true;
}

/** Main menu; resolves with the chosen map (no page reload). */
export function showHome(): Promise<string> {
  setVisible(true);
  reset("home");
  // Deep links (ui/nav.ts routeFromUrl, server-rendered with per-page meta): /u/<id> a profile, /ranks the rank board,
  // /maps the map browser (/maps/<name> previewing that map), /servers the server browser; on top of the home screen.
  const route = routeFromUrl();
  if (route) {
    if (route.screen === "maps") keepMapsUrl();
    else if (route.screen !== "profile" && appLocation().pathname !== "/") history.replaceState(null, "", `/${appLocation().search}`);
    // ?support (the About page's link) is a one-off: dropped once the page is open.
    if (route.screen === "support") history.replaceState(null, "", "/");
    openRoute(route);
  }
  // Sign-in returns (?signin=<email link token>, ?login=discord) first, then the first-visit intro (ui/onboarding.ts).
  // Not over a shared link (a map, profile, the servers: show what was shared; the intro waits for the next visit) and
  // not for search / social crawlers rendering the page.
  const intro = !route && !/bot\b|bot\/|crawler|spider|Google-InspectionTool/i.test(navigator.userAgent);
  void handleAuthReturn()
    .then((msg) => {
      if (msg) (accountChanged(), menuToast(msg, 3600));
      // A "forgot password" sign-in that landed: straight to setting the new one. Abandoned ones have no window open.
      if (takePasswordReset()) void api.account().then((v) => v.password.resetUntil && openAccount("password"), () => undefined);
    })
    .then(() => (intro && onboardingMaybeNeeded() ? loadOnboarding().then((m) => m.maybeStartOnboarding({ pick: pickMap })) : undefined));
  return new Promise((resolve) => (S.pickResolve = resolve));
}

/** A button on the loading or error screen. */
export interface LoadAction {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

export interface LoadingView {
  /** frac 0..1 or null for indeterminate. */
  stage(text: string, frac: number | null, detail?: string): Promise<void>;
  /** A line under the progress row with optional buttons (slow downloads: "Play without textures"); null hides it. */
  notice(text: string | null, actions?: LoadAction[]): void;
}

/**
 * A link the server has to answer before there is a map to load (a replay, a room, a lobby, a gauntlet): the loading
 * screen, with what it waits for. showLoading or showError follows.
 */
export function showOpening(title: string): void {
  setVisible(true);
  reset("loading", true);
  const l = S.loading!;
  l.title.textContent = title;
  l.stage.textContent = "Waiting for the server…";
  l.bar.classList.add("indeterminate");
  l.dot.classList.add("off");
}

export function showLoading(map: string): LoadingView {
  stopMenuWork();
  setVisible(true);
  S.pickResolve = null;
  reset("loading", true);
  const l = S.loading!;
  l.title.textContent = map;
  // Map art: at once when the index is already in (a pick from the menu), so the plate slides in with it; else when it
  // comes (a link straight to a map). Then the author.
  const known = mapImages(map);
  if (known) {
    l.art.replaceWith((l.art = mapArt(map, null, { eager: true, className: "load-art" })));
    // The tile's picture is in the cache: it holds the plate (instead of the blurred preview) until the render loads.
    if (known.thumbnail && known.hero && known.thumbnail !== known.hero)
      l.art.insertBefore(h("img.load-card", { src: known.thumbnail, alt: "", decoding: "async" }), l.art.querySelector("img.full"));
  }
  void Promise.all([fetchMapIndex(), onlineMaps()]).then(([maps, online]) => {
    const m = maps.find((x) => x.name === map);
    if (!m || S.loading !== l) return;
    if (!known) l.art.replaceWith((l.art = mapArt(map, online?.get(map)?.thumbnailUrl ?? m.thumbnail ?? null, { eager: true, className: "load-art" })));
    if (m.author) l.sub.append(h("span.load-author", null, `by ${m.author}`));
  });
  // The name's landing (style.css .load-name), quietly.
  if (fullMotion()) window.setTimeout(() => S.loading === l && uiSound("map_open"), 640);
  // Tier on the loading screen, as coloured text ("T5 Very hard").
  void mapTier(map).then((t) => {
    S.tier = t;
    const c = clampTier(t);
    if (S.loading === l) l.sub.prepend(h(`span.load-tier.hud-tier${c ? `.t${c}` : ""}`, null, c ? `${tierLabel(c)} ${tierName(c)}` : "Unrated"));
  });
  return {
    async stage(text, frac, detail = "") {
      const l = S.loading;
      if (!l) return;
      // Stage timings for the devtools timeline and tools/perf/hitch-probe.ts.
      if (l.stage.textContent !== text) performance.mark(`loading: ${text}`);
      l.stage.textContent = text;
      l.detail.textContent = detail;
      l.bar.classList.toggle("indeterminate", frac === null);
      l.dot.classList.toggle("off", frac === null);
      if (frac !== null) {
        const f = Math.max(0, Math.min(1, frac));
        l.fill.style.transform = `scaleX(${f})`;
        l.dot.style.transform = `translateX(calc(${f} * (100vw - 100%)))`;
        l.bar.setAttribute("aria-valuenow", String(Math.round(frac * 100)));
      }
    },
    notice(text, actions = []) {
      if (!S.loading) return;
      // A sticky Notice (notify/) until the load moves on: the bunny leads it and waits with you (sleepy while the
      // download is stuck, thinking otherwise), with the one thing you can do about it.
      if (text === null) return dismissKey("load-stall");
      const mood = /while|stall|retry/i.test(text) ? "sleepy" : "thinking";
      const a = actions[0];
      notifyToast(text, { key: "load-stall", ms: 10 * 60_000, lead: mascot(mood).el, action: a ? { label: a.label, run: () => a.onClick() } : undefined });
    },
  };
}

/**
 * Loading finished: show the pause menu in "ready" state (a click is needed for pointer lock). `menu: false` (a new
 * player's first look, main.ts): the pause screen is built but stays hidden for play-lock.ts's "Click to start" line;
 * Esc brings it up.
 */
export async function showReady(o: { menu?: boolean } = {}): Promise<void> {
  S.inGame = true;
  // Out of a map load: the loading screen lifts off over the game (liftLoading) and the pause menu comes in under it.
  const lifted = !!liftLoading();
  S.loading = null;
  document.body.classList.add("in-game");
  const menu = o.menu ?? true;
  reset("pause", menu && !lifted);
  setVisible(menu);
  await afterPaint();
}

/**
 * play-lock.ts: hides the pause menu behind its "Click to resume" veil (pointer lock refused), or brings it back
 * (Esc on the veil). The menu's screen stack is untouched.
 */
export function setPauseMenuVisible(v: boolean): void {
  if (!S.inGame) return;
  setVisible(v);
  if (v) root().querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
}

/**
 * Error screen: the sad bunny on a floor line, a plain title, the human sentence, then the raw cause (faint mono).
 * `actions` (map loads: Retry, Play without textures) come before the way back: "Back to maps" (`back: "maps"`, a map
 * that isn't there) or "Back to main menu" ("none": the main menu can't show either, start.ts).
 */
export function showError(title: string, detail: string, actions: LoadAction[] = [], o: { cause?: string; back?: "maps" | "home" | "none" } = {}): void {
  setVisible(true);
  sfx("ui_error");
  S.loading = null;
  endLeave();
  dismissKey("load-stall");
  const toMaps = o.back === "maps";
  const back = h(actions.length ? "button.btn" : "button.btn.primary", { type: "button", onclick: () => (toMaps ? (location.href = "/maps") : (location.search = ""), undefined) }, toMaps ? "Back to maps" : "Back to main menu");
  const bunny = mascot("sad", { size: "7rem" });
  root().replaceChildren(
    h(
      "section.error-screen",
      { role: "alert" },
      wordmark("sm"),
      h("div.error-floor", null, bunny.el),
      h("h2", null, title),
      detail ? h("p", null, detail) : null,
      o.cause ? h("code.error-cause", null, o.cause) : null,
      h("div.btn-row", null, ...actions.map((a) => h(a.primary ? "button.btn.primary" : "button.btn", { type: "button", onclick: () => a.onClick() }, a.label)), o.back === "none" ? null : back),
    ),
  );
  window.setTimeout(() => bunny.react("jolt"), 260);
  root().querySelector<HTMLElement>(".error-screen button")?.focus({ preventScroll: true });
}

/** The in-game overlay menu (shown while paused). Called by the session after runs / PB changes. */
export async function renderMenu(a: MenuActions): Promise<void> {
  S.actions = a;
  // Refresh the pause screen in place if it's showing (new PB, export available, ...).
  if (top() === "pause" && S.inGame && !overlay().classList.contains("hidden")) {
    const focused = document.activeElement?.textContent;
    render();
    if (focused) [...root().querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === focused)?.focus();
  }
}
