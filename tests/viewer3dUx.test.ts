import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { cameraPose } from "../src/utils/cameraFit";
import { viewer3dKey } from "../src/utils/viewer3dKeys";
import { EdgeLines, FOV_PARALLEL, FOV_PERSPECTIVE, MaterialLook, clipRange, distanceRatio } from "../src/utils/viewerDisplay";

/** Chiếu 8 góc hộp lên màn hình, trả về mức phủ lớn nhất theo ngang và dọc (1 = chạm mép) */
function coverage(size: THREE.Vector3, preset: Parameters<typeof cameraPose>[0]["preset"], aspect: number) {
  const center = new THREE.Vector3(3, 1, -2);
  const { position, target } = cameraPose({ preset, center, size, fovDeg: 45, aspect });
  const cam = new THREE.PerspectiveCamera(45, aspect, 0.001, 1e5);
  cam.position.copy(position);
  cam.lookAt(target);
  cam.updateMatrixWorld();
  let x = 0, y = 0;
  for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) {
    const p = new THREE.Vector3(center.x + (i * size.x) / 2, center.y + (j * size.y) / 2, center.z + (k * size.z) / 2).project(cam);
    assert.ok(p.z < 1 && p.z > -1);
    x = Math.max(x, Math.abs(p.x));
    y = Math.max(y, Math.abs(p.y));
  }
  return { x, y };
}

test("căn khung: mô hình luôn nằm trọn, không quá nhỏ, ở mọi tỷ lệ màn hình", () => {
  const sizes = [new THREE.Vector3(3.955, 3.056, 6.004), new THREE.Vector3(0.32, 0.8, 0.25), new THREE.Vector3(12, 2.4, 0.1), new THREE.Vector3(0.05, 0.05, 30)];
  for (const size of sizes) for (const aspect of [0.45, 0.72, 1.4, 2.6]) for (const preset of ["iso", "front", "left", "right", "back", "top", "bottom"] as const) {
    const c = coverage(size, preset, aspect);
    const tag = `${preset} ${aspect} ${size.toArray()} -> ${c.x.toFixed(2)}, ${c.y.toFixed(2)}`;
    assert.ok(c.x <= 0.9 && c.y <= 0.75, "bị cắt: " + tag);
    assert.ok(c.x > 0.8 || c.y > 0.65, "quá nhỏ: " + tag);
  }
});

const k = (key: string, extra = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra });
const idle = { typing: false, dialogOpen: false, noteMode: false };

test("phím tắt: đổi công cụ, cả khi đang bật Caps Lock", () => {
  assert.equal(viewer3dKey(k("v"), idle), "inspect");
  assert.equal(viewer3dKey(k("Q"), idle), "marquee");
  assert.equal(viewer3dKey(k("r"), idle), "measure");
  assert.equal(viewer3dKey(k("m"), idle), "note");
  assert.equal(viewer3dKey(k("I"), idle), "isolate");
  assert.equal(viewer3dKey(k("f"), idle), "focus");
  assert.equal(viewer3dKey(k("z", { ctrlKey: true }), idle), "undo");
  assert.equal(viewer3dKey(k("y", { ctrlKey: true }), idle), "redo");
  assert.equal(viewer3dKey(k("Z", { ctrlKey: true, shiftKey: true }), idle), "redo");
  assert.equal(viewer3dKey(k("g", { ctrlKey: true }), idle), "group");
  assert.equal(viewer3dKey(k("G", { ctrlKey: true, shiftKey: true }), idle), "ungroup");
  assert.equal(viewer3dKey(k("g", { ctrlKey: true }), { ...idle, typing: true }), null);
  assert.equal(viewer3dKey(k("g", { ctrlKey: true }), { ...idle, noteMode: true }), null);
  assert.equal(viewer3dKey(k("z", { ctrlKey: true }), { ...idle, noteMode: true }), null, "đang ghi chú thì Ctrl+Z là của nét vẽ");
  assert.equal(viewer3dKey(k("z", { ctrlKey: true }), { ...idle, typing: true }), null);
  assert.equal(viewer3dKey(k("0"), idle), "fit");
  assert.equal(viewer3dKey(k("h"), idle), "panel");
  assert.equal(viewer3dKey(k("?", { shiftKey: true }), idle), "help");
});

test("phím tắt: đang gõ chữ hoặc có hộp thoại thì chỉ còn Esc", () => {
  for (const s of [{ ...idle, typing: true }, { ...idle, dialogOpen: true }])
    for (const key of ["v", "h", "m", "0", "?"]) assert.equal(viewer3dKey(k(key), s), null);
  assert.equal(viewer3dKey(k("Escape"), { ...idle, dialogOpen: true, typing: true }), "escape");
  // Gõ trong ô nhập ngoài hộp thoại: Esc để trình duyệt xử lý, không đổi gì trên mô hình
  assert.equal(viewer3dKey(k("Escape"), { ...idle, typing: true }), null);
});

test("phím tắt: Ctrl+C, Alt+... không đổi công cụ; đang ghi chú thì V, Q, R không nhảy ra ngoài", () => {
  assert.equal(viewer3dKey(k("v", { ctrlKey: true }), idle), null);
  assert.equal(viewer3dKey(k("r", { ctrlKey: true }), idle), null);
  assert.equal(viewer3dKey(k("h", { altKey: true }), idle), null);
  for (const key of ["v", "q", "r", "h", "0"]) assert.equal(viewer3dKey(k(key), { ...idle, noteMode: true }), null);
  assert.equal(viewer3dKey(k("m"), { ...idle, noteMode: true }), "note");
});

test("phím tắt: Ctrl+O mở file 3D, bấm kèm Shift như trước cũng được", () => {
  assert.equal(viewer3dKey(k("O", { ctrlKey: true, shiftKey: true }), idle), "open3d");
  assert.equal(viewer3dKey(k("o", { ctrlKey: true }), idle), "open3d");
});

test("chiếu song song: hình giữ nguyên cỡ, hai mặt trước sau của khối lệch nhau dưới 1%", () => {
  const cam = new THREE.PerspectiveCamera(FOV_PERSPECTIVE, 1.5, 0.01, 1000);
  const widthAt = (z: number) => {
    Object.assign(cam, clipRange(cam.position.z, 3));
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const p = new THREE.Vector3(1, 0, z).project(cam);
    assert.ok(p.z > -1 && p.z < 1, "khối phải nằm trong tầm nhìn của camera");
    return p.x;
  };
  cam.position.z = 6;
  const before = widthAt(0);
  assert.ok(widthAt(1.5) / widthAt(-1.5) > 1.5);
  cam.position.z = 6 * distanceRatio(FOV_PERSPECTIVE, FOV_PARALLEL);
  cam.fov = FOV_PARALLEL;
  assert.ok(Math.abs(widthAt(0) / before - 1) < 1e-6);
  assert.ok(widthAt(1.5) / widthAt(-1.5) < 1.01);
});

test("đường viền: chỉ kẻ cạnh thật, ẩn khối nào thì viền khối đó mất theo", async () => {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  const b = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2, 48), mat);
  b.position.x = 5;
  b.updateMatrixWorld();
  const edges = await new Promise<EdgeLines>((done) => {
    const e: EdgeLines = new EdgeLines([a, b], () => done(e));
    e.start();
  });
  assert.equal(edges.count, (12 + 48 * 2) * 2, "hộp 12 cạnh, trụ chỉ có hai vòng tròn, thân cong không bị kẻ sọc");
  b.visible = false;
  edges.refresh();
  assert.equal(edges.count, 24);
});

test("nhìn xuyên rồi quay về: vật liệu trở lại y như file gốc, khối đang chọn vẫn đặc", () => {
  const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.1 });
  const wood = new THREE.MeshStandardMaterial();
  const look = new MaterialLook([new THREE.Mesh(new THREE.BoxGeometry(), [glass, wood])]);
  look.apply("xray", true);
  assert.deepEqual([glass.opacity, wood.opacity, wood.transparent, wood.depthWrite], [0.1, 0.22, true, false]);
  const picked = look.solidCopy(wood);
  assert.deepEqual([picked.opacity, picked.transparent, picked.depthWrite], [1, false, true]);
  look.apply("wire", true);
  assert.equal(wood.visible, false);
  look.apply("shaded", true);
  assert.deepEqual([glass.opacity, glass.transparent, wood.opacity, wood.transparent, wood.depthWrite, wood.visible, wood.wireframe], [0.1, true, 1, false, true, true, false]);
});
