import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { extractModelGroups } from "../src/utils/modelGroups";
import { arrangeRhino, keepRootTransform, layersOf, mergeMaterialSplits, restoreNames, takeHidden, tagSketchUpNames } from "../src/utils/modelStructure";

const box = (name = "", w = 1, x = 0, y = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1, 0.1), new THREE.MeshStandardMaterial());
  m.name = name;
  m.position.set(x, y, 0);
  return m;
};
const names = (root: THREE.Object3D) => extractModelGroups(root).map((g) => g.name);

test("file trục Z hướng lên và file tính bằng inch giữ đúng hướng, đúng cỡ sau khi mở", () => {
  const raw = new THREE.Group();
  raw.rotation.x = -Math.PI / 2;
  raw.scale.setScalar(0.0254);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(100, 2, 80));
  raw.add(wall);
  const size = new THREE.Box3().setFromObject(keepRootTransform(raw)).getSize(new THREE.Vector3());
  assert.deepEqual(size.toArray().map((v) => Math.round(v * 1000)), [2540, 2032, 51]);
});

test("nút ngoài cùng bị xoay và có tên riêng không làm hai khối gộp thành một", () => {
  const raw = new THREE.Group();
  raw.name = "BanVeQuay";
  raw.rotation.x = -Math.PI / 2;
  raw.add(box("Vách", 1, 0), box("Quầy", 1, 3));
  assert.deepEqual(names(keepRootTransform(raw)), ["Vách", "Quầy"]);
});

test("tên gốc trong file giữ nguyên dấu chấm và số, hai khối trùng tên được đánh số", () => {
  const root = new THREE.Group();
  for (const [shown, raw] of [["Đèn_spot_12m", "Đèn spot 1.2m"], ["Cột_150", "Cột 150"], ["Cột_150_1", "Cột 150"], ["LOGOdxf", "LOGO.dxf"]]) {
    const g = new THREE.Group();
    g.name = shown;
    g.userData.name = raw;
    g.add(box("a", 1, root.children.length * 3), box("b", 1, root.children.length * 3));
    root.add(g);
  }
  restoreNames(root);
  assert.deepEqual(names(root), ["Đèn spot 1.2m", "Cột 150 #1", "Cột 150 #2", "LOGO.dxf"]);
});

test("SketchUp: layer, khối đang ẩn và tên khối đi theo mô hình", () => {
  const node = (name: string, layer: string, more: object = {}, children: unknown[] = []) => ({ name, definitionName: `Def ${name}`, nameIsGenerated: false, layer, children, ...more });
  const tree = node("ROOT", "Layer0", {}, [node("Vách", "VACH", {}, [node("Tấm", "VACH")]), node("Đèn", "DEN"), node("Component_889", "Layer0", { nameIsGenerated: true, hidden: true })]);
  tagSketchUpNames(tree as never, { DEN: true });
  // Trình nạp GLB để tên đã lọc vào name và tên gốc vào userData.name
  const build = (n: typeof tree): THREE.Object3D => {
    const o = n.children.length ? new THREE.Group() : box("x");
    o.userData.name = n.name;
    (n.children as (typeof tree)[]).forEach((c) => o.add(build(c)));
    return o;
  };
  const root = build(tree);
  restoreNames(root);
  assert.deepEqual(root.children.map((c) => c.name), ["Vách", "Đèn", "Def Component_889"]);
  const hidden = takeHidden(root);
  assert.equal(hidden.size, 2, "đèn ở layer tắt và khối bị ẩn đều phải ẩn");
  root.traverse((o) => assert.equal(o.visible, true));
  const layers = layersOf(root);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
  assert.deepEqual(meshes.map((m) => layers.get(m.uuid)), ["VACH", "DEN", undefined]);
});

test("tấm có nhiều màu vẫn là một chi tiết, không bị tách theo màu", () => {
  const root = new THREE.Group();
  const shared = [new THREE.PlaneGeometry(1, 1), new THREE.PlaneGeometry(1, 1)];
  const mats = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
  const links = new Map<object, { meshes?: number; primitives?: number }>();
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    g.name = `Tấm ${i}`;
    g.position.x = i * 3;
    shared.forEach((geo, k) => {
      const m = new THREE.Mesh(geo, mats[k]);
      links.set(m, { meshes: 0, primitives: k });
      g.add(m);
    });
    root.add(g);
  }
  mergeMaterialSplits(root, links);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
  assert.equal(meshes.length, 2);
  assert.equal(meshes[0].name, "Tấm 0");
  assert.equal(meshes[0].geometry.getAttribute("position").count, 8);
  assert.equal(meshes[0].geometry.index!.count, 12);
  assert.deepEqual(meshes[0].geometry.groups.map((g) => [g.start, g.count, g.materialIndex]), [[0, 6, 0], [6, 6, 1]]);
  assert.equal(meshes[0].geometry, meshes[1].geometry, "bản lặp phải dùng chung lưới");
  assert.equal(meshes[0].material, meshes[1].material, "bản lặp phải dùng chung bộ màu");
});

test("hai tấm giống nhau đặt cạnh nhau là hai chi tiết, không bị ghép làm một", () => {
  const root = new THREE.Group();
  const links = new Map<object, { meshes?: number; primitives?: number; nodes?: number }>();
  for (let i = 0; i < 3; i++) {
    const m = box(`Chân ${i}`, 1, i * 2);
    links.set(m, { meshes: 0, primitives: 0, nodes: i });
    root.add(m);
  }
  mergeMaterialSplits(root, links);
  assert.equal(root.children.length, 3);
  assert.equal(new THREE.Box3().setFromObject(root).max.x, 4.5);
});

const rhinoFile = (o: { groups: boolean; named: boolean }) => {
  const layers = [
    { index: 0, name: "BOOTH", id: "l0", parentLayerId: "0", visible: true },
    { index: 1, name: "VACH", id: "l1", parentLayerId: "l0", visible: true },
    { index: 2, name: "DEN", id: "l2", parentLayerId: "l0", visible: false },
  ];
  const root = new THREE.Object3D();
  const add = (name: string, layerIndex: number, x: number, groupIds?: number[]) => {
    const m = box("", 1, x);
    m.name = o.named ? name : "";
    m.userData.attributes = { name: m.name, layerIndex, ...(o.groups && groupIds ? { groupIds } : {}) };
    root.add(m);
  };
  add("Lưng", 1, 0, [0]);
  add("Nẹp", 1, 0.5, [0]);
  add("Hông", 1, 5);
  add("Đèn", 2, 0.2);
  return { root, data: { layers, groups: [{ index: 0, name: "Vách hậu" }], objects: [] } };
};

test("Rhino: nhóm trong file thành nhóm trong app, layer cha con ghi đủ, layer tắt thì ẩn", () => {
  const { root, data } = rhinoFile({ groups: true, named: true });
  arrangeRhino(root, data);
  assert.deepEqual(names(root).sort(), ["Hông", "Vách hậu", "Đèn"].sort());
  assert.equal(takeHidden(root).size, 1);
  assert.deepEqual([...new Set(layersOf(root).values())], ["BOOTH / VACH", "BOOTH / DEN"]);
});

test("Rhino không gộp nhóm, không đặt tên: mỗi vật một dòng, tên theo layer, không trộn layer", () => {
  const { root, data } = rhinoFile({ groups: false, named: false });
  arrangeRhino(root, data);
  assert.deepEqual(names(root).sort(), ["DEN 01", "VACH 01", "VACH 02", "VACH 03"]);
});

test("Rhino: block lồng block đặt đúng chỗ và mang tên block", () => {
  const xf = (x: number) => ({ array: [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] });
  const part = box("Chân", 1);
  part.userData.attributes = { id: "o1", name: "Chân", layerIndex: 0, isInstanceDefinitionObject: true };
  const objects = [
    { objectType: "InstanceDefinition", attributes: { id: "d1", name: "Chân bàn", objectIds: ["o1"] } },
    { objectType: "InstanceDefinition", attributes: { id: "d2", name: "Bàn", objectIds: ["r1", "r2"] } },
    { objectType: "InstanceReference", attributes: { id: "r1", isInstanceDefinitionObject: true, layerIndex: 0 }, geometry: { parentIdefId: "d1", xform: xf(-2) } },
    { objectType: "InstanceReference", attributes: { id: "r2", isInstanceDefinitionObject: true, layerIndex: 0 }, geometry: { parentIdefId: "d1", xform: xf(2) } },
    { objectType: "InstanceReference", attributes: { id: "r3", layerIndex: 0 }, geometry: { parentIdefId: "d2", xform: xf(100) } },
  ];
  const root = new THREE.Object3D();
  // three đặt mọi lần chèn block ở ngoài cùng, kể cả block nằm trong block khác
  for (const r of objects.slice(2)) {
    const o = new THREE.Object3D();
    if (r.geometry!.parentIdefId === "d1") o.add(part.clone());
    root.add(o);
  }
  arrangeRhino(root, { layers: [{ index: 0, name: "Default", id: "l", parentLayerId: "0", visible: true }], groups: [], objects });
  const box3 = new THREE.Box3().setFromObject(root);
  root.add(box("Vách", 1, 50));
  assert.deepEqual([box3.min.x, box3.max.x], [97.5, 102.5]);
  assert.deepEqual(extractModelGroups(root).map((g) => [g.name, g.meshCount]), [["Bàn", 2], ["Vách", 1]]);
});

test("layer mặc định của Rhino tên Layer 01 vẫn cho mỗi vật một dòng, và nhóm biết mình ở layer nào", () => {
  const root = new THREE.Object3D();
  for (let i = 0; i < 5; i++) {
    const m = box("", 1, i * 0.9);
    m.userData.attributes = { name: "", layerIndex: i < 3 ? 0 : 1 };
    root.add(m);
  }
  arrangeRhino(root, { layers: [{ index: 0, name: "Layer 01", id: "a", visible: true }, { index: 1, name: "Layer 02", id: "b", visible: true }], groups: [], objects: [] });
  assert.deepEqual(extractModelGroups(root).map((g) => [g.name, g.layer]), [
    ["Layer 01 01", "Layer 01"], ["Layer 01 02", "Layer 01"], ["Layer 01 03", "Layer 01"], ["Layer 02 01", "Layer 02"], ["Layer 02 02", "Layer 02"],
  ]);
});

test("quá nhiều vật rời: gom theo vị trí nhưng không trộn hai layer vào một khối", () => {
  const root = new THREE.Object3D();
  for (let i = 0; i < 300; i++) {
    const m = box("", 1, Math.floor(i / 2) * 0.5, i % 2 ? 0.2 : 0);
    m.userData.attributes = { name: "", layerIndex: i % 2 };
    root.add(m);
  }
  arrangeRhino(root, { layers: [{ index: 0, name: "VACH", id: "a", visible: true }, { index: 1, name: "SON", id: "b", visible: true }], groups: [], objects: [] });
  const layers = layersOf(root);
  const groups = extractModelGroups(root);
  assert.ok(groups.length < 150, String(groups.length));
  for (const g of groups) assert.equal(new Set(g.meshUuids.map((u) => layers.get(u))).size, 1, g.name);
});

test("nhiều khối có tên riêng không bị gộp theo khoảng cách", () => {
  const root = new THREE.Group();
  for (let i = 0; i < 90; i++) root.add(box(`Tấm ốp số ${i}A`, 1, i * 1.0));
  assert.equal(extractModelGroups(root).length, 90);
});

test("nhóm không tên mượn tên của chi tiết bên trong, giữ nguyên số đo trong tên", () => {
  const root = new THREE.Group();
  root.userData.trueStructure = true;
  for (const [i, inner] of ["D=300", "Cột 150", "Chân.001"].entries()) {
    const g = new THREE.Group();
    g.name = `Group#${i}`;
    g.add(box("", 1, i * 4), box(inner, 1, i * 4 + 0.5));
    root.add(g);
  }
  assert.deepEqual(names(root), ["D=300", "Cột 150", "Chân"]);
});
