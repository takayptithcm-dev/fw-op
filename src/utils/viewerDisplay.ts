// Kiểu hiển thị khung 3D: khối có viền, khối trơn, nhìn xuyên, khung dây. Và phép chiếu song song.

import * as THREE from "three";

export type DisplayMode = "edges" | "shaded" | "xray" | "wire";
export const DISPLAY_MODES: { id: DisplayMode; label: string; hint: string }[] = [
  { id: "edges", label: "Khối có viền", hint: "Có đường viền cạnh, dễ thấy từng tấm" },
  { id: "shaded", label: "Khối trơn", hint: "Chỉ màu và ảnh dán, giống ảnh phối cảnh" },
  { id: "xray", label: "Nhìn xuyên", hint: "Khối trong mờ, thấy được khung bên trong" },
  { id: "wire", label: "Khung dây", hint: "Chỉ còn đường nét" },
];

/** Hai mặt lệch nhau hơn mức này mới là cạnh, cùng mức với bản vẽ AutoCAD thì mặt cong không bị kẻ sọc */
const CREASE_DEG = 30;
/** Khối cong dày lưới (chai, hoa văn) không có cạnh đáng kẻ mà tính rất lâu */
const MAX_TRIANGLES_EACH = 60_000;
const MAX_TRIANGLES_ALL = 1_500_000;
const MAX_SEGMENTS = 500_000;
/** Mỗi lần chỉ tính trong bấy nhiêu mili giây rồi nhường cho việc xoay hình */
const SLICE_MS = 10;

const triangles = (g: THREE.BufferGeometry) => (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;

/** Đường viền của cả mô hình gom vào một lệnh vẽ */
export class EdgeLines {
  readonly lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  /** Còn khối chưa có viền vì mô hình quá nặng */
  partial = false;
  private ready = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private byGeometry = new Map<THREE.BufferGeometry, Float32Array | null>();
  private drawn: { mesh: THREE.Mesh; edges: Float32Array }[] = [];

  constructor(private meshes: THREE.Mesh[], private onReady: () => void) {
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x24313d, transparent: true, opacity: 0.5 }));
    this.lines.frustumCulled = false;
    this.lines.raycast = () => undefined;
  }

  get count() {
    return this.lines.geometry.getAttribute("position")?.count ?? 0;
  }

  /** Tính dần ở những lúc rảnh; gọi lại nhiều lần cũng chỉ tính một lần */
  start() {
    if (this.ready || this.timer !== undefined) return;
    const size = new Map(this.meshes.map((m) => [m, sizeOf(m)]));
    const queue = [...this.meshes].sort((a, b) => size.get(b)! - size.get(a)!);
    let at = 0;
    let budget = MAX_TRIANGLES_ALL;
    let segments = 0;
    const step = () => {
      const until = performance.now() + SLICE_MS;
      while (at < queue.length && performance.now() < until) {
        const mesh = queue[at++];
        let edges = this.byGeometry.get(mesh.geometry);
        if (edges === undefined) {
          const n = triangles(mesh.geometry);
          edges = null;
          if (n <= MAX_TRIANGLES_EACH && n <= budget) {
            budget -= n;
            edges = new THREE.EdgesGeometry(mesh.geometry, CREASE_DEG).attributes.position.array as Float32Array;
          } else this.partial = true;
          this.byGeometry.set(mesh.geometry, edges);
        }
        if (!edges || edges.length === 0) continue;
        if (segments + edges.length / 6 > MAX_SEGMENTS) {
          this.partial = true;
          continue;
        }
        segments += edges.length / 6;
        this.drawn.push({ mesh, edges });
      }
      if (at < queue.length) {
        this.timer = setTimeout(step, 0);
        return;
      }
      this.timer = undefined;
      this.ready = true;
      this.refresh();
      this.onReady();
    };
    this.timer = setTimeout(step, 0);
  }

  /** Gọi lại sau khi ẩn hiện khối */
  refresh() {
    if (!this.ready) return;
    const shown = this.drawn.filter((d) => d.mesh.visible);
    const out = new Float32Array(shown.reduce((s, d) => s + d.edges.length, 0));
    let at = 0;
    for (const { mesh, edges } of shown) {
      const e = mesh.matrixWorld.elements;
      for (let i = 0; i < edges.length; i += 3) {
        const x = edges[i], y = edges[i + 1], z = edges[i + 2];
        out[at++] = e[0] * x + e[4] * y + e[8] * z + e[12];
        out[at++] = e[1] * x + e[5] * y + e[9] * z + e[13];
        out[at++] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
    }
    this.lines.geometry.dispose();
    this.lines.geometry = new THREE.BufferGeometry();
    this.lines.geometry.setAttribute("position", new THREE.BufferAttribute(out, 3));
  }

  dispose() {
    clearTimeout(this.timer);
    this.lines.removeFromParent();
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}

function sizeOf(mesh: THREE.Mesh) {
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  return (g.boundingSphere?.radius ?? 0) * mesh.matrixWorld.getMaxScaleOnAxis();
}

type Look = Pick<THREE.Material, "transparent" | "opacity" | "depthWrite" | "polygonOffset" | "polygonOffsetFactor" | "polygonOffsetUnits" | "visible"> & { wireframe?: boolean };
const LOOK_KEYS = ["transparent", "opacity", "depthWrite", "polygonOffset", "polygonOffsetFactor", "polygonOffsetUnits", "visible"] as const;

/** Đổi cách vẽ vật liệu của mô hình và nhớ trạng thái gốc để trả lại */
export class MaterialLook {
  private original = new Map<THREE.Material, Look>();

  constructor(meshes: THREE.Mesh[]) {
    for (const m of meshes) {
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!mat || this.original.has(mat)) continue;
        const look = Object.fromEntries(LOOK_KEYS.map((k) => [k, mat[k]])) as unknown as Look;
        if ("wireframe" in mat) look.wireframe = Boolean(mat.wireframe);
        this.original.set(mat, look);
      }
    }
  }

  /** `hasEdges`: đã có đường viền để thay cho mặt khối khi xem khung dây */
  apply(mode: DisplayMode, hasEdges: boolean) {
    for (const [mat, look] of this.original) {
      Object.assign(mat, look);
      if (mode === "edges") Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      if (mode === "xray") Object.assign(mat, { transparent: true, opacity: Math.min(look.opacity, 0.22), depthWrite: false });
      if (mode === "wire") {
        if (hasEdges) mat.visible = false;
        else if ("wireframe" in mat) mat.wireframe = true;
      }
      mat.needsUpdate = true;
    }
  }

  /** Bản sao dùng để tô khối đang chọn: luôn là khối đặc, kể cả khi đang nhìn xuyên */
  solidCopy(mat: THREE.Material): THREE.Material {
    const copy = mat.clone();
    const look = this.original.get(mat);
    if (look) Object.assign(copy, look, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    return copy;
  }
}

/** Phối cảnh như mắt nhìn */
export const FOV_PERSPECTIVE = 45;
/**
 * Chiếu song song: camera đứng rất xa với góc nhìn rất hẹp, hai cạnh song song lệch nhau dưới 1%.
 * Giữ nguyên loại camera nên chọn khối, đo, ghi chú, chụp ảnh đều chạy như cũ.
 */
export const FOV_PARALLEL = 0.6;

const halfTan = (deg: number) => Math.tan(THREE.MathUtils.degToRad(deg) / 2);
/** Camera phải lùi xa gấp mấy lần khi đổi góc nhìn để hình trên màn hình giữ nguyên cỡ */
export const distanceRatio = (fromFov: number, toFov: number) => halfTan(fromFov) / halfTan(toFov);

/** Mặt cắt gần, xa của camera bám theo khoảng cách, để đứng rất xa mà khối không bị nhấp nháy */
export function clipRange(distance: number, maxDim: number): { near: number; far: number } {
  return { near: Math.max(maxDim * 0.002, 0.005, distance - maxDim * 6), far: distance + Math.max(maxDim * 80, 200) };
}
