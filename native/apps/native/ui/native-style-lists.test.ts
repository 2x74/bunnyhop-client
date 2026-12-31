import { test, expect } from "bun:test";
import { STYLE_DEFS } from "../../web/src/styles";
import { ROOM_WIRE_STYLES } from "./room-styles";
import { nextStyle, playableStyles, READ_ONLY_STYLES, styleDeviceProblem } from "./play-styles";

// The C++ client lists styles in room_styles.hpp: F3 follows menu_styles, the race picker race_styles.
const header = await Bun.file(new URL("../src/room_styles.hpp", import.meta.url)).text();

function cppList(name: string): string[] {
  const body = new RegExp(`${name} = \\{([^}]*)\\}`).exec(header)?.[1];
  if (!body) throw new Error(`no ${name} in room_styles.hpp`);
  return [...body.matchAll(/"([a-z]+)"/g)].map((match) => match[1]);
}

const played = STYLE_DEFS.map((d) => d.id).filter((id) => !READ_ONLY_STYLES.includes(id));

test("F3 and the menu follow the website's style menu, without the styles that are only read here", () => {
  expect(cppList("menu_styles")).toEqual(played);
  expect(playableStyles(false).map((d) => d.id)).toEqual(played);
  let style = played[0];
  const seen = played.map(() => (style = nextStyle(style)));
  expect(seen).toEqual([...played.slice(1), played[0]]);
  expect(nextStyle("mobile")).toBe("autohop");
});

test("every wire style is known by name, and Mobile stays touch-only", async () => {
  const wire = [...header.matchAll(/\{"([a-z]+)", "([^"]+)", "([^"]+)", (true|false)/g)];
  expect(wire.map((row) => row[1])).toEqual([...ROOM_WIRE_STYLES]);
  for (const [, id, name, short, playable] of wire) {
    const def = STYLE_DEFS.find((d) => d.id === id);
    expect([name, short]).toEqual([def?.name ?? "", def?.short ?? ""]);
    expect(playable === "false").toBe(READ_ONLY_STYLES.some((readOnly) => readOnly === id));
    expect(styleDeviceProblem(id, false) === null).toBe(playable === "true");
  }
  const bridge = await Bun.file(new URL("../../../crates/native-bridge/src/styles.rs", import.meta.url)).text();
  const readOnly = /READ_ONLY_IDS: \[&str; \d+\] = \[([^\]]*)\]/.exec(bridge)?.[1] ?? "";
  expect([...readOnly.matchAll(/"([a-z]+)"/g)].map((match) => match[1])).toEqual([...READ_ONLY_STYLES]);
});

test("the race picker offers every style but Segmented and TAS, in menu order", () => {
  const menu = cppList("menu_styles");
  expect(cppList("race_styles")).toEqual(menu.filter((id) => id !== "segmented" && id !== "tas"));
});
