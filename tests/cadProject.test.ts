import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { worldTriangles, type Basis, type CadPath } from "../src/utils/cncGeometry";
import { prepareModel, projectView, type ProjectOptions } from "../src/utils/cad/project";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const FRONT: Basis = { u: V(1, 0, 0), v: V(0, 1, 0), n: V(0, 0, 1) };
const TOP: Basis = { u: V(1, 0, 0), v: V(0, 0, -1), n: V(0, 1, 0) };
const LEFT: Basis = { u: V(0, 0, 1), v: V(0, 1, 0), n: V(-1, 0, 0) };
const ISO: Basis = (() => {
  const n = V(-1, 0.816, 1).normalize();
  const u = V(0, 1, 0).cross(n).normalize();
  return { u, v: n.clone().cross(u), n };
})();
// Kích thước mẫu tính bằng mm
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
  m.position.set(x, y, z);
  return m;
};
const view = (meshes: THREE.Mesh[], basis: Basis, o: Partial<ProjectOptions> = {}) =>
  projectView(
    prepareModel(meshes.map((m, i) => ({ id: `${i}`, name: `${i}`, sources: worldTriangles([m], 1) })), 15),
    basis,
    { creaseDeg: 15, hidden: true, scale: 1, ...o }
  );
const spanOf = (p: CadPath) => {
  const xs = p.points.map((q) => q.x);
  const ys = p.points.map((q) => q.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((n) => Math.round(n * 10) / 10);
};
const near = (a: number, b: number, tol = 0.1) => assert.ok(Math.abs(a - b) <= tol, `${a} khác ${b}`);

test("a plain box is one closed outline without extra or hidden lines", () => {
  for (const [basis, w, h] of [[FRONT, 1000, 600], [TOP, 1000, 300], [LEFT, 300, 600]] as const) {
    const r = view([box(1000, 600, 300)], basis);
    near(r.width, w);
    near(r.height, h);
    assert.equal(r.outline.paths.length, 1);
    assert.equal(r.outline.paths[0].points.length, 4);
    assert.equal(r.visible.paths.length + r.hidden.paths.length, 0);
  }
});

test("a block in front is drawn solid, the same block behind is drawn hidden", () => {
  const wall = box(1000, 1000, 20);
  const front = view([wall, box(200, 200, 50, 0, 0, 60)], FRONT);
  assert.deepEqual([front.visible.paths.length, front.hidden.paths.length], [1, 0]);
  const back = view([wall, box(200, 200, 50, 0, 0, -60)], FRONT);
  assert.deepEqual([back.visible.paths.length, back.hidden.paths.length], [0, 1]);
  assert.deepEqual(spanOf(back.hidden.paths[0]), [400, 400, 600, 600]);
  assert.equal(view([wall, box(200, 200, 50, 0, 0, -60)], FRONT, { hidden: false }).hidden.paths.length, 0);
});

test("a rail passing behind a post is broken exactly at the post", () => {
  // Khung ngoài ở phía sau để nét rail không trùng rìa ngoài
  const r = view([box(3000, 1000, 10, 0, 0, -200), box(2000, 100, 50), box(600, 500, 50, 0, 0, 100)], FRONT);
  const xs = r.visible.paths.flatMap((p) => p.points.map((q) => q.x));
  const hits = (x: number) => xs.filter((v) => Math.abs(v - x) < 0.1).length;
  assert.ok(hits(1200) >= 2 && hits(1800) >= 2, `điểm gãy: ${xs.map((x) => x.toFixed(1))}`);
  for (const p of r.hidden.paths) {
    const [x0, , x1] = spanOf(p);
    assert.ok(x0 >= 1199.8 && x1 <= 1800.2, `nét khuất lọt ra ngoài cột: ${x0}..${x1}`);
  }
});

test("a round hole shows as a circle in front and as two hidden lines from the side", () => {
  const s = new THREE.Shape([[0, 0], [1000, 0], [1000, 600], [0, 600]].map(([x, y]) => new THREE.Vector2(x, y)));
  const h = new THREE.Path();
  h.absarc(300, 300, 100, 0, Math.PI * 2, true);
  s.holes.push(h);
  const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 18, bevelEnabled: false, curveSegments: 48 }));
  const f = view([plate], FRONT);
  assert.equal(f.holes.circles.length, 1);
  near(f.holes.circles[0].r, 100);
  const side = view([plate], LEFT);
  assert.equal(side.visible.paths.length, 0);
  const ys = side.hidden.paths.map((p) => spanOf(p)[1]).sort((a, b) => a - b);
  assert.deepEqual(ys.map(Math.round), [200, 400]);
});

test("a cylinder without sharp side edges still gets its side outline and end lines", () => {
  const r = view([new THREE.Mesh(new THREE.CylinderGeometry(150, 150, 800, 64))], FRONT);
  near(r.width, 300);
  near(r.height, 800);
  assert.equal(r.outline.paths.length, 1);
  assert.equal(r.visible.paths.length, 0);
  assert.equal(view([new THREE.Mesh(new THREE.CylinderGeometry(150, 150, 800, 64))], TOP).outline.circles.length, 1);
});

test("an axonometric cube has a six-sided outline and three inner edges", () => {
  const r = view([box(500, 500, 500)], ISO, { hidden: false });
  assert.equal(r.outline.paths[0].points.length, 6);
  const n = r.visible.paths.reduce((s, p) => s + p.points.length - 1, 0);
  assert.equal(n, 3);
});

test("a section through a hollow box shows the wall thickness as one ring", () => {
  // Hộp rỗng: 6 tấm dày 20 mm
  const t = 20;
  const walls = new THREE.Shape([[0, 0], [600, 0], [600, 400], [0, 400]].map(([x, y]) => new THREE.Vector2(x, y)));
  walls.holes.push(new THREE.Path([[t, t], [t, 400 - t], [600 - t, 400 - t], [600 - t, t]].map(([x, y]) => new THREE.Vector2(x, y))));
  const tube = new THREE.Mesh(new THREE.ExtrudeGeometry(walls, { depth: 500, bevelEnabled: false }));
  const r = view([tube], FRONT, { cutAt: 250 });
  assert.equal(r.cuts.length, 1);
  assert.deepEqual([r.cuts[0].outlines.length, r.cuts[0].holes.length], [1, 1]);
  assert.deepEqual(spanOf(r.cuts[0].holes[0]), [20, 20, 580, 380]);
  assert.equal(r.visible.paths.length, 0, "nét nằm sau phần vật liệu bị cắt không được hiện");
});

test("each part keeps an anchor point that is really visible", () => {
  const r = view([box(1000, 1000, 20), box(200, 200, 50, 0, 0, 60), box(100, 100, 50, 300, 300, -60)], FRONT);
  assert.ok(r.anchors.has(0) && r.anchors.has(1));
  assert.ok(!r.anchors.has(2), "khối bị che hoàn toàn không có điểm nhìn thấy");
});

test("a crease that fades out on a smooth surface leaves no loose line end", () => {
  // Dải cong: góc gãy dọc theo cạnh giữa tăng dần từ 8 lên 20 độ, chỉ nửa sau vượt góc lọc
  const pos: number[] = [];
  const at = (i: number): [number, number, number][] => {
    const a = ((8 + i * 1.2) * Math.PI) / 180;
    return [[i * 50, 0, 0], [i * 50, 200, 0], [i * 50, 200 + 200 * Math.cos(a), -200 * Math.sin(a)]];
  };
  for (let i = 0; i < 10; i++) {
    const [p, q] = [at(i), at(i + 1)];
    for (const k of [0, 1]) pos.push(...p[k], ...q[k], ...q[k + 1], ...p[k], ...q[k + 1], ...p[k + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const r = view([new THREE.Mesh(g)], FRONT);
  assert.equal(r.visible.paths.length, 0);
  // Gãy đủ rõ thì vẫn phải vẽ
  assert.ok(view([box(100, 100, 100)], ISO).visible.paths.length > 0);
});

test("a splinter poking through a panel by a hair is not drawn", () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 13, -60, -60, -100, 60, -60, -100], 3));
  const r = view([box(1000, 1000, 20), new THREE.Mesh(g)], FRONT);
  assert.equal(r.visible.paths.length, 0);
});

test("a small raised square cut by another small part keeps all its sides", () => {
  // Hai chữ nổi nhỏ chồng lên nhau: từng mẩu nét đều ngắn nhưng nối vào nhau, không phải nét thừa
  const r = view([box(1000, 1000, 20), box(3, 3, 4, 0, 0, 11), box(3, 3, 6, 1.5, 1.5, 12)], FRONT);
  const length = r.visible.paths.reduce((s, { points: p, closed }) => {
    for (let i = 0; i < p.length - (closed ? 0 : 1); i++) s += Math.hypot(p[(i + 1) % p.length].x - p[i].x, p[(i + 1) % p.length].y - p[i].y);
    return s;
  }, 0);
  near(length, 12 + 12 - 3, 0.3);
});

test("a crate with rounded edges standing on a floor still shows its full contour from above", () => {
  // Hộp bo tròn cạnh: vách đứng nối trơn vào phần bo, nhìn từ trên vách chỉ là một đường
  const s = new THREE.Shape();
  const [a, r] = [70, 30];
  s.moveTo(-a, -a - r).lineTo(a, -a - r).absarc(a, -a, r, -Math.PI / 2, 0, false).lineTo(a + r, a).absarc(a, a, r, 0, Math.PI / 2, false);
  s.lineTo(-a, a + r).absarc(-a, a, r, Math.PI / 2, Math.PI, false).lineTo(-a - r, -a).absarc(-a, -a, r, Math.PI, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(s, { depth: 100, bevelEnabled: true, bevelThickness: 20, bevelSize: 20, bevelOffset: -20, bevelSegments: 8, curveSegments: 12 });
  const crate = new THREE.Mesh(g);
  crate.rotation.set(-Math.PI / 2, 0, 0.37);
  crate.position.y = 20;
  crate.updateMatrixWorld(true);
  const rim = view([box(1000, 10, 1000, 0, -5, 0), crate], TOP).visible;
  const length = [...rim.paths.map(({ points: p, closed }) => {
    let sum = 0;
    for (let i = 0; i < p.length - (closed ? 0 : 1); i++) {
      const [q, w] = [p[i], p[(i + 1) % p.length]];
      const c = Math.hypot(w.x - q.x, w.y - q.y);
      const t = Math.abs(4 * Math.atan(q.bulge ?? 0));
      sum += t ? (c / 2 / Math.sin(t / 2)) * t : c;
    }
    return sum;
  }), ...rim.circles.map((c) => 2 * Math.PI * c.r)].reduce((x, y) => x + y, 0);
  near(length, 4 * 140 + 2 * Math.PI * 30, 6);
});

test("a sign with a very finely divided curved rim keeps its whole contour at a small scale", () => {
  const s = new THREE.Shape().absellipse(0, 0, 204, 101, 0, Math.PI * 2, false, 0);
  const sign = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 6, bevelEnabled: false, curveSegments: 595 }));
  const r = view([box(2000, 2000, 10, 0, 0, -50), sign], FRONT, { scale: 10 });
  const loops = [...r.visible.paths].filter((p) => p.closed);
  assert.equal(r.visible.paths.length, 1);
  spanOf(loops[0]).forEach((v, i) => near(v, [796, 899, 1204, 1101][i], 1));
});
