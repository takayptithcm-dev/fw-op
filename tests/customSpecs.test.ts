import test from "node:test";
import assert from "node:assert/strict";
import { addCustomSpec, loadCustomSpecs, removeCustomSpec } from "../src/utils/customSpecs";
import { PRODUCTION_SPEC_CATEGORIES } from "../src/utils/threeUnits";

const store = (init?: string, full = false) => {
  let v: string | null = init ?? null;
  return { getItem: () => v, setItem: (_k: string, s: string) => { if (full) throw new Error("đầy"); v = s; } };
};

test("mục Khác là số 08, đứng cuối", () => {
  const c = PRODUCTION_SPEC_CATEGORIES.at(-1)!;
  assert.deepEqual([PRODUCTION_SPEC_CATEGORIES.length, c.id, c.title], [8, "custom", "08. Khác"]);
});
test("mẫu tự tạo còn sau khi mở lại, mẫu mới đứng trước, giữ đơn vị", () => {
  const s = store();
  addCustomSpec(s, " Inox xước 304 gấp hộp ", "tấm"); addCustomSpec(s, "Kính cường lực 10mm", "m²");
  const list = loadCustomSpecs(s);
  assert.deepEqual(list.map((p) => [p.category, p.tag.material, p.tag.unit]), [["custom", "Kính cường lực 10mm", "m²"], ["custom", "Inox xước 304 gấp hộp", "tấm"]]);
  assert.equal(new Set(list.map((p) => p.id)).size, 2);
});
test("không lưu trùng (khác hoa thường) và không lưu mẫu trống", () => {
  const s = store();
  addCustomSpec(s, "Inox", "cái"); addCustomSpec(s, "INOX", "cái"); addCustomSpec(s, "  ", "cái");
  assert.equal(loadCustomSpecs(s).length, 1);
});
test("xoá đúng mẫu", () => {
  const s = store(); addCustomSpec(s, "A", "cái"); addCustomSpec(s, "B", "cái");
  removeCustomSpec(s, loadCustomSpecs(s)[0].id);
  assert.deepEqual(loadCustomSpecs(s).map((p) => p.summary), ["A"]);
});
test("dữ liệu hỏng thì coi như chưa có mẫu; hết chỗ lưu thì báo false", () => {
  assert.deepEqual(loadCustomSpecs(store("{hỏng")), []);
  assert.deepEqual(loadCustomSpecs(store('[1,{"text":5}]')), []);
  assert.equal(addCustomSpec(store(undefined, true), "A", "cái"), false);
});
