// The favourite map on a player page (Edit card → Page): the map's picture and tier, your own time on it, and Play.

import type { Profile } from "../api";
import { verifiedPBs } from "../pb";
import { formatTime } from "../timer";
import { h } from "./dom";
import { fetchMapIndex } from "./maps";
import { navigate } from "./nav";
import { runArt } from "./run-art";
import "./profile-runs.css";

export function favouriteMap(p: Profile, play: (map: string) => void): HTMLElement | null {
  const map = p.page?.map;
  if (!map) return null;
  const tier = h("small");
  const row = h(
    "div.pfb-row",
    null,
    runArt(map),
    h("span.pfb-map", null, h("button.link-btn", { type: "button", onclick: () => navigate({ screen: "maps", focus: map }), title: `Open ${map}` }, map), tier),
    h("span.pfb-acts", null, h("button.link-btn", { type: "button", onclick: () => play(map) }, "Play")),
  );
  const box = h("section.pf-sec.pfm", null, h("h3", null, "Favourite map"), h("div.pfb-rows", null, row));
  void fetchMapIndex().then((maps) => {
    const m = maps.find((x) => x.name === map);
    if (!m) return box.remove(); // no longer in the game
    row.classList.add(`t${m.tier ?? "x"}`);
    const own = verifiedPBs().find((pb) => pb.map === map && pb.style === "autohop" && !pb.track);
    tier.replaceChildren(h("b", null, m.tier ? `T${m.tier}` : "Unrated"), own ? `${p.mine ? "Your best" : "You"} ${formatTime(own.time)}` : "");
  });
  return box;
}
