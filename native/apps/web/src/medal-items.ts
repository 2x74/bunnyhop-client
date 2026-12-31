// What the medal goals unlock (medal-goals.ts), in ONE table like item-set.ts: progression.ts pushes MEDAL_ITEMS into
// COSMETICS. The titles come with their goals. Ids are stable forever: saved loadouts, room rosters and replays carry them.
//
// `rarity` goes by how few had the goal when it was made: 4 up to 60 players, 5 under 24 (a charm never has one). None of
// them is a Supporter item.

import type { CosmeticDef, Unlock } from "./progression";

const ach = (id: string): Unlock => ({ kind: "achievement", id });

/**
 * Items whose drawing isn't in the game yet. They are in no list, no goal names them and nobody can save one; whoever
 * has the goal owns the item the moment its id leaves this list (test/medal-goals.test.ts says when it has to).
 */
export const NOT_DRAWN: ReadonlySet<string> = new Set([
  // Lane metals.
  "charm-medal-bronze", "charm-medal-silver", "charm-medal-gold", "charm-medal-diamond",
  "camo-bronze", "fin-bronze", "camo-silver", "fin-silver", "camo-24c", "fin-24c",
  "bg-cellar", "frame-sterling", "bg-vault", "frame-vault", "bg-diamond", "frame-diamond",
  // Lane diamond.
  "camo-diamond", "fin-diamond", "glove-diamond", "outfit-diamond", "wear-chain", "trail-diamond",
]);

export const ALL_MEDAL_ITEMS: readonly CosmeticDef[] = [
  { id: "charm-medal-bronze", slot: "charm", name: "Bronze Carrot", desc: "The Bronze medal, on a string", unlock: ach("medal_1"), color: "#c9824a" },
  { id: "charm-medal-silver", slot: "charm", name: "Silver Carrot", desc: "The Silver medal, on a string", unlock: ach("silver_1"), color: "#c5ccd8" },
  { id: "charm-medal-gold", slot: "charm", name: "Gold Carrot", desc: "The Gold medal, on a string", unlock: ach("gold_1"), color: "#f2b628" },
  { id: "charm-medal-diamond", slot: "charm", name: "Diamond Carrot", desc: "The Diamond medal, on a string", unlock: ach("diamond_1"), color: "#5cc8ff" },

  { id: "camo-bronze", slot: "camo", name: "Old Bronze", desc: "Cast bronze, worn bright at the edges", unlock: ach("medal_100"), color: "#8a5a34", rarity: 4 },
  { id: "fin-bronze", slot: "finish", name: "Old Bronze", desc: "Cast bronze, worn bright at the edges", unlock: ach("medal_100"), color: "#8a5a34", rarity: 4 },
  { id: "camo-silver", slot: "camo", name: "Silverware", desc: "The good cutlery, engraved and tarnished", unlock: ach("silver_50"), color: "#c5ccd8", rarity: 4 },
  { id: "fin-silver", slot: "finish", name: "Silverware", desc: "The good cutlery, engraved and tarnished", unlock: ach("silver_50"), color: "#c5ccd8", rarity: 4 },
  { id: "camo-24c", slot: "camo", name: "24 Carrot", desc: "Poured gold with a hallmark", unlock: ach("gold_24"), color: "#f2b628", rarity: 4 },
  { id: "fin-24c", slot: "finish", name: "24 Carrot", desc: "Poured gold with a hallmark", unlock: ach("gold_24"), color: "#f2b628", rarity: 4 },
  { id: "camo-diamond", slot: "camo", name: "Diamond", desc: "Cut diamonds from end to end", unlock: ach("diamond_10"), color: "#a9e6ff", rarity: 5 },
  { id: "fin-diamond", slot: "finish", name: "Diamond", desc: "Cut diamonds from end to end", unlock: ach("diamond_10"), color: "#a9e6ff", rarity: 5 },
  { id: "glove-diamond", slot: "glove", name: "Diamond Hands", desc: "Dark gloves set with diamonds", unlock: ach("diamond_10"), color: "#a9e6ff", rarity: 5 },

  { id: "outfit-diamond", slot: "outfit", name: "Diamond", desc: "A bunny cut from diamond", unlock: ach("diamond_5"), color: "#a9e6ff", rarity: 4 },
  { id: "wear-chain", slot: "worn", name: "Iced Out", desc: "A chain with a diamond carrot on it", unlock: ach("diamond_20"), color: "#d6fbff", rarity: 5 },
  { id: "trail-diamond", slot: "trail", name: "Diamond Dust", desc: "Fine dust that sparkles", unlock: ach("diamond_50"), color: "#d6fbff", rarity: 5 },

  { id: "bg-cellar", slot: "background", name: "Root Cellar", desc: "Shelves of carrots under one lamp", unlock: ach("medal_250"), color: "#5a4028", rarity: 5 },
  { id: "frame-sterling", slot: "frame", name: "Sterling", desc: "Engraved silver", unlock: ach("silver_100"), color: "#c5ccd8", rarity: 4 },
  { id: "bg-vault", slot: "background", name: "Vault", desc: "An open vault full of gold carrots", unlock: ach("gold_100"), color: "#8a6a24", rarity: 5 },
  { id: "frame-vault", slot: "frame", name: "Vault", desc: "Steel with bolts in it", unlock: ach("gold_100"), color: "#8d96a6", rarity: 5 },
  { id: "bg-diamond", slot: "background", name: "Diamond", desc: "Big facets that catch the light", unlock: ach("diamond_20"), color: "#5cc8ff", rarity: 5 },
  { id: "frame-diamond", slot: "frame", name: "Diamond", desc: "Cut facets all round", unlock: ach("diamond_20"), color: "#a9e6ff", rarity: 5 },
];

export const MEDAL_ITEMS: readonly CosmeticDef[] = ALL_MEDAL_ITEMS.filter((c) => !NOT_DRAWN.has(c.id));
