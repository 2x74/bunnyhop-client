// Someone else's profile, at the top: the maps you have both finished (GET /players/:id/common), who is ahead on how
// many, and the closest three with both times. Watch plays the two runs side by side, Race puts their run in your game as
// a ghost. The whole list is the Compare tab. Not asked for a viewer with no records of their own.

import { api, type PlayerCommon } from "../api";
import { raceRun } from "../player/race";
import { commonLine } from "../social/card-text";
import { styleLabel } from "../styles";
import { formatTime } from "../timer";
import { openHeadToHead } from "../viewer/request";
import { trackName } from "../zones";
import { clear, h } from "./dom";
import { medalMark } from "./medal";
import { navigate } from "./nav";
import { runArt } from "./run-art";
import "./profile-runs.css";

const ROWS = 3;
type Board = PlayerCommon["boards"][number];

export function profileCommon(them: { id: string; name: string }, all: () => void): HTMLElement {
  const box = h("section.pf-sec.pfc", { "aria-busy": "true" }, h("h3", null, `You and ${them.name}`), h("div.pfb-rows", null, ...Array.from({ length: ROWS }, () => h("div.pfb-row.is-loading", { "aria-hidden": "true" }, h("span.run-art.sk"), h("span.sk.pfc-sk")))));
  const row = (b: Board) => {
    const gap = b.you.ms - b.them.ms;
    return h(
      `div.pfb-row.t${b.tier}`,
      null,
      runArt(b.map),
      h("span.pfb-map", null, h("button.link-btn", { type: "button", onclick: () => navigate({ screen: "maps", focus: b.map }), title: `Open ${b.map} (tier ${b.tier})` }, b.map), h("small", null, h("b", null, `T${b.tier}`), [b.track ? trackName(b.track) : null, styleLabel(b.style)].filter(Boolean).join(", "))),
      h("span.pfb-num.pfc-you", null, h("b", null, medalMark(b.you.medal, { crown: b.you.rank === 1 }), formatTime(b.you.ms / 1000)), h("small", null, h(`span.pfc-gap${gap < 0 ? ".ahead" : gap > 0 ? ".behind" : ""}`, { title: gap < 0 ? "You're faster" : gap > 0 ? `${them.name} is faster` : "The same time" }, `You ${gap < 0 ? "−" : "+"}${(Math.abs(gap) / 1000).toFixed(3)}`))),
      h("span.pfb-num.pfc-them", null, h("b", null, medalMark(b.them.medal, { crown: b.them.rank === 1 }), formatTime(b.them.ms / 1000)), h("small", null, them.name)),
      h(
        "span.pfb-acts",
        null,
        h("button.link-btn", { type: "button", onclick: () => openHeadToHead(b.you.runId, b.them.runId), title: "Watch the two runs side by side" }, "Watch"),
        h("button.link-btn", { type: "button", onclick: () => raceRun({ runId: b.them.runId, map: b.map, style: b.style, track: b.track, time: b.them.ms / 1000, name: them.name }), title: `Race ${them.name}'s run as a ghost` }, "Race"),
      ),
    );
  };
  void api.playerCommon(them.id).then(
    (c) => {
      box.removeAttribute("aria-busy");
      if (!c.boards.length) return box.remove();
      clear(
        box,
        h("h3", null, `You and ${them.name}`, c.boards.length > ROWS ? h("button.link-btn", { type: "button", onclick: all }, "All maps ›") : null),
        h("p.pfc-line", null, commonLine(c, them.name)),
        [c.ahead, c.behind, c.level].filter(Boolean).length < 2 ? null : h("span.pf-cmp-bar.pfc-bar", { "aria-hidden": "true" }, h("i.you", { style: `flex:${c.ahead}` }), h("i.level", { style: `flex:${c.level}` }), h("i.them", { style: `flex:${c.behind}` })),
        h("div.pfb-rows", null, ...c.boards.slice(0, ROWS).map(row)),
      );
    },
    () => box.remove(),
  );
  return box;
}
