// Profile Overview → "Best runs": the records giving the player the most points, overall or in one style (GET
// /players/:id/points, read when the section is drawn and per style; the profile starts the overall one with its own
// read, ui/profile.ts). Each row is the map's picture, the time and the place, what the record is worth, and Watch and
// Race. The small number under the points is what the record adds to the total after the per-place weighting (ranking.ts
// weightedTotal); the title says what the board's WR is worth. Show more goes on down the list to the top 100.

import { api, type PointsPage, type PointsRecord, type Profile, type RunCard } from "../api";
import { withMenu } from "../social/menu";
import { fmtPoints, RECORD_WEIGHTING } from "../ranking";
import { styleLabel } from "../styles";
import { formatTime } from "../timer";
import { trackName } from "../zones";
import { h } from "./dom";
import { medalMark } from "./medal";
import { navigate } from "./nav";
import { placeLabel } from "./profile";
import { pointsRun } from "./points-run";
import { runArt } from "./run-art";
import "./profile-runs.css";

/** Rows shown at first, then rows per Show more. */
const FIRST = 5;
const MORE = 20;

/** `early`: the overall ("all") read, already started; taken only if the section opens on Overall. */
export function bestRuns(p: Profile, a: { watch: (r: RunCard, player: string) => void; race: (r: RunCard, player: string) => void }, early?: Promise<PointsPage>): HTMLElement | null {
  const styleScopes = p.styles.filter((s) => s.rank && s.points > 0).sort((x, y) => y.points - x.points).map((s) => s.scope);
  // Overall only when it has points: a player with only Auto-strafe-style records still gets their style breakdown.
  const scopes = [...(p.rank.points ? ["all"] : []), ...styleScopes];
  if (!scopes.length) return null;
  let scope = scopes[0];
  const nameOf = (s: string) => (s === "all" ? "All styles" : styleLabel(s));
  const picked = h("span", null, nameOf(scope));
  const pick =
    scopes.length > 1
      ? withMenu(h("button.link-btn.pfb-style", { type: "button", "aria-label": "Which style" }, picked, h("span.pf-caret", { "aria-hidden": "true" })), () => scopes.map((s) => ({ label: nameOf(s), checked: s === scope, run: () => load(s) })), { align: "right", label: "Which style" })
      : null;
  const list = h("div.pfb-rows");
  const more = h("button.link-btn.pf-pts-more", { type: "button", hidden: true, onclick: () => showMore() }, "Show more");
  /** Rows read but not shown yet, how many the server has given, and whether it has more. */
  let waiting: PointsRecord[] = [];
  let read = 0;
  let further = false;
  const row = (r: PointsRecord) => {
    const tags = [r.track ? trackName(r.track) : null, scope === "all" || !r.track ? styleLabel(r.style) : null].filter(Boolean).join(", ");
    const counts = `Worth ${fmtPoints(r.points)} points${r.wr ? ` (the world record here is worth ${fmtPoints(r.wr)})` : ""}. Records count best first, each ${+((1 - RECORD_WEIGHTING) * 100).toFixed(1)}% less than the one before, so it adds ${fmtPoints(r.counted)}.`;
    return h(
      `div.pfb-row.t${r.tier}`,
      { "data-run": r.runId },
      runArt(r.map),
      h("span.pfb-map", null, h("button.link-btn", { type: "button", onclick: () => navigate({ screen: "maps", focus: r.map }), title: `Open ${r.map} (tier ${r.tier})` }, r.map), h("small", null, h("b", null, `T${r.tier}`), tags)),
      h(`span.pfb-num${r.rank === 1 ? ".is-wr" : ""}`, null, r.ms ? h("b", null, medalMark(r.medal, { crown: r.rank === 1 }), formatTime(r.ms / 1000)) : null, h("small", null, placeLabel(r))),
      h("span.pfb-num.pfb-pts", { title: counts }, h("b", null, `${fmtPoints(r.points)} pts`), h("small", null, r.counted < r.points ? `adds ${fmtPoints(r.counted)}` : "")),
      h(
        "span.pfb-acts",
        null,
        h("button.link-btn", { type: "button", onclick: () => a.watch(pointsRun(r), p.player.name), title: "Watch this replay" }, "Watch"),
        h("button.link-btn", { type: "button", onclick: () => a.race(pointsRun(r), p.player.name), title: "Race this run as a ghost" }, "Race"),
      ),
    );
  };
  const drawMore = () => (more.hidden = !waiting.length && !further);
  function showMore(): void {
    if (waiting.length) {
      list.append(...waiting.splice(0).map(row));
      return void drawMore();
    }
    void load(scope, true);
  }
  let seq = 0;
  function load(s: string, append = false): void {
    if (!append) {
      scope = s;
      read = 0;
      picked.textContent = nameOf(s);
    }
    const mine = ++seq;
    list.setAttribute("aria-busy", "true");
    more.disabled = true;
    const page = !append && early && s === "all" ? early : api.playerPoints(p.player.id, s, append ? { offset: read, limit: MORE } : {});
    early = undefined;
    page.then(
      (res) => {
        if (mine !== seq) return;
        read += res.records.length;
        further = !!res.more;
        if (append) list.append(...res.records.map(row));
        else {
          waiting = res.records.slice(FIRST);
          list.replaceChildren(...(res.records.length ? res.records.slice(0, FIRST).map(row) : [h("p.pf-empty", null, "No points yet.")]));
        }
        drawMore();
      },
      () => {
        if (mine !== seq) return;
        if (!append) list.replaceChildren(h("p.pf-empty", null, "Couldn't load points."));
      },
    ).finally(() => {
      if (mine !== seq) return;
      list.removeAttribute("aria-busy");
      more.disabled = false;
    });
  }
  load(scope);
  return h("section.pf-sec.pfb", null, h("h3", null, "Best runs", pick), list, more);
}
