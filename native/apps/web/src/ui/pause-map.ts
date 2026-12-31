// The pause menu's first tab, This map: your place on its board, what to play next, its brightness, and beside them the
// styles (menu.ts styleColumn). Its numbers come from what the page already has or one shared read (shared-reads.ts).

import { api } from "../api";
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, BRIGHTNESS_STEP, mapLook, setMapLook } from "../map-look";
import { requestRace } from "../player/race";
import { rowTitle } from "./player-row";
import { range, toggle } from "./controls";
import { h } from "./dom";
import { mapTile } from "./map-tile";
import { loadNextMaps, onlineMaps } from "./maps";
import { prefs } from "./settings";
import { observeThumbs } from "./thumbs";
import { openMyTimes } from "./run-history";
import { fullLink, yourPlace } from "./your-place";
import "./pause-map.css";

export interface PauseMapOptions {
  map: string;
  /** The style and track being played. */
  style: string;
  track: number;
  /** The map's board exists for this track (the tutorial's lessons have none). */
  board: boolean;
  /** Next maps are left out in a room: the room's map isn't yours to change here. */
  next: boolean;
  onFull: () => void;
  onAllMaps: () => void;
  onPick: (map: string) => void;
  /** The right column. */
  side: HTMLElement | null;
}

export function pauseMap(o: PauseMapOptions): HTMLElement {
  return h("div.pp-map", null, h("div.pp-map-main", null, o.board ? place(o) : null, o.next ? next(o) : null, light(o.map)), o.side);
}

function place(o: PauseMapOptions): HTMLElement {
  const host = h("div.pp-map-place");
  // (Whether the map is ranked is known from the map list, read with the map.)
  void (api.available() ? onlineMaps() : Promise.resolve(null)).then((online) =>
    host.replaceChildren(
      yourPlace({
        map: o.map,
        style: o.style,
        track: o.track,
        ranked: online?.get(o.map)?.ranked ?? null,
        onFull: o.onFull,
        onTimes: () => openMyTimes(o.map, o.style, o.track),
        race: (e) => requestRace({ kind: "run", runId: e.runId, name: rowTitle(e), track: o.track, time: e.time }),
      }),
    ),
  );
  return host;
}

function next(o: PauseMapOptions): HTMLElement {
  const sub = h("span.sec-sub");
  const tiles = h("div.map-tiles", { style: "--tiles:3" });
  const root = h("section.pp-map-next", null, h("header.sec-head", null, h("h3", null, "Next maps"), sub, fullLink("All maps", o.onAllMaps)), tiles);
  void loadNextMaps(3, { style: o.style, skip: o.map }).then((n) => {
    if (!n.maps.length) return root.remove();
    sub.textContent = n.short ?? "";
    tiles.replaceChildren(...n.maps.map((m) => mapTile(m, { players: false, style: o.style, onPick: () => o.onPick(m.name) })));
    observeThumbs(tiles);
  });
  return root;
}

/** This map's Brightness and Fullbright, for the player who can't see the next block (the On screen tab has them too). */
function light(map: string): HTMLElement {
  const look = () => mapLook(prefs.get(), map);
  return h(
    "section.pp-map-light.quick-set",
    null,
    h("header.sec-head", null, h("h3", null, "Too dark?")),
    range("Brightness on this map", () => look().brightness, (v) => prefs.update((p) => setMapLook(p, map, { brightness: v })), {
      min: BRIGHTNESS_MIN, max: BRIGHTNESS_MAX, step: BRIGHTNESS_STEP, scale: 100, unit: "%", peek: true,
    }),
    toggle("Fullbright", () => look().fullbright, (v) => prefs.update((p) => setMapLook(p, map, { fullbright: v }))),
  );
}
