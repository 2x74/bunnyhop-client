// Notifications, in the phone app only. The app asks the server now and then while it isn't open (GET /me/app-news) and
// shows what is new; which kinds is chosen here and kept by the app, because the page isn't running then. The phone asks
// the player for permission when the first kind goes on, and says so when it was refused.

import { toast } from "../notify";
import { app, appCan, onApp } from "./app";

/** The server's kinds (apps/api src/app-news.ts). */
export const NEWS_KINDS = ["records", "friends"] as const;
export type NewsKind = (typeof NEWS_KINDS)[number];

export const notifyHere = (): boolean => appCan("notify") && appCan("notified");

const read = () => new Set(app.notified().split(",").filter(Boolean));
export const notifyOn = (kind: NewsKind): boolean => read().has(kind);

export function setNotify(kind: NewsKind, on: boolean): void {
  const kinds = read();
  if (on) kinds.add(kind);
  else kinds.delete(kind);
  app.notify([...kinds].join(","));
}

/** `redraw`: the phone said no, so the switches are off again. */
export function onNotifyRefused(redraw: () => void): void {
  onApp((e) => {
    if (e.type !== "notify") return;
    redraw();
    toast("Notifications are off for bunnyhop.lol in the phone's settings.", { key: "app-notify" });
  });
}
