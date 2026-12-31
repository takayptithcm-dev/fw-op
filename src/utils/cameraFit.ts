import * as THREE from "three";

export type FitPreset = "iso" | "fit" | "front" | "back" | "left" | "right" | "top" | "bottom";

/** Hướng từ tâm mô hình tới camera */
const VIEW_DIR: Record<FitPreset, [number, number, number]> = {
  iso: [0.72, 0.52, 0.85],
  fit: [0.72, 0.52, 0.85],
  front: [0, 0, 1],
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 1, 0.016],
  bottom: [0, -1, 0.016],
};

/** Phần khung hình mô hình được phép chiếm. Chừa trên dưới cho thanh góc nhìn và thanh xuất file. */
const FILL_X = 0.88;
const FILL_Y = 0.72;

/**
 * Vị trí camera để cả hộp bao nằm trọn trong khung, tính theo tỷ lệ ngang/dọc thật.
 * Khung hẹp (điện thoại, mở bảng thuộc tính) thì camera tự lùi ra thay vì cắt mất hai bên.
 */
export function cameraPose(o: { preset: FitPreset; center: THREE.Vector3; size: THREE.Vector3; fovDeg: number; aspect: number }) {
  const dir = new THREE.Vector3(...VIEW_DIR[o.preset]).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
  const up = dir.clone().cross(right);
  const tanY = Math.tan(THREE.MathUtils.degToRad(o.fovDeg) / 2);
  const tanX = tanY * Math.max(o.aspect, 0.01);

  let dist = 0;
  const corner = new THREE.Vector3();
  for (const i of [-0.5, 0.5]) for (const j of [-0.5, 0.5]) for (const k of [-0.5, 0.5]) {
    corner.set(o.size.x * i, o.size.y * j, o.size.z * k);
    const need = Math.max(Math.abs(corner.dot(right)) / (tanX * FILL_X), Math.abs(corner.dot(up)) / (tanY * FILL_Y));
    dist = Math.max(dist, corner.dot(dir) + need);
  }
  return { position: o.center.clone().addScaledVector(dir, Math.max(dist, 1e-3)), target: o.center.clone() };
}
