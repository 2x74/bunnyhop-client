// Hearts on runs and maps, between the buttons (ui/like.ts) and the server (apps/api src/run-likes.ts, src/map-likes.ts):
// what this page knows about each one's count and your part in it (social/like-sync.ts), the sign-in for guests, and what a
// refusal says. A map's heart goes by mapHeart(name); run ids have no colon.
//
// Boards bring the counts with their rows. Which rows are yours is asked once for the page (GET /me/likes), and only once a
// heart is on screen; the replay viewer asks for its one run.

import { api, ApiError, lastKnownMe } from "../api";
import { toast } from "../notify";
import { appHref } from "../platform/navigation";
import { onAccountChange } from "../ui/account-state";
import { LikeSync, type Answer, type LikeChange, type LikeState } from "./like-sync";

type Painter = (run: string, s: LikeState, how: LikeChange) => void;
let paint: Painter = () => {};
/** ui/like.ts: draws a change on every heart of that run. */
export const setLikePainter = (p: Painter): void => void (paint = p);

const MAP = "map:";
export const mapHeart = (name: string): string => MAP + name;
/** The map of a map's heart, null for a run's. */
export const heartMap = (id: string): string | null => (id.startsWith(MAP) ? id.slice(MAP.length) : null);

/** Answers to your presses, for this tab's next page: longer than any saved list is old. */
const KEEP = "bunnyhop:like-answers";
const KEEP_MS = 15 * 60_000;
function answers(): Map<string, Answer> {
  try {
    const all = JSON.parse(sessionStorage.getItem(KEEP) ?? "[]") as [string, Answer][];
    return new Map(all.filter(([, a]) => Date.now() - a.at < KEEP_MS));
  } catch {
    return new Map(); // storage blocked, or nothing yet
  }
}
function setAnswers(all: [string, Answer][]): void {
  try {
    sessionStorage.setItem(KEEP, JSON.stringify(all));
  } catch {
    /* for this page only */
  }
}

const sync = new LikeSync({
  send: (id, on) => (heartMap(id) === null ? api.setLike(id, on) : api.setMapLike(heartMap(id)!, on)),
  kept: answers(),
  keep: (id, a) => setAnswers([...[...answers()].filter(([x]) => x !== id), [id, a] as [string, Answer]].slice(-50)),
  changed: (run, s, how) => paint(run, s, how),
  refused: (id, e) => {
    const map = heartMap(id) !== null;
    if (e instanceof ApiError && (e.status === 401 || e.code === "signin_required")) return askSignIn(map);
    toast(e instanceof ApiError ? (e.status === 404 ? `This ${map ? "map" : "run"} isn't there any more.` : e.message) : "Couldn't reach the server.", { tone: "bad", key: "like" });
  },
});

/** Signed in to an account. (A guest's hearts would be lost with the browser's cookie, so the server takes none.) */
const account = (): boolean => {
  const u = lastKnownMe();
  return !!u && u.provider !== "guest";
};

function askSignIn(map: boolean): void {
  toast(`Sign in to like ${map ? "maps" : "runs"}.`, { key: "like-signin", action: { label: "Sign in", run: () => void (location.href = api.discordLoginUrl(appHref())) } });
}

let asked = false;
function askMine(): void {
  if (asked || !account() || !api.available()) return;
  asked = true;
  api.myLikes().then(
    (l) => sync.known([...l.runs, ...l.maps.map(mapHeart)]),
    () => (asked = false),
  );
}
let who = lastKnownMe()?.id;
onAccountChange(document.documentElement, () => {
  const id = lastKnownMe()?.id;
  if (id === who) return;
  who = id;
  asked = false;
  setAnswers([]);
  sync.forget();
});

/** A row was read: its count now (`asOf`: then, a saved list's), with your heart in it when the page knows of it. */
export function likesRead(run: string, likes: number, asOf?: number): LikeState {
  askMine();
  return sync.read(run, likes, undefined, asOf);
}

export const likeState = (run: string): LikeState | null => sync.get(run);

/** The one run a replay shows, from the server. `own`: it's yours. Null when it can't be had (the heart stays away). */
export async function loadLike(run: string): Promise<{ state: LikeState; own: boolean } | null> {
  if (!api.available()) return null;
  try {
    const r = await api.runLike(run);
    return { state: sync.read(run, r.likes, r.liked), own: !!r.own };
  } catch {
    return null;
  }
}

/** A press (`on`: only ever to that). False when it's for an account and this is a guest, who is asked to sign in. */
export function pressLike(run: string, on?: boolean): boolean {
  if (!account()) return askSignIn(heartMap(run) !== null), false;
  sync.press(run, on);
  return true;
}
