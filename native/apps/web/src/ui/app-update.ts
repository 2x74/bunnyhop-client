// "Desktop app 0.2.7 is out" on the home screen, inside the desktop app only, for a version that can't update itself
// (0.2.3 to 0.2.6 only had a system notification, which Windows holds back over a fullscreen game). One quiet line with
// a download link; the X hides it until the next version. Later apps look after their own updates
// (client-bridge.ts selfUpdates): the site asks nothing there and the same line shows only what the app reports, so
// nobody is told twice. Home is never up during play.
//
// The version comes from the user agent (client-identity.ts), the latest from GET /download/desktop/info, asked once per
// app session. The link is a plain one to /download/desktop: the app hands the installer it leads to to the player's
// own browser, as it does with every page that isn't the game's, and the game stays where it is.

import { API_URL } from "../api";
import { nativeClient, type BunnyhopClient, type ClientUpdate } from "../client-bridge";
import { classifyClient } from "../client-identity";
import { saveItem } from "../storage-guard";
import { compareVersions } from "../version";
import { h } from "./dom";
import { icon } from "./icons";
import { desktopDownloadUrl } from "./desktop-link";

const DISMISSED = "bunnyhop:app-update-dismissed";
const LATEST = "bunnyhop:app-latest";
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

/** This app's version when the site should look for a newer one; null in a browser and in an app that updates itself. */
export function appToUpdate(native: BunnyhopClient | null, ua: string): string | null {
  if (!native || native.selfUpdates === true) return null;
  const c = classifyClient(ua);
  return c.kind === "desktop" ? c.version : null;
}

/** Whether to say `latest` is out to a player on `own` who last hid the line for `dismissed`. */
export function updateDue(own: string, latest: string | null, dismissed: string | null): boolean {
  if (!latest || !VERSION.test(latest) || latest === dismissed) return false;
  return compareVersions(latest, own.split(/[-+]/)[0]) > 0;
}

let asked: Promise<string | null> | null = null;
/** The latest app version; one request per app session, whatever it answers. */
export function latestApp(store: Pick<Storage, "getItem" | "setItem"> = sessionStorage, get: (url: string) => Promise<Response> = fetch): Promise<string | null> {
  return (asked ??= (async () => {
    try {
      const known = store.getItem(LATEST);
      if (known !== null) return known || null;
      store.setItem(LATEST, "");
      const j = (await (await get(`${API_URL}/download/desktop/info`)).json()) as { version?: unknown };
      const v = typeof j.version === "string" && VERSION.test(j.version) ? j.version : null;
      store.setItem(LATEST, v ?? "");
      return v;
    } catch {
      return null;
    }
  })());
}

/** What to say about an update the app reported: nothing while it is still working, or once hidden for that version. */
export function reportedUpdate(u: ClientUpdate, dismissed: string | null): { text: string; action: string; restart: boolean } | null {
  if (!VERSION.test(u.version) || u.version === dismissed) return null;
  if (u.state === "ready") return { text: `Desktop app ${u.version} is ready.`, action: "Restart to update", restart: true };
  if (u.state === "available" || u.state === "saved") return { text: `Desktop app ${u.version} is out.`, action: "Update", restart: false };
  return null;
}

/** The line in an app that looks after its own updates. */
function reportedLine(native: BunnyhopClient): HTMLElement | null {
  if (!native.onUpdate) return null;
  const el = h("p.home-app-update");
  el.hidden = true;
  native.onUpdate((u) => {
    const say = reportedUpdate(u, localStorage.getItem(DISMISSED));
    el.hidden = !say;
    if (!say) return;
    const act = () => void (say.restart ? native.installUpdate?.() : native.openSettings?.());
    el.replaceChildren(h("span", null, say.text), h("button.home-app-get", { type: "button", onclick: act }, say.action), hideButton(el, u.version));
  });
  return el;
}

function hideButton(line: HTMLElement, version: string): HTMLElement {
  const hide = () => {
    saveItem(DISMISSED, version);
    line.hidden = true;
  };
  return h("button.home-app-x", { type: "button", "aria-label": "Hide until the next version", title: "Hide until the next version", onclick: hide }, icon("close", { size: "0.95rem" }));
}

/** The home screen's line; null where it can't apply. Hidden until there is something to say. */
export function appUpdateLine(): HTMLElement | null {
  const native = nativeClient();
  if (native?.selfUpdates === true) return reportedLine(native);
  const own = API_URL ? appToUpdate(native, navigator.userAgent) : null;
  if (!own) return null;
  const el = h("p.home-app-update");
  el.hidden = true;
  void latestApp().then((latest) => {
    if (!latest || !updateDue(own, latest, localStorage.getItem(DISMISSED))) return;
    el.append(
      h("span", null, `Desktop app ${latest} is out. You have ${own}.`),
      h("a.home-app-get", { href: desktopDownloadUrl(), rel: "noopener" }, "Download"),
      hideButton(el, latest),
    );
    el.hidden = false;
  });
  return el;
}
