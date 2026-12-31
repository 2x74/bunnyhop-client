// Text for the game to draw: the host keeps each piece in a buffer of a fixed size (src/hud_text.hpp HudLabel).
const encoder = new TextEncoder();

/** Cut to `bytes` of UTF-8 on a character boundary, so the host's byte cut never splits a character. */
export function clipUtf8(text: string, bytes: number): string {
  if (encoder.encode(text).length <= bytes) return text;
  let kept = "";
  let used = 0;
  for (const character of text) {
    used += encoder.encode(character).length;
    if (used > bytes) break;
    kept += character;
  }
  return kept;
}
