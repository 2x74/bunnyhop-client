// Runs and challenges in the inbox (apps/api src/run-cards.ts): one row per card, with the map's picture, the time, the
// place, Watch and Race it. inbox/panel.ts lists them with the letters; new ones arrive on the social socket
// (social/state.ts handle) as a notice from people you follow, and as the inbox badge from everyone else.

import { api, type RunCardMsg } from "../api";
import { toast } from "../notify";
import { raceRun } from "../player/race";
import { styleLabel } from "../styles";
import { formatTime } from "../timer";
import { nameAttrs, nameMarks } from "../ui/marks";
import { h } from "../ui/dom";
import { hoverCardFor } from "../ui/hover-card";
import { medalMark } from "../ui/medal";
import { navigate } from "../ui/nav";
import { runArt } from "../ui/run-art";
import { openReplayViewer } from "../viewer/request";
import { trackName } from "../zones";
import { DOTS } from "./dock";
import { cardState, timeLeft } from "./card-text";
import { withMenu, type MenuItem } from "./menu";
import { openSendRun } from "./send-run";
import "./cards.css";

const board = (r: RunCardMsg["run"]) => [r.track ? trackName(r.track) : "", styleLabel(r.style)].filter(Boolean).join(", ");

/** One card as a list row. `remove` takes it off the list; `close` closes the dialog around it before going anywhere. */
export function cardRow(c: RunCardMsg, o: { when: string; remove: () => void; close: () => void }): HTMLElement {
  const who = h("span.rcm-who", null, hoverCardFor(h("button.link-btn", { type: "button", onclick: () => (o.close(), navigate({ screen: "profile", id: c.player.id })) }, h("b", nameAttrs(c.player), c.player.name)), c.player), nameMarks(c.player));
  const said = c.mine ? ["You challenged ", who] : c.kind === "challenge" ? [who, " challenged you"] : c.run.by ? [who, ` sent you a run by ${c.run.by.name}`] : [who, " sent you a run"];
  // Once it's beaten, the run to watch or race is the one that beat it.
  const theirs = c.state === "beaten" && c.mine;
  const run = theirs ? { ...c.run, id: c.best!.run, time: c.best!.time } : c.run;
  const runner = theirs || (!c.mine && !c.run.by) ? c.player.name : (c.run.by?.name ?? "your run");
  const gone = c.state === "gone";
  const race = () => raceRun({ runId: run.id, map: run.map, style: run.style, track: run.track, time: run.time, name: runner });
  const back = !c.mine && c.kind === "challenge" && c.state === "beaten";
  const taking = c.mine && c.state === "open";
  const more: MenuItem[] = [
    { label: `${c.player.name}'s page`, run: () => (o.close(), navigate({ screen: "profile", id: c.player.id })) },
    { label: `Open ${c.run.map}`, run: () => (o.close(), navigate({ screen: "maps", focus: c.run.map })) },
    { label: taking ? "Take it back" : "Remove", run: () => void api.removeCard(c.id).then(o.remove, () => toast("Couldn't reach the server.", { tone: "bad" })) },
  ];
  const state = cardState(c);
  return h(
    `article.rcm-row${c.unread ? ".is-unread" : ""}.is-${c.state}`,
    { "data-card": String(c.id), role: "listitem" },
    runArt(c.run.map),
    h(
      "div.rcm-main",
      null,
      h("p.rcm-line", null, h("span", null, ...said), h("span.rcm-when", null, c.state === "open" ? timeLeft(c.expiresAt!) : o.when), c.unread ? h("span.ib-dot", { role: "img", "aria-label": "Unread" }) : null),
      h("p.rcm-run", null, h("b.rcm-map", { title: c.run.map }, c.run.map), h("small", null, board(c.run))),
      h("p.rcm-run", null, h("b.rcm-time", null, medalMark(c.run.medal, { crown: c.run.rank === 1 }), formatTime(c.run.time)), c.run.rank ? h("span.rcm-place", null, c.run.rank === 1 ? "WR" : `#${c.run.rank}`) : null, state ? h("span.rcm-state", null, state) : null),
    ),
    h(
      "div.rcm-acts",
      null,
      gone
        ? null
        : back
          ? h("button.btn.btn-sm.primary", { type: "button", onclick: () => openSendRun({ to: c.player, challenge: true, run: { runId: c.best!.run, map: c.run.map, style: c.run.style, track: c.run.track, time: c.best!.time, mine: true } }) }, "Challenge back")
          : h(`button.btn.btn-sm${c.kind === "challenge" && !c.mine && c.state === "open" ? ".primary" : ""}`, { type: "button", onclick: race }, "Race it"),
      gone ? null : h("button.btn.btn-sm", { type: "button", onclick: () => (o.close(), openReplayViewer({ runId: run.id })) }, "Watch"),
      withMenu(h("button.fd-more-btn", { type: "button", "aria-label": "More", title: "More" }, h("span.fd-dots", { html: DOTS })), () => more, { align: "right", label: "More" }),
    ),
  );
}
