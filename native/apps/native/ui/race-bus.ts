import type { RaceRequest, RaceTarget } from "../../web/src/player/race";
export type { RaceRequest, RaceTarget };
const listeners = new Set<(request: RaceRequest) => void>();
let pending: RaceRequest | null = null;
export function requestRace(request: RaceRequest): void {
  if (!listeners.size) pending = request;
  else for (const listener of listeners) listener(request);
}
// Native playback chooses its map from the replay header; a web page reload is
// never needed to race a replay from a different map.
export const requestRaceAfterReload = requestRace;
/** "Race it" from the inbox, a player's page or the lost records notice: the host opens the run's map itself. */
export function raceRun(target: RaceTarget): void {
  requestRace({ kind: "run", runId: target.runId, name: target.name, track: target.track, time: target.time });
}
export function onRaceRequest(listener: (request: RaceRequest) => void): () => void {
  listeners.add(listener);
  if (pending) {
    listener(pending);
    pending = null;
  }
  return () => {
    listeners.delete(listener);
  };
}
