// Settings → Graphics → Run benchmark plays the website's scenes through a runner the page is given (the web's
// bench/runner.ts setBenchRunner). The desktop client has no runner yet, so the row stays out of the native settings
// (settings-gates.ts) and this stands in for the web's benchmark screens, keeping their route frames out of the menu.
import { toast } from "../../web/src/notify";
import type { BenchRun } from "../../web/src/bench/types";

export const BENCHMARK_WEBSITE_ONLY = "The benchmark is on the website only.";

export function openBenchmark(): void {
  toast(BENCHMARK_WEBSITE_ONLY);
}

export function showResults(_run: BenchRun): void {
  toast(BENCHMARK_WEBSITE_ONLY);
}

/** Runs are kept per browser; the desktop menu has none to show. */
export function benchRuns(): BenchRun[] {
  return [];
}
