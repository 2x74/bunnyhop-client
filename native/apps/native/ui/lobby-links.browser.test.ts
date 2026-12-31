import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { chromium, webkit, type Page } from "playwright";

// A private lobby's invite link, opened in the built menu every way there is: the field under Play online, a paste
// anywhere in the menu, a link in the chat, and the chat line while playing alone. Nothing leaves the machine.
const engine = process.env.NATIVE_UI_ENGINE === "webkit" ? webkit : chromium;
const LOBBY = "p-abcde23456",
  LINK = "https://bunnyhop.lol/?lobby=abcde23456",
  CLOSED = "https://bunnyhop.lol/?lobby=zzzzz23456";

async function open() {
  const html = await readFile(new URL("../../../target/native-menu/menu.html", import.meta.url), "utf8"),
    browser = await engine.launch({ headless: true }),
    page = await browser.newPage({ viewport: { width: 1280, height: 720 } }),
    errors: string[] = [],
    rooms: string[] = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    Object.assign(window, {
      sent,
      webkit: { messageHandlers: { bunnyhop: { postMessage: (m: unknown) => sent.push(m) } } },
    });
    localStorage.setItem("bunnyhop:onboarded", "1");
  });
  await page.routeWebSocket("**/*", (socket) => {
    rooms.push(socket.url());
    socket.close();
  });
  await page.route("https://bunnyhop.lol/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const answer = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/lobby-links") return route.fulfill({ contentType: "text/html", body: html });
    if (path === "/api/me") return answer(200, { id: "me", name: "Hopper", guest: true });
    if (path === `/api/lobbies/${LOBBY}`)
      return answer(200, { id: LOBBY, name: "A lobby", map: "bhop_eazy", changing: null, players: 1, max: 16 });
    if (path.startsWith("/api/lobbies/")) return answer(404, { error: "lobby_closed" });
    return answer(503, { error: "offline_fixture" });
  });
  await page.goto("https://bunnyhop.lol/lobby-links");
  await page.waitForFunction(() => !!window.bunnyhopNativeMenu);
  /** The room the menu connects to after `act`. */
  const joined = async (act: () => Promise<unknown>) => {
    rooms.length = 0;
    await act();
    for (let tries = 0; !rooms.length && tries < 50; tries++) await page.waitForTimeout(50);
    return rooms[0] ?? null;
  };
  return { browser, page, errors, rooms, joined };
}

const show = (page: Page, url: string) =>
  page.evaluate((u) => window.dispatchEvent(new CustomEvent("bunnyhop:navigate", { detail: { url: u } })), url);
/** A real paste event with `text`, where the focus is; true when the page took it. */
const paste = (page: Page, text: string) =>
  page.evaluate((value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", value);
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    return !(document.activeElement ?? document.body).dispatchEvent(event);
  }, text);

test("a lobby link joins its lobby from the field, a paste, the chat line and a chat link", async () => {
  const { browser, page, errors, joined } = await open();
  try {
    expect(await joined(() => paste(page, LINK))).toContain(LOBBY);
    if (engine === chromium) {
      // The keys themselves, with nothing in focus.
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.evaluate((text) => navigator.clipboard.writeText(text), LINK);
      expect(await joined(() => page.keyboard.press("Control+V"))).toContain(LOBBY);
    }
    expect(await joined(() => paste(page, `  bunnyhop.lol/?server=${LOBBY}&map=bhop_eazy\n`))).toContain(LOBBY);
    expect(await joined(() => page.evaluate((url) => window.bunnyhopNativeMenu.onChatLink?.(url), LINK))).toContain(
      LOBBY,
    );
    await page.evaluate(() => window.dispatchEvent(new Event("bunnyhop:account")));
    await show(page, "https://bunnyhop.lol/servers");
    const field = page.locator(".srv-lobby-code");
    await field.fill(LINK);
    expect(await joined(() => field.press("Enter"))).toContain(LOBBY);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 30_000);

test("a link in the chat line joins when alone; a closed lobby says so and joins nothing", async () => {
  const { browser, page, errors, rooms, joined } = await open();
  try {
    const say = (text: string) => page.evaluate((value) => window.bunnyhopNativeMenu.onChatSubmit?.(value), text);
    expect(await joined(() => say(LINK))).toContain(LOBBY);
    await page.reload();
    await page.waitForFunction(() => !!window.bunnyhopNativeMenu);
    rooms.length = 0;
    expect(await paste(page, CLOSED)).toBe(true);
    await page.waitForFunction(() => document.body.innerText.includes("That lobby has closed. Ask for a new invite."));
    await say(CLOSED);
    await page.waitForFunction(() =>
      (window as unknown as { sent: unknown[] }).sent.some((m) => JSON.stringify(m).includes("That lobby has closed")),
    );
    expect(rooms).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 30_000);

test("a paste in a text field, other text and other sites open nothing", async () => {
  const { browser, page, errors, rooms } = await open();
  try {
    for (const text of [
      "hello",
      "https://example.com/?lobby=abcde23456",
      "https://bunnyhop.lol.evil.com/?lobby=abcde23456",
      "https://bunnyhop.lol/?lobby=nope",
      "abcde23456",
    ])
      expect(await paste(page, text)).toBe(false);
    await show(page, "https://bunnyhop.lol/servers");
    await page.locator(".srv-lobby-code").focus();
    expect(await paste(page, LINK)).toBe(false);
    await page.waitForTimeout(300);
    expect(rooms).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 30_000);
