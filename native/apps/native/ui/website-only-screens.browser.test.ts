import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import type { SeenRow } from "./settings-controls";
import { state } from "./bridge";

// The website's Input check, benchmark and Detect best settings need a host source or runner the desktop client
// doesn't have. Their rows stay out of Settings and the console says so instead of opening a screen that can't work.

const WEBSITE_ONLY_ROWS = [
  "mouse/Mouse/Input check",
  "graphics/Quality/Detect best settings",
  "graphics/Benchmark/Benchmark",
];

test("the input check and the benchmark stay on the website", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const html = await readFile(new URL("../../../target/native-menu/menu.html", import.meta.url), "utf8");
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) =>
      route.request().url() === "https://bunnyhop.lol/website-only"
        ? route.fulfill({ contentType: "text/html", body: html })
        : route.abort(),
    );
    await page.addInitScript(() => {
      localStorage.setItem("bunnyhop:onboarded", "1");
      localStorage.setItem("bunnyhop:first-seen", String(Date.now()));
    });
    await page.goto("https://bunnyhop.lol/website-only");
    await page.evaluate((value) => window.bunnyhopNativeMenu.onState(value), { settings: state.settings });

    await page.evaluate(() => dispatchEvent(new CustomEvent("bunnyhop:native-console-open", { detail: {} })));
    const line = page.locator(".ncon-line input");
    for (const command of ["inputcheck", "benchmark"]) {
      await line.fill(command);
      await line.press("Enter");
    }
    const printed = await page.locator(".ncon-row.ncon-err").allTextContents();
    expect(printed).toEqual(["The input check is on the website only.", "The benchmark is on the website only."]);

    await line.press("Escape");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.locator(".settings .set-rail").waitFor();
    // The screen makes its sections one at a time; the rows are all known once the last one is there.
    await page.waitForFunction(() => !document.querySelector(".settings .set-sec.pending"));
    const rows = await page.evaluate(() =>
      (window as Window & { __nativeSettingsRows?: () => SeenRow[] }).__nativeSettingsRows!(),
    );
    const outcome = (key: string) => rows.find((row) => `${row.section}/${row.group}/${row.label}` === key)?.outcome;
    for (const key of WEBSITE_ONLY_ROWS) expect([key, outcome(key)]).toEqual([key, "excluded"]);
    expect(await page.getByRole("button", { name: "Run benchmark" }).count()).toBe(0);
    expect(await page.getByRole("button", { name: "Detect", exact: true }).count()).toBe(0);
    expect(await page.locator(".set-row[data-label='Input check']").count()).toBe(0);
    expect(await page.locator("dialog.ic-dialog").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}, 30_000);
