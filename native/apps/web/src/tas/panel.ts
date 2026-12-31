// The TAS panel (HUD element "tas", hud/layout.ts): the keys and what they're set to, in the numbered menus' look
// (net/hud.ts NumberMenu, !cp). Only on screen in the TAS style; moved, sized and turned off like any HUD element
// (F2, Settings -> HUD, !tas). It's a readout: every line is a key, nothing in it takes the mouse.

import { h } from "../ui/dom";
import type { TasTools } from "./tools";
import { STRAFER_NAMES, type StraferMode } from "./modes";
import { timescaleLabel } from "../practice-mode/timescale";

export interface TasView {
  state: TasTools["state"];
  speed: number;
  strafer: StraferMode;
}

/** The layout editor's sample. */
export const TAS_DEMO: TasView = { state: "running", speed: 0.5, strafer: "max" };

const STATE = { running: "", paused: "Paused", rewinding: "Rewinding" } as const;

type PanelAction = "tasRewind" | "tasPause" | "tasBack" | "tasStep" | "tasSlower" | "tasFaster" | "tasStrafer" | "cpSave" | "cpTeleport";
const ROWS: { keys: PanelAction[]; label: string; value?: (v: TasView) => string }[] = [
  { keys: ["tasRewind"], label: "Rewind" },
  { keys: ["tasPause"], label: "Pause" },
  { keys: ["tasBack", "tasStep"], label: "One tick" },
  { keys: ["tasSlower", "tasFaster"], label: "Speed", value: (v) => timescaleLabel(v.speed) },
  { keys: ["tasStrafer"], label: "Strafer", value: (v) => STRAFER_NAMES[v.strafer] },
  { keys: ["cpSave", "cpTeleport"], label: "Save, load" },
];

export class TasPanel {
  private readonly state = document.createTextNode("");
  private readonly rows = ROWS.map((r) => {
    const key = document.createTextNode("");
    const value = document.createTextNode("");
    return { r, key, value, el: h("div.mm-item", null, h("span.mm-key", null, key), h("span.mm-label", null, r.label), h("span.mm-detail", null, value)) };
  });
  readonly el = h("div.hud-tas", null, h("div.mm-title", null, "TAS", h("span.tas-state", null, this.state)), ...this.rows.map((x) => x.el));
  private shown = "";

  /** `key`: a bound key's name, or null. Writes only what changed. */
  render(v: TasView, key: (a: PanelAction) => string | null): void {
    const names = this.rows.map(({ r }) => r.keys.map(key).filter((k) => k !== null).join(" "));
    const id = `${v.state}|${v.speed}|${v.strafer}|${names.join("|")}`;
    if (id === this.shown) return;
    this.shown = id;
    this.state.data = STATE[v.state];
    this.rows.forEach((x, i) => {
      x.key.data = names[i];
      x.value.data = x.r.value?.(v) ?? "";
      // (No key and nothing to tell: no line.)
      x.el.hidden = !names[i] && !x.r.value;
    });
  }
}
