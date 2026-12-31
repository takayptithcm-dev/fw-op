import { arcOf, type CadPoint } from "../cncGeometry";
import { DASHES, LAYERS, emOf, explodeDim, hatchLines, type DimHead, type Item, type LayerId, type Sheet } from "./sheet";

const n = (v: number) => String(Math.round(v * 1000) / 1000);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function pathData(points: CadPoint[], closed: boolean, H: number): string {
  const at = (p: CadPoint) => `${n(p.x)} ${n(H - p.y)}`;
  const step = (p: CadPoint, q: CadPoint) => {
    if (!p.bulge) return `L${at(q)}`;
    const r = n(arcOf(p, q).r);
    return `A${r} ${r} 0 ${Math.abs(p.bulge) > 1 ? 1 : 0} ${p.bulge > 0 ? 0 : 1} ${at(q)}`;
  };
  let d = `M${at(points[0])}`;
  for (let i = 1; i < points.length; i++) d += step(points[i - 1], points[i]);
  if (closed) d += (points[points.length - 1].bulge ? step(points[points.length - 1], points[0]) : "") + "Z";
  return d;
}

/** Tờ bản vẽ thành SVG để xem trước, đen trắng như khi in */
export function sheetToSvg(sheet: Sheet, head: DimHead): string {
  const H = sheet.h;
  // Gộp nét cùng lớp, cùng bề rộng vào một đường để tờ nhiều nét vẫn cuộn mượt
  const strokes = new Map<string, { layer: LayerId; width: number; d: string[] }>();
  const solids: string[] = [];
  const texts: string[] = [];
  const stroke = (layer: LayerId, width: number, d: string) => {
    const key = `${layer}|${width}`;
    let g = strokes.get(key);
    if (!g) strokes.set(key, (g = { layer, width, d: [] }));
    g.d.push(d);
  };
  const put = (item: Item) => {
    switch (item.t) {
      case "path":
        stroke(item.layer, item.width ?? LAYERS[item.layer].width, pathData(item.points, item.closed, H));
        break;
      case "circle": {
        const { cx, cy, r } = item;
        stroke(
          item.layer,
          LAYERS[item.layer].width,
          `M${n(cx - r)} ${n(H - cy)}A${n(r)} ${n(r)} 0 1 0 ${n(cx + r)} ${n(H - cy)}A${n(r)} ${n(r)} 0 1 0 ${n(cx - r)} ${n(H - cy)}Z`
        );
        break;
      }
      case "solid":
        solids.push(pathData(item.points, true, H));
        break;
      case "hatch":
        for (const [a, b] of hatchLines(item)) stroke(item.layer, LAYERS[item.layer].width, pathData([a, b], false, H));
        break;
      case "dim":
        explodeDim(item, head).forEach(put);
        break;
      case "text": {
        const anchor = item.align === "c" ? "middle" : item.align === "r" ? "end" : "start";
        const [x, y] = [n(item.x), n(H - item.y)];
        const turn = item.rot ? ` transform="rotate(${-item.rot} ${x} ${y})"` : "";
        texts.push(
          `<text x="${x}" y="${y}" font-size="${n(emOf(item.h))}" text-anchor="${anchor}"${item.bold ? ' font-weight="600"' : ""}${turn}>${esc(item.text)}</text>`
        );
      }
    }
  };
  sheet.items.forEach(put);
  sheet.frame.forEach(put);
  const lines = [...strokes.values()].map(({ layer, width, d }) => {
    const type = LAYERS[layer].type;
    const dash = type === "CONTINUOUS" ? "" : ` stroke-dasharray="${DASHES[type].join(" ")}"`;
    return `<path data-layer="${layer}" d="${d.join("")}" stroke-width="${width}"${dash}/>`;
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheet.w} ${sheet.h}" width="${sheet.w}mm" height="${sheet.h}mm">`,
    `<g fill="none" stroke="#111" stroke-linecap="round" stroke-linejoin="round">${lines.join("")}</g>`,
    `<path fill="#111" d="${solids.join("")}"/>`,
    `<g fill="#111" font-family="'Barlow Semi Condensed', Arial, sans-serif">${texts.join("")}</g>`,
    `</svg>`,
  ].join("");
}
