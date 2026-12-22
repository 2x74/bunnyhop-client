// How you stand with a player, for screens that only need to ask (the hover card). social/state.ts answers once it is
// loaded; until then nobody is anybody's friend. Its own small module, so asking doesn't bring the friends list, the
// lobbies and the menu along.

let answer: (id: string) => string | null = () => null;
export const answerRelations = (fn: (id: string) => string | null): void => void (answer = fn);
/** "Friends", "Following", "Follows you", or null. */
export const relationTo = (id: string): string | null => answer(id);
