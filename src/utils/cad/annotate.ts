import { arcOf, boundsOf, type CadPath, type CadPoint } from "../cncGeometry";
import type { ProjectedView } from "./project";
import { DIM_TEXT, formatMm, textWidth, type DimItem, type Item, type LayerId } from "./sheet";

/** Hình chiếu đã đặt lên giấy: điểm thật (mm) đổi ra điểm trên giấy */
export interface Placed {
  view: ProjectedView;
  /** Góc dưới trái của hình trên giấy */
  x: number;
  y: number;
  scale: number;
}
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const overlaps = (a: Box, b: Box, gap = 0) =>
  a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;

const onPaper = (p: Placed, q: { x: number; y: number }): CadPoint => ({
  x: p.x + q.x / p.scale,
  y: p.y + q.y / p.scale,
});

/** Nét của hình chiếu, đúng lớp nét thấy, khuất, vết cắt */
export function viewItems(p: Placed): Item[] {
  const out: Item[] = [];
  const add = (layer: LayerId, drawn: ProjectedView["visible"]) => {
    for (const c of drawn.circles) {
      const at = onPaper(p, { x: c.cx, y: c.cy });
      out.push({ t: "circle", layer, cx: at.x, cy: at.y, r: c.r / p.scale });
    }
    for (const path of drawn.paths) {
      out.push({
        t: "path",
        layer,
        closed: path.closed,
        points: path.points.map((q) => ({ ...onPaper(p, q), ...(q.bulge ? { bulge: q.bulge } : {}) })),
      });
    }
  };
  const { view } = p;
  add("NET_KHUAT", view.hidden);
  add("NET_THAY", view.visible);
  add("NET_THAY", view.holes);
  add("NET_BAO", view.outline);
  view.cuts.forEach((face) => {
    const loops = [...face.outlines, ...face.holes];
    out.push({
      t: "hatch",
      layer: "GACH_MAT_CAT",
      loops: loops.map((l) => l.points.map((q) => onPaper(p, q))),
      // Hai chi tiết cạnh nhau gạch ngược chiều để phân biệt
      angle: face.part % 2 === 0 ? 45 : 135,
      gap: 1.6 + (face.part % 3) * 0.5,
    });
    add("NET_BAO", { paths: loops, circles: [] });
  });
  return out;
}

/** TCVN 8: hai nét song song không được gần nhau hơn mức này, mm trên giấy */
const MIN_GAP = 0.7;

/**
 * Lược các cạnh nằm quá sát một cạnh dài hơn đã vẽ, để cửa chớp, lam, viền gạch ở tỷ lệ nhỏ không dồn thành mảng đen.
 * Chỉ dùng cho tờ tổng thể; tờ chi tiết phải còn đủ mọi cạnh vì người dùng cắt theo tờ đó.
 */
export function dropCrowded(items: Item[]): Item[] {
  interface Edge { item: number; k: number; a: CadPoint; b: CadPoint; len: number }
  const edges: Edge[] = [];
  const keep = new Set<string>();
  items.forEach((it, item) => {
    if (it.t !== "path" || (it.layer !== "NET_THAY" && it.layer !== "NET_BAO")) return;
    const n = it.closed ? it.points.length : it.points.length - 1;
    for (let k = 0; k < n; k++) {
      const a = it.points[k];
      const b = it.points[(k + 1) % it.points.length];
      if (a.bulge) keep.add(`${item}:${k}`);
      else edges.push({ item, k, a, b, len: Math.hypot(b.x - a.x, b.y - a.y) });
    }
  });
  edges.sort((p, q) => q.len - p.len);

  const cells = new Map<string, { x: number; y: number; dx: number; dy: number }[]>();
  const cellOf = (x: number, y: number) => `${Math.floor(x / MIN_GAP)},${Math.floor(y / MIN_GAP)}`;
  const STEP = MIN_GAP / 2;
  for (const e of edges) {
    if (e.len < 1e-6) continue;
    const dx = (e.b.x - e.a.x) / e.len;
    const dy = (e.b.y - e.a.y) / e.len;
    const count = Math.max(1, Math.ceil(e.len / STEP));
    const at = (i: number) => ({ x: e.a.x + (e.b.x - e.a.x) * ((i + 0.5) / count), y: e.a.y + (e.b.y - e.a.y) * ((i + 0.5) / count) });
    let crowded = 0;
    for (let i = 0; i < count; i++) {
      const p = at(i);
      let hit = false;
      for (let u = -1; u <= 1 && !hit; u++)
        for (let v = -1; v <= 1 && !hit; v++)
          for (const o of cells.get(cellOf(p.x + u * MIN_GAP, p.y + v * MIN_GAP)) ?? []) {
            // Cùng hướng (lệch dưới 12 độ), và khoảng cách vuông góc dưới mức cho phép
            if (Math.abs(o.dx * dx + o.dy * dy) < 0.978) continue;
            const along = (p.x - o.x) * o.dx + (p.y - o.y) * o.dy;
            const across = Math.abs((p.x - o.x) * o.dy - (p.y - o.y) * o.dx);
            if (Math.abs(along) <= STEP && across < MIN_GAP - 1e-6) {
              hit = true;
              break;
            }
          }
      if (hit) crowded++;
    }
    if (crowded / count >= 0.6) continue;
    keep.add(`${e.item}:${e.k}`);
    for (let i = 0; i < count; i++) {
      const p = at(i);
      const key = cellOf(p.x, p.y);
      const list = cells.get(key);
      if (list) list.push({ ...p, dx, dy });
      else cells.set(key, [{ ...p, dx, dy }]);
    }
  }

  return items.flatMap((it, item): Item[] => {
    if (it.t !== "path" || (it.layer !== "NET_THAY" && it.layer !== "NET_BAO")) return [it];
    const n = it.closed ? it.points.length : it.points.length - 1;
    const kept = Array.from({ length: n }, (_, k) => keep.has(`${item}:${k}`));
    if (kept.every(Boolean)) return [it];
    // Đường kín bị đứt thì bắt đầu ngay sau chỗ đứt, để các đoạn còn lại vẫn liền nhau
    const from = it.closed ? kept.indexOf(false) + 1 : 0;
    const out: Item[] = [];
    let run: CadPoint[] = [];
    const flush = () => {
      if (run.length > 1) out.push({ ...it, closed: false, points: run });
      run = [];
    };
    for (let i = 0; i < n; i++) {
      const k = (from + i) % n;
      if (!kept[k]) {
        flush();
        continue;
      }
      if (run.length === 0) run.push(it.points[k]);
      run.push(it.points[(k + 1) % it.points.length]);
    }
    flush();
    return out;
  });
}

interface Break {
  at: number;
  weight: number;
}

/**
 * Vị trí đáng ghi kích thước dọc theo một phương: chỗ có cạnh dài vuông góc với phương đó và tâm lỗ.
 * Chỉ giữ những chỗ đủ xa nhau để chữ số đọc được.
 */
export function breaksOf(p: Placed, dir: "h" | "v", maxCount: number): number[] {
  const { view, scale } = p;
  const size = dir === "h" ? view.width : view.height;
  const cross = dir === "h" ? view.height : view.width;
  const found: Break[] = [];
  const put = (at: number, weight: number) => {
    const near = found.find((b) => Math.abs(b.at - at) < Math.max(0.6, scale * 0.25));
    if (near) near.weight += weight;
    else found.push({ at, weight });
  };
  const edges = (paths: CadPath[]) => {
    for (const { points, closed } of paths) {
      for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        if (a.bulge) continue;
        const along = dir === "h" ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
        const len = dir === "h" ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x);
        if (along > 0.5 || len < Math.max(cross * 0.08, scale * 3)) continue;
        put(dir === "h" ? (a.x + b.x) / 2 : (a.y + b.y) / 2, len);
      }
    }
  };
  edges(view.outline.paths);
  edges(view.visible.paths);
  edges(view.holes.paths);
  for (const c of view.cuts) edges([...c.outlines, ...c.holes]);
  for (const c of view.holes.circles) put(dir === "h" ? c.cx : c.cy, cross);
  const kept = [0, size];
  const room = (gap: number) => gap / scale >= textWidth(formatMm(gap), DIM_TEXT) + 1.6;
  for (const b of found.sort((x, y) => y.weight - x.weight)) {
    if (kept.length - 2 >= maxCount) break;
    if (b.at < 0.6 || b.at > size - 0.6) continue;
    if (kept.every((k) => room(Math.abs(k - b.at)))) kept.push(b.at);
  }
  return kept.length > 2 ? kept.sort((x, y) => x - y) : [];
}

export const FIRST_ROW = 9;
export const NEXT_ROW = 7;

/** Một hàng kích thước chuỗi và kích thước tổng, đặt dưới hình (h) hoặc bên trái hình (v) */
export function dimensionRows(
  p: Placed,
  dir: "h" | "v",
  chain: number[],
  overall: boolean,
  /** Đẩy cả hàng ra xa hình thêm, ví dụ để chừa chỗ cho dấu mặt cắt */
  push = 0,
  /** Đặt bên phải hình thay vì bên trái (chỉ dùng cho kích thước đứng) */
  after = false
): DimItem[] {
  const out: DimItem[] = [];
  const size = dir === "h" ? p.view.width : p.view.height;
  const edge = dir === "h" ? p.y : after ? p.x + p.view.width / p.scale : p.x;
  const start = dir === "h" ? p.x : p.y;
  const add = (from: number, to: number, row: number) => {
    const gap = FIRST_ROW + push + row * NEXT_ROW;
    const at = after ? edge + gap : edge - gap;
    const point = (s: number): CadPoint =>
      dir === "h" ? { x: start + s / p.scale, y: edge } : { x: edge, y: start + s / p.scale };
    out.push({ t: "dim", dir, a: point(from), b: point(to), at, value: to - from, text: formatMm(to - from) });
  };
  for (let i = 0; i + 1 < chain.length; i++) add(chain[i], chain[i + 1], 0);
  if (overall) add(0, size, chain.length > 0 ? 1 : 0);
  return out;
}

/** Chỗ mà chữ số và đường kích thước chiếm, để chữ khác không đè lên */
export function dimBoxes(d: DimItem): Box[] {
  const w = textWidth(d.text, DIM_TEXT) / 2;
  const [mx, my] = [(d.a.x + d.b.x) / 2, (d.a.y + d.b.y) / 2];
  return d.dir === "h"
    ? [
        { x0: mx - w, x1: mx + w, y0: d.at, y1: d.at + DIM_TEXT + 1 },
        { x0: d.a.x, x1: d.b.x, y0: d.at - 0.3, y1: d.at + 0.3 },
      ]
    : [
        { x0: d.at - DIM_TEXT - 1, x1: d.at, y0: my - w, y1: my + w },
        { x0: d.at - 0.3, x1: d.at + 0.3, y0: d.a.y, y1: d.b.y },
      ];
}

export type Line = [ax: number, ay: number, bx: number, by: number];

/** Đoạn thẳng có đi qua hộp không */
export function crosses([ax, ay, bx, by]: Line, b: Box): boolean {
  let [t0, t1] = [0, 1];
  for (const [p, d, lo, hi] of [[ax, bx - ax, b.x0, b.x1], [ay, by - ay, b.y0, b.y1]]) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return false;
      continue;
    }
    const [u, v] = [(lo - p) / d, (hi - p) / d];
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return false;
  }
  return true;
}

/** Mọi nét của hình trên giấy, để chữ chú thích tìm chỗ trống */
function inkOf(p: Placed): Line[] {
  const { view } = p;
  const out: Line[] = [];
  const trace = (pts: CadPoint[], closed: boolean) => {
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
      const [a, b] = [onPaper(p, pts[i]), onPaper(p, pts[(i + 1) % pts.length])];
      out.push([a.x, a.y, b.x, b.y]);
    }
  };
  for (const { paths, circles } of [view.outline, view.visible, view.holes, view.hidden]) {
    for (const c of paths) trace(c.points, c.closed);
    for (const c of circles) {
      trace(Array.from({ length: 24 }, (_, i) => ({ x: c.cx + c.r * Math.cos((i * Math.PI) / 12), y: c.cy + c.r * Math.sin((i * Math.PI) / 12) })), true);
    }
  }
  for (const c of view.cuts) for (const l of [...c.outlines, ...c.holes]) trace(l.points, true);
  return out;
}

/** Đường dẫn từ mép (theo hướng ra ngoài) tới dòng chữ, tránh các chữ đã có và tránh đè lên nét vẽ */
function leaderItems(aim: (angle: number) => CadPoint, text: string, taken: Box[], area: Box, ink: Line[]): Item[] {
  const w = textWidth(text, DIM_TEXT);
  const angles = [45, 135, 315, 225, 20, 160];
  let best: { box: Box; from: CadPoint; bend: CadPoint; right: boolean; hits: number } | null = null;
  for (const reach of [7, 12, 18, 26]) {
    for (const deg of angles) {
      const a = (deg * Math.PI) / 180;
      const from = aim(a);
      const bend = { x: from.x + Math.cos(a) * reach, y: from.y + Math.sin(a) * reach };
      const right = Math.cos(a) > 0;
      const x0 = right ? bend.x : bend.x - w - 2;
      const box = { x0, y0: bend.y - 0.4, x1: x0 + w + 2, y1: bend.y + DIM_TEXT + 1.4 };
      const lead: Line = [from.x, from.y, bend.x, bend.y];
      let hits = taken.filter((t) => overlaps(t, box, 0.6)).length + taken.filter((t) => crosses(lead, t)).length * 0.5;
      if (ink.some((l) => crosses(l, box))) hits += 0.4;
      if (box.x0 < area.x0 || box.x1 > area.x1 || box.y0 < area.y0 || box.y1 > area.y1) hits += 10;
      if (!best || hits < best.hits) best = { box, from, bend, right, hits };
      if (hits === 0) break;
    }
    if (best?.hits === 0) break;
  }
  if (!best || best.hits >= 10) return [];
  const { box, from, bend, right } = best;
  taken.push(box);
  const dir = Math.atan2(bend.y - from.y, bend.x - from.x);
  const wing = (s: number) => ({
    x: from.x + Math.cos(dir + s * 0.17) * 2.6,
    y: from.y + Math.sin(dir + s * 0.17) * 2.6,
  });
  return [
    {
      t: "path",
      layer: "KICH_THUOC",
      closed: false,
      points: [from, bend, { x: right ? box.x1 : box.x0, y: bend.y }],
    },
    { t: "solid", layer: "KICH_THUOC", points: [from, wing(1), wing(-1)] },
    { t: "text", layer: "KICH_THUOC", x: (box.x0 + box.x1) / 2, y: bend.y + 0.8, h: DIM_TEXT, text, align: "c" }
  ];
}

const many = (n: number, s: string) => (n > 1 ? `${n}×${s}` : s);
const groupBy = <T,>(list: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    const g = m.get(k);
    if (g) g.push(x);
    else m.set(k, [x]);
  }
  return [...m.values()];
};

/** Bề dày các tấm bị cắt qua trên hình cắt */
export function thicknessNotes(p: Placed, taken: Box[], area: Box): Item[] {
  const ink = inkOf(p);
  const thin = p.view.cuts
    .flatMap((c) => c.outlines)
    .map((o) => ({ o, b: boundsOf([o]) }))
    .map(({ b }) => ({ b, t: Math.min(b.maxX - b.minX, b.maxY - b.minY), long: Math.max(b.maxX - b.minX, b.maxY - b.minY) }))
    .filter(({ t, long }) => t <= 60 && long > t * 4 && long / p.scale > 4)
    .sort((x, y) => y.long - x.long);
  return groupBy(thin, ({ t }) => formatMm(t))
    .slice(0, 4)
    .flatMap(([{ b, t }]) =>
      leaderItems(
        () => onPaper(p, { x: b.minX + (b.maxX - b.minX) * 0.5, y: b.minY + (b.maxY - b.minY) * 0.62 }),
        `Dày ${formatMm(t)}`,
        taken,
        area,
        ink
      )
    );
}

/** Đường tâm lỗ tròn, chú thích đường kính, bán kính góc bo và cỡ lỗ chữ nhật */
export function holeNotes(p: Placed, taken: Box[], area: Box): Item[] {
  const out: Item[] = [];
  const { view, scale } = p;
  const paper = (r: number) => r / scale;
  const ink = inkOf(p);
  const leader = (aim: (angle: number) => CadPoint, text: string) => out.push(...leaderItems(aim, text, taken, area, ink));
  for (const c of [...view.holes.circles, ...view.visible.circles, ...view.outline.circles]) {
    const at = onPaper(p, { x: c.cx, y: c.cy });
    const r = paper(c.r);
    if (r < 0.9) continue;
    const k = r + 2;
    out.push(
      { t: "path", layer: "DUONG_TAM", closed: false, points: [{ x: at.x - k, y: at.y }, { x: at.x + k, y: at.y }] },
      { t: "path", layer: "DUONG_TAM", closed: false, points: [{ x: at.x, y: at.y - k }, { x: at.x, y: at.y + k }] }
    );
  }

  const circles = [...view.outline.circles, ...view.holes.circles, ...view.visible.circles].filter((c) => paper(c.r) >= 0.5);
  for (const same of groupBy(circles, (c) => formatMm(c.r * 2)).slice(0, 8)) {
    const c = same.reduce((a, b) => (b.cx + b.cy > a.cx + a.cy ? b : a));
    const at = onPaper(p, { x: c.cx, y: c.cy });
    leader(
      (a) => ({ x: at.x + Math.cos(a) * paper(c.r), y: at.y + Math.sin(a) * paper(c.r) }),
      many(same.length, `Ø${formatMm(c.r * 2)}`)
    );
  }
  const slots = view.holes.paths.filter((h) => h.points.length === 4 && h.points.every((q) => !q.bulge)).map((h) => boundsOf([h]));
  const wh = (b: ReturnType<typeof boundsOf>) => `${formatMm(b.maxX - b.minX)}×${formatMm(b.maxY - b.minY)}`;
  for (const same of groupBy(slots.filter((b) => paper(Math.min(b.maxX - b.minX, b.maxY - b.minY)) >= 2), wh).slice(0, 5)) {
    const b = same[0];
    const c = onPaper(p, { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
    const [hw, hh] = [paper(b.maxX - b.minX) / 2, paper(b.maxY - b.minY) / 2];
    leader(
      (a) => ({ x: c.x + Math.sign(Math.cos(a)) * hw, y: c.y + Math.sign(Math.sin(a)) * hh }),
      many(same.length, wh(b))
    );
  }
  const fillets: { r: number; mid: CadPoint; out: number }[] = [];
  for (const { points } of view.outline.paths) {
    points.forEach((q, i) => {
      if (!q.bulge) return;
      const sweep = Math.abs(4 * Math.atan(q.bulge));
      // Chỉ ghi góc bo: cung quanh 90 độ. Đường cong tự do không ghi bán kính từng đoạn
      if (sweep < 1.2 || sweep > 1.95) return;
      const next = points[(i + 1) % points.length];
      const { cx, cy, r } = arcOf(q, next);
      if (paper(r) < 1) return;
      const a = Math.atan2((q.y + next.y) / 2 - cy, (q.x + next.x) / 2 - cx);
      fillets.push({ r, mid: onPaper(p, { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }), out: a });
    });
  }
  for (const same of groupBy(fillets, (f) => formatMm(f.r)).slice(0, 4)) {
    const f = same.reduce((a, b) => (b.mid.x + b.mid.y > a.mid.x + a.mid.y ? b : a));
    leader(() => f.mid, many(same.length, `R${formatMm(f.r)}`));
  }
  return out;
}

/** Tên hình và tỷ lệ, gạch chân, đặt giữa phía dưới hình */
export const CAPTION_TEXT = 3.5;
export function caption(cx: number, y: number, name: string, scale: string): Item[] {
  const h = CAPTION_TEXT;
  const w = textWidth(name, h, true);
  return [
    { t: "text", layer: "CHU", x: cx, y, h, text: name, align: "c", bold: true },
    { t: "path", layer: "CHU", closed: false, points: [{ x: cx - w / 2 - 1, y: y - 1.3 }, { x: cx + w / 2 + 1, y: y - 1.3 }] },
    { t: "text", layer: "CHU", x: cx, y: y - 5.1, h: 2.5, text: `TL ${scale}`, align: "c" },
  ];
}

export const BALLOON_R = 3.4;
/** Số chi tiết đặt thành hai cột hai bên hình, đường dẫn không cắt nhau vì xếp theo chiều cao */
export function balloons(p: Placed, numbers: Map<number, number>, area: Box): { items: Item[]; skipped: number[] } {
  const spots = [...p.view.anchors]
    .filter(([part]) => numbers.has(part))
    .map(([part, at]) => ({ no: numbers.get(part)!, part, at: onPaper(p, at) }));
  const skipped = [...numbers].filter(([part]) => !p.view.anchors.has(part)).map(([, no]) => no);
  const pitch = BALLOON_R * 2 + 1;
  const room = Math.max(1, Math.floor((area.y1 - area.y0) / pitch));
  if (spots.length > room * 2) {
    // Hết chỗ thì ưu tiên hạng mục lớn
    const size = (part: number) => {
      const b = p.view.boxes.get(part);
      return b ? (b.maxX - b.minX) * (b.maxY - b.minY) : 0;
    };
    spots.sort((a, b) => size(b.part) - size(a.part));
    skipped.push(...spots.splice(room * 2).map((s) => s.no));
  }
  spots.sort((a, b) => a.at.x - b.at.x);
  const half = Math.min(room, Math.max(spots.length - room, Math.ceil(spots.length / 2)));
  const items: Item[] = [];
  const column = (list: typeof spots, x: number) => {
    list.sort((a, b) => a.at.y - b.at.y);
    // Đẩy các số ra xa nhau vừa đủ, bắt đầu từ độ cao của điểm được chỉ
    const ys = list.map((s) => Math.min(Math.max(s.at.y, area.y0 + BALLOON_R), area.y1 - BALLOON_R));
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + pitch);
    const over = ys.length > 0 ? ys[ys.length - 1] - (area.y1 - BALLOON_R) : 0;
    if (over > 0) {
      ys[ys.length - 1] -= over;
      for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - pitch);
    }
    // Hai đường dẫn còn cắt nhau thì đổi chỗ hai số. Mỗi lần đổi tổng chiều dài ngắn lại nên chắc chắn dừng.
    const turn = (a: CadPoint, b: CadPoint, c: CadPoint) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    for (let changed = true, guard = 0; changed && guard < 200; guard++) {
      changed = false;
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const [a, b, c, d] = [{ x, y: ys[i] }, list[i].at, { x, y: ys[j] }, list[j].at];
          if (turn(a, b, c) * turn(a, b, d) >= 0 || turn(c, d, a) * turn(c, d, b) >= 0) continue;
          [list[i], list[j]] = [list[j], list[i]];
          changed = true;
        }
    }
    list.forEach((s, i) => {
      const c = { x, y: ys[i] };
      const d = Math.hypot(s.at.x - c.x, s.at.y - c.y) || 1;
      const from = { x: c.x + ((s.at.x - c.x) / d) * BALLOON_R, y: c.y + ((s.at.y - c.y) / d) * BALLOON_R };
      const dot = Array.from({ length: 8 }, (_, k) => ({
        x: s.at.x + 0.5 * Math.cos((k * Math.PI) / 4),
        y: s.at.y + 0.5 * Math.sin((k * Math.PI) / 4),
      }));
      items.push(
        { t: "circle", layer: "SO_CHI_TIET", cx: c.x, cy: c.y, r: BALLOON_R },
        { t: "text", layer: "SO_CHI_TIET", x: c.x, y: c.y - 1.25, h: 2.5, text: String(s.no), align: "c", bold: true },
        { t: "path", layer: "SO_CHI_TIET", closed: false, points: [from, s.at] },
        { t: "solid", layer: "SO_CHI_TIET", points: dot }
      );
    });
  };
  column(spots.slice(0, half), area.x0 + BALLOON_R);
  column(spots.slice(half), area.x1 - BALLOON_R);
  return { items, skipped: skipped.sort((a, b) => a - b) };
}

/** Vết mặt phẳng cắt A-A trên hình đứng: hai đầu nét đậm, mũi tên chỉ hướng nhìn và chữ cái */
export function sectionMark(p: Placed, at: number, toRight: boolean): Item[] {
  const x = p.x + at / p.scale;
  const y0 = p.y;
  const y1 = p.y + p.view.height / p.scale;
  const s = toRight ? 1 : -1;
  const end = (y: number, up: number): Item[] => [
    { t: "path", layer: "MAT_CAT", closed: false, points: [{ x, y: y + up * 1 }, { x, y: y + up * 6 }] },
    { t: "path", layer: "MAT_CAT", closed: false, points: [{ x, y: y + up * 5 }, { x: x + s * 5, y: y + up * 5 }] },
    {
      t: "solid",
      layer: "MAT_CAT",
      points: [
        { x: x + s * 6.5, y: y + up * 5 },
        { x: x + s * 3.5, y: y + up * 5 + 0.7 },
        { x: x + s * 3.5, y: y + up * 5 - 0.7 },
      ],
    },
    { t: "text", layer: "MAT_CAT", x: x - s * 2.6, y: y + up * 5 - 1.7, h: 3.5, text: "A", align: "c", bold: true },
  ];
  return [
    ...end(y1, 1),
    { t: "path", layer: "DUONG_TAM", closed: false, points: [{ x, y: y0 }, { x, y: y1 }] },
    ...end(y0, -1),
  ];
}
