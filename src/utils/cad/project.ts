import {
  PointIds,
  SegIndex,
  areaOf,
  asCircle,
  boundsOf,
  contoursOf,
  dropFlatPoints,
  joinSegments,
  meshEdges,
  shadowRings,
  uncovered,
  withArcs,
  type Basis,
  type CadBounds,
  type CadCircle,
  type CadPath,
  type MeshEdge,
  type Seg,
  type TriangleSource,
} from "../cncGeometry";
import { FillRule, union, type Path64 } from "../../vendor/clipper2.min.mjs";

/**
 * Hình chiếu vuông góc có phân biệt nét thấy và nét khuất, mọi số đo là mm thật.
 *
 * Cách làm: lấy mọi cạnh gãy và cạnh rìa của mặt cong, rồi hỏi từng đoạn nhỏ xem có tam giác nào
 * nằm trước nó theo hướng nhìn hay không. Chỗ đổi từ thấy sang khuất được dò chính xác bằng chia đôi.
 */

export interface PartInput {
  id: string;
  name: string;
  sources: TriangleSource[];
}

interface PreparedMesh {
  part: number;
  /** x y z của từng đỉnh khác nhau */
  xyz: Float64Array;
  tri: Int32Array;
  edges: MeshEdge[];
}

export interface PreparedModel {
  parts: { id: string; name: string }[];
  meshes: PreparedMesh[];
  triangles: number;
}

const WELD = 0.01;
const K26 = 2 ** 26;
const K27 = 2 ** 27;

/** Quá số này thì trình duyệt dễ hết bộ nhớ: báo người dùng chọn ít hơn thay vì để app treo */
export const MAX_TRIANGLES = 3_000_000;

export const tooHeavy = () =>
  new Error(`Phần đã chọn quá nặng (hơn ${MAX_TRIANGLES / 1e6} triệu mặt lưới). Hãy chọn ít hạng mục hơn rồi dàn lại.`);

/** Tổng diện tích mặt (mm²). Khối chỉ có tam giác bẹp thành một đường thì bằng 0 */
function areaIn(t: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < t.length && sum < 1; i += 9) {
    const [ax, ay, az] = [t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]];
    const [bx, by, bz] = [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]];
    sum += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
  }
  return sum;
}

export function prepareModel(parts: PartInput[], creaseDeg: number): PreparedModel {
  const meshes: PreparedMesh[] = [];
  let triangles = 0;
  parts.forEach((part, index) => {
    for (const read of part.sources) {
      const t = read();
      triangles += t.length / 9;
      if (triangles > MAX_TRIANGLES) {
        throw tooHeavy();
      }
      if (areaIn(t) < 1) continue;
      const lo = [Infinity, Infinity, Infinity];
      for (let i = 0; i < t.length; i++) if (t[i] < lo[i % 3]) lo[i % 3] = t[i];
      const flat = new PointIds();
      const firstAt: number[] = [];
      const solid = new PointIds();
      const tri = new Int32Array(t.length / 3);
      for (let i = 0, k = 0; i < t.length; i += 3, k++) {
        const f = flat.get(Math.round((t[i] - lo[0]) / WELD) * K26 + Math.round((t[i + 1] - lo[1]) / WELD));
        const id = solid.get(f * K27 + Math.round((t[i + 2] - lo[2]) / WELD));
        if (id === firstAt.length) firstAt.push(i);
        tri[k] = id;
      }
      const xyz = new Float64Array(firstAt.length * 3);
      firstAt.forEach((o, id) => {
        xyz[id * 3] = t[o];
        xyz[id * 3 + 1] = t[o + 1];
        xyz[id * 3 + 2] = t[o + 2];
      });
      meshes.push({ part: index, xyz, tri, edges: meshEdges(t, tri, creaseDeg, true) });
    }
  });
  return { parts: parts.map(({ id, name }) => ({ id, name })), meshes, triangles };
}

/** Khung bao theo ba trục của hình chiếu */
export function extentsIn(model: PreparedModel, { u, v, n }: Basis): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { xyz } of model.meshes) {
    for (let i = 0; i < xyz.length; i += 3) {
      const p = [u, v, n].map((a) => xyz[i] * a.x + xyz[i + 1] * a.y + xyz[i + 2] * a.z);
      for (let k = 0; k < 3; k++) {
        if (p[k] < min[k]) min[k] = p[k];
        if (p[k] > max[k]) max[k] = p[k];
      }
    }
  }
  return { min, max };
}

export interface DrawnPaths {
  paths: CadPath[];
  circles: CadCircle[];
}

export interface CutFace {
  part: number;
  outlines: CadPath[];
  holes: CadPath[];
}

export interface ProjectedView {
  width: number;
  height: number;
  /** Rìa ngoài của hình, nét đậm */
  outline: DrawnPaths;
  /** Lỗ nhìn xuyên qua được */
  holes: DrawnPaths;
  /** Cạnh thấy bên trong */
  visible: DrawnPaths;
  hidden: DrawnPaths;
  /** Mặt vật liệu bị cắt qua (chỉ có ở hình cắt) */
  cuts: CutFace[];
  /** Một điểm nhìn thấy của từng hạng mục, để đặt số chi tiết */
  anchors: Map<number, { x: number; y: number }>;
  /** Khung bao của từng hạng mục trong hình */
  boxes: Map<number, CadBounds>;
}

export interface ProjectOptions {
  creaseDeg: number;
  /** Vẽ cả nét khuất */
  hidden: boolean;
  /** Mẫu số tỷ lệ: 20 nghĩa là 1:20. Chi tiết nhỏ hơn nét bút trên giấy sẽ được lược bớt */
  scale: number;
  /** Cắt bỏ phần nằm trước mặt phẳng này (khoảng cách dọc theo hướng nhìn, mm) */
  cutAt?: number;
}

/** Tam giác đã chiếu, tra theo ô vuông để biết điểm nào bị che */
class Occluders {
  private cells: Int32Array;
  private start: Int32Array;
  private readonly nx: number;
  private readonly ny: number;
  private readonly cell: number;
  private readonly top: Float32Array;
  constructor(
    private readonly t: Float64Array,
    private readonly count: number,
    w: number,
    h: number,
    private readonly eps: number
  ) {
    const side = Math.max(16, Math.min(420, Math.sqrt(count)));
    this.cell = Math.max(w, h, 1) / side;
    this.nx = Math.max(1, Math.ceil(w / this.cell) + 1);
    this.ny = Math.max(1, Math.ceil(h / this.cell) + 1);
    this.top = new Float32Array(count);
    this.start = new Int32Array(this.nx * this.ny + 1);
    for (let i = 0; i < count; i++) {
      const o = i * 9;
      this.top[i] = Math.max(t[o + 2], t[o + 5], t[o + 8]);
      this.each(i, (c) => this.start[c + 1]++);
    }
    for (let c = 0; c < this.nx * this.ny; c++) this.start[c + 1] += this.start[c];
    this.cells = new Int32Array(this.start[this.nx * this.ny]);
    const fill = this.start.slice();
    // Xếp tam giác gần mắt trước để dừng sớm
    const order = Int32Array.from({ length: count }, (_, i) => i).sort((a, b) => this.top[b] - this.top[a]);
    for (const i of order) this.each(i, (c) => (this.cells[fill[c]++] = i));
  }
  private each(i: number, fn: (cell: number) => void) {
    const { t, cell, nx, ny } = this;
    const o = i * 9;
    const x0 = Math.max(0, Math.floor(Math.min(t[o], t[o + 3], t[o + 6]) / cell - 1e-6));
    const x1 = Math.min(nx - 1, Math.floor(Math.max(t[o], t[o + 3], t[o + 6]) / cell + 1e-6));
    const y0 = Math.max(0, Math.floor(Math.min(t[o + 1], t[o + 4], t[o + 7]) / cell - 1e-6));
    const y1 = Math.min(ny - 1, Math.floor(Math.max(t[o + 1], t[o + 4], t[o + 7]) / cell + 1e-6));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fn(y * nx + x);
  }
  hides(x: number, y: number, z: number): boolean {
    const cx = Math.min(this.nx - 1, Math.max(0, Math.floor(x / this.cell)));
    const cy = Math.min(this.ny - 1, Math.max(0, Math.floor(y / this.cell)));
    const c = cy * this.nx + cx;
    const { t, eps } = this;
    for (let k = this.start[c]; k < this.start[c + 1]; k++) {
      const i = this.cells[k];
      if (this.top[i] <= z + eps) return false;
      const o = i * 9;
      const ax = t[o] - x;
      const ay = t[o + 1] - y;
      const bx = t[o + 3] - x;
      const by = t[o + 4] - y;
      const px = t[o + 6] - x;
      const py = t[o + 7] - y;
      // Tam giác đã quay ngược kim đồng hồ nên ba diện tích con phải cùng dương
      const wc = ax * by - ay * bx;
      const wa = bx * py - by * px;
      const wb = px * ay - py * ax;
      if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
      const sum = wa + wb + wc;
      if (sum <= 0) continue;
      if ((wa * t[o + 2] + wb * t[o + 5] + wc * t[o + 8]) / sum > z + eps) return true;
    }
    return false;
  }
}

const insideEvenOdd = (x: number, y: number, face: CutFace) => {
  let inside = false;
  for (const { points: p } of [...face.outlines, ...face.holes]) {
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if (p[i].y > y !== p[j].y > y && x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x) {
        inside = !inside;
      }
    }
  }
  return inside;
};

export function projectView(model: PreparedModel, basis: Basis, opts: ProjectOptions): ProjectedView {
  const { u, v, n } = basis;
  const { min, max } = extentsIn(model, basis);
  const [u0, v0] = min;
  const width = Math.max(max[0] - min[0], 0.1);
  const height = Math.max(max[1] - min[1], 0.1);
  const grid = Math.max(0.002, Math.max(width, height) / 6e7);
  const cutAt = opts.cutAt ?? Infinity;

  const tris: number[] = [];
  const cuts: CutFace[] = [];
  let rings: Path64[] = [];
  let ringLimit = 300;
  // Cạnh đã chiếu: ax ay az bx by bz, kèm số thứ tự hạng mục
  const raw: number[] = [];
  const rawPart: number[] = [];
  const boxes = new Map<number, CadBounds>();

  for (const mesh of model.meshes) {
    const { xyz, tri, edges, part } = mesh;
    const count = xyz.length / 3;
    const X = new Float64Array(count);
    const Y = new Float64Array(count);
    const Z = new Float64Array(count);
    let box = boxes.get(part);
    if (!box) boxes.set(part, (box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }));
    let nearest = -Infinity;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2]];
      X[i] = x * u.x + y * u.y + z * u.z - u0;
      Y[i] = x * v.x + y * v.y + z * v.z - v0;
      Z[i] = x * n.x + y * n.y + z * n.z;
      if (Z[i] > nearest) nearest = Z[i];
      if (Z[i] > cutAt) continue;
      if (X[i] < box.minX) box.minX = X[i];
      if (X[i] > box.maxX) box.maxX = X[i];
      if (Y[i] < box.minY) box.minY = Y[i];
      if (Y[i] > box.maxY) box.maxY = Y[i];
    }
    const sliced = nearest > cutAt + 1e-6;

    // Bóng của mesh để lấy rìa ngoài
    const xs: number[] = [];
    const ys: number[] = [];
    const flat = new PointIds((key) => {
      xs.push(Math.floor(key / K26));
      ys.push(key % K26);
    });
    const flatId = (x: number, y: number) => flat.get(Math.round(x / grid) * K26 + Math.round(y / grid));
    const shade: number[] = [];
    const slice: Seg[] = [];
    const put = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) => {
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-9) return;
      if (area > 0) tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      else tris.push(ax, ay, az, cx, cy, cz, bx, by, bz);
      shade.push(flatId(ax, ay), flatId(bx, by), flatId(cx, cy));
    };
    for (let i = 0; i < tri.length; i += 3) {
      const id = [tri[i], tri[i + 1], tri[i + 2]];
      const above = id.map((k) => Z[k] > cutAt);
      const out = above.filter(Boolean).length;
      if (out === 3) continue;
      if (out === 0) {
        const [a, b, c] = id;
        put(X[a], Y[a], Z[a], X[b], Y[b], Z[b], X[c], Y[c], Z[c]);
        continue;
      }
      // Giữ phần nằm sau mặt phẳng cắt và ghi lại vết cắt
      const keep: number[][] = [];
      const seam: number[][] = [];
      for (let k = 0; k < 3; k++) {
        const a = id[k];
        const b = id[(k + 1) % 3];
        if (!above[k]) keep.push([X[a], Y[a], Z[a]]);
        if (above[k] !== above[(k + 1) % 3]) {
          const f = (cutAt - Z[a]) / (Z[b] - Z[a]);
          const p = [X[a] + (X[b] - X[a]) * f, Y[a] + (Y[b] - Y[a]) * f, cutAt];
          keep.push(p);
          seam.push(p);
        }
      }
      for (let k = 1; k + 1 < keep.length; k++) {
        const [a, b, c] = [keep[0], keep[k], keep[k + 1]];
        put(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
      if (seam.length === 2) slice.push({ ax: seam[0][0], ay: seam[0][1], bx: seam[1][0], by: seam[1][1] });
    }
    for (const r of union(shadowRings(Int32Array.from(shade), xs, ys), FillRule.NonZero)) rings.push(r);
    if (slice.length > 0) {
      const loops = joinSegments(slice.filter((s) => Math.hypot(s.bx - s.ax, s.by - s.ay) > 1e-6), 0.05).filter(
        (c) => c.closed && Math.abs(areaOf(c.points)) > 1
      );
      if (loops.length > 0) {
        const merged = union(
          loops.map((l) => l.points.map((p) => ({ x: Math.round(p.x / grid), y: Math.round(p.y / grid) }))),
          FillRule.EvenOdd
        );
        const face = contoursOf(merged, grid);
        if (face.outlines.length > 0) {
          cuts.push({ part, ...face });
          for (const r of merged) rings.push(r);
        }
      }
    }
    if (rings.length > ringLimit) {
      rings = union(rings, FillRule.NonZero);
      ringLimit = Math.max(300, rings.length * 2);
    }

    for (const e of edges) {
      let [ax, ay, az, bx, by, bz] = [X[e.a], Y[e.a], Z[e.a], X[e.b], Y[e.b], Z[e.b]];
      if (e.sides) {
        // Cạnh trơn chỉ là nét vẽ khi cả hai mặt kề nằm về cùng một phía của nó trên hình
        const ex = bx - ax;
        const ey = by - ay;
        const s = e.sides;
        const side = (o: number) => {
          const dx = s[o] * u.x + s[o + 1] * u.y + s[o + 2] * u.z;
          const dy = s[o] * v.x + s[o + 1] * v.y + s[o + 2] * v.z;
          return ex * dy - ey * dx;
        };
        const [p, q] = [side(0), side(3)];
        // Mặt nằm dọc theo hướng nhìn (vách đứng khi nhìn từ trên) chỉ hiện thành một đường: đó cũng là nét vẽ
        const edgeOn = Math.hypot(ex, ey) * 0.02;
        const [flatP, flatQ] = [Math.abs(p) < edgeOn, Math.abs(q) < edgeOn];
        if (flatP === flatQ && (flatP || p * q <= 0)) continue;
      }
      if (sliced) {
        if (az > cutAt && bz > cutAt) continue;
        if (az > cutAt || bz > cutAt) {
          const f = (cutAt - az) / (bz - az);
          const p = [ax + (bx - ax) * f, ay + (by - ay) * f];
          if (az > cutAt) [ax, ay, az] = [p[0], p[1], cutAt];
          else [bx, by, bz] = [p[0], p[1], cutAt];
        }
      }
      if (Math.hypot(bx - ax, by - ay) < 1e-3) continue;
      raw.push(ax, ay, az, bx, by, bz);
      rawPart.push(part);
    }
  }

  const contours = contoursOf(union(rings, FillRule.NonZero), grid);

  // ---- Thấy hay khuất ----
  const eps = Math.max(0.2, Math.min(1.5, opts.scale * 0.02));
  const occ = new Occluders(Float64Array.from(tris), tris.length / 9, width, height, eps);
  const caps = cuts.map((face) => ({ face, box: boundsOf(face.outlines) }));
  const covered = (x: number, y: number, z: number) => {
    if (occ.hides(x, y, z)) return true;
    if (z > cutAt - eps) return false;
    for (const { face, box } of caps) {
      if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue;
      if (insideEvenOdd(x, y, face)) return true;
    }
    return false;
  };
  const step = Math.max(0.5, opts.scale * 0.4);
  const seen: (Seg & { part: number })[] = [];
  const unseen: Seg[] = [];
  for (let i = 0; i < rawPart.length; i++) {
    const o = i * 6;
    const [ax, ay, az, bx, by, bz] = [raw[o], raw[o + 1], raw[o + 2], raw[o + 3], raw[o + 4], raw[o + 5]];
    const len = Math.hypot(bx - ax, by - ay);
    const k = Math.max(2, Math.ceil(len / step));
    const test = (t: number) => covered(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
    let from = 0;
    let state = test(0.5 / k);
    const emit = (to: number) => {
      if ((to - from) * len < 1e-3) return;
      const s = {
        ax: ax + (bx - ax) * from,
        ay: ay + (by - ay) * from,
        bx: ax + (bx - ax) * to,
        by: ay + (by - ay) * to,
      };
      if (!state) seen.push({ ...s, part: rawPart[i] });
      else if (opts.hidden) unseen.push(s);
      from = to;
    };
    for (let j = 1; j < k; j++) {
      const t = (j + 0.5) / k;
      const next = test(t);
      if (next === state) continue;
      let lo = t - 1 / k;
      let hi = t;
      while ((hi - lo) * len > 0.02) {
        const mid = (lo + hi) / 2;
        if (test(mid) === state) lo = mid;
        else hi = mid;
      }
      emit((lo + hi) / 2);
      state = next;
    }
    emit(1);
  }

  // ---- Bỏ nét trùng: rìa ngoài trước, rồi nét thấy, cuối cùng nét khuất ----
  const lengthOf = (s: Seg) => Math.hypot(s.bx - s.ax, s.by - s.ay);
  const tol = Math.max(0.1, opts.scale * 0.15);
  const all = seen.length + unseen.length;
  const mean = [...seen, ...unseen].reduce((sum, s) => sum + lengthOf(s), 0) / (all || 1);
  const span = Math.max(width, height);
  const index = new SegIndex(Math.max(1, tol * 2, span / 3000, Math.min(mean, span / 50)), tol);
  const addPath = ({ points: p, closed }: CadPath) => {
    for (let i = 0; i < p.length - (closed ? 0 : 1); i++) {
      const b = p[(i + 1) % p.length];
      index.add({ ax: p[i].x, ay: p[i].y, bx: b.x, by: b.y });
    }
  };
  const cutting = cuts.length > 0;
  if (cutting) for (const c of cuts) [...c.outlines, ...c.holes].forEach(addPath);
  [...contours.outlines, ...contours.holes].forEach(addPath);

  const anchors = new Map<number, { x: number; y: number; len: number }>();
  /** Đường cong chia quá mịn thì gom thành đoạn dài hơn, vì bước lọc nét trùng coi mẩu ngắn hơn nét bút là trùng với mẩu bên cạnh */
  const thin = (raw: Seg[]) => {
    const kept: Seg[] = [];
    const chains = joinSegments(raw, 0.05).map(({ points, closed }) => {
      const p = dropFlatPoints(points, closed, opts.scale * 0.01);
      const segs = p.slice(closed ? 0 : 1).map((b, i): Seg => {
        const a = closed ? p[(i + p.length - 1) % p.length] : p[i];
        return { ax: a.x, ay: a.y, bx: b.x, by: b.y };
      });
      return { segs, length: segs.reduce((sum, s) => sum + lengthOf(s), 0) };
    });
    // Cả đường dài trước: hai mép gần trùng nhau thì giữ trọn một mép, không lấy xen kẽ mỗi mép một đoạn
    const list = chains.sort((a, b) => b.length - a.length).flatMap((c) => c.segs.sort((a, b) => lengthOf(b) - lengthOf(a)));
    for (const s of list) {
      if (lengthOf(s) < 1e-3) continue;
      for (const r of uncovered(s, index)) {
        kept.push(r);
        index.add(r);
      }
    }
    return kept;
  };
  for (const s of seen) {
    const len = lengthOf(s);
    const best = anchors.get(s.part);
    if (!best || len > best.len) anchors.set(s.part, { x: (s.ax + s.bx) / 2, y: (s.ay + s.by) / 2, len });
  }

  const tiny = opts.scale * 0.6;
  const draw = (paths: CadPath[], keepTiny = false): DrawnPaths => {
    const res: DrawnPaths = { paths: [], circles: [] };
    for (const path of paths) {
      const b = boundsOf([path]);
      if (!keepTiny && Math.max(b.maxX - b.minX, b.maxY - b.minY) < tiny) continue;
      const circle = asCircle(path, opts.creaseDeg);
      if (circle) res.circles.push(circle);
      else res.paths.push(withArcs(path, opts.creaseDeg));
    }
    return res;
  };
  // Hai khối đâm xuyên nhau một chút cho ra các mẩu nét ngắn lơ lửng, không phải cạnh thật của vật
  const spot = opts.scale * 0.3;
  const cellOf = (x: number, y: number) => Math.round(x / spot) * K26 + Math.round(y / spot);
  /** Nét đi qua ô nào; hai nét trở lên thì ghi -1 */
  const lineAt = new Map<number, number>();
  let lines = 0;
  const register = ({ points: p, closed }: CadPath) => {
    const id = lines++;
    for (let i = 0; i < p.length - (closed ? 0 : 1); i++) {
      const [a, b] = [p[i], p[(i + 1) % p.length]];
      const k = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (spot * 0.7)) || 1;
      for (let j = 0; j <= k; j++) {
        const c = cellOf(a.x + ((b.x - a.x) * j) / k, a.y + ((b.y - a.y) * j) / k);
        const old = lineAt.get(c);
        if (old === undefined) lineAt.set(c, id);
        else if (old !== id) lineAt.set(c, -1);
      }
    }
    return id;
  };
  const touches = ({ x, y }: { x: number; y: number }, self: number) => {
    for (const dx of [-spot, 0, spot]) {
      for (const dy of [-spot, 0, spot]) if ((lineAt.get(cellOf(x + dx, y + dy)) ?? self) !== self) return true;
    }
    return false;
  };
  [...contours.outlines, ...contours.holes, ...cuts.flatMap((c) => [...c.outlines, ...c.holes])].forEach(register);
  const splinter = opts.scale * 5;
  const chain = (list: Seg[]) => {
    const joined = joinSegments(list, 0.05);
    const ids = joined.map(register);
    const kept = joined.filter((c, i) => {
      const [p, q] = [c.points[0], c.points[c.points.length - 1]];
      const b = boundsOf([c]);
      const reach = Math.hypot(b.maxX - b.minX, b.maxY - b.minY);
      const loose = !c.closed && reach < splinter;
      // Nét vòng lại gần kín (chữ O bị khuất một mẩu) là hình thật
      const length = c.points.slice(1).reduce((sum, m, k) => sum + Math.hypot(m.x - c.points[k].x, m.y - c.points[k].y), 0);
      return !loose || length > reach * 1.8 || touches(p, ids[i]) || touches(q, ids[i]);
    });
    return draw(kept.map((c) => ({ ...c, points: dropFlatPoints(c.points, c.closed) })));
  };

  const visible = chain(thin(seen));
  const hidden = opts.hidden ? chain(thin(unseen)) : { paths: [], circles: [] };
  return {
    width,
    height,
    outline: draw(contours.outlines, true),
    holes: draw(contours.holes),
    visible,
    hidden,
    cuts,
    anchors: new Map([...anchors].map(([k, p]) => [k, { x: p.x, y: p.y }])),
    boxes,
  };
}
