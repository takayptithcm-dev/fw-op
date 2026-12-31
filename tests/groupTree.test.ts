import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { extractModelGroups } from "../src/utils/modelGroups";
import {
  buildGroupTree, coverNodes, groupNodes, indexTree, meshesOf, moveInto, moveOut, nextGroupName, nodeInfoReader, ownerAt, renameNodes, ungroupNodes,
  type GroupNode,
} from "../src/utils/groupTree";
import { innerSpecText } from "../src/utils/specVisibility";
import type { PartInfo, ProductionSpecTag } from "../src/utils/threeUnits";

const leaf = (id: string): GroupNode => ({ id, mesh: id });
const grp = (id: string, ...children: GroupNode[]): GroupNode => ({ id, name: id, children });
/** Viết cây thành chữ: Quầy(mặt,Chân(c1,c2)) */
const show = (list: GroupNode[]): string => list.map((n) => (n.children ? `${n.name}(${show(n.children)})` : n.mesh)).join(",");
const sample = () => [grp("Quầy", leaf("mặt"), grp("Chân", leaf("c1"), leaf("c2"))), leaf("đèn"), grp("Vách", leaf("tấm"), leaf("nẹp"))];
const all = (t: GroupNode[]) => t.flatMap(meshesOf).sort().join();

const mesh = (name: string, x = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  m.name = name;
  m.position.x = x;
  return m;
};
const node = (name: string, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.name = name;
  g.add(...kids);
  return g;
};

test("mở file: nhóm lồng trong nhóm giữ đúng như file gốc", () => {
  const root = node("Scene", node("Quầy", mesh("Mặt"), node("Khung", mesh("Thanh A"), node("Bát", mesh("Ốc 1a"), mesh("Ốc 1b")))), node("Vách", mesh("Tấm", 5), mesh("Nẹp", 5)));
  const { tree } = buildGroupTree(root, extractModelGroups(root));
  const shape = (l: GroupNode[]): unknown[] => l.map((n) => (n.children ? { [n.name!]: shape(n.children) } : 1));
  assert.deepEqual(shape(tree), [{ Quầy: [1, { Khung: [1, { Bát: [1, 1] }] }] }, { Vách: [1, 1] }]);
});

test("mở file: vỏ bọc một chi tiết thì gọn lại nhưng giữ tên người vẽ đặt; mesh có con vẫn đủ chi tiết", () => {
  const host = mesh("Thân tủ");
  host.add(mesh("Tay nắm"), node("Ngăn kéo", mesh("mesh_4")));
  const root = node("Scene", node("Tủ", host, mesh("Đế")), mesh("Đèn", 9));
  const { tree, leafNames } = buildGroupTree(root, extractModelGroups(root));
  const ix = indexTree(tree);
  assert.equal(ix.leaf.size, 5);
  assert.equal(new Set(ix.byId.keys()).size, [...ix.byId.values()].length);
  assert.ok([...leafNames.values()].includes("Ngăn kéo"));
});

test("khối app tự gom theo vị trí thì chi tiết nằm ngay trong nhóm", () => {
  const root = node("Scene", ...Array.from({ length: 6 }, (_, i) => mesh(`mesh_${i}`, i < 3 ? 0 : 50)));
  const { tree } = buildGroupTree(root, extractModelGroups(root));
  assert.equal(tree.flatMap(meshesOf).length, 6);
  assert.ok(tree.every((n) => !n.children || n.children.every((c) => c.mesh)));
});

test("Group: hai khối ngoài cùng thành một nhóm, khối gốc không còn nằm lặp ở ngoài", () => {
  const ix = indexTree(sample());
  const next = groupNodes(ix, ["mặt", "c1", "c2", "đèn"], "g1", "Cụm")!;
  assert.equal(show(next), "Cụm(Quầy(mặt,Chân(c1,c2)),đèn),Vách(tấm,nẹp)");
  assert.equal(all(next), all(ix.tree));
});

test("Group: trong một nhóm thì nhóm mới nằm trong nhóm đó, đúng chỗ khối đầu tiên", () => {
  const t = [grp("Kệ", leaf("a"), leaf("b"), leaf("c"), leaf("d"))];
  assert.equal(show(groupNodes(indexTree(t), ["b", "d"], "g", "Ngăn")!), "Kệ(a,Ngăn(b,d),c)");
});

test("Group: chọn khối ở hai nhóm khác nhau thì lấy chúng ra gộp ở nhóm chung gần nhất", () => {
  const next = groupNodes(indexTree(sample()), ["c1", "tấm"], "g", "Mới")!;
  assert.equal(show(next), "Mới(c1,tấm),Quầy(mặt,Chân(c2)),đèn,Vách(nẹp)");
});

test("Group: một khối thì không gộp được", () => {
  assert.equal(groupNodes(indexTree(sample()), ["mặt", "c1", "c2"], "g", "x"), null);
  assert.equal(groupNodes(indexTree(sample()), ["đèn"], "g", "x"), null);
  assert.equal(groupNodes(indexTree([]), ["đèn"], "g", "x"), null);
});

test("Ungroup: tách đúng một cấp, nhóm con còn nguyên; tách lần nữa mới ra chi tiết", () => {
  const one = ungroupNodes(sample(), new Set(["Quầy"]));
  assert.equal(show(one), "mặt,Chân(c1,c2),đèn,Vách(tấm,nẹp)");
  assert.equal(show(ungroupNodes(one, new Set(["Chân"]))), "mặt,c1,c2,đèn,Vách(tấm,nẹp)");
  assert.equal(show(ungroupNodes(sample(), new Set(["Quầy"]), true)), "mặt,c1,c2,đèn,Vách(tấm,nẹp)");
  assert.equal(show(ungroupNodes(sample(), new Set(["Chân"]))), "Quầy(mặt,c1,c2),đèn,Vách(tấm,nẹp)");
});

test("Group rồi Ungroup thì trở về đúng cây cũ", () => {
  const ix = indexTree(sample());
  const next = groupNodes(ix, ["mặt", "c1", "c2", "đèn"], "g1", "Cụm")!;
  assert.equal(show(ungroupNodes(next, new Set(["g1"]))), show(ix.tree));
});

test("đưa ra khỏi nhóm và thêm vào nhóm", () => {
  const out = moveOut(indexTree(sample()), ["c1"])!;
  assert.equal(show(out), "Quầy(mặt,Chân(c2),c1),đèn,Vách(tấm,nẹp)");
  assert.equal(show(moveOut(indexTree(out), ["c1"])!), "Quầy(mặt,Chân(c2)),c1,đèn,Vách(tấm,nẹp)");
  assert.equal(moveOut(indexTree(sample()), ["đèn"]), null);
  assert.equal(show(moveInto(indexTree(sample()), ["đèn", "tấm", "nẹp"], "Vách")!), "Quầy(mặt,Chân(c1,c2)),Vách(tấm,nẹp,đèn)");
  assert.equal(moveInto(indexTree(sample()), ["mặt", "c1", "c2"], "Chân") === null, false);
  assert.equal(moveInto(indexTree(sample()), ["tấm"], "đèn"), null);
});

test("bấm vào khối: ở ngoài trúng cả nhóm, vào trong thì trúng từng con, bấm chỗ khác thì ra ngoài", () => {
  const ix = indexTree(sample());
  const hit = (open: string | null, m: string) => { const r = ownerAt(ix, open, m)!; return [r.node.id, r.open]; };
  assert.deepEqual(hit(null, "c1"), ["Quầy", null]);
  assert.deepEqual(hit("Quầy", "c1"), ["Chân", "Quầy"]);
  assert.deepEqual(hit("Chân", "c1"), ["c1", "Chân"]);
  assert.deepEqual(hit("Chân", "mặt"), ["mặt", "Quầy"]);
  assert.deepEqual(hit("Chân", "tấm"), ["Vách", null]);
  assert.equal(ownerAt(ix, null, "không có"), null);
});

test("vùng chọn quy về khối to nhất được chọn trọn", () => {
  const ix = indexTree(sample());
  assert.deepEqual(coverNodes(ix, ["c2", "c1", "đèn"]).map((n) => n.id), ["Chân", "đèn"]);
  assert.deepEqual(coverNodes(ix, ["nẹp", "mặt", "c1", "c2"]).map((n) => n.id), ["Quầy", "nẹp"]);
});

test("đổi tên, tên mặc định và số đo của nhóm", () => {
  const t = renameNodes(sample(), new Map([["Chân", "Nhóm 1"], ["Vách", "Nhóm 2"]]));
  assert.equal(show(t), "Quầy(mặt,Nhóm 1(c1,c2)),đèn,Nhóm 2(tấm,nẹp)");
  assert.equal(nextGroupName(indexTree(t)), "Nhóm 3");
  const part = (uuid: string, x: number, layer?: string): PartInfo => ({ uuid, name: `p ${uuid}`, rawSize: { x: 1, y: 2, z: 1 }, rawMinY: 0, rawCenter: { x, y: 1, z: 0 }, triangleCount: 12, layer });
  const read = nodeInfoReader(new Map(["mặt", "c1", "c2", "đèn"].map((u, i) => [u, part(u, i * 3, "A")])));
  const info = read(sample()[0]);
  assert.deepEqual([info.rawSize.x, info.rawSize.y, info.rawCenter.x, info.meshCount, info.layer, info.specKey], [7, 2, 3, 3, "A", "group:Quầy"]);
  assert.deepEqual([read(leaf("đèn")).name, read(leaf("đèn")).specKey], ["p đèn", "part:đèn"]);
});

test("cây 50.000 chi tiết vẫn gộp, tách nhanh", () => {
  const t = Array.from({ length: 500 }, (_, i) => grp(`g${i}`, ...Array.from({ length: 100 }, (_, j) => leaf(`m${i}-${j}`))));
  const t0 = performance.now();
  const ix = indexTree(t);
  const next = groupNodes(ix, t.slice(0, 250).flatMap(meshesOf), "x", "Lớn")!;
  ungroupNodes(next, new Set(["x"]));
  assert.ok(performance.now() - t0 < 1500);
});

test("quy cách in ra: của chính khối, chưa có thì gom của các món bên trong và không lặp", () => {
  const tag = (material: string): ProductionSpecTag => ({ category: "van", material, finish: "", spec: "", quantity: 1, unit: "cái", note: "" });
  const [quay] = sample();
  const text = (specs: Record<string, ProductionSpecTag>) => innerSpecText(quay, specs);
  assert.equal(text({}), "");
  const inner = text({ "part:mặt": tag("Mica"), "part:c1": tag("Sắt"), "part:c2": tag("Sắt") });
  assert.ok(inner.includes("Mica") && inner.includes("Sắt") && inner.split("|").length === 2);
  assert.ok(!text({ "group:Quầy": tag("MDF"), "part:mặt": tag("Mica") }).includes("Mica"));
});
