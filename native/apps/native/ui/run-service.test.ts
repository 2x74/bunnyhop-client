import { describe, expect, test } from "bun:test";
import { styleByName } from "../../web/src/chat-commands";
import { styleAt, styleIndex } from "../../web/src/net/protocol";
import { STYLE_DEFS, isStyleId, styleSettings } from "../../web/src/styles";
import {
  MAX_REPLAY_BYTES,
  NativeRunService,
  nativeBuildAllowed,
  replayBytes,
  type RunApi,
  type RunServiceStatus,
  type VersionPolicy,
} from "./run-service";

const identity = {
  map: "bhop_eazy",
  track: 0,
  style: "autohop" as const,
  build: "bunnyhop-native/123456789abc",
  wasm: "bunnyhop-web/abcdef012345",
};
const allowed: VersionPolicy = {
  wasm: identity.wasm,
  native: [{ build: identity.build, wasm: identity.wasm, until: Date.now() + 60_000 }],
};
const beat = (generation: number, tick: number, paused = false) => ({
  type: "beat",
  generation,
  ...identity,
  tick,
  hash: "1234abcd",
  paused,
});
const finish = (generation: number) => ({
  type: "finish",
  generation,
  ...identity,
  replayBase64: btoa("bhr-mock-transport-bytes"),
});
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function fixture(
  policy: () => Promise<VersionPolicy> = async () => allowed,
  dpi?: () => number | null,
  verifiedBest?: () => void,
) {
  const statuses: RunServiceStatus[] = [],
    bodies: Parameters<RunApi["runBeat"]>[0][] = [],
    uploads: { bytes: Uint8Array; beats: string[] }[] = [];
  const requests: ReturnType<typeof deferred<{ sid: string; token: string }>>[] = [];
  const api: RunApi = {
    runBeat: (body) => {
      bodies.push(body);
      const request = deferred<{ sid: string; token: string }>();
      requests.push(request);
      return request.promise;
    },
    submitRun: async (bytes, options) => {
      uploads.push({ bytes, beats: options.beats });
      return { id: "verified-run", status: "verified", rank: 1 };
    },
    submission: async () => ({ id: "verified-run", status: "verified" }),
  };
  const service = new NativeRunService({
    api,
    version: policy,
    origin: () => "https://bunnyhop.lol",
    send: (status) => statuses.push(status),
    dpi,
    verifiedBest,
  });
  return { service, api, statuses, bodies, uploads, requests };
}
async function reset(service: NativeRunService, generation = 1) {
  await service.receive({ type: "reset", generation });
}

describe("native run service, mocked network only", () => {
  test("tokens follow send slots when replies arrive out of order", async () => {
    const f = fixture();
    await reset(f.service);
    const first = f.service.receive(beat(1, 0));
    f.requests[0].resolve({ sid: "session", token: "t0" });
    await first;
    const a = f.service.receive(beat(1, 400)),
      b = f.service.receive(beat(1, 800));
    f.requests[2].resolve({ sid: "session", token: "t2" });
    await b;
    f.requests[1].resolve({ sid: "session", token: "t1" });
    await a;
    await f.service.receive(finish(1));
    expect(f.uploads[0].beats).toEqual(["t0", "t1", "t2"]);
    expect(f.bodies.slice(1).every((body) => body.sid === "session")).toBe(true);
    expect(f.statuses.at(-1)?.status).toBe("verified");
  });
  test("the run's mouse settings go with the upload and its diagnostics follow the stored run", async () => {
    const f = fixture();
    const mice: unknown[] = [];
    const attached: { id: string; diagnostics: object }[] = [];
    f.api.submitRun = async (_bytes, options) => {
      mice.push(options.mouse);
      return { id: "stored-run", status: "verified", rank: 3 };
    };
    f.api.runDiagnostics = async (id, diagnostics) => {
      attached.push({ id, diagnostics });
    };
    await reset(f.service);
    const first = f.service.receive(beat(1, 0));
    f.requests[0].resolve({ sid: "session", token: "t0" });
    await first;
    const diagnostics = { fps: 997, client: { kind: "native" } };
    await f.service.receive({ ...finish(1), diagnostics, mouse: { sensitivity: 1.2 } });
    expect(mice).toEqual([{ sensitivity: 1.2, dpi: null }]);
    expect(attached).toEqual([{ id: "stored-run", diagnostics }]);
  });
  test("a verified new best offers to keep the run; a slower run and an unverified best don't", async () => {
    for (const [answer, offers] of [
      [{ id: "best", status: "verified", pb: true }, 1],
      [{ id: "slower", status: "verified", pb: false }, 0],
      [{ id: "refused", status: "rejected", pb: true }, 0],
    ] as const) {
      let offered = 0;
      const f = fixture(undefined, undefined, () => {
        offered++;
      });
      f.api.submitRun = async () => answer;
      await reset(f.service);
      const first = f.service.receive(beat(1, 0));
      f.requests[0].resolve({ sid: "session", token: "t0" });
      await first;
      await f.service.receive(finish(1));
      expect(offered).toBe(offers);
    }
  });
  for (const code of ["guest_limit", "rate_limited", "client_build_not_allowed"]) {
    test(`a ${code} refusal keeps the run and uploads it when the server takes it`, async () => {
      const f = fixture();
      const answers: Awaited<ReturnType<RunApi["submitRun"]>>[] = [
        { id: "", status: "rejected", reason: "not now", code },
        { id: "later", status: "verified" },
      ];
      let sends = 0;
      f.api.submitRun = async () => answers[sends++];
      const service = new NativeRunService({
        api: f.api,
        version: async () => allowed,
        origin: () => "https://bunnyhop.lol",
        send: (status) => f.statuses.push(status),
        sleep: async () => undefined,
        admissionRetries: 2,
        admissionRetryMs: 1,
      });
      await reset(service);
      const first = service.receive(beat(1, 0));
      f.requests[0].resolve({ sid: "session", token: "t0" });
      await first;
      await service.receive(finish(1));
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(sends).toBe(2);
      expect(f.statuses.some((status) => status.status === "rejected")).toBe(false);
      expect(f.statuses.at(-1)?.status).toBe("verified");
    });
  }
  test("the DPI entered in Settings goes with the host's sensitivity", async () => {
    const f = fixture(undefined, () => 1600);
    const mice: unknown[] = [];
    f.api.submitRun = async (_bytes, options) => {
      mice.push(options.mouse);
      return { id: "stored-run", status: "verified" };
    };
    await reset(f.service);
    const first = f.service.receive(beat(1, 0));
    f.requests[0].resolve({ sid: "session", token: "t0" });
    await first;
    await f.service.receive({ ...finish(1), mouse: { sensitivity: 0.9 } });
    expect(mice).toEqual([{ sensitivity: 0.9, dpi: 1600 }]);
  });
  test("a refused upload has no run to attach diagnostics to", async () => {
    const f = fixture();
    const attached: string[] = [];
    f.api.submitRun = async () => ({ id: "", status: "rejected", reason: "refused" });
    f.api.runDiagnostics = async (id) => {
      attached.push(id);
    };
    await reset(f.service);
    const first = f.service.receive(beat(1, 0));
    f.requests[0].resolve({ sid: "session", token: "t0" });
    await first;
    await f.service.receive({ ...finish(1), diagnostics: { fps: 60 } });
    expect(attached).toEqual([]);
  });
  test("initial handshake shares a session with a beat queued before its reply", async () => {
    const f = fixture();
    await reset(f.service);
    const a = f.service.receive(beat(1, 0)),
      b = f.service.receive(beat(1, 400));
    expect(f.requests).toHaveLength(1);
    f.requests[0].resolve({ sid: "s", token: "a" });
    await a;
    await Promise.resolve();
    expect(f.bodies[1].sid).toBe("s");
    f.requests[1].resolve({ sid: "s", token: "b" });
    await b;
  });
  test("late replies after a reset cannot change a new generation", async () => {
    const f = fixture();
    await reset(f.service);
    const stale = f.service.receive(beat(1, 0));
    await reset(f.service, 2);
    const current = f.service.receive(beat(2, 0));
    f.requests[0].resolve({ sid: "old", token: "old-token" });
    await stale;
    f.requests[1].resolve({ sid: "new", token: "new-token" });
    await current;
    await f.service.receive(finish(2));
    expect(f.uploads[0].beats).toEqual(["new-token"]);
    expect(f.statuses.filter((status) => status.status === "beat").map((status) => status.generation)).toEqual([2]);
  });
  test("failed beats leave gaps and carry their pause into the next beat", async () => {
    const f = fixture();
    await reset(f.service);
    const a = f.service.receive(beat(1, 0));
    f.requests[0].resolve({ sid: "s", token: "a" });
    await a;
    const b = f.service.receive(beat(1, 400, true));
    f.requests[1].reject(new Error("offline"));
    await b;
    const c = f.service.receive(beat(1, 800));
    expect(f.bodies[2].paused).toBe(true);
    f.requests[2].resolve({ sid: "s", token: "c" });
    await c;
    await f.service.receive(finish(1));
    expect(f.uploads[0].beats).toEqual(["a", "c"]);
    expect(f.statuses.find((status) => status.status === "uploading")?.gaps).toBe(1);
  });
  test.each([
    { wasm: identity.wasm, native: [] },
    {
      wasm: identity.wasm,
      native: [{ ...identity, build: "bunnyhop-native/ffffffffffff", until: Date.now() + 10000 }],
    },
    { wasm: identity.wasm, native: [{ ...identity, until: 0 }] },
    { wasm: identity.wasm, native: [{ ...identity, wasm: "bunnyhop-web/ffffffffffff", until: Date.now() + 10000 }] },
  ])("preflight rejects unmatched, expired or incompatible release without upload (%j)", async (policy) => {
    const f = fixture(async () => policy);
    await reset(f.service);
    await f.service.receive(finish(1));
    expect(f.uploads).toHaveLength(0);
    expect(f.statuses.at(-1)?.status).toBe("kept");
    expect(f.statuses.at(-1)?.local).toBe(true);
  });
  test("offline preflight keeps the native archive and never submits", async () => {
    const f = fixture(async () => {
      throw new Error("offline");
    });
    await reset(f.service);
    await f.service.receive(finish(1));
    expect(f.uploads).toHaveLength(0);
    expect(f.statuses.at(-1)?.status).toBe("kept");
  });
  test("restart preserves a completed upload without borrowing the new attempt", async () => {
    const policy = deferred<VersionPolicy>(),
      f = fixture(() => policy.promise);
    await reset(f.service);
    const pending = f.service.receive(finish(1));
    await reset(f.service, 2);
    policy.resolve(allowed);
    await pending;
    expect(f.uploads).toHaveLength(1);
    expect(f.uploads[0].beats).toEqual([]);
    expect(f.statuses.at(-1)?.generation).toBe(1);
  });
  test("known exact release uploads original bytes and server rejection stays rejected", async () => {
    const f = fixture();
    f.api.submitRun = async (bytes, options) => {
      f.uploads.push({ bytes, beats: options.beats });
      return { id: "", status: "rejected", code: "unranked_map", reason: "Unranked map" };
    };
    await reset(f.service);
    await f.service.receive(finish(1));
    expect(new TextDecoder().decode(f.uploads[0].bytes)).toBe("bhr-mock-transport-bytes");
    expect(f.statuses.at(-1)?.status).toBe("rejected");
  });
  test("polling deadline yields pending even when the server never answers", async () => {
    const statuses: RunServiceStatus[] = [];
    const service = new NativeRunService({
      api: {
        runBeat: async () => ({ sid: "s", token: "t" }),
        submitRun: async () => ({ id: "q", status: "queued" }),
        submission: () => new Promise(() => {}),
      },
      version: async () => allowed,
      origin: () => "https://bunnyhop.lol",
      send: (value) => statuses.push(value),
      pollLimitMs: 10,
      pollDelayMs: 0,
    });
    await reset(service);
    await service.receive(finish(1));
    expect(statuses.at(-1)?.status).toBe("pending");
  });
  test("queued submission polls until the actual server verdict", async () => {
    const statuses: RunServiceStatus[] = [];
    let polls = 0;
    const service = new NativeRunService({
      api: {
        runBeat: async () => ({ sid: "s", token: "t" }),
        submitRun: async () => ({ id: "q", status: "queued" }),
        submission: async () => ({ id: "q", status: ++polls === 1 ? "verifying" : "verified" }),
      },
      version: async () => allowed,
      origin: () => "https://bunnyhop.lol",
      send: (value) => statuses.push(value),
      sleep: async () => {},
      pollDelayMs: 0,
    });
    await reset(service);
    await service.receive(finish(1));
    expect(polls).toBe(2);
    expect(statuses.at(-1)?.status).toBe("verified");
  });
  test("upload network failure keeps the native archive", async () => {
    const f = fixture();
    f.api.submitRun = async () => {
      throw new Error("offline");
    };
    await reset(f.service);
    await f.service.receive(finish(1));
    expect(f.statuses.at(-1)?.status).toBe("kept");
    expect(f.statuses.at(-1)?.local).toBe(true);
  });
  test("development origin never calls version or upload", async () => {
    let calls = 0;
    const statuses: RunServiceStatus[] = [];
    const service = new NativeRunService({
      api: {
        runBeat: async () => ({ sid: "s", token: "t" }),
        submitRun: async () => {
          calls++;
          return { id: "q", status: "verified" };
        },
        submission: async () => ({ id: "q", status: "verified" }),
      },
      version: async () => {
        calls++;
        return allowed;
      },
      origin: () => "http://localhost:5174",
      send: (value) => statuses.push(value),
    });
    await reset(service);
    await service.receive(finish(1));
    expect(calls).toBe(0);
    expect(statuses.at(-1)?.status).toBe("kept");
  });
  test("local or missing release identity explains local retention and sends no beats", async () => {
    for (const identity of [
      { build: "bunnyhop-native/local", wasm: "" },
      { build: "unknown", wasm: "bunnyhop-web/abcdef012345" },
    ]) {
      let preflights = 0;
      const f = fixture(async () => {
        preflights++;
        return allowed;
      });
      await reset(f.service);
      await f.service.receive({ ...beat(1, 0), ...identity });
      expect(f.bodies).toHaveLength(0);
      await f.service.receive({ ...finish(1), ...identity });
      expect(preflights).toBe(0);
      expect(f.uploads).toHaveLength(0);
      expect(f.statuses.at(-1)?.status).toBe("kept");
      expect(f.statuses.at(-1)?.message).toContain("Unpack the download into an empty folder");
    }
  });
  test("ambiguous native allowlist and malformed bytes fail closed", () => {
    const entry = { build: identity.build, wasm: identity.wasm, until: Date.now() + 10000 };
    expect(nativeBuildAllowed({ wasm: identity.wasm, native: [entry, entry] }, identity, Date.now())).toBe(false);
    expect(() => replayBytes("invalid*base64")).toThrow();
  });
  test("valid replay at the 16 MiB upload boundary decodes", () => {
    expect(MAX_REPLAY_BYTES).toBe(16 << 20);
    const encoded = Buffer.alloc(16 << 20, 120).toString("base64");
    const bytes = replayBytes(encoded);
    expect(bytes.length).toBe(16 << 20);
    expect(bytes[bytes.length - 1]).toBe(120);
    expect(() => replayBytes(Buffer.alloc((16 << 20) + 1).toString("base64"))).toThrow();
  });
  test("a run past 8 hours is kept locally and never uploaded", async () => {
    const f = fixture();
    await reset(f.service);
    const first = f.service.receive(beat(1, 0));
    f.requests[0].resolve({ sid: "session", token: "t0" });
    await first;
    const { replayBase64: _bytes, ...withoutBytes } = finish(1);
    await f.service.receive({ ...withoutBytes, tooLong: true });
    expect(f.uploads).toEqual([]);
    expect(f.statuses.at(-1)).toMatchObject({ status: "kept", local: true });
    expect(f.statuses.at(-1)?.message).toContain("over 8 hours");
  });
});

test("all eight canonical styles retain their heartbeat identity and submit through the same exact release gate", async () => {
  for (const style of ["autohop", "legit", "wonly", "sideways", "hsw", "autostrafe", "scroll", "lowgrav"]) {
    const f = fixture();
    await reset(f.service);
    const pending = f.service.receive({ ...beat(1, 0), style });
    expect(f.bodies[0].style).toBe(style);
    f.requests[0].resolve({ sid: "s", token: style });
    await pending;
    await f.service.receive({ ...finish(1), style });
    expect(f.uploads[0].beats).toEqual([style]);
  }
  const f = fixture();
  await reset(f.service);
  await f.service.receive({ ...beat(1, 0), style: "unknown" });
  expect(f.bodies).toHaveLength(0);
});
test("room and race submission context is frozen before asynchronous release preflight", async () => {
  const policy = deferred<VersionPolicy>();
  let context = { room: "room-at-finish", race: "race-at-finish" };
  let submitted: unknown = null;
  const service = new NativeRunService({
    api: {
      runBeat: async () => ({ sid: "s", token: "t" }),
      submitRun: async (_bytes, options) => {
        submitted = options;
        return { id: "v", status: "verified" };
      },
      submission: async () => ({ id: "v", status: "verified" }),
    },
    version: () => policy.promise,
    context: () => context,
    origin: () => "https://bunnyhop.lol",
    send: () => {},
  });
  await reset(service);
  const upload = service.receive(finish(1));
  context = { room: "different-room", race: "different-race" };
  policy.resolve(allowed);
  await upload;
  expect(submitted).toEqual({ beats: [], room: "room-at-finish", race: "race-at-finish" });
});

describe("native ranked account ownership", () => {
  function accountFixture() {
    let account: string | null = "alice";
    const bodies: unknown[] = [],
      uploads: { beats: string[] }[] = [],
      statuses: RunServiceStatus[] = [];
    const api: RunApi = {
      runBeat: async (body) => {
        bodies.push(body);
        return { sid: account!, token: `${account}-${body.tick}` };
      },
      submitRun: async (_bytes, options) => {
        uploads.push(options);
        return { id: "run", status: "verified" };
      },
      submission: async () => ({ id: "run", status: "verified" }),
    };
    const service = new NativeRunService({
      api,
      account: async () => account,
      version: async () => allowed,
      origin: () => "https://bunnyhop.lol",
      send: (value) => statuses.push(value),
    });
    return {
      service,
      bodies,
      uploads,
      statuses,
      setAccount(value: string | null) {
        account = value;
        service.refreshAccount();
      },
    };
  }
  test("switching accounts cannot attach an earlier player's tokens; restart starts a clean session", async () => {
    const f = accountFixture();
    await reset(f.service);
    await f.service.receive(beat(1, 0));
    f.setAccount("bob");
    await f.service.receive(beat(1, 400));
    await f.service.receive(finish(1));
    expect(f.bodies).toHaveLength(1);
    expect(f.uploads).toHaveLength(0);
    expect(f.statuses.at(-1)?.message).toContain("Account changed");
    await reset(f.service, 2);
    await f.service.receive(beat(2, 0));
    await f.service.receive(finish(2));
    expect(f.uploads[0].beats).toEqual(["bob-0"]);
  });
  test("same-account profile refresh preserves the attempt", async () => {
    const f = accountFixture();
    await reset(f.service);
    await f.service.receive(beat(1, 0));
    f.setAccount("alice");
    await f.service.receive(finish(1));
    expect(f.uploads[0].beats).toEqual(["alice-0"]);
  });
  test("guest to saved account transition requires a fresh native attempt", async () => {
    const f = accountFixture();
    f.setAccount("guest");
    await reset(f.service);
    await f.service.receive(beat(1, 0));
    f.setAccount("saved");
    await f.service.receive(finish(1));
    expect(f.uploads).toHaveLength(0);
  });
  test("account changes during release preflight prevent upload", async () => {
    const version = deferred<VersionPolicy>();
    let account = "alice";
    const uploads: unknown[] = [],
      statuses: RunServiceStatus[] = [];
    const service = new NativeRunService({
      account: async () => account,
      api: {
        runBeat: async () => ({ sid: "alice", token: "alice" }),
        submitRun: async (...args) => {
          uploads.push(args);
          return { id: "run", status: "verified" };
        },
        submission: async () => ({ id: "run", status: "verified" }),
      },
      version: () => version.promise,
      origin: () => "https://bunnyhop.lol",
      send: (s) => statuses.push(s),
    });
    await reset(service);
    await service.receive(beat(1, 0));
    const pending = service.receive(finish(1));
    await Promise.resolve();
    await Promise.resolve();
    account = "bob";
    service.refreshAccount();
    version.resolve(allowed);
    await pending;
    expect(uploads).toHaveLength(0);
    expect(statuses.at(-1)?.message).toContain("Account changed");
  });
  test("a failed account check isn't an account change: the attempt carries on once it's confirmed again", async () => {
    const f = accountFixture();
    await reset(f.service);
    await f.service.receive(beat(1, 0));
    f.setAccount(null);
    await f.service.receive(beat(1, 400));
    expect(f.bodies).toHaveLength(1);
    f.setAccount("alice");
    await f.service.receive(beat(1, 800));
    await f.service.receive(finish(1));
    expect(f.uploads).toHaveLength(1);
    expect(f.uploads[0].beats).toEqual(["alice-0", "alice-800"]);
    expect(f.statuses.some((status) => status.status === "kept")).toBe(false);
  });
  test("a failed check hides no account change", async () => {
    const f = accountFixture();
    await reset(f.service);
    await f.service.receive(beat(1, 0));
    f.setAccount(null);
    await reset(f.service, 2);
    f.setAccount("bob");
    await f.service.receive(finish(2));
    expect(f.uploads).toHaveLength(0);
    expect(f.statuses.at(-1)).toMatchObject({ generation: 2, status: "kept" });
    expect(f.statuses.at(-1)?.message).toContain("Account changed");
  });
  test("a finish after an account change says why it isn't sent", async () => {
    const f = accountFixture();
    await reset(f.service);
    await f.service.receive(beat(1, 0));
    f.setAccount("bob");
    await Bun.sleep(0);
    const told = f.statuses.length;
    await f.service.receive(finish(1));
    expect(f.statuses.slice(told).map((status) => status.status)).toEqual(["kept"]);
  });
  test("unconfirmed account never sends beats or uploads", async () => {
    const f = accountFixture();
    f.setAccount(null);
    await reset(f.service);
    await f.service.receive(beat(1, 0));
    await f.service.receive(finish(1));
    expect(f.bodies).toHaveLength(0);
    expect(f.uploads).toHaveLength(0);
  });
});

test("late account refresh and heartbeat answers cannot resurrect an invalidated attempt", async () => {
  const old = deferred<string | null>(),
    pending = deferred<{ sid: string; token: string }>();
  let resolveAccount = async (): Promise<string | null> => "alice";
  let calls = 0;
  const statuses: RunServiceStatus[] = [],
    uploads: unknown[] = [];
  const service = new NativeRunService({
    account: () => resolveAccount(),
    api: {
      runBeat: () => {
        calls++;
        return pending.promise;
      },
      submitRun: async (...args) => {
        uploads.push(args);
        return { id: "run", status: "verified" };
      },
      submission: async () => ({ id: "run", status: "verified" }),
    },
    version: async () => allowed,
    origin: () => "https://bunnyhop.lol",
    send: (s) => statuses.push(s),
  });
  await reset(service);
  const beatPromise = service.receive(beat(1, 0));
  for (let i = 0; i < 10 && !calls; i++) await Promise.resolve();
  expect(calls).toBe(1);
  resolveAccount = () => old.promise;
  service.refreshAccount();
  await Promise.resolve();
  resolveAccount = async () => "bob";
  service.refreshAccount();
  await service.receive(finish(1));
  old.resolve("alice");
  pending.resolve({ sid: "alice", token: "alice" });
  await beatPromise;
  expect(uploads).toHaveLength(0);
  expect(statuses.at(-1)?.status).toBe("kept");
  expect(statuses.at(-1)?.message).toContain("Account changed");
});

test("completed jobs remain account-bound after starting another attempt", async () => {
  let account = "alice";
  const version = deferred<VersionPolicy>();
  const uploads: unknown[] = [];
  const service = new NativeRunService({
    account: async () => account,
    api: {
      runBeat: async () => ({ sid: account, token: account }),
      submitRun: async (...args) => {
        uploads.push(args);
        return { id: "run", status: "verified" };
      },
      submission: async () => ({ id: "run", status: "verified" }),
    },
    version: () => version.promise,
    origin: () => "https://bunnyhop.lol",
    send: () => {},
  });
  await reset(service);
  await service.receive(beat(1, 0));
  const pending = service.receive(finish(1));
  await reset(service, 2);
  account = "bob";
  service.refreshAccount();
  version.resolve(allowed);
  await pending;
  expect(uploads).toHaveLength(0);
});

test("concurrent beats released by an account lookup share one initial server session", async () => {
  const account = deferred<string | null>(),
    requests: ReturnType<typeof deferred<{ sid: string; token: string }>>[] = [],
    bodies: Parameters<RunApi["runBeat"]>[0][] = [],
    uploads: { beats: string[] }[] = [];
  const service = new NativeRunService({
    account: () => account.promise,
    api: {
      runBeat: (body) => {
        bodies.push(body);
        const request = deferred<{ sid: string; token: string }>();
        requests.push(request);
        return request.promise;
      },
      submitRun: async (_bytes, options) => {
        uploads.push(options);
        return { id: "run", status: "verified" };
      },
      submission: async () => ({ id: "run", status: "verified" }),
    },
    version: async () => allowed,
    origin: () => "https://bunnyhop.lol",
    send: () => {},
  });
  await reset(service);
  const a = service.receive(beat(1, 0)),
    b = service.receive(beat(1, 512));
  account.resolve("alice");
  for (let i = 0; i < 15; i++) await Promise.resolve();
  expect(bodies).toHaveLength(1);
  expect(bodies[0].sid).toBeNull();
  requests[0].resolve({ sid: "shared", token: "first" });
  await a;
  for (let i = 0; i < 15 && bodies.length < 2; i++) await Promise.resolve();
  expect(bodies[1].sid).toBe("shared");
  requests[1].resolve({ sid: "shared", token: "second" });
  await b;
  await service.receive(finish(1));
  expect(uploads[0].beats).toEqual(["first", "second"]);
});

test.each(["beat", "finish"] as const)(
  "account refresh at every promise boundary prevents %s dispatch with changed credentials",
  async (kind) => {
    let blocked = 0,
      alreadySent = 0;
    for (let delay = 0; delay < 25; delay++) {
      let credentials = "alice",
        refreshing = false;
      const confirmation = deferred<string | null>(),
        owners: string[] = [];
      const service = new NativeRunService({
        account: () => (refreshing ? confirmation.promise : Promise.resolve(credentials)),
        api: {
          runBeat: async () => {
            owners.push(credentials);
            return { sid: "alice-session", token: "alice-token" };
          },
          submitRun: async () => {
            owners.push(credentials);
            return { id: "run", status: "verified" };
          },
          submission: async () => ({ id: "run", status: "verified" }),
        },
        version: async () => allowed,
        origin: () => "https://bunnyhop.lol",
        send: () => {},
      });
      await reset(service);
      await service.receive(beat(1, 0));
      owners.length = 0;
      const pending = service.receive(kind === "beat" ? beat(1, 512) : finish(1));
      const switchAfter = (remaining: number): void => {
        if (remaining) {
          queueMicrotask(() => switchAfter(remaining - 1));
          return;
        }
        credentials = "bob";
        refreshing = true;
        service.refreshAccount();
      };
      switchAfter(delay);
      for (let turn = 0; turn < 50; turn++) await Promise.resolve();
      // Account lookup is deliberately unresolved while Bob's credentials are
      // already active. No suspended write may slip through that interval.
      expect(owners).not.toContain("bob");
      if (owners.length) alreadySent++;
      else blocked++;
      confirmation.resolve("bob");
      await pending;
      expect(owners).not.toContain("bob");
    }
    expect(blocked).toBeGreaterThan(0);
    expect(alreadySent).toBeGreaterThan(0);
  },
);

test("Segmented uploads with no heartbeats for an allowed native build", async () => {
  const f = fixture();
  await reset(f.service);
  await f.service.receive({ ...beat(1, 0), style: "segmented" });
  await f.service.receive({ ...beat(1, 400), style: "segmented" });
  await f.service.receive({ ...finish(1), style: "segmented" });
  expect(f.bodies).toHaveLength(0);
  expect(f.uploads).toHaveLength(1);
  expect(f.uploads[0].beats).toEqual([]);
  expect(f.statuses.at(-1)?.status).toBe("verified");
});

// A checkpoint load after a finish sends a reset (client.cpp): the rewound run is a new attempt with its own upload.
test("a Segmented run finished again after a checkpoint load uploads both finishes", async () => {
  const f = fixture();
  await reset(f.service);
  await f.service.receive({ ...finish(1), style: "segmented" });
  await reset(f.service, 2);
  await f.service.receive({ ...finish(2), style: "segmented" });
  expect(f.uploads).toHaveLength(2);
  expect(f.uploads.map((upload) => upload.beats)).toEqual([[], []]);
});

// !submitseg (practice_segmented.hpp): a practice finish that was actual segments goes up as a Segmented run of its
// own, whatever attempt is on screen by then.
const segmentedFinish = (generation: number) => ({
  ...finish(generation),
  type: "segmentedFinish",
  style: "segmented",
  replayId: "bhop_test-1.bhr",
});

test("a practice finish sent to Segmented uploads on its own and leaves the current attempt's session alone", async () => {
  const f = fixture();
  await reset(f.service, 3);
  await f.service.receive(segmentedFinish(2));
  expect(f.uploads).toHaveLength(1);
  expect(f.uploads[0].beats).toEqual([]);
  expect(f.statuses.at(-1)).toMatchObject({ generation: 2, status: "verified" });
  // The attempt on screen still finishes and uploads as itself.
  await f.service.receive(finish(3));
  expect(f.uploads).toHaveLength(2);
});

test("only a Segmented-style practice finish goes up that way", async () => {
  const f = fixture();
  await reset(f.service);
  await f.service.receive({ ...segmentedFinish(1), style: "autohop" });
  await f.service.receive({ ...segmentedFinish(1), map: "../escape" });
  expect(f.uploads).toHaveLength(0);
  expect(f.statuses.map((status) => status.status)).toEqual(["reset"]);
});

test("Segmented still requires an admitted native build", async () => {
  const f = fixture(async () => ({ wasm: identity.wasm, native: [] }));
  await reset(f.service);
  await f.service.receive({ ...finish(1), style: "segmented" });
  expect(f.uploads).toHaveLength(0);
  expect(f.statuses.at(-1)?.status).toBe("kept");
});

describe("a build the server may not list", () => {
  const newerWasm = "bunnyhop-web/ffffffffffff";
  const unlisted: VersionPolicy = { wasm: newerWasm, native: [] };
  const retained: VersionPolicy = {
    wasm: newerWasm,
    native: [
      { build: "bunnyhop-native/ffffffffffff", wasm: newerWasm, until: Date.now() + 60_000 },
      { build: identity.build, wasm: identity.wasm, until: Date.now() + 60_000 },
    ],
  };
  function waitingFixture(answers: (VersionPolicy | Error)[]) {
    const statuses: RunServiceStatus[] = [],
      uploads: { bytes: Uint8Array; options: Parameters<RunApi["submitRun"]>[1] }[] = [],
      wakes: (() => void)[] = [],
      uploaded: string[] = [];
    let answer = 0;
    const api: RunApi = {
      runBeat: async () => ({ sid: "s", token: "t0" }),
      submitRun: async (bytes, options) => {
        uploads.push({ bytes, options });
        return { id: "run", status: "verified", rank: 2 };
      },
      submission: async () => ({ id: "run", status: "verified" }),
    };
    const service = new NativeRunService({
      api,
      version: async () => {
        const next = answers[Math.min(answer++, answers.length - 1)];
        if (next instanceof Error) throw next;
        return next;
      },
      origin: () => "https://bunnyhop.lol",
      send: (status) => statuses.push(status),
      sleep: () => new Promise((resolve) => wakes.push(resolve)),
      admissionRetries: 3,
      savedRunUploaded: (map) => uploaded.push(map),
      context: () => ({ room: "room-1", race: "race-1", gauntlet: "attempt-1" }),
    });
    const wake = async () => {
      wakes.shift()!();
      for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    };
    return { service, api, statuses, uploads, uploaded, wake, pendingWakes: () => wakes.length };
  }
  async function finishWithBeat(service: NativeRunService, generation = 1) {
    await reset(service, generation);
    await service.receive(beat(generation, 0));
    await service.receive(finish(generation));
  }

  test("a practice finish sent to Segmented carries no room, race or gauntlet of the attempt on screen", async () => {
    const f = waitingFixture([allowed]);
    await f.service.receive(segmentedFinish(4));
    expect(f.uploads).toHaveLength(1);
    expect(f.uploads[0].options.room).toBeUndefined();
    expect(f.uploads[0].options.gauntlet).toBeUndefined();
  });

  test("a PB that moved up the board passes its old place on; a same place or a refusal doesn't", async () => {
    const f = waitingFixture([allowed]);
    f.api.submitRun = async () => ({ id: "run", status: "verified", rank: 3, prevRank: 16 });
    await finishWithBeat(f.service);
    expect(f.statuses.at(-1)).toMatchObject({ status: "verified", rank: 3, prevRank: 16 });
    const same = waitingFixture([allowed]);
    same.api.submitRun = async () => ({ id: "run", status: "verified", rank: 3, prevRank: 3 });
    await finishWithBeat(same.service);
    expect(same.statuses.at(-1)?.prevRank).toBeUndefined();
  });
  test("a too_short refusal is final: the run is never sent again", async () => {
    const f = waitingFixture([allowed]);
    let sent = 0;
    f.api.submitRun = async () => {
      sent++;
      return { id: "", status: "rejected", code: "too_short", reason: "run is 7 ticks, under the 10-tick minimum" };
    };
    await finishWithBeat(f.service);
    expect(sent).toBe(1);
    expect(f.statuses.at(-1)?.status).toBe("rejected");
    expect(f.pendingWakes()).toBe(0);
  });
  test("an older build the server still lists uploads after the website's verifier moves on", async () => {
    expect(nativeBuildAllowed(retained, identity, Date.now())).toBe(true);
    const f = waitingFixture([retained]);
    await finishWithBeat(f.service);
    expect(f.uploads).toHaveLength(1);
    expect(f.uploads[0].options.room).toBe("room-1");
    expect(f.statuses.at(-1)?.status).toBe("verified");
  });
  test("an entry naming another verifier for this build doesn't count", () => {
    const entry = { build: identity.build, wasm: "bunnyhop-web/ffffffffffff", until: Date.now() + 60_000 };
    expect(nativeBuildAllowed({ wasm: identity.wasm, native: [entry] }, identity, Date.now())).toBe(false);
  });
  test("an unlisted build keeps the run and uploads it as a plain run once it is listed", async () => {
    const f = waitingFixture([unlisted, unlisted, retained]);
    await finishWithBeat(f.service);
    expect(f.uploads).toHaveLength(0);
    const kept = f.statuses.at(-1)!;
    expect(kept.status).toBe("kept");
    expect(kept.local).toBe(true);
    expect(kept.message).toContain("isn't accepted");
    expect(kept.message).toContain("local native archive");
    await f.wake();
    expect(f.uploads).toHaveLength(0);
    await f.wake();
    expect(f.uploads).toHaveLength(1);
    expect(new TextDecoder().decode(f.uploads[0].bytes)).toBe("bhr-mock-transport-bytes");
    expect(f.uploads[0].options.beats).toEqual(["t0"]);
    expect(f.uploads[0].options.room).toBeUndefined();
    expect(f.uploads[0].options.race).toBeUndefined();
    expect(f.uploads[0].options.gauntlet).toBeUndefined();
    expect(f.statuses.at(-1)).toMatchObject({ status: "verified", generation: 1, rank: 2 });
    expect(f.uploaded).toEqual(["bhop_eazy"]);
    expect(f.pendingWakes()).toBe(0);
  });
  test("a run keeps waiting through a later attempt and answers under its own generation", async () => {
    const f = waitingFixture([unlisted, retained]);
    await finishWithBeat(f.service, 1);
    await reset(f.service, 2);
    await f.wake();
    expect(f.uploads).toHaveLength(1);
    expect(f.statuses.at(-1)).toMatchObject({ status: "verified", generation: 1 });
  });
  test("the server refusing the build at upload waits the same way", async () => {
    const f = waitingFixture([retained]);
    let refusals = 1;
    const accept = f.api.submitRun;
    f.api.submitRun = async (bytes, options) => {
      if (refusals-- > 0)
        throw Object.assign(new Error("not accepted"), { status: 422, code: "client_build_not_allowed" });
      return accept(bytes, options);
    };
    await finishWithBeat(f.service);
    expect(f.statuses.at(-1)?.status).toBe("kept");
    await f.wake();
    expect(f.uploads).toHaveLength(1);
    expect(f.uploads[0].options.gauntlet).toBeUndefined();
  });
  test("a failed compatibility check says so and tries again", async () => {
    const f = waitingFixture([new Error("offline"), retained]);
    await finishWithBeat(f.service);
    expect(f.statuses.at(-1)?.message).toContain("Could not check");
    await f.wake();
    expect(f.uploads).toHaveLength(1);
  });
  test("a lost connection on the delayed upload keeps waiting", async () => {
    const f = waitingFixture([unlisted, retained]);
    const accept = f.api.submitRun;
    let failures = 1;
    f.api.submitRun = async (bytes, options) => {
      if (failures-- > 0) throw new Error("offline");
      return accept(bytes, options);
    };
    await finishWithBeat(f.service);
    await f.wake();
    expect(f.uploads).toHaveLength(0);
    await f.wake();
    expect(f.uploads).toHaveLength(1);
  });
  test("a run whose replay couldn't be saved waits in memory, and nothing says it was", async () => {
    const f = waitingFixture([allowed]);
    const accept = f.api.submitRun;
    let failures = 1;
    f.api.submitRun = async (bytes, options) => {
      if (failures-- > 0) throw new Error("offline");
      return accept(bytes, options);
    };
    // Not a gauntlet candidate, which is held for its attempt.
    await f.service.receive({ ...segmentedFinish(1), replayId: undefined, unsaved: true });
    expect(f.statuses.at(-1)?.message).toBe(
      "The replay could not reach the server. Leave the game open and the run uploads once that works.",
    );
    await f.wake();
    expect(f.uploads).toHaveLength(1);
    expect(f.statuses.at(-1)?.status).toBe("verified");
  });
  test("it stops after its retries and says so", async () => {
    const f = waitingFixture([unlisted]);
    await finishWithBeat(f.service);
    await f.wake();
    await f.wake();
    await f.wake();
    expect(f.uploads).toHaveLength(0);
    expect(f.statuses.at(-1)?.message).toContain("Stopped trying");
    expect(f.pendingWakes()).toBe(0);
  });
  test("waiting runs don't use the four upload slots, and only eight wait", async () => {
    const f = waitingFixture([unlisted]);
    for (let generation = 1; generation <= 9; generation++) await finishWithBeat(f.service, generation);
    expect(f.pendingWakes()).toBe(8);
    const last = f.statuses.at(-1)!;
    expect(last).toMatchObject({ status: "kept", generation: 9 });
    expect(last.message).not.toContain("leave the game open");
  });
  test("another account never receives a waiting run", async () => {
    let account = "alice";
    const statuses: RunServiceStatus[] = [],
      uploads: Uint8Array[] = [],
      wakes: (() => void)[] = [];
    let policy = unlisted;
    const service = new NativeRunService({
      api: {
        runBeat: async () => ({ sid: "s", token: "t" }),
        submitRun: async (bytes) => {
          uploads.push(bytes);
          return { id: "run", status: "verified" };
        },
        submission: async () => ({ id: "run", status: "verified" }),
      },
      version: async () => policy,
      origin: () => "https://bunnyhop.lol",
      send: (status) => statuses.push(status),
      sleep: () => new Promise((resolve) => wakes.push(resolve)),
      account: async () => account,
    });
    await reset(service);
    await service.receive(beat(1, 0));
    await service.receive(finish(1));
    account = "bob";
    service.refreshAccount();
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(statuses.at(-1)?.message).toContain("Account changed");
    policy = retained;
    wakes.shift()!();
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(uploads).toHaveLength(0);
  });
  test("another refusal shows the server's reason instead of blaming the connection", async () => {
    const f = fixture();
    f.api.submitRun = async () => {
      throw Object.assign(new Error("this map build has been superseded; reload the map"), {
        status: 409,
        code: "outdated_map_version",
      });
    };
    await reset(f.service);
    await f.service.receive(finish(1));
    expect(f.statuses.at(-1)?.status).toBe("kept");
    expect(f.statuses.at(-1)?.message).toContain("superseded");
  });
});

test("a run with a bad map name isn't blamed on the install", async () => {
  const f = fixture();
  await reset(f.service);
  await f.service.receive({ ...finish(1), map: "bad map" });
  expect(f.uploads).toHaveLength(0);
  expect(f.statuses.at(-1)?.message).toContain("can't be uploaded");
});

test("native style pickers and chat style commands offer Segmented", () => {
  expect(STYLE_DEFS.some((style) => style.id === "segmented")).toBe(true);
  expect(isStyleId("segmented")).toBe(true);
  expect(styleSettings("segmented")).toEqual(styleSettings("autohop"));
  expect(styleIndex("segmented")).toBe(8);
  expect(styleAt(8)).toBe("segmented");
  for (const alias of ["seg", "segment", "segmented"]) expect(styleByName(alias)).toBe("segmented");
});

test("a Daily entry run is submitted for its day and its verdict carries the day's line", async () => {
  const statuses: RunServiceStatus[] = [];
  const options: Parameters<RunApi["submitRun"]>[1][] = [];
  const service = new NativeRunService({
    api: {
      runBeat: async () => ({ sid: "session", token: "t0" }),
      submitRun: async (_bytes, sent) => {
        options.push(sent);
        return { id: "daily-run", status: "verified", daily: { day: "2026-11-17", rank: 3, of: 40 } };
      },
      submission: async () => ({ id: "daily-run", status: "verified" }),
    },
    version: async () => allowed,
    origin: () => "https://bunnyhop.lol",
    send: (status) => statuses.push(status),
    context: (run) => ({ daily: run.map === "bhop_eazy" ? "2026-11-17" : null }),
    dailyLine: (result) => (result.daily ? { text: `place ${result.daily.rank}`, good: true } : null),
  });
  await reset(service);
  await service.receive(beat(1, 0));
  await service.receive(finish(1));
  expect(options[0].daily).toBe("2026-11-17");
  const verdict = statuses.at(-1)!;
  expect(verdict.status).toBe("verified");
  expect(verdict.daily).toBe("place 3");
  expect(verdict.dailyGood).toBe(true);
});
