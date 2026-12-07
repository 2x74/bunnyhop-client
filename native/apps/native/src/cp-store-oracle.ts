// Test-only oracle: runs the website's kept-checkpoint store (apps/web/src/practice-mode/cp-store.ts) through the cases
// of its own test file and records every answer and every stored item after each step, so src/cp_store_tests.cpp can
// run the C++ port (src/cp_store.hpp) through the same steps and require the same answers and the same bytes stored.
import { writeFileSync } from "node:fs";
import {
  CheckpointStore,
  encodeStored,
  MAX_STORED_CHECKPOINTS,
  MAX_STORED_KEYS,
  parseStored,
  STORED_BUDGET_CHARS,
  storedKey,
  type StoredCheckpoint,
  type StoredCheckpoints,
} from "../../web/src/practice-mode/cp-store";
import type { StyleId } from "../../web/src/styles";

type Where = { map: string; style: StyleId; track: number };
type Step =
  | ({ op: "save"; list: StoredCheckpoint[]; at: number } & Where)
  | ({ op: "load" } & Where)
  | ({ op: "clear" } & Where)
  | { op: "poke"; key: string; value: string }
  | { op: "cap"; items: number | null }
  | { op: "encode"; list: StoredCheckpoint[]; at: number }
  | { op: "parse"; text: string | null };

interface Scenario {
  name: string;
  steps: Step[];
}

const cp = (x: number, o: Partial<StoredCheckpoint> = {}): StoredCheckpoint => ({
  position: [x, -2.5, 64.031],
  velocity: [290.5, -12, 0],
  yaw: 91.25,
  pitch: -4.5,
  style: "autohop",
  ...o,
});
const at = (map: string, style: StyleId = "autohop", track = 0): Where => ({ map, style, track });
const save = (w: Where, list: StoredCheckpoint[], index = 0): Step => ({ op: "save", ...w, list, at: index });
const load = (w: Where): Step => ({ op: "load", ...w });

// A seeded generator, so the vectors are the same on every run.
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function awkwardNumbers(next: () => number, limit: number): number {
  const kind = Math.floor(next() * 6);
  const value = (next() * 2 - 1) * limit;
  if (kind === 0) return Math.round(value) + 0.0005; // exactly half a thousandth: rounding direction
  if (kind === 1) return -(Math.round(value) + 0.0005);
  if (kind === 2) return Math.round(value);
  if (kind === 3) return value / 1000;
  return value;
}

function fuzzList(seed: number, length: number): StoredCheckpoint[] {
  const next = random(seed);
  const styles: StyleId[] = ["autohop", "sideways", "legit", "lowgrav", "infinite"];
  return Array.from({ length }, () => ({
    position: [awkwardNumbers(next, 16000), awkwardNumbers(next, 16000), awkwardNumbers(next, 16000)],
    velocity: [awkwardNumbers(next, 3500), awkwardNumbers(next, 3500), awkwardNumbers(next, 3500)],
    yaw: (next() * 2 - 1) * 1000,
    pitch: (next() * 2 - 1) * 120,
    style: styles[Math.floor(next() * styles.length)],
  }));
}

const good = JSON.parse(encodeStored({ list: [cp(1), cp(2)], at: 1 })!);
const corrupt = [
  "{not json",
  "null",
  "[]",
  "",
  JSON.stringify({ ...good, at: 2 }),
  JSON.stringify({ ...good, at: -1 }),
  JSON.stringify({ ...good, at: 0.5 }),
  JSON.stringify({ ...good, at: 1.0 }),
  JSON.stringify({ ...good, at: "1" }),
  JSON.stringify({ ...good, list: [] }),
  JSON.stringify({ ...good, list: [{ ...good.list[0], p: [1, 2] }] }),
  JSON.stringify({ ...good, list: [{ ...good.list[0], p: [1, 2, 1e9] }] }),
  JSON.stringify({ ...good, list: [{ ...good.list[0], v: [1, 2, "3"] }] }),
  JSON.stringify({ ...good, list: [{ ...good.list[0], a: [0, 1000] }] }),
  JSON.stringify({ ...good, list: [{ ...good.list[0], s: "warp" }] }),
  JSON.stringify({ ...good, list: [good.list[0], null] }),
  JSON.stringify({ ...good, list: [[1, 2, 3]] }),
  '{"at":0,"list":[{"p":[1,2,NaN]}]}',
  '{"at":0,"list":[{"p":[1,2,3],"v":[0,0,0],"a":[360,-90],"s":"hsw"}]}',
  '{"at":0,"list":[{"p":[16384,-16384,0],"v":[100000,0,-100000],"a":[-360,90],"s":"segmented"}]}',
  '{"at":0,"list":[{"p":[16384.001,0,0],"v":[0,0,0],"a":[0,0],"s":"autohop"}]}',
];

const big = Array.from({ length: MAX_STORED_CHECKPOINTS }, (_, i) =>
  cp(i + 0.123, { velocity: [1234.567, -2345.678, 345.678] }),
);
const bigSize = encodeStored({ list: big, at: 0 })!.length;
const fit = Math.floor(STORED_BUDGET_CHARS / bigSize);
const long = Array.from({ length: MAX_STORED_CHECKPOINTS + 10 }, (_, i) => cp(i));

const scenarios: Scenario[] = [
  {
    name: "round trip: list, order, current one; numbers rounded to 1/1000",
    steps: [save(at("bhop_a"), [cp(1), cp(2), cp(3.123456, { style: "sideways", yaw: 270 })], 1), load(at("bhop_a"))],
  },
  {
    name: "per map, style and track: separate items",
    steps: [
      save(at("bhop_a"), [cp(1)]),
      save(at("bhop_a", "autohop", 1), [cp(2)]),
      save(at("bhop_a", "sideways"), [cp(3)]),
      save(at("bhop_b"), [cp(4)]),
      load(at("bhop_a")),
      load(at("bhop_a", "autohop", 1)),
      load(at("bhop_a", "sideways")),
      load(at("bhop_b")),
      load(at("bhop_b", "autohop", 1)),
    ],
  },
  {
    name: "Segmented is never kept",
    steps: [
      save(at("bhop_a", "segmented"), [cp(1)]),
      { op: "poke", key: storedKey("bhop_a", "segmented", 0), value: encodeStored({ list: [cp(1)], at: 0 })! },
      load(at("bhop_a", "segmented")),
    ],
  },
  {
    name: "clear and an empty list remove the stored copy",
    steps: [
      save(at("bhop_a"), [cp(1)]),
      save(at("bhop_a", "autohop", 1), [cp(1)]),
      { op: "clear", ...at("bhop_a") },
      load(at("bhop_a")),
      save(at("bhop_a", "autohop", 1), []),
    ],
  },
  {
    name: "a list keeps the newest MAX_STORED_CHECKPOINTS; the current one moves with them",
    steps: [
      save(at("bhop_a"), long, MAX_STORED_CHECKPOINTS + 5),
      load(at("bhop_a")),
      save(at("bhop_a"), long, 3),
      load(at("bhop_a")),
    ],
  },
  {
    name: "pruning: past MAX_STORED_KEYS the least recently used list goes",
    steps: [
      ...Array.from({ length: MAX_STORED_KEYS }, (_, i) => save(at(`bhop_${i}`), [cp(i)])),
      load(at("bhop_0")),
      save(at("bhop_new"), [cp(1)]),
      load(at("bhop_1")),
      load(at("bhop_0")),
      load(at("bhop_new")),
    ],
  },
  {
    name: "pruning: past STORED_BUDGET_CHARS the oldest go, never the one being written",
    steps: [
      ...Array.from({ length: fit + 1 }, (_, i) => save(at(`bhop_${i}`), big)),
      load(at("bhop_0")),
      load(at(`bhop_${fit}`)),
    ],
  },
  {
    name: "a full storage: older lists make room, and with none left the write just fails",
    steps: [
      { op: "cap", items: 3 },
      ...["a", "b", "c", "d"].map((map) => save(at(map), [cp(1)])),
      load(at("a")),
      load(at("d")),
      { op: "cap", items: 0 },
      save(at("e"), [cp(1)]),
    ],
  },
  {
    name: "a corrupt stored value is ignored and dropped",
    steps: corrupt.flatMap((value): Step[] => [
      save(at("bhop_b"), [cp(5)]),
      { op: "poke", key: storedKey("bhop_a", "autohop", 0), value },
      load(at("bhop_a")),
    ]),
  },
  {
    name: "a corrupt index is rebuilt from the items there are",
    steps: [
      save(at("bhop_a"), [cp(1)]),
      { op: "poke", key: "bh.cps.v1.index", value: "garbage" },
      load(at("bhop_a")),
      { op: "poke", key: "bh.cps.v1.index", value: '[{"k":"bh.cps.v1:x","t":"1","n":2}]' },
      save(at("bhop_b"), [cp(2)]),
    ],
  },
  {
    name: "parse",
    steps: [...corrupt, JSON.stringify(good), null].map((text): Step => ({ op: "parse", text })),
  },
  {
    name: "encode: awkward numbers, wrapped yaw, clamped pitch",
    steps: [
      { op: "encode", list: [], at: 0 },
      { op: "encode", list: [cp(-0), cp(0.0005), cp(-0.0005), cp(1e-7), cp(99999.9995)], at: 9 },
      { op: "encode", list: [cp(1, { yaw: 180 }), cp(1, { yaw: -180 }), cp(1, { yaw: 540.0004 })], at: 0 },
      ...[11, 12, 13, 14, 15, 16, 17, 18].map((seed): Step => ({ op: "encode", list: fuzzList(seed, 60), at: 30 })),
      ...[21, 22, 23].map((seed): Step => ({ op: "save", ...at(`fuzz_${seed}`), list: fuzzList(seed, 40), at: 7 })),
      load(at("fuzz_21")),
      load(at("fuzz_22")),
    ],
  },
];

function memStorage() {
  const m = new Map<string, string>();
  let cap: number | null = null;
  return {
    m,
    setCap: (items: number | null) => void (cap = items),
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const items = [...m.keys()].filter((x) => x !== "bh.cps.v1.index").length;
      if (cap !== null && !m.has(k) && k !== "bh.cps.v1.index" && items >= cap) throw new Error("QuotaExceededError");
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
  };
}

const plain = (s: StoredCheckpoints | null) => (s ? { at: s.at, list: s.list } : null);

function run(scenario: Scenario) {
  const st = memStorage();
  let now = 0;
  const store = new CheckpointStore(
    () => st,
    () => ++now,
  );
  const results = scenario.steps.map((step) => {
    let result: unknown = null;
    if (step.op === "save") result = store.save(step.map, step.style, step.track, { list: step.list, at: step.at });
    else if (step.op === "load") result = plain(store.load(step.map, step.style, step.track));
    else if (step.op === "clear") store.clear(step.map, step.style, step.track);
    else if (step.op === "poke") st.m.set(step.key, step.value);
    else if (step.op === "cap") st.setCap(step.items);
    else if (step.op === "encode") result = encodeStored({ list: step.list, at: step.at });
    else result = plain(parseStored(step.text));
    return { result, stored: Object.fromEntries([...st.m.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) };
  });
  return { name: scenario.name, steps: scenario.steps, results };
}

const out = process.argv[2];
if (!out) throw new Error("usage: cp-store-oracle.ts <output.json>");
const cases = scenarios.map(run);
writeFileSync(out, JSON.stringify({ cases }));
console.log(`Kept checkpoint oracle: ${cases.length} cases, ${cases.reduce((n, c) => n + c.steps.length, 0)} steps`);
