import { expect, test } from "bun:test";
import { chromium, type Page } from "playwright";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { nativeProfileFixture } from "./profile-fixture";

// The pause menu's This map tab (web ui/pause-map.ts with the native host's tracks, styles and timescale beside it), the
// style guide, and the lost records line on the home and pause screens. No request leaves the page.
type Message = { type: string; [key: string]: unknown };
const MAPS = ["bhop_eazy", "bhop_aztec", "bhop_easyhop", "bhop_ambience"].map((name) => ({
  name,
  title: name,
  tier: 1,
  size: 1 << 20,
  author: "Mapper",
}));
const LOST = {
  at: 5,
  total: 1,
  losses: [
    {
      map: "bhop_eazy",
      tier: 1,
      thumbnailUrl: null,
      style: "autohop",
      at: 1,
      player: { id: "p-taker", name: "Taker", avatarUrl: null },
      run: { id: "run-taker", time: 31 },
      yours: 31.5,
    },
  ],
};

async function open(run: (page: Page, seen: string[]) => Promise<void>, lost = false): Promise<void> {
  const html = await readFile(resolve(import.meta.dir, "../../../target/native-menu/menu.html"), "utf8");
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    const seen: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.replace(/^\/api/, "");
      seen.push(`${request.method()} ${path}`);
      if (path === "/pause-map-unit") return route.fulfill({ contentType: "text/html", body: html });
      if (path === "/index-list.json") return route.fulfill({ json: { maps: MAPS } });
      if (path === "/me") return route.fulfill({ json: { id: "me", name: "Hopper", provider: "account" } });
      if (path === "/players/me") return route.fulfill({ json: nativeProfileFixture("me", "Hopper", true) });
      if (path === "/me/inbox") return route.fulfill({ json: { unread: 0, lost: lost ? 1 : 0 } });
      if (path === "/me/losses" && lost) return route.fulfill({ json: LOST });
      return route.abort();
    });
    await page.addInitScript(() => {
      localStorage.setItem("bunnyhop:onboarded", "1");
      localStorage.setItem("bunnyhop:last-map", "bhop_eazy");
      (window as unknown as { messages: unknown[] }).messages = [];
      window.addEventListener("bunnyhop:native-message", (event) => {
        const message = (event as CustomEvent).detail;
        if (message.type !== "audioCue") (window as unknown as { messages: unknown[] }).messages.push(message);
      });
    });
    await page.goto("https://bunnyhop.lol/pause-map-unit", { waitUntil: "domcontentloaded" });
    await run(page, seen);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}
const messages = (page: Page) =>
  page.evaluate(() => (window as unknown as { messages: unknown[] }).messages) as Promise<Message[]>;
const last = async (page: Page, count: number) => (await messages(page)).slice(-count);
const pause = (page: Page, more: Record<string, unknown> = {}) =>
  page.evaluate((state) => window.bunnyhopNativeMenu.onState(state), {
    map: "bhop_eazy",
    paused: true,
    style: "autohop",
    track: 0,
    bonusTracks: [1, 2],
    ...more,
  });

test("This map: tracks restart in place, next maps, start point and Exit game stay in view", async () => {
  await open(async (page) => {
    await pause(page, { startPoint: true, timer: { status: 2, seconds: 61.234, jumps: 12, strafes: 34, sync: 98 } });
    expect(await page.locator('.track-list[aria-label="Tracks"] .track-btn').allTextContents()).toEqual([
      "Main",
      "Bonus 1",
      "Bonus 2",
    ]);
    await page.getByRole("button", { name: "Bonus 2" }).click();
    expect(await last(page, 2)).toEqual([{ type: "chatAction", action: "restart", track: 2 }, { type: "resume" }]);
    await page.getByRole("button", { name: "Clear start point" }).click();
    expect(await last(page, 2)).toEqual([{ type: "chatAction", action: "clearStart" }, { type: "resume" }]);
    await page.evaluate(() => window.bunnyhopNativeMenu.onState({ startPoint: false }));
    await pause(page, { paused: false });
    await pause(page);
    expect(await page.getByRole("button", { name: "Clear start point" }).count()).toBe(0);
    const exit = await page.getByRole("button", { name: "Exit game" }).boundingBox();
    const foot = await page.locator(".pause-foot").boundingBox();
    expect(exit!.y + exit!.height).toBeLessThanOrEqual(foot!.y + 1);
    // Next maps skip the one being played; a click plays it.
    const tile = page.locator(".pp-map-next .map-tiles button").first();
    await tile.waitFor();
    expect(await page.locator(".pp-map-next").innerText()).not.toContain("bhop_eazy");
    await tile.click();
    expect((await last(page, 1))[0].type).toBe("selectMap");
    // The style under the map's name opens the tab again.
    await page.getByRole("tab", { name: "Help" }).click();
    await page.locator(".pause-style").click();
    expect(await page.getByRole("tab", { name: "This map" }).getAttribute("aria-selected")).toBe("true");
  });
}, 30_000);

test("the longest pause menu keeps Main menu and Exit game in view, at common window sizes", async () => {
  await open(async (page) => {
    const practice = { available: true, unavailable: null, mode: true, active: true, timescale: 0.5 };
    const timer = { status: 2, seconds: 61.234, jumps: 12, strafes: 34, sync: 98 };
    await pause(page, { startPoint: true, track: 1, practice, timer });
    for (const [width, height] of [
      [1280, 720],
      [1366, 768],
      [1440, 900],
      [1920, 1080],
      [2560, 1440],
    ]) {
      await page.setViewportSize({ width, height });
      const list = (await page.locator(".rail-list").boundingBox())!;
      for (const name of [/^Main menu/, "Exit game"]) {
        const button = (await page.locator(".rail-list").getByRole("button", { name }).boundingBox())!;
        expect(button.y).toBeGreaterThanOrEqual(list.y);
        expect(button.y + button.height).toBeLessThanOrEqual(list.y + list.height + 1);
      }
    }
  });
}, 30_000);

test("This map in practice: the timescale row; none in a gauntlet's locked track", async () => {
  await open(async (page) => {
    const practice = { available: true, unavailable: null, mode: true, active: true, timescale: 0.5 };
    await pause(page, { practice });
    const scale = page.locator('.track-list[aria-label="Timescale"] .track-btn');
    expect(await scale.allTextContents()).toEqual(["1x", "0.75x", "0.5x", "0.25x"]);
    expect(await scale.nth(2).getAttribute("aria-pressed")).toBe("true");
    await scale.nth(3).click();
    expect(await last(page, 1)).toEqual([{ type: "chatAction", action: "timescale", value: 0.25 }]);
    await pause(page, { practice: { ...practice, mode: false } });
    expect(await scale.count()).toBe(0);
  });
}, 30_000);

test("the style guide opens from the picked style, by keyboard too, and plays the style it shows", async () => {
  await open(async (page) => {
    await pause(page);
    await page.getByRole("button", { name: "How to play it" }).focus();
    await page.keyboard.press("Enter");
    const guide = page.getByRole("dialog", { name: "How to play each style" });
    await guide.waitFor();
    await page.waitForFunction(() => document.activeElement?.matches(".sg-name"));
    await page.keyboard.press("ArrowDown");
    expect(await guide.locator("h3").textContent()).toBe("EZ Scroll");
    // Escape closes the guide, not the pause menu.
    const before = (await messages(page)).length;
    await page.keyboard.press("Escape");
    expect(await page.locator("dialog[open]").count()).toBe(0);
    expect((await messages(page)).slice(before).filter((m) => m.type === "resume")).toEqual([]);
    await page.getByRole("button", { name: "How to play it" }).click();
    await guide.locator('.sg-name[data-style="sideways"]').click();
    await guide.getByRole("button", { name: "Play Sideways" }).click();
    expect(await last(page, 1)).toEqual([{ type: "style", id: "sideways" }]);
  });
}, 30_000);

test("a lost record is told on the home screen, and Race asks the host for that run's map", async () => {
  await open(async (page, seen) => {
    const note = page.locator(".home-right .lost-home .lost-note");
    await note.waitFor();
    expect(await note.innerText()).toContain("took your world record");
    expect(await note.getByRole("button").allInnerTexts()).toEqual(["", "Race", "Watch"]);
    // Told only once it has been on screen for a few seconds.
    expect(seen).not.toContain("POST /me/losses/seen");
    await note.getByRole("button", { name: "Close" }).click();
    expect(await page.locator(".lost-home").getAttribute("hidden")).not.toBeNull();
  }, true);
}, 30_000);
