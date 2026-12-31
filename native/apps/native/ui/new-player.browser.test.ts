// The first minutes of a brand-new player in the whole menu page: the guest account made during the start, the first
// profile, the first unlock. The page has to keep answering through all of it (it once froze here and took all memory).
import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { chromium, webkit, type Page } from "playwright";
import { levelInfo } from "../../web/src/progression";
import type { Profile } from "../../web/src/api";
import { nativeProfileFixture } from "./profile-fixture";

const PAGE_URL = "https://bunnyhop.lol/new-player-test";
const GUEST = { id: "new-player", name: "guest-1234", provider: "guest", avatarUrl: null, onboarded: false };
/** The notice request takes a moment, as on a real line: the home is drawn again meanwhile. */
const NOTICE_ANSWER_MS = 400;
/** A page that takes longer than this for a one-word answer is stuck. */
const ANSWER_LIMIT_MS = 1000;

interface Server {
  profile: Profile;
  notices: string[][];
}

function brandNew(): Profile {
  const profile = nativeProfileFixture(GUEST.id, GUEST.name, true);
  profile.level = levelInfo(0) as Profile["level"];
  profile.rank = { ...profile.rank, points: 0, rank: null, records: 0, top10s: 0 };
  profile.featured = [];
  profile.recentPBs = [];
  return profile;
}

async function serve(page: Page, server: Server): Promise<void> {
  const html = await readFile(
    process.env.NATIVE_UI_MENU ?? new URL("../../../target/native-menu/menu.html", import.meta.url),
    "utf8",
  );
  let made = false;
  await page.route("**/*", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === new URL(PAGE_URL).pathname) return route.fulfill({ contentType: "text/html", body: html });
    if (path === "/api/me") return route.fulfill({ json: made ? GUEST : null });
    if (path === "/api/auth/guest") {
      made = true;
      return route.fulfill({ json: GUEST });
    }
    if (path === `/api/players/${GUEST.id}`) return route.fulfill({ json: server.profile });
    if (path === "/api/me/notices") {
      server.notices.push(request.postDataJSON().ids);
      await Bun.sleep(NOTICE_ANSWER_MS);
      return route.fulfill({ json: { ok: true, added: 0 } });
    }
    return route.fulfill({ status: 503, json: {} });
  });
}

/** Fails when the page's own thread doesn't come back in time. */
async function expectAnswer(page: Page, when: string): Promise<void> {
  const answer = await Promise.race([page.evaluate(() => "here"), Bun.sleep(ANSWER_LIMIT_MS).then(() => "stuck")]);
  expect(`${when}: ${answer}`).toBe(`${when}: here`);
}

async function waitFor(done: () => boolean): Promise<void> {
  const deadline = performance.now() + 5000;
  while (!done() && performance.now() < deadline) await Bun.sleep(20);
  expect(done()).toBe(true);
}

const drawHomeAgain = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const menu = (window as unknown as { bunnyhopNativeMenu: { open(screen: string): void } }).bunnyhopNativeMenu;
    menu.open("settings");
    menu.open("home");
  });

test("a brand-new player's page keeps answering through the first profile and the first unlock", async () => {
  const engine = process.env.NATIVE_UI_ENGINE === "webkit" ? webkit : chromium;
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 760 } });
    const server: Server = { profile: brandNew(), notices: [] };
    await serve(page, server);
    await page.goto(PAGE_URL, { waitUntil: "domcontentloaded" });
    await waitFor(() => server.notices.length > 0);
    expect(server.notices[0]).toContain("baseline");
    await drawHomeAgain(page);
    await Bun.sleep(2 * NOTICE_ANSWER_MS);
    await expectAnswer(page, "after the first profile");

    server.profile.notices = server.notices.flat();
    server.profile.achievements = [{ id: "discord_link", unlockedAt: new Date().toISOString() }];
    const before = server.notices.length;
    await page.getByRole("textbox", { name: "Display name" }).waitFor();
    await page.evaluate(() => {
      (window as unknown as { bunnyhopNativeMenu: { onAuth(): void } }).bunnyhopNativeMenu.onAuth();
    });
    await drawHomeAgain(page);
    await waitFor(() => server.notices.length > before);
    expect(server.notices.at(-1)).toContain("discord_link");
    await Bun.sleep(2 * NOTICE_ANSWER_MS);
    await expectAnswer(page, "after the first unlock");
  } finally {
    await browser.close();
  }
}, 30_000);
