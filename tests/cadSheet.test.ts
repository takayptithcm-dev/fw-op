import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { worldTriangles } from "../src/utils/cncGeometry";
import { buildDrawingSet, finishSheets, type DrawingOptions, type DrawingPart } from "../src/utils/cad/layout";
import { sheetsToDxf } from "../src/utils/cad/dxf";
import { LAYERS, PAPERS, explodeDim, formatMm, textWidth, type DimItem, type PaperId, type Sheet, type TextItem } from "../src/utils/cad/sheet";

// Kích thước mẫu tính bằng mm
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
  m.position.set(x, y, z);
  return m;
};
let seq = 0;
const part = (name: string, meshes: THREE.Mesh[], spec = ""): DrawingPart => ({
  id: `p${++seq}`,
  name,
  spec,
  sources: worldTriangles(meshes, 1),
});
const info = {
  company: "Xưởng FW",
  project: "Gian hàng triển lãm",
  client: "Khách hàng",
  date: "29/12/2026",
  prefix: "BV",
  notes: "",
};
const options = (o: Partial<DrawingOptions> = {}): DrawingOptions => ({
  paper: "A3",
  angle: "first",
  head: "tick",
  hidden: true,
  section: true,
  creaseDeg: 15,
  info,
  ...o,
});
const draw = async (overall: DrawingPart[], details: DrawingPart[], o: Partial<DrawingOptions> = {}) => {
  const opts = options(o);
  return finishSheets(await buildDrawingSet({ overall, overallTitle: "Bản vẽ tổng thể", details }, opts), opts);
};
const booth = () => [
  part("Sàn nâng", [box(3000, 100, 3000, 0, 50, 0)], "MDF 18 mm"),
  part("Vách hậu", [box(3000, 2600, 100, 0, 1400, -1450)], "MDF 9 mm khung sắt"),
  part("Vách hông", [box(100, 2600, 2900, -1450, 1400, 50)], "MDF 9 mm khung sắt"),
  part("Quầy", [box(1200, 30, 500, 600, 1085, 700), box(18, 970, 500, 9, 585, 700), box(18, 970, 500, 1191, 585, 700), box(1164, 970, 18, 600, 585, 941)]),
  part("Bục A", [box(400, 800, 400, -900, 500, 900)], "MDF 18 mm"),
  part("Bục B", [box(400, 800, 400, -900, 500, 200)], "MDF 18 mm"),
];

const flat = (s: Sheet) => [...s.items, ...s.frame].flatMap((i) => (i.t === "dim" ? explodeDim(i, "tick") : [i]));
const texts = (s: Sheet) => flat(s).filter((i): i is TextItem => i.t === "text");
const boxOf = (t: TextItem) => {
  const w = textWidth(t.text, t.h, t.bold);
  const back = t.align === "c" ? w / 2 : t.align === "r" ? w : 0;
  return t.rot
    ? { x0: t.x - t.h, x1: t.x, y0: t.y - back, y1: t.y - back + w }
    : { x0: t.x - back, x1: t.x - back + w, y0: t.y, y1: t.y + t.h };
};
/** Mọi chữ nằm trong tờ giấy và không chữ nào đè lên chữ nào */
const checkText = (s: Sheet) => {
  const [W, H] = PAPERS[s.paper];
  const all = texts(s).map((t) => ({ t: t.text, b: boxOf(t) }));
  for (const { t, b } of all) assert.ok(b.x0 >= 0 && b.y0 >= 0 && b.x1 <= W && b.y1 <= H, `${s.title}: chữ ra ngoài giấy "${t}"`);
  const e = 0.15;
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i].b, all[j].b];
      const hit = a.x0 < b.x1 - e && b.x0 < a.x1 - e && a.y0 < b.y1 - e && b.y0 < a.y1 - e;
      assert.ok(!hit, `${s.title} (${s.paper}): chữ đè nhau "${all[i].t}" và "${all[j].t}"`);
    }
};
const dimsOf = (s: Sheet) => s.items.filter((i): i is DimItem => i.t === "dim");

test("overall sheet carries the true overall size, first-angle layout and one row per different part", async () => {
  const [s] = await draw(booth(), []);
  const values = dimsOf(s).map((d) => d.value);
  assert.ok(values.includes(3000) && values.some((v) => Math.abs(v - 2700) < 0.01), "thiếu kích thước tổng");
  const at = (name: string) => texts(s).find((t) => t.text === name)!;
  assert.ok(at("MẶT BẰNG").y < at("MẶT ĐỨNG").y, "mặt bằng phải nằm dưới mặt đứng");
  assert.ok(texts(s).some((t) => t.text === "Bục A") && !texts(s).some((t) => t.text === "Bục B"), "hai bục giống nhau phải gộp");
  assert.ok(texts(s).some((t) => t.text === "2" && t.align === "c"), "thiếu số lượng 2");
});

test("third-angle layout puts the top view above the front view", async () => {
  const [s] = await draw(booth(), [], { angle: "third" });
  const at = (name: string) => texts(s).find((t) => t.text === name)!;
  assert.ok(at("MẶT BẰNG").y > at("MẶT ĐỨNG").y);
});

test("the chain of dimensions adds up to the overall dimension", async () => {
  for (const s of await draw(booth(), booth())) {
    // Một chuỗi = các kích thước nối đuôi nhau trên cùng một đường
    const lines = new Map<string, DimItem[]>();
    for (const d of dimsOf(s)) {
      const key = `${d.dir}|${d.at.toFixed(2)}`;
      lines.set(key, [...(lines.get(key) ?? []), d]);
    }
    const all = dimsOf(s).map((d) => d.value);
    let chains = 0;
    for (const list of lines.values()) {
      const axis = list[0].dir === "h" ? "x" : "y";
      const sorted = list.sort((p, q) => p.a[axis] - q.a[axis]);
      for (let i = 0; i < sorted.length; ) {
        let sum = sorted[i].value;
        let n = 1;
        while (i + n < sorted.length && Math.abs(sorted[i + n].a[axis] - sorted[i + n - 1].b[axis]) < 0.01) sum += sorted[i + n++].value;
        if (n > 1) {
          chains++;
          assert.ok(all.some((v) => Math.abs(v - sum) < 0.1), `${s.title}: chuỗi cộng lại ${sum} không khớp kích thước tổng`);
        }
        i += n;
      }
    }
    if (s.id === "overall") assert.ok(chains > 0, "tờ tổng thể phải có chuỗi kích thước");
  }
});

for (const paper of ["A4", "A3", "A2", "A1", "A0"] as PaperId[])
  test(`no text leaves the sheet or lands on other text (${paper})`, async () => {
    const long = "Vách ốp mặt tiền quầy lễ tân khu trưng bày sản phẩm mới tầng 1 ".repeat(3);
    const parts = [
      ...booth(),
      part(long, [box(1200, 2400, 18)], long),
      part("Thanh mảnh", [box(20, 2900, 20)]),
      part("Bảng dài", [box(6000, 300, 50)]),
      part("Khối nhỏ", [box(30, 20, 10)]),
    ];
    for (const s of await draw(booth(), parts, { paper, info: { ...info, project: long, client: long, company: long, notes: long } })) checkText(s);
  });

test("a long parts list moves to its own sheets with every part listed once", async () => {
  const many = Array.from({ length: 70 }, (_, i) => part(`Chi tiết ${i + 1}`, [box(100 + i * 7, 200, 50, (i % 10) * 900, Math.floor(i / 10) * 400, 0)]));
  const sheets = await draw(many, []);
  assert.ok(sheets.length >= 2);
  const list = sheets.slice(1).flatMap(texts).map((t) => t.text);
  for (let i = 1; i <= 70; i++) assert.equal(list.filter((t) => t === `Chi tiết ${i}`).length, 1);
  sheets.forEach(checkText);
  assert.ok(sheets[0].warnings.length > 0, "phải báo số chi tiết không ghi hết trên hình");
});

test("a hollow part gets a section view with hatching, a flat panel does not", async () => {
  const [counter, , panel] = await draw([], [booth()[3], booth()[0], booth()[1]]);
  assert.ok(texts(counter).some((t) => t.text === "MẶT CẮT A-A"));
  assert.ok(counter.items.some((i) => i.t === "hatch"));
  assert.ok(texts(counter).some((t) => /^Dày (18|30)$/.test(t.text)), "thiếu ghi chú bề dày");
  assert.ok(!texts(panel).some((t) => t.text === "MẶT CẮT A-A"));
});

test("hole and thickness notes stay clear of the drawn lines", async () => {
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(1000, 0), new THREE.Vector2(1000, 600), new THREE.Vector2(0, 600)]);
  for (const [x, y, r] of [[300, 300, 170], [300, 300, 0], [700, 300, 60], [850, 450, 30]]) if (r) shape.holes.push(new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true));
  const disc = (r: number, y: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 30, 72));
    m.position.y = y;
    return m;
  };
  const panel = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 18, bevelEnabled: false, curveSegments: 24 }));
  for (const s of await draw([], [part("Tấm lỗ", [panel, box(700, 20, 4, 500, 40, 20)]), booth()[3], part("Đế tròn", [box(400, 100, 400), disc(171, 60), disc(140, 75)])])) {
    const notes = s.items.filter((i): i is TextItem => i.t === "text" && i.layer === "KICH_THUOC");
    assert.ok(notes.length > 0);
    const lines = s.items.flatMap((i) => (i.t === "path" && /^(NET|MAT_CAT)/.test(i.layer) ? i.points.map((p, k) => [p, i.points[(k + 1) % i.points.length]]).slice(0, i.closed ? undefined : -1) : []));
    for (const n of notes) {
      const b = boxOf(n);
      const hit = lines.some(([p, q]) => Array.from({ length: 200 }, (_, k) => k / 199).some((t) => {
        const [x, y] = [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t];
        return x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1;
      }));
      assert.ok(!hit, `${s.title}: "${n.text}" nằm đè lên nét vẽ`);
    }
  }
});

test("notes of a slatted pallet stay clear of the view names", async () => {
  const [D, xs] = [628, [0, 87, 202, 293, 383]];
  const slats = [...xs.map((x) => box(20, 200, D + 20, x, 100, D / 2)), ...[0, D * 0.6, D].map((z) => box(383, 18, 20, 191.5, 209, z))];
  for (const paper of ["A4", "A3"] as PaperId[]) for (const s of await draw([], [part("Kệ nan", slats)], { paper })) {
    assert.ok(s.items.some((i) => i.t === "text" && /\d×\d/.test(i.text) && i.layer === "KICH_THUOC"));
    checkText(s);
  }
});

test("a scale that does not fit is replaced and the user is told", async () => {
  const wall = part("Vách", [box(3000, 2600, 100)]);
  const [s] = await draw([], [wall], { scales: { [wall.id]: 1 } });
  assert.ok(s.scale > 1);
  assert.match(s.warnings.join(" "), /1:1 không vừa khổ A3/);
});

test("nothing to draw is reported in plain words", async () => {
  await assert.rejects(draw([], [part("Rỗng", [])]), /không có bề mặt nào/);
});

test("a part without any surface is named in the notes instead of silently missing", async () => {
  const flat = part("Khối bẹp", [box(1000, 0, 0)]);
  const [s, ...rest] = await draw([], [part("Khối rỗng", []), flat, part("Vách", [box(3000, 2600, 100)])]);
  assert.equal(rest.length, 0);
  await assert.rejects(draw([], [flat]), /không có bề mặt nào/);
  await assert.rejects(draw([flat], []), /không có bề mặt nào/);
  assert.match(s.warnings.join(" "), /Không có tờ cho 2 hạng mục.*Khối rỗng, Khối bẹp/);
});

test("DXF: unique handles, ASCII only, real measurements and one print layout per sheet", async () => {
  const sheets = await draw(booth(), booth());
  const dxf = sheetsToDxf(sheets, "tick");
  assert.ok(/^[\x00-\x7f]*$/.test(dxf), "file phải chỉ có ký tự ASCII");
  const lines = dxf.split("\r\n");
  const tags = Array.from({ length: Math.floor(lines.length / 2) }, (_, i) => [lines[i * 2], lines[i * 2 + 1]]);
  const handles: string[] = [];
  let inHeader = true;
  let dimStyleRecord = false;
  for (const [c, v] of tags) {
    if (c === "2" && v === "TABLES") inHeader = false;
    if (inHeader) continue;
    if (c === "0") dimStyleRecord = v === "DIMSTYLE";
    if (c === (dimStyleRecord ? "105" : "5")) handles.push(v);
  }
  assert.equal(new Set(handles).size, handles.length, "handle bị trùng");
  assert.equal(tags.filter(([c, v]) => c === "0" && v === "LAYOUT").length, sheets.length + 1);
  const front = dimsOf(sheets[0]).find((d) => d.value === 3000)!;
  assert.equal(formatMm(front.value), "3000");
  assert.ok(dxf.includes(`TCVN_1_${sheets[0].scale}`));
});

test("vách nghiêng vài độ vẫn vẽ đúng kích thước thật, vì người dùng cắt ván theo bản này", async () => {
  const wrong: string[] = [];
  for (const axis of ["x", "y"] as const)
    for (const deg of [0, 0.5, 1, 4, 10, 30]) {
      const m = box(3000, 2500, 18);
      m.rotation[axis] = (deg * Math.PI) / 180;
      const [sheet] = await draw([], [part("Vách", [m])]);
      const dims = sheet.items.filter((i): i is DimItem => i.t === "dim").map((d) => Math.round(d.value));
      for (const real of [3000, 2500, 18]) if (!dims.includes(real)) wrong.push(`${axis} ${deg}°: thiếu ${real}, có ${dims}`);
    }
  assert.deepEqual(wrong, []);
});

test("bảng kê và khung tên ghi cỡ thật của tấm nghiêng, không ghi cỡ hộp bao", async () => {
  const at = (deg: number, w = 3000, h = 2500, d = 18) => {
    const m = box(w, h, d);
    m.rotation.x = (deg * Math.PI) / 180;
    return part(`Tấm ${deg}`, [m]);
  };
  const parts = [at(4), at(0), at(30), at(4, 1000, 18, 600)];
  const [all, ...each] = await draw(parts, parts);
  const sizes = (s: Sheet) => texts(s).map((t) => t.text).filter((t) => /^[\d,]+ × [\d,]+ × [\d,]+$/.test(t)).sort();
  assert.deepEqual(sizes(all), ["1000 × 18 × 600", "3000 × 2500 × 18", "3000 × 2500 × 18", "3000 × 2500 × 18"]);
  assert.deepEqual(each.map((s) => sizes(s)[0]), ["3000 × 2500 × 18", "3000 × 2500 × 18", "3000 × 2500 × 18", "1000 × 18 × 600"]);
});

test("khối hộp và tủ nhiều tấm vẫn giữ mặt đứng thẳng, không bị xoay theo tấm nghiêng bên trong", async () => {
  const back = box(1200, 1000, 18, 0, 500, -250);
  back.rotation.x = (3 * Math.PI) / 180;
  const [sheet] = await draw([], [part("Quầy", [box(1200, 30, 500, 0, 1015, 0), box(18, 1000, 500, -591, 500, 0), box(18, 1000, 500, 591, 500, 0), back])]);
  assert.ok(texts(sheet).some((t) => t.text === "MẶT ĐỨNG"));
});

test("DXF dùng để tự cắt: biên kín đúng cỡ 1:1, góc bo là cung thật, lỗ tròn là hình tròn", async () => {
  const s = new THREE.Shape();
  const [w, h, r] = [800, 400, 50];
  s.moveTo(r, 0).lineTo(w - r, 0).absarc(w - r, r, r, -Math.PI / 2, 0, false);
  s.lineTo(w, h - r).absarc(w - r, h - r, r, 0, Math.PI / 2, false);
  s.lineTo(r, h).absarc(r, h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(0, r).absarc(r, r, r, Math.PI, 1.5 * Math.PI, false);
  const hole = new THREE.Path();
  hole.absarc(250, 200, 80, 0, Math.PI * 2, true);
  s.holes.push(hole);
  const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 18, bevelEnabled: false, curveSegments: 24 }));
  plate.rotation.x = (4 * Math.PI) / 180;
  const dxf = sheetsToDxf(await draw([], [part("Tấm bo góc", [plate])]), "tick");
  // Mỗi đối tượng là các cặp mã / giá trị
  const rows = dxf.split("\r\n");
  const found: { type: string; tags: [number, string][] }[] = [];
  for (let i = 0; i + 1 < rows.length; i += 2) {
    if (rows[i].trim() === "0") found.push({ type: rows[i + 1], tags: [] });
    else found.at(-1)?.tags.push([Number(rows[i]), rows[i + 1]]);
  }
  const all = (e: (typeof found)[number], code: number) => e.tags.filter(([c]) => c === code).map(([, v]) => Number(v));
  const span = (v: number[]) => Math.max(...v) - Math.min(...v);
  const outline = found.find((e) => e.type === "LWPOLYLINE" && e.tags.some(([c, v]) => c === 8 && v === "NET_BAO") && all(e, 42).filter(Boolean).length === 4);
  assert.ok(outline, "không có biên kín với 4 cung bo góc");
  assert.equal(all(outline, 70)[0] & 1, 1, "biên bị hở");
  assert.ok(Math.abs(span(all(outline, 10)) - w) < 0.1 && Math.abs(span(all(outline, 20)) - h) < 0.1, `${span(all(outline, 10))} × ${span(all(outline, 20))}`);
  assert.ok(found.some((e) => e.type === "CIRCLE" && Math.abs(all(e, 40)[0] - 80) < 0.1), "lỗ tròn không phải CIRCLE bán kính 80");
});

// ---- Đối chiếu TCVN ----

const TCVN_TEXT = [1.8, 2.5, 3.5, 5, 7];
const TCVN_SCALES = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

test("TCVN 7285: lề trái 20 mm để đóng tập, ba lề còn lại 10 mm, khung nét 0,7, có đủ 4 dấu định tâm", async () => {
  for (const paper of ["A4", "A3", "A2", "A1", "A0"] as const) {
    const [sheet] = await draw(booth(), [], { paper });
    const [w, h] = PAPERS[paper];
    const frame = sheet.frame.filter((i) => i.t === "path" && i.layer === "KHUNG");
    const box = frame.find((i) => i.t === "path" && i.closed)!;
    assert.ok(box.t === "path");
    const xs = box.points.map((p) => p.x);
    const ys = box.points.map((p) => p.y);
    assert.deepEqual([Math.min(...xs), w - Math.max(...xs), Math.min(...ys), h - Math.max(...ys)], [20, 10, 10, 10], paper);
    assert.equal(frame.length, 5, "khung và 4 dấu định tâm");
    assert.ok(frame.every((i) => i.t === "path" && (i.width ?? LAYERS.KHUNG.width) === 0.7));
    const marks = frame.filter((i) => i.t === "path" && !i.closed).map((i) => (i.t === "path" ? i.points[0] : { x: 0, y: 0 }));
    assert.equal(marks.filter((p) => p.x === w / 2).length, 2);
    assert.equal(marks.filter((p) => p.y === h / 2).length, 2);
    assert.equal(h > w, paper === "A4", "chỉ khổ A4 dựng đứng");
  }
});

test("TCVN 8: chỉ dùng nét đậm 0,5 và nét mảnh 0,25; cạnh thấy và đường bao thấy là nét đậm", async () => {
  assert.deepEqual([LAYERS.NET_BAO.width, LAYERS.NET_THAY.width, LAYERS.MAT_CAT.width], [0.5, 0.5, 0.5]);
  for (const id of ["NET_KHUAT", "DUONG_TAM", "GACH_MAT_CAT", "KICH_THUOC", "SO_CHI_TIET"] as const) assert.equal(LAYERS[id].width, 0.25, id);
  assert.deepEqual([LAYERS.NET_KHUAT.type, LAYERS.DUONG_TAM.type, LAYERS.MAT_CAT.type], ["HIDDEN", "CENTER", "CUT"]);
  for (const sheet of await draw(booth(), booth()))
    for (const i of [...sheet.items, ...sheet.frame])
      if (i.t === "path" && i.layer !== "KHUNG") assert.ok([0.25, 0.5].includes(i.width ?? LAYERS[i.layer].width), `${i.layer} ${i.width}`);
});

test("TCVN 7284: mọi chữ trên tờ dùng cỡ chuẩn 1,8 - 2,5 - 3,5 - 5 - 7", async () => {
  for (const paper of ["A4", "A3", "A1"] as const)
    for (const sheet of await draw(booth(), booth(), { paper, info: { ...info, drawer: "Nguyễn Văn A", checker: "Trần B", notes: "Ghi chú thêm" } }))
      for (const t of texts(sheet)) assert.ok(TCVN_TEXT.includes(t.h), `${paper}: chữ "${t.text}" cao ${t.h}`);
});

test("TCVN 7286: tự chọn tỷ lệ thì chỉ chọn trong dãy ưu tiên, người dùng vẫn chọn được tỷ lệ khác", async () => {
  const parts = [booth()[0], part("Tấm", [box(3000, 2500, 18)]), part("Nẹp", [box(777, 40, 18)]), part("Hộp", [box(420, 610, 350)])];
  for (const paper of ["A4", "A3", "A2"] as const) for (const s of await draw(parts, parts, { paper })) if (s.scale > 0) assert.ok(TCVN_SCALES.includes(s.scale), `${paper} ${s.title} 1:${s.scale}`);
  const [first] = await draw([], parts.slice(1, 2), { scales: { [parts[1].id]: 25 } });
  assert.equal(first.scale, 25);
});

test("TCVN 8-30: khung tên có ký hiệu góc chiếu, góc 1 và góc 3 vẽ ngược nhau", async () => {
  const circles = async (angle: "first" | "third") => {
    const [s] = await draw(booth(), [], { angle });
    const c = s.frame.filter((i): i is Extract<typeof i, { t: "circle" }> => i.t === "circle");
    const cone = s.frame.find((i) => i.t === "path" && i.closed && i.layer === "KHUNG_TEN" && i.points.length === 4 && i.points[0].y !== i.points[1].y);
    assert.equal(c.length, 2);
    assert.ok(cone && cone.t === "path");
    return c[0].cx - cone.points[0].x;
  };
  assert.ok((await circles("first")) > 0, "góc 1: hai vòng tròn nằm bên phải hình côn");
  assert.ok((await circles("third")) < 0, "góc 3: hai vòng tròn nằm bên trái");
});

test("TCVN 3821: có ô người vẽ, người kiểm tra; bỏ trống thì không vẽ ô trắng", async () => {
  const say = async (more: object) => (await draw(booth(), [], { info: { ...info, ...more } }))[0].frame.flatMap((i) => (i.t === "text" ? [i.text] : []));
  const full = await say({ drawer: "Nguyễn Văn A", checker: "Trần B" });
  assert.ok(["NGƯỜI VẼ", "Nguyễn Văn A", "KIỂM TRA", "Trần B"].every((t) => full.includes(t)));
  assert.ok(!(await say({})).some((t) => /NGƯỜI VẼ|KIỂM TRA/.test(t)));
});

test("TCVN 8: nét song song trên tờ tổng thể cách nhau ít nhất 0,7 mm; tờ chi tiết vẫn giữ đủ mọi cạnh để cắt", async () => {
  const slats = part("Cửa chớp", Array.from({ length: 60 }, (_, i) => box(1000, 12, 20, 0, i * 25, 0)));
  const booth = [part("Vách", [box(6000, 3000, 50, 0, 1500, -500)]), slats];
  const [all, detail] = await draw(booth, [slats]);
  const levels = (s: Sheet) => {
    const ys = s.items.flatMap((i) => (i.t === "path" && (i.layer === "NET_THAY" || i.layer === "NET_BAO") ? i.points.flatMap((p, k) => {
      const q = i.points[(k + 1) % i.points.length];
      return (i.closed || k + 1 < i.points.length) && Math.abs(p.y - q.y) < 1e-6 && Math.abs(p.x - q.x) > 5 && Math.abs(p.x - q.x) < 1100 / s.scale ? [[p.y, Math.min(p.x, q.x)]] : [];
    }) : []));
    return ys.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  };
  const near = levels(all).filter((p, i, list) => i > 0 && Math.abs(p[1] - list[i - 1][1]) < 0.01 && p[0] - list[i - 1][0] < 0.69);
  assert.ok(all.scale >= 20);
  assert.equal(near.length, 0, `${near.length} cặp nét quá sát`);
  assert.ok(levels(detail).length >= 120, `tờ chi tiết còn ${levels(detail).length} cạnh ngang`);
});

test("hình cắt: viền mặt vật liệu bị cắt là nét liền đậm, chỉ vết cắt mới là nét gạch chấm", async () => {
  const sheet = (await draw([], [booth()[3]]))[0];
  const cutLoops = sheet.items.filter((i) => i.t === "path" && i.closed && i.layer === "MAT_CAT");
  assert.ok(sheet.items.some((i) => i.t === "hatch"));
  assert.equal(cutLoops.length, 0);
});

test("TCVN 7287: đường dẫn của số chi tiết không cắt nhau", async () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const parts = Array.from({ length: 34 }, (_, i) => part(`Khối ${i}`, [box(120 + i, 100 + i * 2, 90, rnd() * 6000, rnd() * 4000, rnd() * 5000)]));
  const [sheet] = await draw(parts, []);
  const leads = sheet.items.flatMap((i) => (i.t === "path" && i.layer === "SO_CHI_TIET" ? [i.points] : []));
  assert.ok(leads.length > 20, String(leads.length));
  const side = (a: { x: number; y: number }, b: typeof a, c: typeof a) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  let cross = 0;
  leads.forEach(([a, b], i) => leads.slice(i + 1).forEach(([c, d]) => {
    const oneColumn = Math.abs(a.x - c.x) < 10;
    if (oneColumn && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) cross++;
  }));
  assert.equal(cross, 0);
});
