// A map's sheet on a phone: its picture, tier and who made it, Play, and its times (phone/board.ts). It covers the
// screen it was opened from. It has a history entry of its own (the address stays, logic.ts placePath), so the phone's
// Back closes it (ui/nav.ts claimNextPop) instead of leaving the site.

import type { MapSummary } from "../api";
import { getPB } from "../pb";
import { tierName } from "../tiers";
import { formatTime } from "../timer";
import { myMedal, myRecord } from "../map-medals";
import { PHONE_STYLE } from "../touch/mode";
import { medalMark } from "../ui/medal";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { tierWord } from "../ui/map-tile";
import { mapAuthor, mapHeartButton, onlineMaps, tierOf, type MapEntry } from "../ui/maps";
import { claimNextPop } from "../ui/nav";
import { mapArt } from "../ui/thumbs";
import { phoneBoard } from "./board";
import { saveButton } from "./saved";

export interface SheetOptions {
  entry: MapEntry;
  online: MapSummary | null;
  /** Where it is drawn: it covers this element. */
  over: HTMLElement;
  onPlay: (name: string) => void;
  /** Closed (by its button, Esc or Back). */
  onClose: () => void;
  /** The sheet may have a history entry (not over a running map, whose Back is the game's). */
  address: boolean;
}

/** State of the history entry a sheet pushed: the map's name. */
export const SHEET_MARK = "phoneSheet";

export function openSheet(o: SheetOptions): { close: () => void } {
  const name = o.entry.name;
  const tier = tierOf(o.entry, o.online);
  const by = mapAuthor(o.entry);
  const pb = getPB(name, PHONE_STYLE);
  const closeBtn = h("button.ph-sheet-close", { type: "button", "aria-label": "Close", onclick: () => close() }, icon("chevronLeft", { size: "1.4rem" }));
  const play = h("button.ph-go", { type: "button", onclick: () => o.onPlay(name) }, icon("play", { size: "1.1rem" }), "Play");
  const sheet = h(
    "div.ph-sheet",
    { role: "dialog", "aria-modal": "true", "aria-label": name },
    h(
      "div.ph-sheet-main",
      null,
      h("div.ph-sheet-art", null, mapArt(name, o.online?.thumbnailUrl ?? o.entry.thumbnail ?? null, { eager: true, size: "hero", className: "ph-sheet-pic" }), closeBtn, saveButton(name)),
      h(
        "div.ph-sheet-info",
        null,
        h("h2", null, name),
        h("p", null, tierWord(tier), tier ? h("span", null, tierName(tier)) : null, by ? h("span.ph-sheet-by", null, by) : null),
        pb ? h("p.ph-sheet-best", null, "Your best ", h("b", null, medalMark(myMedal(name, PHONE_STYLE), { crown: myRecord(name, PHONE_STYLE) }), formatTime(pb.time))) : null,
      ),
      play,
    ),
    phoneBoard({ map: name }),
  );
  void onlineMaps().then((online) => {
    const heart = mapHeartButton(name, online);
    if (heart) sheet.querySelector(".ph-sheet-info")!.append(heart);
  });
  const before = document.activeElement as HTMLElement | null;
  o.over.append(sheet);
  for (const el of o.over.children) if (el !== sheet) (el as HTMLElement).inert = true;
  play.focus({ preventScroll: true });

  // Back.
  if (o.address) {
    if (history.state?.[SHEET_MARK] !== name) history.pushState({ ...history.state, [SHEET_MARK]: name }, "");
    claim();
  }
  /** Back while the sheet is up closes it; a Back that comes after it has gone is the page's, as ever. */
  function claim(): void {
    claimNextPop(() => (sheet.isConnected ? shut() : location.reload()));
  }
  let open = true;
  function shut(): void {
    if (!open) return;
    open = false;
    for (const el of o.over.children) (el as HTMLElement).inert = false;
    sheet.remove();
    removeEventListener("keydown", onKey, true);
    if (before?.isConnected) before.focus({ preventScroll: true });
    o.onClose();
  }
  function close(): void {
    if (!open) return;
    if (o.address && history.state?.[SHEET_MARK] === name) return history.back(); // the claim shuts it
    shut();
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !sheet.isConnected || document.querySelector("dialog[open]")) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  addEventListener("keydown", onKey, true);
  return { close };
}
