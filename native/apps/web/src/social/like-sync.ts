// Hearts on runs and maps, the state behind the button (social/likes.ts gives it the server and the page). DOM-free: the unit tests
// run it (test/like-sync.test.ts).
//
// A press counts at once. While one is on its way, more presses only change what is wanted: when the answer is in, the last
// press is sent if it differs, so ten quick presses are two requests and always end where the player left them. A refusal
// puts back what the server last said.
//
// Some lists are saved ones, minutes old (the home screen's, the map list). They say how old (`asOf`), and one from before
// the last answer to a press never undoes it, not even after a page load (`kept`).

export interface LikeState {
  liked: boolean;
  likes: number;
}

/** given / taken: the player's press. undone: the server said no. news: a count or a heart learnt from the server. */
export type LikeChange = "given" | "taken" | "undone" | "news";

/** What the server answered to a press, and when: kept for a page opened before the saved lists have caught up. */
export type Answer = LikeState & { at: number };

interface Entry {
  server: LikeState;
  want: boolean;
  sending: boolean;
  /** When the server last answered a press (ms): a board asked for before it may still arrive after it. */
  answered: number;
}

/** How long after an answer an older read may still turn up. */
const STALE_MS = 3000;

export class LikeSync {
  private runs = new Map<string, Entry>();
  private mine = new Set<string>();

  constructor(
    private o: {
      send: (run: string, on: boolean) => Promise<LikeState>;
      changed: (run: string, s: LikeState, how: LikeChange) => void;
      refused: (run: string, error: unknown) => void;
      now?: () => number;
      /** Answers from this browser's last few minutes: read once, and told of each new one. */
      kept?: Map<string, Answer>;
      keep?: (id: string, a: Answer) => void;
    },
  ) {}

  private now(): number {
    return (this.o.now ?? Date.now)();
  }

  private shown(e: Entry): LikeState {
    return { liked: e.want, likes: Math.max(0, e.server.likes + (e.want ? 1 : 0) - (e.server.liked ? 1 : 0)) };
  }

  get(run: string): LikeState | null {
    const e = this.runs.get(run);
    return e ? this.shown(e) : null;
  }

  /**
   * What a read said about a run: a board knows only the count, GET /runs/:id/like both. Ignored while a press is on its
   * way and just after, when the read may be older than the press. `asOf`: a saved list's age (ms).
   */
  read(run: string, likes: number, liked?: boolean, asOf?: number): LikeState {
    const e = this.runs.get(run);
    if (!e) {
      const a = asOf === undefined ? undefined : this.o.kept?.get(run);
      if (a && asOf! < a.at) (likes = a.likes), (liked = a.liked);
      const on = liked ?? this.mine.has(run);
      const made: Entry = { server: { likes: Math.max(likes, on ? 1 : 0), liked: on }, want: on, sending: false, answered: 0 };
      this.runs.set(run, made);
      return this.shown(made);
    }
    if (e.sending || this.now() - e.answered < STALE_MS || (asOf !== undefined && asOf < e.answered)) return this.shown(e);
    const was = this.shown(e);
    const on = liked ?? e.server.liked;
    e.server = { likes: Math.max(likes, on ? 1 : 0), liked: on };
    e.want = on;
    const s = this.shown(e);
    if (s.liked !== was.liked || s.likes !== was.likes) this.o.changed(run, s, "news");
    return s;
  }

  /** The runs this player likes (GET /me/likes), for boards read before it and after it. */
  known(ids: Iterable<string>): void {
    this.mine = new Set(ids);
    for (const [run, e] of this.runs) {
      if (e.sending || e.answered || e.server.liked === this.mine.has(run)) continue;
      const on = this.mine.has(run);
      e.server = { likes: Math.max(e.server.likes, on ? 1 : 0), liked: on };
      e.want = on;
      this.o.changed(run, this.shown(e), "news");
    }
  }

  /** Another player: nothing is known. */
  forget(): void {
    this.mine.clear();
    this.runs.clear();
    this.o.kept?.clear();
  }

  /** A press: the other way round, or `on`. Says what shows now. */
  press(run: string, on?: boolean): LikeState {
    let e = this.runs.get(run);
    if (!e) this.runs.set(run, (e = { server: { likes: 0, liked: false }, want: false, sending: false, answered: 0 }));
    const want = on ?? !e.want;
    if (want === e.want) return this.shown(e);
    e.want = want;
    this.o.changed(run, this.shown(e), want ? "given" : "taken");
    void this.settle(run, e);
    return this.shown(e);
  }

  private async settle(run: string, e: Entry): Promise<void> {
    if (e.sending) return;
    e.sending = true;
    const back = (how: LikeChange) => {
      e.want = e.server.liked;
      if (this.runs.get(run) === e) this.o.changed(run, this.shown(e), how);
    };
    try {
      while (e.want !== e.server.liked) {
        const asked = e.want;
        const was = this.shown(e);
        const r = await this.o.send(run, asked);
        e.server = { likes: r.likes, liked: r.liked };
        e.answered = this.now();
        this.o.keep?.(run, { ...e.server, at: e.answered });
        if (r.liked !== asked) {
          if (e.want === asked) back("undone");
          break;
        }
        if (r.liked) this.mine.add(run);
        else this.mine.delete(run);
        const s = this.shown(e);
        if (s.likes !== was.likes && s.liked === was.liked && this.runs.get(run) === e) this.o.changed(run, s, "news");
      }
    } catch (error) {
      const moved = e.want !== e.server.liked;
      if (moved) back("undone");
      if (this.runs.get(run) === e) this.o.refused(run, error);
    } finally {
      e.sending = false;
    }
  }
}
