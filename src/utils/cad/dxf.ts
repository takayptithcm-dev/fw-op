import type { CadPoint } from "../cncGeometry";
import { DASHES, DIM_TEXT, LAYERS, explodeDim, type DimHead, type DimItem, type Item, type LayerId, type Sheet, type TextItem } from "./sheet";

/**
 * Ghi bộ bản vẽ thành DXF R2000 (AC1015), bản mà AutoCAD 2000 trở lên và các phần mềm CAD khác đều đọc.
 *
 * Trong Model, vật thể có kích thước thật 1:1 (mm); khung, chữ và kích thước được phóng theo tỷ lệ của tờ.
 * Mỗi tờ có thêm một layout đúng khổ giấy để in ngay. Khung tên là block có thuộc tính sửa được.
 */

const STYLE = "CHU_VIET";
const STYLE_BOLD = "CHU_VIET_DAM";
/** Arial hẹp lại cho bằng bề rộng chữ trên bản PDF */
const NARROW = 0.84;

/** Chữ tiếng Việt ghi bằng mã \U+XXXX để file chỉ có ký tự ASCII, máy nào mở cũng không vỡ chữ */
export function dxfText(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/%%/g, "% %")
    .replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
}

const num = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? "0.0" : Number.isInteger(r) ? `${r}.0` : String(r);
};

type Tag = [number, string | number];

class Writer {
  private out: string[] = [];
  private next = 0x100;
  handle() {
    return (this.next++).toString(16).toUpperCase();
  }
  get seed() {
    return this.next.toString(16).toUpperCase();
  }
  /** Mã nhóm 10-59 và 140-149 là số thực, còn lại ghi nguyên */
  put(...tags: Tag[]) {
    for (const [code, value] of tags) {
      const real = (code >= 10 && code <= 59) || (code >= 140 && code <= 149) || (code >= 210 && code <= 239) || code === 1040;
      this.out.push(String(code), typeof value === "number" && real ? num(value) : String(value));
    }
  }
  text() {
    return `${this.out.join("\r\n")}\r\n`;
  }
}

const weight = (mm: number) => {
  // AutoCAD chỉ nhận các bề rộng nét chuẩn
  const allowed = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  return allowed.reduce((a, b) => (Math.abs(b - mm * 100) < Math.abs(a - mm * 100) ? b : a));
};

/** Khổ giấy của máy in ảo "DWG To PDF" có sẵn trong AutoCAD */
const media = (s: Sheet) => `ISO_full_bleed_${s.paper}_(${s.w.toFixed(2)}_x_${s.h.toFixed(2)}_MM)`;

export function sheetsToDxf(sheets: Sheet[], head: DimHead): string {
  const w = new Writer();
  const main = sheets.find((s) => s.scale > 0)?.scale ?? 1;
  let cursor = 0;
  const placed = sheets.map((sheet) => {
    const k = sheet.scale > 0 ? sheet.scale : main;
    const at = { sheet, k, x: cursor };
    cursor += sheet.w * k * 1.15;
    return at;
  });
  const scales = [...new Set(placed.map((p) => p.k))].sort((a, b) => a - b);
  const dimStyle = (k: number) => `TCVN_1_${String(Math.round(k * 100) / 100).replace(".", "_")}`;

  // Tay nắm (handle) của các bảng cố định
  const H = {
    vport: w.handle(), ltype: w.handle(), layer: w.handle(), style: w.handle(), view: w.handle(), ucs: w.handle(),
    appid: w.handle(), dimstyle: w.handle(), records: w.handle(), model: w.handle(), modelLayout: w.handle(),
    root: w.handle(), group: w.handle(), layouts: w.handle(), mline: w.handle(), mlineStd: w.handle(), plotSettings: w.handle(),
    plotStyle: w.handle(), normal: w.handle(), textStyle: w.handle(), textBold: w.handle(),
  };
  const papers = placed.map((p, i) => ({
    ...p,
    block: i === 0 ? "*Paper_Space" : `*Paper_Space${i - 1}`,
    record: w.handle(),
    layout: w.handle(),
    sheetView: w.handle(),
    view: w.handle(),
  }));

  // ---- Hình ----
  type Space = { owner: string; k: number; ox: number; oy: number; paper?: boolean };
  type Emit = (type: string, layer: string, extra: Tag[], body: Tag[], space: Space) => string;
  const entity = (into: Writer): Emit => (type, layer, extra, body, space) => {
    const handle = w.handle();
    into.put([0, type], [5, handle], [330, space.owner], [100, "AcDbEntity"], ...(space.paper ? ([[67, 1]] as Tag[]) : []), [8, layer], ...extra, ...body);
    return handle;
  };
  const X = (s: Space, x: number) => s.ox + x * s.k;
  const Y = (s: Space, y: number) => s.oy + y * s.k;
  const isDashed = (layer: LayerId) => LAYERS[layer].type !== "CONTINUOUS";

  const textBody = (t: TextItem, s: Space): Tag[] => {
    const at: Tag[] = [[10, X(s, t.x)], [20, Y(s, t.y)], [30, 0]];
    const align = t.align === "c" ? 1 : t.align === "r" ? 2 : 0;
    return [
      ...at,
      [40, t.h * s.k],
      [1, dxfText(t.text)],
      ...(t.rot ? ([[50, t.rot]] as Tag[]) : []),
      [41, NARROW],
      [7, t.bold ? STYLE_BOLD : STYLE],
      ...(align ? ([[72, align], [11, X(s, t.x)], [21, Y(s, t.y)], [31, 0]] as Tag[]) : []),
    ];
  };

  const dimBlocks: { name: string; record: string; items: Item[]; space: Omit<Space, "owner"> }[] = [];
  const draw = (emit: Emit, item: Item, s: Space) => {
    const lw = (width?: number): Tag[] => (width ? [[370, weight(width)]] : []);
    const dash: Tag[] = isDashed(item.t === "dim" ? "KICH_THUOC" : item.layer) ? [[48, s.k]] : [];
    switch (item.t) {
      case "path": {
        const p = item.points;
        if (p.length === 2 && !p[0].bulge && !item.closed) {
          emit("LINE", item.layer, [...dash, ...lw(item.width)], [
            [100, "AcDbLine"],
            [10, X(s, p[0].x)], [20, Y(s, p[0].y)], [30, 0],
            [11, X(s, p[1].x)], [21, Y(s, p[1].y)], [31, 0],
          ], s);
          return;
        }
        emit("LWPOLYLINE", item.layer, [...dash, ...lw(item.width)], [
          [100, "AcDbPolyline"],
          [90, p.length],
          // 128: nét đứt chạy liền qua các đỉnh
          [70, (item.closed ? 1 : 0) + 128],
          ...p.flatMap((q): Tag[] => [
            [10, X(s, q.x)],
            [20, Y(s, q.y)],
            ...(q.bulge ? ([[42, q.bulge]] as Tag[]) : []),
          ]),
        ], s);
        return;
      }
      case "circle":
        emit("CIRCLE", item.layer, dash, [
          [100, "AcDbCircle"],
          [10, X(s, item.cx)], [20, Y(s, item.cy)], [30, 0], [40, item.r * s.k],
        ], s);
        return;
      case "solid": {
        // Đa giác lồi: chia hình quạt thành các tam giác đặc
        const p = item.points;
        for (let i = 1; i + 1 < p.length; i++) {
          const tri = [p[0], p[i], p[i + 1], p[i + 1]];
          emit("SOLID", item.layer, [], [
            [100, "AcDbTrace"],
            ...tri.flatMap((q, k): Tag[] => [[10 + k, X(s, q.x)], [20 + k, Y(s, q.y)], [30 + k, 0]]),
          ], s);
        }
        return;
      }
      case "text":
        emit("TEXT", item.layer, [], [[100, "AcDbText"], ...textBody(item, s), [100, "AcDbText"]], s);
        return;
      case "hatch": {
        const gap = item.gap * s.k;
        const a = (item.angle * Math.PI) / 180;
        emit("HATCH", item.layer, [], [
          [100, "AcDbHatch"],
          [10, 0], [20, 0], [30, 0], [210, 0], [220, 0], [230, 1],
          [2, "ANSI31"], [70, 0], [71, 0], [91, item.loops.length],
          ...item.loops.flatMap((loop, i): Tag[] => {
            const curved = loop.some((q: CadPoint) => q.bulge);
            return [
              [92, i === 0 ? 3 : 2],
              [72, curved ? 1 : 0],
              [73, 1],
              [93, loop.length],
              ...loop.flatMap((q): Tag[] => [
                [10, X(s, q.x)],
                [20, Y(s, q.y)],
                ...(curved ? ([[42, q.bulge ?? 0]] as Tag[]) : []),
              ]),
              [97, 0],
            ];
          }),
          [75, 0], [76, 1], [52, item.angle - 45], [41, gap / 3.175], [77, 0], [78, 1],
          [53, item.angle], [43, 0], [44, 0], [45, -Math.sin(a) * gap], [46, Math.cos(a) * gap], [79, 0],
          [98, 0],
        ], s);
        return;
      }
      case "dim": {
        const name = `*D${dimBlocks.length + 1}`;
        dimBlocks.push({ name, record: w.handle(), items: explodeDim(item, head), space: { k: s.k, ox: s.ox, oy: s.oy } });
        dimension(emit, item, name, s);
      }
    }
  };

  const dimension = (emit: Emit, d: DimItem, block: string, s: Space) => {
    const h = d.dir === "h";
    const mid = { x: (d.a.x + d.b.x) / 2, y: (d.a.y + d.b.y) / 2 };
    const line = h ? { x: d.b.x, y: d.at } : { x: d.at, y: d.b.y };
    const text = h ? { x: mid.x, y: d.at + 0.8 + DIM_TEXT / 2 } : { x: d.at - 0.8 - DIM_TEXT / 2, y: mid.y };
    emit("DIMENSION", "KICH_THUOC", [], [
      [100, "AcDbDimension"],
      [2, block],
      [10, X(s, line.x)], [20, Y(s, line.y)], [30, 0],
      [11, X(s, text.x)], [21, Y(s, text.y)], [31, 0],
      [70, 32], [71, 5], [1, ""], [3, dimStyle(s.k)],
      [100, "AcDbAlignedDimension"],
      [13, X(s, d.a.x)], [23, Y(s, d.a.y)], [33, 0],
      [14, X(s, d.b.x)], [24, Y(s, d.b.y)], [34, 0],
      [50, h ? 0 : 90],
      [100, "AcDbRotatedDimension"],
    ], s);
  };

  // Khung tên: nét và nhãn nằm trong block, giá trị là thuộc tính
  const frameName = `KHUNG_${sheets[0].paper}`;
  const frameRecord = w.handle();
  const model = new Writer();
  const emitModel = entity(model);
  for (const { sheet, k, x } of placed) {
    const s: Space = { owner: H.model, k, ox: x, oy: 0 };
    sheet.items.forEach((item) => draw(emitModel, item, s));
    const values = sheet.frame.filter((i): i is TextItem => i.t === "text" && Boolean(i.tag));
    const insert = emitModel("INSERT", "KHUNG_TEN", [], [
      [100, "AcDbBlockReference"],
      [66, 1], [2, frameName], [10, x], [20, 0], [30, 0], [41, k], [42, k], [43, k],
    ], s);
    for (const v of values) {
      emitModel("ATTRIB", v.layer, [], [
        [100, "AcDbText"], ...textBody(v, s),
        [100, "AcDbAttribute"], [2, v.tag!], [70, 0],
      ], { ...s, owner: insert });
    }
    emitModel("SEQEND", "KHUNG_TEN", [], [], { ...s, owner: insert });
  }

  const total = placed[placed.length - 1];
  const extent = { x: total.x + total.sheet.w * total.k, y: Math.max(...placed.map((p) => p.sheet.h * p.k)) };

  // ---- Các khối ----
  const blocks = new Writer();
  const block = (name: string, record: string, flags: number, fill: (emit: Emit) => void) => {
    const begin = w.handle();
    blocks.put([0, "BLOCK"], [5, begin], [330, record], [100, "AcDbEntity"], [8, "0"], [100, "AcDbBlockBegin"], [2, name], [70, flags], [10, 0], [20, 0], [30, 0], [3, name], [1, ""]);
    fill(entity(blocks));
    blocks.put([0, "ENDBLK"], [5, w.handle()], [330, record], [100, "AcDbEntity"], [8, "0"], [100, "AcDbBlockEnd"]);
  };
  const viewport = (into: Writer, p: (typeof papers)[number]) => {
    const { sheet, k, x } = p;
    const view = (handle: string, id: number, on: number, cw: number, ch: number, vx: number, vy: number, vh: number, flags: number): Tag[] => [
      [0, "VIEWPORT"], [5, handle], [330, p.record], [100, "AcDbEntity"], [67, 1], [8, "KHUNG_NHIN"],
      [100, "AcDbViewport"],
      [10, sheet.w / 2], [20, sheet.h / 2], [30, 0], [40, cw], [41, ch], [68, on], [69, id],
      [12, vx], [22, vy], [13, 0], [23, 0], [14, 10], [24, 10], [15, 10], [25, 10],
      [16, 0], [26, 0], [36, 1], [17, 0], [27, 0], [37, 0],
      [42, 50], [43, 0], [44, 0], [45, vh], [50, 0], [51, 0], [72, 1000], [90, flags], [1, ""], [281, 0], [71, 0], [74, 0],
      [110, "0.0"], [120, "0.0"], [130, "0.0"], [111, "1.0"], [121, "0.0"], [131, "0.0"], [112, "0.0"], [122, "1.0"], [132, "0.0"], [79, 0], [146, 0],
    ];
    into.put(...view(p.sheetView, 1, 1, sheet.w * 1.1, sheet.h * 1.1, sheet.w / 2, sheet.h / 2, sheet.h * 1.1, 32768));
    // 16384: khoá tỷ lệ để cuộn chuột trong khung nhìn không làm sai tỷ lệ in
    into.put(...view(p.view, 2, 2, sheet.w, sheet.h, x + (sheet.w * k) / 2, (sheet.h * k) / 2, sheet.h * k, 32768 + 16384));
  };
  block("*Model_Space", H.model, 0, () => {});
  papers.forEach((p, i) =>
    block(p.block, p.record, 0, () => {
      if (i > 0) viewport(blocks, p);
    })
  );
  block(frameName, frameRecord, 2, (emit) => {
    const s: Space = { owner: frameRecord, k: 1, ox: 0, oy: 0 };
    const tags = new Set<string>();
    for (const item of placed[0].sheet.frame) {
      if (item.t !== "text" || !item.tag) draw(emit, item, s);
    }
    for (const { sheet } of placed) {
      for (const item of sheet.frame) {
        if (item.t !== "text" || !item.tag || tags.has(item.tag)) continue;
        tags.add(item.tag);
        emit("ATTDEF", item.layer, [], [
          [100, "AcDbText"], ...textBody({ ...item, text: "-" }, s),
          [100, "AcDbAttributeDefinition"], [3, item.tag], [2, item.tag], [70, 0],
        ], s);
      }
    }
  });
  for (const d of dimBlocks) {
    block(d.name, d.record, 1, (emit) => {
      const s: Space = { owner: d.record, ...d.space };
      d.items.forEach((item) => draw(emit, item, s));
    });
  }

  // ---- Các bảng ----
  const tables = new Writer();
  const table = (name: string, handle: string, count: number, body: () => void, extra: Tag[] = []) => {
    tables.put([0, "TABLE"], [2, name], [5, handle], [330, "0"], [100, "AcDbSymbolTable"], [70, count], ...extra);
    body();
    tables.put([0, "ENDTAB"]);
  };
  const record = (type: string, kind: string, owner: string, body: Tag[], handle = w.handle(), code = 5) =>
    tables.put([0, type], [code, handle], [330, owner], [100, "AcDbSymbolTableRecord"], [100, kind], ...body);

  table("VPORT", H.vport, 1, () =>
    record("VPORT", "AcDbViewportTableRecord", H.vport, [
      [2, "*Active"], [70, 0], [10, 0], [20, 0], [11, 1], [21, 1],
      [12, (placed[0].sheet.w * placed[0].k) / 2], [22, (placed[0].sheet.h * placed[0].k) / 2],
      [13, 0], [23, 0], [14, 10], [24, 10], [15, 10], [25, 10], [16, 0], [26, 0], [36, 1], [17, 0], [27, 0], [37, 0],
      [40, placed[0].sheet.h * placed[0].k * 1.1], [41, 1.8], [42, 50], [43, 0], [44, 0], [50, 0], [51, 0],
      [71, 0], [72, 1000], [73, 1], [74, 3], [75, 0], [76, 0], [77, 0], [78, 0], [281, 0], [65, 0], [146, 0],
    ])
  );
  table("LTYPE", H.ltype, 3 + Object.keys(DASHES).length, () => {
    for (const name of ["ByBlock", "ByLayer", "Continuous"]) {
      record("LTYPE", "AcDbLinetypeTableRecord", H.ltype, [[2, name], [70, 0], [3, ""], [72, 65], [73, 0], [40, 0]]);
    }
    for (const [name, dashes] of Object.entries(DASHES)) {
      record("LTYPE", "AcDbLinetypeTableRecord", H.ltype, [
        [2, name], [70, 0], [3, { HIDDEN: "Net khuat __ __ __", CENTER: "Duong tam ____ . ____", CUT: "Net cat ______ . ______" }[name] ?? name], [72, 65],
        [73, dashes.length], [40, dashes.reduce((a, b) => a + b, 0)],
        ...dashes.flatMap((d, i): Tag[] => [[49, i % 2 ? -d : d], [74, 0]]),
      ]);
    }
  });
  const layerNames = Object.keys(LAYERS) as LayerId[];
  table("LAYER", H.layer, layerNames.length + 3, () => {
    const layer = (name: string, color: number, type: string, lw: number, plot = true) =>
      record("LAYER", "AcDbLayerTableRecord", H.layer, [
        [2, name], [70, 0], [62, color], [6, type], ...(plot ? [] : ([[290, 0]] as Tag[])), [370, lw], [390, H.normal],
      ]);
    layer("0", 7, "Continuous", -3);
    layer("Defpoints", 7, "Continuous", -3, false);
    layer("KHUNG_NHIN", 8, "Continuous", -3, false);
    for (const id of layerNames) {
      const { color, type, width } = LAYERS[id];
      layer(id, color, type === "CONTINUOUS" ? "Continuous" : type, weight(width));
    }
  });
  table("STYLE", H.style, 3, () => {
    const style = (name: string, font: string, width: number, handle?: string) =>
      record("STYLE", "AcDbTextStyleTableRecord", H.style, [
        [2, name], [70, 0], [40, 0], [41, width], [50, 0], [71, 0], [42, 2.5], [3, font], [4, ""],
      ], handle);
    style("Standard", "arial.ttf", 1);
    style(STYLE, "arial.ttf", NARROW, H.textStyle);
    style(STYLE_BOLD, "arialbd.ttf", NARROW, H.textBold);
  });
  table("VIEW", H.view, 0, () => {});
  table("UCS", H.ucs, 0, () => {});
  table("APPID", H.appid, 1, () => record("APPID", "AcDbRegAppTableRecord", H.appid, [[2, "ACAD"], [70, 0]]));
  const dimTags = (name: string, k: number): Tag[] => [
    [2, name], [70, 0], [3, ""], [4, ""],
    [40, k], [41, 2.8], [42, 1], [43, 7], [44, 1.8], [45, 0], [46, head === "tick" ? 1.5 : 0], [47, 0], [48, 0],
    [140, DIM_TEXT], [141, 2.5], [142, head === "tick" ? 1.1 : 0], [143, 0.03937007874], [144, 1], [145, 0], [146, 1], [147, 0.8], [148, 0],
    [71, 0], [72, 0], [73, 0], [74, 0], [75, 0], [76, 0], [77, 1], [78, 8], [79, 3],
    [170, 0], [171, 3], [172, 1], [173, 0], [174, 0], [175, 0], [176, 0], [177, 0], [178, 0], [179, 2],
    [271, 1], [272, 1], [273, 2], [274, 3], [275, 0], [276, 0], [277, 2], [278, 44], [279, 0],
    [280, 0], [281, 0], [282, 0], [283, 0], [284, 8], [285, 0], [286, 0], [288, 0], [289, 3],
    [340, H.textStyle], [371, -2], [372, -2],
  ];
  table("DIMSTYLE", H.dimstyle, scales.length + 1, () => {
    record("DIMSTYLE", "AcDbDimStyleTableRecord", H.dimstyle, dimTags("Standard", 1), undefined, 105);
    for (const k of scales) record("DIMSTYLE", "AcDbDimStyleTableRecord", H.dimstyle, dimTags(dimStyle(k), k), undefined, 105);
  }, [[100, "AcDbDimStyleTable"]]);
  table("BLOCK_RECORD", H.records, papers.length + dimBlocks.length + 2, () => {
    const rec = (name: string, handle: string, layout: string) =>
      record("BLOCK_RECORD", "AcDbBlockTableRecord", H.records, [[2, name], [340, layout]], handle);
    rec("*Model_Space", H.model, H.modelLayout);
    papers.forEach((p) => rec(p.block, p.record, p.layout));
    rec(frameName, frameRecord, "0");
    dimBlocks.forEach((d) => rec(d.name, d.record, "0"));
  });

  // ---- Đối tượng: layout in ----
  const objects = new Writer();
  const dict = (handle: string, owner: string, entries: [string, string][]) =>
    objects.put([0, "DICTIONARY"], [5, handle], [330, owner], [100, "AcDbDictionary"], [281, 1], ...entries.flatMap(([n, h]): Tag[] => [[3, n], [350, h]]));
  dict(H.root, "0", [
    ["ACAD_GROUP", H.group],
    ["ACAD_LAYOUT", H.layouts],
    ["ACAD_MLINESTYLE", H.mline],
    ["ACAD_PLOTSETTINGS", H.plotSettings],
    ["ACAD_PLOTSTYLENAME", H.plotStyle],
  ]);
  dict(H.group, H.root, []);
  const names = papers.map((p, i) => dxfText(p.sheet.number.replace(/[<>/\\":;?*|,=`]/g, "-")) || `BV-${i + 1}`);
  dict(H.layouts, H.root, [["Model", H.modelLayout], ...papers.map((p, i): [string, string] => [names[i], p.layout])]);
  dict(H.mline, H.root, [["Standard", H.mlineStd]]);
  dict(H.plotSettings, H.root, []);
  objects.put([0, "ACDBDICTIONARYWDFLT"], [5, H.plotStyle], [330, H.root], [100, "AcDbDictionary"], [281, 1], [3, "Normal"], [350, H.normal], [100, "AcDbDictionaryWithDefault"], [340, H.normal]);
  objects.put([0, "ACDBPLACEHOLDER"], [5, H.normal], [330, H.plotStyle]);
  objects.put([0, "MLINESTYLE"], [5, H.mlineStd], [330, H.mline], [100, "AcDbMlineStyle"], [2, "Standard"], [70, 0], [3, ""], [62, 256], [51, 90], [52, 90], [71, 2], [49, 0.5], [62, 256], [6, "BYLAYER"], [49, -0.5], [62, 256], [6, "BYLAYER"]);
  const layout = (handle: string, name: string, order: number, rec: string, sheet: Sheet, view?: string) => {
    const paper = Boolean(view);
    objects.put(
      [0, "LAYOUT"], [5, handle], [330, H.layouts], [100, "AcDbPlotSettings"],
      [1, ""], [2, "DWG To PDF.pc3"], [4, media(sheet)], [6, ""],
      [40, 0], [41, 0], [42, 0], [43, 0], [44, sheet.w], [45, sheet.h], [46, 0], [47, 0], [48, 0], [49, 0],
      [140, 0], [141, 0], [142, 1], [143, 1],
      // In đen trắng, dùng đúng bề rộng nét của layer
      [70, paper ? 688 : 1712], [72, 1], [73, 0], [74, paper ? 5 : 0], [7, "monochrome.ctb"], [75, 16], [76, 0], [77, 2], [78, 300],
      [147, 1], [148, 0], [149, 0],
      [100, "AcDbLayout"], [1, name], [70, 1], [71, order], [10, 0], [20, 0], [11, sheet.w], [21, sheet.h], [12, 0], [22, 0], [32, 0],
      [14, 0], [24, 0], [34, 0], [15, paper ? sheet.w : extent.x], [25, paper ? sheet.h : extent.y], [35, 0],
      [146, 0], [13, 0], [23, 0], [33, 0], [16, 1], [26, 0], [36, 0], [17, 0], [27, 1], [37, 0], [76, 0],
      [330, rec], ...(view ? ([[331, view]] as Tag[]) : [])
    );
  };
  layout(H.modelLayout, "Model", 0, H.model, placed[0].sheet);
  papers.forEach((p, i) => layout(p.layout, names[i], i + 1, p.record, p.sheet, p.sheetView));

  // ---- Ghép file ----
  viewport(model, papers[0]);
  const seed = w.seed;
  const headWriter = new Writer();
  const section = (name: string, body: string) => `0\r\nSECTION\r\n2\r\n${name}\r\n${body}0\r\nENDSEC\r\n`;
  const v = (name: string, ...tags: Tag[]) => headWriter.put([9, name], ...tags);
  v("$ACADVER", [1, "AC1015"]);
  v("$DWGCODEPAGE", [3, "ANSI_1252"]);
  v("$INSBASE", [10, 0], [20, 0], [30, 0]);
  v("$EXTMIN", [10, 0], [20, 0], [30, 0]);
  v("$EXTMAX", [10, extent.x], [20, extent.y], [30, 0]);
  v("$LIMMIN", [10, 0], [20, 0]);
  v("$LIMMAX", [10, extent.x], [20, extent.y]);
  v("$LTSCALE", [40, 1]);
  v("$TEXTSTYLE", [7, STYLE]);
  v("$CLAYER", [8, "0"]);
  v("$DIMSTYLE", [2, dimStyle(main)]);
  v("$LUNITS", [70, 2]);
  v("$LUPREC", [70, 1]);
  v("$HANDSEED", [5, seed]);
  v("$MEASUREMENT", [70, 1]);
  v("$INSUNITS", [70, 4]);
  v("$LWDISPLAY", [290, 1]);
  v("$PSLTSCALE", [70, 0]);
  v("$TILEMODE", [70, 1]);
  const classes = new Writer();
  classes.put([0, "CLASS"], [1, "ACDBDICTIONARYWDFLT"], [2, "AcDbDictionaryWithDefault"], [3, "ObjectDBX Classes"], [90, 0], [280, 0], [281, 0]);
  classes.put([0, "CLASS"], [1, "ACDBPLACEHOLDER"], [2, "AcDbPlaceHolder"], [3, "ObjectDBX Classes"], [90, 0], [280, 0], [281, 0]);
  return [
    section("HEADER", headWriter.text()),
    section("CLASSES", classes.text()),
    section("TABLES", tables.text()),
    section("BLOCKS", blocks.text()),
    section("ENTITIES", model.text()),
    section("OBJECTS", objects.text()),
    "0\r\nEOF\r\n",
  ].join("");
}
