// Sending "already told" unlock ids (ui/unlocks.ts recordNotices, POST /me/notices). A new account's first profile load
// records them two or more times while the first request is under way. Until 2026-12-30 that left the sender waiting on
// itself, and the next unlock card of that visit froze the page for good.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { api, type Profile } from "../../web/src/api";
import { ACHIEVEMENTS, isSecret, levelInfo } from "../../web/src/progression";
import { profileNotices, recordNotices } from "../../web/src/ui/unlocks";

const [A, B, C, D] = ACHIEVEMENTS.filter((a) => !isSecret(a)).map((a) => a.id);
const had = (globalThis as { localStorage?: unknown }).localStorage;
let spies: { mockRestore(): void }[] = [];
let posts: { uid: string; ids: string[] }[] = [];
let answers: (() => void)[] = [];
let asked = 0;
let offline = false;
let n = 0;
let uid = "";

const unsent = () => JSON.parse(localStorage.getItem(`bunnyhop:notices-unsent:${uid}`) ?? "[]") as string[];
/** Lets every promise that can go on do so. */
const settle = () => new Promise((r) => setTimeout(r, 0));
/** Answers what is under way until nothing is. */
async function answerAll(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await settle();
    const now = answers;
    answers = [];
    if (!now.length) return;
    for (const a of now) a();
  }
  throw new Error("still sending after 20 answers");
}

beforeEach(() => {
  const kept = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    },
  });
  posts = [];
  answers = [];
  asked = 0;
  offline = false;
  uid = `u${++n}`;
  spies = [
    // The endless round never leaves the promise queue, so no timer could stop it: this does.
    spyOn(api, "available").mockImplementation(() => {
      if (++asked > 200) throw new Error("the sender goes round in circles");
      return true;
    }),
    spyOn(api, "addNotices").mockImplementation((u: string, ids: string[]) => {
      posts.push({ uid: u, ids });
      return new Promise<void>((done, fail) => answers.push(() => (offline ? fail(new Error("offline")) : done())));
    }),
  ];
});
afterEach(() => {
  for (const s of spies) s.mockRestore();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: had });
});

const brandNew = () =>
  ({
    mine: true,
    player: { id: uid },
    level: levelInfo(0),
    achievements: [],
    notices: [],
    role: null,
  }) as unknown as Profile;

test("a new account's first profile load, then its first unlock: both are sent and the page goes on", async () => {
  profileNotices(brandNew());
  await answerAll();
  expect(posts.length).toBeGreaterThan(0);
  expect(posts[0].ids).toContain("baseline");
  expect(unsent()).toEqual([]);
  const before = posts.length;
  recordNotices(uid, [A]);
  await answerAll();
  expect(posts.slice(before)).toEqual([{ uid, ids: [A] }]);
  expect(asked).toBeLessThan(20);
});

test("several unlocks while a request is under way go out together in the next one", async () => {
  recordNotices(uid, [A]);
  recordNotices(uid, [B]);
  recordNotices(uid, [C]);
  recordNotices(uid, [D]);
  await answerAll();
  expect(posts).toEqual([
    { uid, ids: [A] },
    { uid, ids: [B, C, D] },
  ]);
  expect(unsent()).toEqual([]);
  recordNotices(uid, [A]);
  await answerAll();
  expect(posts).toHaveLength(3);
});

test("a request that fails keeps its ids for the next one, and isn't tried again by itself", async () => {
  offline = true;
  recordNotices(uid, [A]);
  await answerAll();
  expect(posts).toHaveLength(1);
  expect(unsent()).toEqual([A]);
  offline = false;
  recordNotices(uid, [B]);
  await answerAll();
  expect(posts[1]).toEqual({ uid, ids: [A, B] });
  expect(unsent()).toEqual([]);
});

test("another account recorded meanwhile gets its own request", async () => {
  recordNotices(uid, [A]);
  recordNotices("someone-else", [B]);
  await answerAll();
  expect(posts).toEqual([
    { uid, ids: [A] },
    { uid: "someone-else", ids: [B] },
  ]);
});
