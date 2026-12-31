// Phones (main.ts turns it on before anything is built): shader programs without the code a phone can't use. A phone's
// driver takes 0.3 to 10 s over a program, by its size, and every one of them is waited for before a map starts. The
// picture is the same:
//   the hands and the guns     no hats, back items, hair or robes (player/materials.ts heldMaterial): they wear none
//   the world                  the flashlight's cone only once it is turned on (render.ts): a phone has no key for it
//   the world                  the Enhanced looks' sun response only once one of them is on (material-detail.ts)
//   the world on a water map   the water fog's loop and arrays as long as the map's water, not 24 (water.ts)
// (On its own, without three.js.)
export const smallPrograms = { on: false };
