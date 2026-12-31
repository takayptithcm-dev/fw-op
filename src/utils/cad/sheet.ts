import type { CadPoint } from "../cncGeometry";
import { WIDTHS } from "./fontWidths";

/**
 * Tờ bản vẽ: mọi thứ tính bằng mm TRÊN GIẤY, gốc toạ độ ở góc dưới bên trái tờ giấy, y hướng lên.
 * Cùng một danh sách nét được dùng cho xem trước (SVG), PDF và DXF nên ba bản luôn giống nhau.
 */

export type LayerId =
  | "KHUNG"
  | "NET_BAO"
  | "NET_THAY"
  | "NET_KHUAT"
  | "DUONG_TAM"
  | "MAT_CAT"
  | "GACH_MAT_CAT"
  | "KICH_THUOC"
  | "CHU"
  | "SO_CHI_TIET"
  | "KHUNG_TEN";

export type LineType = "CONTINUOUS" | "HIDDEN" | "CENTER" | "CUT";

/**
 * Nhóm nét 0,5 của TCVN 8 (ISO 128): chỉ có nét đậm 0,5 và nét mảnh 0,25. Cạnh thấy và đường bao thấy đều là nét đậm;
 * hai lớp tách riêng để khi cắt chỉ cần giữ lại đường bao. Khung bản vẽ 0,7 theo TCVN 7285.
 */
export const LAYERS: Record<LayerId, { color: number; width: number; type: LineType; label: string }> = {
  KHUNG: { color: 7, width: 0.7, type: "CONTINUOUS", label: "Khung bản vẽ" },
  NET_BAO: { color: 7, width: 0.5, type: "CONTINUOUS", label: "Nét bao ngoài" },
  NET_THAY: { color: 4, width: 0.5, type: "CONTINUOUS", label: "Cạnh thấy" },
  NET_KHUAT: { color: 8, width: 0.25, type: "HIDDEN", label: "Cạnh khuất" },
  DUONG_TAM: { color: 1, width: 0.25, type: "CENTER", label: "Đường tâm" },
  MAT_CAT: { color: 6, width: 0.5, type: "CUT", label: "Vết cắt" },
  GACH_MAT_CAT: { color: 9, width: 0.25, type: "CONTINUOUS", label: "Gạch mặt cắt" },
  KICH_THUOC: { color: 3, width: 0.25, type: "CONTINUOUS", label: "Kích thước" },
  CHU: { color: 2, width: 0.25, type: "CONTINUOUS", label: "Chữ và ghi chú" },
  SO_CHI_TIET: { color: 5, width: 0.25, type: "CONTINUOUS", label: "Số chi tiết" },
  KHUNG_TEN: { color: 7, width: 0.25, type: "CONTINUOUS", label: "Khung tên, bảng kê" },
};
/** Nét và khoảng hở, mm trên giấy, theo TCVN 8-20: gạch 12d, gạch dài 24d, hở 3d (d là bề rộng nét). Chấm lấy 0,5 để in ra còn thấy. */
export const DASHES: Record<Exclude<LineType, "CONTINUOUS">, number[]> = {
  HIDDEN: [3, 0.75],
  CENTER: [6, 0.75, 0.5, 0.75],
  CUT: [12, 1.5, 0.5, 1.5],
};

export interface PathItem {
  t: "path";
  layer: LayerId;
  points: CadPoint[];
  closed: boolean;
  /** Bề rộng riêng, mm */
  width?: number;
}
export interface CircleItem {
  t: "circle";
  layer: LayerId;
  cx: number;
  cy: number;
  r: number;
}
export interface SolidItem {
  t: "solid";
  layer: LayerId;
  points: CadPoint[];
}
export interface TextItem {
  t: "text";
  layer: LayerId;
  x: number;
  y: number;
  /** Chiều cao chữ hoa, mm */
  h: number;
  text: string;
  align?: "l" | "c" | "r";
  /** Độ, ngược kim đồng hồ */
  rot?: number;
  bold?: boolean;
  /** Tên thuộc tính của ô trong khung tên, để sửa được bằng cách bấm đúp trong AutoCAD */
  tag?: string;
}
export interface HatchItem {
  t: "hatch";
  layer: LayerId;
  loops: CadPoint[][];
  angle: number;
  gap: number;
}
export interface DimItem {
  t: "dim";
  dir: "h" | "v";
  /** Hai điểm được đo, đường gióng bắt đầu từ đây */
  a: CadPoint;
  b: CadPoint;
  /** Vị trí đường kích thước: y nếu ngang, x nếu đứng */
  at: number;
  text: string;
  /** Khoảng đo thật, mm */
  value: number;
}
export type Item = PathItem | CircleItem | SolidItem | TextItem | HatchItem | DimItem;

export type PaperId = "A4" | "A3" | "A2" | "A1" | "A0";
/** Rộng, cao, mm. A4 dựng đứng, các khổ khác nằm ngang (ISO 5457 / TCVN 7285) */
export const PAPERS: Record<PaperId, [number, number]> = {
  A4: [210, 297],
  A3: [420, 297],
  A2: [594, 420],
  A1: [841, 594],
  A0: [1189, 841],
};

export interface Sheet {
  id: string;
  paper: PaperId;
  w: number;
  h: number;
  title: string;
  number: string;
  /** Mẫu số tỷ lệ chính của tờ; 0 nghĩa là tờ chỉ có bảng */
  scale: number;
  items: Item[];
  /** Khung bản vẽ và khung tên; nét giống nhau ở mọi tờ cùng khổ, chỉ chữ khác nhau */
  frame: Item[];
  /** Điều người dùng cần biết về tờ này, ví dụ phần nào đã phải lược */
  warnings: string[];
}

export type DimHead = "tick" | "arrow";

// ---- Chữ ----

const CAP = 0.7;
export function textWidth(text: string, h: number, bold = false): number {
  const table = WIDTHS[bold ? "bold" : "regular"];
  let sum = 0;
  for (const ch of text.normalize("NFC")) {
    sum += table[ch] ?? table[ch.normalize("NFD")[0]] ?? 560;
  }
  return (sum / 1000 / CAP) * h;
}
/** Cỡ chữ (em) ứng với chiều cao chữ hoa */
export const emOf = (h: number) => h / CAP;

/** Cắt bớt chữ cho vừa bề rộng, có dấu ba chấm */
export function clipText(text: string, h: number, max: number, bold = false): string {
  if (textWidth(text, h, bold) <= max) return text;
  let s = text;
  while (s.length > 1 && textWidth(`${s.trimEnd()}...`, h, bold) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}...`;
}

/** Ngắt dòng theo từ; dòng cuối được rút gọn nếu vẫn dài quá số dòng cho phép */
export function wrapText(text: string, h: number, max: number, lines: number, bold = false): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, h, bold) <= max || !line) {
      line = next;
      continue;
    }
    out.push(line);
    line = word;
  }
  if (line) out.push(line);
  if (out.length > lines) {
    const rest = out.slice(lines - 1).join(" ");
    out.length = lines - 1;
    out.push(rest);
  }
  return out.map((l) => clipText(l, h, max, bold));
}

/** Số đo theo lối ghi Việt Nam: dấu phẩy thập phân, tối đa một số lẻ, không ghi đơn vị */
export function formatMm(mm: number): string {
  const r = Math.round(mm * 10) / 10;
  return String(r).replace(".", ",");
}
export const scaleLabel = (scale: number) =>
  scale <= 0 ? "-" : scale < 1 ? `${formatMm(1 / scale)}:1` : `1:${formatMm(scale)}`;

// ---- Kích thước ----

export const DIM_TEXT = 2.5;
const ARROW = 2.8;

/** Bung một kích thước thành nét, mũi tên và chữ */
export function explodeDim(d: DimItem, head: DimHead): Item[] {
  const layer: LayerId = "KICH_THUOC";
  const out: Item[] = [];
  const horizontal = d.dir === "h";
  // Đưa về hệ ngang rồi đổi lại, để hai chiều dùng chung một cách tính
  const P = (along: number, across: number): CadPoint => (horizontal ? { x: along, y: across } : { x: across, y: along });
  const get = (p: CadPoint) => (horizontal ? [p.x, p.y] : [p.y, p.x]);
  let [s0, c0] = get(d.a);
  let [s1, c1] = get(d.b);
  if (s0 > s1) [s0, c0, s1, c1] = [s1, c1, s0, c0];
  const line = (a: CadPoint, b: CadPoint) => out.push({ t: "path", layer, points: [a, b], closed: false });

  for (const [s, c] of [[s0, c0], [s1, c1]]) {
    const way = Math.sign(d.at - c) || 1;
    if (Math.abs(d.at - c) > 1.5) line(P(s, c + way * 1), P(s, d.at + way * 1.8));
  }
  const span = s1 - s0;
  const w = textWidth(d.text, DIM_TEXT);
  const inside = span >= w + 1;
  const headsInside = head === "tick" || span >= 2 * ARROW + 1.5;
  const reach = headsInside ? (head === "tick" ? 1.5 : 0) : ARROW + 2;
  const textAt = inside ? (s0 + s1) / 2 : s1 + reach + 1 + w / 2;
  line(P(s0 - reach, d.at), P(inside ? s1 + reach : textAt + w / 2, d.at));

  const mark = (s: number, dir: number) => {
    if (head === "tick") {
      const k = 1.1;
      const a = horizontal ? { x: s - k, y: d.at - k } : { x: d.at - k, y: s - k };
      const b = horizontal ? { x: s + k, y: d.at + k } : { x: d.at + k, y: s + k };
      out.push({ t: "path", layer, points: [a, b], closed: false, width: 0.35 });
      return;
    }
    out.push({
      t: "solid",
      layer,
      points: [P(s, d.at), P(s + dir * ARROW, d.at + ARROW / 6), P(s + dir * ARROW, d.at - ARROW / 6)],
    });
  };
  mark(s0, headsInside ? 1 : -1);
  mark(s1, headsInside ? -1 : 1);
  // Chữ nằm trên đường kích thước; kích thước đứng đọc từ bên phải tờ giấy
  const at = horizontal ? { x: textAt, y: d.at + 0.8 } : { x: d.at - 0.8, y: textAt };
  out.push({ t: "text", layer, ...at, h: DIM_TEXT, text: d.text, align: "c", rot: horizontal ? 0 : 90 });
  return out;
}

/** Các đoạn gạch chéo trong một miền có lỗ, dùng cho SVG và PDF */
export function hatchLines({ loops, angle, gap }: HatchItem): [CadPoint, CadPoint][] {
  const a = (angle * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // Xoay cho đường gạch nằm ngang rồi quét từng hàng
  const turned = loops.map((l) => l.map((p) => ({ x: p.x * c + p.y * s, y: -p.x * s + p.y * c })));
  const ys = turned.flat().map((p) => p.y);
  if (ys.length === 0) return [];
  const y0 = ys.reduce((m, y) => Math.min(m, y), Infinity);
  const y1 = ys.reduce((m, y) => Math.max(m, y), -Infinity);
  const out: [CadPoint, CadPoint][] = [];
  for (let y = (Math.floor(y0 / gap) + 0.5) * gap; y < y1; y += gap) {
    const xs: number[] = [];
    for (const l of turned) {
      for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
        if (l[i].y > y !== l[j].y > y) xs.push(((l[j].x - l[i].x) * (y - l[i].y)) / (l[j].y - l[i].y) + l[i].x);
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      if (xs[k + 1] - xs[k] < 0.05) continue;
      const back = (x: number): CadPoint => ({ x: x * c - y * s, y: x * s + y * c });
      out.push([back(xs[k]), back(xs[k + 1])]);
    }
  }
  return out;
}

// ---- Khung và khung tên ----

export interface TitleInfo {
  company: string;
  project: string;
  client: string;
  /** Người vẽ, người kiểm tra: hai ô TCVN 3821 yêu cầu có trên bản vẽ phát hành */
  drawer?: string;
  checker?: string;
  date: string;
  /** Tiền tố số bản vẽ, ví dụ BV */
  prefix: string;
  notes: string;
}

export type ProjectionAngle = "first" | "third";

/** Lề từ mép giấy tới khung, mm (TCVN 7285). Lề trái rộng hơn để bấm lỗ, đóng tập */
export const FRAME = 10;
export const FRAME_LEFT = 20;
/** Khung tên là một dải chạy hết bề ngang; khổ A4 hẹp nên chia hai hàng */
const TITLE_ROW: Record<"one" | "two", number> = { one: 14, two: 12 };
export const titleTop = (paper: PaperId) => FRAME + (paper === "A4" ? TITLE_ROW.two * 2 : TITLE_ROW.one);

const rect = (layer: LayerId, x: number, y: number, w: number, h: number, width?: number): PathItem => ({
  t: "path",
  layer,
  closed: true,
  width,
  points: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
});
const seg = (layer: LayerId, x0: number, y0: number, x1: number, y1: number, width?: number): PathItem => ({
  t: "path",
  layer,
  closed: false,
  width,
  points: [
    { x: x0, y: y0 },
    { x: x1, y: y1 },
  ],
});

export const frameItems = (paper: PaperId): Item[] => {
  const [W, H] = PAPERS[paper];
  return [
    rect("KHUNG", FRAME_LEFT, FRAME, W - FRAME_LEFT - FRAME, H - FRAME * 2),
    // Dấu định tâm để canh khi sao chụp; phần lấn vào trong chỉ 3 mm để không chạm hình
    seg("KHUNG", W / 2, H - 5, W / 2, H - FRAME - 3),
    seg("KHUNG", W / 2, 5, W / 2, FRAME),
    seg("KHUNG", FRAME_LEFT - 5, H / 2, FRAME_LEFT + 3, H / 2),
    seg("KHUNG", W - 5, H / 2, W - FRAME - 3, H / 2),
  ];
};

export interface TitleSheetData {
  title: string;
  number: string;
  scale: number;
  paper: PaperId;
  index: number;
  total: number;
  angle: ProjectionAngle;
}

/**
 * Ký hiệu cách xếp hình chiếu (TCVN 8-30): hình côn cụt nhìn từ trước và nhìn từ đầu nhỏ.
 * Góc 1 đặt hình nhìn từ trái sang bên phải; góc 3 đặt ngay bên trái.
 */
function projectionSymbol(cx: number, cy: number, angle: ProjectionAngle): Item[] {
  const small = 1.3;
  const big = 2.6;
  const cone = angle === "first" ? cx - 6.2 : cx + 1.2;
  const eye = angle === "first" ? cx + 3.6 : cx - 3.6;
  const L: LayerId = "KHUNG_TEN";
  const line = (x0: number, y0: number, x1: number, y1: number): PathItem => seg("DUONG_TAM", x0, y0, x1, y1);
  return [
    {
      t: "path",
      layer: L,
      closed: true,
      width: 0.5,
      points: [
        { x: cone, y: cy + small },
        { x: cone + 5, y: cy + big },
        { x: cone + 5, y: cy - big },
        { x: cone, y: cy - small },
      ],
    },
    { t: "circle", layer: L, cx: eye, cy, r: big },
    { t: "circle", layer: L, cx: eye, cy, r: small },
    line(cone - 0.8, cy, cone + 5.8, cy),
    line(eye - big - 0.8, cy, eye + big + 0.8, cy),
    line(eye, cy - big - 0.8, eye, cy + big + 0.8),
  ];
}

interface TitleCell {
  label: string;
  tag: string;
  value: string;
  /** Bề rộng cố định, mm; bỏ trống = chia phần còn lại theo `share` */
  w?: number;
  share?: number;
  bold?: boolean;
  /** Nhãn khác nhau ở từng tờ nên cũng phải là thuộc tính trong AutoCAD */
  labelTag?: string;
  /** Vẽ ký hiệu góc chiếu ở cuối ô */
  symbol?: boolean;
}

/**
 * Khung tên một dải ở đáy tờ: đơn vị, công trình, khách hàng, tên bản vẽ, tỷ lệ, ngày, số.
 * Ô nào người dùng bỏ trống thì không vẽ, để không có ô trắng trên bản in.
 */
export function titleBlockItems(info: TitleInfo, sheet: TitleSheetData): Item[] {
  const [W] = PAPERS[sheet.paper];
  const L: LayerId = "KHUNG_TEN";
  const who: TitleCell[] = [
    { label: "ĐƠN VỊ", tag: "DON_VI", value: info.company.trim(), share: 1, bold: true },
    { label: "CÔNG TRÌNH", tag: "CONG_TRINH", value: info.project.trim(), share: 1.5 },
    { label: "KHÁCH HÀNG", tag: "KHACH_HANG", value: info.client.trim(), share: 1.1 },
    { label: "NGƯỜI VẼ", tag: "NGUOI_VE", value: info.drawer?.trim() ?? "", share: 0.8 },
    { label: "KIỂM TRA", tag: "KIEM_TRA", value: info.checker?.trim() ?? "", share: 0.8 },
  ].filter((c) => c.value);
  const what: TitleCell[] = [
    { label: "BẢN VẼ", tag: "TEN_BAN_VE", value: sheet.title, share: 1.5, bold: true },
    { label: "TỶ LỆ", tag: "TY_LE", value: scaleLabel(sheet.scale), w: 35, symbol: true },
    { label: "NGÀY", tag: "NGAY", value: info.date, w: 28 },
    { label: `TỜ ${sheet.index}/${sheet.total}`, labelTag: "TO", tag: "SO_BAN_VE", value: sheet.number, w: 30, bold: true },
  ];
  const two = sheet.paper === "A4";
  const rows = two ? [what, who].filter((r) => r.length > 0) : [[...who, ...what]];
  const h = two ? TITLE_ROW.two : TITLE_ROW.one;
  const out: Item[] = [];
  rows.forEach((cells, r) => {
    const y = FRAME + r * h;
    const room = W - FRAME_LEFT - FRAME - cells.reduce((s, c) => s + (c.w ?? 0), 0);
    const shares = cells.reduce((s, c) => s + (c.share ?? 0), 0);
    out.push(seg(L, FRAME_LEFT, y + h, W - FRAME, y + h, 0.5));
    let x = FRAME_LEFT;
    cells.forEach((c, i) => {
      const w = c.w ?? (room * c.share!) / shares;
      if (i > 0) out.push(seg(L, x, y, x, y + h));
      const say = (dy: number, size: number, text: string, tag: string | undefined, bold: boolean) =>
        out.push({ t: "text", layer: L, x: x + 2, y: y + dy, h: size, text, align: "l", bold, tag });
      say(h - 3.3, 1.8, c.label, c.labelTag, false);
      if (c.symbol) out.push(...projectionSymbol(x + w - 8.5, y + h / 2 - 1, sheet.angle));
      const inside = w - (c.symbol ? 19 : 4);
      if (textWidth(c.value, 3.5, c.bold) <= inside) say(two ? 2.6 : 3.6, 3.5, c.value, c.tag, Boolean(c.bold));
      else {
        const lines = wrapText(c.value, 2.5, inside, 2, c.bold);
        lines.forEach((text, k) => say((two ? 1.3 : 1.9) + (lines.length - 1 - k) * (two ? 3.5 : 3.9), 2.5, text, `${c.tag}${k ? `_${k + 1}` : ""}`, Boolean(c.bold)));
      }
      x += w;
    });
  });
  return out;
}

export { rect as rectItem, seg as segItem };
