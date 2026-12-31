// You, on a phone: your name and account, the times you have set on Mobile, the goals for playing on a phone, and the ways to everything the phone menus
// leave as it is (your full profile, the Loadout, Friends and the bell, the Daily, Gauntlets, the servers, Stats,
// Support). Times and goals scroll in their own box; the places sit beside them (held sideways) or under them, two a line.

import { SET_ACHIEVEMENTS } from "../achievement-set";
import { api, type User } from "../api";
import { openFeedback } from "../feedback/state";
import { inboxUnread, onInboxUnread, openInbox } from "../inbox/state";
import { getPB, onPBChange, placeOf, verifiedPBs } from "../pb";
import { formatTime } from "../timer";
import { onFriends, openBell, openFriends, unreadMessages, unreadNotes } from "../social/state";
import { myMedal, myRecord } from "../map-medals";
import { PHONE_STYLE } from "../touch/mode";
import { medalMark } from "../ui/medal";
import { TUTORIAL_MAP, tutorialEnabled } from "../tutorial/entry";
import { localName } from "../ui/account";
import { accountAvatar, me, myProfile, onAccountChange, openAccount } from "../ui/account-state";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { placeText } from "../ui/your-place";
import type { PhoneHost } from "./host";
import { watchButton } from "./watch";
import { timedMaps } from "./logic";

/** Your best time on each map in the phone's style: this phone's and the account's, the latest first. */
function myTimes(): { map: string; time: number; date: number; place: string; runId: string | null }[] {
  let keys: string[] = [];
  try {
    keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "");
  } catch {
    /* storage blocked: the account's times */
  }
  const verified = verifiedPBs().filter((pb) => pb.style === PHONE_STYLE && !pb.track);
  const names = new Set([...timedMaps(keys, PHONE_STYLE), ...verified.map((pb) => pb.map)]);
  return [...names]
    .flatMap((map) => {
      const pb = getPB(map, PHONE_STYLE);
      const at = placeOf(map, PHONE_STYLE);
      // The run on the board when this best is the verified one; else the replay this phone kept.
      const run = pb ? (verified.find((v) => v.map === map && Math.abs(v.time - pb.time) < 0.0005)?.runId ?? null) : null;
      return pb ? [{ map, time: pb.time, date: pb.date, place: at ? placeText(at.rank, at.players) : "", runId: run }] : [];
    })
    .sort((a, b) => b.date - a.date);
}

function identity(): HTMLElement {
  const root = h("section.ph-you-id");
  const paint = (u: User | null) => {
    const name = u?.name ?? localName();
    const guest = !u || u.provider === "guest";
    const sub = h("span.ph-you-sub", null, guest ? "Guest" : "");
    if (api.available())
      void myProfile().then((p) => p && sub.replaceChildren(`Level ${p.level.level}`, h("span", { style: `color:${p.rank.group.color}` }, p.rank.group.name)), () => {});
    root.replaceChildren(
      accountAvatar({ id: u?.id ?? null, name, avatarUrl: u?.avatarUrl ?? null }, 48),
      h("div.ph-you-name", null, h("b", null, name), sub),
      h(
        "div.ph-you-acts",
        null,
        guest && api.available() ? h("button.ph-btn.ph-btn-main", { type: "button", onclick: () => openAccount("save") }, "Sign in") : null,
        h("button.ph-btn", { type: "button", onclick: () => openAccount("name") }, guest ? "Change name" : "Account"),
      ),
    );
  };
  paint(null);
  const load = () => void me().then(paint, () => {});
  load();
  onAccountChange(root, load);
  return root;
}

/** The achievements for playing on a phone (achievement-set.ts group "phone"): done, or how far along. */
function goals(list: HTMLElement, count: HTMLElement, current: () => boolean): void {
  const all = SET_ACHIEVEMENTS.filter((a) => a.group === "phone");
  const paint = (p: { achievements: { id: string }[]; progress: Record<string, [number, number]> | null } | null) => {
    if (!current()) return;
    const got = new Set(p?.achievements.map((x) => x.id));
    count.textContent = `${all.filter((a) => got.has(a.id)).length} of ${all.length}`;
    list.replaceChildren(
      ...all.map((a) => {
        const [n, of] = p?.progress?.[a.id] ?? [0, 0];
        const done = got.has(a.id);
        return h(`div.ph-row.ph-goal${done ? ".done" : ""}`, null, h("span", null, h("b", null, a.name), h("small", null, a.desc)), h("span.ph-goal-n", null, done ? "Done" : of > 1 ? `${n} of ${of}` : ""));
      }),
    );
  };
  paint(null);
  if (api.available()) void myProfile().then((p) => p && paint(p), () => {});
}

/** Your times and the phone goals, two words over one box. */
function times(host: PhoneHost): HTMLElement {
  const count = h("span.ph-board-count");
  const list = h("div.ph-you-list", { id: "ph-you-list", role: "tabpanel" });
  let view: "times" | "goals" = "times";
  const tab = (v: typeof view, text: string) => h("button", { type: "button", role: "tab", id: `ph-you-${v}`, "data-view": v, "aria-controls": "ph-you-list", onclick: () => ((view = v), paint()) }, text);
  const words = h("div.ph-words", { role: "tablist", "aria-label": "You" }, tab("times", "Your times"), tab("goals", "Goals"));
  const root = h("section.ph-you-times", null, h("header.ph-you-tabs", null, words, count), list);
  const paint = () => {
    for (const b of words.querySelectorAll<HTMLElement>("button")) {
      b.classList.toggle("on", b.dataset.view === view);
      b.setAttribute("aria-selected", String(b.dataset.view === view));
    }
    list.setAttribute("aria-labelledby", `ph-you-${view}`);
    if (view === "goals") return goals(list, count, () => view === "goals");
    const rows = myTimes();
    count.textContent = rows.length ? `${rows.length} ${rows.length === 1 ? "map" : "maps"}` : "";
    list.replaceChildren(
      ...(rows.length
        ? rows.map((r) =>
            h(
              "div.ph-run",
              null,
              h("button.ph-row", { type: "button", onclick: () => host.setTab("maps", r.map) }, h("b", null, r.map), h("span.ph-row-sub", null, r.place), h("span.ph-time", null, medalMark(myMedal(r.map, PHONE_STYLE), { crown: myRecord(r.map, PHONE_STYLE) }), formatTime(r.time))),
              watchButton("your", r.runId ? { runId: r.runId, name: `Your best on ${r.map}` } : { pb: { map: r.map, style: PHONE_STYLE, track: 0 } }, r.map),
            ),
          )
        : [h("div.ph-state", null, h("b", null, "No times yet."))]),
    );
  };
  paint();
  onPBChange(root, paint);
  return root;
}

function places(host: PhoneHost): HTMLElement {
  const row = (label: string, fn: () => void, count?: HTMLElement) => h("button.ph-row.ph-link", { type: "button", onclick: fn }, h("b", null, label), count ?? null, icon("chevronRight", { size: "1rem" }));
  const online = api.available();
  // Friends and the bell are the dock's (social/dock.ts), which the phone menus hide: their unread counts show here.
  const msgs = h("span.ph-count");
  const notes = h("span.ph-count");
  const counts = () => {
    msgs.textContent = unreadMessages() ? String(unreadMessages()) : "";
    notes.textContent = unreadNotes() ? String(unreadNotes()) : "";
  };
  counts();
  const off = onFriends(() => (msgs.isConnected ? counts() : off()));
  // Hearts on your runs, challenges, answers to feedback.
  const mail = h("span.ph-count");
  const mailed = (n: number) => void (mail.textContent = n > 99 ? "99+" : n ? String(n) : "");
  mailed(inboxUnread());
  if (online) {
    const gone = onInboxUnread((n) => (mail.isConnected ? mailed(n) : gone()));
  }
  return h(
    "nav.ph-you-links",
    { "aria-label": "More" },
    online ? row("Full profile", () => void me().then((u) => (u ? host.profile(u.id) : host.loadout()), () => host.loadout())) : null,
    row("Loadout", () => host.loadout()),
    online ? row("Friends", () => openFriends(), msgs) : null,
    online ? row("Notifications", () => openBell(), notes) : null,
    online ? row("Inbox", () => openInbox(), mail) : null,
    online ? row("Gauntlets", () => host.open("gauntlets")) : null,
    tutorialEnabled() ? row("Tutorial", () => host.pick(TUTORIAL_MAP)) : null,
    row("Game stats", () => host.open("stats")),
    row("Support", () => host.open("support")),
    online ? row("Feedback", () => openFeedback()) : null,
  );
}

export function youPane(host: PhoneHost): HTMLElement {
  return h("div.ph-you", null, identity(), times(host), places(host));
}
