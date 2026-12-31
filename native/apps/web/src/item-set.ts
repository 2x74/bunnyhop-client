// The items since v0.1.0, and how each one is earned: ONE table, so a name, a line or a goal can be changed here and nowhere
// else (progression.ts pushes ITEM_SET into COSMETICS; the owner approves it as the table in the lane notes, wiring.md).
//
// To change how something is earned, change its `unlock`:
//   ach("improve_1")   an achievement (achievement-set.ts, progression.ts ACHIEVEMENTS); one that is hidden there lists
//                      the item as "???" until it is earned
//   lvl(12)            a level
//   supporter          a Supporter item
//   free               everyone's
// Ids are stable forever: saved loadouts, room rosters and replays carry them.
//
// `desc`: one line on what it is, the tile's hover text in the Loadout. Never how to get it: the goal says that.

import type { CosmeticDef, Unlock } from "./progression";

const ach = (id: string): Unlock => ({ kind: "achievement", id });
/** (progression.ts SUPPORTER; written out, as progression.ts reads this file while it is still loading.) */
const supporter = ach("supporter");

export const ITEM_SET: readonly CosmeticDef[] = [
  // Worn (player/bunny/wear.ts): one at a time, neither headwear nor on the back.
  { id: "wear-cottontail", slot: "worn", name: "Cottontail", desc: "A tail that lifts when you jump", unlock: ach("improve_1"), color: "#f4f1eb", rarity: 1 },
  { id: "wear-relay", slot: "worn", name: "Relay", desc: "Knitted leg warmers in red and cream", unlock: ach("room_1"), color: "#df4930", rarity: 1 },
  { id: "wear-scarf", slot: "worn", name: "One Row a Map", desc: "A long scarf, knitted from whatever was left", unlock: ach("dist_42k"), color: "#2b3040", rarity: 3 },
  { id: "wear-odd-sock", slot: "worn", name: "Odd Sock", desc: "One sock, on one ear", unlock: ach("styles_5"), color: "#4f7396", rarity: 4 },
  { id: "wear-slippers", slot: "worn", name: "Bunny Slippers", desc: "Bunnies, on a bunny", unlock: ach("offstyle_25"), color: "#b88955", rarity: 4 },

  // Hats (player/bunny/hats.ts).
  { id: "hat-dash", slot: "hat", name: "Head Start", desc: "A red headband, knotted at the side", unlock: ach("chain_10"), color: "#df4930", rarity: 2 },
  { id: "hat-maple", slot: "hat", name: "Stowaway", desc: "A maple leaf that got caught on the way", unlock: ach("long_60"), color: "#e54c25", rarity: 3 },

  // Back items (player/bunny/backs.ts).
  { id: "back-sprout", slot: "back", name: "Seedling", desc: "A plant pot with two leaves", unlock: ach("days_3"), color: "#d3693d", rarity: 2 },
  { id: "back-buoy", slot: "back", name: "Life Ring", desc: "A canvas ring with a rope round it", unlock: ach("t1_clears_10"), color: "#df4930", rarity: 2 },
  { id: "back-post", slot: "back", name: "Air Mail", desc: "An envelope with a wax seal", unlock: ach("views_100"), color: "#d8ad74", rarity: 3 },
  { id: "back-snail", slot: "back", name: "Passenger", desc: "A snail, along for the ride", unlock: ach("worst_5"), color: "#c8752a", rarity: 2 },
  { id: "back-spare-block", slot: "back", name: "Spare Block", desc: "A bhop block with two footprints on it", unlock: ach("one_more_50"), color: "#e39a2b", rarity: 3 },

  // Knives (viewmodel/knives/).
  { id: "knife-spoon", slot: "knife", name: "Wooden Spoon", desc: "The prize for coming last", unlock: ach("cut_25"), color: "#c98f55", rarity: 2 },
  { id: "knife-hammer", slot: "knife", name: "Carrot Hammer", desc: "A claw hammer with a carrot for a head", unlock: ach("days_10"), color: "#ff7a1a", rarity: 3 },
  { id: "knife-brush", slot: "knife", name: "Brush", desc: "A flat paintbrush, still wet", unlock: ach("improve_25"), color: "#ffb43c", rarity: 3 },
  { id: "knife-snips", slot: "knife", name: "Snips", desc: "Garden snips that open and close", unlock: supporter, color: "#3fbf5a", rarity: 4 },

  // Finishes (loadout.ts FINISH_STYLE, viewmodel/finishes/shader.ts).
  { id: "fin-egg", slot: "finish", name: "Speckled Egg", desc: "Blue-green with brown freckles", unlock: ach("maps_5"), color: "#a9d3cf", rarity: 2 },
  { id: "fin-birch", slot: "finish", name: "Birch", desc: "White bark with dark lines", unlock: ach("day_trip"), color: "#efe9dc", rarity: 3 },
  { id: "fin-missing", slot: "finish", name: "Missing", desc: "The texture that isn't there", unlock: ach("bug_fixed"), color: "#ff2fd0", rarity: 4 },
  { id: "fin-claydip", slot: "finish", name: "Clay Dip", desc: "Terracotta, dipped in cream glaze", unlock: supporter, color: "#c8683c", rarity: 4 },
  { id: "fin-gingham", slot: "finish", name: "Gingham", desc: "Checked like a picnic cloth", unlock: supporter, color: "#d8433a", rarity: 4 },
  { id: "fin-sticker", slot: "finish", name: "Sticker", desc: "The greengrocer's sticker, still on it", unlock: supporter, color: "#2f6b3d", rarity: 4 },

  // Charms (viewmodel/charms/).
  { id: "charm-seeds", slot: "charm", name: "Seed Packet", desc: "Carrot seeds in a paper packet", unlock: ach("maps_2"), color: "#efe2b8" },
  { id: "charm-eggtimer", slot: "charm", name: "Egg Timer", desc: "Ticks as it swings", unlock: ach("clock_1h"), color: "#e0333a" },

  // v0.1.2, the chase designs (viewmodel/chase/): a gun camo and a knife finish that come together, and the gloves to
  // Wireframe. Not Supporter items and not a level's: each takes one hard goal.
  { id: "camo-rgb", slot: "camo", name: "RGB", desc: "Matte black with light running along the edges", unlock: ach("tier_6"), color: "#ff3b7a", rarity: 5 },
  { id: "fin-rgb", slot: "finish", name: "RGB", desc: "Matte black with light running along the edges", unlock: ach("tier_6"), color: "#ff3b7a", rarity: 5 },
  { id: "camo-wireframe", slot: "camo", name: "Wireframe", desc: "Every edge of the gun and nothing between", unlock: ach("time_bhop_bfur_10_4"), color: "#00ffff", rarity: 4 },
  { id: "fin-wireframe", slot: "finish", name: "Wireframe", desc: "Every edge of the knife and nothing between", unlock: ach("time_bhop_bfur_10_4"), color: "#00ffff", rarity: 4 },
  { id: "glove-wireframe", slot: "glove", name: "Wireframe", desc: "Every edge of the glove and nothing between", unlock: ach("time_bhop_bfur_10_4"), color: "#00ffff", rarity: 4 },
  { id: "camo-relief", slot: "camo", name: "Cubes", desc: "Raised blocks that slowly rise and sink", unlock: ach("style_all"), color: "#ff8a2a", rarity: 5 },
  { id: "fin-relief", slot: "finish", name: "Cubes", desc: "Raised blocks that slowly rise and sink", unlock: ach("style_all"), color: "#ff8a2a", rarity: 5 },
];
