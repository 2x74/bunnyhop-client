// Settings on a phone: the touch controls first (touch/panel.ts touchPanel, the same panel the game's tune button
// shows), then the few game settings that matter on one, and a way to all of them. Held sideways the two sit side by
// side; upright they are two words over one box.

import { appRate, appRates, IN_APP, setAppRate } from "../platform/app";
import { notifyHere, notifyOn, onNotifyRefused, setNotify } from "../platform/app-notify";
import { fullscreenSupported } from "../play-lock";
import { graphicsPreset, prefs, PRESET_ORDER, type GraphicsPreset } from "../ui/settings";
import { hapticsHere, hapticsOn, setHaptics } from "../touch/haptics";
import { touchPanel } from "../touch/panel";
import { phonePreset } from "../touch/phone-picture";
import { range, segmented, syncSwitches, toggle } from "../ui/controls";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import type { PhoneHost } from "./host";
import { savedRows } from "./saved";
import { soundRows } from "./sound";
import { viewRows } from "./view";

const PRESET_NAMES: Record<GraphicsPreset, string> = { lowest: "Lowest", low: "Low", medium: "Medium", high: "High" };

if (notifyHere()) onNotifyRefused(() => document.querySelectorAll(".ph-set-rows").forEach(syncSwitches));

/** Sound, graphics, field of view and what the HUD shows: the same preferences as the full Settings. */
export function gameSettings(): HTMLElement {
  const P = () => prefs.get();
  return h(
    "div.ph-set-rows.quick-set",
    null,
    soundRows(),
    segmented<GraphicsPreset | "custom">(
      "Graphics",
      () => graphicsPreset(P().graphics) ?? "custom",
      (v) => v !== "custom" && prefs.update((p) => phonePreset(p.graphics, v)),
      PRESET_ORDER.map((id) => [id, PRESET_NAMES[id]] as [GraphicsPreset, string]),
      { own: false },
    ),
    // The app only: the display's own refresh rates.
    appRates.length ? segmented("Frame rate", () => String(appRate()), (v) => setAppRate(Number(v)), appRates.map((r) => [String(r), String(r)] as [string, string]), { own: false }) : null,
    fullscreenSupported()
      ? toggle("Full screen", () => P().graphics.fullscreen, (v) => prefs.update((p) => (p.graphics.fullscreen = v)))
      : // (An iPhone's Safari has no fullscreen: the home screen icon opens without its bars.)
        matchMedia("(display-mode: browser)").matches && !IN_APP
        ? h("p.ph-set-note", null, "For full screen: Share, then Add to Home Screen")
        : null,
    range("Field of view", () => P().fov, (v) => prefs.update((p) => (p.fov = v)), { min: 75, max: 120, step: 1, unit: "°" }),
    ...savedRows(),
    hapticsHere() ? toggle("Haptics", hapticsOn, setHaptics) : null,
    notifyHere() ? toggle("Record notifications", () => notifyOn("records"), (v) => setNotify("records", v)) : null,
    notifyHere() ? toggle("Friend notifications", () => notifyOn("friends"), (v) => setNotify("friends", v)) : null,
    ...viewRows(),
  );
}

/** `tools`: the section bar's own controls (phone/shell.ts): Controls and Game sit there on a narrow screen. */
export function settingsPane(host: PhoneHost, tools: HTMLElement): HTMLElement {
  type Part = "controls" | "game";
  const controls = h("section.ph-set-part", { id: "ph-set-controls", "aria-label": "Controls" }, h("h3", null, "Controls"), touchPanel());
  const game = h(
    "section.ph-set-part",
    { id: "ph-set-game", "aria-label": "Game" },
    h("h3", null, "Game"),
    gameSettings(),
    h("button.ph-row.ph-link", { type: "button", onclick: () => host.open("settings") }, h("b", null, "All settings"), icon("chevronRight", { size: "1rem" })),
  );
  const root = h("div.ph-set");
  const tab = (p: Part, text: string) => h("button", { type: "button", "data-part": p, "aria-pressed": "false", onclick: () => show(p) }, text);
  const words = h("div.ph-words.ph-set-words", { role: "group", "aria-label": "Settings" }, tab("controls", "Controls"), tab("game", "Game"));
  function show(p: Part): void {
    root.dataset.part = p;
    for (const b of words.querySelectorAll<HTMLElement>("button")) {
      const on = b.dataset.part === p;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
  }
  show("controls");
  tools.append(words);
  root.append(controls, game);
  return root;
}
