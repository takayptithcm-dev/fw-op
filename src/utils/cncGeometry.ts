import * as THREE from "three";
import type { Path64 } from "../vendor/clipper2.min.mjs";

/**
 * Hình học phẳng cho bản vẽ AutoCAD, mọi số đo là mm.
 *
 * Biên lấy từ BÓNG của khối trên mặt phẳng chiếu (gộp mọi tam giác đã chiếu), không ghép từ
 * các nét gấp. Nhờ vậy biên và lỗ luôn khép kín, kể cả khối tròn trơn không có nét gấp nào.
 */

export interface CadPoint {
  x: number;
  y: number;
  /** Độ cong đoạn từ điểm này tới điểm kế, theo chuẩn DXF: tan(góc cung / 4), dương = ngược kim đồng hồ */
  bulge?: number;
}
export interface CadPath {
  points: CadPoint[];
  closed: boolean;
}
export interface CadCircle {
  cx: number;
  cy: number;
  r: number;
}
export interface CadBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export interface Basis {
  u: THREE.Vector3;
  v: THREE.Vector3;
  n: THREE.Vector3;
}

/** Tam giác mỏng hơn mức này chỉ là dấu vết chia lưới, không phải mặt thật */
const SLIVER = 0.01;
/** Bỏ đỉnh nằm lệch đường thẳng không quá mức này */
const FLAT_TOL = 0.02;
/** Đỉnh phải nằm trên cung tròn trong mức này mới được đổi thành cung */
const ARC_TOL = 0.04;
/** Hai nét song song cách nhau dưới mức này là một nét */
const SAME_LINE_TOL = 0.1;
const K27 = 2 ** 27;

/** Đọc toạ độ mm của mọi đỉnh tam giác của một mesh (9 số mỗi tam giác) */
export type TriangleSource = () => Float64Array;

/** Mỗi mesh một hàm đọc: tính lại khi cần thay vì giữ cả cụm hàng chục nghìn chi tiết trong bộ nhớ */
export function worldTriangles(meshes: THREE.Mesh[], mmScale: number): TriangleSource[] {
  const p = new THREE.Vector3();
  const out: TriangleSource[] = [];
  for (const mesh of meshes) {
    const pos = mesh.geometry?.attributes.position;
    if (!pos) continue;
    const idx = mesh.geometry.index;
    const count = Math.floor((idx ? idx.count : pos.count) / 3) * 3;
    if (count === 0) continue;
    mesh.updateMatrixWorld(true);
    out.push(() => {
      const tris = new Float64Array(count * 3);
      for (let i = 0; i < count; i++) {
        p.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        tris[i * 3] = p.x * mmScale;
        tris[i * 3 + 1] = p.y * mmScale;
        tris[i * 3 + 2] = p.z * mmScale;
      }
      return tris;
    });
  }
  return out;
}

/** Hướng vuông góc với mặt có diện tích lớn nhất; null nếu khối không có mặt nào */
export function dominantNormal(parts: TriangleSource[]): THREE.Vector3 | null {
  // Gom theo hướng gần như trùng nhau (0.5 độ) để mặt nghiêng vài độ không bị trộn với mặt thẳng
  const SAME_DIR = Math.cos((0.5 * Math.PI) / 180);
  const bins = new Map<string, { sum: THREE.Vector3; area: number }>();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const read of parts) {
    const t = read();
    for (let i = 0; i < t.length; i += 9) {
      a.set(t[i], t[i + 1], t[i + 2]);
      b.set(t[i + 3], t[i + 4], t[i + 5]).sub(a);
      c.set(t[i + 6], t[i + 7], t[i + 8]).sub(a);
      b.cross(c);
      const area = b.length() / 2;
      if (area < 1e-6) continue;
      // Mặt trước và mặt sau của tấm tính chung một hướng
      const e = 1e-3 * area;
      if (b.z < -e || (Math.abs(b.z) <= e && (b.y < -e || (Math.abs(b.y) <= e && b.x < 0)))) b.negate();
      const s = 50 / area;
      const key = `${Math.round(b.x * s)},${Math.round(b.y * s)},${Math.round(b.z * s)}`;
      const bin = bins.get(key);
      if (bin) {
        bin.sum.add(b);
        bin.area += area;
      } else {
        bins.set(key, { sum: b.clone(), area });
      }
    }
  }
  const merged: { sum: THREE.Vector3; dir: THREE.Vector3; area: number }[] = [];
  for (const bin of [...bins.values()].sort((x, y) => y.area - x.area).slice(0, 400)) {
    const dir = bin.sum.clone().normalize();
    const hit = merged.find((m) => m.dir.dot(dir) > SAME_DIR);
    if (hit) {
      hit.sum.add(bin.sum);
      hit.area += bin.area;
    } else {
      merged.push({ sum: bin.sum.clone(), dir, area: bin.area });
    }
  }
  if (merged.length === 0) return null;
  return merged.reduce((x, y) => (y.area > x.area ? y : x)).sum.normalize();
}

/** Gắn số thứ tự cho từng toạ độ khác nhau */
export class PointIds {
  private ids = new Map<number, number>();
  constructor(private onNew?: (key: number) => void) {}
  get(key: number): number {
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.ids.size;
      this.ids.set(key, id);
      this.onNew?.(key);
    }
    return id;
  }
}

/**
 * Bóng của một mesh dưới dạng các vòng kín.
 * Quay mọi tam giác cùng một chiều: cạnh chung của hai tam giác kề nhau tự triệt tiêu,
 * chỉ còn lại cạnh ở rìa bóng. Không phụ thuộc mặt lưới bị lật hay hai mặt chồng nhau.
 */
export function shadowRings(ids: Int32Array, xs: ArrayLike<number>, ys: ArrayLike<number>): Path64[] {
  const net = new Map<number, number>();
  const N = xs.length;
  const add = (a: number, b: number) => {
    const key = a < b ? a * N + b : b * N + a;
    net.set(key, (net.get(key) ?? 0) + (a < b ? 1 : -1));
  };
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i];
    let b = ids[i + 1];
    let c = ids[i + 2];
    const cross = (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]);
    if (cross === 0) continue;
    if (cross < 0) [b, c] = [c, b];
    add(a, b);
    add(b, c);
    add(c, a);
  }
  const next = new Map<number, number[]>();
  for (const [key, count] of net) {
    if (count === 0) continue;
    const lo = Math.floor(key / N);
    const hi = key % N;
    const [from, to] = count > 0 ? [lo, hi] : [hi, lo];
    let list = next.get(from);
    if (!list) next.set(from, (list = []));
    for (let k = Math.abs(count); k > 0; k--) list.push(to);
  }
  // Số cạnh vào = số cạnh ra ở mọi điểm, nên đi mãi luôn quay về điểm đầu
  const rings: Path64[] = [];
  for (const [start, list] of next) {
    while (list.length > 0) {
      const ring: Path64 = [];
      let at = start;
      do {
        ring.push({ x: xs[at], y: ys[at] });
        at = next.get(at)!.pop()!;
      } while (at !== start);
      if (ring.length >= 3) rings.push(ring);
    }
  }
  return rings;
}

export interface MeshEdge {
  a: number;
  b: number;
  /** Cạnh gãy hoặc cạnh hở. Cạnh trơn chỉ hiện ra khi nằm đúng rìa hình nhìn */
  sharp: boolean;
  /** Hướng đi vào hai mặt kề (x1 y1 z1 x2 y2 z2), chỉ có ở cạnh trơn */
  sides?: Float32Array;
}

/** Mọi cạnh đáng vẽ của một mesh; `withSmooth` lấy thêm cạnh trơn của mặt cong */
export function meshEdges(tris: Float64Array, ids: Int32Array, limitDeg: number, withSmooth: boolean): MeshEdge[] {
  let N = 0;
  for (let i = 0; i < ids.length; i++) N = Math.max(N, ids[i] + 1);
  const edges = new Map<number, number>();
  // Mỗi cạnh nhớ tối đa hai hướng khác nhau đi vào mặt kề; từ hướng thứ ba trở đi là chỗ giao nhau
  const count = new Uint8Array(ids.length * 2);
  const side = new Float32Array(ids.length * 12);
  const slot = (a: number, b: number) => {
    const key = a < b ? a * N + b : b * N + a;
    let e = edges.get(key);
    if (e === undefined) edges.set(key, (e = edges.size));
    return e;
  };
  const addSide = (e: number, x: number, y: number, z: number) => {
    const n = count[e];
    const o = e * 6;
    if (n > 2) return;
    if (n > 0 && side[o] * x + side[o + 1] * y + side[o + 2] * z > 0.99) return;
    if (n > 1 && side[o + 3] * x + side[o + 4] * y + side[o + 5] * z > 0.99) return;
    if (n < 2) {
      side[o + n * 3] = x;
      side[o + n * 3 + 1] = y;
      side[o + n * 3 + 2] = z;
    }
    count[e] = n + 1;
  };
  const slivers: { a: number; b: number; mid: number; len: number }[] = [];
  const len = [0, 0, 0];

  for (let i = 0; i < ids.length; i += 3) {
    if (ids[i] === ids[i + 1] || ids[i + 1] === ids[i + 2] || ids[i] === ids[i + 2]) continue;
    const o = i * 3;
    for (let k = 0; k < 3; k++) {
      const s = o + k * 3;
      const t = o + ((k + 1) % 3) * 3;
      len[k] = Math.hypot(tris[t] - tris[s], tris[t + 1] - tris[s + 1], tris[t + 2] - tris[s + 2]);
    }
    const long = len[0] >= len[1] && len[0] >= len[2] ? 0 : len[1] >= len[2] ? 1 : 2;
    for (let j = 0; j < 3; j++) {
      const k = (long + j) % 3;
      const s = o + k * 3;
      const t = o + ((k + 1) % 3) * 3;
      const w = o + ((k + 2) % 3) * 3;
      const ex = (tris[t] - tris[s]) / len[k];
      const ey = (tris[t + 1] - tris[s + 1]) / len[k];
      const ez = (tris[t + 2] - tris[s + 2]) / len[k];
      let dx = tris[w] - tris[s];
      let dy = tris[w + 1] - tris[s + 1];
      let dz = tris[w + 2] - tris[s + 2];
      const along = dx * ex + dy * ey + dz * ez;
      dx -= ex * along;
      dy -= ey * along;
      dz -= ez * along;
      const h = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const a = ids[i + k];
      const b = ids[i + ((k + 1) % 3)];
      if (j === 0 && h < SLIVER) {
        // Tam giác dẹt do chia lưới (ba điểm thẳng hàng): không phải mặt thật,
        // chỉ cho biết cạnh dài được chia đôi tại đỉnh giữa
        slivers.push({ a, b, mid: ids[i + ((k + 2) % 3)], len: len[k] });
        break;
      }
      addSide(slot(a, b), dx / h, dy / h, dz / h);
    }
  }
  slivers.sort((x, y) => y.len - x.len);
  for (const s of slivers) {
    const key = s.a < s.b ? s.a * N + s.b : s.b * N + s.a;
    const whole = edges.get(key);
    if (whole === undefined || count[whole] === 0) continue;
    for (const half of [slot(s.a, s.mid), slot(s.mid, s.b)]) {
      for (let k = 0; k < Math.min(count[whole], 2); k++) {
        const o = whole * 6 + k * 3;
        addSide(half, side[o], side[o + 1], side[o + 2]);
      }
    }
    count[whole] = 0;
  }
  const limit = -Math.cos((limitDeg * Math.PI) / 180);
  // Lệch dưới 0.5 độ là cùng một mặt phẳng
  const flat = -Math.cos((0.5 * Math.PI) / 180);
  // Gãy chỉ hơn góc lọc một chút
  const faint = -Math.cos((limitDeg * 1.7 * Math.PI) / 180);
  const faintSides = new Map<MeshEdge, Float32Array>();
  const out: MeshEdge[] = [];
  for (const [key, e] of edges) {
    if (count[e] === 0) continue;
    const o = e * 6;
    const dot =
      count[e] === 2 ? side[o] * side[o + 3] + side[o + 1] * side[o + 4] + side[o + 2] * side[o + 5] : 1;
    const a = Math.floor(key / N);
    const b = key % N;
    if (dot > limit) {
      const edge: MeshEdge = { a, b, sharp: true };
      out.push(edge);
      if (withSmooth && dot < faint) faintSides.set(edge, side.slice(o, o + 6));
    } else if (withSmooth && dot > flat) out.push({ a, b, sharp: false, sides: side.slice(o, o + 6) });
  }
  smoothLooseEnds(out, faintSides);
  return out;
}

/**
 * Mặt cong có góc gãy dao động quanh góc lọc sẽ cho ra những mẩu nét cụt giữa chừng.
 * Nét gãy nhẹ mà có một đầu không nối vào nét nào thì coi là cạnh trơn, làm lần lượt tới khi hết đầu cụt.
 */
function smoothLooseEnds(edges: MeshEdge[], faint: Map<MeshEdge, Float32Array>) {
  if (faint.size === 0) return;
  const degree = new Map<number, number>();
  const around = new Map<number, MeshEdge[]>();
  for (const e of edges) {
    if (!e.sharp) continue;
    for (const v of [e.a, e.b]) {
      degree.set(v, (degree.get(v) ?? 0) + 1);
      if (faint.has(e)) around.set(v, [...(around.get(v) ?? []), e]);
    }
  }
  const loose = [...around.keys()].filter((v) => degree.get(v) === 1);
  for (let v = loose.pop(); v !== undefined; v = loose.pop()) {
    const e = around.get(v)?.find((x) => x.sharp);
    if (!e || degree.get(v) !== 1) continue;
    e.sharp = false;
    e.sides = faint.get(e);
    for (const w of [e.a, e.b]) {
      degree.set(w, degree.get(w)! - 1);
      if (degree.get(w) === 1 && around.has(w)) loose.push(w);
    }
  }
}

/** Bỏ đỉnh thừa trên đường thẳng (Douglas-Peucker), sai lệch tối đa `tol` */
export function dropFlatPoints(pts: CadPoint[], closed: boolean, tol = FLAT_TOL): CadPoint[] {
  if (pts.length < 3) return pts;
  if (closed) {
    let cx = 0;
    let cy = 0;
    for (const p of pts) {
      cx += p.x / pts.length;
      cy += p.y / pts.length;
    }
    const farthest = (x: number, y: number) => {
      let best = 0;
      let bd = -1;
      pts.forEach((p, i) => {
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d > bd) [bd, best] = [d, i];
      });
      return best;
    };
    const i0 = farthest(cx, cy);
    const loop = [...pts.slice(i0), ...pts.slice(0, i0)];
    const j = (farthest(pts[i0].x, pts[i0].y) - i0 + pts.length) % pts.length;
    const first = dropFlatPoints(loop.slice(0, j + 1), false, tol);
    const second = dropFlatPoints([...loop.slice(j), loop[0]], false, tol);
    return [...first.slice(0, -1), ...second.slice(0, -1)];
  }
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [i, j] = stack.pop()!;
    const [a, b] = [pts[i], pts[j]];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    let far = -1;
    let fd = tol;
    for (let k = i + 1; k < j; k++) {
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((pts[k].x - a.x) * dx + (pts[k].y - a.y) * dy) / l2)) : 0;
      const d = Math.hypot(pts[k].x - a.x - dx * t, pts[k].y - a.y - dy * t);
      if (d > fd) [fd, far] = [d, k];
    }
    if (far > 0) {
      keep[far] = 1;
      stack.push([i, far], [far, j]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * Bỏ gai và khe mảnh hơn 0.1 mm (ví dụ tấm mỏng nhìn đúng cạnh).
 * Để lại thì dao chạy ra rồi chạy về trên cùng một đường.
 */
function dropNeedles(pts: CadPoint[]): CadPoint[] {
  const out = [...pts];
  let i = 0;
  let quiet = 0;
  while (out.length >= 3 && quiet < out.length) {
    const n = out.length;
    i %= n;
    const a = out[(i - 1 + n) % n];
    const p = out[i];
    const b = out[(i + 1) % n];
    const back = (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y) < 0;
    const la = Math.hypot(a.x - p.x, a.y - p.y);
    const lb = Math.hypot(b.x - p.x, b.y - p.y);
    const [near, far, len] = la <= lb ? [a, b, lb] : [b, a, la];
    const gap =
      len > 0 ? Math.abs((far.x - p.x) * (near.y - p.y) - (far.y - p.y) * (near.x - p.x)) / len : 0;
    // Gai đầu vuông: hai góc quay đầu nằm sát nhau
    const aa = out[(i - 2 + n) % n];
    const square = n > 3 && la <= SAME_LINE_TOL && Math.abs(turnAt(aa, a, p) + turnAt(a, p, b)) > 2.6;
    if (square || (back && gap <= SAME_LINE_TOL)) {
      out.splice(i, 1);
      i = Math.max(0, i - 1);
      quiet = 0;
    } else {
      i++;
      quiet++;
    }
  }
  return out;
}

function circleThrough(a: CadPoint, b: CadPoint, c: CadPoint): CadCircle | null {
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const cx = c.x - a.x;
  const cy = c.y - a.y;
  const d = 2 * (bx * cy - by * cx);
  if (Math.abs(d) < 1e-9) return null;
  const x = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d;
  const y = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
  return { cx: a.x + x, cy: a.y + y, r: Math.hypot(x, y) };
}

const turnAt = (a: CadPoint, b: CadPoint, c: CadPoint) => {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
};

/** Vòng kín là hình tròn thật (đường tròn chia nhỏ), không phải elip hay đa giác đều ít cạnh */
export function asCircle(path: CadPath, maxTurnDeg: number): CadCircle | null {
  const p = path.points;
  const n = p.length;
  if (!path.closed || n < 8) return null;
  const c = circleThrough(p[0], p[Math.floor(n / 3)], p[Math.floor((2 * n) / 3)]);
  if (!c || c.r < 0.5) return null;
  const maxTurn = ((maxTurnDeg + 0.5) * Math.PI) / 180;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (Math.abs(Math.hypot(p[i].x - c.cx, p[i].y - c.cy) - c.r) > ARC_TOL) return null;
    const next = p[(i + 1) % n];
    const step = 2 * Math.asin(Math.min(1, Math.hypot(next.x - p[i].x, next.y - p[i].y) / 2 / c.r));
    // Lỗ khoan nhỏ thường chỉ chia 8-12 cạnh: chấp nhận khi phần chênh không quá 0.25 mm
    if (step > maxTurn && c.r * (1 - Math.cos(step / 2)) > 0.25) return null;
    sum += turnAt(p[(i - 1 + n) % n], p[i], next);
  }
  return Math.abs(Math.abs(sum) - 2 * Math.PI) < 0.01 ? c : null;
}

/** Đổi các chuỗi đoạn ngắn nằm trên cùng một cung tròn thành cung thật */
export function withArcs(path: CadPath, maxTurnDeg: number): CadPath {
  const n = path.points.length;
  if (n < 5) return path;
  const maxTurn = ((maxTurnDeg + 0.5) * Math.PI) / 180;
  let pts = path.points;
  if (path.closed) {
    // Bắt đầu ở góc gãy nhất để không cắt đôi một cung
    let start = 0;
    let best = -1;
    for (let i = 0; i < n; i++) {
      const t = Math.abs(turnAt(pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n]));
      if (t > best) [best, start] = [t, i];
    }
    pts = [...pts.slice(start), ...pts.slice(0, start), pts[start]];
  }
  const MIN_STEPS = 4;
  const fit = (i: number, j: number) => {
    const c = circleThrough(pts[i], pts[(i + j) >> 1], pts[j]);
    if (!c || c.r > 50_000 || c.r < 0.5) return null;
    let sign = 0;
    let sweep = 0;
    let lo = Infinity;
    let hi = 0;
    for (let k = i; k <= j; k++) {
      if (Math.abs(Math.hypot(pts[k].x - c.cx, pts[k].y - c.cy) - c.r) > ARC_TOL) return null;
      if (k === j) break;
      const len = Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
      lo = Math.min(lo, len);
      hi = Math.max(hi, len);
      sweep += 2 * Math.asin(Math.min(1, len / 2 / c.r));
      if (k === i) continue;
      const t = turnAt(pts[k - 1], pts[k], pts[k + 1]);
      if (Math.abs(t) > maxTurn || (sign !== 0 && Math.sign(t) !== sign)) return null;
      sign = Math.sign(t);
    }
    // Đoạn thẳng dài nối vào cung không được tính là một bước của cung
    if (hi > lo * 3.2 || sweep > Math.PI * 1.02) return null;
    return Math.tan(sweep / 4) * sign;
  };
  const trace = () => {
    const out: CadPoint[] = [];
    let i = 0;
    let firstEnd = 0;
    while (i < pts.length - 1) {
      let end = i + 1;
      let bulge = 0;
      for (let j = i + MIN_STEPS; j < pts.length; j++) {
        const b = fit(i, j);
        if (b === null) break;
        [end, bulge] = [j, b];
      }
      out.push(bulge ? { x: pts[i].x, y: pts[i].y, bulge } : { x: pts[i].x, y: pts[i].y });
      if (i === 0) firstEnd = end;
      i = end;
    }
    return { out, firstEnd };
  };
  let { out, firstEnd } = trace();
  if (path.closed && out[0].bulge) {
    // Điểm bắt đầu có thể rơi vào giữa cung: đi lại từ cuối cung đầu tiên
    pts = [...pts.slice(firstEnd, -1), ...pts.slice(0, firstEnd + 1)];
    const again = trace().out;
    if (again.length < out.length) out = again;
  }
  if (!path.closed) out.push({ x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
  return { points: out, closed: path.closed };
}

/** Khung bao thật, tính cả phần bụng của cung tròn */
export function boundsOf(paths: CadPath[], circles: CadCircle[] = []): CadBounds {
  const b: CadBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const hit = (x: number, y: number) => {
    b.minX = Math.min(b.minX, x);
    b.minY = Math.min(b.minY, y);
    b.maxX = Math.max(b.maxX, x);
    b.maxY = Math.max(b.maxY, y);
  };
  for (const c of circles) {
    hit(c.cx - c.r, c.cy - c.r);
    hit(c.cx + c.r, c.cy + c.r);
  }
  for (const { points, closed } of paths) {
    points.forEach((p, i) => {
      hit(p.x, p.y);
      if (!p.bulge || (!closed && i === points.length - 1)) return;
      const q = points[(i + 1) % points.length];
      const { cx, cy, r } = arcOf(p, q);
      const a0 = Math.atan2(p.y - cy, p.x - cx);
      const sweep = 4 * Math.atan(p.bulge);
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        const off = sweep > 0 ? a - a0 : a0 - a;
        if (((off % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) < Math.abs(sweep)) {
          hit(cx + r * Math.cos(a), cy + r * Math.sin(a));
        }
      }
    });
  }
  return b;
}

/** Tâm và bán kính của cung nối p tới q */
export function arcOf(p: CadPoint, q: CadPoint): CadCircle {
  const b = p.bulge ?? 0;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const k = (1 - b * b) / (4 * b);
  return {
    cx: (p.x + q.x) / 2 - dy * k,
    cy: (p.y + q.y) / 2 + dx * k,
    r: (Math.hypot(dx, dy) * (1 + b * b)) / (4 * Math.abs(b)),
  };
}

export interface Seg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/**
 * Tra nhanh các nét gần như song song và nằm sát một nét khác.
 * Chia theo ô vuông và theo hướng, vì cụm hàng nghìn chi tiết có rất nhiều nét cắt ngang nhau.
 */
export class SegIndex {
  private static DIRS = 32;
  private cells = new Map<number, number[]>();
  private segs: Seg[] = [];
  private seen: number[] = [];
  private round = 0;
  constructor(
    private size: number,
    /** Hai nét cách nhau dưới mức này là một nét */
    readonly tol = SAME_LINE_TOL
  ) {}
  private direction(s: Seg) {
    const a = Math.atan2(s.by - s.ay, s.bx - s.ax) / Math.PI;
    return (a < 0 ? a + 1 : a) * SegIndex.DIRS;
  }
  private key(x: number, y: number, dir: number) {
    return ((x + 1e6) * 4e6 + (y + 1e6)) * SegIndex.DIRS + (((dir % SegIndex.DIRS) + SegIndex.DIRS) % SegIndex.DIRS);
  }
  add(s: Seg) {
    const id = this.segs.push(s) - 1;
    this.seen.push(0);
    const dir = Math.floor(this.direction(s));
    const steps = Math.ceil((2 * Math.hypot(s.bx - s.ax, s.by - s.ay)) / this.size) || 1;
    let last = -1;
    for (let i = 0; i <= steps; i++) {
      const x = Math.floor((s.ax + ((s.bx - s.ax) * i) / steps) / this.size);
      const y = Math.floor((s.ay + ((s.by - s.ay) * i) / steps) / this.size);
      const key = this.key(x, y, dir);
      if (key === last) continue;
      last = key;
      const cell = this.cells.get(key);
      if (cell) cell.push(id);
      else this.cells.set(key, [id]);
    }
  }
  /** Gọi `visit` cho từng nét ở gần; `visit` trả về true thì dừng */
  near(s: Seg, visit: (c: Seg) => boolean): void {
    const round = ++this.round;
    const dir = this.direction(s);
    const d0 = Math.floor(dir - 0.6);
    const d1 = Math.floor(dir + 0.6);
    // Mẫu đặt cách nhau nửa ô nên hai nét sát nhau lệch mẫu tối đa nửa ô
    const reach = 0.5 + this.tol / this.size;
    const steps = Math.ceil((2 * Math.hypot(s.bx - s.ax, s.by - s.ay)) / this.size) || 1;
    for (let i = 0; i <= steps; i++) {
      const px = (s.ax + ((s.bx - s.ax) * i) / steps) / this.size;
      const py = (s.ay + ((s.by - s.ay) * i) / steps) / this.size;
      const x1 = Math.floor(px + reach);
      const y1 = Math.floor(py + reach);
      for (let x = Math.floor(px - reach); x <= x1; x++) {
        for (let y = Math.floor(py - reach); y <= y1; y++) {
          for (let d = d0; d <= d1; d++) {
            const cell = this.cells.get(this.key(x, y, d));
            if (!cell) continue;
            for (const id of cell) {
              if (this.seen[id] === round) continue;
              this.seen[id] = round;
              if (visit(this.segs[id])) return;
            }
          }
        }
      }
    }
  }
}

/** Phần của nét `s` chưa bị nét nào trong `index` phủ lên */
export function uncovered(s: Seg, index: SegIndex): Seg[] {
  const tol = index.tol;
  const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
  const ex = (s.bx - s.ax) / len;
  const ey = (s.by - s.ay) / len;
  const cuts: [number, number][] = [];
  let whole = false;
  index.near(s, (c) => {
    const d0 = (c.ay - s.ay) * ex - (c.ax - s.ax) * ey;
    const d1 = (c.by - s.ay) * ex - (c.bx - s.ax) * ey;
    if ((d0 > tol && d1 > tol) || (d0 < -tol && d1 < -tol)) return false;
    const t0 = (c.ax - s.ax) * ex + (c.ay - s.ay) * ey;
    const t1 = (c.bx - s.ax) * ex + (c.by - s.ay) * ey;
    if (Math.abs(t1 - t0) < 1e-9) return false;
    const slope = (d1 - d0) / (t1 - t0);
    if (Math.abs(slope) > 0.05) return false;
    const lo = Math.max(0, Math.min(t0, t1));
    const hi = Math.min(len, Math.max(t0, t1));
    if (hi <= lo) return false;
    if (Math.abs(d0 + slope * (lo - t0)) > tol || Math.abs(d0 + slope * (hi - t0)) > tol)
      return false;
    cuts.push([lo, hi]);
    // Một nét phủ trọn thì khỏi xét tiếp
    whole = lo <= 0 && hi >= len;
    return whole;
  });
  if (whole) return [];
  if (cuts.length === 0) return [s];
  cuts.sort((a, b) => a[0] - b[0]);
  const rest: Seg[] = [];
  let from = 0;
  const push = (a: number, b: number) => {
    if (b - a >= Math.max(0.5, tol * 1.5)) rest.push({ ax: s.ax + ex * a, ay: s.ay + ey * a, bx: s.ax + ex * b, by: s.ay + ey * b });
  };
  for (const [lo, hi] of cuts) {
    push(from, lo);
    from = Math.max(from, hi);
  }
  push(from, len);
  return rest;
}

/** Nối các nét rời thành đường liền; gặp ngã ba thì đi theo hướng thẳng nhất */
export function joinSegments(segs: Seg[], CELL = 0.05): CadPath[] {
  const nodes = new Map<number, number>();
  const xy: CadPoint[] = [];
  const nodeOf = (x: number, y: number) => {
    const cx = Math.round(x / CELL);
    const cy = Math.round(y / CELL);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        const id = nodes.get((i + 1e3) * K27 + j + 1e3);
        if (id !== undefined && Math.hypot(xy[id].x - x, xy[id].y - y) <= CELL) return id;
      }
    }
    nodes.set((cx + 1e3) * K27 + cy + 1e3, xy.length);
    return xy.push({ x, y }) - 1;
  };
  const ends = segs.map((s) => [nodeOf(s.ax, s.ay), nodeOf(s.bx, s.by)]);
  const at: number[][] = xy.map(() => []);
  ends.forEach(([a, b], i) => {
    if (a === b) return;
    at[a].push(i);
    at[b].push(i);
  });
  const used = new Uint8Array(segs.length);
  const grow = (chain: number[]) => {
    for (;;) {
      const cur = chain[chain.length - 1];
      const prev = chain[chain.length - 2];
      let best = -1;
      let bestTurn = Infinity;
      for (const i of at[cur]) {
        if (used[i]) continue;
        const to = ends[i][0] === cur ? ends[i][1] : ends[i][0];
        const t = Math.abs(turnAt(xy[prev], xy[cur], xy[to]));
        if (t < bestTurn) [bestTurn, best] = [t, i];
      }
      if (best < 0) return false;
      used[best] = 1;
      const to = ends[best][0] === cur ? ends[best][1] : ends[best][0];
      if (to === chain[0]) return true;
      chain.push(to);
    }
  };
  const out: CadPath[] = [];
  ends.forEach(([a, b], i) => {
    if (used[i] || a === b) return;
    used[i] = 1;
    const chain = [a, b];
    let closed = grow(chain);
    if (!closed) {
      chain.reverse();
      closed = grow(chain);
    }
    out.push({ points: chain.map((id) => xy[id]), closed: closed && chain.length > 2 });
  });
  return out;
}

export const areaOf = (p: { x: number; y: number }[]) => {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j].x * p[i].y - p[i].x * p[j].y;
  return a / 2;
};
const perimeterOf = (p: { x: number; y: number }[]) =>
  p.reduce((s, q, i) => s + Math.hypot(q.x - p[(i + 1) % p.length].x, q.y - p[(i + 1) % p.length].y), 0);

/** Đổi các vòng đã gộp (toạ độ lưới) thành biên ngoài và lỗ tính bằng mm */
export function contoursOf(rings: Path64[], grid: number): { outlines: CadPath[]; holes: CadPath[] } {
  const outlines: CadPath[] = [];
  const holes: CadPath[] = [];
  for (const ring of rings) {
    const traced = dropFlatPoints(ring.map((p) => ({ x: p.x * grid, y: p.y * grid })), true);
    const clean = dropNeedles(traced);
    const pts = clean.length < traced.length ? dropFlatPoints(clean, true) : traced;
    if (pts.length < 3) continue;
    const area = areaOf(pts);
    // Khe hở dưới 0.2 mm giữa hai khối đặt sát nhau là sai số dựng hình, không phải lỗ
    if (Math.abs(area) < 1 || (2 * Math.abs(area)) / perimeterOf(pts) < 0.2) continue;
    (area > 0 ? outlines : holes).push({ points: pts, closed: true });
  }
  return { outlines, holes };
}
