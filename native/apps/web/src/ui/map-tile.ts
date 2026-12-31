// A map as a tile: its picture, name, tier and one line under it. The map list's For you row, the pause menu's Next maps
// and the profile's Next up all draw this one; what they show comes from next-maps.ts through loadNextMaps.

import type { MapSummary } from "../api";
import { moveUp, moveUpText, nextMaps } from "../next-maps";
import { medalTimes, myMedal, myRecord } from "../map-medals";
import { clearedMaps } from "../pb";
import { clampTier, tierLabel, tierName, tierNum } from "../tiers";
import { formatTime } from "../timer";
import { h } from "./dom";
import { medalMark } from "./medal";
import { mapArt } from "./thumbs";
import "./map-tile.css";

export interface TileMap {
  name: string;
  tier: number | null;
  /** Its picture when the index has none. */
  thumbnail: string | null;
  /** Players on the board and the record's time; null: not known (offline). */
  players: number | null;
  record: number | null;
}

export const tileMap = (m: { name: string; tier?: number | null; thumbnail?: string | null }, online: MapSummary | null | undefined): TileMap => ({
  name: m.name,
  tier: clampTier(online?.tier ?? m.tier ?? null),
  thumbnail: online?.thumbnailUrl ?? m.thumbnail ?? null,
  players: online?.runners ?? null,
  record: online?.wr?.time ?? null,
});

/** "T2" in the tier's colour. */
export function tierWord(tier: number | null): HTMLElement {
  const t = clampTier(tier);
  return h(`span.tier-word.${t ? `t${t}` : "tx"}`, { title: t ? `Tier ${tierNum(t)}, ${tierName(t)}` : "Unrated: no tier yet" }, tierLabel(t));
}

/** "110 players, record 00:41.747", or what's known of it (`record: false`: the players alone, a phone's narrow tiles). */
export function tileFacts(m: TileMap, o: { players?: boolean; record?: boolean } = {}): string {
  const players = o.players !== false && m.players ? `${m.players.toLocaleString("en-US")} ${m.players === 1 ? "player" : "players"}` : "";
  const record = o.record !== false && m.record !== null ? `record ${formatTime(m.record)}` : "";
  return [players, record].filter(Boolean).join(", ");
}

/**
 * The tile. `note` replaces the line under the name ("Played last, #107 of 603"); without it: the tier and its facts.
 * Your medal on the map in `style` (Normal without one) stands before it; `outline` (the maps screen) draws one where you
 * have none yet.
 */
export function mapTile(m: TileMap, o: { onPick: () => void; note?: string | null; players?: boolean; record?: boolean; title?: string; eager?: boolean; style?: string; outline?: boolean }): HTMLButtonElement {
  const style = o.style ?? "autohop";
  const mark = medalMark(myMedal(m.name, style), { crown: myRecord(m.name, style), empty: o.outline && !!medalTimes(m.name, style) });
  return h(
    "button.map-tile",
    { type: "button", "data-name": m.name, title: o.title ?? `Play ${m.name}`, onclick: o.onPick },
    mapArt(m.name, m.thumbnail, { className: "map-tile-art", eager: o.eager }),
    h("b.map-tile-name", null, m.name),
    h("span.map-tile-sub", null, mark, ...(o.note ? [o.note] : [tierWord(m.tier), " ", tileFacts(m, o)])),
  ) as HTMLButtonElement;
}

export interface NextMaps {
  maps: TileMap[];
  /** "2 more Tier 2 maps and you move up to Tier 3" (null: nothing to say). */
  line: string | null;
  /** The same, short: "2 more Tier 2 maps to move up". */
  short: string | null;
}

/** What to play next, from the map index, the ranked maps and the maps you've finished (`cleared`: more of them). */
export function pickNextMaps(index: { name: string; tier?: number | null; thumbnail?: string | null }[], online: Map<string, MapSummary> | null, n: number, o: { skip?: string | null; cleared?: Iterable<string> } = {}): NextMaps {
  // Online only ranked maps are suggested (they give points); offline, any map with a tier.
  const pool = index.filter((m) => !online || online.get(m.name)?.ranked);
  const list = pool.map((m) => tileMap(m, online?.get(m.name)));
  const suggest = list.map((m) => ({ name: m.name, tier: m.tier, players: m.players ?? 0 }));
  const cleared = new Set([...clearedMaps(), ...(o.cleared ?? [])]);
  const by = new Map(list.map((m) => [m.name, m]));
  const up = moveUp(suggest, cleared);
  return { maps: nextMaps(suggest, cleared, n, o.skip).map((name) => by.get(name)!), line: moveUpText(up), short: moveUpText(up, true) };
}
