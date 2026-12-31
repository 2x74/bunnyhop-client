// The medal cards' art (v0.1.2): Root Cellar, Vault and Diamond behind the card, Sterling, Vault and Diamond round it.
// Drawn by code as SVG, once, from fixed seeds: the page hangs them on the card's own classes (ui/card-metals.ts) and the
// share pictures place the same drawing (apps/api og/cards.ts), so both always match. No DOM, no downloads.
// Scenes are in the card's own units (870 x 542: the content box of the 888 x 560 card). What must stay readable: the name
// runs along y 80..180 from the left, the panels cover y 190..440 at half black. So the picture lives at the top right and
// between the panels, and the left stays quiet.

type P2 = readonly [number, number];
export const ART_W = 870, ART_H = 542;

const n1 = (v: number): string => String(Math.round(v * 10) / 10);
const pts = (p: readonly P2[]): string => p.map(([x, y]) => `${n1(x)} ${n1(y)}`).join(" ");
const poly = (p: readonly P2[], fill: string, more = ""): string => `<polygon points='${pts(p)}' fill='${fill}'${more}/>`;
function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const lin = (id: string, x1: number, y1: number, x2: number, y2: number, stops: readonly (readonly [number, string, number?])[]): string =>
  `<linearGradient id='${id}' x1='${x1}' y1='${y1}' x2='${x2}' y2='${y2}'>${stops.map(([o, c, a]) => `<stop offset='${o}' stop-color='${c}'${a === undefined ? "" : ` stop-opacity='${a}'`}/>`).join("")}</linearGradient>`;
const rad = (id: string, cx: number, cy: number, r: number, stops: readonly (readonly [number, string, number?])[]): string =>
  `<radialGradient id='${id}' gradientUnits='userSpaceOnUse' cx='${cx}' cy='${cy}' r='${r}'>${stops.map(([o, c, a]) => `<stop offset='${o}' stop-color='${c}'${a === undefined ? "" : ` stop-opacity='${a}'`}/>`).join("")}</radialGradient>`;
const svg = (w: number, h: number, body: string, slice = true): string =>
  `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'${slice ? " preserveAspectRatio='xMidYMid slice'" : " preserveAspectRatio='none'"}>${body}</svg>`;

// ------------------------------------------------------------------------------------------------ Root Cellar

/** A carrot standing crown up at (x, y), `len` long, leaning `a` degrees: its tip is down in the sand. */
function carrot(x: number, y: number, len: number, a: number, r: () => number): string {
  const w = len * (0.17 + r() * 0.035), bend = (r() - 0.5) * w * 0.7;
  let s = `<g transform='translate(${n1(x)} ${n1(y)}) rotate(${n1(a)})'>`;
  // Cut stalks.
  for (const [dx, h, lean] of [[-0.34, 0.2, -0.16], [0.05, 0.3, 0.02], [0.38, 0.18, 0.16]] as const)
    s += `<path d='M${n1(dx * w)} 2L${n1((dx + lean * 1.4) * w)} ${n1(-h * len * (0.8 + r() * 0.5))}' stroke='${r() < 0.5 ? "#7f9a45" : "#5f7d35"}' stroke-width='${n1(w * 0.3)}' stroke-linecap='round'/>`;
  s += `<path d='M${n1(-w)} ${n1(w * 0.5)}C${n1(-w)} ${n1(-w * 0.35)} ${n1(-w * 0.5)} ${n1(-w * 0.42)} 0 ${n1(-w * 0.3)}C${n1(w * 0.5)} ${n1(-w * 0.42)} ${n1(w)} ${n1(-w * 0.35)} ${n1(w)} ${n1(w * 0.5)}C${n1(w * 0.95)} ${n1(len * 0.45)} ${n1(w * 0.42 + bend)} ${n1(len * 0.8)} ${n1(bend)} ${n1(len)}C${n1(-w * 0.42 + bend)} ${n1(len * 0.8)} ${n1(-w * 0.95)} ${n1(len * 0.45)} ${n1(-w)} ${n1(w * 0.5)}z' fill='url(#c${1 + Math.floor(r() * 3)})'/>`;
  // Growth rings, short, from either side.
  for (let i = 0; i < 4; i++) {
    const t = 0.16 + i * 0.13 + r() * 0.05, side = i % 2 ? 1 : -1, ww = w * (1 - t * 0.62);
    s += `<path d='M${n1(side * ww * 0.93)} ${n1(t * len)}q${n1(-side * ww * 0.35)} ${n1(w * 0.12)} ${n1(-side * ww * (0.6 + r() * 0.4))} ${n1(w * 0.05)}' stroke='#8a3608' stroke-opacity='0.55' stroke-width='1.3' fill='none' stroke-linecap='round'/>`;
  }
  return `${s}</g>`;
}

/** A crate of sand on a shelf (its floor at y), carrots packed upright in it. */
function crate(x: number, y: number, w: number, h: number, n: number, r: () => number): string {
  let s = `<rect x='${x}' y='${y - h - 10}' width='${w}' height='${h}' fill='#1d1009'/>`;
  const step = (w - 26) / (n - 1);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => (a % 2) - (b % 2));
  for (const i of order) {
    const back = i % 2 === 0;
    s += carrot(x + 13 + i * step + (r() - 0.5) * 5, y - h - (back ? 27 : 15) - r() * 7, 58 + r() * 12, (r() - 0.5) * 20, r);
  }
  // Sand, heaped, with its grain.
  const top = y - h + 3;
  s += `<path d='M${x + 3} ${top + 8}C${n1(x + w * 0.16)} ${top - 5} ${n1(x + w * 0.3)} ${top + 1} ${n1(x + w * 0.44)} ${top - 4}S${n1(x + w * 0.72)} ${top - 6} ${n1(x + w * 0.84)} ${top}S${x + w - 6} ${top + 4} ${x + w - 3} ${top + 8}V${y - 4}H${x + 3}z' fill='url(#sand)'/>`;
  let g = "";
  for (let i = 0; i < w / 3; i++) g += `M${n1(x + 8 + r() * (w - 16))} ${n1(top + 3 + r() * 10)}h1.4`;
  s += `<path d='${g}' stroke='#6d5231' stroke-width='1.3' stroke-opacity='0.75'/>`;
  // Two boards in front, nailed at the ends.
  const bh = (h - 12) / 2;
  for (let k = 0; k < 2; k++) {
    const by = y - h + 11 + k * (bh + 1.5);
    s += `<rect x='${x}' y='${n1(by)}' width='${w}' height='${n1(bh)}' rx='1.5' fill='url(#board${k})'/><path d='M${x + 2} ${n1(by + 0.8)}h${w - 4}' stroke='#e2ab6b' stroke-opacity='0.55' stroke-width='1.2'/>`;
    s += `<path d='M${n1(x + w * 0.08)} ${n1(by + bh * 0.55)}q${n1(w * 0.2)} ${n1((r() - 0.5) * 6)} ${n1(w * 0.42)} 0t${n1(w * 0.4)} ${n1((r() - 0.5) * 3)}' stroke='#3b2010' stroke-opacity='0.5' stroke-width='1' fill='none'/>`;
    for (const nx of [x + 6, x + w - 6]) s += `<circle cx='${nx}' cy='${n1(by + bh / 2)}' r='1.7' fill='#2a1a10'/><circle cx='${n1(nx - 0.5)}' cy='${n1(by + bh / 2 - 0.6)}' r='0.7' fill='#c9a477'/>`;
  }
  return s;
}

/** A shelf: a thick plank, lit from above, and its shadow on the wall. */
function shelf(y: number, r: () => number): string {
  let s = `<rect x='0' y='${y + 14}' width='${ART_W}' height='34' fill='url(#under)'/><rect x='0' y='${y}' width='${ART_W}' height='15' fill='url(#plank)'/><rect x='0' y='${y}' width='${ART_W}' height='2.6' fill='#d49a5c' fill-opacity='0.8'/>`;
  let g = "";
  for (let i = 0; i < 16; i++) { const x = r() * ART_W; g += `M${n1(x)} ${n1(y + 5 + r() * 8)}q${n1(20 + r() * 30)} ${n1((r() - 0.5) * 3)} ${n1(50 + r() * 80)} 0`; }
  return `${s}<path d='${g}' stroke='#2b170b' stroke-opacity='0.55' stroke-width='1.1' fill='none'/>`;
}

export function cellarArt(): string {
  // The lamp hangs between the name and the level.
  const r = rng(4711), LX = 612;
  let s = "<defs>";
  s += lin("wall", 0, 0, 0, 1, [[0, "#3b2c20"], [1, "#1c130d"]]);
  s += lin("c1", 0, 0, 1, 0, [[0, "#ffb056"], [0.38, "#f5872a"], [1, "#a8440e"]]) + lin("c2", 0, 0, 1, 0, [[0, "#ffa246"], [0.4, "#e97420"], [1, "#96390a"]]) + lin("c3", 0, 0, 1, 0, [[0, "#ffbd6a"], [0.42, "#f29436"], [1, "#b3520f"]]);
  s += lin("sand", 0, 0, 0, 1, [[0, "#d9b27a"], [0.35, "#a98250"], [1, "#6d5231"]]);
  s += lin("plank", 0, 0, 0, 1, [[0, "#8f5c32"], [1, "#432614"]]) + lin("board0", 0, 0, 0, 1, [[0, "#a06a3a"], [1, "#6d4322"]]) + lin("board1", 0, 0, 0, 1, [[0, "#8a5a30"], [1, "#55331a"]]);
  s += lin("under", 0, 0, 0, 1, [[0, "#080402", 0.7], [1, "#080402", 0]]);
  s += rad("glow", LX, 62, 320, [[0, "#ffdf9a", 0.95], [0.1, "#ffc466", 0.55], [0.4, "#ff9d3c", 0.2], [1, "#ff8a2a", 0]]);
  s += rad("dim", LX + 20, 96, 660, [[0, "#0b0603", 0], [0.24, "#0b0603", 0.06], [0.5, "#0b0603", 0.56], [0.8, "#0b0603", 0.8], [1, "#0b0603", 0.88]]);
  s += lin("shade", 0, 0, 1, 0, [[0, "#22402f"], [0.35, "#5f9275"], [0.6, "#3a6a50"], [1, "#16291f"]]);
  s += "</defs>";
  s += `<rect width='${ART_W}' height='${ART_H}' fill='url(#wall)'/>`;
  // The wall: field stones, no two alike.
  const tones = ["#57432f", "#4c3a2a", "#614a33", "#44342a", "#53423a", "#6a5138"];
  for (let y = -10, row = 0; y < ART_H; y += 35, row++)
    for (let x = -30 - r() * 40; x < ART_W; ) {
      const w = 44 + r() * 46, h = 30 + r() * 4, j = () => (r() - 0.5) * 7;
      const a: P2[] = [[x + 5 + j(), y + 2 + j() / 2], [x + w * 0.5, y + j() / 2], [x + w - 6 + j(), y + 2 + j() / 2], [x + w - 1, y + h * 0.5 + j()], [x + w - 7 + j(), y + h - 1], [x + w * 0.45, y + h + j() / 3], [x + 6 + j(), y + h - 2], [x + 1, y + h * 0.5 + j()]];
      s += poly(a, tones[Math.floor(r() * tones.length)], " stroke='#1a110b' stroke-width='2.4' stroke-linejoin='round'");
      s += `<path d='M${n1(a[0][0] + 3)} ${n1(a[0][1] + 3)}L${n1(a[1][0])} ${n1(a[1][1] + 3)}L${n1(a[2][0] - 3)} ${n1(a[2][1] + 3)}' stroke='#d9b48a' stroke-opacity='0.2' stroke-width='1.6' fill='none'/>`;
      x += w + 1;
    }
  // Three shelves of crates; the top one is the one the lamp hangs over.
  for (const [y, list] of [[184, [[330, 122, 5], [462, 190, 9], [664, 196, 9]]], [340, [[20, 196, 9], [228, 188, 8], [430, 196, 9], [640, 206, 9]]], [505, [[14, 180, 8], [208, 200, 9], [424, 206, 9], [646, 204, 9]]]] as const) {
    for (const [x, w, n] of list) s += crate(x, y, w, 40, n, r);
    s += shelf(y, r);
  }
  // One lamp: a cord, an enamel shade, a bulb.
  s += `<rect width='${ART_W}' height='${ART_H}' fill='url(#dim)'/><circle cx='${LX}' cy='62' r='320' fill='url(#glow)'/>`;
  s += `<g transform='translate(${LX - 690} 0)'><path d='M690 -4V22' stroke='#120b07' stroke-width='3'/><path d='M681 20h18l3 9h-24z' fill='#8d6b34'/><path d='M676 28h28c4 11 20 17 26 27h-80c6-10 22-16 26-27z' fill='url(#shade)'/><path d='M650 55h80v3.6h-80z' fill='#dff0df' fill-opacity='0.85'/><ellipse cx='690' cy='61' rx='12.5' ry='11' fill='#fff6dc'/><ellipse cx='690' cy='59' rx='30' ry='4' fill='#ffe9b0' fill-opacity='0.9'/></g>`;
  return svg(ART_W, ART_H, s);
}

// ------------------------------------------------------------------------------------------------ Vault

/** A cast gold carrot lying on its side (tip to the right, or `flip`), `L` long, its middle line at y. */
function goldCarrot(x: number, y: number, L: number, flip: boolean, tone: number): string {
  const h = L * 0.135;
  return `<g transform='translate(${n1(x)} ${n1(y)})${flip ? ` scale(-1 1) translate(${n1(-L)} 0)` : ""}'><path d='M${n1(L * 0.13)} ${n1(-h * 0.2)}L1 ${n1(-h * 0.75)}M${n1(L * 0.13)} 0L0 ${n1(h * 0.02)}M${n1(L * 0.13)} ${n1(h * 0.2)}L2 ${n1(h * 0.7)}' stroke='#c98a1c' stroke-width='${n1(h * 0.34)}' stroke-linecap='round'/><path d='M${n1(L * 0.11)} 0C${n1(L * 0.1)} ${n1(-h * 0.95)} ${n1(L * 0.2)} ${n1(-h * 1.05)} ${n1(L * 0.32)} ${n1(-h * 0.95)}C${n1(L * 0.6)} ${n1(-h * 0.8)} ${n1(L * 0.86)} ${n1(-h * 0.35)} ${L} 0C${n1(L * 0.86)} ${n1(h * 0.35)} ${n1(L * 0.6)} ${n1(h * 0.8)} ${n1(L * 0.32)} ${n1(h * 0.95)}C${n1(L * 0.2)} ${n1(h * 1.05)} ${n1(L * 0.1)} ${n1(h * 0.95)} ${n1(L * 0.11)} 0z' fill='url(#g${tone})'/><path d='M${n1(L * 0.19)} ${n1(-h * 0.55)}C${n1(L * 0.4)} ${n1(-h * 0.68)} ${n1(L * 0.62)} ${n1(-h * 0.42)} ${n1(L * 0.8)} ${n1(-h * 0.2)}' stroke='#fffbe0' stroke-opacity='0.9' stroke-width='${n1(h * 0.17)}' stroke-linecap='round' fill='none'/><path d='M${n1(L * 0.3)} ${n1(-h * 0.9)}q3 ${n1(h * 0.5)} 0 ${n1(h * 0.95)}M${n1(L * 0.46)} ${n1(h * 0.82)}q3 ${n1(-h * 0.4)} 0 ${n1(-h * 0.8)}M${n1(L * 0.6)} ${n1(-h * 0.72)}q2 ${n1(h * 0.3)} 0 ${n1(h * 0.62)}' stroke='#7a4506' stroke-opacity='0.7' stroke-width='1.5' stroke-linecap='round' fill='none'/></g>`;
}
/** A domed bolt head, lit from the top left. */
const bolt = (x: number, y: number, r: number): string => `<circle cx='${n1(x)}' cy='${n1(y + r * 0.25)}' r='${n1(r * 1.12)}' fill='#0a0d12' fill-opacity='0.75'/><circle cx='${n1(x)}' cy='${n1(y)}' r='${n1(r)}' fill='url(#bolt)'/>`;
const BOLT = `<radialGradient id='bolt' cx='0.36' cy='0.3' r='0.75'><stop offset='0' stop-color='#f3f7fb'/><stop offset='0.4' stop-color='#a4afbd'/><stop offset='1' stop-color='#414b59'/></radialGradient>`;

export function vaultArt(): string {
  const r = rng(90210), cx = 596, cy = 186, R = 148;
  let s = "<defs>" + BOLT;
  s += lin("wall", 0, 0, 1, 1, [[0, "#2c3542"], [0.5, "#3a4554"], [1, "#171d26"]]);
  s += lin("ring1", 0, 0, 1, 1, [[0, "#eef3f8"], [0.22, "#8f9bab"], [0.42, "#d6dee7"], [0.6, "#5a6675"], [0.8, "#aab5c2"], [1, "#3a4451"]]);
  s += lin("ring2", 1, 1, 0, 0, [[0, "#dfe6ee"], [0.25, "#6d7988"], [0.55, "#aeb9c6"], [1, "#2e3743"]]);
  s += lin("ring3", 0, 0, 1, 1, [[0, "#3a4452"], [0.5, "#8b97a6"], [1, "#e6ecf2"]]);
  s += rad("room", cx, cy + 60, 230, [[0, "#ffcf6a"], [0.35, "#b87416"], [0.75, "#4a2a08"], [1, "#1b0e04"]]);
  s += lin("g0", 0, 0, 0, 1, [[0, "#ffe89a"], [0.4, "#f5b52a"], [1, "#8f5508"]]) + lin("g1", 0, 0, 0, 1, [[0, "#ffdf80"], [0.42, "#e9a11e"], [1, "#7c4706"]]) + lin("g2", 0, 0, 0, 1, [[0, "#fff1b4"], [0.4, "#ffc643"], [1, "#a0620c"]]);
  s += rad("spill", cx, cy, 420, [[0, "#ffc65a", 0.5], [0.36, "#ffb03a", 0.26], [1, "#ff9a1a", 0]]);
  s += lin("edge", 0, 0, 0, 1, [[0, "#e9eff5"], [0.18, "#8793a2"], [0.45, "#c3ccd7"], [0.7, "#5b6675"], [1, "#2c3540"]]);
  s += lin("face", 0, 0, 1, 0, [[0, "#c9d2dc"], [0.4, "#7b8796"], [1, "#4a5562"]]);
  s += lin("pin", 0, 0, 0, 1, [[0, "#ffffff"], [0.35, "#b4bfcb"], [1, "#4b5664"]]);
  s += lin("low", 0, 0, 0, 1, [[0, "#0a0a0c", 0], [0.09, "#0a0a0c", 0.5], [0.6, "#0a0a0c", 0.5], [0.8, "#0a0a0c", 0.1]]);
  s += `<radialGradient id='level'><stop offset='0' stop-color='#0a0e14' stop-opacity='0.8'/><stop offset='0.55' stop-color='#0a0e14' stop-opacity='0.5'/><stop offset='1' stop-color='#0a0e14' stop-opacity='0'/></radialGradient>`;
  s += lin("quiet", 0, 0, 1, 0, [[0, "#0a0e14", 0.62], [0.42, "#0a0e14", 0.34], [0.62, "#0a0e14", 0]]);
  s += `<clipPath id='hole'><circle cx='${cx}' cy='${cy}' r='${R}'/></clipPath></defs>`;
  // The wall: riveted plates, brushed.
  s += `<rect width='${ART_W}' height='${ART_H}' fill='url(#wall)'/>`;
  let brush = "";
  for (let i = 0; i < 150; i++) brush += `M${n1(r() * ART_W - 60)} ${n1(r() * ART_H)}h${n1(60 + r() * 190)}`;
  s += `<path d='${brush}' stroke='#dfe8f2' stroke-opacity='0.055' stroke-width='1'/>`;
  for (const x of [148, 392]) s += `<path d='M${x} 0V${ART_H}' stroke='#0c1118' stroke-width='3'/><path d='M${x + 2.4} 0V${ART_H}' stroke='#a9b6c5' stroke-opacity='0.35' stroke-width='1.2'/>`;
  for (const y of [262, 470]) s += `<path d='M0 ${y}H${ART_W}' stroke='#0c1118' stroke-width='3'/><path d='M0 ${y + 2.4}H${ART_W}' stroke='#a9b6c5' stroke-opacity='0.35' stroke-width='1.2'/>`;
  for (const x of [134, 162, 378, 406]) for (let y = 18; y < ART_H; y += 38) s += bolt(x, y, 4.2);
  s += `<rect width='${ART_W}' height='${ART_H}' fill='url(#spill)'/>`;
  // The doorway: a stepped collar round the round hole.
  s += `<circle cx='${cx + 4}' cy='${cy + 8}' r='${R + 47}' fill='#05080c' fill-opacity='0.5'/><circle cx='${cx}' cy='${cy}' r='${R + 43}' fill='url(#ring1)'/><circle cx='${cx}' cy='${cy}' r='${R + 40}' fill='#5d6877'/><circle cx='${cx}' cy='${cy}' r='${R + 40}' fill='url(#wall)' fill-opacity='0.55'/>`;
  for (let i = 0; i < 20; i++) { const a = ((i + 0.5) / 20) * Math.PI * 2; s += bolt(cx + Math.cos(a) * (R + 30), cy + Math.sin(a) * (R + 30), 5.6); }
  s += `<circle cx='${cx}' cy='${cy}' r='${R + 20}' fill='url(#ring2)'/><circle cx='${cx}' cy='${cy}' r='${R + 13}' fill='url(#ring1)'/><circle cx='${cx}' cy='${cy}' r='${R + 6}' fill='url(#ring3)'/><circle cx='${cx}' cy='${cy}' r='${R}' fill='url(#room)'/>`;
  // What is in it: gold carrots, stacked like bars, heads and tails.
  s += "<g clip-path='url(#hole)'>";
  const L = 88, dy = 20.5;
  for (let row = 11; row >= 0; row--) {
    const y = cy + R + 4 - row * dy, half = row < 5 ? 3 : row < 8 ? 2.5 - (row - 5) * 0.5 : 1.5 - (row - 8) * 0.5;
    if (half <= 0) continue;
    const count = Math.round(half * 2) + (row < 5 ? row % 2 : 0), off = -(count * (L * 0.8)) / 2;
    s += `<rect x='${n1(cx + off + 4)}' y='${n1(y + 4)}' width='${n1(count * L * 0.8 + 6)}' height='11' fill='#2a1503' fill-opacity='0.75'/>`;
    for (let i = 0; i < count; i++) s += goldCarrot(cx + off + i * L * 0.8 - (row % 2 ? 9 : 0), y, L, row % 2 === 1, Math.floor(r() * 3));
  }
  s += `<circle cx='${cx}' cy='${cy}' r='${R}' fill='none' stroke='#160a02' stroke-opacity='0.55' stroke-width='16'/></g>`;
  // The door, swung open to the right: its thick edge with the bolts drawn back, the plate turned away.
  const dx = 796, rx = 30, ry = R + 14;
  s += `<path d='M${dx} ${cy - ry}h58v${2 * ry}h-58z' fill='url(#edge)'/><ellipse cx='${dx + 58}' cy='${cy}' rx='${rx}' ry='${ry}' fill='#3a4451'/><path d='M${dx} ${cy - ry}h58v${2 * ry}h-58a${rx} ${ry} 0 0 0 0 ${-2 * ry}z' fill='url(#edge)'/><ellipse cx='${dx}' cy='${cy}' rx='${rx}' ry='${ry}' fill='url(#face)' stroke='#eef3f8' stroke-opacity='0.8' stroke-width='1.6'/><ellipse cx='${dx - 1}' cy='${cy}' rx='${rx * 0.76}' ry='${ry * 0.82}' fill='#2a323d'/><ellipse cx='${dx - 2}' cy='${cy}' rx='${rx * 0.7}' ry='${ry * 0.78}' fill='url(#face)'/><ellipse cx='${dx - 4}' cy='${cy}' rx='${rx * 0.34}' ry='${ry * 0.34}' fill='none' stroke='#e9c25a' stroke-width='5'/><path d='M${dx - 4} ${cy - 54}V${cy + 54}M${dx - 13} ${cy - 24}L${dx + 5} ${cy + 24}M${dx + 5} ${cy - 24}L${dx - 13} ${cy + 24}' stroke='#d9a93a' stroke-width='3.4'/>`;
  for (let i = 0; i < 7; i++) {
    const a = -1.15 + (i / 6) * 2.3, y = cy + Math.sin(a) * ry * 0.99, x = dx + 18 + Math.cos(a) * rx * 0.5;
    s += `<rect x='${n1(x)}' y='${n1(y - 7)}' width='26' height='14' rx='4' fill='#0c1118' fill-opacity='0.6'/><rect x='${n1(x + 1)}' y='${n1(y - 7.5)}' width='24' height='12.5' rx='3.4' fill='url(#pin)'/>`;
  }
  // (A shadow where the level stands.)
  // Under the panels it goes dark, or the gaps between them would shine like bars.
  s += `<rect y='178' width='${ART_W}' height='${ART_H - 178}' fill='url(#low)'/>`;
  s += `<ellipse cx='782' cy='44' rx='120' ry='62' fill='url(#level)'/><rect width='${ART_W}' height='${ART_H}' fill='url(#quiet)'/>`;
  return svg(ART_W, ART_H, s);
}

// ------------------------------------------------------------------------------------------------ Diamond

interface Facet { p: P2[]; b: number; g: number; c: P2 }
export const DIAMOND_GROUPS = 6;
/** Which way each group of facets faces: it lights as the card turns that way (-1..1 across and down). */
export const DIAMOND_AIM: readonly P2[] = Array.from({ length: DIAMOND_GROUPS }, (_, i) => [Math.cos((i / DIAMOND_GROUPS) * Math.PI * 2 + 0.4), Math.sin((i / DIAMOND_GROUPS) * Math.PI * 2 + 0.4)] as const);

/** One round brilliant, seen from above and so large that the card lies inside it: table, stars, kites, girdle, and the
 *  long facets beyond. Eightfold like the real cut; the light on it is not. */
function facets(): Facet[] {
  const r = rng(577), C: P2 = [618, 158], out: Facet[] = [];
  const at = (rr: number, k: number): P2 => { const a = (k * Math.PI) / 8 + 0.12; return [C[0] + Math.cos(a) * rr, C[1] + Math.sin(a) * rr]; };
  const add = (p: P2[], bias: number): void => {
    const c: P2 = [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length];
    const a = Math.atan2(c[1] - C[1], c[0] - C[0]);
    const v = r();
    out.push({ p, c, b: Math.max(0, Math.min(1, 0.46 + 0.26 * Math.cos(a + 2.2) + (v - 0.5) * 0.66 + bias)), g: Math.floor(r() * DIAMOND_GROUPS) });
  };
  const T = 122, S = 176, G = 318;
  for (let i = 0; i < 16; i++) {
    const even = i % 2 === 0;
    // Inside the table: the arrows, light and dark by turns, and the split triangles between.
    add([C, at(56, i), at(56, i + 1)], even ? 0.3 : -0.16);
    add([at(56, i), at(56, i + 1), at(even ? T * 0.93 : T, i + 1)], even ? -0.24 : 0.16);
    add([at(56, i), at(even ? T : T * 0.93, i), at(even ? T * 0.93 : T, i + 1)], even ? 0.12 : -0.1);
    if (even) {
      // A star, a kite cut down its middle, and the two halves above the girdle.
      add([at(T, i), at(S, i + 1), at(T, i + 2)], 0.2);
      add([at(T, i), at(S, i + 1), at(G, i)], -0.08);
      add([at(T, i), at(S, i - 1), at(G, i)], 0.1);
      add([at(S, i + 1), at(G, i), at(G, i + 1)], -0.02);
      add([at(S, i + 1), at(G, i + 2), at(G, i + 1)], 0.08);
    }
    // Beyond the girdle: long ones, to the edges of the card and past them.
    add([at(G, i), at(G, i + 1), at(480, i + 0.5)], -0.04);
    add([at(G, i), at(480, i - 0.5), at(480, i + 0.5)], 0.06);
    add([at(480, i - 0.5), at(480, i + 0.5), at(1000, i)], -0.06);
    add([at(480, i + 0.5), at(1000, i), at(1000, i + 1)], 0);
  }
  return out;
}
const RAMP: readonly [number, number, number][] = [[6, 18, 48], [13, 44, 104], [28, 88, 176], [70, 160, 236], [150, 222, 255], [236, 251, 255]];
function ice(b: number): string {
  const x = Math.max(0, Math.min(0.999, b)) * (RAMP.length - 1), i = Math.floor(x), f = x - i;
  return `#${[0, 1, 2].map((k) => Math.round(RAMP[i][k] + (RAMP[i + 1][k] - RAMP[i][k]) * f).toString(16).padStart(2, "0")).join("")}`;
}
/** The left stays deep blue behind the name. */
const quiet = (x: number): number => Math.max(0, Math.min(1, (x - 180) / 340));
const onCard = (p: readonly P2[]): boolean => Math.max(...p.map((q) => q[0])) > 0 && Math.min(...p.map((q) => q[0])) < ART_W && Math.max(...p.map((q) => q[1])) > 0 && Math.min(...p.map((q) => q[1])) < ART_H;
let cut: Facet[] | null = null;
const stone = (): Facet[] => (cut ??= facets().filter((f) => onCard(f.p)));

export function diamondArt(): string {
  let s = `<defs>${lin("hush", 0, 0, 1, 0, [[0, "#050d22", 0.6], [0.4, "#050d22", 0.34], [0.62, "#050d22", 0]])}${lin("foot", 0, 0, 0, 1, [[0.35, "#050d22", 0], [1, "#050d22", 0.6]])}</defs><rect width='${ART_W}' height='${ART_H}' fill='#0b2350'/>`;
  for (const [i, f] of stone().entries()) {
    const b = f.b * (0.42 + 0.58 * quiet(f.c[0]));
    // Each facet shades across itself: it mirrors a piece of the room, not one colour.
    s += `<linearGradient id='f${i}' x1='${i % 3 ? 0 : 1}' y1='0' x2='${i % 3 ? 1 : 0}' y2='1'><stop offset='0' stop-color='${ice(b + 0.1)}'/><stop offset='1' stop-color='${ice(b - 0.12)}'/></linearGradient>`;
    s += poly(f.p, `url(#f${i})`, " stroke='#dff6ff' stroke-opacity='0.34' stroke-width='0.9' stroke-linejoin='round'");
  }
  return svg(ART_W, ART_H, `${s}<rect width='${ART_W}' height='${ART_H}' fill='url(#hush)'/><rect width='${ART_W}' height='${ART_H}' fill='url(#foot)'/>`);
}

const FIRE = ["#ff8fd0", "#8ff3ff", "#b48aff", "#ffc3e6"];
/** The facets of one group, lit: white light, a sliver of fire along one edge, a star where the corner catches it. */
export function diamondLight(group: number): string {
  let s = "";
  const lit = stone().filter((f) => f.g === group);
  for (const [i, f] of lit.entries()) {
    // (The great facets out at the card's edges only warm a little: the fire is in the stone's middle.)
    const d = Math.hypot(f.c[0] - 618, f.c[1] - 158), far = d > 178;
    const q = quiet(f.c[0]) * (d > 330 ? 0.4 : far ? 0.75 : 1), a = 0.14 + 0.64 * q;
    const lo = group * 100 + i;
    s += `<linearGradient id='l${lo}' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${far ? "#86d2ff" : "#ffffff"}' stop-opacity='${Math.round(a * 100) / 100}'/><stop offset='1' stop-color='${far ? "#2f8cf2" : "#9fe4ff"}' stop-opacity='${Math.round(a * 45) / 100}'/></linearGradient>` + poly(f.p, `url(#l${lo})`);
    if (!far && q > 0.35) {
      const [A, B, D] = f.p, t = 0.1;
      const m = (u: P2, v: P2, k: number): P2 => [u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k];
      s += poly([A, B, m(B, D, t), m(A, D, t)], FIRE[(i + group) % FIRE.length], ` fill-opacity='${Math.round(q * 62) / 100}'`);
    }
  }
  const star = lit.filter((f) => quiet(f.c[0]) > 0.6 && f.c[1] < 200 && f.c[1] > 10)[group % 2];
  if (star) {
    const [x, y] = star.p[1], k = 15 + (group % 3) * 7;
    if (x > 20 && x < ART_W - 20 && y > 14) s += `<path d='M${n1(x)} ${n1(y - k)}Q${n1(x + 1.4)} ${n1(y - 1.4)} ${n1(x + k)} ${n1(y)}Q${n1(x + 1.4)} ${n1(y + 1.4)} ${n1(x)} ${n1(y + k)}Q${n1(x - 1.4)} ${n1(y + 1.4)} ${n1(x - k)} ${n1(y)}Q${n1(x - 1.4)} ${n1(y - 1.4)} ${n1(x)} ${n1(y - k)}z' fill='#ffffff'/>`;
  }
  return svg(ART_W, ART_H, s);
}

/** The backgrounds that are drawings, by cosmetic id. */
export const BG_ART: Readonly<Record<string, () => string>> = { "bg-cellar": cellarArt, "bg-vault": vaultArt, "bg-diamond": diamondArt };

// ------------------------------------------------------------------------------------------------ Frames
// A frame is a strip as wide as the band (drawn ten times its size, 90 across), repeated along the top; turned for the
// other three sides, so the light stays at the top left on all of them.

export type Side = "t" | "r" | "b" | "l";
/** Turns a strip drawn for the top (len x 90, its outer edge up) to its side. */
function strip(side: Side, len: number, defs: string, body: string): string {
  const v = side === "l" || side === "r";
  const turn = side === "t" ? "" : side === "b" ? `translate(0 90) scale(1 -1)` : side === "l" ? `matrix(0 1 1 0 0 0)` : `matrix(0 1 -1 0 90 0)`;
  return svg(v ? 90 : len, v ? len : 90, `<defs>${defs}</defs><g${turn ? ` transform='${turn}'` : ""}>${body}</g>`, false);
}
/** Lit sides (top, left) and shaded ones (bottom, right). */
const lit = (s: Side): boolean => s === "t" || s === "l";

/** Sterling: a rolled silver moulding, a scroll engraved down its middle, tarnish left in the cuts. */
export const STERLING_LEN = 420;
export function sterlingStrip(side: Side): string {
  const L = STERLING_LEN, up = lit(side);
  const defs = lin("m", 0, 0, 0, 1, up
    ? [[0, "#ffffff"], [0.1, "#aeb5bf"], [0.17, "#5f6670"], [0.2, "#f7f9fb"], [0.45, "#d3d8df"], [0.78, "#a9b0ba"], [0.82, "#4d535c"], [0.88, "#e9edf1"], [1, "#878e99"]]
    : [[0, "#6d747e"], [0.1, "#b9c0c9"], [0.17, "#4b515a"], [0.2, "#c0c6ce"], [0.5, "#dfe3e8"], [0.78, "#f4f6f8"], [0.82, "#5a606a"], [0.88, "#cfd5dc"], [1, "#f7f9fb"]]);
  // A stem that swings from edge to edge and winds into a curl on each side of every swing, a leaf in each hollow: as on
  // the silver guns, but few and long, since the whole band is nine points high.
  const curl = (x: number, f: 1 | -1): string => {
    const y = (v: number) => n1(51 + f * v);
    return `<path d='M${x - 105} ${y(0)}C${x - 82} ${y(24)} ${x - 44} ${y(24)} ${x - 14} ${y(2)}C${x + 14} ${y(-20)} ${x + 58} ${y(-25)} ${x + 78} ${y(-6)}C${x + 92} ${y(9)} ${x + 72} ${y(24)} ${x + 52} ${y(17)}C${x + 40} ${y(12)} ${x + 44} ${y(0)} ${x + 57} ${y(1)}' fill='none' stroke-width='7.5'/><path d='M${x - 62} ${y(8)}C${x - 54} ${y(-12)} ${x - 34} ${y(-24)} ${x - 8} ${y(-23)}C${x - 16} ${y(-10)} ${x - 36} ${y(2)} ${x - 62} ${y(8)}zM${x + 4} ${y(20)}C${x + 12} ${y(8)} ${x + 24} ${y(3)} ${x + 36} ${y(4)}C${x + 32} ${y(14)} ${x + 20} ${y(21)} ${x + 4} ${y(20)}z' stroke='none'/>`;
  };
  const cuts = curl(105, 1) + curl(315, -1);
  return strip(side, L, defs, `<rect width='${L}' height='90' fill='url(#m)'/><g transform='translate(0 3)' stroke='#ffffff' fill='#ffffff' stroke-opacity='0.85' fill-opacity='0.85' stroke-linecap='round'>${cuts}</g><g stroke='#2f2a27' fill='#2f2a27' stroke-linecap='round'>${cuts}</g>`);
}

/** Vault: rolled steel plate with a rounded outer edge, a dark gutter and a gold line inside; a bolt to every length. */
export const VAULT_LEN = 620;
export function vaultStrip(side: Side): string {
  const L = VAULT_LEN, up = lit(side);
  const defs = lin("m", 0, 0, 0, 1, up
    ? [[0, "#f1f5f9"], [0.12, "#9aa6b5"], [0.3, "#66727f"], [0.62, "#434d5a"], [0.76, "#222a34"], [1, "#0e1218"]]
    : [[0, "#1c222b"], [0.12, "#3a4350"], [0.35, "#4d5866"], [0.62, "#7e8b9a"], [0.78, "#8d99a8"], [0.84, "#1a2029"], [1, "#0e1218"]]) + BOLT;
  return strip(side, L, defs, `<rect width='${L}' height='90' fill='url(#m)'/><path d='M${L - 3} 8V68' stroke='#0c1118' stroke-width='5'/><path d='M${L + 1} 8V68M2 8V68' stroke='#c3ccd7' stroke-opacity='0.5' stroke-width='3'/>${bolt(L * 0.25, 38, 24)}${bolt(L * 0.75, 38, 24)}`);
}
/** The gusset at a square corner (its outer corner at 0 0, `size` 100 = the plate's reach): bolted over both strips. */
export function vaultCorner(): string {
  const body = `<defs>${BOLT}${lin("p", 0, 0, 1, 1, [[0, "#d7dee7"], [0.3, "#8c98a7"], [0.55, "#5a6573"], [1, "#39434f"]])}</defs><path d='M0 0H100V13C100 17 97 19 93 19H46C34 21 21 34 19 46V93C19 97 17 100 13 100H0z' fill='#0a0d12' fill-opacity='0.55' transform='translate(1.6 2)'/><path d='M0 0H100V13C100 17 97 19 93 19H46C34 21 21 34 19 46V93C19 97 17 100 13 100H0z' fill='url(#p)'/><path d='M1.2 100V1.2H100' fill='none' stroke='#f4f8fb' stroke-opacity='0.75' stroke-width='1.6'/><path d='M99 13C99 16.4 96.6 18 93 18H46C33 20 20 33 18 46V93C18 96.6 16.4 99 13 99' fill='none' stroke='#ffd368' stroke-opacity='0.85' stroke-width='1.4'/>`;
  return svg(100, 100, `${body}${bolt(12.5, 12.5, 6.6)}${bolt(47, 9.6, 5)}${bolt(82, 9.6, 5)}${bolt(9.6, 47, 5)}${bolt(9.6, 82, 5)}`, false);
}

/** Diamond: baguettes set edge to edge in a white channel. */
export const DIAMOND_LEN = 800;
export function diamondStrip(side: Side): string {
  const L = DIAMOND_LEN, up = lit(side), r = rng(side === "t" ? 31 : side === "r" ? 57 : side === "b" ? 83 : 109);
  const defs = lin("m", 0, 0, 0, 1, up ? [[0, "#ffffff"], [0.12, "#c6d3e2"], [0.88, "#7f93ad"], [1, "#e6f1fb"]] : [[0, "#8194ac"], [0.12, "#5b6d86"], [0.88, "#c9d8e8"], [1, "#ffffff"]]);
  let s = `<rect width='${L}' height='90' fill='url(#m)'/>`;
  const n = 4, w = L / n;
  for (let i = 0; i < n; i++) {
    const x0 = i * w + 8, x1 = (i + 1) * w - 8, y0 = 11, y1 = 79, sx = 26, sy = 22, v = () => (r() - 0.5) * 0.4;
    const a: P2 = [x0, y0], b: P2 = [x1, y0], c: P2 = [x1, y1], d: P2 = [x0, y1], A: P2 = [x0 + sx, y0 + sy], B: P2 = [x1 - sx, y0 + sy], Cc: P2 = [x1 - sx, y1 - sy], D: P2 = [x0 + sx, y1 - sy];
    const h = up ? 0.12 : -0.06;
    s += poly([a, b, B, A], ice(0.88 + h + v() * 0.3)) + poly([b, c, Cc, B], ice(0.7 + v() * 0.4)) + poly([c, d, D, Cc], ice(0.4 + v() * 0.5)) + poly([d, a, A, D], ice(0.84 + v() * 0.3));
    // The table, broken by the pavilion's step below it.
    const mx = (A[0] + B[0]) / 2 + (r() - 0.5) * 26;
    s += poly([A, [mx, A[1]], [mx - 14, D[1]], D], ice(0.66 + v())) + poly([[mx, A[1]], B, Cc, [mx - 14, D[1]]], ice(0.9 + v() * 0.4)) + `<path d='M${n1(a[0])} ${a[1]}L${n1(A[0])} ${A[1]}H${n1(B[0])}L${n1(b[0])} ${b[1]}M${n1(D[0])} ${D[1]}H${n1(Cc[0])}' fill='none' stroke='#ffffff' stroke-opacity='0.8' stroke-width='2.4'/>`;
    if (i === 1) s += poly([A, [A[0] + 26, A[1]], [A[0] + 8, D[1]], D], FIRE[Math.floor(r() * FIRE.length)], " fill-opacity='0.6'");
  }
  return strip(side, L, defs, s);
}
