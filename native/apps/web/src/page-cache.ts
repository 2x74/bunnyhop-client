// Old pages in the browser's back/forward cache. Every map is a full page load (menu.ts pickMap, net/mp.ts, "Main
// menu"), and browsers keep the pages you came from frozen, whole, in case you press Back: the map's textures and
// geometry, the WASM memory, the audio buffers. Six maps in a row held 3.7 GB in Chrome, and 1.5 GB without them. The
// price: Back to a map loads it again from the HTTP cache (1 to 3 s), where a kept page was there at once.
//
// A frozen page can't run code to free itself, and one that freed itself on `pagehide` would come back with a dead
// canvas. So the browser does it: a page that is sent a BroadcastChannel message while it is frozen can't be brought
// back as it was, and Chrome and Firefox drop it (Chrome names it "broadcastchannel-message"). Each game page listens
// on one channel and says hello on it as it starts, before it loads its map. Pages open in other tabs ignore it. Back
// and Forward then load the address again, as they always have for a page that isn't kept.
//
// The last page stays until the next game page starts, so Back from another site or a plain page (/privacy) is still
// instant. A page left while it is storing or sending a run (exit-game.ts holdExitFor) hangs up first: it is kept as
// before, and the browser lets its request finish.
//
// DOM-free apart from the defaults (test/page-cache.test.ts).

const CHANNEL = "bunnyhop:page";

type Channel = Pick<BroadcastChannel, "postMessage" | "close"> & { onmessage: ((e: MessageEvent) => unknown) | null };

export interface PageCacheIO {
  /** This page is storing or sending something that a dropped page would cut off. */
  busy: () => boolean;
  open?: () => Channel;
  target?: Pick<EventTarget, "addEventListener">;
}

/** main.ts, once, before the map loads: frees the game pages this browser keeps, and lets later ones free this one. */
export function initPageCache(io: PageCacheIO): void {
  const open = io.open ?? (() => new BroadcastChannel(CHANNEL));
  const target = io.target ?? globalThis;
  let channel: Channel | null = null;
  const listen = () => {
    if (channel) return;
    try {
      channel = open();
      channel.onmessage = () => {}; // only pages with a listener are sent (and so dropped for) a message
    } catch {
      channel = null; // no BroadcastChannel (or storage blocked): the browser keeps pages as it likes
    }
  };
  listen();
  try {
    (channel as Channel | null)?.postMessage(0);
  } catch {
    /* as above */
  }
  target.addEventListener("pagehide", () => {
    if (!channel || !io.busy()) return;
    channel.close();
    channel = null;
  });
  // Back as it was, after such a leave.
  target.addEventListener("pageshow", (e) => void ((e as PageTransitionEvent).persisted && listen()));
}
