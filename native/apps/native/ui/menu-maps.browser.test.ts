import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import { DEFAULT_PREFS } from "../../web/src/ui/settings";

// Settings → Graphics → Main menu maps on the desktop client: the website's picker and turns, drawn by the host.
const HUGE = 64 << 20;
const INDEX = {
  maps: ["bhop_eazy", "bhop_arcane", "bhop_badges", "bhop_huge"].map((name) => ({
    name,
    title: name,
    tier: 1,
    thumbnail: `/thumbs/${name}.card.webp`,
    hero: `/thumbs/${name}.hero.webp`,
    size: name === "bhop_huge" ? HUGE : 1 << 20,
  })),
};

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

interface Sent {
  type: string;
  map?: string | null;
}

async function withMenu(menuMaps: object, run: (page: Page) => Promise<void>): Promise<void> {
  const html = await readFile(new URL("../../../target/native-menu/menu.html", import.meta.url), "utf8");
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/menu-maps") return route.fulfill({ contentType: "text/html", body: html });
      if (pathname === "/index-list.json") return route.fulfill({ json: INDEX });
      if (pathname.startsWith("/thumbs/")) return route.fulfill({ contentType: "image/png", body: PIXEL });
      return route.abort();
    });
    await page.addInitScript(
      (settings) => {
        localStorage.setItem("bunnyhop:onboarded", "1");
        localStorage.setItem("bunnyhop:settings", JSON.stringify(settings));
        const sent: unknown[] = [];
        (window as unknown as { sent: unknown[] }).sent = sent;
        // The menu's one-second clock, run by hand: five minutes would be a long test.
        const everySecond = new Map<unknown, () => void>();
        const { setInterval: start, clearInterval: stop } = window;
        window.setInterval = ((run: () => void, ms?: number) => {
          const id = start(ms === 1000 ? () => {} : run, ms);
          if (ms === 1000) everySecond.set(id, run);
          return id;
        }) as typeof window.setInterval;
        window.clearInterval = ((id?: number) => {
          everySecond.delete(id);
          stop(id);
        }) as typeof window.clearInterval;
        (window as unknown as { seconds: (count: number) => void }).seconds = (count) => {
          for (let i = 0; i < count; i++) for (const run of [...everySecond.values()]) run();
        };
        window.addEventListener("bunnyhop:native-message", (event) => sent.push((event as CustomEvent).detail));
      },
      { ...DEFAULT_PREFS, menuMaps },
    );
    await page.goto("https://bunnyhop.lol/menu-maps", { waitUntil: "domcontentloaded" });
    await run(page);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}

const asked = async (page: Page) =>
  (await page.evaluate(() => (window as unknown as { sent: Sent[] }).sent))
    .filter((message) => message.type === "menuBackdrop")
    .map((message) => message.map);

async function askedFor(page: Page, count: number): Promise<(string | null | undefined)[]> {
  for (let tries = 0; (await asked(page)).length < count && tries < 100; tries++)
    await new Promise((resolve) => setTimeout(resolve, 20));
  return asked(page);
}

const seconds = (page: Page, count: number) =>
  page.evaluate((n) => (window as unknown as { seconds: (count: number) => void }).seconds(n), count);

const onScreen = (page: Page, map: string) =>
  page.evaluate((name) => window.bunnyhopNativeBackdrop!("native", name), map);

const mine = (every: string, maps = ["bhop_eazy", "bhop_arcane", "bhop_badges"]) => ({
  on: true,
  maps,
  every,
  shuffle: false,
});

test("your maps take turns, one per visit; a map too big for the menu is passed over", async () => {
  await withMenu(mine("visit", ["bhop_eazy", "bhop_huge", "bhop_arcane"]), async (page) => {
    expect(await askedFor(page, 1)).toEqual(["bhop_eazy"]);
    await page.evaluate(() => window.bunnyhopNativeMenu.onState({ map: "bhop_badges" }));
    await page.evaluate(() => window.bunnyhopNativeMenu.onState({ map: "" }));
    expect(await askedFor(page, 2)).toEqual(["bhop_eazy", "bhop_arcane"]);
  });
});

test("every five minutes at home the next map comes, but not behind a game", async () => {
  await withMenu(mine("minutes"), async (page) => {
    await askedFor(page, 1);
    await onScreen(page, "bhop_eazy");
    await seconds(page, 299);
    expect(await asked(page)).toEqual(["bhop_eazy"]);
    await seconds(page, 1);
    expect(await askedFor(page, 2)).toEqual(["bhop_eazy", "bhop_arcane"]);
    await onScreen(page, "bhop_arcane");
    await page.evaluate(() => window.bunnyhopNativeMenu.onState({ map: "bhop_badges" }));
    await seconds(page, 600);
    expect((await asked(page)).length).toBe(2);
  });
});

test("the map's picture shows behind the menu while the host has no scene yet", async () => {
  await withMenu(mine("visit"), async (page) => {
    await askedFor(page, 1);
    await page.waitForFunction(() => document.body.classList.contains("attract-live"));
  });
});

test("the picker puts a chosen map behind the menu and says when it is there", async () => {
  await withMenu({ on: false, maps: [], every: "visit", shuffle: false }, async (page) => {
    await askedFor(page, 1);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator('.set-rail-item[data-sec="graphics"]').click();
    await page
      .locator('.set-row[data-label="Main menu maps"]')
      .getByRole("button", { name: "Choose", exact: true })
      .click();
    const before = (await asked(page)).length;
    await page.locator('.mmp-tile[data-name="bhop_badges"]').click();
    expect((await askedFor(page, before + 1)).at(-1)).toBe("bhop_badges");
    const row = page.locator('.mmp-list li[data-name="bhop_badges"]');
    expect(await row.innerText()).toContain("Loading");
    await onScreen(page, "bhop_badges");
    expect(await row.innerText()).toContain("Showing now");
    expect(await page.locator('.mmp-tile[data-name="bhop_huge"]').count()).toBe(0);
    await page.screenshot({ path: process.env.MENU_MAPS_SHOT });
  });
});
