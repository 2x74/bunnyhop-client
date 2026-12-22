// The chat key on screen for a player's first rooms ("Press Y to chat", under the chat log): the arrival line that says
// it scrolls away. Gone for good once they open the chat, or after MAX_ROOMS rooms. A map change or a reload in the
// same room is the same visit. Pure bookkeeping; the line itself is ChatBox's (net/hud.ts setKeyLine).

const KEY = "bunnyhop:chat-key-hint";
const ROOM_KEY = "bunnyhop:chat-key-room";
const MAX_ROOMS = 3;

type Store = Pick<Storage, "getItem" | "setItem">;
interface Stores {
  local: Store;
  session: Store;
}
const page = (): Stores => ({ local: localStorage, session: sessionStorage });

export const chatKeyLine = (key: string | null): string => (key ? `Press ${key} to chat` : "Set a chat key in Settings → Keys to chat");

/** Joined `room`: whether to show the line now (counts the visit). */
export function chatKeyHintDue(room: string, stores: () => Stores = page): boolean {
  try {
    const { local, session } = stores();
    const v = local.getItem(KEY);
    if (v === "done") return false;
    const visits = Number(v) || 0;
    if (session.getItem(ROOM_KEY) === room) return visits <= MAX_ROOMS;
    session.setItem(ROOM_KEY, room);
    if (visits <= MAX_ROOMS) local.setItem(KEY, String(visits + 1));
    return visits < MAX_ROOMS;
  } catch {
    return false; // storage full: rather no line than one that never goes
  }
}

/** The player opened the chat: they know the key. */
export function chatKeyKnown(stores: () => Stores = page): void {
  try {
    const { local } = stores();
    if (local.getItem(KEY) !== "done") local.setItem(KEY, "done");
  } catch {
    /* storage full: the visits still run out */
  }
}
