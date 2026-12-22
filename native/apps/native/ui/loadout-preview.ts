// Native-only preview transport. The menu never creates a WebGL context or loads the web game.
import type { PlayerGlow } from "../../web/src/player/glow-config";
export interface OnboardingPose {
  position: number[];
  velocity: number[];
  yaw: number;
  pitch: number;
  crouched: boolean;
  grounded: boolean;
  jumped: boolean;
  acting: {
    chestPitch: number;
    chestYaw: number;
    chestRoll: number;
    headPitch: number;
    headYaw: number;
    headRoll: number;
    earL: number;
    earR: number;
  };
  squash: number;
  spin: number;
  clock: number;
}
export interface PreviewRequest {
  thumbnail?: boolean;
  loadout: string;
  /** The charm and its options (loadout.ts packLoadoutExt); empty or absent for none. */
  charm?: string;
  outfit: string;
  ghost: string;
  trail?: string;
  playerGlow: PlayerGlow | null;
  view: "fp" | "close" | "bunny" | "ghost" | "hop" | "onboarding" | "gun" | "gunside" | "knife" | "hilt" | "worn";
  weapon?: number;
  stage?: OnboardingPose;
  yaw: number;
  pitch: number;
  inspect: number;
  held: boolean;
  width: number;
  height: number;
}
type PreviewWindow = Window & { bunnyhopNativeLoadoutPreview?: (frame: { id: number; png: string }) => void };
let serial = 0;
const pending = new Map<number, { done: (png: string) => void; timer: ReturnType<typeof setTimeout> }>();
export function nativePreviewAvailable(): boolean {
  return !!window.webkit?.messageHandlers?.bunnyhop;
}
export function cancelPreview(id: number): void {
  const job = pending.get(id);
  if (job) clearTimeout(job.timer);
  pending.delete(id);
  if (job) window.webkit?.messageHandlers?.bunnyhop?.postMessage(JSON.stringify({ type: "loadoutPreviewCancel", id }));
}
export function requestPreview(request: PreviewRequest, done: (png: string) => void, timeoutMs = 3000): number {
  const host = window.webkit?.messageHandlers?.bunnyhop;
  if (!host) return 0;
  (window as PreviewWindow).bunnyhopNativeLoadoutPreview = (frame) => {
    const job = pending.get(frame.id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(frame.id);
    job.done(typeof frame.png === "string" && frame.png.startsWith("data:image/png;base64,") ? frame.png : "");
  };
  const id = ++serial;
  pending.set(id, {
    done,
    timer: setTimeout(() => {
      cancelPreview(id);
      done("");
    }, timeoutMs),
  });
  host.postMessage(JSON.stringify({ type: "loadoutPreview", id, ...request }));
  return id;
}
