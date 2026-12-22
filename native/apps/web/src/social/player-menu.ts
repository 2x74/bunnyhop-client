// A right-click (a long press on Android, the menu key on a focused name) on any player's name or picture: follow,
// message, challenge, compare and mute without opening their profile first. The names are the ones with a hover card
// (ui/hover-card.ts hoverCardFor), so it works on boards, ranks, chat, rooms, the friends list and the inbox alike.
// Shift keeps the browser's own menu.

import { api, type ApiPlayer } from "../api";
import { navigate } from "../ui/nav";
import { friendActs, openFriendChat } from "./dock";
import { openMenu, type MenuItem } from "./menu";
import { openSendRun } from "./send-run";
import { followState, followsYou, friendById, friendsView, isMuted, myPlayerId, setFollow, setMute } from "./state";
import "./dock.css";

type Person = Pick<ApiPlayer, "id" | "name" | "avatarUrl"> & Partial<ApiPlayer>;

export function playerMenuItems(p: Person): MenuItem[] {
  const s = followState(p.id);
  const f = friendById(p.id);
  // Where a friend is decides Join, Spectate, Invite, Ask to join and Race, as on their row in the friends list.
  const acts = f ? [friendActs(f).main, ...friendActs(f).more].filter((a) => !!a && a.label !== "Message" && a.label !== "Profile") : [];
  return [
    { label: "Profile", run: () => navigate({ screen: "profile", id: p.id }) },
    s ? null : { label: followsYou(p.id) ? "Follow back" : "Follow", run: () => void setFollow(p.id, true, { who: p }) },
    f && friendsView()?.canMessage ? { label: "Message", run: () => openFriendChat(p.id) } : null,
    ...acts.map((a) => ({ label: a!.label, title: a!.title, run: a!.run })),
    { label: "Challenge", run: () => openSendRun({ to: p }) },
    { label: "Compare", run: () => navigate({ screen: "profile", id: p.id, tab: "compare" }) },
    s ? { label: isMuted(p.id) ? "Unmute" : "Mute", title: isMuted(p.id) ? undefined : "No badges or notices from them. They aren't told.", run: () => void setMute(p, !isMuted(p.id)) } : null,
    s ? { label: "Unfollow", tone: "bad", run: () => void setFollow(p.id, false, { who: p }) } : null,
  ];
}

export function openPlayerMenu(el: HTMLElement, p: Person, at: { x: number; y: number }, keys: boolean): void {
  if (!api.available() || p.id === myPlayerId()) return void navigate({ screen: "profile", id: p.id });
  openMenu(el, playerMenuItems(p), { label: p.name, at }, keys);
}
