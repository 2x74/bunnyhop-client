// The touch buttons' signs that ui/icons.ts lacks, drawn the same way: a 20-unit grid, strokes only, square caps, mitred joins.

const DRAW = {
  pause: "M7 4V16M13 4V16",
  minus: "M4 10H16",
  plus: "M4 10H16M10 4V16",
  bolt: "M11.2 2.6L4.6 11.4H9.4L8.6 17.4L15.4 8.6H10.6Z",
  silencer: "M2.5 8.2H6V11.8H2.5ZM6 6.6H17.5V13.4H6Z",
  burst: "M4.5 14.5V8L6 5.5L7.5 8V14.5ZM12.5 14.5V8L14 5.5L15.5 8V14.5Z",
  knife: "M3.4 17.2L8 12.8M6.4 10.6L10.2 14.6L16.8 3Z",
} as const;

export function glyph(name: keyof typeof DRAW): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", "stroke-width": name === "pause" ? "2.6" : "1.7", "stroke-linecap": "square", "stroke-linejoin": "miter", "aria-hidden": "true" })) svg.setAttribute(k, v);
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", DRAW[name]);
  svg.append(p);
  return svg;
}
