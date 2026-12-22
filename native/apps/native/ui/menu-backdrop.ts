// The map behind the native menus, layered like the web's (style.css #game + #overlay): the scene first, the
// overlay's scrim over it. The web draws the background map live (attract.ts); natively the host does, behind the
// transparent menu view, and this file only asks for it and follows what the host reports:
//
//   UI → host   {type:"menuBackdrop", map}    home screen with no map loaded: the map backgroundPick() chose
//                                              (featured.ts), or null to release it.
//               {..., replay:{runId, replayBase64}}   with your PB's replay on that map (featured.ts pbReplay): the host
//                                              runs it as the web's PB ghost does (attract.ts), else its tour.
//   host → UI   bunnyhopNativeBackdrop(source, map)
//               "native"            the live scene is on screen behind the view (html[data-native-backdrop=scene])
//               "data:image/png…"   a still of it, shown in #native-backdrop (html[data-native-backdrop=static])
//               "cut"               the tour cuts: fade through black until the next "native"
//               "none"              no scene (loading failed, released): the map's own picture again
//
// Until the host has a scene (and whenever it has none), #native-backdrop shows the same map's 1280×720 render from
// bunnyhop.lol, so the menu never stands on a blank background.

import { mapArt } from "../../web/src/ui/thumbs";
import { send, state } from "./bridge";
import { base64Bytes } from "./base64";

const MAP_ID = /^[a-zA-Z0-9_.-]{1,128}$/;
const MAX_PNG = 2_000_000;

let requested: string | null = null;
/** Your PB replay on the requested map (backgroundPick), sent with it. */
let requestedReplay: { runId: string; bytes: Uint8Array } | null = null;
let sent: string | null | undefined;
const MAX_REPLAY = 16 << 20;
const key = (map: string | null) => `${map ?? ""}|${requestedReplay?.runId ?? ""}`;
let artMap: string | null = null;
let source: "scene" | "static" | null = null;
/** The host has no scene for this map (it failed to load): its picture stays. */
let failed: string | null = null;
const listeners = new Set<() => void>();

/** The map the host has on screen at home, and the one it is still making ready. */
export function backdropStatus(): { shown: string | null; loading: string | null } {
  if (state.map || requested === null) return { shown: null, loading: null };
  if (source) return { shown: requested, loading: null };
  return failed === requested ? { shown: null, loading: null } : { shown: null, loading: requested };
}

export function onBackdropChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function report(): void {
  for (const listener of listeners) listener();
}

let layer: HTMLElement | null = null;

declare global {
  interface Window {
    bunnyhopNativeBackdrop?: (source: string, map?: string) => void;
  }
}

function root(): HTMLElement {
  layer ??=
    document.getElementById("native-backdrop") ??
    document.body.insertBefore(
      Object.assign(document.createElement("div"), { id: "native-backdrop" }),
      document.body.firstChild,
    );
  layer.setAttribute("aria-hidden", "true");
  return layer;
}

/** The map the background should show: the loaded map in game, else the home screen's pick. */
const wanted = () => state.map ?? requested;

function live(on: boolean): void {
  document.body.classList.toggle("attract-live", on);
  if (!on) document.body.classList.remove("attract-cut");
}

/** The map's picture under the scrim (no host scene, or until it's ready). */
function paintArt(): void {
  const map = wanted();
  if (source === "static") return;
  if (!map) {
    artMap = null;
    root().querySelector(".native-backdrop-art")?.remove();
    if (!source) live(false);
    return;
  }
  if (artMap === map && root().querySelector(".native-backdrop-art")) return;
  artMap = map;
  const art = mapArt(map, null, { className: "native-backdrop-art", size: "hero", eager: true, priority: true });
  const show = () => artMap === map && live(true);
  // Hears the event before the picture itself does, so its "loaded" class is not there yet.
  art.addEventListener("load", show, { capture: true });
  for (const old of root().querySelectorAll(".native-backdrop-art, .native-backdrop-still")) old.remove();
  root().append(art);
  if (source || art.classList.contains("loaded") || art.querySelector("img.lqip")) show();
}

function setSource(next: "scene" | "static" | null): void {
  source = next;
  if (next) document.documentElement.dataset.nativeBackdrop = next;
  else delete document.documentElement.dataset.nativeBackdrop;
}

/** Home screen (no map loaded): ask the host for this map's scene. Same map again: nothing. */
export function requestBackdrop(map: string | null, replay?: { runId: string; bytes: Uint8Array } | null): void {
  if (map !== null && !MAP_ID.test(map)) map = null;
  if (replay !== undefined)
    requestedReplay =
      map &&
      replay &&
      replay.bytes.length > 0 &&
      replay.bytes.length <= MAX_REPLAY &&
      /^[\w-]{1,64}$/.test(replay.runId)
        ? replay
        : null;
  else if (map !== requested) requestedReplay = null;
  if (map !== requested) {
    // The host drops the old scene as it starts on the next: the new map's picture stands in until then.
    failed = null;
    if (!state.map) setSource(null);
  }
  requested = map;
  if (!state.map && !state.loading && sent !== key(map)) {
    sent = key(map);
    const pb = map && requestedReplay ? requestedReplay : null;
    send(
      pb
        ? { type: "menuBackdrop", map, replay: { runId: pb.runId, replayBase64: base64Bytes(pb.bytes) } }
        : { type: "menuBackdrop", map },
    );
  }
  paintArt();
  report();
}

/** Host state changed (a map loaded or unloaded): the art follows the map in view. */
export function syncBackdrop(): void {
  // A gameplay map (loading or loaded) replaces the home scene and the host drops home requests meanwhile; back on
  // the home screen (also after a failed load) it's asked for again.
  if (state.map || state.loading) sent = undefined;
  else if (requested !== null && sent !== key(requested)) requestBackdrop(requested);
  paintArt();
}

export function installMenuBackdrop(): void {
  root();
  window.bunnyhopNativeBackdrop = (src: string, map?: string) => {
    if (typeof src !== "string") return;
    // Stale: a scene for a map that's neither the loaded one nor the one last asked for. ("" is no map: the release.)
    const target = map === "" ? null : map;
    if (target !== undefined && target !== state.map && target !== requested) return;
    if (src === "native") {
      setSource("scene");
      document.body.classList.remove("attract-cut");
      live(true);
      report();
    } else if (src === "cut") {
      if (source === "scene" && !matchMedia("(prefers-reduced-motion: reduce)").matches)
        document.body.classList.add("attract-cut");
    } else if (src === "none") {
      setSource(null);
      document.body.classList.remove("attract-cut");
      artMap = null;
      failed = target ?? null;
      paintArt();
      report();
    } else if (src.length <= MAX_PNG && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(src)) {
      const image = new Image();
      image.className = "native-backdrop-still";
      image.alt = "";
      image.onload = () => {
        if (target !== undefined && target !== wanted()) return;
        for (const old of root().querySelectorAll(".native-backdrop-art, .native-backdrop-still"))
          if (old !== image) old.remove();
        artMap = null;
        root().append(image);
        setSource("static");
        live(true);
        report();
      };
      image.src = src;
    }
  };
}
