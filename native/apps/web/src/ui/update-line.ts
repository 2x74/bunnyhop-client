// The "a new version is ready" line in a game, where the notice has no button (update.ts): how to get to Reload.

/** `version`: "v0.1.2 beta", or null while it isn't known. A phone has a pause button and no Esc. */
export const inGameUpdateLine = (version: string | null, phone: boolean): string => `${version ?? "A new version"} is ready. ${phone ? "Pause" : "Press Esc"} to reload.`;
