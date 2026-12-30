// Reads the outlines of a variable TrueType font at one weight: the parts of the format the website's interface font
// uses (cmap format 4, glyf, gvar, hmtx, GSUB single substitution, GPOS pair kerning). Build-time only.

export interface Point {
  x: number;
  y: number;
  on: boolean;
}

export interface Glyph {
  advance: number;
  contours: Point[][];
}

interface Component {
  glyph: number;
  dx: number;
  dy: number;
  /** x' = a x + c y, y' = b x + d y. */
  matrix: [number, number, number, number];
}

interface Outline {
  /** Every contour's points in order; a composite's components as one point each, at their offsets. */
  points: Point[];
  ends: number[];
  components: Component[];
}

const F2DOT14 = 16384;
const PHANTOM_POINTS = 4;

function tableAt(font: Uint8Array, tag: string): DataView {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16;
    if (String.fromCharCode(...font.subarray(record, record + 4)) !== tag) continue;
    return new DataView(font.buffer, font.byteOffset + view.getUint32(record + 8), view.getUint32(record + 12));
  }
  throw Error(`Font has no ${tag} table`);
}

/** Reads a table in order. */
class Cursor {
  constructor(
    readonly view: DataView,
    public at = 0,
  ) {}

  u8(): number {
    return this.view.getUint8(this.at++);
  }

  i8(): number {
    return this.view.getInt8(this.at++);
  }

  u16(): number {
    this.at += 2;
    return this.view.getUint16(this.at - 2);
  }

  i16(): number {
    this.at += 2;
    return this.view.getInt16(this.at - 2);
  }

  f2dot14(): number {
    return this.i16() / F2DOT14;
  }
}

/** Every Unicode BMP code point the font draws, with its glyph. */
function readCmap(cmap: DataView): Map<number, number> {
  const glyphs = new Map<number, number>();
  const base = cmap.getUint32(4 + 4);
  if (cmap.getUint16(base) !== 4) throw Error("Font cmap is not format 4");
  const segments = cmap.getUint16(base + 6) / 2;
  const ends = base + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const ranges = deltas + segments * 2;
  for (let s = 0; s < segments; s++) {
    const range = cmap.getUint16(ranges + s * 2);
    const delta = cmap.getUint16(deltas + s * 2);
    const start = cmap.getUint16(starts + s * 2);
    const end = cmap.getUint16(ends + s * 2);
    for (let code = start; code <= end && code !== 0xffff; code++) {
      const listed = range ? cmap.getUint16(ranges + s * 2 + range + (code - start) * 2) : code;
      const glyph = listed || !range ? (listed + delta) & 0xffff : 0;
      if (glyph) glyphs.set(code, glyph);
    }
  }
  return glyphs;
}

function readSimpleGlyph(data: Cursor, contourCount: number): Outline {
  const ends = Array.from({ length: contourCount }, () => data.u16());
  const count = ends[contourCount - 1] + 1;
  const instructionBytes = data.u16();
  data.at += instructionBytes;
  const flags: number[] = [];
  while (flags.length < count) {
    const flag = data.u8();
    const repeats = flag & 8 ? data.u8() : 0;
    for (let i = 0; i <= repeats; i++) flags.push(flag);
  }
  const axis = (short: number, same: number) => {
    let value = 0;
    return flags.map((flag) => {
      if (flag & short) value += flag & same ? data.u8() : -data.u8();
      else if (!(flag & same)) value += data.i16();
      return value;
    });
  };
  const xs = axis(2, 16);
  const ys = axis(4, 32);
  const points = flags.map((flag, i) => ({ x: xs[i], y: ys[i], on: (flag & 1) !== 0 }));
  return { points, ends, components: [] };
}

function readCompositeGlyph(data: Cursor): Outline {
  const ARGS_ARE_WORDS = 0x0001;
  const ARGS_ARE_OFFSETS = 0x0002;
  const HAS_SCALE = 0x0008;
  const MORE_COMPONENTS = 0x0020;
  const HAS_XY_SCALE = 0x0040;
  const HAS_MATRIX = 0x0080;
  const components: Component[] = [];
  let flags = MORE_COMPONENTS;
  while (flags & MORE_COMPONENTS) {
    flags = data.u16();
    const glyph = data.u16();
    if (!(flags & ARGS_ARE_OFFSETS)) throw Error("Font places a component by matching points");
    const dx = flags & ARGS_ARE_WORDS ? data.i16() : data.i8();
    const dy = flags & ARGS_ARE_WORDS ? data.i16() : data.i8();
    const matrix: Component["matrix"] = [1, 0, 0, 1];
    if (flags & HAS_SCALE) {
      matrix[0] = matrix[3] = data.f2dot14();
    } else if (flags & HAS_XY_SCALE) {
      matrix[0] = data.f2dot14();
      matrix[3] = data.f2dot14();
    } else if (flags & HAS_MATRIX) {
      for (let i = 0; i < 4; i++) matrix[i] = data.f2dot14();
    }
    components.push({ glyph, dx, dy, matrix });
  }
  return { points: components.map(({ dx, dy }) => ({ x: dx, y: dy, on: true })), ends: [], components };
}

/** gvar's packed point numbers; null means every point. */
function readPointNumbers(data: Cursor): number[] | null {
  let count = data.u8();
  if (count === 0) return null;
  if (count & 0x80) count = ((count & 0x7f) << 8) | data.u8();
  const points: number[] = [];
  let point = 0;
  while (points.length < count) {
    const control = data.u8();
    for (let i = 0; i <= (control & 0x7f); i++) {
      point += control & 0x80 ? data.u16() : data.u8();
      points.push(point);
    }
  }
  return points;
}

function readPackedDeltas(data: Cursor, count: number): number[] {
  const deltas: number[] = [];
  while (deltas.length < count) {
    const control = data.u8();
    for (let i = 0; i <= (control & 0x3f); i++) {
      if (control & 0x80) deltas.push(0);
      else deltas.push(control & 0x40 ? data.i16() : data.i8());
    }
  }
  return deltas;
}

/** How much of a variation applies at `at`, from its start, peak and end on the normalised weight axis. */
function tupleScalar(at: number, start: number, peak: number, end: number): number {
  if (peak === 0 || at === peak) return 1;
  if (at <= start || at >= end) return 0;
  return at < peak ? (at - start) / (peak - start) : (end - at) / (end - peak);
}

/** One untouched point's delta along one axis, from the nearest moved points before and after it on its contour. */
function interpolatedDelta(at: number, before: number, after: number, beforeDelta: number, afterDelta: number): number {
  if (before === after) return beforeDelta === afterDelta ? beforeDelta : 0;
  const [low, high, lowDelta, highDelta] =
    before < after ? [before, after, beforeDelta, afterDelta] : [after, before, afterDelta, beforeDelta];
  if (at <= low) return lowDelta;
  if (at >= high) return highDelta;
  return lowDelta + ((highDelta - lowDelta) * (at - low)) / (high - low);
}

/** Fills in the points a variation doesn't list, contour by contour (the format's IUP rule). */
function fillUntouched(outline: Outline, dx: number[], dy: number[], touched: boolean[]): void {
  let first = 0;
  for (const last of outline.ends) {
    const count = last - first + 1;
    const moved = Array.from({ length: count }, (_, i) => first + i).filter((point) => touched[point]);
    for (let point = first; point <= last && moved.length; point++) {
      if (touched[point]) continue;
      const after = moved.find((candidate) => candidate > point) ?? moved[0];
      const before = moved.filter((candidate) => candidate < point).at(-1) ?? moved[moved.length - 1];
      const at = outline.points;
      dx[point] = interpolatedDelta(at[point].x, at[before].x, at[after].x, dx[before], dx[after]);
      dy[point] = interpolatedDelta(at[point].y, at[before].y, at[after].y, dy[before], dy[after]);
    }
    first = last + 1;
  }
}

interface VariationHeader {
  size: number;
  start: number;
  peak: number;
  end: number;
  privatePoints: boolean;
}

/** A single-axis variable font, read at one weight. */
export class TrueTypeFont {
  readonly unitsPerEm: number;
  readonly ascent: number;
  readonly descent: number;
  readonly xHeight: number;
  readonly capHeight: number;
  readonly codes: Map<number, number>;
  private readonly glyf: DataView;
  private readonly gvar: DataView;
  private readonly hmtx: DataView;
  private readonly gsub: DataView;
  private readonly gpos: DataView;
  private readonly offsets: number[];
  private readonly longMetrics: number;
  private readonly weightRange: { low: number; high: number };

  constructor(font: Uint8Array) {
    const head = tableAt(font, "head");
    const hhea = tableAt(font, "hhea");
    const os2 = tableAt(font, "OS/2");
    const loca = tableAt(font, "loca");
    const fvar = tableAt(font, "fvar");
    const glyphCount = tableAt(font, "maxp").getUint16(4);
    this.unitsPerEm = head.getUint16(18);
    this.ascent = hhea.getInt16(4);
    this.descent = hhea.getInt16(6);
    this.xHeight = os2.getInt16(86);
    this.capHeight = os2.getInt16(88);
    this.longMetrics = hhea.getUint16(34);
    this.codes = readCmap(tableAt(font, "cmap"));
    this.glyf = tableAt(font, "glyf");
    this.gvar = tableAt(font, "gvar");
    this.hmtx = tableAt(font, "hmtx");
    this.gsub = tableAt(font, "GSUB");
    this.gpos = tableAt(font, "GPOS");
    const longOffsets = head.getInt16(50) === 1;
    this.offsets = Array.from({ length: glyphCount + 1 }, (_, i) =>
      longOffsets ? loca.getUint32(i * 4) : loca.getUint16(i * 2) * 2,
    );
    if (fvar.getUint16(8) !== 1) throw Error("Font varies on more than its weight");
    const axis = fvar.getUint16(4);
    this.weightRange = { low: fvar.getInt32(axis + 8) / 65536, high: fvar.getInt32(axis + 12) / 65536 };
    if (fvar.getInt32(axis + 4) / 65536 !== this.weightRange.low) throw Error("Font's default is not its lightest");
  }

  private outline(glyph: number): Outline {
    const start = this.offsets[glyph];
    if (this.offsets[glyph + 1] === start) return { points: [], ends: [], components: [] };
    const data = new Cursor(this.glyf, start);
    const contours = data.i16();
    data.at += 8;
    return contours < 0 ? readCompositeGlyph(data) : readSimpleGlyph(data, contours);
  }

  private defaultAdvance(glyph: number): number {
    return this.hmtx.getUint16(Math.min(glyph, this.longMetrics - 1) * 4);
  }

  private variationHeaders(data: Cursor, count: number): VariationHeader[] {
    const EMBEDDED_PEAK = 0x8000;
    const INTERMEDIATE = 0x4000;
    const PRIVATE_POINTS = 0x2000;
    const sharedTuples = this.gvar.getUint32(8);
    return Array.from({ length: count }, () => {
      const size = data.u16();
      const index = data.u16();
      const shared = sharedTuples + (index & 0x0fff) * 2;
      const peak = index & EMBEDDED_PEAK ? data.f2dot14() : this.gvar.getInt16(shared) / F2DOT14;
      const start = index & INTERMEDIATE ? data.f2dot14() : Math.min(0, peak);
      const end = index & INTERMEDIATE ? data.f2dot14() : Math.max(0, peak);
      return { size, start, peak, end, privatePoints: (index & PRIVATE_POINTS) !== 0 };
    });
  }

  /** Each point's movement at `weight`, the glyph's four metric points after its own. */
  private deltas(glyph: number, outline: Outline, weight: number): { dx: number[]; dy: number[] } {
    const total = outline.points.length + PHANTOM_POINTS;
    const dx = Array<number>(total).fill(0);
    const dy = Array<number>(total).fill(0);
    const longOffsets = this.gvar.getUint16(14) & 1;
    const offset = (i: number) => (longOffsets ? this.gvar.getUint32(20 + i * 4) : this.gvar.getUint16(20 + i * 2) * 2);
    if (offset(glyph) === offset(glyph + 1)) return { dx, dy };
    const base = this.gvar.getUint32(16) + offset(glyph);
    const header = new Cursor(this.gvar, base);
    const counts = header.u16();
    const data = new Cursor(this.gvar, base + header.u16());
    const headers = this.variationHeaders(header, counts & 0x0fff);
    const sharedPoints = counts & 0x8000 ? readPointNumbers(data) : null;
    const at = (weight - this.weightRange.low) / (this.weightRange.high - this.weightRange.low);
    for (const variation of headers) {
      const next = data.at + variation.size;
      const listed = variation.privatePoints ? readPointNumbers(data) : sharedPoints;
      const points = listed ?? Array.from({ length: total }, (_, i) => i);
      const xs = readPackedDeltas(data, points.length);
      const ys = readPackedDeltas(data, points.length);
      data.at = next;
      const scalar = tupleScalar(at, variation.start, variation.peak, variation.end);
      if (!scalar) continue;
      const moveX = Array<number>(total).fill(0);
      const moveY = Array<number>(total).fill(0);
      const touched = Array<boolean>(total).fill(false);
      points.forEach((point, i) => {
        moveX[point] = xs[i];
        moveY[point] = ys[i];
        touched[point] = true;
      });
      if (listed) fillUntouched(outline, moveX, moveY, touched);
      for (let i = 0; i < total; i++) {
        dx[i] += moveX[i] * scalar;
        dy[i] += moveY[i] * scalar;
      }
    }
    return { dx, dy };
  }

  /** A glyph's contours and advance at `weight`, in font units with y up. */
  glyph(index: number, weight: number): Glyph {
    const outline = this.outline(index);
    const { dx, dy } = this.deltas(index, outline, weight);
    const count = outline.points.length;
    const moved = outline.points.map((point, i) => ({ x: point.x + dx[i], y: point.y + dy[i], on: point.on }));
    const advance = this.defaultAdvance(index) + dx[count + 1] - dx[count];
    if (outline.components.length) {
      const contours = outline.components.flatMap((component, i) => {
        const [a, b, c, d] = component.matrix;
        return this.glyph(component.glyph, weight).contours.map((contour) =>
          contour.map(({ x, y, on }) => ({ x: a * x + c * y + moved[i].x, y: b * x + d * y + moved[i].y, on })),
        );
      });
      return { advance, contours };
    }
    const contours = outline.ends.map((end, i) => moved.slice(i ? outline.ends[i - 1] + 1 : 0, end + 1));
    return { advance, contours };
  }

  /** Lookup tables of a GSUB / GPOS feature. */
  private featureLookups(table: DataView, tag: string): number[] {
    const features = table.getUint16(6);
    const lookups = table.getUint16(8);
    for (let i = 0; i < table.getUint16(features); i++) {
      const record = features + 2 + i * 6;
      const name = String.fromCharCode(...[0, 1, 2, 3].map((byte) => table.getUint8(record + byte)));
      if (name !== tag) continue;
      const feature = features + table.getUint16(record + 4);
      return Array.from(
        { length: table.getUint16(feature + 2) },
        (_, k) => lookups + table.getUint16(lookups + 2 + table.getUint16(feature + 4 + k * 2) * 2),
      );
    }
    return [];
  }

  /** `glyph` as the "tnum" feature draws it: a digit as wide as every other digit. */
  tabular(glyph: number): number {
    for (const lookup of this.featureLookups(this.gsub, "tnum")) {
      for (let i = 0; i < this.gsub.getUint16(lookup + 4); i++) {
        const subtable = lookup + this.gsub.getUint16(lookup + 6 + i * 2);
        const covered = coverageIndex(this.gsub, subtable + this.gsub.getUint16(subtable + 2), glyph);
        if (covered < 0) continue;
        if (this.gsub.getUint16(subtable) === 1) return (glyph + this.gsub.getInt16(subtable + 4)) & 0xffff;
        return this.gsub.getUint16(subtable + 6 + covered * 2);
      }
    }
    return glyph;
  }

  /** How far the font's lightest weight moves `right` toward or away from `left`. */
  kerning(left: number, right: number): number {
    for (const lookup of this.featureLookups(this.gpos, "kern")) {
      for (let i = 0; i < this.gpos.getUint16(lookup + 4); i++) {
        const value = pairAdjustment(this.gpos, lookup + this.gpos.getUint16(lookup + 6 + i * 2), left, right);
        if (value !== null) return value;
      }
    }
    return 0;
  }
}

function coverageIndex(table: DataView, at: number, glyph: number): number {
  const count = table.getUint16(at + 2);
  if (table.getUint16(at) === 1) {
    for (let i = 0; i < count; i++) if (table.getUint16(at + 4 + i * 2) === glyph) return i;
    return -1;
  }
  for (let i = 0; i < count; i++) {
    const range = at + 4 + i * 6;
    const start = table.getUint16(range);
    if (glyph >= start && glyph <= table.getUint16(range + 2)) return table.getUint16(range + 4) + glyph - start;
  }
  return -1;
}

function glyphClass(table: DataView, at: number, glyph: number): number {
  if (table.getUint16(at) === 1) {
    const index = glyph - table.getUint16(at + 2);
    return index >= 0 && index < table.getUint16(at + 4) ? table.getUint16(at + 6 + index * 2) : 0;
  }
  for (let i = 0; i < table.getUint16(at + 2); i++) {
    const range = at + 4 + i * 6;
    if (glyph >= table.getUint16(range) && glyph <= table.getUint16(range + 2)) return table.getUint16(range + 4);
  }
  return 0;
}

const valueBytes = (format: number) => 2 * format.toString(2).replaceAll("0", "").length;

/** The first glyph's x advance change in a value record of this format. */
function advanceChange(table: DataView, at: number, format: number): number {
  const X_ADVANCE = 4;
  return format & X_ADVANCE ? table.getInt16(at + valueBytes(format & (X_ADVANCE - 1))) : 0;
}

/** GPOS pair adjustment (formats 1 and 2); null when the subtable has no entry for the pair. */
function pairAdjustment(table: DataView, at: number, left: number, right: number): number | null {
  const covered = coverageIndex(table, at + table.getUint16(at + 2), left);
  if (covered < 0) return null;
  const first = table.getUint16(at + 4);
  const second = table.getUint16(at + 6);
  const record = valueBytes(first) + valueBytes(second);
  if (table.getUint16(at) === 1) {
    const set = at + table.getUint16(at + 10 + covered * 2);
    for (let i = 0; i < table.getUint16(set); i++) {
      const pair = set + 2 + i * (2 + record);
      if (table.getUint16(pair) === right) return advanceChange(table, pair + 2, first);
    }
    return null;
  }
  const leftClass = glyphClass(table, at + table.getUint16(at + 8), left);
  const rightClass = glyphClass(table, at + table.getUint16(at + 10), right);
  const columns = table.getUint16(at + 14);
  return advanceChange(table, at + 16 + (leftClass * columns + rightClass) * record, first);
}
