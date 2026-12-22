// The loading screen: the website's own (menu.ts loadingScreen), same markup and classes, so its style.css draws it. The
// map's picture behind, its name and tier, one line for what the host is doing, and a thin progress line along the bottom
// edge. What's different: the host does the loading and reports it (state.loadProgress), a load can be cancelled (Esc),
// and a failed one can be tried again.
import { hopLoader } from "../../web/src/brand/motion";
import { mascot } from "../../web/src/notify";
import { clampTier, tierLabel, tierName } from "../../web/src/tiers";
import { wordmark } from "../../web/src/ui/brand";
import { h } from "../../web/src/ui/dom";
import { fetchMapIndex, mapTier, onlineMaps } from "../../web/src/ui/maps";
import { mapArt, mapImages } from "../../web/src/ui/thumbs";
import { uiSound } from "./audio";
import { send, state } from "./bridge";
import "./loading-panel.css";

interface LoadingView {
  root: HTMLElement;
  /** The map it is dressed for; "" while the host hasn't named one. */
  map: string;
  title: HTMLElement;
  sub: HTMLElement;
  art: HTMLElement;
  stage: HTMLElement;
  detail: HTMLElement;
  offline: HTMLElement;
  bar: HTMLElement;
  fill: HTMLElement;
  dot: HTMLElement;
}

let view: LoadingView | null = null,
  failure: HTMLElement | null = null,
  wasLoading = false,
  failed = false,
  lastFailure = "";

const MB = 1048576;
const bytes = (n: number) => (n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
const cancel = () => send({ type: "mapLoad", action: "cancel" });
const retry = () => send({ type: "mapLoad", action: "retry" });
const fullMotion = () =>
  !matchMedia("(prefers-reduced-motion: reduce)").matches && !document.body.classList.contains("potato");

const TIPS = [
  "The scroll wheel jumps too. Rebind it in Settings → Keys.",
  "The speedometer turns green while you gain speed. Smooth, synced strafes beat a fast mouse.",
  "Your PB ghost races you on every attempt. Add the WR or any leaderboard run in Settings → Ghosts & players.",
  "Type !cp for the checkpoint menu. A teleport or noclip makes the run practice until you restart.",
  "Sensitivity uses CS:S units, so your config value works as is.",
];

function loadingScreen(): LoadingView {
  const title = h("h2.load-name", null, "");
  const art = h("div.load-art");
  const sub = h("div.load-sub");
  const stage = h("span.load-stage", { role: "status", "aria-live": "polite" }, "Starting…");
  const detail = h("span.load-detail");
  const offline = h("p.native-load-offline", { hidden: true }, "You're offline. This is the last downloaded version.");
  const fill = h("div.load-fill");
  const dot = h("i.load-dot", { "aria-hidden": "true" });
  const range = { "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "0" };
  const bar = h("div.load-bar", { role: "progressbar", ...range, "aria-label": "Loading map" }, fill);
  const root = h(
    "section.loading.native-loading",
    { "aria-label": "Map loading" },
    h("div.load-plate", { "aria-hidden": "true" }, h("div.load-plate-in", null, art, h("div.load-shade"))),
    h(
      "div.load-text",
      null,
      hopLoader(),
      sub,
      title,
      h("div.load-row", null, stage, detail),
      offline,
      h("button.btn.btn-sm.native-load-cancel", { type: "button", onclick: cancel }, "Cancel"),
    ),
    h("p.load-tip", null, TIPS[Math.floor(Math.random() * TIPS.length)]),
    bar,
    dot,
  );
  return { root, map: "", title, sub, art, stage, detail, offline, bar, fill, dot };
}

/** The map's picture, author and tier: at once when the menu already has them, else as they come. */
function dress(v: LoadingView, map: string): void {
  v.map = map;
  v.title.textContent = map || "Loading map";
  v.sub.replaceChildren();
  if (!map) return;
  const here = () => view === v && v.map === map;
  const known = mapImages(map);
  const show = (url: string | null) => {
    const art = mapArt(map, url, { eager: true, className: "load-art" });
    v.art.replaceWith(art);
    v.art = art;
  };
  if (known) {
    show(null);
    // The tile's picture is in the cache: it holds the plate until the big one is in.
    if (known.thumbnail && known.hero && known.thumbnail !== known.hero)
      v.art.insertBefore(
        h("img.load-card", { src: known.thumbnail, alt: "", decoding: "async" }),
        v.art.querySelector("img.full"),
      );
  }
  void Promise.all([fetchMapIndex(), onlineMaps()]).then(([maps, online]) => {
    const entry = maps.find((m) => m.name === map);
    if (!entry || !here()) return;
    if (!known) show(online?.get(map)?.thumbnailUrl ?? entry.thumbnail ?? null);
    if (entry.author) v.sub.append(h("span.load-author", null, `by ${entry.author}`));
  });
  void mapTier(map).then((tier) => {
    if (!here()) return;
    const t = clampTier(tier);
    const text = t ? `${tierLabel(t)} ${tierName(t)}` : "Unrated";
    v.sub.prepend(h(`span.load-tier.hud-tier${t ? `.t${t}` : ""}`, null, text));
  });
  // The name's landing (style.css .load-name), quietly.
  if (fullMotion()) window.setTimeout(() => here() && uiSound("map_open"), 640);
}

function paintProgress(v: LoadingView): void {
  const p = state.loadProgress;
  const said = p?.message || (typeof state.loading === "string" ? state.loading : "");
  v.stage.textContent = said || "Starting…";
  const files = p && p.filesTotal > 0 ? `${p.filesDone} of ${p.filesTotal} files` : "";
  const size = p && p.total > 0 ? `${bytes(p.received)} of ${bytes(p.total)}` : "";
  v.detail.textContent = size || files;
  v.offline.hidden = !p?.offline;
  const part = p && p.total > 0 ? Math.min(1, p.received / p.total) : null;
  v.bar.classList.toggle("indeterminate", part === null);
  v.dot.classList.toggle("off", part === null);
  if (part === null) return;
  v.fill.style.transform = `scaleX(${part})`;
  v.dot.style.transform = `translateX(calc(${part} * (100vw - 100%)))`;
  v.bar.setAttribute("aria-valuenow", String(Math.round(part * 100)));
}

/** The website's error screen (menu.ts showError), over the menu the load was started from. */
function failureScreen(): HTMLElement {
  const bunny = mascot("sad", { size: "7rem" });
  const el = h(
    "section.native-loading.native-load-failed",
    { "aria-label": "Map loading" },
    h(
      "div.error-screen",
      { role: "alert" },
      wordmark("sm"),
      h("div.error-floor", null, bunny.el),
      h("h2", null, "Map could not load"),
      h("p", null, state.error || "The download was interrupted."),
      h(
        "div.btn-row",
        null,
        h("button.btn.primary", { type: "button", onclick: retry }, "Retry"),
        h("button.btn", { type: "button", onclick: dismiss }, "Back"),
      ),
    ),
  );
  window.setTimeout(() => bunny.react("jolt"), 260);
  return el;
}

function dismiss(): void {
  failed = false;
  paintLoading();
}

/** Follows the host's load: the screen stays the same element while its progress changes, so nothing starts over. */
export function paintLoading(): void {
  const loading = !!state.loading,
    p = state.loadProgress;
  const failing = !loading && state.error && p?.stage === "error" ? `${p.map}:${p.message}` : "";
  if (failing && failing !== lastFailure) failed = true;
  lastFailure = failing;
  if (wasLoading && !loading) failed = !!state.error;
  wasLoading = loading;
  if (!loading && !state.error) failed = false;

  if (failure && (loading || !failed)) {
    failure.remove();
    failure = null;
  }
  if (!loading) {
    view?.root.remove();
    view = null;
    if (failed && !failure) {
      failure = failureScreen();
      document.body.append(failure);
      uiSound("ui_error");
      failure.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    }
    return;
  }
  if (!view) {
    view = loadingScreen();
    document.body.append(view.root);
    dress(view, p?.map ?? "");
  } else if (p?.map && p.map !== view.map) dress(view, p.map);
  paintProgress(view);
}

/** Esc (and a gamepad's back) on the loading screen: cancels the load, or closes the failure. */
addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape" || event.repeat || (!view && !failure)) return;
    event.preventDefault();
    event.stopPropagation();
    if (view) cancel();
    else dismiss();
  },
  true,
);
