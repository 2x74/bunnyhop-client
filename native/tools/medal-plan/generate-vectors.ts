// The finish card's medal plan from the website's code, for medal_plan_tests.cpp.
// Usage: bun tools/medal-plan/generate-vectors.ts [WEB_SRC]
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

type Times = { diamond: number | null; gold: number; silver: number; bronze: number };
interface Result {
  times: Times;
  before: string | null;
  now: string | null;
  ms: number;
  best: number | null;
  record: number | null;
}

const web = resolve(process.argv[2] ?? resolve(import.meta.dir, "../../apps/web/src"));
const output = resolve(import.meta.dir, "../../apps/native/src/medal_plan_vectors.json");
const { medalPlan, medalLine, lineText } = await import(resolve(web, "hud/medal-plan.ts"));
const { medalFor, medalRank } = await import(resolve(web, "medals.ts"));

const maps: Times[] = [
  { diamond: 14_100, gold: 15_970, silver: 19_910, bronze: 26_270 },
  { diamond: 13_880, gold: 14_230, silver: 19_360, bronze: 28_530 },
  { diamond: 9_980, gold: 10_200, silver: 10_850, bronze: 13_310 },
  { diamond: null, gold: 60_000, silver: 60_500, bronze: 61_000 },
];
const parts = [1.4, 1.02, 0.99, 0.8, 0.7, 0.55, 0.4];

function resultOf(times: Times, best: number | null, ms: number): Result {
  const before = best === null ? null : medalFor(best, times);
  const got = medalFor(ms, times);
  const now = medalRank(got) > medalRank(before) ? got : before;
  return { times, before, now, ms, best, record: Math.round((times.diamond ?? times.gold) * 0.976) };
}

function vectorOf(result: Result) {
  const plan = medalPlan(result);
  const held = plan.crowned && plan.kind === "slower";
  return {
    ...result,
    times: [result.times.bronze, result.times.silver, result.times.gold, result.times.diamond ?? 0],
    kind: plan.kind,
    marks: plan.rail.marks.map((mark: { x: number }) => mark.x),
    steps: plan.steps.map((step: { from: number; to: number; ms: number }) => [step.from, step.to, step.ms]),
    passes: plan.passes.map((pass: { medal: string; at: number }) => [pass.medal, pass.at]),
    hit: plan.hit,
    numbers: plan.numbers,
    swell: plan.swell,
    crowned: plan.crowned,
    line: lineText(medalLine(result.now, result.ms, result.times, { record: result.record, held })),
  };
}

const vectors = maps.flatMap((times) =>
  [null, ...parts].flatMap((best) =>
    parts.map((part) =>
      vectorOf(
        resultOf(times, best === null ? null : Math.round(times.bronze * best), Math.round(times.bronze * part)),
      ),
    ),
  ),
);
// A medal given for older runs, before a first finish here.
vectors.push(vectorOf({ ...resultOf(maps[0], null, 18_925), before: "gold", now: "gold" }));
vectors.push(vectorOf({ ...resultOf(maps[0], null, 13_982), before: "silver" }));
writeFileSync(output, `[\n${vectors.map((vector) => JSON.stringify(vector)).join(",\n")}\n]\n`);
