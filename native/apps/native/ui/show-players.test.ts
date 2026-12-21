import { afterEach, expect, test } from "bun:test";
import { ConsoleRunner } from "../../web/src/console/exec";
import { prefs } from "../../web/src/ui/settings";
import { NativeChatService } from "./chat-service";
import { NativeRoomService } from "./room-service";

const before = structuredClone(prefs.get());
const ownWindow = typeof window === "undefined";
if (ownWindow) Object.assign(globalThis, { window: new EventTarget() });
afterEach(() => prefs.update((p) => Object.assign(p, structuredClone(before))));

function roomChat(): NativeChatService {
  const room = new NativeRoomService({
    ensureAccount: async () => true,
    connect: () => {
      throw Error("offline");
    },
    send() {},
  });
  room.view.id = "easy";
  return new NativeChatService(room, () => {});
}

test("!hide and !show change the saved Show other players setting", () => {
  const chat = roomChat();
  expect(prefs.get().showPlayers).toBe(true);
  chat.submit("!hide");
  expect(prefs.get().showPlayers).toBe(false);
  // Hidden in an earlier session: the first !hide shows everyone again.
  roomChat().submit("!hide");
  expect(prefs.get().showPlayers).toBe(true);
  chat.submit("!hide");
  chat.submit("!show");
  expect(prefs.get().showPlayers).toBe(true);
});

test("cl_showplayers changes the same setting", () => {
  const runner = new ConsoleRunner({
    get: () => prefs.get(),
    update: (change) => prefs.update(change),
    print() {},
    clear() {},
    chat: () => true,
  });
  runner.run("cl_showplayers 0");
  expect(prefs.get().showPlayers).toBe(false);
});
