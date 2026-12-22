// Sending a run (apps/api src/run-cards.ts). Two ways in, one dialog:
//   openSendRun({ run })        a run, and who gets it: friends and the player search. Your own run can go out as a
//                               challenge ("beat this run") to anyone; as a run to look at it goes to friends. Its link and
//                               its picture (the same card, /og/run/<id>.jpg) are at the bottom, for outside.
//   openSendRun({ to })         a player, and which of your runs they have to beat: maps you both played first.

import { api, ApiError, type ApiPlayer } from "../api";
import { toast, whisper } from "../notify";
import { publicOrigin } from "../platform/env";
import { syncPBs, verifiedPBs } from "../pb";
import { styleLabel } from "../styles";
import { formatTime } from "../timer";
import { openAccount } from "../ui/account-state";
import { openDialog, type OpenDialog } from "../ui/dialog";
import { h } from "../ui/dom";
import { icon } from "../ui/icons";
import { nameAttrs, nameMarks } from "../ui/marks";
import { runArt } from "../ui/run-art";
import { runUrl, shareWithToast } from "../ui/share";
import { trackName } from "../zones";
import { avatar } from "./avatar";
import { whereText } from "./dock";
import { challengeRuns, type Mine, type SendRun } from "./challenge-runs";
import { liveSearch } from "./search";
import { friendById, friendsView, myPlayerId, onFriends, refreshFriends } from "./state";
import "./dock.css";
import "./send-run.css";

export type { SendRun };

type Person = Pick<ApiPlayer, "id" | "name" | "avatarUrl"> & Partial<ApiPlayer>;

const boardOf = (r: { style: string; track: number }) => [r.track ? trackName(r.track) : "", styleLabel(r.style)].filter(Boolean).join(", ");
const why = (e: unknown) => (e instanceof ApiError ? e.message : "Couldn't reach the server.");
const place = (r: { rank?: number | null; players?: number | null }) => (r.rank ? h("span.sr-place", null, r.rank === 1 ? "WR" : `#${r.rank}`, r.rank > 1 && r.players ? h("small", null, ` of ${r.players.toLocaleString("en-US")}`) : null) : null);

/** The run being sent, as its card. */
const runHead = (r: SendRun) =>
  h(
    "div.sr-run",
    null,
    runArt(r.map, "sr-art"),
    h("div.sr-run-text", null, h("b.sr-map", null, r.map), h("span.sr-board", null, [boardOf(r), r.by].filter(Boolean).join(", ")), h("p.sr-time", null, h("b", null, formatTime(r.time)), place(r))),
  );

/** A send button: Sending, then Sent for good; a refusal says why and can be tried again. */
function sendButton(label: string, send: () => Promise<unknown>, title: string): HTMLButtonElement {
  const b = h("button.btn.btn-sm.sr-send", { type: "button", title }, label) as HTMLButtonElement;
  b.onclick = async () => {
    b.disabled = true;
    b.textContent = "Sending";
    try {
      await send();
      b.textContent = "Sent";
      b.classList.add("is-sent");
    } catch (e) {
      b.disabled = false;
      b.textContent = label;
      toast(why(e), { tone: "bad", key: "send-run" });
    }
  };
  return b;
}

const person = (p: Person, button: HTMLElement) => {
  const f = friendById(p.id);
  return h(
    `li.fd-row.sr-person${f?.where ? ".on" : ""}`,
    { "data-id": p.id },
    h("span.fd-main.fd-static", null, h("span.fd-avw", null, avatar(p), f ? h("i.fd-dot", { "aria-hidden": "true" }) : null), h("span.fd-txt", null, h("span.fd-name", null, h("b", nameAttrs(p), p.name), nameMarks(p)), f ? h("small", null, whereText(f.where, f.lastSeen)) : null)),
    button,
  );
};

/** Guests can't send: the way in instead of the list. */
const signIn = (d: () => OpenDialog) =>
  h("div.sr-signin", null, h("p", null, "Save your account to send runs to other players."), h("button.btn.primary", { type: "button", onclick: () => (d().close(), openAccount("save")) }, "Save progress"));

let open: OpenDialog | null = null;

export function openSendRun(o: { run: SendRun; to?: Person; challenge?: boolean } | { to: Person; run?: undefined }): void {
  open?.close();
  if (o.run) sendTo(o.run, o.to ?? null, !!o.challenge);
  else pickRun(o.to);
}

// --- a run, and who gets it

function sendTo(run: SendRun, to: Person | null, challenge: boolean): void {
  let asChallenge = challenge && run.mine;
  const list = h("ul.fd-list.sr-list", { "aria-live": "polite" });
  const sent = new Map<string, HTMLButtonElement>();
  const button = (p: Person) => {
    const key = `${asChallenge}:${p.id}`;
    const have = sent.get(key);
    if (have) return have;
    const c = asChallenge;
    const b = sendButton(c ? "Challenge" : "Send", () => api.sendRun(p.id, run.runId, c), c ? `Ask ${p.name} to beat this run` : `Send ${p.name} this run`);
    sent.set(key, b);
    return b;
  };
  let found: ApiPlayer[] | null = null;
  let note: string | null = null;
  const draw = () => {
    const v = friendsView();
    const friends = [...(v?.friends ?? [])].sort((a, b) => Number(!!b.where) - Number(!!a.where) || (b.lastSeen ?? 0) - (a.lastSeen ?? 0) || a.name.localeCompare(b.name));
    // Without a search: who it's for, then your friends. A run to look at only goes to friends.
    const people: Person[] = found ? found.filter((p) => asChallenge || friends.some((f) => f.id === p.id)) : [...(to ? [to] : []), ...friends.filter((f) => f.id !== to?.id)];
    const empty = note ?? (found ? (asChallenge ? "Nobody by that name" : "No friend by that name") : v ? (asChallenge ? "Find a player to challenge." : "Friends show up here once you follow each other.") : "Loading");
    list.replaceChildren(...(people.length ? people.map((p) => person(p, button(p))) : [h("li.fd-empty", null, empty)]));
  };
  const search = liveSearch<ApiPlayer>(
    async (q, signal) => (await api.searchPlayers(q, { signal })).filter((p) => p.id !== myPlayerId()),
    (st) => {
      note = st.k === "error" ? "Couldn't search. Try again in a moment." : null;
      if (st.k === "loading") return;
      found = st.k === "done" ? st.items : st.k === "error" ? [] : null;
      draw();
    },
  );
  const field = h("input.fd-search", { type: "search", placeholder: "Find a player", "aria-label": "Find a player by name", maxlength: "20", autocomplete: "off" }) as HTMLInputElement;
  field.addEventListener("input", () => search.input(field.value));
  const modes = run.mine ? h("div.seg.sr-modes", { role: "group", "aria-label": "What to send" }) : null;
  const drawModes = () =>
    modes?.replaceChildren(
      ...([[true, "Challenge them to beat it"], [false, "Just show it"]] as const).map(([c, label]) =>
        h(`button${c === asChallenge ? ".on" : ""}`, { type: "button", "aria-pressed": String(c === asChallenge), onclick: () => ((asChallenge = c), drawModes(), draw()) }, label),
      ),
    );
  const guest = () => friendsView()?.canMessage === false;
  const people = h("div.sr-people");
  const drawPeople = () => {
    if (guest()) return people.replaceChildren(signIn(() => open!));
    people.replaceChildren(...[modes, h("div.fd-finder", null, h("span.fd-search-i", { "aria-hidden": "true" }, icon("search")), field), list].filter((x) => !!x));
    draw();
  };
  drawModes();
  drawPeople();
  let was = guest();
  const off = onFriends(() => (guest() === was ? !guest() && draw() : ((was = guest()), drawPeople())));
  if (!friendsView()) void refreshFriends();
  open = openDialog({
    cls: "sr-dialog",
    title: run.mine ? "Send your run" : "Send this run",
    body: [runHead(run), people, outside(run)],
    onClose: () => (off(), search.cancel(), (open = null)),
  });
  if (matchMedia("(pointer: fine)").matches && !to && !guest()) field.focus({ preventScroll: true });
}

/** The same card outside the game: its page's link, and its picture. */
function outside(run: SendRun): HTMLElement {
  const url = `${publicOrigin()}/og/run/${encodeURIComponent(run.runId)}.jpg`;
  const picture = async () => {
    const r = await fetch(url);
    if (!r.ok || !(r.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("no picture");
    return r.blob();
  };
  const act = (label: string, run: (b: HTMLButtonElement) => Promise<unknown>) => {
    const b = h("button.btn.btn-sm", { type: "button" }, label) as HTMLButtonElement;
    b.onclick = async () => {
      b.disabled = true;
      try {
        await run(b);
      } catch {
        toast("Couldn't get the picture. The link still works.", { tone: "bad", key: "send-run" });
      }
      b.disabled = false;
    };
    return b;
  };
  return h(
    "div.sr-outside",
    null,
    act("Copy link", (b) => shareWithToast({ url: runUrl(run.runId), title: `${run.map} · bunnyhop.lol` }, "Link copied", b)),
    typeof ClipboardItem === "function" && !!navigator.clipboard?.write
      ? act("Copy picture", async (b) => {
          // Browsers take PNG on the clipboard; the promise keeps the click's permission while the picture loads.
          await navigator.clipboard.write([new ClipboardItem({ "image/png": picture().then(asPng) })]);
          whisper("Copied", { at: b });
        })
      : null,
    act("Save picture", async () => {
      const a = h("a", { href: URL.createObjectURL(await picture()), download: `${run.map}-${formatTime(run.time).replace(/[:.]/g, "-")}.jpg` }) as HTMLAnchorElement;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    }),
  );
}

async function asPng(jpg: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(jpg);
  const c = h("canvas", { width: bmp.width, height: bmp.height }) as HTMLCanvasElement;
  c.getContext("2d")!.drawImage(bmp, 0, 0);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no png"))), "image/png"));
}

// --- a player, and which of your runs

const ROWS = 30;

function pickRun(to: Person): void {
  const list = h("ul.sr-list.sr-runs", { "aria-live": "polite" });
  const field = h("input.fd-search", { type: "search", placeholder: "Find a map", "aria-label": "Find a map", maxlength: "64", autocomplete: "off" }) as HTMLInputElement;
  let runs: Mine[] | null = null;
  const buttons = new Map<string, HTMLButtonElement>();
  const row = (r: Mine) => {
    let b = buttons.get(r.runId);
    if (!b) buttons.set(r.runId, (b = sendButton("Challenge", () => api.sendRun(to.id, r.runId, true), `Ask ${to.name} to beat ${formatTime(r.time)} on ${r.map}`)));
    return h(
      "li.sr-row",
      null,
      runArt(r.map),
      h("div.sr-row-text", null, h("b.sr-map", null, r.map), h("span.sr-board", null, h("b", null, formatTime(r.time)), " ", boardOf(r)), r.theirs === null ? null : h("span.sr-gap", null, `${to.name} is ${(r.theirs - r.time).toFixed(3)} behind`)),
      b,
    );
  };
  const draw = () => {
    if (!runs) return list.replaceChildren(h("li.fd-empty", null, "Loading"));
    const q = field.value.trim().toLowerCase();
    const hit = runs.filter((r) => !q || r.map.toLowerCase().includes(q));
    list.replaceChildren(...(hit.length ? hit.slice(0, ROWS).map(row) : [h("li.fd-empty", null, q ? "None of your runs match." : `Finish a map first, or beat one of ${to.name}'s times.`)]));
  };
  field.addEventListener("input", draw);
  const guest = friendsView()?.canMessage === false;
  open = openDialog({
    cls: "sr-dialog",
    title: `Challenge ${to.name}`,
    body: guest
      ? [signIn(() => open!)]
      : [h("p.sr-lede", null, "Pick a run for them to beat. They get five days."), h("div.fd-finder", null, h("span.fd-search-i", { "aria-hidden": "true" }, icon("search")), field), list],
    onClose: () => (open = null),
  });
  if (guest) return;
  draw();
  const all = () => verifiedPBs().map((pb): SendRun => ({ runId: pb.runId, map: pb.map, style: pb.style, track: pb.track ?? 0, time: pb.time, rank: pb.rank, players: pb.players, mine: true }));
  void Promise.all([syncPBs().catch(() => {}), api.playerCommon(to.id).catch(() => null)]).then(([, common]) => {
    runs = challengeRuns(all(), common);
    draw();
    if (matchMedia("(pointer: fine)").matches) field.focus({ preventScroll: true });
  });
}
