// The notice while the game can't draw (gl-loss.ts): a dialog over whatever is on screen, so nothing behind it can be
// clicked or resumed until there is a picture again.

import type { GlLossView } from "../gl-loss";
import { reload } from "../update";
import { h } from "./dom";
import { applyGraphicsPreset, prefs } from "./settings";
import "./account.css";

export function glLossNotice(): GlLossView {
  let d: HTMLDialogElement | null = null;
  const text = h("p.confirm-text", { role: "status" });
  const actions = h("div.acct-actions.confirm-actions");
  return {
    waiting() {
      if (d) return;
      d = h("dialog.confirm-dialog.gl-loss", { "aria-label": "Graphics stopped" }) as HTMLDialogElement;
      text.textContent = "Your graphics driver restarted, so the game is paused. Waiting for it to come back.";
      actions.replaceChildren();
      d.append(h("header.acct-head", null, h("h2", null, "Graphics stopped")), h("div.acct-body", null, text, actions));
      // It closes when the picture is back, not on Esc; the game's keys stay out of it.
      d.addEventListener("cancel", (e) => e.preventDefault());
      d.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape") e.preventDefault();
      });
      document.body.append(d);
      d.showModal();
    },
    stuck() {
      if (!d) return;
      text.textContent = "Your graphics driver restarted and the browser hasn't given the game its picture back. Reload to start again. If this keeps happening, Low graphics puts less load on the card.";
      const again = h("button.btn.primary", { type: "button", onclick: () => void reload() }, "Reload");
      actions.replaceChildren(
        h("button.btn", { type: "button", onclick: () => (prefs.update((p) => applyGraphicsPreset(p.graphics, "low")), void reload()) }, "Reload with Low graphics"),
        again,
      );
      again.focus();
    },
    restored() {
      d?.close();
      d?.remove();
      d = null;
    },
  };
}
