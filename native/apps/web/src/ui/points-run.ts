import type { PointsRecord, RunCard } from "../api";

/** A points row as the run it is (what a points row doesn't carry reads as 0). */
export const pointsRun = (r: PointsRecord): RunCard => ({ runId: r.runId, map: r.map, tier: r.tier, style: r.style, track: r.track, ticks: 0, time: (r.ms ?? 0) / 1000, jumps: 0, strafes: 0, sync: 0, date: "", rank: r.rank, players: r.players, points: r.points, pb: true, views: 0, ...(r.medal ? { medal: r.medal } : {}) });
