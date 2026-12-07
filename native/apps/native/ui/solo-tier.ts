// The solo Tab board's tier ("T3"): the host has no map index, so the menu tells it the loaded map's tier, the way a
// room's map event carries it. Unrated maps send 0 and keep "T?".

export class SoloTier {
  private map: string | null = null;

  constructor(
    private readonly tierOf: (map: string) => Promise<number | null>,
    private readonly send: (map: string, tier: number) => void,
  ) {}

  mapChanged(map: string | null): void {
    if (map === this.map) return;
    this.map = map;
    if (map) void this.tell(map);
  }

  private async tell(map: string): Promise<void> {
    const tier = await this.tierOf(map).catch(() => null);
    if (this.map === map) this.send(map, tier ?? 0);
  }
}
