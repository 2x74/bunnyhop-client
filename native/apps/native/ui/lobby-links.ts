// Lobby and server links (bunnyhop.lol/?lobby=<code>, /?server=<id>) a friend sent, opened in the game: pasted
// anywhere in the menu, or entered in the chat line while playing alone. Play online has a field for them too.

import { api } from "../../web/src/api";
import { isLobbyRoom, lobbyIdFromParam } from "../../web/src/net/lobby";
import { nativeNavigate } from "./navigation";

const LONGEST_LINK = 512;

/** The room a link opens: a lobby's id, or a server's. Null for any other text (a bare code is for the field). */
export function roomFromLink(text: string): string | null {
  const link = text.trim();
  if (link.length > LONGEST_LINK || !/^(?:https?:\/\/)?(?:www\.)?bunnyhop\.lol\/?\?\S+$/i.test(link)) return null;
  const params = new URL(/^https?:/i.test(link) ? link : `https://${link}`).searchParams;
  const server = params.get("server");
  if (server) return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(server) ? server : null;
  return lobbyIdFromParam(params.get("lobby"));
}

/**
 * Joins the room a link names. A lobby is asked for first (net/lobby.ts goToLobby), so a closed one says so and leaves
 * you where you are. `joining` runs just before the join.
 */
export async function openRoom(room: string, tell: (text: string) => void, joining = () => {}): Promise<void> {
  try {
    if (isLobbyRoom(room)) await api.lobby(room);
    joining();
    nativeNavigate(`/?server=${encodeURIComponent(room)}`);
  } catch (error) {
    tell(
      (error as { status?: number }).status === 404
        ? "That lobby has closed. Ask for a new invite."
        : "Couldn't reach the lobby. Try again in a moment.",
    );
  }
}

const takesText = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || !!target.closest("input, textarea, select, [contenteditable]"));

/** A link pasted with no text field in focus opens the room; anything else pasted there does nothing, as before. */
export function installLobbyPaste(tell: (text: string) => void): void {
  // WebKit only sends a paste to a page without a focused field when the page says it takes one.
  document.addEventListener("beforepaste", (event) => {
    if (!takesText(event.target)) event.preventDefault();
  });
  document.addEventListener("paste", (event) => {
    if (takesText(event.target)) return;
    const room = roomFromLink(event.clipboardData?.getData("text") ?? "");
    if (!room) return;
    event.preventDefault();
    void openRoom(room, tell);
  });
}
