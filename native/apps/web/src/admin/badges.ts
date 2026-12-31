// The rail's numbers: what waits on staff, per section. Read by the shell, so nothing here pulls a page's code in.
// A number that changes rolls to its new value (ui.ts odometer); one that stays the same is left alone.

import { api } from "./core";
import { setOdometer } from "./ui";

function setBadge(id: string, count: number, title: string): void {
  const b = document.getElementById(id);
  if (!b) return;
  const roll = !b.hidden;
  b.hidden = count <= 0;
  setOdometer(b, count, (v) => (v > 99 ? "99+" : String(v)), roll);
  b.title = title;
}

/** Queue: everything waiting. */
export const setQueueBadge = (count: number) => setBadge("queue-badge", count, `${count} waiting`);
/** Inbox: tickets waiting on staff (new, or the player replied and nobody has dealt with it yet). */
export const setFeedbackBadge = (count: number) => setBadge("fb-badge", count, `${count} waiting: new, or the player replied`);
/** Boards: stage zones Contributors sent that wait on zones.review (Boards → Stage zones). */
export const setZonesBadge = (count: number) => setBadge("zones-badge", count, `${count} stage zone proposal${count === 1 ? "" : "s"} waiting`);

export async function refreshFeedbackBadge(): Promise<void> {
  try {
    const c = await api<{ new: number; waiting?: number }>("/admin/feedback/count");
    setFeedbackBadge(c.waiting ?? c.new);
  } catch {
    /* badge only */
  }
}

type Totals = Record<string, { total?: number } | number | undefined>;
/** Everything on the Queue's list, whichever kinds the viewer gets. */
export const queueTotal = (q: object) => Object.values(q as Totals).reduce<number>((sum, k) => sum + (typeof k === "object" ? (k?.total ?? 0) : 0), 0);

let lastBadge = 0;
/** Away from the Queue: its list is a few hundred rows read, so every five minutes at most unless `force`. */
export async function refreshQueueBadge(force = false): Promise<void> {
  if (!force && Date.now() - lastBadge < 300_000) return;
  lastBadge = Date.now();
  try {
    const [main, names] = await Promise.all([api<object>("/admin/queue?part=main"), api<object>("/admin/queue?part=names")]);
    setQueueBadge(queueTotal({ ...main, names: (names as { names?: { total: number } }).names }));
  } catch {
    /* badge only */
  }
}
