import * as THREE from "three";
import { dominantNormal, type Basis, type TriangleSource } from "../cncGeometry";
import {
  CAPTION_TEXT,
  FIRST_ROW,
  NEXT_ROW,
  balloons,
  breaksOf,
  caption,
  dimBoxes,
  dimensionRows,
  holeNotes,
  overlaps,
  sectionMark,
  thicknessNotes,
  dropCrowded,
  viewItems,
  type Box,
  type Placed,
} from "./annotate";
import type { PartSource } from "./meshWorker";
import { extentsIn, prepareModel, projectView, type PreparedModel, type ProjectedView } from "./project";
import {
  FRAME,
  FRAME_LEFT,
  PAPERS,
  clipText,
  formatMm,
  frameItems,
  rectItem,
  scaleLabel,
  segItem,
  textWidth,
  titleBlockItems,
  titleTop,
  wrapText,
  type DimHead,
  type Item,
  type PaperId,
  type ProjectionAngle,
  type Sheet,
  type TitleInfo,
} from "./sheet";

export type DrawingPart = PartSource;

export interface DrawingOptions {
  paper: PaperId;
  angle: ProjectionAngle;
  head: DimHead;
  /** Vẽ nét khuất trên tờ chi tiết */
  hidden: boolean;
  /** Thêm hình cắt A-A cho hạng mục dạng khối */
  section: boolean;
  /** Mẫu số tỷ lệ người dùng chọn cho từng tờ, theo id của tờ; không có = tự chọn */
  scales?: Record<string, number>;
  creaseDeg: number;
  info: TitleInfo;
}

export interface DrawingRequest {
  /** Các hạng mục hiện trên tờ tổng thể; rỗng = không làm tờ tổng thể */
  overall: DrawingPart[];
  overallTitle: string;
  /** Mỗi hạng mục một tờ chi tiết */
  details: DrawingPart[];
}

/** Tỷ lệ ưu tiên của TCVN 7286 (ISO 5455). App tự chọn thì chỉ chọn trong dãy này */
export const STANDARD_SCALES = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
/** Thêm các tỷ lệ trung gian hay dùng trong xây dựng, nội thất để người dùng tự chọn */
export const SCALES = [0.2, 0.5, 1, 2, 2.5, 4, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 200, 500, 1000];

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const neg = (v: THREE.Vector3) => v.clone().negate();

/** Nhìn hình bên từ phía trái hay phía phải */
type Side = "left" | "right";

interface Frame {
  main: Basis;
  mainLabel: string;
  sideLabel: string;
  /** Tấm phẳng: chỉ cần hình chính và cạnh bên */
  flat: boolean;
  /** Rộng × cao × sâu ghi trong bảng kê: cỡ thật của tấm nghiêng chứ không phải cỡ hộp bao */
  size: number[];
}

const WORLD: Basis = { u: X, v: Y, n: Z };

const sizeIn = (model: PreparedModel, b: Basis) => {
  const { min, max } = extentsIn(model, b);
  return max.map((m, i) => m - min[i]);
};

/** Chọn mặt đặt làm hình chính: mặt rộng nhất của tấm phẳng, hoặc mặt đứng nếu là khối */
function chooseFrame(model: PreparedModel, sources: TriangleSource[]): Frame {
  const size = (b: Basis) => sizeIn(model, b);
  const isFlat = ([w, h, d]: number[]) => d < Math.min(w, h) * 0.2;
  // Cột cuối: thứ tự đổi cỡ [ngang, dọc, dày] của hình chính thành rộng, cao, sâu
  const candidates: Array<[Basis, string, number[]]> = [
    [WORLD, "MẶT ĐỨNG", [0, 1, 2]],
    [{ u: X, v: neg(Z), n: Y }, "MẶT BẰNG", [0, 2, 1]],
    [{ u: Z, v: Y, n: neg(X) }, "MẶT BÊN", [2, 1, 0]],
  ];
  const n = dominantNormal(sources);
  for (const [axis, mainLabel, order] of candidates) {
    const straight = size(axis);
    if (!isFlat(straight)) continue;
    if (n) {
      // Tấm nghiêng nhẹ: nhìn thẳng theo trục thì hụt chiều cao và dày lên, nên xoay theo mặt thật của tấm
      const face = n.dot(axis.n) < 0 ? neg(n) : n;
      const u = axis.u.clone().addScaledVector(face, -axis.u.dot(face)).normalize();
      const main = { u, v: new THREE.Vector3().crossVectors(face, u).normalize(), n: face };
      const real = size(main);
      if (real[2] < straight[2] - 0.5) return { main, mainLabel, sideLabel: "CẠNH BÊN", flat: true, size: order.map((i) => real[i]) };
    }
    return { main: axis, mainLabel, sideLabel: "CẠNH BÊN", flat: true, size: order.map((i) => straight[i]) };
  }
  if (n) {
    const up = Math.abs(n.dot(Y)) < 0.95 ? Y : Z;
    const u = new THREE.Vector3().crossVectors(up, n).normalize();
    const main = { u, v: new THREE.Vector3().crossVectors(n, u).normalize(), n };
    const real = size(main);
    if (isFlat(real)) return { main, mainLabel: "MẶT CHÍNH", sideLabel: "CẠNH BÊN", flat: true, size: real };
  }
  return { main: WORLD, mainLabel: "MẶT ĐỨNG", sideLabel: "", flat: false, size: size(WORLD) };
}

/** Hình trục đo đều, nhìn từ phía có mặt bên được vẽ */
function axonometric(main: Basis, from: Side): Basis {
  const n = main.n
    .clone()
    .addScaledVector(main.u, from === "left" ? -1 : 1)
    .add(main.v)
    .normalize();
  const u = new THREE.Vector3().crossVectors(main.v, n).normalize();
  return { u, v: new THREE.Vector3().crossVectors(n, u).normalize(), n };
}

interface Row {
  no: number;
  name: string;
  size: string;
  qty: number;
  spec: string;
}

const BOM_H = 6;
const BOM_TEXT = 2.5;

/** Bảng kê; `up` = xếp từ dưới lên sát khung tên như bản vẽ lắp, ngược lại xếp từ trên xuống */
function bomItems(rows: Row[], x: number, y: number, w: number, up: boolean, maxLines: number): { items: Item[]; h: number } {
  const cols = [9, 56, 40, 9].map((c, i) => (i === 1 || i === 2 ? (c * w) / 180 : c));
  cols.push(w - cols.reduce((a, b) => a + b, 0));
  const xs = cols.reduce<number[]>((a, c) => [...a, a[a.length - 1] + c], [x]);
  const heads = ["STT", "TÊN CHI TIẾT", "KÍCH THƯỚC R×C×S", "SL", "VẬT LIỆU / QUY CÁCH"];
  const body = rows.map((r) => {
    const name = wrapText(r.name, BOM_TEXT, cols[1] - 3, maxLines);
    const spec = wrapText(r.spec || "Chưa gán quy cách", BOM_TEXT, cols[4] - 3, maxLines);
    const lines = Math.max(name.length, spec.length, 1);
    return { r, name, spec, h: BOM_H + (lines - 1) * 3.6 };
  });
  const total = body.reduce((s, b) => s + b.h, BOM_H);
  const items: Item[] = [rectItem("KHUNG_TEN", x, y, w, total, 0.5)];
  const headY = up ? y : y + total - BOM_H;
  heads.forEach((s, i) =>
    items.push({
      t: "text",
      layer: "KHUNG_TEN",
      x: (xs[i] + xs[i + 1]) / 2,
      y: headY + 2,
      h: 2.5,
      text: clipText(s, 2, cols[i] - 1.5, true),
      align: "c",
      bold: true,
    })
  );
  items.push(segItem("KHUNG_TEN", x, up ? y + BOM_H : headY, x + w, up ? y + BOM_H : headY, 0.5));
  xs.slice(1, -1).forEach((v) => items.push(segItem("KHUNG_TEN", v, y, v, y + total)));
  let at = up ? y + BOM_H : headY;
  for (const [i, b] of body.entries()) {
    const low = up ? at : at - b.h;
    const put = (col: number, lines: string[], align: "l" | "c") => {
      const top = low + b.h / 2 + ((lines.length - 1) * 3.6) / 2 - BOM_TEXT / 2;
      lines.forEach((text, k) =>
        items.push({
          t: "text",
          layer: "KHUNG_TEN",
          x: align === "c" ? (xs[col] + xs[col + 1]) / 2 : xs[col] + 1.5,
          y: top - k * 3.6,
          h: BOM_TEXT,
          text,
          align,
        })
      );
    };
    put(0, [String(b.r.no)], "c");
    put(1, b.name, "l");
    put(2, [clipText(b.r.size, BOM_TEXT, cols[2] - 1.5)], "c");
    put(3, [String(b.r.qty)], "c");
    put(4, b.spec, "l");
    at = up ? at + b.h : low;
    if (i < body.length - 1) items.push(segItem("KHUNG_TEN", x, at, x + w, at));
  }
  return { items, h: total };
}

const NOTE_H = 2.5;
function noteItems(lines: string[], x: number, y: number, w: number): { items: Item[]; h: number } {
  const wrapped = lines.flatMap((l, i) => wrapText(`${i + 1}. ${l}`, NOTE_H, w - 2, 3));
  const h = 7 + wrapped.length * 4;
  const items: Item[] = [
    { t: "text", layer: "CHU", x, y: y + h - 4, h: 3.5, text: "GHI CHÚ", align: "l", bold: true },
    ...wrapped.map(
      (text, i): Item => ({ t: "text", layer: "CHU", x, y: y + h - 9.2 - i * 4, h: NOTE_H, text, align: "l" })
    ),
  ];
  return { items, h };
}

/** Lưới ô 4 mm đánh dấu chỗ đã dùng, để tìm chỗ trống cho hình trục đo */
class FreeSpace {
  private readonly step = 4;
  private readonly nx: number;
  private readonly ny: number;
  private readonly sum: Int32Array;
  constructor(
    private readonly area: Box,
    used: Box[]
  ) {
    this.nx = Math.floor((area.x1 - area.x0) / this.step);
    this.ny = Math.floor((area.y1 - area.y0) / this.step);
    this.sum = new Int32Array((this.nx + 1) * (this.ny + 1));
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const cell = this.box(i, j, 1, 1);
        const full = used.some((u) => overlaps(u, cell)) ? 1 : 0;
        const k = (j + 1) * (this.nx + 1) + i + 1;
        this.sum[k] = full + this.sum[k - 1] + this.sum[k - this.nx - 1] - this.sum[k - this.nx - 2];
      }
    }
  }
  private box(i: number, j: number, w: number, h: number): Box {
    const x0 = this.area.x0 + i * this.step;
    const y0 = this.area.y0 + j * this.step;
    return { x0, y0, x1: x0 + w * this.step, y1: y0 + h * this.step };
  }
  /** Chỗ trống đủ w x h mm, nằm giữa vùng trống nhất có thể */
  find(w: number, h: number): Box | null {
    const cw = Math.ceil(w / this.step);
    const ch = Math.ceil(h / this.step);
    const spots: [number, number][] = [];
    const at = (i: number, j: number) => this.sum[j * (this.nx + 1) + i];
    for (let j = 0; j + ch <= this.ny; j++) {
      for (let i = 0; i + cw <= this.nx; i++) {
        if (at(i + cw, j + ch) - at(i, j + ch) - at(i + cw, j) + at(i, j) === 0) spots.push([i, j]);
      }
    }
    if (spots.length === 0) return null;
    const mx = spots.reduce((s, p) => s + p[0], 0) / spots.length;
    const my = spots.reduce((s, p) => s + p[1], 0) / spots.length;
    const [i, j] = spots.reduce((a, b) =>
      Math.hypot(b[0] - mx, b[1] - my) < Math.hypot(a[0] - mx, a[1] - my) ? b : a
    );
    return this.box(i, j, cw, ch);
  }
}

/**
 * Phía nhìn thấy nhiều hơn: gian hàng thường có một bên là vách kín, nhìn từ đó chỉ thấy một mảng trống.
 * Hai phía ngang nhau thì theo thói quen của góc chiếu đang dùng.
 */
function betterSide(model: PreparedModel, main: Basis, usual: Side): Side {
  const score = (from: Side) => {
    const b = axonometric(main, from);
    const { min, max } = extentsIn(model, b);
    const scale = Math.max(1, Math.max(max[0] - min[0], max[1] - min[1]) / 60);
    const v = projectView(model, b, { creaseDeg: 30, hidden: false, scale });
    const ink = v.visible.paths.reduce((s, p) => s + p.points.length, 0);
    return v.anchors.size * 1000 + ink;
  };
  const other: Side = usual === "left" ? "right" : "left";
  return score(other) > score(usual) * 1.1 ? other : usual;
}

interface SheetSpec {
  id: string;
  title: string;
  model: PreparedModel;
  frame: Frame;
  rows: Row[];
  /** Số chi tiết theo thứ tự hạng mục trong model, để đánh số trên hình trục đo */
  numbers?: Map<number, number>;
  hidden: boolean;
  section: boolean;
  /** Bảng kê nằm ở tờ riêng */
  bomElsewhere?: boolean;
}

const CAPTION_H = 13;
const MARGIN = { top: 5, right: 6, side: 5 };
const DIMS_2 = FIRST_ROW + NEXT_ROW + 5;
const DIMS_1 = FIRST_ROW + 5;
/** Chỗ cho mũi tên và chữ A của dấu mặt cắt */
const MARK = 8;
/** Lề phải của hình cắt: một hàng kích thước chiều cao và chú thích bề dày */
const SECTION_RIGHT = FIRST_ROW + 5;
/** Bề rộng bảng kê đặt ở góc phải, sát trên khung tên */
const LIST_W = 180;
const listWidth = (paper: PaperId) => (paper === "A4" ? PAPERS[paper][0] - FRAME_LEFT - FRAME : LIST_W);
const DEFAULT_NOTES = [
  "Kích thước ghi bằng mm.",
  "Kiểm tra kích thước thực tế tại xưởng trước khi gia công.",
  "Vật liệu và hoàn thiện theo bảng kê.",
];

function drawViews(spec: SheetSpec, opts: DrawingOptions): { items: Item[]; scale: number; warnings: string[] } {
  const { model, frame } = spec;
  const { main } = frame;
  const first = opts.angle === "first";
  const size = (b: Basis) => {
    const { min, max } = extentsIn(model, b);
    return { w: max[0] - min[0], h: max[1] - min[1], min, max };
  };
  const top: Basis = { u: main.u, v: neg(main.n), n: main.v };
  const isoMain = frame.flat && frame.mainLabel === "MẶT BẰNG" ? WORLD : main;
  const from = betterSide(model, isoMain, first ? "left" : "right");
  const side: Basis =
    from === "left" ? { u: main.n, v: main.v, n: neg(main.u) } : { u: neg(main.n), v: main.v, n: main.u };
  // Góc chiếu thứ nhất: nhìn từ trái thì vẽ ở bên phải. Góc chiếu thứ ba thì ngược lại
  const sideOnLeft = first === (from === "right");
  const iso = axonometric(isoMain, from);
  const M = size(main);
  const depth = size(top).h;
  const I = size(iso);
  const warnings: string[] = [];
  // Thử cắt trước khi dàn: không cắt được thì khỏi chừa chỗ cho hình cắt và dấu A-A
  let cutPlane: { at: number; plane: number } | null = null;
  if (spec.section && !frame.flat) {
    const probe = projectView(model, main, { creaseDeg: opts.creaseDeg, hidden: false, scale: Math.max(1, M.w / 400) });
    // Tránh cắt đúng vào mép ghép giữa hai tấm: khi đó mặt cắt không rõ thuộc tấm nào
    const joints = breaksOf({ view: probe, x: 0, y: 0, scale: 0.01 }, "h", 400);
    const at = [0.5, 0.47, 0.53, 0.44, 0.56, 0.4, 0.6]
      .map((f) => M.w * f)
      .find((x) => joints.every((j) => Math.abs(j - x) > Math.max(3, M.w * 0.004))) ?? M.w * 0.47;
    const plane = from === "left" ? -(M.min[0] + at) : M.min[0] + at;
    const trial = projectView(model, side, { creaseDeg: opts.creaseDeg, hidden: false, scale: Math.max(1, M.h / 400), cutAt: plane });
    if (trial.cuts.length > 0) cutPlane = { at, plane };
    else warnings.push("Không có hình cắt A-A vì lưới 3D của hạng mục này bị hở, không khép thành mặt vật liệu.");
  }
  const wantSection = cutPlane !== null;

  const [W, H] = PAPERS[opts.paper];
  const base = titleTop(opts.paper);
  const inner: Box = { x0: FRAME_LEFT + 3, y0: base + 3, x1: W - FRAME - 3, y1: H - FRAME - 3 };
  const listW = listWidth(opts.paper);
  const listX = W - FRAME - listW;
  const extra = opts.info.notes.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const notes = [...DEFAULT_NOTES, ...extra];

  /** Bảng kê và ghi chú: ghi chú nằm bên trái bảng kê nếu tờ đủ rộng, không thì nằm trên bảng kê */
  const blocks = (notesBeside: boolean) => {
    const items: Item[] = [];
    const used: Box[] = [];
    let y = base;
    if (spec.rows.length > 0 && !spec.bomElsewhere) {
      const bom = bomItems(spec.rows, listX, y, listW, true, 2);
      items.push(...bom.items);
      y += bom.h;
    }
    if (notesBeside) {
      const w = Math.min(92, listX - FRAME_LEFT - 8);
      const n = noteItems(notes, listX - w - 2, base + 1, w);
      items.push(...n.items);
      used.push({ x0: listX - w - 4, y0: 0, x1: listX, y1: base + 3 + n.h });
    } else {
      const n = noteItems(notes, listX + 2, y + 1, listW - 4);
      items.push(...n.items);
      y += n.h + 2;
    }
    if (y > base) used.push({ x0: listX, y0: 0, x1: W, y1: y + 3 });
    return { items, used };
  };

  interface Cell {
    kind: "main" | "top" | "side" | "section";
    /** Góc dưới trái và cỡ của hình, không tính lề */
    x: number;
    y: number;
    w: number;
    h: number;
    box: Box;
  }
  const names: Record<Cell["kind"], string> = {
    main: frame.mainLabel,
    top: "MẶT BẰNG",
    side: frame.flat ? frame.sideLabel : from === "left" ? "MẶT BÊN TRÁI" : "MẶT BÊN PHẢI",
    section: "MẶT CẮT A-A",
  };
  const isoName = "HÌNH TRỤC ĐO";
  const numbered = Boolean(spec.numbers && spec.numbers.size > 1);

  const attempt = (scale: number, notesBeside: boolean) => {
    const { items, used } = blocks(notesBeside);
    const [mw, mh, d] = [M.w / scale, M.h / scale, depth / scale];
    const left = DIMS_2;
    const mark = wantSection ? MARK : 0;
    const mainBottom = DIMS_2 + CAPTION_H + mark;
    const cells: Cell[] = [];
    // Hình hẹp hơn tên của nó thì chừa lề theo tên, để tên hai hình cạnh nhau không đè lên nhau
    const nameHalf = (kind: Cell["kind"], w: number) => (textWidth(names[kind], CAPTION_TEXT, true) + 4 - w) / 2;
    const padL = (kind: Cell["kind"], w: number, l: number) => Math.max(l, nameHalf(kind, w));
    const mainR = padL("main", mw, MARGIN.right);
    const [sideL, sideR] = [padL("side", d, MARGIN.side), padL("side", d, MARGIN.right)];
    const [cutL, cutR] = [padL("section", d, MARGIN.side), padL("section", d, SECTION_RIGHT)];
    const add = (kind: Cell["kind"], x: number, y: number, w: number, h: number, l: number, b: number, t = MARGIN.top) => {
      const r = { main: mainR, top: mainR, side: sideR, section: cutR }[kind];
      cells.push({ kind, x, y, w, h, box: { x0: x - l, y0: y - b, x1: x + w + r, y1: y + h + t } });
    };
    const rowsH = [mh + mainBottom + MARGIN.top + mark, frame.flat ? 0 : d + CAPTION_H + 4 + MARGIN.top];
    const columnsW = [left + mw + mainR, sideL + d + sideR, wantSection ? cutL + d + cutR : 0];
    const needW = columnsW.reduce((a, b) => a + b, 0);
    const needH = rowsH[0] + rowsH[1];
    const [roomW, roomH] = [inner.x1 - inner.x0, inner.y1 - inner.y0];
    if (needW > roomW || needH > roomH) return null;

    const lay = (sx: number, sy: number, gx: number, gy: number) => {
      cells.length = 0;
      const sideW = sideL + d + sideR + gx;
      const x = inner.x0 + sx + left + (sideOnLeft ? sideW : 0);
      // Góc chiếu thứ nhất: mặt bằng nằm dưới. Góc chiếu thứ ba: mặt bằng nằm trên
      const y = first
        ? inner.y1 - sy - MARGIN.top - mark - mh
        : inner.y1 - sy - (frame.flat ? 0 : rowsH[1] + gy) - MARGIN.top - mark - mh;
      add("main", x, y, mw, mh, left, mainBottom, MARGIN.top + mark);
      if (!frame.flat) {
        const ty = first ? y - mainBottom - gy - MARGIN.top - d : inner.y1 - sy - MARGIN.top - d;
        add("top", x, ty, mw, d, left, CAPTION_H + 4);
      }
      const rightOf = x + mw + mainR + gx;
      add("side", (sideOnLeft ? inner.x0 + sx : rightOf) + sideL, y, d, mh, sideL, mainBottom);
      if (wantSection) add("section", rightOf + (sideOnLeft ? 0 : sideW) + cutL, y, d, mh, cutL, mainBottom);
      return cells.every(
        (c) =>
          c.box.x0 >= inner.x0 - 0.01 &&
          c.box.x1 <= inner.x1 + 0.01 &&
          c.box.y0 >= inner.y0 - 0.01 &&
          c.box.y1 <= inner.y1 + 0.01 &&
          used.every((u) => !overlaps(u, c.box))
      );
    };
    if (!lay(0, 0, 0, 0)) return null;

    // Hình trục đo nằm ở chỗ trống, tỷ lệ riêng, không nhỏ quá để còn nhìn ra
    const side2 = numbered ? 16 : 3;
    const findIso = () => {
      const free = new FreeSpace(inner, [...used, ...cells.map((c) => c.box)]);
      for (const s of STANDARD_SCALES) {
        const [iw, ih] = [I.w / s, I.h / s];
        if (s < scale || Math.max(iw, ih) > Math.max(mw, mh, d) * 1.6) continue;
        const spot = free.find(Math.max(iw + side2 * 2, textWidth(isoName, CAPTION_TEXT, true) + 4), ih + CAPTION_H + 6);
        if (spot) return { spot, scale: s, w: iw, h: ih };
        if (Math.max(iw, ih) < 42) break;
      }
      return null;
    };
    let isoAt = findIso();
    if (!isoAt) return null;
    // Chỗ còn thừa: giãn các hình ra cho thoáng, miễn vẫn không đè lên nhau
    const [slackW, slackH] = [roomW - needW, roomH - needH];
    for (const k of [1, 0.6, 0.3]) {
      const g = Math.min(18, slackW * 0.16) * k;
      if (lay(Math.min(26, slackW * 0.2) * k, Math.min(14, slackH * 0.3) * k, g, Math.min(16, slackH * 0.3) * k)) {
        const again = findIso();
        if (again && again.scale <= isoAt.scale) {
          isoAt = again;
          return { scale, items, used, cells: [...cells], iso: isoAt };
        }
      }
    }
    lay(0, 0, 0, 0);
    return { scale, items, used, cells: [...cells], iso: findIso()! };
  };

  const wanted = opts.scales?.[spec.id];
  const beside = listX - FRAME_LEFT > 70;
  const tryScale = (s: number) => attempt(s, beside) ?? (beside ? attempt(s, false) : null);
  let plan = wanted ? tryScale(wanted) : null;
  if (wanted && !plan) {
    warnings.push(`Tỷ lệ ${scaleLabel(wanted)} không vừa khổ ${opts.paper} nên tờ này tự chọn tỷ lệ nhỏ hơn.`);
  }
  // Vật nhỏ không phóng quá 2:1
  for (const s of STANDARD_SCALES) {
    if (plan) break;
    if (s < (wanted ?? 0.5)) continue;
    plan = tryScale(s);
  }
  if (!plan) {
    for (let s = 1500; s < 1e6 && !plan; s *= 1.5) plan = tryScale(s);
    if (!plan) throw new Error(`Không dàn được "${spec.title}" lên khổ ${opts.paper}. Hãy chọn khổ giấy lớn hơn.`);
  }

  const { scale, cells, used } = plan;
  const items = [...plan.items];
  const project = (b: Basis, s: number, o: { hidden?: boolean; cutAt?: number } = {}): ProjectedView =>
    projectView(model, b, { creaseDeg: opts.creaseDeg, hidden: o.hidden ?? spec.hidden, scale: s, cutAt: o.cutAt });
  const area = inner;
  const taken: Box[] = [...used];
  const label = scaleLabel(scale);
  const cell = (k: Cell["kind"]) => cells.find((c) => c.kind === k);
  const dims = (list: ReturnType<typeof dimensionRows>) => {
    items.push(...list);
    taken.push(...list.flatMap(dimBoxes));
  };

  /** Ghi tên hình và giữ chỗ, để chú thích lỗ không đè lên */
  const nameView = (cx: number, y: number, name: string, tl: string) => {
    const half = textWidth(name, CAPTION_TEXT, true) / 2 + 1;
    items.push(...caption(cx, y, name, tl));
    taken.push({ x0: cx - half, x1: cx + half, y0: y - 5.2, y1: y + CAPTION_TEXT + 0.6 });
  };

  // Tờ tổng thể (có số chi tiết) lược nét quá sát; tờ chi tiết giữ nguyên
  const linesOf = (p: Placed) => (spec.numbers ? dropCrowded(viewItems(p)) : viewItems(p));
  const mainCell = cell("main")!;
  const mainView: Placed = { view: project(main, scale), x: mainCell.x, y: mainCell.y, scale };
  items.push(...linesOf(mainView));
  const chainX = breaksOf(mainView, "h", 12);
  const chainY = breaksOf(mainView, "v", 10);
  const push = wantSection ? MARK : 0;
  dims(dimensionRows(mainView, "h", chainX, true, push));
  dims(dimensionRows(mainView, "v", chainY, true));
  // Tên các hình cùng hàng nằm thẳng hàng với nhau
  const captionY = mainCell.y - push - (chainX.length ? DIMS_2 : DIMS_1) - 3.5;
  nameView(mainCell.x + mainCell.w / 2, captionY, names.main, label);
  const topCell = cell("top");
  if (topCell) nameView(topCell.x + topCell.w / 2, topCell.y - 7.5, names.top, label);
  const sideCell = cell("side")!;
  nameView(sideCell.x + sideCell.w / 2, captionY, names.side, label);
  const cutCell = cell("section");
  if (cutCell) nameView(cutCell.x + cutCell.w / 2, captionY, names.section, label);
  taken.push(plan.iso.spot);
  if (!spec.numbers) items.push(...holeNotes(mainView, taken, area));

  if (topCell) {
    const view: Placed = { view: project(top, scale), x: topCell.x, y: topCell.y, scale };
    items.push(...linesOf(view));
    dims(dimensionRows(view, "v", breaksOf(view, "v", 8), true));
    if (!spec.numbers) items.push(...holeNotes(view, taken, area));
  }
  const sideView: Placed = { view: project(side, scale), x: sideCell.x, y: sideCell.y, scale };
  items.push(...linesOf(sideView));
  if (frame.flat) dims(dimensionRows(sideView, "h", [], true));
  if (!frame.flat && !spec.numbers) items.push(...holeNotes(sideView, taken, area));

  if (cutCell && cutPlane) {
    const placed: Placed = { view: project(side, scale, { hidden: false, cutAt: cutPlane.plane }), x: cutCell.x, y: cutCell.y, scale };
    items.push(...linesOf(placed), ...sectionMark(mainView, cutPlane.at, from === "left"));
    dims(dimensionRows(placed, "v", breaksOf(placed, "v", 10), false, 0, true));
    items.push(...thicknessNotes(placed, taken, area));
  }

  const { spot, scale: isoScale, w: iw, h: ih } = plan.iso;
  const isoView: Placed = {
    view: project(iso, isoScale, { hidden: false }),
    x: (spot.x0 + spot.x1 - iw) / 2,
    y: (spot.y0 + CAPTION_H + spot.y1 - ih) / 2,
    scale: isoScale,
  };
  items.push(...linesOf(isoView));
  if (numbered) {
    const b = balloons(isoView, spec.numbers!, {
      x0: spot.x0 + 1,
      x1: spot.x1 - 1,
      y0: spot.y0 + CAPTION_H,
      y1: spot.y1,
    });
    items.push(...b.items);
    if (b.skipped.length > 0) {
      const list = b.skipped.length > 12 ? `${b.skipped.slice(0, 12).join(", ")}...` : b.skipped.join(", ");
      warnings.push(`Số chi tiết ${list} không ghi được trên hình trục đo vì bị che hoặc hết chỗ. Xem trong bảng kê.`);
    }
  }
  items.push(...caption((spot.x0 + spot.x1) / 2, isoView.y - 6.5, isoName, scaleLabel(isoScale)));
  return { items, scale, warnings };
}

/** Gộp các hạng mục giống hệt nhau thành một dòng có số lượng */
function groupSame(parts: DrawingPart[], model: PreparedModel) {
  const groups: { part: DrawingPart; members: number[]; model: PreparedModel; frame: Frame }[] = [];
  const seen = new Map<string, number>();
  parts.forEach((part, i) => {
    const meshes = model.meshes.filter((m) => m.part === i);
    if (meshes.length === 0) return;
    const one = { ...model, meshes };
    const size = sizeIn(one, WORLD);
    const faces = meshes.reduce((s, m) => s + m.tri.length, 0);
    const key = [...size.map((s) => Math.round(s * 2)), faces, meshes.length, part.spec ?? ""].join("|");
    const at = seen.get(key);
    if (at !== undefined) groups[at].members.push(i);
    else {
      seen.set(key, groups.length);
      groups.push({ part, members: [i], model: one, frame: chooseFrame(one, part.sources) });
    }
  });
  return groups;
}

/** Nhường luồng chính để màn hình kịp cập nhật tiến độ */
const breathe = () => new Promise<void>((done) => setTimeout(done, 0));

export async function buildDrawingSet(
  req: DrawingRequest,
  opts: DrawingOptions,
  onProgress: (done: number, total: number, name: string) => void = () => {},
  signal?: { aborted: boolean }
): Promise<Sheet[]> {
  // Tờ trả về chưa có khung và khung tên, xem finishSheets
  type Draft = Omit<Sheet, "number" | "w" | "h" | "paper" | "frame">;
  const drafts: Draft[] = [];
  const stop = () => {
    if (signal?.aborted) throw new DOMException("Đã dừng", "AbortError");
  };
  const [W, H] = PAPERS[opts.paper];
  const clean = (list: DrawingPart[]) => list.filter((p) => p.sources.length > 0);
  const overall = clean(req.overall);
  const details = clean(req.details);
  const nothing = () => new Error("Phần đã chọn không có bề mặt nào để vẽ. Hãy chọn khối khác rồi dàn lại.");
  if (overall.length + details.length === 0) throw nothing();
  onProgress(0, 1, "Đọc mô hình");
  await breathe();

  const rowOf = (g: ReturnType<typeof groupSame>[number], no: number): Row => ({
    no,
    name: g.part.name,
    size: g.frame.size.map(formatMm).join(" × "),
    qty: g.members.length,
    spec: g.part.spec ?? "",
  });

  const detailModel = details.length > 0 ? prepareModel(details, opts.creaseDeg) : null;
  const detailGroups = detailModel ? groupSame(details, detailModel) : [];
  if (overall.length + detailGroups.length === 0) throw nothing();
  const total = detailGroups.length + (overall.length > 0 ? 1 : 0);
  let done = 0;
  /** Số chi tiết trên tờ tổng thể, dùng lại cho tờ chi tiết của cùng hạng mục */
  const numberOf = new Map<string, number>();

  if (overall.length > 0) {
    stop();
    onProgress(done, total, req.overallTitle);
    await breathe();
    const model = prepareModel(overall, opts.creaseDeg);
    if (model.meshes.length === 0) throw nothing();
    const groups = groupSame(overall, model);
    const rows = groups.map((g, i) => rowOf(g, i + 1));
    groups.forEach((g, i) => g.members.forEach((m) => numberOf.set(overall[m].id, i + 1)));
    const numbers = new Map(groups.flatMap((g, i) => g.members.slice(0, 1).map((m) => [m, i + 1] as [number, number])));
    // Bảng kê dài thì sang tờ riêng để hình không bị ép nhỏ
    const bomElsewhere = rows.length * BOM_H > (H - 80) * 0.4;
    const drawn = drawViews(
      {
        id: "overall",
        title: req.overallTitle,
        model,
        frame: { main: WORLD, mainLabel: "MẶT ĐỨNG", sideLabel: "", flat: false, size: sizeIn(model, WORLD) },
        rows: rows.length > 1 ? rows : [],
        numbers,
        hidden: false,
        section: false,
        bomElsewhere,
      },
      opts
    );
    drafts.push({ id: "overall", title: req.overallTitle, ...drawn });
    if (bomElsewhere) {
      const roomH = H - FRAME - titleTop(opts.paper) - 16;
      const width = W - FRAME_LEFT - FRAME - 10;
      let page: Row[] = [];
      let used = BOM_H;
      const flush = () => {
        if (page.length === 0) return;
        const probe = bomItems(page, FRAME_LEFT + 5, 0, width, false, 4);
        const y = H - FRAME - 8 - probe.h;
        drafts.push({
          id: `bom-${drafts.length}`,
          title: "Bảng kê chi tiết",
          scale: 0,
          items: bomItems(page, FRAME_LEFT + 5, y, width, false, 4).items,
          warnings: [],
        });
        page = [];
        used = BOM_H;
      };
      for (const r of rows) {
        const h = bomItems([r], 0, 0, width, false, 4).h - BOM_H;
        if (used + h > roomH) flush();
        page.push(r);
        used += h;
      }
      flush();
    }
    done++;
  }

  let nextNumber = Math.max(0, ...numberOf.values());
  for (const g of detailGroups) {
    stop();
    onProgress(done, total, g.part.name);
    await breathe();
    const drawn = drawViews(
      { id: g.part.id, title: g.part.name, model: g.model, frame: g.frame, rows: [rowOf(g, numberOf.get(g.part.id) ?? ++nextNumber)], hidden: opts.hidden, section: opts.section },
      opts
    );
    drafts.push({ id: g.part.id, title: g.part.name, ...drawn });
    done++;
  }
  // Hạng mục không có mặt nào thì không vẽ được: phải nói rõ, không được lặng lẽ thiếu tờ
  const drawnIds = new Set(detailGroups.flatMap((g) => g.members.map((m) => details[m].id)));
  const missing = [...new Set(req.details.filter((p) => !drawnIds.has(p.id)).map((p) => p.name))];
  if (missing.length > 0 && drafts.length > 0) {
    const names = missing.slice(0, 3).join(", ") + (missing.length > 3 ? "..." : "");
    drafts[0].warnings.unshift(`Không có tờ cho ${missing.length} hạng mục vì không có bề mặt nào: ${names}.`);
  }
  onProgress(total, total, "");

  return drafts.map((d) => ({ ...d, w: W, h: H, paper: opts.paper, number: "", frame: [] }));
}

/** Gắn khung và khung tên cho cả bộ. Tách riêng để sửa chữ trong khung tên mà không phải chiếu lại mô hình */
export function finishSheets(bodies: Sheet[], opts: Pick<DrawingOptions, "info" | "angle">): Sheet[] {
  return bodies.map((sheet, i) => {
    const number = `${opts.info.prefix.trim() || "BV"}-${String(i + 1).padStart(2, "0")}`;
    return {
      ...sheet,
      number,
      frame: [
        ...frameItems(sheet.paper),
        ...titleBlockItems(opts.info, {
          title: sheet.title,
          number,
          scale: sheet.scale,
          paper: sheet.paper,
          index: i + 1,
          total: bodies.length,
          angle: opts.angle,
        }),
      ],
    };
  });
}
