import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { nativeMenuBoundary } from "../menu-boundary";

/** The host's room screen with four other players who can be heard, as rooms-panel.ts builds it. */
const contents = `
  import {roomPanel} from ${JSON.stringify(resolve(import.meta.dir, "./rooms-panel.ts"))};
  import {NativeRoomService} from ${JSON.stringify(resolve(import.meta.dir, "./room-service.ts"))};
  const room = new NativeRoomService({connect(){throw Error('unexpected connection')},
    ensureAccount:async()=>true,send(){}});
  room.view.id='easy'; room.view.you=0; room.view.status='open';
  room.view.room = {name:'Easy',maxPlayers:16,host:0,private:true,voice:1};
  const names = ['D6R','highfallen','teto','a-name-that-is-as-long-as-they-get','mr.wish'];
  room.view.players = names.map((name, slot) => ({slot,id:'p'+slot,name,provider:'discord',rank:null,admin:false,
    style:'autohop',spec:null,pb:{},joinedAt:0}));
  room.view.metas = Object.fromEntries(names.map((_, slot) =>
    [slot,{style:0,track:0,timer:1,timerTicks:317,ping:131}]));
  document.querySelector('.native-room-screen').append(roomPanel(room, () => {}, () => {}));
`;

async function bundle(): Promise<string> {
  const built = await Bun.build({
    entrypoints: ["room-player-list-entry"],
    target: "browser",
    format: "iife",
    outdir: resolve(import.meta.dir, "../../../target/room-player-list-browser"),
    define: { "import.meta.env": JSON.stringify({ VITE_API_URL: "https://bunnyhop.lol/api", VITE_WAVEDASH: "0" }) },
    plugins: [
      {
        name: "room-player-list-entry",
        setup(build) {
          build.onResolve({ filter: /^room-player-list-entry$/ }, () => ({ path: "entry", namespace: "room-list" }));
          build.onLoad({ filter: /.*/, namespace: "room-list" }, () => ({ contents, loader: "ts" }));
        },
      },
      await nativeMenuBoundary(new Set()),
    ],
  });
  if (!built.success) throw new AggregateError(built.logs);
  return built.outputs.find((output) => output.path.endsWith(".js"))!.text();
}

test("the room's player controls stay in their column, clear of the chat", async () => {
  const script = (await bundle()).replaceAll("</script", "<\\/script");
  const menu = await readFile(new URL("../../../target/native-menu/menu.html", import.meta.url), "utf8");
  const styles = [...menu.matchAll(/<style[^>]*>[\s\S]*?<\/style>/g)].map((match) => match[0]).join("");
  const screen = `<main id="app" class="native-menu"><section class="panel panel-wide native-room-screen"></section></main>`;
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [width, height] of [
      [900, 700],
      [1280, 720],
      [1920, 1080],
    ]) {
      const page = await browser.newPage({ viewport: { width, height } });
      page.setDefaultTimeout(6000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/*", (route) =>
        route.request().url() === "https://bunnyhop.lol/room"
          ? route.fulfill({
              contentType: "text/html",
              body: `<!doctype html><meta charset="utf-8">${styles}${screen}<script>${script}</script>`,
            })
          : route.abort(),
      );
      await page.goto("https://bunnyhop.lol/room");
      await page.waitForSelector(".native-room-player").catch(() => expect(errors).toEqual([]));
      const overlap = await page.evaluate(() => {
        const chat = document.querySelector(".native-room-chat")!.getBoundingClientRect();
        const controls = document.querySelectorAll(".native-room-player button, .native-room-player input");
        const past = [...controls].map((control) => control.getBoundingClientRect().right - chat.left);
        return { controls: controls.length, px: Math.max(...past) };
      });
      expect(overlap.controls).toBe(29);
      expect(overlap.px).toBeLessThanOrEqual(0);
      if (process.env.ROOM_LIST_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.ROOM_LIST_SCREENSHOTS}/room-list-${width}.png` });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}, 30_000);
