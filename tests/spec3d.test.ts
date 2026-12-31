import test from "node:test";
import assert from "node:assert/strict";
import type { ProductionSpecTag } from "../src/utils/threeUnits";
import { confirmDropSpecs, exportGroupPick, hiddenBySpecView, resolveManualHidden, taggedMeshUuids } from "../src/utils/specVisibility";

const tag = (material: string): ProductionSpecTag => ({ category: "van", material, finish: "", spec: "", quantity: 1, unit: "cái", note: "" });

function model(prefix: string) {
  const size = [[1, 2, 0.1], [1, 2, 0.1], [0.5, 0.5, 0.5], [3, 0.1, 3]];
  const parts = size.map(([x, y, z], i) => ({ uuid: `${prefix}${i}`, name: ["Vách", "Vách", "Quầy", "Sàn"][i], rawSize: { x, y, z } }));
  const g = (id: string, name: string, m: number[]) => ({ id: `${prefix}-${id}`, name, meshUuids: m.map((i) => `${prefix}${i}`), rawSize: parts[m[0]].rawSize });
  return { parts, groups: [g("a", "Vách", [0, 1]), g("b", "Quầy", [2]), g("c", "Sàn", [3])] };
}

test("ẩn khối đã gắn: ẩn cả nhóm đã gắn lẫn chi tiết đã gắn, chừa phần còn lại", () => {
  const { parts, groups } = model("a"); const s = { "group:a-a": tag("MDF"), "part:a3": tag("Sắt") };
  assert.deepEqual(hiddenBySpecView("untagged", parts, groups, s).sort(), ["a0", "a1", "a3"]);
  assert.deepEqual(hiddenBySpecView("tagged", parts, groups, s), ["a2"]);
  assert.deepEqual(hiddenBySpecView("all", parts, groups, s), []);
});

test("quy cách trống không tính là đã gắn", () => {
  const { parts, groups } = model("a");
  assert.equal(taggedMeshUuids(parts, groups, { "group:a-a": tag("") }).size, 0);
});

test("ẩn tay thêm một khối khi đang lọc thì không nuốt luôn phần do bộ lọc ẩn", () => {
  assert.deepEqual(resolveManualHidden(["f1", "f2", "x"], ["f1", "f2"]), { manual: ["x"], keepView: true });
});

test("bật lại một khối do bộ lọc ẩn thì bỏ lọc, giữ phần còn lại đang ẩn", () => {
  assert.deepEqual(resolveManualHidden(["f2", "x"], ["f1", "f2"]), { manual: ["f2", "x"], keepView: false });
});

const grp = (id: string, ...meshUuids: string[]) => ({ id, meshUuids });
const own = (...ids: string[]) => Object.fromEntries(ids.map((i) => [`group:${i}`, tag("MDF")]));
/** Không chi tiết nào được nằm trong hai nhóm xuất, nếu không sẽ bị cắt hai lần */
const noDouble = (groups: { id: string; meshUuids: string[] }[], pick: string[]) => {
  const all = groups.filter((g) => pick.includes(g.id)).flatMap((g) => g.meshUuids);
  assert.equal(all.length, new Set(all).size);
};

test("xuất: chỉ tự chọn nhóm có quy cách riêng", () => {
  assert.deepEqual(exportGroupPick([grp("cha", "1", "2"), grp("con", "1"), grp("khac", "3")], own("cha")), ["cha"]);
});
test("xuất: nhóm cha và đủ các nhóm con đều gắn thì lấy nhóm con", () => {
  const g = [grp("cha", "1", "2"), grp("a", "1"), grp("b", "2")];
  assert.deepEqual(exportGroupPick(g, own("cha", "a", "b")), ["a", "b"]);
});
test("xuất: nhóm con chỉ phủ một phần thì lấy nhóm cha để không sót", () => {
  const g = [grp("cha", "1", "2"), grp("a", "1")], pick = exportGroupPick(g, own("cha", "a"));
  assert.deepEqual(pick, ["cha"]); noDouble(g, pick);
});

test("đóng file: chỉ hỏi lại khi đang gắn quy cách, bấm Huỷ thì không đóng", () => {
  const asked: string[] = [];
  const g = globalThis as { window?: unknown };
  g.window = { confirm: (text: string) => (asked.push(text), false) };
  try {
    assert.equal(confirmDropSpecs(0), true);
    assert.equal(asked.length, 0);
    assert.equal(confirmDropSpecs(3), false);
    assert.match(asked[0], /3 khối/);
  } finally {
    delete g.window;
  }
});
