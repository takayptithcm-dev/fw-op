import test from "node:test";
import assert from "node:assert/strict";
import { clusterPrimitives, thinHeavyResources, triangleCount } from "../src/utils/meshThinning";
import { dropRenderLights, dropScaleFigure } from "../src/utils/sketchUpToGlb";
import { attachInstancedProxy, pickDetailed } from "../src/utils/instancedProxy";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { patchOpenSkp } from "../tools/openSkpPatch";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b} (±${eps})`);

/** Quả cầu nhiều tam giác, giống chi tiết nhỏ dày lưới trong file SketchUp */
function sphere(n: number) {
  const p: number[] = [], u: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const a = (i / n) * Math.PI, b = (j / n) * 2 * Math.PI;
    p.push(Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b));
    u.push(i / n, j / n);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = i * (n + 1) + j;
    idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
  }
  const positions = new Float32Array(p);
  return { positions, normals: positions.slice(), uvs: new Float32Array(u), indices: new Uint32Array(idx) };
}
const extent = (a: Float32Array, axis: number) => {
  const v = [...a].filter((_, i) => i % 3 === axis);
  return Math.max(...v) - Math.min(...v);
};

test("mesh thinning keeps outer size and leaves ordinary files alone", () => {
  const ball = sphere(120);
  const [thin] = clusterPrimitives([ball], 16);
  assert.ok(triangleCount([thin]) < triangleCount([ball]) / 5);
  for (const axis of [0, 1, 2]) near(extent(thin.positions, axis), extent(ball.positions, axis));

  const make = () => [{ id: "ball", primitives: [sphere(120)] }, { id: "panel", primitives: [sphere(4)] }];
  const uses = new Map([["ball", 1000], ["panel", 5]]);
  const untouched = make();
  assert.equal(thinHeavyResources(untouched, uses, 1e9).thinnedParts, 0);
  const heavy = make();
  const report = thinHeavyResources(heavy, uses, 2_000_000);
  assert.equal(report.thinnedParts, 1);
  assert.ok(report.trianglesAfter <= 2_000_000);
  assert.equal(triangleCount(heavy[1].primitives), 32);
  // Lưới gốc còn nguyên để đo và xuất file; chỉ lưới hiển thị là nhẹ đi
  assert.equal(triangleCount(heavy[0].primitives), triangleCount([ball]));
  assert.ok(triangleCount(report.display.get("ball")!) <= 2000);
});

const skpNode = (name: string, mesh?: string, children: unknown[] = []) =>
  ({ name, definitionName: name, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], meshResourceId: mesh, children }) as never as Parameters<typeof dropScaleFigure>[0];
const boxPoints = (w: number, h: number, d: number) => ({ primitives: [{ positions: new Float32Array([0, 0, 0, w, h, d]) }] });

test("SketchUp's own person and render lights do not count, real parts with the same name do", () => {
  const res = [{ id: "man", ...boxPoints(0.6, 1.86, 0.3) }, { id: "wall", ...boxPoints(3, 2, 0.1) }];
  const root = skpNode("ROOT", undefined, [skpNode("ThomThom", "man"), skpNode("Chris", "wall"), skpNode("Vách", "wall", [skpNode("Enscape.RectangularLight#1", "wall")])]);
  assert.equal(dropRenderLights(root), 1);
  assert.equal(dropScaleFigure(root, res), "ThomThom");
  assert.deepEqual(root.children.map((c) => c.name), ["Chris", "Vách"]);
  // File chỉ có mỗi hình người thì phải để lại
  assert.equal(dropScaleFigure(skpNode("ROOT", undefined, [skpNode("ThomThom", "man")]), res), null);
});

test("instanced drawing follows hidden and highlighted parts and restores the model", () => {
  const scene = new THREE.Scene();
  const model = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  for (let i = 0; i < 2000; i++) {
    const m = new THREE.Mesh(geometry, material);
    m.position.x = i;
    if (i % 2) m.scale.x = -1;
    model.add(m);
  }
  scene.add(model);
  const detach = attachInstancedProxy(scene, model)!;
  const draw = () => (scene.onBeforeRender as (...a: unknown[]) => void)(null, scene, null, null);
  const proxy = scene.getObjectByName("__fw_instanced")!;
  const total = () => {
    let n = 0;
    proxy.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) n += (o as THREE.InstancedMesh).count; });
    return n;
  };
  draw();
  assert.equal(total(), 2000);
  assert.equal(model.visible, false);
  // Bản soi gương nằm đúng chỗ
  const mirrored = proxy.children.find((c) => c.userData.mirrored) as THREE.InstancedMesh;
  const at = new THREE.Matrix4();
  mirrored.getMatrixAt(0, at);
  assert.ok(at.premultiply(mirrored.matrixWorld).equals((model.children[1] as THREE.Mesh).matrixWorld));
  const a = model.children[5] as THREE.Mesh;
  a.visible = false;
  const b = model.children[7] as THREE.Mesh;
  b.material = material.clone();
  draw();
  assert.equal(total(), 1998);
  const special = proxy.children.find((c) => !(c as THREE.InstancedMesh).isInstancedMesh)!;
  assert.equal(special.children.length, 1);
  assert.equal((special.children[0] as THREE.Mesh).material, b.material);
  detach();
  assert.equal(model.visible, true);
  assert.equal(scene.children.length, 1);
  // Mô hình nhỏ thì vẽ như thường
  assert.equal(attachInstancedProxy(new THREE.Scene(), new THREE.Group()), null);
});

test("only parts seen up close get their full mesh, biggest first", () => {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  const geometry = new THREE.SphereGeometry(0.5, 8, 8);
  const at = (index: number, x: number, z: number) => ({ index, geometry, matrix: new THREE.Matrix4().makeTranslation(x, 0, z) });
  const picked = pickDetailed([at(0, 0, -200), at(1, 0, 6), at(2, 1, 7), at(3, 0, 20)], camera, 800);
  assert.deepEqual([...picked], [2, 1]);
});

test("the OpenSKP memory patch still matches the installed version", () => {
  const code = readFileSync(new URL("../node_modules/openskp/dist/index.mjs", import.meta.url), "utf8");
  const patched = patchOpenSkp(code);
  assert.ok(patched && patched.includes("skipAnnotations"));
  assert.equal(patchOpenSkp("// phiên bản khác"), null);
});
