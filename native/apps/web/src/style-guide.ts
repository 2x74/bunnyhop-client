// How each style is played, in two or three plain sentences: the pause menu's "How to play it" (ui/style-guide.ts).
// styles.ts has the rules themselves (StyleDef.rule, STYLE_LINES); this says what to do with your hands. DOM-free.
//
// Where the facts come from, so a change there changes the words here:
// - friction 4 at 100 tick (core.ts DEFAULT_SETTINGS): 4% of your speed for each tick on the ground.
// - Legit Scroll: styles.ts styleSettings (250 run speed; its 100 air acceleration still reaches the 30 u/s a tick may
//   add, movement.rs air_accelerate, so an ordinary strafe gains what it does on Normal) and crates/vendor/movement movement.rs
//   css_stamina: a jump leaves 25/19 s of stamina to recover; a jump before that starts (100 - 19 s)% as fast, so hop
//   after hop the height settles near 77% of a rested jump.
// - Which way to turn with which key (Sideways, Half-Sideways, Backwards): the push has to be square to where you're
//   going, on the side you turn to.
// - Backwards: BW_DOT_SQ (36.87 degrees of straight back). A/D-Only: StyleFilter.adOnly. Auto-strafe: StyleFilter.assist.
// - Low Gravity: gravity 400 with the same jump speed doubles both the height and the time in the air.

import type { StyleId } from "./styles";

/** {cpSave} and {cpTeleport} stand for the player's keys (styleGuide). */
export const STYLE_GUIDE: Record<StyleId, string> = {
  autohop:
    "Hold jump the whole time and let go of W once you're in the air. Hold A while you turn the mouse left and D while you turn right, and change key and direction together. Smooth turns gain more speed than quick flicks.",
  legit:
    "Bind jump to the scroll wheel and scroll as you land, so one of the presses falls on the moment you touch the ground. Every hundredth of a second you stay on the ground costs about 4% of your speed. In the air it plays like Normal.",
  scroll:
    "Scroll as you land, as in EZ Scroll, and strafe as in Normal. A jump takes 1.3 seconds to recover from, so hops in a row are about a fifth lower than the first one. You also run a little slower, 250 instead of 260.",
  wonly:
    "Hold W and look almost straight to the side of where you're going, then keep turning that way. To strafe back, swing your view across to the other side and turn the other way. A, S and D do nothing in the air.",
  sideways:
    "Look a quarter turn away from where you're going. Facing left, hold W while you turn left and S while you turn right. Facing right, it's the other way round. A and D do nothing in the air.",
  hsw:
    "Keep W held in the air. With A, look about 45 degrees to the left of where you're going and turn left. With D, look 45 degrees to the right and turn right, so your view swings across each time you change key.",
  backwards:
    "Jump, then turn round and look back the way you came. Your turns are mirrored: hold A while you turn right and D while you turn left. Stay within about 35 degrees of straight back, or your keys stop working until you do.",
  adonly:
    "Pick a side before you start: the first of A and D you press in the air is the only one that works for that run. Hold it while you turn its way, let go to swing your view back, then hold it again. On the ground every key works.",
  lowgrav:
    "Strafe as in Normal, but make each turn longer: a hop goes twice as high and lasts twice as long. You travel much further per hop, so aim for blocks you'd usually need two hops to reach.",
  segmented:
    "Save a checkpoint ({cpSave}) whenever a part goes well. After a mistake, load it ({cpTeleport}): the timer and the replay go back to it too, so you can try that part again as often as you like.",
  infinite:
    "Press jump again in the air to rise again and keep your speed, as many times as you like. Holding jump only hops on the ground. The start has no speed limit, so you can come flying through it.",
  slowmo:
    "Play it like Normal, with twice as long to think: hold jump, and turn with A and D as you would. Your mouse isn't slowed, so every turn needs half the hand speed. Good for learning a hard jump.",
  autostrafe:
    "Hold jump and turn the mouse left and right in smooth, even turns: the game presses A and D for you. Hold W to move forward while the mouse is still. Hold A, D or S to strafe by hand.",
  tas:
    "Hold jump and look where you want to go: the game strafes for you. After a mistake, hold rewind ({tasRewind}) until you're back before it. Pause ({tasPause}) stops time, and one tick ({tasStep}) moves it on bit by bit.",
  mobile:
    "Push the stick to run, tap Jump to keep hopping, and swipe the view left and right in smooth, even turns: the game strafes for you, whatever the stick does. Pull the stick back to slow down, and slide up from it onto Crouch to crouch as you jump.",
};

export type GuideKey = "cpSave" | "cpTeleport" | "tasRewind" | "tasPause" | "tasStep";

/** The text for `id`, with the player's own keys in it. `key` gives an action's key, or null when it has none. */
export function styleGuide(id: StyleId, key: (action: GuideKey) => string | null): string {
  return STYLE_GUIDE[id].replace(/ \(\{(\w+)\}\)/g, (_, a: GuideKey) => {
    const k = key(a);
    return k ? ` (${k})` : "";
  });
}
