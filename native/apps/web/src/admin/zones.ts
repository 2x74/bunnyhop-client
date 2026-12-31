// Boards → Stage zones (apps/api src/zone-proposals.ts; migrations/0111): stage zones Contributors sent from the game
// (!zones). Each one shows from above over the map's live zones: start green, end red, anti-skip grey, the live stages
// dim, the proposed stages numbered (stage 1 is the start). Approve puts them live at once, in place on the map's pinned
// zones row: no run, PB or board moves (stage zones only record splits). Revert puts the stages from before back.
// Every decision is in the moderation log.

import { splitLabels } from "../stages";
import { normalizeZone, trackOf, type Zone } from "../zones";
import { act, ago, api, ask, emptyLine, fill, h, plural, playerLink, reroute, when, type View } from "./core";

interface RawZone {
  kind: string;
  track?: number;
  index?: number;
  mins: number[];
  maxs: number[];
}

export interface Proposal {
  id: number;
  map: string;
  author: { id: string; name: string };
  note: string | null;
  status: string;
  createdAt: number;
  decidedBy: { id: string; name: string } | null;
  decidedAt: number | null;
  decisionNote: string | null;
  stages: RawZone[];
  live: RawZone[];
  stale: string | null;
  revertable: boolean;
}

const NS = "http://www.w3.org/2000/svg";
function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element): SVGElementTagNameMap[K] {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  parent.append(n);
  return n;
}

/** zone-proposals.ts queue: the one stale reason approve refuses. */
const NEW_BUILD = "the map has a new build";
const zone = (z: RawZone): Zone => normalizeZone(z.kind as Zone["kind"], z.mins, z.maxs, z.track ?? 0, z.index);
const COLOR: Record<string, string> = { start: "var(--ok)", end: "var(--red)", "anti-skip": "var(--faint)", checkpoint: "var(--dim)", stage: "var(--dim)" };

/** The map from above (x right, y up), main track only plus the proposal's own track(s). */
export function preview(p: Proposal): SVGSVGElement {
  const stages = p.stages.map(zone);
  const tracks = new Set(stages.map(trackOf).concat(0));
  const live = p.live.map(zone).filter((z) => tracks.has(trackOf(z)));
  const all = [...live, ...stages];
  const W = 520;
  const H = 360;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "zone-preview");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${p.map} from above: ${plural(stages.length, "proposed stage")} over the live zones`);
  if (!all.length) return svg;
  const x0 = Math.min(...all.map((z) => z.mins[0]));
  const x1 = Math.max(...all.map((z) => z.maxs[0]));
  const y0 = Math.min(...all.map((z) => z.mins[1]));
  const y1 = Math.max(...all.map((z) => z.maxs[1]));
  const pad = 16;
  const k = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0));
  // Centred both ways.
  const ox = (W - (x1 - x0) * k) / 2;
  const oy = (H - (y1 - y0) * k) / 2;
  const X = (x: number) => ox + (x - x0) * k;
  const Y = (y: number) => H - oy - (y - y0) * k;
  const rect = (z: Zone, attrs: Record<string, string | number>) => {
    // At least 4 px, so a small box is still a box at this scale.
    const w = Math.max(4, (z.maxs[0] - z.mins[0]) * k);
    const hh = Math.max(4, (z.maxs[1] - z.mins[1]) * k);
    const cx = X((z.mins[0] + z.maxs[0]) / 2);
    const cy = Y((z.mins[1] + z.maxs[1]) / 2);
    return s("rect", { x: cx - w / 2, y: cy - hh / 2, width: w, height: hh, ...attrs }, svg);
  };
  for (const z of live) rect(z, { fill: "none", stroke: COLOR[z.kind] ?? "var(--dim)", "stroke-width": z.kind === "stage" ? 1 : 1.5, "stroke-dasharray": z.kind === "stage" ? "3 3" : "0" });
  const labels = splitLabels(stages);
  for (const z of stages) {
    rect(z, { fill: "var(--accent-soft)", stroke: "var(--accent)", "stroke-width": 1.5 });
    const t = s("text", { x: X((z.mins[0] + z.maxs[0]) / 2), y: Y(z.maxs[1]) - 4, "text-anchor": "middle", fill: "var(--accent)", "font-size": 12 }, svg);
    t.textContent = labels.get(z) ?? "";
  }
  return svg;
}

/** One proposal. `after`: a decision landed (the Queue moves on; the page draws again). */
export function zoneCard(p: Proposal, after: (word: string) => void = () => reroute()): HTMLElement {
  const open = p.status === "open";
  const liveStages = p.live.filter((z) => z.kind === "stage").length;
  // A new build can't take them (the server refuses); zones changed since is fine (merged onto the live set).
  const blocked = p.stale === NEW_BUILD;
  const decide = async (action: "approve" | "reject" | "revert") => {
    const words = {
      approve: { title: `Put ${plural(p.stages.length, "stage")} live on ${p.map}?`, text: "Players get them on their next load of the map. Runs, PBs and boards stay as they are.", confirm: "Approve" },
      reject: { title: `Reject the stages for ${p.map}?`, text: `${p.author.name} isn't told automatically. Add a note for the log if it helps the next zoner.`, confirm: "Reject" },
      revert: { title: `Put back the stages ${p.map} had before?`, text: "Only while these stages are still the live ones.", confirm: "Revert" },
    }[action];
    const v = await ask({ ...words, fields: [{ name: "note", label: "Note (optional)", kind: "text" }], danger: action !== "approve" });
    if (!v) return;
    const done = { approve: `${p.map} stages live`, reject: "Rejected", revert: `${p.map} stages put back` }[action];
    if (await act("/admin/zones", { action, id: p.id, note: v.note }, done)) after({ approve: "Approved", reject: "Rejected", revert: "Reverted" }[action]);
  };
  return h(
    "section",
    { class: "card zone-proposal" },
    h(
      "div",
      { class: "view-bar" },
      h("h2", null, p.map, h("small", null, ` ${plural(p.stages.length, "stage")}, ${liveStages ? `replacing ${liveStages}` : "the map has none yet"}`)),
      h(
        "div",
        { class: "tools" },
        open ? h("button", { class: "small", disabled: blocked, onclick: () => decide("approve") }, "Approve…") : null,
        open ? h("button", { class: "small ghost danger-text", onclick: () => decide("reject") }, "Reject…") : null,
        p.revertable ? h("button", { class: "small ghost danger-text", onclick: () => decide("revert") }, "Revert…") : null,
      ),
    ),
    h(
      "p",
      { class: "sub" },
      "From ",
      playerLink(p.author.id, p.author.name),
      h("span", { title: when(p.createdAt) }, `, ${ago(p.createdAt)}`),
      !open && p.decidedBy ? [`. ${p.status[0].toUpperCase()}${p.status.slice(1)} by `, playerLink(p.decidedBy.id, p.decidedBy.name), h("span", { title: when(p.decidedAt) }, `, ${ago(p.decidedAt)}`)] : null,
    ),
    p.note ? h("p", null, p.note) : null,
    p.decisionNote ? h("p", { class: "faint" }, p.decisionNote) : null,
    p.stale && open
      ? blocked
        ? h("p", { class: "danger-text" }, `Can't approve: ${p.stale}. Ask for the stages again`)
        : h("p", { class: "faint" }, "Sent before the map's zones changed. Approving adds these stages to the zones it has now")
      : null,
    preview(p),
    h("p", { class: "faint" }, "From above. Start green, end red, live stages dashed, proposed stages numbered (1 is the start)"),
  );
}

export const zonesView: View = async (root, params) => {
  const done = params.get("status") === "done";
  const { proposals } = await api<{ proposals: Proposal[] }>(`/admin/zones${done ? "?status=done" : ""}`);
  const seg = h(
    "div",
    { class: "seg", role: "group", "aria-label": "Show" },
    h("button", { type: "button", "aria-pressed": String(!done), onclick: () => (location.hash = "#/zones") }, "Waiting"),
    h("button", { type: "button", "aria-pressed": String(done), onclick: () => (location.hash = "#/zones?status=done") }, "Decided"),
  );
  fill(
    root,
    h("div", { class: "view-bar" }, h("span", { class: "sub" }, done ? `Last ${plural(proposals.length, "decision")}` : plural(proposals.length, "proposal")), h("div", { class: "tools" }, seg)),
    proposals.length ? proposals.map((p) => zoneCard(p)) : emptyLine(done ? "Nothing decided yet." : "No stage zones waiting. Contributors send them with !zones in game."),
  );
};
