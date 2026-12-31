// Maps kept on this phone (offline/): the button on a map's sheet that saves or removes it, and the rows in Settings.

import { toast } from "../notify";
import { canSave, removeAllMaps, removeMap, savedMaps, savingOn, setSaving } from "../offline/files";
import { saveMap } from "../offline/maps";
import { bytesOf, sizeText } from "../offline/rules";
import { applySaving } from "../offline/shell";
import { toggle } from "../ui/controls";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";

/** Told when what is kept has changed (the map list's Saved word). */
const changed = new Set<() => void>();
export const onSavedChange = (f: () => void): (() => void) => (changed.add(f), () => changed.delete(f));
const tell = () => changed.forEach((f) => f());

/** The map being saved, and how far; a sheet closed and opened again finds it. */
let saving: { name: string; part: number } | null = null;
const listeners = new Set<() => void>();

export function saveButton(name: string): HTMLElement | null {
  if (!savingOn()) return null;
  const b = h("button.ph-sheet-save", { type: "button", hidden: true }) as HTMLButtonElement;
  let kept = false;
  const paint = () => {
    const mine = saving?.name === name ? saving : null;
    b.hidden = false;
    b.disabled = !!saving;
    b.replaceChildren(icon(kept && !mine ? "check" : "download", { size: "1rem" }), mine ? `Saving ${Math.round(mine.part * 100)}%` : kept ? "Saved" : "Save");
    b.setAttribute("aria-label", mine ? "Saving" : kept ? "Remove from this phone" : "Save on this phone");
  };
  const look = () => savedMaps().then((all) => ((kept = all.some((m) => m.name === name)), paint()));
  b.onclick = () => {
    if (kept) return void removeMap(name).then(() => (tell(), look()));
    saving = { name, part: 0 };
    const step = () => listeners.forEach((f) => f());
    step();
    void saveMap(name, (part) => (saving && (saving.part = part), step()))
      .catch(() => toast(`${name} didn't save. Check your connection and the phone's free space.`, { key: "save-map" }))
      .finally(() => ((saving = null), tell(), step()));
  };
  const heard = () => (b.isConnected ? (saving ? paint() : void look()) : listeners.delete(heard));
  void look().then(() => listeners.add(heard));
  return b;
}

/** Settings: the switch, and what the kept maps take. */
export function savedRows(): (HTMLElement | null)[] {
  if (!canSave) return [];
  const text = h("span");
  const clear = h("button.ph-btn", { type: "button", onclick: () => void removeAllMaps().then(paint) }, "Remove all");
  const row = h("div.ph-saved-row", { hidden: true }, text, clear);
  async function paint(): Promise<void> {
    const all = await savedMaps();
    row.hidden = !all.length;
    text.textContent = `${all.length} ${all.length === 1 ? "map" : "maps"}, ${sizeText(bytesOf(all))}`;
    tell();
  }
  void paint();
  return [
    toggle("Save maps on this phone", savingOn, (v) => (setSaving(v), void applySaving().then(paint))),
    row,
  ];
}
