// Desktop players can watch every style. Mobile remains touch-only.
import type { StyleId } from "../../web/src/styles";

export * from "../../web/src/styles";

export const READ_ONLY_STYLES: readonly StyleId[] = ["mobile"];
