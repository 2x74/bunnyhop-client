import { describe, expect, test } from "bun:test";
import { RETRY_ATTEMPTS, parsePendingUpload, retryDelayMs, type PendingUpload } from "./pending-uploads";
import { NativeRunService, type RunApi, type RunServiceStatus, type VersionPolicy } from "./run-service";

const identity = {
  map: "bhop_eazy",
  track: 0,
  style: "autohop" as const,
  build: "bunnyhop-native/123456789abc",
  wasm: "bunnyhop-web/abcdef012345",
};
// Far off: an upload a test leaves unanswered times out a minute later, and with no version admitted by then its retry
// would spin on this file's instant sleep and hang the whole test process.
const allowed: VersionPolicy = {
  wasm: identity.wasm,
  native: [{ build: identity.build, wasm: identity.wasm, until: Date.now() + 24 * 3600_000 }],
};
const replayId = "bhop_eazy-1763500000000000000.bhr";
const bytes = "bhr-mock-transport-bytes";

/** The host's store, in memory: records by replay id and the archive's replays. */
class MemoryStore {
  records = new Map<string, PendingUpload>();
  replays = new Map<string, string>([[replayId, btoa(bytes)]]);
  async list() {
    return [...this.records.values()].map((record) => structuredClone(record));
  }
  async save(record: PendingUpload) {
    this.records.set(record.id, structuredClone(record));
  }
  async remove(id: string) {
    this.records.delete(id);
  }
  async replay(id: string) {
    return this.replays.get(id) ?? null;
  }
}

type Answer = () => Promise<{ id?: string; status: string; code?: string }>;
const httpError = (status: number, code = "server_error", message = "failed") =>
  Object.assign(new Error(message), { status, code });

function fixture(
  answers: Answer[],
  store = new MemoryStore(),
  account: string | null = "user-1",
  sleep: (ms: number) => Promise<void> = async () => {},
  version: () => Promise<VersionPolicy> = async () => allowed,
) {
  const statuses: RunServiceStatus[] = [];
  const uploads: { bytes: string; beats: string[] }[] = [];
  const uploaded: string[] = [];
  let me = account;
  let checks = 0;
  const api: RunApi = {
    runBeat: async () => ({ sid: "session", token: `t${uploads.length}` }),
    submitRun: async (sent, options) => {
      uploads.push({ bytes: new TextDecoder().decode(sent), beats: options.beats });
      const answer = answers.shift() ?? (async () => ({ id: "stored", status: "verified" }));
      return answer() as ReturnType<RunApi["submitRun"]>;
    },
    submission: async () => ({ id: "stored", status: "verified" }),
  };
  const service = new NativeRunService({
    api,
    version,
    origin: () => "https://bunnyhop.lol",
    send: (status) => statuses.push(status),
    account: async () => {
      checks++;
      return me;
    },
    uploads: store,
    sleep,
    retryDelayMs: () => 0,
    savedRunUploaded: (map) => uploaded.push(map),
  });
  return {
    service,
    store,
    statuses,
    uploads,
    uploaded,
    accountChecks: () => checks,
    signIn: (id: string | null) => {
      me = id;
      service.refreshAccount();
    },
  };
}

/** Lets the service's background retries run to completion. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function finishedRun(f: ReturnType<typeof fixture>, id = replayId, generation = 1) {
  const beat = { type: "beat", generation, ...identity, hash: "1234abcd", paused: false };
  await f.service.receive({ type: "reset", generation });
  await f.service.receive({ ...beat, tick: 0 });
  await f.service.receive({ ...beat, tick: 400 });
  await f.service.receive({ type: "finish", generation, ...identity, replayId: id, replayBase64: btoa(bytes) });
  await settle();
}

describe("failed native uploads are sent again", () => {
  for (const [name, failure] of [
    ["a 500", () => Promise.reject(httpError(500))],
    ["a 503", () => Promise.reject(httpError(503))],
    ["no connection", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a 408", () => Promise.reject(httpError(408, "timeout"))],
    ["a 429", () => Promise.reject(httpError(429, "too_many_requests"))],
  ] as const) {
    test(`after ${name}, with the same bytes and beats, and the stored record is dropped`, async () => {
      const f = fixture([failure, failure]);
      await finishedRun(f);
      expect(f.uploads.length).toBe(3);
      expect(new Set(f.uploads.map((u) => u.bytes))).toEqual(new Set([bytes]));
      expect(f.uploads.every((u) => u.beats.join() === "t0,t0")).toBe(true);
      expect(f.store.records.size).toBe(0);
      expect(f.uploaded).toEqual([identity.map]);
      const kept = f.statuses.find((s) => s.status === "kept");
      expect(kept?.message).toContain("uploads by itself");
      expect(kept?.sendsLater).toBe(true);
    });
  }

  for (const [name, refusal] of [
    ["a 400", httpError(400, "bad_replay", "replay longer than 2880000 ticks (8 hours)")],
    ["a 403", httpError(403, "forbidden", "not yours")],
    ["a 413", httpError(413, "too_large", "replay is larger than the 16 MB limit")],
  ] as const) {
    test(`never after ${name}`, async () => {
      const f = fixture([() => Promise.reject(refusal)]);
      await finishedRun(f);
      expect(f.uploads.length).toBe(1);
      expect(f.store.records.size).toBe(0);
      expect(f.statuses.at(-1)?.message).toContain(`The server refused this run: ${refusal.message}.`);
    });
  }

  test("a resend the server refuses is dropped, not reported as uploaded", async () => {
    const f = fixture([() => Promise.reject(httpError(502)), () => Promise.reject(httpError(400, "bad_replay"))]);
    await finishedRun(f);
    expect(f.uploads.length).toBe(2);
    expect(f.store.records.size).toBe(0);
    expect(f.uploaded).toEqual([]);
  });

  test("stops after its attempts, and keeps the replay in the archive", async () => {
    const down = () => Promise.reject(httpError(500));
    const f = fixture(Array.from({ length: RETRY_ATTEMPTS + 5 }, () => down));
    await finishedRun(f);
    expect(f.uploads.length).toBe(1 + RETRY_ATTEMPTS);
    expect(f.store.records.size).toBe(0);
    expect(f.store.replays.has(replayId)).toBe(true);
    expect(f.statuses.at(-1)?.message).toContain("Stopped trying to upload this run.");
  });
});

describe("a failed upload survives a restart", () => {
  /** A run whose upload fails, and the game closes while it waits to send it again. */
  async function storedRun(): Promise<MemoryStore> {
    const f = fixture([() => Promise.reject(httpError(500))], new MemoryStore(), "user-1", () => new Promise(() => {}));
    await finishedRun(f);
    expect(f.uploads.length).toBe(1);
    return f.store;
  }

  test("the record holds the beats, the account and the archive's replay id", async () => {
    const store = await storedRun();
    const [record] = await store.list();
    expect(record).toMatchObject({
      id: replayId,
      account: "user-1",
      ...identity,
      beats: ["t0", "t0"],
      gaps: 0,
      attempts: 0,
    });
    expect(parsePendingUpload(replayId, JSON.parse(JSON.stringify(record)))).toEqual(record);
  });

  test("the next start sends it under the same account, from the archived replay", async () => {
    const store = await storedRun();
    const f = fixture([], store, "user-1");
    await settle();
    expect(f.uploads).toEqual([{ bytes, beats: ["t0", "t0"] }]);
    expect(store.records.size).toBe(0);
    expect(f.uploaded).toEqual([identity.map]);
    // A resent run says nothing on the HUD of whatever run is on screen now.
    expect(f.statuses).toEqual([]);
  });

  test("another account never sends it, and it waits for its own", async () => {
    const store = await storedRun();
    const f = fixture([], store, "user-2");
    await settle();
    expect(f.uploads).toEqual([]);
    expect(store.records.size).toBe(1);
    f.signIn("user-1");
    await settle();
    expect(f.uploads.length).toBe(1);
    expect(store.records.size).toBe(0);
  });

  test("a replay deleted from the archive drops its record without sending", async () => {
    const store = await storedRun();
    store.replays.clear();
    const f = fixture([], store, "user-1");
    await settle();
    expect(f.uploads).toEqual([]);
    expect(store.records.size).toBe(0);
  });

  test("a record that isn't one this client wrote is ignored", () => {
    expect(parsePendingUpload(replayId, { id: replayId })).toBeNull();
    expect(parsePendingUpload("../x.bhr", { id: "../x.bhr" })).toBeNull();
  });
});

describe("a run finished before the server could take it survives a restart", () => {
  const never = () => new Promise<void>(() => {});
  const notListed: VersionPolicy = { wasm: identity.wasm, native: [] };
  const refusal = (code: string) => async () => ({ id: "", status: "rejected", code });
  const offline = () => Promise.reject(new TypeError("Failed to fetch"));

  for (const [name, answers, version, message] of [
    ["offline", [], offline, "Could not check whether this game version is accepted."],
    ["on a build the server doesn't list", [], async () => notListed, "isn't accepted"],
    ["when the server refuses the build", [refusal("client_build_not_allowed")], undefined, "isn't accepted"],
    ["over a guest's limit", [refusal("guest_limit")], undefined, "can't take this run yet"],
    ["over the rate limit", [refusal("rate_limited")], undefined, "can't take this run yet"],
  ] as [string, Answer[], (() => Promise<VersionPolicy>) | undefined, string][]) {
    test(name, async () => {
      const closed = fixture(answers, new MemoryStore(), "user-1", never, version);
      await finishedRun(closed);
      const [record] = await closed.store.list();
      expect(record).toMatchObject({ id: replayId, account: "user-1", beats: ["t0", "t0"], attempts: 0 });
      expect(closed.statuses.at(-1)?.message).toContain(message);
      expect(closed.statuses.at(-1)?.message).toContain("even after a restart");

      const next = fixture([], closed.store);
      await settle();
      expect(next.uploads).toEqual([{ bytes, beats: ["t0", "t0"] }]);
      expect(next.uploaded).toEqual([identity.map]);
      expect(next.store.records.size).toBe(0);
    });
  }

  test("waiting for the server uses up none of the run's attempts", async () => {
    let checks = 0;
    const version = async () => (++checks > 3 * RETRY_ATTEMPTS ? allowed : notListed);
    const f = fixture([], new MemoryStore(), "user-1", undefined, version);
    await finishedRun(f);
    expect(f.uploads).toHaveLength(1);
    expect(f.statuses.at(-1)?.status).toBe("verified");
    expect(f.store.records.size).toBe(0);
  });

  test("an account check while it waits doesn't send it twice", async () => {
    const wakes: (() => void)[] = [];
    let online = false;
    const f = fixture(
      [],
      new MemoryStore(),
      "user-1",
      () => new Promise((resolve) => wakes.push(resolve)),
      () => (online ? Promise.resolve(allowed) : offline()),
    );
    await finishedRun(f);
    f.signIn("user-1");
    await settle();
    online = true;
    for (const wake of wakes.splice(0)) wake();
    await settle();
    expect(f.uploads).toHaveLength(1);
  });

  test("every run of an evening offline is stored, and all go up once the server answers", async () => {
    const wakes: (() => void)[] = [];
    let online = false;
    const store = new MemoryStore();
    const f = fixture(
      [],
      store,
      "user-1",
      () => new Promise((resolve) => wakes.push(resolve)),
      () => (online ? Promise.resolve(allowed) : offline()),
    );
    const runs = 11;
    for (let run = 1; run <= runs; run++) {
      const id = `bhop_eazy-${run}.bhr`;
      store.replays.set(id, btoa(bytes));
      await finishedRun(f, id, run);
    }
    expect(store.records.size).toBe(runs);
    online = true;
    for (let round = 0; round < 3; round++) {
      for (const wake of wakes.splice(0)) wake();
      await settle();
    }
    expect(f.uploads).toHaveLength(runs);
    expect(store.records.size).toBe(0);
  });

  test("runs of a version that's no longer accepted don't hold up the others", async () => {
    const closed = fixture([], new MemoryStore(), "user-1", never, offline);
    await finishedRun(closed);
    const store = closed.store;
    const [record] = await store.list();
    for (let run = 1; run <= 10; run++) {
      const id = `a-${run}.bhr`;
      store.records.set(id, { ...record, id, build: "bunnyhop-native/00000000000a" });
    }
    // The oldest are listed first.
    store.records.delete(replayId);
    store.records.set(replayId, record);
    const next = fixture([], store);
    await settle();
    expect(next.uploads).toHaveLength(1);
    expect(store.records.size).toBe(10);
  });

  test("a full disk doesn't stop the upload while the game stays open", async () => {
    const store = new MemoryStore();
    store.save = async () => {
      throw new Error("disk full");
    };
    let checks = 0;
    const f = fixture([], store, "user-1", undefined, () => (checks++ ? Promise.resolve(allowed) : offline()));
    await finishedRun(f);
    expect(f.uploads).toHaveLength(1);
    expect(f.statuses.at(-1)?.status).toBe("verified");
  });
});

describe("a run finished while the account can't be checked", () => {
  /** Sleeps that end when the test says so. */
  function clock() {
    const wakes: (() => void)[] = [];
    return {
      sleep: () => new Promise<void>((resolve) => wakes.push(resolve)),
      wake: async () => {
        for (const wake of wakes.splice(0)) wake();
        await settle();
      },
    };
  }

  test("is stored for the account that played it, and sent after a restart", async () => {
    const closed = fixture([], new MemoryStore(), "user-1", clock().sleep);
    await settle();
    closed.signIn(null);
    await finishedRun(closed);
    expect(closed.uploads).toEqual([]);
    expect((await closed.store.list())[0]).toMatchObject({ account: "user-1", beats: [], gaps: 2 });
    expect(closed.statuses.at(-1)?.message).toContain("Your account could not be checked.");
    expect(closed.statuses.at(-1)?.message).toContain("even after a restart");

    const next = fixture([], closed.store);
    await settle();
    expect(next.uploads).toHaveLength(1);
  });

  test("goes up once the check works again, without using up its attempts", async () => {
    const time = clock();
    const f = fixture([], new MemoryStore(), "user-1", time.sleep);
    await settle();
    f.signIn(null);
    await finishedRun(f);
    for (let round = 0; round < 2 * RETRY_ATTEMPTS; round++) await time.wake();
    expect(f.uploads).toEqual([]);
    expect((await f.store.list())[0].attempts).toBe(0);
    f.signIn("user-1");
    await time.wake();
    expect(f.uploads).toHaveLength(1);
    expect(f.statuses.at(-1)?.status).toBe("verified");
  });

  test("waits in memory when the game started offline, and is stored as soon as the account is known", async () => {
    const f = fixture([], new MemoryStore(), null, clock().sleep);
    await finishedRun(f);
    expect(f.store.records.size).toBe(0);
    expect(f.statuses.at(-1)?.message).toContain("Leave the game open");
    f.signIn("user-1");
    await settle();
    expect((await f.store.list())[0]).toMatchObject({ id: replayId, account: "user-1" });
  });

  test("the check is made again by itself", async () => {
    const time = clock();
    const f = fixture([], new MemoryStore(), null, time.sleep);
    await settle();
    expect(f.accountChecks()).toBe(1);
    await time.wake();
    expect(f.accountChecks()).toBe(2);
  });

  test("another account never gets it", async () => {
    const time = clock();
    const f = fixture([], new MemoryStore(), "user-1", time.sleep);
    await settle();
    f.signIn(null);
    await finishedRun(f);
    f.signIn("user-2");
    await time.wake();
    expect(f.uploads).toEqual([]);
    expect(f.store.records.size).toBe(1);
  });
});

describe("a waiting upload isn't lost", () => {
  const held = () => {
    let end!: (error: Error) => void;
    const answer: Answer = () => new Promise((_resolve, reject) => (end = reject));
    return { answer, fail: () => end(httpError(502)) };
  };

  test("another account signs in while it's sending and the send fails: it stays for its own account", async () => {
    const sending = held();
    const f = fixture([sending.answer]);
    void finishedRun(f);
    await settle();
    expect(f.uploads).toHaveLength(1);
    f.signIn("user-2");
    await settle();
    sending.fail();
    await settle();
    expect(f.uploads).toHaveLength(1);
    expect((await f.store.list())[0]).toMatchObject({ id: replayId, account: "user-1" });
    f.signIn("user-1");
    await settle();
    expect(f.uploads).toHaveLength(2);
    expect(f.store.records.size).toBe(0);
  });

  test("it's on disk while the account is still being checked", async () => {
    const f = fixture([]);
    await settle();
    await f.service.receive({ type: "reset", generation: 1 });
    const beat = { type: "beat", generation: 1, ...identity, hash: "1234abcd", paused: false };
    await f.service.receive({ ...beat, tick: 0 });
    let answer!: (id: string) => void;
    f.signIn(new Promise<string>((resolve) => (answer = resolve)) as unknown as string);
    void f.service.receive({ type: "finish", generation: 1, ...identity, replayId, replayBase64: btoa(bytes) });
    await settle();
    expect(f.uploads).toEqual([]);
    expect((await f.store.list())[0]).toMatchObject({ id: replayId, account: "user-1" });
    answer("user-1");
    await settle();
    expect(f.uploads).toHaveLength(1);
    expect(f.store.records.size).toBe(0);
  });

  test("a replay that can't be read right now is asked for again", async () => {
    const closed = fixture(
      [],
      new MemoryStore(),
      "user-1",
      () => new Promise<never>(() => {}),
      async () => {
        throw new TypeError("Failed to fetch");
      },
    );
    await finishedRun(closed);
    const store = closed.store;
    const read = store.replay.bind(store);
    let reads = 0;
    store.replay = async (id) => {
      if (++reads < 3) throw new Error("The replay could not be read in time.");
      return read(id);
    };
    const next = fixture([], store);
    await settle();
    expect(reads).toBe(3);
    expect(next.uploads).toHaveLength(1);
    expect(store.records.size).toBe(0);
  });

  test("a sign-in page in place of the server's answer isn't a refusal", async () => {
    const f = fixture([async () => ({ id: "", status: "rejected", code: "error" })]);
    await finishedRun(f);
    expect(f.uploads).toHaveLength(2);
    expect(f.uploaded).toEqual([identity.map]);
    expect(f.store.records.size).toBe(0);
  });
});

describe("quick finishes in a row", () => {
  const never = () => new Promise<never>(() => {});
  /** Finishes without waiting for the uploads, as the host does. */
  async function finishes(f: ReturnType<typeof fixture>, runs: number) {
    for (let generation = 1; generation <= runs; generation++) {
      await f.service.receive({ type: "reset", generation });
      const id = `bhop_eazy-${generation}.bhr`;
      void f.service.receive({ type: "finish", generation, ...identity, replayId: id, replayBase64: btoa(bytes) });
      await settle();
    }
  }

  test("runs waiting for a verdict don't stop the next upload", async () => {
    const queued: Answer = async () => ({ id: "stored", status: "queued" });
    const f = fixture(Array(6).fill(queued), new MemoryStore(), "user-1", never);
    await finishes(f, 6);
    expect(f.uploads).toHaveLength(6);
    expect(f.statuses.some((status) => status.status === "kept")).toBe(false);
  });

  test("a finish while four others are still uploading is stored, not dropped", async () => {
    const f = fixture(Array(4).fill(never), new MemoryStore(), "user-1", never);
    await finishes(f, 5);
    expect(f.uploads).toHaveLength(4);
    // The four on their way are on disk too, in case the game closes first.
    expect([...f.store.records.keys()].sort()).toEqual([1, 2, 3, 4, 5].map((n) => `bhop_eazy-${n}.bhr`));
    expect(f.statuses.at(-1)?.message).toContain("uploads by itself");
  });
});

// !submitseg (practice_segmented.hpp): the offer's own upload, detached from the attempt on screen.
describe("a practice finish sent to Segmented", () => {
  const segmented = { ...identity, style: "segmented" as const };
  async function submitted(f: ReturnType<typeof fixture>) {
    await f.service.receive({ type: "reset", generation: 2 });
    await f.service.receive({
      type: "segmentedFinish",
      generation: 1,
      ...segmented,
      replayId,
      replayBase64: btoa(bytes),
    });
    await settle();
  }

  test("is sent again as itself, never as a Normal run, and only once it's taken", async () => {
    const f = fixture([() => Promise.reject(httpError(503))]);
    await submitted(f);
    expect(f.uploads).toEqual([
      { bytes, beats: [] },
      { bytes, beats: [] },
    ]);
    expect(f.store.records.size).toBe(0);
    // The attempt on screen still uploads as itself.
    await f.service.receive({
      type: "finish",
      generation: 2,
      ...identity,
      replayId: "other.bhr",
      replayBase64: btoa("x"),
    });
    expect(f.uploads).toHaveLength(3);
  });

  test("a refusal is final: no resend and no Normal upload", async () => {
    const f = fixture([() => Promise.reject(httpError(422, "bad_segments", "segment load mismatch"))]);
    await submitted(f);
    expect(f.uploads).toHaveLength(1);
    expect(f.store.records.size).toBe(0);
    expect(f.statuses.at(-1)?.message).toContain("The server refused this run");
  });

  test("survives a restart as a Segmented record and goes up once", async () => {
    const first = fixture(
      [() => Promise.reject(httpError(500))],
      new MemoryStore(),
      "user-1",
      () => new Promise(() => {}),
    );
    await submitted(first);
    const [record] = await first.store.list();
    expect(record).toMatchObject({ id: replayId, style: "segmented", beats: [], gaps: 0 });
    const next = fixture([], first.store, "user-1");
    // A second account check while it's being sent doesn't send it twice.
    next.signIn("user-1");
    await settle();
    expect(next.uploads).toEqual([{ bytes, beats: [] }]);
    expect(first.store.records.size).toBe(0);
  });
});

describe("closing the game while a run uploads", () => {
  const never = () => new Promise<never>(() => {});
  test("loses nothing: the next start sends the same bytes and beats", async () => {
    const store = new MemoryStore();
    void finishedRun(fixture([never], store));
    await settle();
    expect([...store.records.keys()]).toEqual([replayId]);
    const next = fixture([], store);
    await settle();
    expect(next.uploads).toEqual([{ bytes, beats: ["t0", "t0"] }]);
    expect(store.records.size).toBe(0);
  });
  test("an account check while it uploads doesn't send it twice", async () => {
    const f = fixture([never]);
    void finishedRun(f);
    await settle();
    f.service.refreshAccount();
    await settle();
    expect(f.uploads).toHaveLength(1);
  });
  test("a run the server took leaves nothing on disk", async () => {
    const f = fixture([]);
    await finishedRun(f);
    expect(f.uploads).toHaveLength(1);
    expect(f.store.records.size).toBe(0);
  });
});

test("the connection coming back sends a waiting run at once", async () => {
  const f = fixture([() => Promise.reject(httpError(503))], new MemoryStore(), "user-1", () => new Promise(() => {}));
  await finishedRun(f);
  expect(f.uploads).toHaveLength(1);
  f.service.online();
  await settle();
  expect(f.uploads).toHaveLength(2);
  expect(f.uploads[1]).toEqual(f.uploads[0]);
  expect(f.store.records.size).toBe(0);
});

test("the backoff doubles from 30 s to an hour, and lasts longer than a day", () => {
  const waits = Array.from({ length: RETRY_ATTEMPTS }, (_, round) => retryDelayMs(round, 0.5));
  expect(waits.reduce((a, b) => a + b, 0)).toBeGreaterThan(23 * 3600_000);
  expect([0, 1, 2, 5, 6, 12].map((round) => retryDelayMs(round, 0.5))).toEqual([
    30_000, 60_000, 120_000, 960_000, 1_920_000, 3_600_000,
  ]);
});
