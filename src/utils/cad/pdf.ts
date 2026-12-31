import jsPDF from "jspdf";
import { arcOf, type CadPoint } from "../cncGeometry";
import { DASHES, LAYERS, emOf, explodeDim, hatchLines, textWidth, type DimHead, type Item, type LayerId, type Sheet } from "./sheet";

export interface DrawingFonts {
  /** Nội dung file TTF mã hoá base64 */
  regular: string;
  bold: string;
}
const FONT = "BarlowSemiCondensed";

/** Bộ bản vẽ thành PDF nét vector, mỗi tờ một trang đúng khổ giấy, đúng tỷ lệ khi in 100% */
export function sheetsToPdf(sheets: Sheet[], head: DimHead, fonts: DrawingFonts): jsPDF {
  const orient = (s: Sheet) => (s.w > s.h ? "l" : "p");
  const doc = new jsPDF({ unit: "mm", format: [sheets[0].w, sheets[0].h], orientation: orient(sheets[0]), compress: true });
  doc.addFileToVFS("regular.ttf", fonts.regular);
  doc.addFont("regular.ttf", FONT, "normal");
  doc.addFileToVFS("bold.ttf", fonts.bold);
  doc.addFont("bold.ttf", FONT, "bold");
  sheets.forEach((sheet, i) => {
    if (i > 0) doc.addPage([sheet.w, sheet.h], orient(sheet));
    drawSheet(doc, sheet, head);
  });
  return doc;
}

function drawSheet(doc: jsPDF, sheet: Sheet, head: DimHead) {
  const H = sheet.h;
  doc.setDrawColor(0, 0, 0);
  doc.setFillColor(0, 0, 0);
  doc.setTextColor(0, 0, 0);
  doc.setLineCap("round");
  doc.setLineJoin("round");

  const arc = (p: CadPoint, q: CadPoint) => {
    const { cx, cy, r } = arcOf(p, q);
    const a0 = Math.atan2(p.y - cy, p.x - cx);
    const sweep = 4 * Math.atan(p.bulge!);
    const n = Math.ceil(Math.abs(sweep) / (Math.PI / 4));
    const d = sweep / n;
    const k = (4 / 3) * Math.tan(d / 4) * r;
    for (let i = 0; i < n; i++) {
      const [a, b] = [a0 + d * i, a0 + d * (i + 1)];
      const [x0, y0, x1, y1] = [cx + r * Math.cos(a), cy + r * Math.sin(a), cx + r * Math.cos(b), cy + r * Math.sin(b)];
      doc.curveTo(x0 - k * Math.sin(a), H - (y0 + k * Math.cos(a)), x1 + k * Math.sin(b), H - (y1 - k * Math.cos(b)), x1, H - y1);
    }
  };
  const trace = (points: CadPoint[], closed: boolean) => {
    doc.moveTo(points[0].x, H - points[0].y);
    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) {
      const [p, q] = [points[i], points[(i + 1) % points.length]];
      if (p.bulge) arc(p, q);
      else doc.lineTo(q.x, H - q.y);
    }
    if (closed) doc.close();
  };

  // Gom nét theo lớp và bề rộng để file gọn và không phải đổi bút liên tục
  const strokes = new Map<string, { layer: LayerId; width: number; draw: (() => void)[] }>();
  const solids: CadPoint[][] = [];
  const texts: (() => void)[] = [];
  const stroke = (layer: LayerId, width: number, draw: () => void) => {
    const key = `${layer}|${width}`;
    let g = strokes.get(key);
    if (!g) strokes.set(key, (g = { layer, width, draw: [] }));
    g.draw.push(draw);
  };
  const put = (item: Item) => {
    switch (item.t) {
      case "path":
        stroke(item.layer, item.width ?? LAYERS[item.layer].width, () => trace(item.points, item.closed));
        break;
      case "circle": {
        const { cx, cy, r } = item;
        const half: CadPoint[] = [
          { x: cx - r, y: cy, bulge: 1 },
          { x: cx + r, y: cy, bulge: 1 },
        ];
        stroke(item.layer, LAYERS[item.layer].width, () => trace(half, true));
        break;
      }
      case "solid":
        solids.push(item.points);
        break;
      case "hatch":
        for (const [a, b] of hatchLines(item)) stroke(item.layer, LAYERS[item.layer].width, () => trace([a, b], false));
        break;
      case "dim":
        explodeDim(item, head).forEach(put);
        break;
      case "text":
        texts.push(() => {
          doc.setFont(FONT, item.bold ? "bold" : "normal");
          doc.setFontSize((emOf(item.h) * 72) / 25.4);
          // Tự tính điểm đầu chữ: jsPDF canh giữa sai khi chữ xoay
          const w = textWidth(item.text, item.h, item.bold);
          const back = item.align === "c" ? w / 2 : item.align === "r" ? w : 0;
          const a = ((item.rot ?? 0) * Math.PI) / 180;
          doc.text(item.text, item.x - back * Math.cos(a), H - (item.y - back * Math.sin(a)), { angle: item.rot ?? 0 });
        });
    }
  };
  sheet.items.forEach(put);
  sheet.frame.forEach(put);

  for (const { layer, width, draw } of strokes.values()) {
    const { type } = LAYERS[layer];
    doc.setLineWidth(width);
    doc.setLineDashPattern(type === "CONTINUOUS" ? [] : DASHES[type], 0);
    draw.forEach((d) => d());
    doc.stroke();
  }
  doc.setLineDashPattern([], 0);
  if (solids.length > 0) {
    solids.forEach((p) => trace(p, true));
    doc.fill();
  }
  texts.forEach((t) => t());
}
