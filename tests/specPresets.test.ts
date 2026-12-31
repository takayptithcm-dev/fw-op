import test from "node:test";
import assert from "node:assert/strict";
import { formatSpecSummary, PRODUCTION_SPEC_CATEGORIES, PRODUCTION_SPEC_PRESETS } from "../src/utils/threeUnits";

/** Chép nguyên văn từ Quy cach san xuat.xlsx */
const TABLE: [string, string][] = [
  [
    "Ván",
    "MDF CNC đóng khối tạo hình như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Ván",
    "MDF CNC đóng khối tạo hình như thiết kế, hoàn thiện sơn"
  ],
  [
    "Ván",
    "Ván Nhựa đóng khối tạo hình như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Formex",
    "Formex CNC đóng khối tạo hình như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Formex",
    "Formex CNC đóng khối tạo hình như thiết kế, hoàn thiện sơn"
  ],
  [
    "Khung sắt",
    "Khung sắt ốp Formex tạo hình như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Khung sắt",
    "Khung sắt ốp MDF tạo hình như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Khung sắt",
    "Khung sắt ốp ván nhựa tạo hình như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Khung sắt",
    "Khung sắt hàn liên kết tạo khung như thiết kế, hoàn thiện căng bạt"
  ],
  [
    "Diecut",
    "Formex CNC như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Diecut",
    "MDF CNC như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Diecut",
    "Ván nhựa CNC như thiết kế, hoàn thiện dán decal"
  ],
  [
    "Diecut",
    "Mica CNC như thiết kế, hoàn thiện dán decal / in UV"
  ],
  [
    "Mockup",
    "Mockup 2D Formex CNC dựng thành nổi 3-5 cm"
  ],
  [
    "Mockup",
    "Mockup 2D MDF CNC dựng thành bằng Formex nổi 3-5 cm"
  ],
  [
    "Mockup",
    "Mockup 3D in nhựa theo hình dáng thiết kế"
  ],
  [
    "Hộp đèn",
    "Hộp đèn mica sáng mặt theo thiết kế"
  ],
  [
    "Hộp đèn",
    "Hộp đèn mica sáng chân hắt sáng viền đế"
  ],
  [
    "Hộp đèn",
    "Hộp đèn âm bảng lắp phẳng theo vách thiết kế"
  ],
  [
    "Hộp đèn",
    "Hộp đèn chữ nổi gắn LED theo thiết kế"
  ],
  [
    "LED",
    "LED neon như thiết kế, đi theo shape"
  ]
];

test("mẫu trong app đúng nguyên văn, đúng thứ tự như bảng Excel", () => {
  const label = new Map(PRODUCTION_SPEC_CATEGORIES.map((c) => [c.id, c.shortLabel]));
  assert.deepEqual(PRODUCTION_SPEC_PRESETS.map((p) => [label.get(p.category), p.summary]), TABLE);
});

test("chọn mẫu thì chữ in lên bản vẽ đúng bằng câu trong bảng", () => {
  for (const p of PRODUCTION_SPEC_PRESETS) assert.equal(formatSpecSummary(p.tag), `${p.summary} (SL: 1 ${p.tag.unit})`);
});

test("mã mẫu và số nhóm không trùng nhau", () => {
  assert.equal(new Set(PRODUCTION_SPEC_PRESETS.map((p) => p.id)).size, PRODUCTION_SPEC_PRESETS.length);
  assert.equal(new Set(PRODUCTION_SPEC_CATEGORIES.map((c) => c.code)).size, PRODUCTION_SPEC_CATEGORIES.length);
});
