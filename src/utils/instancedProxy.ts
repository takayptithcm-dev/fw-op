// Vẽ nhanh mô hình có hàng chục nghìn chi tiết lặp lại.
//
// Mỗi chi tiết SketchUp vốn là một lệnh vẽ riêng, 100.000 chi tiết thì card nào cũng giật. Ở đây các bản lặp
// (cùng hình, cùng vật liệu) được gom thành một lệnh. Các mesh gốc vẫn còn nguyên trong mô hình nhưng không được
// vẽ trực tiếp: chọn khối, đo, bắt góc, xuất bản vẽ vẫn đọc từ mesh gốc nên chính xác tuyệt đối.
//
// Bản vẽ thay tự cập nhật trước mỗi lần render (scene.onBeforeRender), nên ẩn khối, tô màu khối đang chọn
// hay chỉ vẽ vài khối khi xuất BVKT đều đúng mà các phần đó không cần biết tới file này.

import * as THREE from "three";

const MIN_MESHES = 1500;
/** Số mesh gốc trung bình trên mỗi lệnh vẽ sau khi gom; thấp hơn thì gom không có lợi */
const MIN_GAIN = 3;

/** Nút trong file GLB ghép từng lưới gốc với lưới giảm nhẹ dùng để hiển thị */
export const LOD_NODE_NAME = "__fw_lod";

const lodOf = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Tách các cặp lưới gốc / lưới nhẹ khỏi scene vừa nạp */
export function takeDisplayMeshes(root: THREE.Object3D): void {
  const nodes: THREE.Object3D[] = [];
  root.traverse((n) => {
    if (n.name.startsWith(LOD_NODE_NAME)) nodes.push(n);
  });
  const meshesIn = (n: THREE.Object3D) => {
    const out: THREE.Mesh[] = [];
    n.traverse((c) => (c as THREE.Mesh).isMesh && out.push(c as THREE.Mesh));
    return out;
  };
  for (const node of nodes) {
    node.removeFromParent();
    const [full, light] = node.children.map(meshesIn);
    if (!full || !light || full.length !== light.length) continue;
    full.forEach((mesh, i) => lodOf.set(mesh.geometry, light[i].geometry));
  }
}

/** Chi tiết có lưới nhẹ chiếm trên mức này trên màn hình thì được vẽ bằng lưới gốc */
const DETAIL_PX = 110;
const DETAIL_MAX = 80;
const DETAIL_TRIANGLES = 6_000_000;
/** Chỉ tính lại khi camera đã đứng yên, để lúc xoay không tốn thêm gì */
const DETAIL_DELAY_MS = 180;

/** Chọn những chi tiết đang được nhìn gần, to nhất trước, trong giới hạn số tam giác */
export function pickDetailed(
  candidates: Array<{ index: number; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }>, camera: THREE.Camera, viewHeight: number
): Set<number> {
  const view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(view);
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const perspective = (camera as THREE.PerspectiveCamera).isPerspectiveCamera;
  const scale = (camera.projectionMatrix.elements[5] * viewHeight) / 2;
  const sphere = new THREE.Sphere();
  const near: Array<{ index: number; px: number; triangles: number }> = [];
  for (const { index, geometry, matrix } of candidates) {
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    sphere.copy(geometry.boundingSphere!).applyMatrix4(matrix);
    if (!frustum.intersectsSphere(sphere)) continue;
    const distance = perspective ? Math.max(sphere.radius * 0.5, eye.distanceTo(sphere.center)) : 1;
    const px = (2 * sphere.radius * scale) / distance;
    if (px >= DETAIL_PX) near.push({ index, px, triangles: (geometry.index?.count ?? geometry.attributes.position.count) / 3 });
  }
  near.sort((a, b) => b.px - a.px);
  const out = new Set<number>();
  let total = 0;
  for (const n of near) {
    if (out.size >= DETAIL_MAX) break;
    if (total + n.triangles > DETAIL_TRIANGLES) continue;
    total += n.triangles;
    out.add(n.index);
  }
  return out;
}

interface Bucket {
  /** Bản thường và bản soi gương (định thức âm) phải vẽ riêng, nếu không mặt sẽ bị lật */
  mesh: THREE.InstancedMesh;
  sources: number[];
}

const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1);

/**
 * Gắn bản vẽ nhanh cho `model` trong `scene`. Trả về hàm gỡ bỏ, hoặc null nếu mô hình không cần.
 * Gọi sau khi mô hình đã được đặt đúng vị trí. `requestRender`: xin vẽ thêm một khung khi camera đã dừng.
 */
export function attachInstancedProxy(scene: THREE.Scene, model: THREE.Object3D, requestRender: () => void = () => undefined): (() => void) | null {
  const meshes: THREE.Mesh[] = [];
  let simple = true;
  model.updateWorldMatrix(true, true);
  model.traverse((n) => {
    const m = n as THREE.Mesh;
    if (m.isMesh) {
      meshes.push(m);
      if ((n as THREE.SkinnedMesh).isSkinnedMesh || (n as THREE.InstancedMesh).isInstancedMesh || m.morphTargetInfluences) simple = false;
    } else if ((n as THREE.Line).isLine || (n as THREE.Points).isPoints || (n as THREE.Sprite).isSprite) simple = false;
  });
  if (!simple || meshes.length < MIN_MESHES) return null;

  const groups = new Map<THREE.BufferGeometry, Map<unknown, { plain: number[]; mirrored: number[] }>>();
  let groupCount = 0;
  meshes.forEach((m, i) => {
    let byMaterial = groups.get(m.geometry);
    if (!byMaterial) groups.set(m.geometry, (byMaterial = new Map()));
    let g = byMaterial.get(m.material);
    if (!g) {
      byMaterial.set(m.material, (g = { plain: [], mirrored: [] }));
      groupCount++;
    }
    (m.matrixWorld.determinant() < 0 ? g.mirrored : g.plain).push(i);
  });
  if (meshes.length / groupCount < MIN_GAIN) return null;

  const proxy = new THREE.Group();
  proxy.name = "__fw_instanced";
  const buckets: Bucket[] = [];
  for (const [geometry, byMaterial] of groups) {
    for (const [material, g] of byMaterial) {
      for (const [sources, mirrored] of [[g.plain, false], [g.mirrored, true]] as const) {
        if (sources.length === 0) continue;
        const mesh = new THREE.InstancedMesh(lodOf.get(geometry) ?? geometry, material as THREE.Material, sources.length);
        mesh.castShadow = meshes[sources[0]].castShadow;
        mesh.receiveShadow = meshes[sources[0]].receiveShadow;
        mesh.matrixAutoUpdate = false;
        if (mirrored) mesh.matrix.copy(FLIP);
        mesh.userData.mirrored = mirrored;
        proxy.add(mesh);
        buckets.push({ mesh, sources: [...sources] });
      }
    }
  }
  /** Khối đang đổi vật liệu (được chọn): vẽ riêng từng cái */
  const special = new THREE.Group();
  proxy.add(special);
  scene.add(proxy);

  const base = meshes.map((m) => m.material);
  const thinned = meshes.flatMap((m, index) => (lodOf.has(m.geometry) ? [{ index, geometry: m.geometry, matrix: m.matrixWorld }] : []));
  let detailed = new Set<number>();
  // 0 ẩn, 1 vẽ gom, 2 vẽ riêng (đang chọn, hoặc đang được nhìn gần); 255 = chưa tính
  const state = new Uint8Array(meshes.length).fill(255);
  const _m = new THREE.Matrix4();

  const sync = () => {
    let specialChanged = false;
    for (const bucket of buckets) {
      let changed = false;
      for (const i of bucket.sources) {
        const m = meshes[i];
        const next = !m.visible ? 0 : m.material === base[i] && !detailed.has(i) ? 1 : 2;
        if (next !== state[i]) {
          if (next === 2 || state[i] === 2) specialChanged = true;
          state[i] = next;
          changed = true;
        }
      }
      if (!changed) continue;
      let count = 0;
      for (const i of bucket.sources) {
        if (state[i] !== 1) continue;
        _m.copy(meshes[i].matrixWorld);
        if (bucket.mesh.userData.mirrored) _m.premultiply(FLIP);
        bucket.mesh.setMatrixAt(count++, _m);
      }
      bucket.mesh.count = count;
      bucket.mesh.visible = count > 0;
      bucket.mesh.instanceMatrix.needsUpdate = true;
      bucket.mesh.computeBoundingSphere();
    }
    // Đổi khối chọn này sang khối chọn khác: vật liệu thay mà trạng thái vẫn là "vẽ riêng"
    if (!specialChanged) {
      for (const c of special.children as THREE.Mesh[]) {
        if (c.material !== meshes[c.userData.source as number].material) specialChanged = true;
      }
    }
    if (specialChanged) {
      special.clear();
      state.forEach((s, i) => {
        if (s !== 2) return;
        const src = meshes[i];
        const copy = new THREE.Mesh(src.geometry, src.material);
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(src.matrixWorld);
        copy.matrixWorldNeedsUpdate = true;
        copy.castShadow = src.castShadow;
        copy.receiveShadow = src.receiveShadow;
        copy.userData.source = i;
        special.add(copy);
      });
    }
    // Render đã tính xong ma trận trước khi gọi hàm này, nên vật vừa thêm phải tự cập nhật
    proxy.updateMatrixWorld(true);
  };

  // Mô hình đứng yên: bỏ qua việc tính lại hàng trăm nghìn ma trận mỗi khung hình
  const settledParent = model.parent ? model.parent.matrixWorld.clone() : new THREE.Matrix4();
  const settledLocal = model.matrix.clone();
  const original = model.updateMatrixWorld;
  model.updateMatrixWorld = function (this: THREE.Object3D, force?: boolean) {
    if (this.matrixAutoUpdate) this.updateMatrix();
    const parent = this.parent?.matrixWorld;
    if ((!parent || parent.equals(settledParent)) && this.matrix.equals(settledLocal)) return;
    original.call(this, force);
    if (parent) settledParent.copy(parent);
    settledLocal.copy(this.matrix);
    state.fill(255);
  };

  const wasVisible = model.visible;
  model.visible = false;
  const before = scene.onBeforeRender;
  const lastView = new THREE.Matrix4();
  const view = new THREE.Matrix4();
  const size = new THREE.Vector2();
  let movedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settled = thinned.length === 0;
  scene.onBeforeRender = (...args) => {
    before.apply(scene, args);
    const [renderer, , camera, target] = args;
    // Ảnh chụp khi xuất bản vẽ dùng camera khác, vẽ vào khung riêng: không đụng tới
    if (thinned.length > 0 && !target) {
      view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const now = performance.now();
      if (!view.equals(lastView)) {
        lastView.copy(view);
        movedAt = now;
        settled = false;
        clearTimeout(timer);
        timer = setTimeout(requestRender, DETAIL_DELAY_MS + 20);
      } else if (!settled && now - movedAt > DETAIL_DELAY_MS) {
        settled = true;
        detailed = pickDetailed(thinned, camera, renderer.getSize(size).y);
      }
    }
    sync();
  };

  return () => {
    clearTimeout(timer);
    scene.onBeforeRender = before;
    scene.remove(proxy);
    model.visible = wasVisible;
    delete (model as { updateMatrixWorld?: unknown }).updateMatrixWorld;
    for (const { mesh } of buckets) mesh.dispose();
    for (const geometry of groups.keys()) lodOf.get(geometry)?.dispose();
  };
}
