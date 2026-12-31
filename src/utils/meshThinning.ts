// Giảm bớt tam giác của những chi tiết nhỏ nhưng quá dày và lặp lại rất nhiều lần
// (lá cây, ốc vít, chai mẫu...) để file SketchUp cực nặng vẫn xoay được trên máy thường.
//
// Cách làm: gom các đỉnh nằm chung một ô lưới về một đỉnh CÓ THẬT của chi tiết đó, bỏ các tam giác
// bị dẹt. Sáu đỉnh ngoài cùng (trái/phải/trên/dưới/trước/sau) luôn được giữ, nên kích thước
// phủ bì của chi tiết không đổi.

export interface ThinPrimitive {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface ThinResource<P extends ThinPrimitive = ThinPrimitive> {
  id: string;
  primitives: P[];
}

export interface ThinningReport<P extends ThinPrimitive = ThinPrimitive> {
  /** Lưới nhẹ để hiển thị, theo id của chi tiết. Lưới gốc không bị sửa. */
  display: Map<string, P[]>;
  trianglesBefore: number;
  trianglesAfter: number;
  thinnedParts: number;
}

/** Mỗi vật liệu phải còn ít nhất chừng này diện tích sau khi giảm */
const KEEP_AREA = 0.6;
/** Vượt quá mức này (so với ngân sách) thì đành chấp nhận mất bề mặt để còn xoay được */
const HARD_LIMIT = 3;
const MIN_SHARE = 0.004;
const START_CELLS = 96;
const MIN_CELLS = 8;
/** Chi tiết ít tam giác hơn mức này không bao giờ bị đụng tới (tấm, khung, hộp...). */
const MIN_TRIANGLES = 600;

export function triangleCount(primitives: ThinPrimitive[]): number {
  let total = 0;
  for (const p of primitives) total += p.indices.length / 3;
  return total;
}

const faceNormal = (a: number[], b: number[], c: number[]) => {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};

function area({ positions: p, indices }: ThinPrimitive): number {
  let sum = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return sum;
}

/** Có vật liệu nào đáng kể bị mất phần lớn bề mặt không (sợi rơm, lưới, chữ mảnh...): nhìn vào sẽ sai màu */
function losesSurface(before: number[], after: ThinPrimitive[]): boolean {
  const total = before.reduce((s, v) => s + v, 0);
  return before.some((v, i) => v > total * 0.01 && area(after[i]) < v * KEEP_AREA);
}

/** Trả về bản đã giảm của một chi tiết, với lưới `cells` ô theo cạnh dài nhất. */
export function clusterPrimitives<P extends ThinPrimitive>(primitives: P[], cells: number): P[] {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of primitives) {
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      if (positions[i] < min[axis]) min[axis] = positions[i];
      if (positions[i] > max[axis]) max[axis] = positions[i];
    }
  }
  const longest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  if (!(longest > 0)) return primitives;
  const step = longest / cells;
  const span = cells + 2;
  const cellOf = (p: Float32Array, v: number) =>
    Math.floor((p[v * 3] - min[0]) / step) +
    span * (Math.floor((p[v * 3 + 1] - min[1]) / step) + span * Math.floor((p[v * 3 + 2] - min[2]) / step));

  // Đỉnh đại diện của từng ô, dùng chung cho mọi vật liệu để mép hai màu không bị hở.
  const anchor = new Map<number, [number, number, number]>();
  const taken = new Set<number>();
  for (let axis = 0; axis < 3; axis++) {
    for (const edge of [min[axis], max[axis]]) {
      search: for (const { positions } of primitives) {
        for (let v = 0; v < positions.length / 3; v++) {
          if (positions[v * 3 + axis] !== edge) continue;
          const cell = cellOf(positions, v);
          const now = anchor.get(cell);
          const next: [number, number, number] = now
            ? [...now]
            : [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
          next[axis] = edge;
          anchor.set(cell, next);
          taken.add(cell);
          break search;
        }
      }
    }
  }
  for (const { positions } of primitives) {
    for (let v = 0; v < positions.length / 3; v++) {
      const cell = cellOf(positions, v);
      if (!taken.has(cell)) {
        taken.add(cell);
        anchor.set(cell, [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]]);
      }
    }
  }

  return primitives.map((prim) => {
    const { positions, normals, uvs, indices } = prim;
    const cellOfVertex = new Float64Array(positions.length / 3);
    for (let v = 0; v < cellOfVertex.length; v++) cellOfVertex[v] = cellOf(positions, v);
    const remap = new Map<number, number>();
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const vertex = (v: number) => {
      // Mặt quay về hướng khác nhau vẫn giữ đỉnh riêng để cạnh gấp không bị bóng mờ.
      const facing =
        (normals[v * 3] > 0.5 ? 1 : normals[v * 3] < -0.5 ? 2 : 0) +
        3 * (normals[v * 3 + 1] > 0.5 ? 1 : normals[v * 3 + 1] < -0.5 ? 2 : 0) +
        9 * (normals[v * 3 + 2] > 0.5 ? 1 : normals[v * 3 + 2] < -0.5 ? 2 : 0);
      // Cùng chỗ nhưng dán hai vùng ảnh khác nhau (đường nối của ảnh dán) thì cũng giữ riêng, nếu không ảnh bị lem
      const patch = (Math.floor(uvs[v * 2] * 64) & 255) * 256 + (Math.floor(uvs[v * 2 + 1] * 64) & 255);
      const key = (cellOfVertex[v] * 27 + facing) * 65536 + patch;
      let out = remap.get(key);
      if (out === undefined) {
        out = pos.length / 3;
        remap.set(key, out);
        pos.push(...anchor.get(cellOfVertex[v])!);
        nor.push(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
        uv.push(uvs[v * 2], uvs[v * 2 + 1]);
      }
      return out;
    };
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i];
      const b = indices[i + 1];
      const c = indices[i + 2];
      if (cellOfVertex[a] === cellOfVertex[b] || cellOfVertex[b] === cellOfVertex[c] || cellOfVertex[a] === cellOfVertex[c]) {
        continue;
      }
      // Mặt bị lật ngược sau khi gom sẽ lộ màu mặt sau, bỏ đi thì hơn
      const at = (v: number) => [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
      const before = faceNormal(at(a), at(b), at(c));
      const after = faceNormal(anchor.get(cellOfVertex[a])!, anchor.get(cellOfVertex[b])!, anchor.get(cellOfVertex[c])!);
      if (before[0] * after[0] + before[1] * after[1] + before[2] * after[2] < 0) continue;
      idx.push(vertex(a), vertex(b), vertex(c));
    }
    return {
      ...prim,
      positions: new Float32Array(pos),
      normals: new Float32Array(nor),
      uvs: new Float32Array(uv),
      indices: new Uint32Array(idx),
    };
  });
}

/**
 * Tạo lưới nhẹ cho những chi tiết "tốn" nhất (số tam giác × số lần lặp) cho tới khi tổng số tam giác phải vẽ
 * xuống dưới `budget`. File bình thường (dưới ngưỡng) được giữ nguyên tuyệt đối.
 */
export function thinHeavyResources<P extends ThinPrimitive>(
  resources: ThinResource<P>[],
  uses: Map<string, number>,
  budget: number
): ThinningReport<P> {
  const items = resources.map((resource) => ({
    resource,
    original: resource.primitives,
    uses: uses.get(resource.id) ?? 0,
    triangles: triangleCount(resource.primitives),
    cells: START_CELLS,
    light: null as P[] | null,
    done: false,
    area: null as number[] | null,
  }));
  let total = items.reduce((sum, it) => sum + it.triangles * it.uses, 0);
  const trianglesBefore = total;
  let strict = true;
  while (total > budget) {
    let worst: (typeof items)[number] | null = null;
    for (const it of items) {
      // Món chỉ tốn vài phần nghìn ngân sách thì giảm cũng không nhẹ hơn, để nguyên cho đẹp
      if (it.done || it.triangles < MIN_TRIANGLES || it.triangles * it.uses < budget * MIN_SHARE) continue;
      if (!worst || it.triangles * it.uses > worst.triangles * worst.uses) worst = it;
    }
    if (!worst) {
      if (!strict || total <= budget * HARD_LIMIT) break;
      strict = false;
      for (const it of items) it.done = it.cells < MIN_CELLS;
      continue;
    }
    const next = clusterPrimitives(worst.original, worst.cells);
    if (strict) {
      worst.area ??= worst.original.map(area);
      if (losesSurface(worst.area, next)) {
        worst.done = true;
        continue;
      }
    }
    const triangles = triangleCount(next);
    if (triangles > 0 && triangles < worst.triangles) {
      total -= (worst.triangles - triangles) * worst.uses;
      // Giữ nguyên thứ tự và số lượng vật liệu để ghép được một-một với lưới gốc
      worst.light = next.map((p, i) => (p.indices.length > 0 ? p : worst!.original[i]));
      worst.triangles = triangles;
    }
    worst.cells = Math.floor(worst.cells * 0.7);
    if (worst.cells < MIN_CELLS) worst.done = true;
  }
  return {
    trianglesBefore,
    trianglesAfter: total,
    thinnedParts: items.filter((it) => it.light).length,
    display: new Map(items.flatMap((it) => (it.light ? [[it.resource.id, it.light] as const] : []))),
  };
}
