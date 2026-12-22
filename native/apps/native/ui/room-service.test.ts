import { test, expect } from "bun:test";
import { NativeRoomService, validSnapshot, validRoomEvent, type RoomTransport } from "./room-service";
import type { RoomHandlers } from "../../web/src/net/room";
import { decodeSnapshot, type ServerMsg, type NetSample, type Snapshot } from "../../web/src/net/protocol";
import { ROOM_WIRE_STYLES } from "./room-styles";
import type { MenuMessage } from "./bridge";
const sample: NetSample = { tick: 1, x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, yaw: 0, pitch: 0, flags: 0 };
const welcome = (id: string, map = "bhop_eazy"): Extract<ServerMsg, { t: "welcome" }> => ({
  t: "welcome",
  v: 1,
  you: 0,
  youId: "me",
  admin: false,
  room: { id, name: "Test room", region: "test", maxPlayers: 32, tiers: [1, 6] },
  now: Date.now(),
  map: { name: map, tier: 1, startedAt: 0, endsAt: Date.now() + 100000 },
  nextMap: null,
  change: null,
  vote: null,
  myVote: null,
  rtv: { count: 0, needed: 1 },
  nominations: [],
  pool: [{ name: map, tier: 1 }],
  players: [{ slot: 0, id: "me", name: "Player", style: "autohop" } as never],
  metas: {},
});
function fixture(ensureAccount: () => Promise<boolean> = async () => true, chatJoins = () => true) {
  let now = 0;
  const handlers: RoomHandlers[] = [],
    sent: MenuMessage[] = [],
    commands: unknown[] = [],
    poses: NetSample[] = [],
    batches: unknown[] = [],
    closed: number[] = [];
  const transport: RoomTransport = {
    send: (value) => commands.push(value),
    pushSample: (value) => poses.push(value),
    flushSamples: (...value) => batches.push(value),
    close: (code) => closed.push(code ?? 4000),
    toLocal: (value) => value,
    serverNow: () => Date.now() + 5000,
  };
  const service = new NativeRoomService({
    ensureAccount,
    chatJoins,
    connect: (_id, h) => {
      handlers.push(h);
      return transport;
    },
    send: (value) => sent.push(value),
    now: () => now,
  });
  return {
    service,
    handlers,
    sent,
    commands,
    poses,
    batches,
    closed,
    transport,
    advance: (ms = 50) => {
      now += ms;
    },
  };
}
/** A batch as the game sends it (room_pose.hpp): five samples, four ticks apart, ending at `tick`. */
function pose(f: ReturnType<typeof fixture>, tick = 20) {
  return {
    generation: f.service.view.generation,
    id: f.service.view.id,
    map: "bhop_eazy",
    samples: [16, 12, 8, 4, 0].map((back) => ({ ...sample, tick: tick - back })),
    meta: { style: "sideways", track: 0, timer: 2, timerTicks: 100 },
    weapon: 2,
    silenced: true,
  };
}
test("room service validates native pose identity and sends each batch as it arrives", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    expect(f.service.pose({ ...pose(f), generation: -1 })).toBe(false);
    expect(f.service.pose(pose(f))).toBe(true);
    expect(f.poses.map((s) => s.tick)).toEqual([4, 8, 12, 16, 20]);
    expect(f.batches).toEqual([[{ style: 3, track: 0, timer: 2, timerTicks: 100 }, 2, true, null, null]]);
    // A repeat or an older batch is refused; nothing waits for a page timer or a minimum gap.
    expect(f.service.pose(pose(f))).toBe(false);
    expect(f.service.pose(pose(f, 40))).toBe(true);
    expect(f.batches).toHaveLength(2);
    expect(f.service.pose({ ...pose(f, 60), samples: [] })).toBe(false);
    expect(f.service.pose({ ...pose(f, 60), samples: Array(9).fill(sample) })).toBe(false);
    expect(f.service.pose({ ...pose(f, 60), meta: { style: "nope", track: 0, timer: 0, timerTicks: 0 } })).toBe(false);
    expect(f.service.command({ t: "chat", text: "hello" })).toBe(true);
    expect(f.service.command({ t: "spec", target: 999 })).toBe(false);
  } finally {
    f.service.leave();
  }
});
test("the room hears when the attempt turns into practice, with the movement, and again after a reconnect", async () => {
  const f = fixture();
  const practiceMessages = () => f.commands.filter((m) => (m as { t: string }).t === "practice");
  const wait = (ms: number) => {
    for (let waited = 0; waited < ms; waited += 50) f.advance();
  };
  try {
    f.service.practice(true);
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    expect(practiceMessages()).toEqual([]);
    f.service.pose(pose(f));
    expect(practiceMessages()).toEqual([{ t: "practice", on: true }]);
    // A restart on a practice spawn flips it twice in a moment: the room gets the latest state, once.
    f.service.practice(false);
    f.service.pose(pose(f, 40));
    f.service.practice(true);
    f.service.pose(pose(f, 60));
    expect(practiceMessages()).toHaveLength(1);
    f.service.practice(false);
    wait(600);
    f.service.pose(pose(f, 80));
    expect(practiceMessages()).toEqual([
      { t: "practice", on: true },
      { t: "practice", on: false },
    ]);
    // A new connection knows nothing of it: practising again is said again, a real run needs no message.
    f.service.practice(true);
    f.handlers[0].message(welcome("test"));
    f.service.pose(pose(f, 100));
    expect(practiceMessages()).toHaveLength(3);
    expect(practiceMessages()[2]).toEqual({ t: "practice", on: true });
  } finally {
    f.service.leave();
  }
});
test("game-paced batches go out with steady spacing while page timers are stalled", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    // The page clock never moves and flush() never runs, as in a throttled hidden page.
    for (let tick = 20; tick <= 2000; tick += 20) expect(f.service.pose(pose(f, tick))).toBe(true);
    expect(f.batches).toHaveLength(100);
    const ticks = f.poses.map((s) => s.tick);
    expect(ticks).toHaveLength(500);
    expect(ticks.every((tick, i) => tick === (i + 1) * 4)).toBe(true);
  } finally {
    f.service.leave();
  }
});
test("room reset and delayed account replies cannot open stale transports", async () => {
  let done!: (value: boolean) => void;
  const f = fixture(
    () =>
      new Promise((resolve) => {
        done = resolve;
      }),
  );
  const join = f.service.join("old");
  f.service.leave();
  done(true);
  await join;
  expect(f.handlers).toHaveLength(0);
});
test("stale room callbacks cannot affect another room or forward snapshots", async () => {
  const f = fixture();
  try {
    await f.service.join("old");
    const old = f.handlers[0];
    old.message(welcome("old"));
    await f.service.join("new");
    old.message(welcome("old"));
    expect(f.service.view.id).toBe("new");
    expect(f.service.view.room).toBeNull();
    f.handlers[1].message(welcome("new"));
    old.snapshot({ serverTime: 1, blocks: [{ slot: 1, meta: null, samples: [sample] }] }, 0);
    expect(f.sent.filter((m) => m.type === "roomSnapshot")).toHaveLength(0);
  } finally {
    f.service.leave();
  }
});
test("snapshot and server event guards reject malformed or oversized data", () => {
  const valid: Snapshot = { serverTime: 1, blocks: [{ slot: 1, meta: null, samples: [sample] }] };
  expect(validSnapshot(valid)).toBe(true);
  expect(validSnapshot({ ...valid, serverTime: -1 })).toBe(false);
  expect(validSnapshot({ ...valid, blocks: Array(65).fill(valid.blocks[0]) })).toBe(false);
  expect(validSnapshot({ ...valid, blocks: [{ slot: 1, meta: null, samples: [{ ...sample, x: Infinity }] }] })).toBe(
    false,
  );
  expect(validRoomEvent({ ...welcome("test"), players: Array(65).fill({}) } as never)).toBe(false);
  expect(validRoomEvent({ t: "vote", vote: { options: [null] } } as never)).toBe(false);
});
test("room snapshots stay bounded and cannot send more than20Hz", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    for (let i = 0; i < 10; i++)
      f.handlers[0].snapshot(
        { serverTime: i, blocks: [{ slot: 1, meta: null, samples: [{ ...sample, tick: i }] }] },
        0,
      );
    expect(f.sent.filter((m) => m.type === "roomSnapshot")).toHaveLength(1);
    f.advance();
    f.service.flush();
    const snapshots = f.sent.filter((m) => m.type === "roomSnapshot");
    expect(snapshots).toHaveLength(2);
    expect((snapshots[1] as { snapshot: Snapshot }).snapshot.blocks[0].samples.at(-1)?.tick).toBe(9);
  } finally {
    f.service.leave();
  }
});
test("due map change closes4001, tells native to load, then reconnects after native acknowledgment", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    f.handlers[0].message({ t: "change", change: { map: "bhop_other", tier: 2, at: Date.now() - 1000 } });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(f.closed).toContain(4001);
    expect(f.sent.find((m) => m.type === "roomEvent" && m.event.t === "nativeMap")).toMatchObject({
      event: { t: "nativeMap", map: "bhop_other" },
    });
    f.service.hostMap("bhop_other", true);
    expect(f.handlers).toHaveLength(1);
    f.service.hostMap("bhop_other", false);
    expect(f.handlers).toHaveLength(2);
    f.handlers[1].message(welcome("test", "bhop_other"));
    expect(f.service.view.map).toBe("bhop_other");
  } finally {
    f.service.leave();
  }
});

test("a future room change cannot reconnect just because its map is still loaded", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    f.handlers[0].message({ t: "change", change: { map: "bhop_eazy", tier: 1, at: Date.now() + 60_000 } });
    f.service.hostMap("bhop_eazy");
    expect(f.handlers).toHaveLength(1);
  } finally {
    f.service.leave();
  }
});

test("room race deadlines carry transport clock offset to the native state machine", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    const event = f.sent.find((message) => message.type === "roomEvent" && message.event.t === "welcome");
    expect(event?.type).toBe("roomEvent");
    if (event?.type === "roomEvent") expect(Math.abs(Number(event.event.nativeClockOffsetMs) - 5000)).toBeLessThan(10);
  } finally {
    f.service.leave();
  }
});

test("chat retains private kind and player marks for native display; nominations and timer metadata survive", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    f.handlers[0].message({
      t: "chat",
      text: "Only you",
      kind: "private",
      name: "Mod",
      staff: "admin",
      verified: true,
      at: 1,
    } as never);
    expect(f.service.view.chat[0]).toMatchObject({ kind: "private", verified: true });
    const lines = f.sent.filter((m) => m.type === "chatLine");
    expect(lines[0]).toMatchObject({ kind: "local" });
    expect(String(lines[0]?.text)).toStartWith("Connected to Test room");
    expect(lines[1]).toMatchObject({
      text: "Only you",
      kind: "private",
      verified: true,
    });
    f.handlers[0].message({ t: "nominations", list: [{ map: "bhop_eazy", name: "Mod" }] });
    expect(f.service.view.nominations).toHaveLength(1);
    f.handlers[0].snapshot(
      {
        serverTime: 1,
        blocks: [{ slot: 2, meta: { timer: 2, timerTicks: 100, style: 1, track: 0, ping: 30 }, samples: [sample] }],
      },
      0,
    );
    expect(f.service.view.metas["2"]).toMatchObject({ ping: 30, timerTicks: 100 });
  } finally {
    f.service.leave();
  }
});
test("latest native timer metadata is sent with its sample batch and kick stops native commands", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    f.service.pose(pose(f));
    f.service.pose({ ...pose(f, 40), meta: { style: "sideways", track: 0, timer: 3, timerTicks: 200 } });
    expect(f.batches[1]).toEqual([{ style: 3, track: 0, timer: 3, timerTicks: 200 }, 2, true, null, null]);
    f.handlers[0].message({ t: "kicked", reason: "Removed" });
    expect(f.service.view.status).toBe("closed");
    expect(f.service.command({ t: "chat", text: "late" })).toBe(false);
  } finally {
    f.service.leave();
  }
});
test("room audio fences duplicate gifts, vote refreshes, verified announcer identities and stale rooms", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    const old = f.handlers[0];
    old.message(welcome("test"));
    const gift = {
      t: "gift",
      batchId: "gift1",
      count: 1,
      names: ["A"],
      sender: { id: "b", name: "B" },
      recipients: [{ id: "a", name: "A" }],
    } as const;
    old.message(gift as never);
    old.message(gift as never);
    const vote = { id: 1, kind: "rtv", endsAt: Date.now() + 10000, options: [{ map: "bhop_eazy" }], counts: [0] };
    old.message({ t: "vote", vote } as never);
    old.message({ t: "vote", vote } as never);
    old.message({ t: "vote", vote: { ...vote, counts: [1] } } as never);
    const a = {
      runId: "run1",
      kind: "wr",
      slot: 2,
      name: "A",
      map: "bhop_eazy",
      style: "autohop",
      track: 0,
      time: 10,
      rank: 1,
    };
    old.message({ t: "announce", a } as never);
    old.message({ t: "announce", a } as never);
    const cues = f.sent.filter((m) => m.type === "audioCue");
    expect(cues.filter((m) => m.type === "audioCue" && m.id === "supporter_gift")).toHaveLength(1);
    expect(cues.filter((m) => m.type === "audioCue" && m.id === "vote_open")).toHaveLength(1);
    expect(cues.filter((m) => m.type === "audioCue" && m.id === "vote_tick")).toHaveLength(1);
    expect(f.sent.filter((m) => m.type === "announce")).toEqual([
      { type: "announce", event: "wr", id: "run1", remote: true },
    ]);
    await f.service.join("new");
    const before = f.sent.length;
    old.message(gift as never);
    expect(f.sent.length).toBe(before);
  } finally {
    f.service.leave();
  }
});

test("kick cancels scheduled map work and rejects delayed native map acknowledgments", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    const h = f.handlers[0];
    h.message(welcome("test"));
    h.message({ t: "change", change: { map: "bhop_other", tier: 2, at: Date.now() - 1000 } });
    h.message({ t: "kicked", reason: "Removed" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    f.service.hostMap("bhop_other");
    expect(f.service.view.status).toBe("closed");
    expect(f.service.view.change).toBeNull();
    expect(f.handlers).toHaveLength(1);
    expect(f.sent.filter((m) => m.type === "roomEvent" && m.event.t === "nativeMap")).toHaveLength(0);
    await f.service.join("test");
    expect(f.handlers).toHaveLength(2);
  } finally {
    f.service.leave();
  }
});
/**
 * A snapshot frame from web 0.0.36's room encoder (protocol.ts encodeSnapshot, the layout native decodes with its
 * vendored decodeSnapshot): a Segmented player (wire style 8), an Infinite one (9) and a Backwards one (10).
 */
const SNAPSHOT_0036 =
  "AgMA0klrAQIBCAACKADSBAAAkAEAAAABAAAgQQAAoEEAAIBCLAH0/wAAAEAAAAQBAACwQQAAoEEAAIBCLAH0/wAAAEAAAAIBAQkAAzcALhYAACADAAAAAQAA" +
  "8EEAAKBBAACAQiwB9P8AAABAAAADAgEKAQJGAGMAAACwBAAAAAEAACBCAACgQQAAgEIsAfT/AAAAQAAABAEAACRCAACgQQAAgEIsAfT/AAAAQAAAAQIAAgI=";
/** A 0.0.36 welcome for a socket that sent wire=11: every style in the roster, a practice tag, wide metas. */
function welcome0036(): ServerMsg {
  const players = ROOM_WIRE_STYLES.map((style, slot) => ({
    slot,
    id: `p${slot}`,
    name: `Player ${slot}`,
    style,
    ...(style === "backwards" ? { practice: true } : {}),
  }));
  return {
    ...(welcome("test") as Extract<ServerMsg, { t: "welcome" }>),
    players: players as never,
    metas: {
      8: { style: 8, track: 0, timer: 2, timerTicks: 1234, ping: 40 },
      9: { style: 9, track: 0, timer: 3, timerTicks: 5678, ping: 55 },
      10: { style: 10, track: 1, timer: 2, timerTicks: 99, ping: 70 },
    },
  };
}
const race = (style: string) => ({
  id: "r1",
  state: "challenge",
  map: "bhop_eazy",
  style,
  track: 0,
  you: "b",
  a: { name: "Web player", slot: 10, finish: null },
  b: { name: "Player", slot: 0, finish: null },
  expiresAt: Date.now() + 30000,
  goAt: null,
  endsAt: null,
});
test("web 0.0.36 snapshots with Segmented, Infinite and Backwards players pass and decode", async () => {
  const snapshot = decodeSnapshot(Buffer.from(SNAPSHOT_0036, "base64"));
  expect(snapshot).not.toBeNull();
  expect(validSnapshot(snapshot!)).toBe(true);
  expect(snapshot!.blocks.map((block) => block.meta?.style)).toEqual([8, 9, 10]);
  expect(snapshot!.blocks.map((block) => block.samples.length)).toEqual([2, 1, 2]);
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    f.handlers[0].snapshot(snapshot!, 0);
    const sent = f.sent.filter((m) => m.type === "roomSnapshot") as unknown as { snapshot: Snapshot }[];
    expect(sent).toHaveLength(1);
    expect(sent[0].snapshot.blocks.map((block) => block.slot)).toEqual([1, 2, 3]);
    expect(f.service.view.metas["3"]).toMatchObject({ style: 10, track: 1, timerTicks: 99 });
    // A style past this build's (a newer room) still passes; it shows without a style tag.
    const newer = {
      ...snapshot!,
      blocks: [{ ...snapshot!.blocks[0], meta: { ...snapshot!.blocks[0].meta!, style: 11 } }],
    };
    expect(validSnapshot(newer)).toBe(true);
  } finally {
    f.service.leave();
  }
});
test("web 0.0.36 welcomes, joins, patches and races with every style pass", async () => {
  const message = welcome0036();
  expect(validRoomEvent(message)).toBe(true);
  for (const style of ROOM_WIRE_STYLES) {
    expect(validRoomEvent({ t: "join", player: { slot: 20, id: "x", name: "X", style } } as never)).toBe(true);
    expect(validRoomEvent({ t: "player", slot: 20, patch: { style } } as never)).toBe(true);
    expect(validRoomEvent({ t: "race", race: race(style) } as never)).toBe(true);
  }
  expect(validRoomEvent({ t: "player", slot: 10, patch: { practice: true } } as never)).toBe(true);
  expect(validRoomEvent({ t: "join", player: { slot: 20, id: "x", name: "X", style: "zigzag" } } as never)).toBe(true);
  const f = fixture();
  try {
    await f.service.join("test");
    f.handlers[0].message(message);
    expect(f.service.view.status).toBe("open");
    expect(f.service.view.players).toHaveLength(ROOM_WIRE_STYLES.length);
    expect(f.service.view.players[10]).toMatchObject({ style: "backwards", practice: true });
    expect(f.service.view.metas["10"]).toMatchObject({ style: 10 });
  } finally {
    f.service.leave();
  }
});

test("room race views, clears, clocks, announcements and reconnects reach the host", async () => {
  const f = fixture();
  const { roomRace } = await import("./fixtures/room-race");
  try {
    await f.service.join("test");
    const r = roomRace();
    f.handlers[0].message({ ...welcome("test"), roomRace: r });
    expect(f.service.view.roomRace).toEqual(r);
    const live = { ...r, state: "live" as const };
    f.handlers[0].message({ t: "roomRace", race: live });
    expect(f.service.view.roomRace).toEqual(live);
    const event = [...f.sent].reverse().find((m) => m.type === "roomEvent");
    expect(event).toMatchObject({ event: { t: "roomRace", race: live } });
    if (event?.type === "roomEvent") expect(event.event.nativeClockOffsetMs).toBeGreaterThan(4900);
    f.handlers[0].message({ t: "chat", text: "Room race: GO", kind: "server", at: Date.now() });
    expect(f.sent.filter((m) => m.type === "chatLine" && m.text === "Room race: GO")).toHaveLength(1);
    f.handlers[0].message({ t: "roomRace", race: { ...r, you: 200 } });
    expect(f.service.view.roomRace).toEqual(live);
    f.handlers[0].message(welcome("test"));
    expect(f.service.view.roomRace).toBeNull();
    f.handlers[0].message({ t: "roomRace", race: live });
    f.handlers[0].message({ t: "roomRace", race: null });
    expect(f.service.view.roomRace).toBeNull();
    f.handlers[0].message({ t: "roomRace", race: live });
    f.handlers[0].status("closed");
    expect(f.service.view.roomRace).toBeNull();
    f.handlers[0].message(welcome("test"));
    f.handlers[0].message({ t: "roomRace", race: live });
    f.handlers[0].message({ t: "kicked", reason: "Test kick" });
    expect(f.service.view.roomRace).toBeNull();
    expect(f.sent).toContainEqual({
      type: "roomEvent",
      id: "test",
      generation: f.service.view.generation,
      event: { t: "nativeStatus", status: "closed", detail: "Test kick" },
    });
    f.service.leave();
    expect(f.service.view.roomRace).toBeNull();
  } finally {
    f.service.leave();
  }
});

test("when the spectated player leaves, nobody's row still watches them", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    const start = welcome("test");
    start.players = [
      { slot: 0, id: "me", name: "Player", style: "autohop", spec: 3 } as never,
      { slot: 2, id: "other", name: "Other", style: "autohop", spec: 3 } as never,
      { slot: 3, id: "runner", name: "Runner", style: "autohop", spec: null } as never,
      { slot: 4, id: "fourth", name: "Fourth", style: "autohop", spec: 2 } as never,
    ];
    f.handlers[0].message(start);
    f.handlers[0].message({ t: "leave", slot: 3, name: "Runner" } as never);
    const spec = Object.fromEntries(f.service.view.players.map((p) => [p.slot, p.spec]));
    expect(spec).toEqual({ 0: null, 2: null, 4: 2 });
  } finally {
    f.service.leave();
  }
});

test("the game's HUD feed rides on the state batch only for a room that takes it", async () => {
  const input = {
    tickInterval: 0.01,
    maxSpeed: 250,
    airAccelerate: 1000,
    ticks: [16, 17, 18, 19, 20].map((tick) => ({
      tick,
      keys: 1,
      forward: 450,
      side: 0,
      gain: 4,
      state: 0,
      yaw: 90,
      vx: 300,
      vy: 0,
    })),
    reports: [],
  };
  for (const inputs of [undefined, 1]) {
    const f = fixture();
    try {
      await f.service.join("test");
      const start = welcome("test");
      if (inputs) start.room = { ...start.room, inputs };
      f.handlers[0].message(start);
      expect(f.service.pose({ ...pose(f), input })).toBe(true);
      expect((f.batches[0] as unknown[])[3]).toEqual(inputs ? input : null);
      // A block the website's encoder can't write whole is left out; the batch still goes.
      expect(f.service.pose({ ...pose(f, 40), input: { ...input, ticks: [] } })).toBe(true);
      expect((f.batches[1] as unknown[])[3]).toBeNull();
    } finally {
      f.service.leave();
    }
  }
});

test("a reconnect keeps watching the same player, and quiet joins make no sound (mp 0.0.43)", async () => {
  const f = fixture();
  try {
    await f.service.join("test");
    const start = welcome("test");
    start.players = [
      { slot: 0, id: "me", name: "Player", style: "autohop", spec: 3 } as never,
      { slot: 3, id: "runner", name: "Runner", style: "autohop", spec: null } as never,
    ];
    f.handlers[0].message(start);
    // The first welcome on a connection never re-sends a target.
    expect(f.commands.filter((c) => (c as { t: string }).t === "spec")).toEqual([]);
    // The socket reconnects by itself: a second welcome on the same connection, the runner on a new slot.
    const again = welcome("test");
    again.players = [
      { slot: 0, id: "me", name: "Player", style: "autohop", spec: null } as never,
      { slot: 5, id: "runner", name: "Runner", style: "autohop", spec: null } as never,
    ];
    f.handlers[0].message(again);
    expect(f.commands.filter((c) => (c as { t: string }).t === "spec")).toEqual([{ t: "spec", target: 5 }]);
    // Not watching anyone: a reconnect sends nothing.
    f.handlers[0].message(again);
    expect(f.commands.filter((c) => (c as { t: string }).t === "spec")).toHaveLength(1);
    const joins = () => f.sent.filter((m) => m.type === "audioCue" && m.id === "player_join").length;
    f.handlers[0].message({
      t: "join",
      quiet: true,
      player: { slot: 6, id: "back", name: "Back", style: "autohop" },
    } as never);
    expect(joins()).toBe(0);
    f.handlers[0].message({ t: "join", player: { slot: 7, id: "new", name: "New", style: "autohop" } } as never);
    expect(joins()).toBe(1);
  } finally {
    f.service.leave();
  }
});

test("join and leave lines, and their sound, follow their setting", async () => {
  let shown = false;
  const f = fixture(undefined, () => shown);
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    const comeAndGo = (slot: number) => {
      const before = f.sent.length;
      f.handlers[0].message({ t: "join", player: { slot, id: `p${slot}`, name: "New", style: "autohop" } } as never);
      f.handlers[0].message({ t: "leave", slot, name: "New" } as never);
      return f.sent
        .slice(before)
        .filter((m) => m.type === "chatLine" || (m.type === "audioCue" && m.id === "player_join"));
    };
    expect(comeAndGo(6)).toEqual([]);
    expect(f.service.view.players.some((p) => p.slot === 6)).toBe(false);
    shown = true;
    expect(comeAndGo(7)).toHaveLength(3);
  } finally {
    f.service.leave();
  }
});

test("the chat key line shows in a player's first rooms and goes for good once they open the chat", async () => {
  const kept = { local: globalThis.localStorage, session: globalThis.sessionStorage };
  const storage = () => {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    } as unknown as Storage;
  };
  globalThis.localStorage = storage();
  globalThis.sessionStorage = storage();
  const f = fixture();
  const lines = () => f.sent.flatMap((m) => (m.type === "chatKeyLine" ? [m.text] : []));
  try {
    await f.service.join("test");
    f.handlers[0].message(welcome("test"));
    expect(lines()).toEqual(["Set a chat key in Settings → Keys to chat"]);
    f.service.leave();
    expect(lines()).toHaveLength(2);
    expect(lines()[1]).toBe("");
    await f.service.join("other");
    f.handlers[1].message(welcome("other"));
    f.service.chatOpened();
    f.service.leave();
    await f.service.join("third");
    f.handlers[2].message(welcome("third"));
    expect(lines()).toHaveLength(4);
  } finally {
    f.service.leave();
    globalThis.localStorage = kept.local;
    globalThis.sessionStorage = kept.session;
  }
});

test("the game hears your ping when it changes, at most once a second", async () => {
  const f = fixture();
  const pings = () =>
    f.sent.flatMap((m) => (m.type === "roomEvent" && m.event.t === "nativePing" ? [m.event.ms as number] : []));
  try {
    await f.service.join("test");
    f.service.flush();
    f.transport.rtt = 31.6;
    f.handlers[0].message(welcome("test"));
    f.service.flush();
    f.transport.rtt = 45;
    f.service.flush();
    expect(pings()).toEqual([32]);
    f.advance(1000);
    f.service.flush();
    f.advance(1000);
    f.service.flush();
    expect(pings()).toEqual([32, 45]);
  } finally {
    f.service.leave();
  }
});

test("gain logs: asked for at the room's bar, yours rides the next state batch, others' lines by name (0.0.43)", async () => {
  const handlers: RoomHandlers[] = [],
    commands: unknown[] = [],
    batches: unknown[][] = [];
  const shown: string[] = [];
  const room = { bar: null as number | null };
  const transport: RoomTransport = {
    send: (value) => commands.push(value),
    pushSample: () => {},
    flushSamples: (...value) => batches.push(value),
    close: () => {},
  };
  const service = new NativeRoomService({
    ensureAccount: async () => true,
    connect: (_id, h) => (handlers.push(h), transport),
    send: () => {},
    gainLogs: {
      roomBar: (value) => void (room.bar = value),
      wanted: (roomBar) => roomBar,
      other: (log, name) => void shown.push(`${name} ${log.gain}`),
      hidden: (id) => id === "muted",
    },
  });
  const log = { jump: 6, jumps: 6, gain: 91.5, sync: 93, strafes: 25, ticks: 400 };
  try {
    await service.join("test");
    // An older room (no room.logs): nothing asked, nothing relayed.
    handlers[0].message(welcome("test"));
    expect(service.relayLog(log)).toBe(false);
    const start = welcome("test");
    start.room = { ...start.room, logs: 85 } as never;
    start.players = [
      { slot: 0, id: "me", name: "Player", style: "autohop" } as never,
      { slot: 2, id: "ana", name: "Ana", style: "autohop" } as never,
      { slot: 3, id: "muted", name: "Muted", style: "autohop" } as never,
    ];
    handlers[0].message(start);
    expect(room.bar).toBe(85);
    expect(commands).toContainEqual({ t: "logs", min: 85 });
    expect(service.relayLog(log)).toBe(true);
    const batch = {
      generation: service.view.generation,
      id: service.view.id,
      map: "bhop_eazy",
      samples: [16, 12, 8, 4, 0].map((back) => ({ ...sample, tick: 20 - back })),
      meta: { style: "autohop", track: 0, timer: 2, timerTicks: 100 },
    };
    expect(service.pose(batch)).toBe(true);
    expect(batches.at(-1)?.[4]).toEqual(log);
    expect(service.pose({ ...batch, samples: batch.samples.map((s) => ({ ...s, tick: s.tick + 20 })) })).toBe(true);
    expect(batches.at(-1)?.[4]).toBeNull();
    // Lines from the room: by name, never your own slot's or a muted player's.
    const logs = [0, 2, 3].map((slot) => ({ slot, log }));
    handlers[0].snapshot({ ...decodeSnapshot(Buffer.from(SNAPSHOT_0036, "base64"))!, logs } as Snapshot, 0);
    expect(shown).toEqual(["Ana 91.5"]);
  } finally {
    service.leave();
  }
  expect(room.bar).toBeNull();
});
test("a Daily room's day reaches main.ts before the host hears of the room's map", async () => {
  const order: string[] = [];
  const handlers: RoomHandlers[] = [];
  const service = new NativeRoomService({
    ensureAccount: async () => true,
    connect: (_id, h) => {
      handlers.push(h);
      return { send() {}, pushSample() {}, flushSamples() {}, close() {}, toLocal: (v) => v } as RoomTransport;
    },
    send: (value) => {
      const event = (value as { event?: { t?: string } }).event;
      if (value.type === "roomEvent" && event?.t) order.push(`host:${event.t}`);
    },
    dailyRoom: (daily) => order.push(`daily:${daily.day}:${daily.style}`),
  });
  try {
    await service.join("daily");
    const day = { day: "2026-11-27", style: "sideways", endsAt: Date.now() + 3_600_000 };
    handlers[0].message({ ...welcome("daily"), room: { ...welcome("daily").room, daily: day } });
    expect(order).toEqual(["daily:2026-11-27:sideways", "host:welcome"]);
    const next = { ...day, day: "2026-11-28", style: "autohop" };
    handlers[0].message({
      t: "map",
      map: { name: "bhop_next", tier: 2, startedAt: 0, endsAt: Date.now() + 1000, daily: next },
      nextMap: null,
    } as never);
    expect(order.slice(2)).toEqual(["daily:2026-11-28:autohop", "host:map"]);
    // Any other room says nothing.
    await service.join("plain");
    order.length = 0;
    handlers[1].message(welcome("plain"));
    expect(order).toEqual(["host:welcome"]);
  } finally {
    service.leave();
  }
});
