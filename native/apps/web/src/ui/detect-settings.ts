// Settings → Graphics → Detect best settings: the first visit's auto-pick (gfx-auto.ts bestPreset: by graphics chip and
// device memory) on demand. It says what it found and why, what the preset would change, and changes nothing until
// the player confirms. The benchmark's results offer the same (bench/view.ts).

import { nativeClient } from "../client-bridge";
import { APP_GPU_FIX } from "../gpu-help";
import { bestPreset, type DetectReason } from "../gfx-auto";
import { gpuInfo } from "../gpu-info";
import { gpuLabel } from "../bench/env";
import { toast } from "../notify";
import { modal } from "./account-panel";
import { h } from "./dom";
import { icon } from "./icons";
import { confirmDialog } from "./settings-transfer";
import { applyGraphicsPreset, graphicsPreset, prefs, type GraphicsPreset } from "./settings";
import { changeText, presetChanges, PRESET_NAME, type PresetChange } from "./preset-changes";

export { presetChanges } from "./preset-changes";
import "./account.css";
import "./settings.css";

/** Asks, then switches to `preset`. Resolves whether it did. */
export async function switchPreset(preset: GraphicsPreset, changes: PresetChange[]): Promise<boolean> {
  if (!(await confirmDialog({ title: `Switch to ${PRESET_NAME[preset]}?`, body: `This changes: ${changeText(changes)}`, confirm: `Use ${PRESET_NAME[preset]}` }))) return false;
  prefs.update((p) => applyGraphicsPreset(p.graphics, preset));
  toast(changes.some((c) => c.reload) ? `Graphics on ${PRESET_NAME[preset]}. Antialiasing changes after a reload.` : `Graphics on ${PRESET_NAME[preset]}.`, { ms: 5000 });
  return true;
}

/** The reason in words, about `gpu` (a short name). */
export function reasonText(reason: DetectReason, gpu: string, memory?: number): string {
  const chip = gpu || "This graphics chip";
  switch (reason) {
    case "software":
      if (nativeClient()) return `${chip} means the game is drawing without your graphics card (software rendering). Only Lowest runs well like that. ${APP_GPU_FIX}`;
      return `${chip} means your browser is drawing without your graphics card (software rendering). Only Lowest runs well like that; turning on hardware acceleration in your browser's settings helps far more.`;
    case "weak":
      return `${chip} is a low-power graphics chip, like a phone's or a Chromebook's.`;
    case "memory2":
      return `This device reports ${memory ?? 2} GB of memory or less.`;
    case "integrated":
      return `${chip} is integrated graphics, shared with the processor.`;
    case "memory4":
      return `This device reports ${memory ?? 4} GB of memory.`;
    case "capable":
      return `${chip} is a dedicated graphics card or Apple silicon.`;
    case "unknown":
      return `Your browser doesn't say which graphics chip this is (${gpu || "hidden"}), so there's nothing to go on: High, the default.`;
    case "no-webgl":
      return "The game couldn't read which graphics chip this is.";
  }
}

/** The dialog: what it found, the preset, what would change; Use only when it differs. */
export function openDetectSettings(): void {
  const renderer = gpuInfo(true)?.renderer ?? "";
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  const { preset, reason } = bestPreset(renderer, memory);
  const current = graphicsPreset(prefs.get().graphics);
  const changes = presetChanges(preset);
  const name = PRESET_NAME[preset];
  const d = modal("acct-dialog confirm-dialog detect-dialog", "Detect best settings");
  const same = current === preset;
  const use = h("button.btn.primary", { type: "button", onclick: () => {
    prefs.update((p) => applyGraphicsPreset(p.graphics, preset));
    toast(changes.some((c) => c.reload) ? `Graphics on ${name}. Antialiasing changes after a reload.` : `Graphics on ${name}.`, { ms: 5000 });
    d.close();
  } }, `Use ${name}`);
  const keep = h("button.btn", { type: "button", onclick: () => d.close() }, same ? "OK" : "Keep mine");
  d.append(
    h("header.acct-head", null, h("h2", null, "Detect best settings"), h("button.acct-close", { type: "button", "aria-label": "Close", onclick: () => d.close() }, icon("close"))),
    h(
      "div.acct-body",
      null,
      h("p.confirm-text", null, reasonText(reason, gpuLabel(renderer), memory), " ", h("b", null, same ? `You're on ${name} already.` : `Suggested: ${name}.`)),
      same ? null : h("p.confirm-text", null, `You're on ${current ? PRESET_NAME[current] : "custom settings"}. ${name} changes: ${changeText(changes)}`),
      h("p.confirm-text.dim", null, "The same rule a first visit uses, by graphics chip and memory: not a measurement. The benchmark measures."),
      h("div.acct-actions.confirm-actions", null, keep, same ? null : use),
    ),
  );
  d.showModal();
  (same ? keep : use).focus();
}
