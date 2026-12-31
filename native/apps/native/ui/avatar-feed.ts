// Players' pictures for the board the host draws in game. The room's roster names no pictures; the public server list
// does (ServerListing.who), and a player it doesn't list has the default bunny their id picks, as on the website. The
// page loads and decodes a picture once and hands the host a small finished square, off the game's frame loop.

import { api } from "../../web/src/api";
import type { ListingPerson, ServerListing } from "../../web/src/api";
import { avatarSrc, pictureOf } from "../../web/src/ui/avatar";
import { base64Bytes } from "./base64";

/** Pixels a side, as the host keeps them (src/ui_avatars.hpp). */
export const AVATAR_SIDE = 64;
/** The host keeps this many; past them the pictures in use are sent again. */
const HOST_KEEPS = 64;
const LISTING_EVERY_MS = 30_000;
/** A player the list doesn't have after this many looks keeps the default bunny. */
const LOOKS_PER_PLAYER = 3;

export interface HostAvatar {
  type: "avatarPicture";
  name: string;
  /** Your own, for the board of a solo game. */
  you: boolean;
  /** RGBA, base64. */
  pixels: string;
}

export interface AvatarFeedDeps {
  listing: () => Promise<ServerListing[]>;
  /** RGBA pixels of AVATAR_SIDE squared, or null when the picture can't be loaded. */
  decode: (url: string) => Promise<Uint8Array | null>;
  post: (picture: HostAvatar) => void;
  now: () => number;
}

interface Person {
  /** Their picture's address; undefined until the server list was asked. */
  url?: string | null;
  looks: number;
}

/** A short name for an address, the same every time (FNV-1a, two halves). */
export function avatarName(url: string): string {
  let high = 0x811c9dc5;
  let low = 0x01000193;
  for (let index = 0; index < url.length; index++) {
    const code = url.charCodeAt(index);
    high = Math.imul(high ^ code, 0x01000193);
    low = Math.imul(low ^ (code + index), 0x811c9dc5);
  }
  const half = (value: number) => (value >>> 0).toString(16).padStart(8, "0");
  return half(high) + half(low);
}

export class AvatarFeed {
  private readonly people = new Map<string, Person>();
  /** Pictures the host has, by name. */
  private readonly sent = new Set<string>();
  /** Addresses that wouldn't load; they aren't tried again. */
  private readonly broken = new Set<string>();
  private readonly loading = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  private askedAt = -Infinity;
  private asking = false;

  constructor(
    private readonly deps: AvatarFeedDeps,
    /** Someone's picture reached the host: the board's rows can name it now. */
    private readonly changed: () => void,
  ) {}

  /** What the host calls this player's picture, or null while it has none. */
  nameOf(id: string): string | null {
    const url = this.urlOf(id);
    if (!url) return null;
    const name = avatarName(url);
    return this.sent.has(name) ? name : null;
  }

  /** Everyone in the room. `listed`: a public room, which the server list has the pictures of. */
  update(ids: readonly string[], listed: boolean): void {
    const wanted = ids.filter((id) => id !== "");
    let unknown = false;
    for (const id of wanted) {
      const person = this.people.get(id) ?? { looks: 0 };
      this.people.set(id, person);
      if (person.url === undefined && !listed) person.url = null;
      if (!person.url && listed && person.looks < LOOKS_PER_PLAYER) unknown = true;
      if (person.url !== undefined) this.load(id, false);
    }
    if (unknown) void this.ask(wanted);
  }

  /** Your own picture, for the board of a solo game. */
  yours(user: { id: string; avatarUrl: string | null } | null): void {
    if (!user?.id) return;
    this.people.set(user.id, { url: user.avatarUrl, looks: LOOKS_PER_PLAYER });
    this.load(user.id, true);
  }

  private urlOf(id: string): string | null {
    const person = this.people.get(id);
    if (!person || person.url === undefined) return null;
    const url = pictureOf({ id, avatarUrl: person.url });
    return url && avatarSrc(url, AVATAR_SIDE);
  }

  private async ask(ids: readonly string[]): Promise<void> {
    const now = this.deps.now();
    if (this.asking || now - this.askedAt < LISTING_EVERY_MS) return;
    this.asking = true;
    this.askedAt = now;
    const rooms = await this.deps.listing().catch(() => []);
    this.asking = false;
    const listed = new Map<string, ListingPerson>();
    for (const room of rooms) for (const person of room.who ?? []) listed.set(person.id, person);
    for (const id of ids) {
      const person = this.people.get(id);
      if (!person || person.url) continue;
      person.looks++;
      person.url = listed.get(id)?.avatarUrl ?? null;
      this.load(id, false);
    }
  }

  /** One at a time: a full room's pictures never compete with the game for the processor. */
  private load(id: string, you: boolean): void {
    const url = this.urlOf(id);
    if (!url || this.broken.has(url)) return;
    const name = avatarName(url);
    if (this.loading.has(url) || (this.sent.has(name) && !you)) return;
    this.loading.add(url);
    this.queue = this.queue.then(async () => {
      const pixels = await this.deps.decode(url).catch(() => null);
      this.loading.delete(url);
      if (!pixels) {
        this.broken.add(url);
        return;
      }
      if (this.sent.size >= HOST_KEEPS) this.sent.clear();
      this.sent.add(name);
      this.deps.post({ type: "avatarPicture", name, you, pixels: base64Bytes(pixels) });
      this.changed();
    });
  }
}

/** Loads a picture and draws it as a small square. Both the site and Discord allow reading their pixels. */
export async function decodeAvatar(url: string): Promise<Uint8Array | null> {
  // Not image.decode(): it can wait for a frame, and the page paints none while you play.
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const loading = new Image();
    loading.crossOrigin = "anonymous";
    loading.referrerPolicy = "no-referrer";
    loading.onload = () => resolve(loading);
    loading.onerror = () => reject(new Error("The picture didn't load"));
    loading.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIDE;
  canvas.height = AVATAR_SIDE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, AVATAR_SIDE, AVATAR_SIDE);
  return new Uint8Array(context.getImageData(0, 0, AVATAR_SIDE, AVATAR_SIDE).data.buffer);
}

export const listServers = (): Promise<ServerListing[]> => (api.available() ? api.servers() : Promise.resolve([]));
