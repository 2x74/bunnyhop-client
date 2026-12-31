// A music deck without an <audio> element, for iPhones: iOS makes a media player (Dynamic Island, lock screen) for any
// page that plays one, whatever its audio session says, and goes on playing it after you leave. A decoded track played by
// a buffer source is a game's sound: no player, and quiet once the game is away. The part of HTMLAudioElement that
// music.ts uses, no more. A track is about 2 minutes, 46 MB decoded: let go as soon as the deck is paused for good.

export class DecodedTrack {
  private url = "";
  private at = 0;
  private startedAt = 0;
  private node: AudioBufferSourceNode | null = null;
  private buffer: AudioBuffer | null = null;
  private loading: Promise<AudioBuffer> | null = null;
  private wants = false;
  private ends: (() => void)[] = [];

  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
    private load: (url: string) => Promise<AudioBuffer>,
  ) {}

  get src(): string {
    return this.url;
  }
  set src(url: string) {
    this.halt();
    this.wants = false;
    this.url = url;
    this.at = 0;
    this.buffer = this.loading = null;
  }

  get paused(): boolean {
    return !this.wants;
  }

  get duration(): number {
    return this.buffer?.duration ?? NaN;
  }

  get currentTime(): number {
    return this.node ? this.at + this.ctx.currentTime - this.startedAt : this.at;
  }
  set currentTime(t: number) {
    const on = !!this.node;
    this.halt();
    this.at = t;
    if (on) this.go();
  }

  addEventListener(_: "ended", fn: () => void): void {
    this.ends.push(fn);
  }

  /** Rejects when the track can't be fetched or decoded, like an element's. */
  async play(): Promise<void> {
    this.wants = true;
    if (this.node) return;
    if (!this.buffer) {
      const url = this.url;
      const loading = (this.loading ??= this.load(url));
      let b: AudioBuffer;
      try {
        b = await loading;
      } catch (e) {
        if (this.loading === loading) this.loading = null, (this.wants = false);
        throw e;
      }
      if (this.loading !== loading) return; // (another track since)
      this.buffer = b;
      this.loading = null;
    }
    if (this.wants) this.go();
  }

  pause(): void {
    this.at = this.currentTime;
    this.wants = false;
    this.halt();
  }

  /** Lets the decoded track go; the next play() fetches it again (from the browser's cache). */
  release(): void {
    this.pause();
    this.buffer = this.loading = null;
  }

  private go(): void {
    if (!this.buffer || this.node) return;
    const n = this.ctx.createBufferSource();
    n.buffer = this.buffer;
    n.connect(this.out);
    n.onended = () => {
      if (this.node !== n) return;
      this.node = null;
      this.at = this.duration;
      this.wants = false;
      for (const f of this.ends) f();
    };
    n.start(0, Math.min(this.at, this.buffer.duration));
    this.startedAt = this.ctx.currentTime;
    this.node = n;
  }

  private halt(): void {
    const n = this.node;
    this.node = null;
    if (!n) return;
    n.onended = null;
    try {
      n.stop();
    } catch {
      /* never started */
    }
    n.disconnect();
  }
}
