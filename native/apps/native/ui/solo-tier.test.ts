import { expect, test } from "bun:test";
import { SoloTier } from "./solo-tier";

test("the loaded map's tier goes to the host once per map, 0 when unrated", async () => {
  const sent: [string, number][] = [];
  const tiers: Record<string, number | null> = { bhop_eazy: 1, bhop_new: null };
  const solo = new SoloTier(
    async (map) => tiers[map] ?? null,
    (map, tier) => sent.push([map, tier]),
  );
  solo.mapChanged("bhop_eazy");
  solo.mapChanged("bhop_eazy");
  await Bun.sleep(0);
  solo.mapChanged("bhop_new");
  await Bun.sleep(0);
  solo.mapChanged(null);
  expect(sent).toEqual([
    ["bhop_eazy", 1],
    ["bhop_new", 0],
  ]);
});

test("an answer for a map that's no longer up is dropped", async () => {
  const sent: string[] = [];
  let release: (tier: number) => void = () => {};
  const solo = new SoloTier(
    () => new Promise((resolve) => (release = resolve)),
    (map) => sent.push(map),
  );
  solo.mapChanged("bhop_slow");
  solo.mapChanged(null);
  release(3);
  await Bun.sleep(0);
  expect(sent).toEqual([]);
});
