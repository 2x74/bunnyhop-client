// "How to play it": every style with its rule, how to play it (style-guide.ts) and your time on this map. Opened from the
// style list in the pause menu; the picked style can be read about first and changed to after.

import { getPB } from "../pb";
import { stylePointsLine } from "../ranking";
import { styleGuide, type GuideKey } from "../style-guide";
import { OPEN_STYLES, STYLE_LINES, styleDef, styleDeviceProblem, type StyleId } from "../styles";
import { formatTime } from "../timer";
import { TOUCH_PLAY } from "../touch/mode";
import { h } from "./dom";
import { openBoardDialog } from "./leaderboard";
import { keyLabel, prefs } from "./settings";
import "./style-guide.css";

export interface StyleGuideOptions {
  map: string;
  track?: number;
  /** The style being played. */
  style: StyleId;
  /** The style shown first (default: the one being played). */
  show?: StyleId;
  /** Changes to a style (the dialog closes first). */
  onPlay?: ((id: StyleId) => void) | null;
}

export function openStyleGuide(o: StyleGuideOptions): void {
  openBoardDialog({
    title: "How to play each style",
    subtitle: "",
    label: "How to play each style",
    cls: ".sg-dialog",
    body: (close) => {
      const key = (a: GuideKey) => {
        const c = prefs.get().binds[a]?.[0];
        return c ? keyLabel(c) : null;
      };
      let shown = o.show ?? o.style;
      const text = h("div.sg-text", { "aria-live": "polite" });
      const list = h("div.sg-list", { role: "tablist", "aria-label": "Styles", "aria-orientation": "vertical" });
      const names = OPEN_STYLES.map((d) => h("button.sg-name", { type: "button", role: "tab", "data-style": d.id, onclick: () => show(d.id) }, d.name));
      list.append(...names);
      function show(id: StyleId, focus = false): void {
        shown = id;
        for (const b of names) {
          const on = b.dataset.style === id;
          b.classList.toggle("on", on);
          b.setAttribute("aria-selected", String(on));
          b.tabIndex = on ? 0 : -1;
          if (on && focus) b.focus();
        }
        const pb = getPB(o.map, id, o.track ?? 0);
        text.replaceChildren(
          h("h3", null, styleDef(id)!.name),
          h("p.sg-rule", null, `${STYLE_LINES[id]} ${stylePointsLine(id, o.track)}`),
          h("p", null, styleGuide(id, key)),
          pb ? h("p.sg-rule", null, `Your time on ${o.map} is ${formatTime(pb.time)}.`) : "",
          // (No "Play Mobile" on a computer, nor a computer's style on a phone: this device can't run it. Reading stays.)
          o.onPlay && id !== o.style && !styleDeviceProblem(id, TOUCH_PLAY) ? h("button.btn", { type: "button", onclick: () => (close(), o.onPlay!(id)) }, `Play ${styleDef(id)!.name}`) : "",
        );
      }
      list.addEventListener("keydown", (e) => {
        const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const i = OPEN_STYLES.findIndex((d) => d.id === shown) + step;
        if (OPEN_STYLES[i]) show(OPEN_STYLES[i].id, true);
      });
      show(shown);
      requestAnimationFrame(() => names.find((b) => b.dataset.style === shown)?.focus({ preventScroll: true }));
      return h("div.sg", null, list, text);
    },
  });
}
