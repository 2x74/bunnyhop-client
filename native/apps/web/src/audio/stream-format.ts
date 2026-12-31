// Which file of a music track an <audio> element streams (audio/music.ts). DOM-free (test/phone-sound.test.ts).

import type { AudioFormat } from "./assets";

/**
 * Safari's engine (every browser on an iPhone too) plays a WebM through the page's own output, past the WebAudio graph:
 * the music slider, Mute and the fade under a world record tune did nothing. Its M4A goes through the graph.
 * (Measured in Safari 26.5 on iOS and in WebKit on a Mac, 2026-12-22. Only streamed files: decoded ones are fine.)
 */
export const streamFormat = (ua: string, other: AudioFormat): AudioFormat => (/AppleWebKit\//.test(ua) && !/Chrom(e|ium)\//.test(ua) ? "m4a" : other);
