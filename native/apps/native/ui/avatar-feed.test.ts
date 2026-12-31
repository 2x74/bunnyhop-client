import { expect, test } from "bun:test";
import type { ServerListing } from "../../web/src/api";
import { AVATAR_SIDE, AvatarFeed, avatarName, type HostAvatar } from "./avatar-feed";

const DISCORD = "https://cdn.discordapp.com/avatars/1/abcdef0123456789abcdef0123456789.png";
const BUNNY = "https://bunnyhop.lol/api/avatars/two/0123456789abcdef.webp";

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

function setup(who: { id: string; name: string; avatarUrl?: string }[], fails: string[] = []) {
  const posted: HostAvatar[] = [];
  const decoded: string[] = [];
  const clock = { now: 0 };
  let asked = 0;
  let changes = 0;
  const feed = new AvatarFeed(
    {
      listing: async () => {
        asked++;
        return [{ id: "room", who }] as unknown as ServerListing[];
      },
      decode: async (url) => {
        decoded.push(url);
        return fails.some((bad) => url.startsWith(bad)) ? null : new Uint8Array(AVATAR_SIDE * AVATAR_SIDE * 4);
      },
      post: (picture) => posted.push(picture),
      now: () => clock.now,
    },
    () => changes++,
  );
  return { feed, posted, decoded, clock, asked: () => asked, changes: () => changes };
}

test("a public room's pictures come from the server list, once each", async () => {
  const { feed, posted, decoded, asked, changes } = setup([
    { id: "one", name: "One", avatarUrl: DISCORD },
    { id: "two", name: "Two", avatarUrl: BUNNY },
    { id: "three", name: "Three" },
  ]);
  feed.update(["one", "two", "three"], true);
  expect(feed.nameOf("one")).toBeNull();
  await settle();
  expect(decoded.map((url) => url.split("?")[0])).toEqual([
    DISCORD,
    BUNNY,
    expect.stringMatching(/\/avatars\/default\/outfit-[a-z]+-\d\.webp$/),
  ]);
  expect(posted.map((picture) => picture.name)).toEqual(["one", "two", "three"].map((id) => feed.nameOf(id)!));
  expect(new Set(posted.map((picture) => picture.name)).size).toBe(3);
  expect(posted[0].pixels.length).toBeLessThan(24 * 1024);
  expect(changes()).toBe(3);
  feed.update(["one", "two", "three"], true);
  await settle();
  expect(posted.length).toBe(3);
  expect(asked()).toBe(1);
});

test("someone who joins later is looked up again, but not more than every half minute", async () => {
  const who = [{ id: "one", name: "One", avatarUrl: DISCORD }];
  const { feed, clock, asked, decoded } = setup(who);
  feed.update(["one"], true);
  await settle();
  who.push({ id: "two", name: "Two", avatarUrl: BUNNY });
  clock.now = 5_000;
  feed.update(["one", "two"], true);
  await settle();
  expect(asked()).toBe(1);
  expect(feed.nameOf("two")).toBeNull();
  clock.now = 31_000;
  feed.update(["one", "two"], true);
  await settle();
  expect(asked()).toBe(2);
  expect(decoded.at(-1)).toBe(BUNNY);
  expect(feed.nameOf("two")).toBe(avatarName(BUNNY));
});

test("a private lobby never asks the list and shows the default bunnies", async () => {
  const { feed, asked, decoded } = setup([]);
  feed.update(["one", ""], false);
  await settle();
  expect(asked()).toBe(0);
  expect(decoded.length).toBe(1);
  expect(feed.nameOf("one")).not.toBeNull();
  expect(feed.nameOf("")).toBeNull();
});

test("a picture that won't load is left alone and the stand-in stays", async () => {
  const { feed, posted, decoded } = setup([{ id: "one", name: "One", avatarUrl: DISCORD }], [DISCORD]);
  feed.update(["one"], true);
  await settle();
  feed.update(["one"], true);
  await settle();
  expect(decoded.length).toBe(1);
  expect(posted.length).toBe(0);
  expect(feed.nameOf("one")).toBeNull();
});

test("your own picture is marked for the solo board", async () => {
  const { feed, posted } = setup([]);
  feed.yours({ id: "one", avatarUrl: BUNNY });
  feed.yours(null);
  await settle();
  expect(posted.map((picture) => [picture.name, picture.you])).toEqual([[avatarName(BUNNY), true]]);
});
