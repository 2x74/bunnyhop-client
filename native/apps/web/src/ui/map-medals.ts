// The four medal times in a map's panel (ui/maps.ts): yours in colour, the ones to come as outlines in their metal, and under them what
// the next one takes. In one style, main course; nothing on a map without times in it.

import { medalTimes, myMedal } from "../map-medals";
import { MEDAL_IDS, MEDAL_LOOK, medalRank, nextMedal } from "../medals";
import { getPB, onPBChange, pbMs } from "../pb";
import { h } from "./dom";
import { medalMark, medalTime, toGo } from "./medal";

export function mapMedals(map: string, style: string, o: { record?: boolean } = {}): HTMLElement | null {
  if (!medalTimes(map, style)) return null;
  const el = h("div.mbd-medals");
  const paint = () => {
    const t = medalTimes(map, style)!;
    const mine = myMedal(map, style);
    const pb = getPB(map, style);
    const next = nextMedal(mine, t);
    el.replaceChildren(
      h(
        "ul",
        { "aria-label": "Medal times" },
        ...MEDAL_IDS.filter((m) => t[m] !== null).map((m) => {
          const got = medalRank(m) <= medalRank(mine);
          return h(
            `li${m === mine ? ".mine" : got ? ".got" : ""}`,
            { style: `--mc:${MEDAL_LOOK[m].mid}`, title: `${MEDAL_LOOK[m].label} at ${medalTime(t[m]!)}${m === mine ? ", yours" : ""}` },
            got ? medalMark(m, { crown: m === mine && o.record }) : medalMark(null, { empty: true }),
            h("span", null, medalTime(t[m]!)),
          );
        }),
      ),
      next ? h("p", null, `${MEDAL_LOOK[next.medal].label} at ${medalTime(next.ms)}${pb ? `, ${toGo(pbMs(pb), next.ms)} to go` : ""}`) : "",
    );
  };
  paint();
  onPBChange(el, paint);
  return el;
}
