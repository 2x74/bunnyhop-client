import {profileWriteGuard} from "./profile-write";
import { whisper } from "../notify";
import { playerGlowControls } from "./player-glow-controls";
import { DOTS, openFriendChat } from "../social/dock";
import { withMenu, type MenuItem } from "../social/menu";
import { rowMenu } from "./row-menu";
import { profileSocial } from "./profile-social";
import { openFeedback } from "../feedback/state";
import { profileGauntlets } from "./profile-gauntlets";
import { profileDaily } from "./profile-daily";
import { RECAP_MIN_RUNS, recapOfferedYear } from "../recap";
import { profileMapper } from "./profile-mapper";
import { playerStatsSection } from "./stats-screen";
import { openChallenges } from "../social/open-challenges";
import { openSendRun } from "../social/send-run";
import { profileCommon } from "./profile-common";
import { withReplayViews } from "./replay-views";
import { openGiftDialog } from "./gifting";
import { SIGN_IN_HELP } from "./account-copy";
// Profile screen (/?u=<id>, /u/<id>, any player name on a board, the account chip). One screen, no page scroll:
//   - tabs in the screen's header (menu.ts passes a slot for them), so they stay put whatever the tab shows.
//   - hero (left): the tilting player card (ui/card.ts) is the page: rank, level and records are on it, so no tiles
//     repeat them. Under it one row of actions (owner: Edit card; visitor: Follow) + Share, and for
//     guests one "Sign in" link.
//     Edit card turns the hero into the card's editor (ui/card-editor.ts): the card stays, its parts (background,
//     frame, title, badges, links) are picked right under it, or by clicking them on the card. Esc / Done leaves.
//   - the tab (right), each one screen with internal scrolling only for long lists:
//       Overview    one flowing list. Yours: challenges waiting for you, next maps, recent PBs, best runs. Someone else's:
//                   the maps you both finished, their best runs, recent PBs. (The card's three tiles play their replays.)
//       Loadout     owner only, the whole width (no hero): every in-game look (ui/loadout-view.ts). The menus'
//                   Loadout shortcuts (pause menu, Settings → Viewmodel, unlock cards) open the profile here.
//       Runs        personal bests / every verified replay (virtualised, paged from the API)
//       Compare     someone else's: you against them, every map (ui/profile-compare.ts)
//       Stats       time played, the last 30 days, styles, most played maps (ui/stats-screen.ts playerStatsSection)
// 0.0.13's Collection tab is gone: the Loadout has every in-game item (owned and locked, how each was earned), Edit card
// the card's items and every achievement (earned ones to pin, the rest with their goal and progress).
// v0.0.8's Customise tab is gone: a request for it (old links, unlock buttons) lands on the card editor or the Loadout
// (ui/cosmetic-slots.ts profileTarget). Offline (or no account yet) the screen is just the Loadout, kept on this device.
// The card itself carries clears by tier, WRs / top 10s / maps and runs / time / jumps, so the tabs don't repeat them.
// Layout borrowed from Aimperion's profile (hero card + side numbers) and hatchdle's nest (card + editor + badge sheet).
// Styles: ui/profile.css (.pf-*, .pc-* for the card).

import "./profile.css";
import { mouseFromPrefs } from "../mouse-settings";
import { prefs } from "./settings";
import { mouseProfileEditor, mouseProfileStats } from "./mouse-profile";
import { verifiedPBs } from "../pb";
import { fullOrder, statusName, type PageSection } from "../profile-page";
import { pagePart, runsPart } from "./card-arrange";
import { MAX_PINS, togglePinned } from "./card-history";
import { hoverCardBody } from "./hover-card";
import { favouriteMap } from "./profile-map";
import { accountGeneration, profileFor, refreshMyProfile } from "./account-state";
import { countryPicker } from "./country-picker";
import { api, ApiError, ApiUnavailable, lastKnownMe, type PlayerGauntlets, type PointsPage, type Profile, type RunCard } from "../api";
import { COSMETICS, supporterItem, type CosmeticChoice } from "../progression";
import { supporterSinceText } from "../supporter-extras";
import { fmtPoints, rankGroupById } from "../ranking";
import { STYLE_DEFS, styleLabel } from "../styles";
import { formatTime } from "../timer";
import { trackName } from "../zones";
import { focusEquipped, localModel, loadoutView, profileModel } from "./loadout-view";
import { cardEditor, Loadout, NewTracker, type CardEditor } from "./card-editor";
import { achievementsPanel, achievementsSection } from "./achievements";
import { nextStepsList } from "./next-steps";
import { isCardPart, isLoadoutCategory, profileTarget, type CardPart, type ProfileTab } from "./cosmetic-slots";
import { communityConfig } from "./community";
import { playerCard, updatePlayerCard, viewsLabel, type SupporterLook } from "./card";
import { bestRuns } from "./profile-points";
import { profileCompare } from "./profile-compare";
import { profileRankHistory } from "./profile-rank-history";
import { h } from "./dom";
import { loadFailed, nothingHere } from "./load-failed";
import { scrollCue } from "./scroll-cue";
import { loadNextMaps, tierBadge } from "./maps";
import { mapTile } from "./map-tile";
import { observeThumbs } from "./thumbs";
import { navigate, profileUrl } from "./nav";
import { share } from "./share";
import { newDot } from "./unlocks";
import { linkChips } from "./marks";
import { linkList, type NameLook, type ProfileLinks } from "../creators";
import { landRows } from "./land";

const SHARE_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 12.5V2.5M6 6.5 10 2.5 14 6.5M4.5 10.5V17.5H15.5V10.5"/></svg>';

export type { ProfileTab };

export interface ProfileActions {
  play: (map: string, style?: string) => void;
  watch: (r: RunCard, player: string) => void;
  race: (r: RunCard, player: string) => void;
  ranks: (scope?: string) => void;
  toast: (msg: string) => void;
  /** Guests: the account flow's "save progress" entry point (owned by ui/account*.ts). */
  saveProgress?: (() => void) | null;
  /** The tab changed (the menu remembers it for Back / re-open). */
  onTab?: (tab: ProfileTab) => void;
}

export interface ProfileOpen {
  /** A tab, or "card" (the Overview with the card in edit mode); v0.0.8's "customise" still works. */
  tab?: ProfileTab | "card" | "customise" | null;
  /** Loadout: open on this category ("knife", "outfit", "trail", …); card: on this part ("frame", "badges", …). */
  slot?: string | null;
  /** Where the tab strip goes (the screen header); else above the layout. */
  tabsHost?: HTMLElement | null;
}

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function placeLabel(r: { rank: number | null; players?: number | null }): HTMLElement {
  // A world record is told by the gold time itself (.pf-run.is-wr), not a chip.
  if (r.rank === 1) return h("span.place.wr-word", { title: "World record" }, "WR");
  if (!r.rank) return h("span.place.dim", null, "—");
  return h(`span.place${r.rank <= 10 ? ".top10" : ""}`, null, `#${r.rank}`, r.players ? h("small.dim", null, `/${r.players}`) : null);
}

const TABS: [ProfileTab, string][] = [
  ["overview", "Overview"],
  ["loadout", "Loadout"],
  ["achievements", "Achievements"],
  ["runs", "Runs"],
  ["compare", "Compare"],
  ["stats", "Stats"],
];

// ---------------------------------------------------------------------------------------------
// Skeleton: the same boxes as the loaded screen, so nothing moves when the data lands.

function skeleton(tabs: HTMLElement, tab: ProfileTab, mine: boolean): HTMLElement {
  const sk = (cls: string) => h(`div.sk.${cls}`);
  // The tabs the loaded screen will have (Loadout on your own profile only), so the row doesn't shift when it lands.
  const shown = TABS.filter(([t]) => (t === "loadout" ? mine || tab === "loadout" : t === "compare" ? !mine : true));
  tabs.replaceChildren(h("div.pf-tabs.is-loading", { "aria-hidden": "true" }, ...shown.map(([t, l]) => h(`span.pf-tab.sk-text${t === (tab ?? "overview") ? ".on" : ""}`, null, l))));
  // Opened on the Loadout: its own boxes (stage | grid), so the page doesn't jump from the card layout.
  if (tab === "loadout") return h("div.pf-layout.is-loading", { "aria-hidden": "true", "data-tab": "loadout" }, h("div.pf-main", null, h("div.pf-panel", null, h("div.lo-boot", null, h("div"), h("div")))));
  return h(
    "div.pf-layout.is-loading",
    { "aria-hidden": "true" },
    h("aside.pf-hero", null, h("div.pc-stage", null, sk("pf-sk-card")), h("div.pf-actions", null, sk("pf-sk-btn"), sk("pf-sk-btn.sm"))),
    h("div.pf-main", null, h("div.pf-panel", null, h("div.pf-sk-rows", null, ...Array.from({ length: 7 }, () => sk("pf-sk-row"))))),
  );
}

/** Offline, or no account yet: the Loadout alone, kept on this device. */
function offlineLoadout(root: HTMLElement, tabs: HTMLElement, open: ProfileOpen): void {
  tabs.replaceChildren(h("div.pf-tabs", { role: "tablist", "aria-label": "Profile sections" }, h("span.pf-tab.on", { role: "tab", "aria-selected": "true" }, "Loadout")));
  const view = loadoutView(localModel(), { slot: open.slot });
  root.replaceChildren(
    h(
      "div.pf-layout",
      { "data-tab": "loadout" },
      h("div.pf-main", null, h("div.pf-panel", { "data-tab": "loadout" }, view), h("p.pf-offline-note", null, "Profiles, ranks and achievements are offline. Your loadout is saved on this device.")),
    ),
  );
  requestAnimationFrame(() => focusEquipped(view));
}

/**
 * The reads the opening tab's sections make, which need only the id: they go out with the profile's own instead of
 * after it lands (each one a trip to the database). A section takes its read once; a profile that answers for another
 * id (a merged account) gets none and its sections read as before.
 */
interface EarlyReads {
  id: string;
  points?: Promise<PointsPage>;
  gauntlets?: Promise<PlayerGauntlets>;
  runs?: Promise<{ total: number; runs: RunCard[] }>;
}
function earlyReads(id: string, tab: ProfileTab): EarlyReads {
  // (A fresh player's overview has none of these sections: nothing may be waiting on a failed read.)
  const quiet = <T>(p: Promise<T>) => (p.catch(() => {}), p);
  // Overview: Best runs opens on every style (bestRuns; a player with only style points then reads their style's).
  if (tab === "overview") return { id, points: quiet(api.playerPoints(id, "all")), gauntlets: quiet(api.playerGauntlets(id)) };
  // Runs: its first page, personal bests (runsTab).
  if (tab === "runs") return { id, runs: quiet(api.playerRuns(id, { offset: 0, limit: PAGE, pbOnly: true })) };
  return { id };
}

export function profileScreen(id: string, a: ProfileActions, open: ProfileOpen = {}): HTMLElement {
  const tabs = open.tabsHost ?? h("div.pf-tabs-host");
  const root = h("div.profile", { "aria-busy": "true" }, skeleton(tabs, profileTarget(open.tab, open.slot).tab, !!id && lastKnownMe()?.id === id));
  if (!open.tabsHost) root.prepend(tabs);
  const ownTabs = !open.tabsHost;
  if (!api.available() || !id) {
    offlineLoadout(root, tabs, open);
    if (ownTabs) root.prepend(tabs);
    root.removeAttribute("aria-busy");
    return root;
  }
  const accountEpoch = accountGeneration();
  const load = () => {
    const early = earlyReads(id, profileTarget(open.tab, open.slot).tab);
    // GET /config first (cached, one request per page): whether the Discord server rewards are listed (ui/community.ts).
    // Your own profile may come from the home screen's read (account-state.ts profileFor).
    Promise.all([profileFor(id), communityConfig()])
      .then(([p]) => {
        if (!root.isConnected) return;
        if (accountEpoch !== accountGeneration()) { tabs.replaceChildren(); root.replaceChildren(h("p.dim",null,"Account changed. Reopen this profile.")); return; }
        render(root, p, a, open, tabs, p.player.id === early.id ? early : { id: p.player.id });
        if (ownTabs) root.prepend(tabs);
      })
      .catch((e) => {
        // The server's unreachable: your own loadout still works, on this device.
        if (e instanceof ApiUnavailable && profileTarget(open.tab, open.slot).tab === "loadout") return offlineLoadout(root, tabs, open);
        tabs.replaceChildren();
        // A missing player is not an error: one neutral line. Anything else can be tried again.
        if (e instanceof ApiError && e.status === 404) return root.replaceChildren(nothingHere("No player with that id."));
        root.replaceChildren(
          loadFailed("this profile", () => {
            root.setAttribute("aria-busy", "true");
            root.replaceChildren(skeleton(tabs, profileTarget(open.tab, open.slot).tab, !!id && lastKnownMe()?.id === id));
            if (ownTabs) root.prepend(tabs);
            load();
          }, e),
        );
      })
      .finally(() => root.removeAttribute("aria-busy"));
  };
  load();
  return root;
}

// ---------------------------------------------------------------------------------------------

function render(root: HTMLElement, p: Profile, a: ProfileActions, open: ProfileOpen, tabsHost: HTMLElement, early: EarlyReads): void {
  const writes=profileWriteGuard(p.player.id);
  const lo = new Loadout(p);
  const news = NewTracker.forProfile(p);
  let featuredIds = p.featuredAuto ? [] : p.featured.map((r) => r.runId);
  let featured = p.featured;
  const known = new Map<string, RunCard>([...p.featured, ...p.recentPBs].map((r) => [r.runId, r]));
  const target = profileTarget(open.tab, open.slot);

  // --- hero
  const cardSlot = h("div.pf-card");
  /** A hovered card item (card editor): shown on the card until the pointer leaves. */
  let cardPreview: Partial<CosmeticChoice> | null = null;
  /** A supporter's name look hovered in Edit card → Name, over what's saved (undefined: what's saved). */
  let namePreview: SupporterLook | undefined;
  /** A flag hovered in Edit card → Flag (undefined: the saved one). */
  let flagPreview: string | null | undefined;
  let cardRaf = 0;
  let entered = false;
  /** Edit card is open: the card shows an empty slot where a flag would go (ui/card.ts flagSlot). */
  let editing = false;
  /**
   * v0.0.43: the map background the card shows (ui/card-mapbg.ts). undefined: the profile's own (someone else's
   * profile, or the server's switch is off). On your own: a hovered map in Edit card, none while a background is
   * hovered, else the map you picked while you hold it (the profile's, or the editor's list just after picking).
   */
  const shownMapBg = () => {
    if (!p.mine || p.mapBg === undefined) return undefined;
    if (cardPreview && "mapBg" in cardPreview) return lo.heldMap((cardPreview as { mapBg?: string | null }).mapBg);
    if (cardPreview && "background" in cardPreview) return null;
    const want = lo.choice.mapBg ?? null;
    if (!want) return null;
    return p.mapBg?.map === want ? p.mapBg : lo.heldMap(want);
  };
  const drawCard = () => {
    cardRaf = 0;
    // Once the card is up it is redrawn in place (ui/card.ts updatePlayerCard): a preview or a save changes what differs
    // and nothing else, so the avatar, the running layers and the tilt are never rebuilt under the player's eyes.
    // (editor: declared below; the card is first drawn before it exists.)
    const o = { cosmetics: { ...lo.choice, ...cardPreview }, badges: lo.shownBadges(), featured, nameLook: namePreview, mapBg: shownMapBg(), country: flagPreview, flagSlot: editing };
    const stage = cardSlot.firstElementChild as HTMLElement | null;
    if (entered && stage?.classList.contains("pc-stage")) updatePlayerCard(stage, p, o);
    else cardSlot.replaceChildren(playerCard(p, { ...o, enter: !entered }));
    // The card's three runs are the featured runs (no list repeating them below, UI audit 11-05): each plays its replay.
    for (const tile of cardSlot.querySelectorAll<HTMLElement>(".pc-feat-tile[data-run]")) {
      const run = known.get(tile.dataset.run!) ?? featured.find((r) => r.runId === tile.dataset.run);
      if (!run) continue;
      // The tile's edge names itself first ("World record"; ui/card.ts featTile sets it on every draw).
      Object.assign(tile, { tabIndex: 0, title: tile.title ? `${tile.title}\nWatch this replay` : "Watch this replay" });
      tile.setAttribute("role", "button");
      tile.setAttribute("aria-label", `Watch ${run.map}, ${formatTime(run.time)}`);
    }
    entered = true;
  };
  drawCard();
  // A save reports several times in a row (saving, saved, the echo): one redraw per frame is enough.
  lo.on(() => {
    if (!cardRaf) cardRaf = requestAnimationFrame(drawCard);
  });

  const r = p.rank;
  // (Rank, points and level are on the card: no tiles repeating them. The card's level has its XP bar.)
  const copy = h(
    "button.btn.btn-ghost.pf-share.pf-icon",
    {
      type: "button",
      "data-act": "share",
      title: "Share this profile",
      "aria-label": "Share this profile",
      html: SHARE_ICON,
      onclick: async () => {
        const msg = await share({ url: profileUrl(p.player.id), title: `${p.player.name} · bunnyhop.lol`, text: `${p.player.name} on bunnyhop.lol` });
        if (msg === "Link copied") whisper("Copied", { at: copy });
        else if (msg) a.toast(msg);
      },
    },
  );
  const editBtn = p.mine ? h("button.btn.primary.pf-cta", { type: "button", "data-act": "edit", onclick: () => setEditing(true) }) : null;
  const social = profileSocial(p);
  // Compare (you against them): someone else's profile, when they have runs and the viewer is somebody.
  const me = p.mine ? null : lastKnownMe();
  const canCompare = !!me && me.id !== p.player.id && api.available() && (p.featured.length > 0 || p.recentPBs.length > 0);
  const canChallenge = !p.mine && !!me && me.id !== p.player.id && api.available();
  const actions = h("div.pf-actions");
  // One row by relationship (ui/profile.css .pf-actions): one amber action that leans, the rest quiet, the extras in ⋯.
  //   yours:    Edit card · Loadout · Share · ⋯ (Profile flag, Mouse settings)
  //   theirs:   Follow / Follow back (the amber one) or Following ▾ / Friends ▾ (Join, Invite, Unfollow) · Challenge (one of
  //             your runs to beat) · Compare (its tab) · Message (friends) · Share · ⋯ (Gift Supporter, Block, Report). Racing a run is on each run's row, not here (owner 11-12).
  const drawActions = () => {
    const focused = actions.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.act : null;
    const more = (items: () => MenuItem[]) =>
      withMenu(h("button.btn.btn-ghost.pf-icon", { type: "button", "data-act": "more", title: "More", "aria-label": "More", html: DOTS }), items, { align: "right", label: "More" });
    if (p.mine) {
      actions.replaceChildren(
        editBtn!,
        h("button.btn.btn-ghost", { type: "button", "data-act": "loadout", onclick: () => select("loadout") }, "Loadout"),
        copy,
        more(() => [
          {
            label: "Profile flag",
            run: () =>
              countryPicker(p.player.country, () => {
                a.toast("Profile flag saved");
                navigate({ screen: "profile", id: p.player.id });
              }),
          },
          { label: "Mouse settings", run: () => mouseProfileEditor(() => (refreshMyProfile(), navigate({ screen: "profile", id: p.player.id }))) },
        ]),
      );
    } else {
      actions.replaceChildren(
        ...(api.available() ? [social.followControl()] : []),
        canChallenge ? h("button.btn.pf-quiet", { type: "button", "data-act": "challenge", onclick: () => openSendRun({ to: p.player }), title: `Pick one of your runs for ${p.player.name} to beat` }, "Challenge") : "",
        canCompare ? h("button.btn.pf-quiet", { type: "button", "data-act": "compare", onclick: () => select("compare"), title: `Your times against ${p.player.name}'s` }, "Compare") : "",
        social.rel() === "friends" && social.canMessage() ? h("button.btn.pf-quiet", { type: "button", "data-act": "message", onclick: () => openFriendChat(p.player.id) }, "Message") : "",
        copy,
        more(() => [
          { label: "Gift Supporter", run: () => openGiftDialog({ recipientId: p.player.id, recipientName: p.player.name }) },
          api.available() && social.signedIn()
            ? social.blocked()
              ? { label: "Unblock", run: () => social.setBlocked(false) }
              : { label: "Block", tone: "bad", run: () => social.setBlocked(true) }
            : null,
          api.available() ? { label: "Report", run: () => openFeedback({ category: "report", report: { id: p.player.id, name: p.player.name } }) } : null,
        ]),
      );
    }
    if (focused) actions.querySelector<HTMLElement>(`[data-act="${focused}"]`)?.focus({ preventScroll: true });
  };
  drawActions();
  social.onChange(drawActions);
  // Nothing ranked yet: one quiet line under the card instead of zeros.
  const fresh = !r.points && !p.featured.length && !p.recentPBs.length;
  // A guest's own profile with something to keep: one text link (the account panel explains the rest).
  const nudge =
    p.mine && !fresh && p.player.provider === "guest" && a.saveProgress
      ? h("button.link-btn.pf-nudge", { type: "button", title: SIGN_IN_HELP, onclick: () => a.saveProgress!() }, "Save your progress ›")
      : null;
  // Profile links (YouTube / Twitch / X / TikTok) the player chose to show; the owner's edits (Edit card → Links) redraw it.
  const linksSlot = h("div.pf-links");
  const drawLinks = () => linksSlot.replaceChildren(linkChips(p.links) ?? "");
  drawLinks();
  const onLinks = (links: ProfileLinks, show: boolean) => {
    p.links = show ? linkList(links) : [];
    p.linkSettings = { links, show };
    drawLinks();
  };
  // The status they picked (Edit card → Page).
  const statusSlot = h("p.pf-said");
  const drawStatus = () => (statusSlot.textContent = statusName(p.page?.status) ?? "");
  drawStatus();
  // Only in the answer while SUPPORTER_EXTRAS.since is on and the badge shows.
  const since = supporterSinceText(p.player.supporterSince);
  const sinceLine = since ? h("p.pf-since", null, since) : null;
  const hero = h(
    "aside.pf-hero",
    null,
    cardSlot,
    statusSlot,
    social.counts,
    actions,
    nudge,
    fresh && p.mine ? h("p.pf-fresh", null, "Finish a map to get a rank.") : null,
    mouseProfileStats(p.mine ? mouseFromPrefs(prefs.get()) : p.player.mouse),
    sinceLine,
    linksSlot,
    // Where the player stands goes with the card (the right column is their runs).
    fresh ? null : h("div.pf-hero-secs", null, ranksSection(), profileRankHistory(p)),
  );
  // Ranks and Rank history can sit under the column's fold: its bottom edge fades while there is more below.
  scrollCue(hero);

  function ranksSection(): HTMLElement | null {
    // Most points first: where the player is strongest leads (rank breaks a tie).
    const ranked = p.styles.filter((s) => s.rank).sort((x, y) => y.points - x.points || (x.rank ?? 0) - (y.rank ?? 0));
    if (!ranked.length) return null;
    return h(
      "section.pf-sec.pf-ranks",
      null,
      h("h3", null, "Ranks", h("button.link-btn", { type: "button", onclick: () => a.ranks("all") }, "Rank board ›")),
      h(
        "div.pf-rank-rows",
        null,
        ...ranked.map((s) => h("button.pf-rank-row", { type: "button", onclick: () => a.ranks(s.scope), title: `${styleLabel(s.scope)} rank board` }, h("span", null, styleLabel(s.scope)), h("span.pf-rank-wrs", null, s.wrs ? `${s.wrs.toLocaleString("en-US")} ${s.wrs === 1 ? "WR" : "WRs"}` : ""), h("span.pf-rank-pts", null, `${fmtPoints(s.points)} pts`), h("b.pf-rank-pos", null, `#${s.rank}`))),
      ),
    );
  }

  // --- the card editor (owner): the hero's numbers and actions make room for it; the card stays put
  const cardIds = COSMETICS.filter((c) => isCardPart(c.slot)).map((c) => c.id);
  let editor: CardEditor | null = null;
  /** Edit card → Page saved something the overview shows. */
  let pageChanged = false;
  function setEditing(on: boolean, part?: CardPart | null): void {
    if (!p.mine) return;
    if (on && editor) return void (part && editor.select(part));
    if (!on && !editor) return;
    if (!on) editor?.close();
    cardPreview = null;
    namePreview = undefined;
    flagPreview = undefined;
    editing = on;
    // While editing, the editor has the page's whole width (profile.css .pf-layout[data-editing]).
    layout.toggleAttribute("data-editing", on);
    drawCard();
    if (on) {
      editor = cardEditor(p, lo, news, {
        part: part ?? null,
        onLinks,
        onBooster: (show) => {
          p.player.booster = show;
          drawCard();
        },
        onSupporter: (s) => {
          p.supporterSettings = s;
          p.player.supporter = s.showBadge;
          if (sinceLine) sinceLine.hidden = !s.showBadge;
          p.player.nameColor = s.nameColor;
          p.player.nameEffect = s.nameEffect;
          p.player.nameColor2 = s.nameColor2;
          p.player.nameFont = s.nameFont ?? null;
          p.player.nameStyle = s.nameStyle ?? null;
          p.player.avatarDeco = s.avatarDeco ?? null;
          p.player.cardBorder = s.cardBorder ?? null;
          p.player.cardEffect = s.cardEffect ?? null;
          p.player.hoverFx = s.hoverFx ?? null;
          namePreview = undefined;
          drawCard();
        },
        onNamePreview: (c) => {
          namePreview = c;
          if (!cardRaf) cardRaf = requestAnimationFrame(drawCard);
        },
        onPreview: (patch) => {
          cardPreview = patch;
          if (!cardRaf) cardRaf = requestAnimationFrame(drawCard);
        },
        onRankColor: (hex) => {
          p.rank.group.color = hex ?? rankGroupById(p.rank.group.id).color;
          if (!cardRaf) cardRaf = requestAnimationFrame(drawCard);
        },
        onFlagPreview: (code) => {
          flagPreview = code;
          if (!cardRaf) cardRaf = requestAnimationFrame(drawCard);
        },
        onFlag: (code) => {
          p.player.country = code;
          flagPreview = undefined;
          refreshMyProfile();
          drawCard();
        },
        smallCard: hoverCardBody,
        arrange: { runsPart, pagePart },
        pins: { ids: () => featuredIds, known: (id) => known.get(id), learn: (r) => void known.set(r.runId, r), save: savePins },
        onPage: () => {
          refreshMyProfile();
          pageChanged = true;
        },
        done: () => setEditing(false),
      });
      hero.classList.add("editing");
      cardSlot.after(editor.el);
      requestAnimationFrame(() => editor?.el.querySelector<HTMLElement>(".ce-part.on")?.focus({ preventScroll: true }));
    } else {
      // Closed first: removing the editor ends focus inside it, and nothing tried on may come back onto the card.
      const was = editor;
      editor = null;
      was?.close();
      was?.el.remove();
      hero.classList.remove("editing");
      if (pageChanged) {
        // The overview was built with the old order.
        pageChanged = false;
        drawStatus();
        built.delete("overview");
        if (tab === "overview") panel.replaceChildren(content("overview"));
      }
      editBtn?.focus({ preventScroll: true });
    }
    drawEditBtn();
  }
  function drawEditBtn(): void {
    if (!editBtn) return;
    editBtn.replaceChildren("Edit card", news.pendingIn(cardIds) > 0 ? newDot("new card items") : "");
  }
  /** The record behind the card's map background (its WR line plays it), as a run card. */
  function wrRun(id: string): RunCard | null {
    const m = p.mapBg?.runId === id ? p.mapBg : null;
    if (!m) return null;
    return { runId: m.runId, map: m.map, tier: null, style: m.style, track: 0, ticks: Math.round(m.time * 100), time: m.time, jumps: 0, strafes: 0, sync: 0, date: "", rank: 1, players: null, points: null, pb: true, views: 0 };
  }
  /** A card run tile (outside Edit card): its replay. */
  function watchTile(target: EventTarget | null): boolean {
    const id = (target as Element | null)?.closest?.<HTMLElement>(".pc-feat-tile[data-run], .pc-wrline[data-run]")?.dataset.run;
    const run = id ? (known.get(id) ?? featured.find((r) => r.runId === id) ?? wrRun(id)) : null;
    if (!run) return false;
    a.watch(run, p.player.name);
    return true;
  }
  cardSlot.addEventListener("keydown", (e) => {
    if (!editor && (e.key === "Enter" || e.key === " ") && watchTile(e.target)) e.preventDefault();
  });
  // In edit mode the card's parts are clickable: the title, the badges, the frame band, the rest is the background.
  cardSlot.addEventListener("click", (e) => {
    if (!editor) {
      watchTile(e.target);
      return;
    }
    const t = e.target as Element;
    const part = t.closest<HTMLElement>("[data-part]")?.dataset.part;
    if (isCardPart(part)) editor.select(part);
  });
  linksSlot.addEventListener("click", (e) => {
    if (editor && !(e.target as Element).closest("a")) editor.select("links");
  });
  // Esc leaves edit mode first (before the menu takes it as Back).
  const onEsc = (e: KeyboardEvent) => {
    if (!root.isConnected) return removeEventListener("keydown", onEsc, true);
    if (e.key !== "Escape" || !editor || e.defaultPrevented || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    e.stopPropagation();
    setEditing(false);
  };
  addEventListener("keydown", onEsc, true);

  // --- tabs
  // Loadout on your own profile; Compare (you against them) on anyone else's.
  const tabs = TABS.filter(([t]) => (t === "loadout" ? p.mine : t === "compare" ? canCompare : t === "stats" ? !fresh : true));
  let tab: ProfileTab = tabs.some(([t]) => t === target.tab) ? target.tab : "overview";
  const tabBar = h("div.pf-tabs", { role: "tablist", "aria-label": "Profile sections" });
  scrollCue(tabBar, "x"); // a phone cut "Compare" to "Comp" with nothing to say the row scrolls
  const panel = h("div.pf-panel", { role: "tabpanel", id: "pf-panel", tabindex: "-1" });
  // (Knives aren't unlocks: every knife is free, except the Supporter set's.)
  const loIds = COSMETICS.filter((c) => isLoadoutCategory(c.slot) && (c.slot !== "knife" || supporterItem(c))).map((c) => c.id);

  function drawTabs(): void {
    tabBar.replaceChildren(
      ...tabs.map(([t, label]) => {
        const extra = t === "runs" ? h("small", null, p.stats.runs.toLocaleString("en-US")) : null;
        const fresh = t !== tab && t === "loadout" && news.pendingIn(loIds) > 0;
        return h(
          `button.pf-tab${t === tab ? ".on" : ""}`,
          { type: "button", role: "tab", id: `pf-tab-${t}`, "aria-controls": "pf-panel", "aria-selected": String(t === tab), tabindex: t === tab ? "0" : "-1", onclick: () => select(t) },
          label,
          extra,
          fresh ? newDot("new unlocks") : null,
        );
      }),
    );
    drawEditBtn();
  }
  tabBar.addEventListener("keydown", (e) => {
    const i = tabs.findIndex(([t]) => t === tab);
    const j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (j === null) return;
    e.preventDefault();
    select(tabs[(j + tabs.length) % tabs.length][0]);
    tabBar.querySelector<HTMLElement>(".pf-tab.on")?.focus();
  });
  news.on(drawTabs);

  // --- run rows: tier as a coloured left edge, map, time (gold when it's the world record); Watch / Race show on the
  // hovered or focused row (always on touch).
  const runRow = (run: RunCard, o: { mini?: boolean } = {}) => {
    const tags = [run.track ? trackName(run.track) : null, styleLabel(run.style), viewsLabel(run.views)].filter(Boolean).join(", ");
    const wr = run.pb && run.rank === 1;
    const t = run.tier ?? null;
    return h(
      `div.pf-run.${t ? `t${t}` : "tx"}${o.mini ? ".mini" : ""}${wr ? ".is-wr" : ""}`,
      { "data-run": run.runId, title: undefined },
      h(
        "span.pf-run-map",
        null,
        h("button.link-btn", { type: "button", onclick: () => a.play(run.map, run.style), title: `Play ${run.map} (tier ${t ?? "?"})` }, run.map),
        h("small", null, o.mini ? ago(run.date) : tags),
      ),
      h("span.pf-run-time", { title: wr ? "World record" : undefined }, formatTime(run.time)),
      h("span.pf-run-place", null, run.pb ? placeLabel(run) : h("span.dim", { title: "No longer the current PB on this board" }, "old")),
      o.mini ? null : h("span.pf-run-pts", null, run.points ? `${fmtPoints(run.points)}` : ""),
      o.mini ? null : h("span.pf-run-when", null, ago(run.date)),
      h(
        "span.pf-run-acts",
        null,
        withReplayViews(h("button.link-btn", { type: "button", onclick: () => a.watch(run, p.player.name), title: "Watch this replay" }, "Watch"), run.runId),
        o.mini ? null : h("button.link-btn", { type: "button", onclick: () => a.race(run, p.player.name), title: "Race this run as a ghost" }, "Race"),
        // Pin (yours), Copy start, Copy link, Report (ui/row-menu.ts).
        o.mini
          ? null
          : rowMenu({ runId: run.runId, map: run.map, time: run.time, player: { id: p.player.id, name: p.player.name }, style: run.style, track: run.track, rank: run.rank, players: run.players }, {
              mine: p.mine,
              extra: () => (p.mine ? [{ label: featuredIds.includes(run.runId) ? "Unpin from featured" : "Pin to featured", run: () => togglePin(run) }] : []),
            }),
      ),
    );
  };

  /** The card's automatic runs, once known (the profile's own when nothing was pinned). */
  let autoRuns: RunCard[] | null = p.featuredAuto ? p.featured : null;
  async function savePins(ids: string[]): Promise<void> {
    featuredIds = await api.saveFeatured(ids,writes);
    if(!writes.current())return;
    if (featuredIds.length) featured = featuredIds.map((x) => known.get(x)).filter((x): x is RunCard => !!x);
    else featured = autoRuns ??= (await api.profile(p.player.id)).featured;
    if(!writes.current())return;
    p.featured = featured;
    p.featuredAuto = !featuredIds.length;
    refreshMyProfile();
    drawCard();
    runs?.refresh();
  }
  async function togglePin(run: RunCard): Promise<void> {
    known.set(run.runId, run);
    try {
      await savePins(togglePinned(featuredIds, run.runId, MAX_PINS));
      whisper(featuredIds.includes(run.runId) ? "Pinned" : "Unpinned");
    } catch (e) {
      a.toast(e instanceof ApiError ? e.message : "Couldn't save");
    }
  }

  // --- overview: one flowing list, headings and hairlines, no boxes. Rank overall is on the card; per style it's one
  // line each where there is one.

  /** Next up: the maps to play next as tiles, with what's left to move up a tier beside the heading. */
  function nextUp(): HTMLElement {
    const line = h("small");
    const names = p.suggestions.map((s) => ({ name: s.map, tier: s.tier, thumbnail: null, players: null, record: null }));
    const tiles = h("div.map-tiles.pf-next-tiles", null, ...names.map((m) => mapTile(m, { players: false, onPick: () => a.play(m.name) })));
    void loadNextMaps(names.length, { cleared: p.stats.clearedMaps }).then((next) => {
      if (!next.maps.length) return;
      line.textContent = next.line ?? "";
      tiles.replaceChildren(...next.maps.map((m) => mapTile(m, { players: false, onPick: () => a.play(m.name) })));
      observeThumbs(tiles);
    });
    return h("section.pf-sec.pf-next", null, h("h3", null, "Next up", line), tiles, nextStepsList(p));
  }

  function overview(): HTMLElement {
    if (fresh) {
      return h(
        "div.pf-ov.is-fresh",
        null,
        // Your own before the first finish: where to start.
        p.mine ? (p.suggestions.length ? nextUp() : null) : h("p.pf-empty", null, `${p.player.name} hasn't finished a map yet.`),
      );
    }
    const next = p.mine && p.suggestions.length ? nextUp() : null;
    const recent = p.recentPBs.length
      ? h(
          "section.pf-sec.pf-recent",
          null,
          h("h3", null, "Recent personal bests", h("button.link-btn", { type: "button", onclick: () => select("runs") }, "All runs ›")),
          h("div.pf-rows", null, ...p.recentPBs.slice(0, 6).map((x) => runRow(x, { mini: true }))),
        )
      : null;
    const { points, gauntlets } = early;
    Object.assign(early, { points: undefined, gauntlets: undefined });
    // The year recap, while one is offered (recap.ts RECAP_WINDOW) and the player has the runs for it.
    const recapYear = recapOfferedYear(Date.now());
    const recap =
      recapYear !== null && p.stats.runs >= RECAP_MIN_RUNS
        ? h(
            "section.pf-sec.pf-recap",
            null,
            h(
              "div.pf-rows",
              null,
              h(
                "button.pf-next-row",
                { type: "button", style: "--tc:var(--amber)", onclick: () => navigate({ screen: "recap", id: p.mine ? null : p.player.id }) },
                h("span.pf-run-map", null, h("b", null, `${recapYear} recap`)),
                h("span.pf-go", null, "Open ›"),
              ),
            ),
          )
        : null;
    // Yours: what to do next, then how you're doing. Theirs: what you have in common, then their best.
    const best = bestRuns(p, a, points);
    const sections: Record<PageSection, HTMLElement | null> = { map: favouriteMap(p, (m) => a.play(m)), best, achievements: achievementsSection(p, { mine: p.mine, compact: true, open: () => select("achievements") }), recent, mapper: profileMapper(p), gauntlets: profileGauntlets(p.player.id, gauntlets), daily: profileDaily(p.player) };
    // Their order when they set one, else ours (your own page leads with what's recent).
    const order = fullOrder(p.page?.order, p.mine ? ["map", "recent", "best", "achievements", "mapper", "gauntlets", "daily"] : undefined);
    const first = p.mine ? [openChallenges(p.player.id), next] : [canCompare && verifiedPBs().length ? profileCommon(p.player, () => select("compare")) : null];
    const ov = h("div.pf-ov", null, ...first, ...order.map((s) => sections[s]), recap);
    scrollCue(ov);
    return ov;
  }

  // --- runs (virtualised)
  let runs: { el: HTMLElement; refresh: () => void } | null = null;
  let runsPbOnly = true;
  /** One style's runs (null: every style). */
  let runsStyle: string | null = null;
  function runsTab(): HTMLElement {
    const seg = h("div.pf-seg", { role: "group", "aria-label": "Which runs" });
    // The styles the player has records in, in the menu's order (Best runs' menu lists the same ones).
    const styles = STYLE_DEFS.filter((d) => p.styles.some((s) => s.scope === d.id && s.records > 0)).map((d) => d.id);
    const styleSeg = styles.length > 1 ? h("div.pf-seg", { role: "group", "aria-label": "Style" }) : null;
    const listHost = h("div.pf-runs-list");
    const drawSeg = () => {
      // The counts are every style's; with one style picked they'd be wrong, so they go.
      const n = (v: number) => (runsStyle ? null : h("small", null, ` ${v}`));
      seg.replaceChildren(
        h(`button${runsPbOnly ? ".on" : ""}`, { type: "button", "aria-pressed": String(runsPbOnly), onclick: () => switchTo(true, runsStyle) }, "Personal bests", n(p.stats.pbs)),
        h(`button${!runsPbOnly ? ".on" : ""}`, { type: "button", "aria-pressed": String(!runsPbOnly), onclick: () => switchTo(false, runsStyle) }, "All replays", n(p.stats.runs)),
      );
      styleSeg?.replaceChildren(
        ...[null, ...styles].map((s) => h(`button${s === runsStyle ? ".on" : ""}`, { type: "button", "aria-pressed": String(s === runsStyle), onclick: () => switchTo(runsPbOnly, s) }, s ? styleLabel(s) : "All styles")),
      );
    };
    let list = virtualRuns(p.player.id, runsPbOnly, runRow, runsPbOnly && !runsStyle ? early.runs : undefined, runsStyle);
    early.runs = undefined;
    const switchTo = (pb: boolean, style: string | null) => {
      if (pb === runsPbOnly && style === runsStyle) return;
      runsPbOnly = pb;
      runsStyle = style;
      list = virtualRuns(p.player.id, pb, runRow, undefined, style);
      listHost.replaceChildren(list.el);
      drawSeg();
      if (runs) runs.refresh = list.refresh;
    };
    drawSeg();
    listHost.append(list.el);
    const el = h(
      "section.pf-runs",
      null,
      h("div.pf-runs-bar", null, seg, styleSeg, h("span.pf-runs-note", null, p.mine ? "Pin up to 3 runs to your card." : `Race any run as a ghost.`)),
      listHost,
    );
    runs = { el, refresh: list.refresh };
    return el;
  }

  // --- stats: the activity numbers (yours used to be a screen of their own, /stats)
  function statsTab(): HTMLElement {
    const el = h("div.pf-ov.pf-stats", null, playerStatsSection(p.player.id, { sync: p.mine }));
    scrollCue(el);
    return el;
  }

  // --- tab switching (Overview / Runs are kept; the Loadout is rebuilt: its WebGL stage is parked when it leaves the
  // page and taken over by the next one, the thumbnails stay cached)
  const built = new Map<ProfileTab, HTMLElement>();
  let loSlot: string | null = target.slot;
  function content(t: ProfileTab): HTMLElement {
    if (t === "loadout") {
      let view: HTMLElement;
      // The stage shows the glow only on its tab (a preview you ask for, off by default).
      let glowOpen = false;
      const glow = playerGlowControls({ root: () => view, preview: () => view?.dispatchEvent(new Event("playerglowpreview")), support: true, startOff: true });
      view = loadoutView(profileModel(p, lo, news), { slot: loSlot, playerGlow: () => (glowOpen ? glow.get() : null), glow: { panel: glow.panel, onShown: (on) => (glowOpen = on) } });
      // Fetch after this tab is attached; saving is available only to an active supporter.
      glow.bind();
      loSlot = null;
      return view;
    }
    let el = built.get(t);
    if (!el) built.set(t, (el = t === "overview" ? overview() : t === "achievements" ? achievementsPanel(p) : t === "compare" ? profileCompare(me!, p.player, a.play) : t === "stats" ? statsTab() : runsTab()));
    return el;
  }
  function select(t: ProfileTab): void {
    // Edit card has the whole width (v0.0.43): any tab, Overview too, is the way back out of it.
    if (editor) setEditing(false);
    if (t === tab && panel.childElementCount) return;
    tab = t;
    a.onTab?.(t);
    panel.setAttribute("aria-labelledby", `pf-tab-${t}`);
    panel.dataset.tab = t;
    layout.dataset.tab = t;
    panel.replaceChildren(content(t));
    drawTabs();
  }

  const layout = h("div.pf-layout", { "data-mine": p.mine ? "1" : "0" }, hero, h("div.pf-main", null, panel));
  tabsHost.replaceChildren(tabBar);
  root.replaceChildren(layout);
  const first = tab;
  tab = "overview";
  panel.replaceChildren();
  select(first);
  if (target.edit && first === "overview") setEditing(true, target.edit);

  // --- keyboard / controller (ui/gamepad.ts sends arrows, Enter, Esc, Q / E): Q / E switch tabs anywhere; arrows walk
  // the hero and the panel in reading order (grids and tab strips handle their own arrows first); ↓ from the tabs
  // enters the panel, ↑ from its top returns to the tabs, → from the hero's last control reaches the tabs.
  const focusTab = () => tabBar.querySelector<HTMLElement>(".pf-tab.on")?.focus({ preventScroll: true });
  const focusables = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, select")].filter((x) => x.offsetParent !== null);
  const walk = (scope: HTMLElement, e: KeyboardEvent, onEdge: (dir: 1 | -1) => boolean) => {
    if (e.defaultPrevented || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const items = focusables(scope);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const dir = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
    const j = i + dir;
    e.preventDefault();
    if (j < 0 || j >= items.length) {
      if (!onEdge(dir)) items[Math.max(0, Math.min(items.length - 1, j))].focus();
      return;
    }
    items[j].focus();
    items[j].scrollIntoView({ block: "nearest" });
  };
  hero.addEventListener("keydown", (e) => walk(hero, e, (dir) => (dir > 0 ? (focusTab(), true) : false)));
  panel.addEventListener("keydown", (e) => walk(panel, e, (dir) => (dir < 0 ? (focusTab(), true) : false)));
  tabBar.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown") return;
    e.preventDefault();
    focusables(panel)[0]?.focus();
  });
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected) return removeEventListener("keydown", onKey);
    const t = e.target as HTMLElement;
    // (Inside the Loadout, Q / E switch its category instead: it handles them first.)
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat || t instanceof HTMLInputElement || t instanceof HTMLSelectElement) return;
    const k = e.key.toLowerCase();
    if (k !== "q" && k !== "e") return;
    // In Edit card they step through the card's parts, as they step the Loadout's slots.
    if (editor) return editor.step(k === "e" ? 1 : -1);
    const i = tabs.findIndex(([x]) => x === tab);
    select(tabs[(i + (k === "e" ? 1 : -1) + tabs.length) % tabs.length][0]);
    focusTab();
  };
  addEventListener("keydown", onKey);
  // The menu focused Back while the profile loaded; a controller user starts on the tabs instead (in the Loadout, on
  // the item you hold).
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body || active.matches(".screen-back")) {
    if (first === "loadout") requestAnimationFrame(() => focusEquipped(panel));
    else focusTab();
  }
}

// ---------------------------------------------------------------------------------------------
// Virtual run list: fixed-height rows, pages of 40 fetched as they scroll into view, skeleton rows meanwhile.

const PAGE = 40;

const runHead = () =>
  h("div.pf-run.pf-run-head", { "aria-hidden": "true" }, h("span", null, "Map"), h("span.pf-run-time", null, "Time"), h("span.pf-run-place", null, "Place"), h("span.pf-run-pts", null, "Points"), h("span.pf-run-when", null, "When"), h("span"));

/** `first`: page 0, already asked (earlyReads). */
function virtualRuns(id: string, pbOnly: boolean, row: (r: RunCard) => HTMLElement, first?: Promise<{ total: number; runs: RunCard[] }>, style: string | null = null): { el: HTMLElement; refresh: () => void } {
  const pages = new Map<number, RunCard[] | null>();
  const cache = new Map<number, HTMLElement>();
  let total = -1;
  let failed = false;
  const space = h("div.pf-vspace");
  // The column head sits inside the scroller (sticky) so its columns line up with the rows despite the scrollbar.
  const scroller = h("div.pf-vlist", { tabindex: "-1" }, runHead(), space);
  const rowH = () => parseFloat(getComputedStyle(scroller).getPropertyValue("--row-n")) * parseFloat(getComputedStyle(document.documentElement).fontSize) || 36;

  function load(pg: number): void {
    if (pages.has(pg)) return;
    pages.set(pg, null);
    const read = pg === 0 && first ? first : api.playerRuns(id, { offset: pg * PAGE, limit: PAGE, pbOnly, style });
    first = undefined;
    read.then(
      (res) => {
        pages.set(pg, res.runs);
        total = res.total;
        paint();
      },
      () => {
        pages.delete(pg);
        failed = true;
        paint();
      },
    );
  }

  let queued = false;
  function paint(): void {
    queued = false;
    if (total === 0 || (failed && total < 0)) {
      scroller.replaceChildren(h("p.pf-empty", null, failed ? "Couldn't load runs." : style ? `No ${pbOnly ? "personal bests" : "verified runs"} in ${styleLabel(style)} yet.` : pbOnly ? "No personal bests yet." : "No verified runs yet."));
      return;
    }
    const H = rowH();
    const n = total < 0 ? 8 : total;
    space.style.height = `${n * H}px`;
    const top = scroller.scrollTop;
    const first = Math.max(0, Math.floor(top / H) - 4);
    const last = Math.min(n, Math.ceil((top + (scroller.clientHeight || 400)) / H) + 4);
    if (total < 0) load(0);
    else for (let pg = Math.floor(first / PAGE); pg <= Math.floor((last - 1) / PAGE); pg++) load(pg);
    const rows: HTMLElement[] = [];
    for (let i = first; i < last; i++) {
      let el = cache.get(i);
      if (!el) {
        const run = pages.get(Math.floor(i / PAGE))?.[i % PAGE];
        el = run ? row(run) : h("div.pf-run.pf-sk-run", { "aria-hidden": "true" }, h("span.sk"), h("span.sk"), h("span.sk"));
        if (run) cache.set(i, el);
      }
      el.style.top = `${i * H}px`;
      rows.push(el);
    }
    // Keep a focused row in the DOM even when it scrolls out of the window (keyboard users don't lose their place).
    const focused = document.activeElement?.closest(".pf-run") as HTMLElement | null;
    if (focused && space.contains(focused) && !rows.includes(focused)) rows.push(focused);
    space.replaceChildren(...rows);
  }
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  };
  scroller.addEventListener("scroll", schedule, { passive: true });
  new ResizeObserver(() => {
    cache.forEach((el, i) => (el.style.top = `${i * rowH()}px`));
    schedule();
  }).observe(scroller);
  paint();
  return {
    el: scroller,
    refresh: () => {
      cache.clear();
      paint();
    },
  };
}
