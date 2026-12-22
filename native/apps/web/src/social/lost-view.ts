// The lost records notice itself (social/lost-records.ts says when and where).

import type { LostRecord, LostRecords } from "../api";
import { raceRun } from "../player/race";
import { styleLabel } from "../styles";
import { formatDelta } from "../hud/time-face";
import { formatTime } from "../timer";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { nameAttrs } from "../ui/marks";
import { runArt } from "../ui/run-art";
import { openReplayViewer } from "../viewer/request";
import { openBell } from "./state";
import "./lost.css";

/** "bhop_arcane, bhop_eazy and 2 more" */
export function mapList(maps: string[], total: number): string {
  const names = [...new Set(maps)].slice(0, 2);
  const more = total - names.length;
  return more > 0 ? `${names.join(", ")} and ${more} more` : names.join(" and ");
}

export function lostNotice(v: LostRecords, done: () => void): HTMLElement {
  const btn = (label: string, run: () => void) => h("button.btn.btn-sm", { type: "button", onclick: () => (done(), run()) }, label);
  const l: LostRecord = v.losses[0]!;
  const one = v.total === 1;
  return h(
    `section.lost-note${one ? "" : ".many"}`,
    { "aria-label": one ? "You lost a world record" : "You lost world records" },
    runArt(l.map),
    h("p.lost-what", null, ...(one ? [h("b", nameAttrs(l.player), l.player.name), h("span", null, "took your world record")] : [`You lost ${v.total} world records`])),
    one ? h("p.lost-map", null, h("b", { title: l.map }, l.map), h("small", null, styleLabel(l.style))) : h("p.lost-map", null, h("span", null, mapList(v.losses.map((x) => x.map), v.total))),
    one ? h("p.lost-time", null, h("b", null, formatTime(l.run.time)), h("span", null, `${formatDelta(l.run.time - l.yours).slice(1)} faster`)) : null,
    h("button.lost-x", { type: "button", "aria-label": "Close", title: "Close", onclick: done }, icon("close", { size: "0.9rem" })),
    h(
      "div.lost-acts",
      null,
      ...(one
        ? [
            btn("Race", () => raceRun({ runId: l.run.id, map: l.map, style: l.style, track: 0, time: l.run.time, name: l.player.name })),
            btn("Watch", () => openReplayViewer({ runId: l.run.id, name: `WR · ${l.player.name}` })),
          ]
        : [btn("See them", () => openBell("records"))]),
    ),
  );
}
