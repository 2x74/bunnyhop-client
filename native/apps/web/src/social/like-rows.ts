// "sdot and 4 others liked your 8.115 on bhop_x" in the inbox (inbox/panel.ts): one row a run, however many hearts it has
// (apps/api src/run-likes.ts likesOut). The others open into everybody's names. Nothing announces these: they are the badge
// and this row.

import { api, type ApiPlayer, type LikedRun } from "../api";
import { DEFAULT_STYLE, styleLabel } from "../styles";
import { formatTime } from "../timer";
import { h } from "../ui/dom";
import { hoverCardFor } from "../ui/hover-card";
import { nameAttrs, nameMarks } from "../ui/marks";
import { medalMark } from "../ui/medal";
import { navigate } from "../ui/nav";
import { runArt } from "../ui/run-art";
import { openReplayViewer } from "../viewer/request";
import { trackName } from "../zones";
import "./cards.css";

export function likedRow(l: LikedRun, o: { when: string; close: () => void }): HTMLElement {
  const name = (p: ApiPlayer) =>
    h("span.rcm-who", null, hoverCardFor(h("button.link-btn", { type: "button", onclick: () => (o.close(), navigate({ screen: "profile", id: p.id })) }, h("b", nameAttrs(p), p.name)), p), nameMarks(p));
  const board = [l.run.track ? trackName(l.run.track) : "", l.run.style === DEFAULT_STYLE ? "" : styleLabel(l.run.style)].filter(Boolean).join(", ");
  const all = h("p.rcm-all", { hidden: true });
  const others = l.likes - 1;
  const more = h("button.link-btn.rcm-others", { type: "button", "aria-expanded": "false", onclick: () => void open() }, `${others.toLocaleString("en-US")} others`);
  let asked = false;
  async function open(): Promise<void> {
    all.hidden = !all.hidden;
    more.setAttribute("aria-expanded", String(!all.hidden));
    if (all.hidden || asked) return;
    asked = true;
    // The newest three came with the row; the rest join them.
    all.replaceChildren(...l.players.slice(1).map(name));
    try {
      const { likes, players } = await api.runLikers(l.run.id);
      // (The first is in the sentence.)
      const rest = players.filter((p) => p.id !== l.players[0]?.id);
      all.replaceChildren(...rest.map(name), ...(likes - 1 > rest.length ? [h("span", null, `and ${(likes - 1 - rest.length).toLocaleString("en-US")} more`)] : []));
    } catch {
      asked = false;
    }
  }
  const [first, second] = l.players;
  const who: (HTMLElement | string)[] = !first ? ["Somebody"] : others <= 0 || !second ? [name(first)] : others === 1 ? [name(first), " and ", name(second)] : [name(first), " and ", more];
  return h(
    `article.rcm-row.rcm-liked${l.unread ? ".is-unread" : ""}`,
    { "data-run": l.run.id, role: "listitem" },
    runArt(l.run.map),
    h(
      "div.rcm-main",
      null,
      h("p.rcm-line", null, h("span", null, ...who, " liked your ", h("b.rcm-time", null, medalMark(l.run.medal), formatTime(l.run.time)), " ", h("span.rcm-on", null, "on ", h("b.rcm-map", null, l.run.map))), h("span.rcm-when", null, o.when), l.unread ? h("span.ib-dot", { role: "img", "aria-label": "Unread" }) : null),
      board ? h("p.rcm-run", null, h("small", null, board)) : null,
      all,
    ),
    h("div.rcm-acts", null, h("button.btn.btn-sm", { type: "button", onclick: () => (o.close(), openReplayViewer({ runId: l.run.id })) }, "Watch")),
  );
}
