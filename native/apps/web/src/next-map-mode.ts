// The result's two ways on: the restart key goes again, Enter goes to the next map (next-maps.ts picks it). main.ts calls
// startNextMapMode() once the session exists; it shows only after a finish that counts, on your own: not in a room, a
// race, a gauntlet, a tutorial lesson or practice, and not while a set is being played in order (queue-mode.ts has its
// own next map then). It never moves on by itself.
//
// Nothing is asked of the server at a finish. The map list and its records are read while you play; who is just ahead of
// you is said only when a board that was already read shows it. Leaving waits only until the run is safe
// (upload-leave.ts).

import { behindOf, type Behind } from "./board-place";
import { currentRace } from "./net/presence";
import { isTextField } from "./input";
import { leaveUploads } from "./upload-leave";
import { boardsInHand } from "./shared-reads";
import { allowLeave } from "./play-lock";
import { openMap } from "./menu";
import { readQueue } from "./map-queue";
import { offersNextMap } from "./next-maps";
import { onlineMaps, fetchMapIndex } from "./ui/maps";
import { pickNextMaps, type TileMap } from "./ui/map-tile";
import { uiHidden } from "./ui/hide-ui";
import { uploadStore } from "./upload-store";
import type { MapSummary } from "./api";
import type { RunSession } from "./session";
import type { SubmissionView } from "./hud";

/** The map list waits this long after the map opens, so it never competes with the first seconds of play. */
const READ_AFTER_MS = 5000;

export function startNextMapMode(o: { session: RunSession; map: string; gauntlet: boolean; bound: (code: string) => boolean }): void {
  const s = o.session;
  type Known = { index: Parameters<typeof pickNextMaps>[0]; online: Map<string, MapSummary> | null };
  let known: Known | null = null;
  let style = "";
  let reading: Promise<void> | null = null;
  const read = (): Promise<void> => {
    if (known && style === s.runStyle) return Promise.resolve();
    style = s.runStyle;
    return (reading = Promise.all([fetchMapIndex(), onlineMaps(style)]).then(([index, online]) => void (known = { index, online })).catch(() => {}));
  };
  const idle = "requestIdleCallback" in window ? (f: () => void) => void requestIdleCallback(f, { timeout: 5000 }) : (f: () => void) => f();
  setTimeout(() => idle(() => void read()), READ_AFTER_MS);

  /** The finished run last looked at. */
  let handled: unknown = null;
  let unlisten: (() => void) | null = null;

  const prev = s.onSubmission;
  s.onSubmission = (st: SubmissionView) => {
    prev?.(st);
    const run = s.lastRun;
    if (!run || run === handled || s.timer.status !== "finished") return;
    handled = run;
    unlisten?.();
    const t = s.timer;
    const q = readQueue();
    const kind = {
      practice: !!run.practice || s.unranked,
      multiplayer: s.multiplayer,
      racing: currentRace({ map: o.map, style: s.runStyle, track: t.track }) !== null,
      gauntlet: o.gauntlet,
      queued: q?.maps[q.at] === o.map,
    };
    if (!offersNextMap(kind) || !s.hud.cardShown) return;
    const still = () => s.lastRun === run && s.timer.status === "finished" && s.hud.cardShown;
    const time = t.time();
    const behind = s.hud.cardIsPB ? boardsInHand(o.map, s.runStyle, t.track).reduce<Behind | null>((b, lb) => b ?? behindOf(lb, time), null) : null;
    const show = () => offer(still, behind);
    show();
    // The list wasn't read yet (a very quick finish): the next map joins the card when it is.
    if (!known || style !== s.runStyle) void (reading ?? read()).then(() => still() && show());
  };

  function offer(still: () => boolean, behind: Behind | null): void {
    // Enter bound to something else (a CS config's messagemode, a buy bind) keeps doing that.
    const free = !o.bound("Enter");
    const next: TileMap | null = free && known ? (pickNextMaps(known.index, known.online, 1, { skip: o.map, cleared: s.timer.track === 0 ? [o.map] : [] }).maps[0] ?? null) : null;
    s.hud.setCardNext({ map: next, behind });
    unlisten?.();
    if (!next) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Enter" && e.code !== "NumpadEnter") return;
      if (!still()) return unlisten?.();
      if (e.code !== "Enter" && o.bound(e.code)) return; // (numpad Enter with a bind of its own keeps it)
      if (e.repeat || uiHidden() || isTextField(e.target) || document.body.classList.contains("menu-open")) return;
      e.preventDefault();
      e.stopPropagation();
      unlisten?.();
      void leave(next.name, still);
    };
    addEventListener("keydown", onKey, true);
    unlisten = () => {
      removeEventListener("keydown", onKey, true);
      unlisten = null;
    };
  }

  async function leave(map: string, still: () => boolean): Promise<void> {
    // (A few milliseconds: the run is stored as soon as it ends. Longer only where the browser stores nothing.)
    const slow = setTimeout(() => s.hud.toast("Sending your run first.", 8000, "next-map"), 300);
    await leaveUploads(uploadStore);
    clearTimeout(slow);
    if (!still()) return; // restarted meanwhile: stays here
    allowLeave();
    openMap(map);
  }
}
