// What a run shows on a phone: ghosts, the other players, your hands, and the numbers over it. The same preferences as the
// full Settings, in the pause menu's View and in Settings.

import { prefs, type Prefs } from "../ui/settings";
import { toggle } from "../ui/controls";
import { h } from "../ui/dom";

export function viewRows(): HTMLElement[] {
  const P = () => prefs.get();
  const row = (label: string, get: (p: Prefs) => boolean, set: (p: Prefs, v: boolean) => void, when?: () => boolean) =>
    toggle(label, () => get(P()), (v) => prefs.update((p) => set(p, v)), { when });
  const ghosts = () => P().showGhost;
  return [
    row("Ghosts", (p) => p.showGhost, (p, v) => (p.showGhost = v)),
    row("Personal best ghost", (p) => p.ghost.pb, (p, v) => (p.ghost.pb = v), ghosts),
    row("World record ghost", (p) => p.ghost.wr, (p, v) => (p.ghost.wr = v), ghosts),
    row("Ghost trail", (p) => p.ghost.trail, (p, v) => (p.ghost.trail = v), ghosts),
    row("Other players", (p) => p.showPlayers, (p, v) => (p.showPlayers = v)),
    row("Names", (p) => p.ghost.tag || p.tags.players, (p, v) => ((p.ghost.tag = v), (p.tags.players = v))),
    row("Hands and weapon", (p) => p.viewmodel.show, (p, v) => (p.viewmodel.show = v)),
    row("Strafe trainer", (p) => p.hud.layout.strafeTrainer.on, (p, v) => (p.hud.layout.strafeTrainer.on = v)),
    row("Speed", (p) => p.hud.layout.speed.on, (p, v) => (p.hud.layout.speed.on = v)),
    row("Keys", (p) => p.hud.layout.keys.on, (p, v) => (p.hud.layout.keys.on = v)),
    row("FPS", (p) => p.hud.layout.fps.on, (p, v) => (p.hud.layout.fps.on = v)),
  ];
}

/** The pause menu's View. */
export const viewPanel = (): HTMLElement => h("div.ph-view-panel.quick-set", null, ...viewRows());
