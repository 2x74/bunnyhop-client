// The year recap screen (menu screen "recap"; /recap is yours, /recap/<player> a share link; the numbers: apps/api
// src/recap.ts, the dates and words: ../recap.ts). The top is the card laid out for the screen: the map they ran most
// behind, their avatar and name, the year, six numbers and the season, a bar per day. Under it the rest as plain rows,
// and the card itself with Copy link and Download image. Under the floor of finished runs it says how far there is to go.

import { appLocation } from "../platform/navigation";
import { publicOrigin } from "../platform/env";
import "./stats-screen.css";
import "./recap.css";
import { api, type RecapView } from "../api";
import { DAY_MS, recapDate, recapHeadFacts, recapMoreFacts, recapPath, recapSeason, recapSeasonLine, recapSince, recapTint, seasonMonths, type Recap, type RecapFact } from "../recap";
import { clampTier } from "../tiers";
import { me } from "./account-state";
import { avatarEl } from "./card";
import { h } from "./dom";
import { loadFailed } from "./load-failed";
import { nameAttrs, nameMarks } from "./marks";
import { navigate } from "./nav";
import { shareWithToast } from "./share";
import { mapArt } from "./thumbs";
import { toast } from "../notify";

let ownsUrl = false;
function syncUrl(path: string): void {
  if (appLocation().searchParams.has("map")) return;
  history.replaceState(history.state, "", path);
  ownsUrl = true;
}
/** Leaving the recap screen: the address goes back to the home screen's (menu.ts render). */
export function leaveRecapUrl(): void {
  if (!ownsUrl) return;
  ownsUrl = false;
  if (/^\/recap(\/|$)/.test(appLocation().pathname)) history.replaceState(history.state, "", "/");
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const tierStyle = (tier: number | undefined) => (tier && clampTier(tier) ? `color:var(--tier-${clampTier(tier)})` : undefined);
const openMap = (map: string) => navigate({ screen: "maps", focus: map });

/** The season: a bar per day (hover: the day and its runs), a tick on the days without one, the months under it. */
function strip(r: Recap): HTMLElement {
  const season = recapSeason(r.year);
  const peak = Math.max(1, ...r.activity);
  const day = (i: number) => recapDate(new Date(season.start + i * DAY_MS).toISOString().slice(0, 10));
  const bars = Array.from({ length: season.days }, (_, i) => {
    const n = r.activity[i] ?? 0;
    if (i >= r.daysSoFar) return h("span.later");
    return h("span", { class: n ? "" : "zero", style: n ? `--v:${Math.sqrt(n / peak).toFixed(3)}` : undefined, title: `${day(i)}: ${plural(n, "run")}` });
  });
  const months = seasonMonths(season).map((m) => h("span", { style: `left:${((m.at / season.days) * 100).toFixed(2)}%` }, m.label));
  return h(
    "figure.rc-strip",
    null,
    h("div.rc-bars", { role: "img", "aria-label": `${plural(r.runs, "run")} on ${plural(r.daysPlayed, "day")}, busiest ${recapDate(r.busiest.date)} with ${plural(r.busiest.runs, "run")}` }, ...bars),
    h("figcaption.rc-months", { "aria-hidden": "true" }, ...months),
  );
}

function hero(v: RecapView, r: Recap): HTMLElement {
  const p = v.player;
  const season = recapSeasonLine(r);
  const art = r.topMap ? mapArt(r.topMap.map, null, { eager: true, className: "rc-art", size: "hero" }) : null;
  const facts = recapHeadFacts(r);
  return h(
    "section.rc-hero",
    { style: `--rc-tint:${recapTint(v.colour)}` },
    art,
    h(
      "div.rc-hero-body",
      null,
      h(
        "button.rc-who",
        { type: "button", title: "Open profile", onclick: () => navigate({ screen: "profile", id: p.id }) },
        avatarEl(p, "rc-avatar"),
        h("span.rc-who-text", null, h("span.rc-name", null, h("span", nameAttrs(p), p.name), nameMarks(p)), h("span.rc-since", null, `Level ${r.level}, ${recapSince(r)}`)),
      ),
      h("div.rc-year", null, h("b", null, String(r.year)), h("span", null, season ? h("strong", null, season) : null, h("small", null, season ? "of bunnyhop.lol" : "on bunnyhop.lol"))),
      h(
        "dl.rc-facts",
        null,
        ...facts.map((f) => h("div", null, h("dd", { style: tierStyle(f.tier) }, f.value), h("dt", null, f.label))),
      ),
      strip(r),
    ),
    r.topMap
      ? h(
          "button.rc-map",
          { type: "button", title: `Open ${r.topMap.map}`, onclick: () => openMap(r.topMap!.map) },
          h("b", null, r.topMap.map),
          h("span", null, `most run, ${plural(r.topMap.runs, "run")}`),
        )
      : null,
  );
}

/** One line of the list: what it is, the number, and the quiet detail (a map opens its page). */
function row(f: RecapFact): HTMLElement {
  const inner = [h("span.st-row-main", null, f.label), f.note ? h("span.st-row-dim", null, f.note) : null, h("b.rc-row-value", { style: tierStyle(f.tier) }, f.value)];
  return f.map ? h("button.st-row.st-link.rc-row", { type: "button", title: `Open ${f.map}`, onclick: () => openMap(f.map!) }, ...inner) : h("div.st-row.rc-row", null, ...inner);
}

/** The card as it is shared, with the two things to do with it. */
function shareBlock(v: RecapView): HTMLElement {
  const url = publicOrigin() + recapPath(v.player.id);
  const picture = h("div.rc-card", { "aria-busy": "true" });
  let image: Promise<Blob | null> | null = null;
  const read = () => (image ??= api.recapImage(v.player.id).catch(() => null));
  void read().then((blob) => {
    picture.removeAttribute("aria-busy");
    if (!blob || !picture.isConnected) return void picture.classList.add("none");
    const src = URL.createObjectURL(blob);
    const img = h("img", { src, alt: `${v.player.name}'s ${v.year} recap card`, width: 1200, height: 630, decoding: "async" });
    // The picture keeps its pixels once decoded: the blob URL is let go then (each open made a ~100 kB one).
    const free = () => URL.revokeObjectURL(src);
    img.addEventListener("load", free, { once: true });
    img.addEventListener("error", free, { once: true });
    picture.append(img);
  });
  const download = h("button.btn", { type: "button" }, "Download image");
  download.addEventListener("click", () => {
    download.disabled = true;
    void read()
      .then((blob) => {
        if (!blob) return toast("The image couldn't be made right now. Try again in a minute.", { tone: "info" });
        const a = h("a", { href: URL.createObjectURL(blob), download: `bunnyhop-${v.year}-${v.player.name.replace(/[^\w-]+/g, "_") || "recap"}.jpg` });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
      })
      .finally(() => {
        download.disabled = false;
        // A failed read is asked again next time.
        void image?.then((b) => b || (image = null));
      });
  });
  const copy = h("button.btn.primary", { type: "button" }, "Copy link");
  copy.addEventListener("click", () => void shareWithToast({ url, title: `${v.player.name}'s ${v.year} recap · bunnyhop.lol` }, "Link copied", copy));
  return h("section.rc-share", null, h("h3.st-h", null, v.mine ? "Your card" : "The card"), picture, h("div.rc-actions", null, copy, download));
}

/** Under the floor (or nothing of theirs to see): who it is and how a recap starts. */
function none(v: RecapView): HTMLElement {
  const left = Math.max(0, v.need - v.runs);
  return h(
    "div.rc-none",
    null,
    h("div.st-who-name", nameAttrs(v.player), v.player.name),
    h("p.rc-none-line", null, `No ${v.year} recap yet. It starts at ${plural(v.need, "finished run")}.`),
    v.mine ? h("p.rc-none-line.dim", null, v.runs ? `You have ${v.runs.toLocaleString("en-US")}, so ${left === 1 ? "one more does it" : `${left} more do it`}.` : "Finish a map and you are on your way.") : null,
    h(
      "div.rc-actions",
      null,
      v.mine ? h("button.btn.primary", { type: "button", onclick: () => navigate({ screen: "maps" }) }, "Play") : null,
      h("button.btn", { type: "button", onclick: () => navigate({ screen: "profile", id: v.player.id }) }, "Open profile"),
    ),
  );
}

const skeleton = () => h("div.rc-skeleton", { "aria-hidden": "true" }, h("span.sk.rc-sk-hero"), h("span.sk.rc-sk-rows"));

/**
 * The recap of player `id`, or your own (null). `title` hears whose it is once it has loaded (the screen's heading).
 */
export function recapScreen(id: string | null, o: { title?: (t: string) => void } = {}): HTMLElement {
  syncUrl(id ? recapPath(id) : "/recap");
  const root = h("div.rc", { "aria-busy": "true" }, skeleton());
  if (!api.available()) {
    root.removeAttribute("aria-busy");
    root.replaceChildren(h("div.rb-state.offline", null, h("strong", null, "The recap is offline"), h("span", null, "The server can't be reached right now.")));
    return root;
  }
  const load = () => {
    root.setAttribute("aria-busy", "true");
    root.replaceChildren(skeleton());
    const who = id ? Promise.resolve(id) : me().then((u) => u?.id ?? null);
    void who
      .then((player) => (player ? api.playerRecap(player) : null))
      .then(
        (v) => {
          if (!root.isConnected && root.parentNode) return;
          root.removeAttribute("aria-busy");
          if (!v) return void root.replaceChildren(h("div.rb-state.empty", null, h("strong", null, "Nothing to recap yet"), h("span", null, "Play a map and come back.")));
          o.title?.(v.mine ? `Your ${v.year} recap` : `${v.year} recap`);
          if (!v.recap) return void root.replaceChildren(none(v));
          root.replaceChildren(hero(v, v.recap), h("div.rc-below", null, h("section.rc-more", null, h("h3.st-h", null, "The rest of it"), h("div.st-rows", null, ...recapMoreFacts(v.recap).map(row))), shareBlock(v)));
        },
        (e) => {
          root.removeAttribute("aria-busy");
          root.replaceChildren(loadFailed("the recap", load, e));
        },
      );
  };
  load();
  return root;
}
