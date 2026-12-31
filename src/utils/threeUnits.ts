export type DisplayUnit = "mm" | "cm" | "m";
export type SourceScale = "m" | "cm" | "mm";
export type ToolMode = "orbit" | "inspect" | "marquee" | "measure" | "markup";
export type AxisLock = "none" | "x" | "y" | "z";
export type CameraPreset = "iso" | "front" | "back" | "left" | "right" | "top" | "bottom" | "fit";

export interface RawSize3D {
  x: number;
  y: number;
  z: number;
}

export interface PartInfo {
  uuid: string;
  name: string;
  rawSize: RawSize3D;
  rawMinY: number; // height of bottom face above floor (Y=0) in raw scene units
  rawCenter: RawSize3D;
  triangleCount: number;
  /** Tên layer trong file gốc; không có khi file không chia layer */
  layer?: string;
}

export interface ModelGroupInfo {
  id: string;
  name: string;
  meshUuids: string[];
  rawSize: RawSize3D;
  rawMinY: number;
  rawCenter: RawSize3D;
  meshCount: number;
  isCustom?: boolean;
  /** Layer chung của cả nhóm; không có khi nhóm nằm trên nhiều layer */
  layer?: string;
  /** Khoá quy cách: chi tiết theo mesh nên gộp hay tách nhóm vẫn giữ quy cách, nhóm theo id của nhóm */
  specKey?: string;
}

export const specKeyOf = (g: Pick<ModelGroupInfo, "id" | "specKey">): string => g.specKey ?? `group:${g.id}`;

export interface MeasurementItem {
  id: string;
  pointA: { x: number; y: number; z: number };
  pointB: { x: number; y: number; z: number };
  rawDistance: number;
  rawDx: number;
  rawDy: number;
  rawDz: number;
}

export interface Loaded3DSession {
  kind: "demo" | "files";
  name: string;
  files?: File[];
}

export type ProductionSpecCategoryId =
  | "van"
  | "fomex"
  | "khung-sat"
  | "diecut"
  | "mockup"
  | "hop-den"
  | "led"
  | "custom";

export interface ProductionSpecCategory {
  id: ProductionSpecCategoryId;
  code: string;
  shortLabel: string;
  title: string;
}

export const PRODUCTION_SPEC_CATEGORIES: ProductionSpecCategory[] = [
  { id: "van", code: "01", shortLabel: "Ván", title: "01. Ván" },
  { id: "fomex", code: "02", shortLabel: "Formex", title: "02. Formex" },
  { id: "khung-sat", code: "03", shortLabel: "Khung sắt", title: "03. Khung sắt" },
  { id: "diecut", code: "04", shortLabel: "Diecut", title: "04. Diecut" },
  { id: "mockup", code: "05", shortLabel: "Mockup", title: "05. Mockup" },
  { id: "hop-den", code: "06", shortLabel: "Hộp đèn", title: "06. Hộp đèn" },
  { id: "led", code: "07", shortLabel: "LED", title: "07. LED" },
  { id: "custom", code: "08", shortLabel: "Khác", title: "08. Khác" },
];

export interface ProductionSpecTag {
  category?: ProductionSpecCategoryId;
  material: string;
  finish: string;
  spec: string;
  quantity: number;
  unit: string;
  note: string;
}

export interface ProductionSpecPreset {
  id: string;
  category: ProductionSpecCategoryId;
  title: string;
  summary: string;
  tag: ProductionSpecTag;
}

/** `text` là nguyên văn cột "Quy cách sản xuất" trong file Quy cach san xuat.xlsx, được in lên BVKT và bảng cắt. */
const preset = (
  id: string,
  category: ProductionSpecCategoryId,
  title: string,
  text: string,
  unit: string
): ProductionSpecPreset => ({
  id,
  category,
  title,
  summary: text,
  tag: { category, material: text, finish: "", spec: "", quantity: 1, unit, note: "" },
});

export const PRODUCTION_SPEC_PRESETS: ProductionSpecPreset[] = [
  // Ván
  preset("van-mdf-decal", "van", "MDF CNC đóng khối dán decal", "MDF CNC đóng khối tạo hình như thiết kế, hoàn thiện dán decal", "cái"),
  preset("van-mdf-son", "van", "MDF CNC đóng khối sơn", "MDF CNC đóng khối tạo hình như thiết kế, hoàn thiện sơn", "cái"),
  preset("van-nhua-decal", "van", "Ván Nhựa đóng khối dán decal", "Ván Nhựa đóng khối tạo hình như thiết kế, hoàn thiện dán decal", "cái"),

  // Formex
  preset("fomex-decal", "fomex", "Formex CNC đóng khối dán decal", "Formex CNC đóng khối tạo hình như thiết kế, hoàn thiện dán decal", "cái"),
  preset("fomex-son", "fomex", "Formex CNC đóng khối sơn", "Formex CNC đóng khối tạo hình như thiết kế, hoàn thiện sơn", "cái"),

  // Khung sắt
  preset("khung-sat-formex-decal", "khung-sat", "Khung sắt ốp Formex dán decal", "Khung sắt ốp Formex tạo hình như thiết kế, hoàn thiện dán decal", "cụm"),
  preset("khung-sat-mdf-decal", "khung-sat", "Khung sắt ốp MDF dán decal", "Khung sắt ốp MDF tạo hình như thiết kế, hoàn thiện dán decal", "cụm"),
  preset("khung-sat-van-nhua-decal", "khung-sat", "Khung sắt ốp ván nhựa dán decal", "Khung sắt ốp ván nhựa tạo hình như thiết kế, hoàn thiện dán decal", "cụm"),
  preset("khung-sat-cang-bat", "khung-sat", "Khung sắt hàn liên kết căng bạt", "Khung sắt hàn liên kết tạo khung như thiết kế, hoàn thiện căng bạt", "cụm"),

  // Diecut
  preset("diecut-formex", "diecut", "Formex CNC dán decal", "Formex CNC như thiết kế, hoàn thiện dán decal", "cái"),
  preset("diecut-mdf", "diecut", "MDF CNC dán decal", "MDF CNC như thiết kế, hoàn thiện dán decal", "cái"),
  preset("diecut-van-nhua", "diecut", "Ván nhựa CNC dán decal", "Ván nhựa CNC như thiết kế, hoàn thiện dán decal", "cái"),
  preset("diecut-mica", "diecut", "Mica CNC dán decal / in UV", "Mica CNC như thiết kế, hoàn thiện dán decal / in UV", "cái"),

  // Mockup
  preset("mockup-2d-formex", "mockup", "Mockup 2D Formex CNC nổi 3–5 cm", "Mockup 2D Formex CNC dựng thành nổi 3-5 cm", "cái"),
  preset("mockup-2d-mdf-formex", "mockup", "Mockup 2D MDF CNC dựng thành Formex nổi 3–5 cm", "Mockup 2D MDF CNC dựng thành bằng Formex nổi 3-5 cm", "cái"),
  preset("mockup-3d-in-nhua", "mockup", "Mockup 3D in nhựa", "Mockup 3D in nhựa theo hình dáng thiết kế", "cái"),

  // Hộp đèn
  preset("hop-den-mica-sang-mat", "hop-den", "Hộp đèn mica sáng mặt", "Hộp đèn mica sáng mặt theo thiết kế", "bộ"),
  preset("hop-den-mica-sang-chan", "hop-den", "Hộp đèn mica sáng chân", "Hộp đèn mica sáng chân hắt sáng viền đế", "bộ"),
  preset("hop-den-am-bang", "hop-den", "Hộp đèn âm bảng theo vách", "Hộp đèn âm bảng lắp phẳng theo vách thiết kế", "bộ"),
  preset("hop-den-chu-noi", "hop-den", "Hộp đèn chữ nổi", "Hộp đèn chữ nổi gắn LED theo thiết kế", "bộ"),

  // LED
  preset("led-neon-shape", "led", "LED neon đi theo shape", "LED neon như thiết kế, đi theo shape", "bộ"),
];

export function formatSpecSummary(tag?: ProductionSpecTag | null): string {
  if (!tag) return "";
  const parts: string[] = [];
  if (tag.material.trim()) parts.push(tag.material.trim());
  if (tag.finish.trim()) parts.push(tag.finish.trim());
  if (tag.spec.trim()) parts.push(tag.spec.trim());
  const qty = Number(tag.quantity) || 1;
  const unit = tag.unit.trim() || "cái";
  if (parts.length === 0 && !tag.note.trim()) return "";
  const body = parts.join(" · ");
  const qtyStr = `SL: ${qty} ${unit}`;
  return body ? `${body} (${qtyStr})` : `${tag.note.trim()} (${qtyStr})`;
}

const TO_METERS: Record<SourceScale, number> = {
  m: 1,
  cm: 0.01,
  mm: 0.001,
};

const FROM_METERS: Record<DisplayUnit, number> = {
  m: 1,
  cm: 100,
  mm: 1000,
};

/**
 * Convert a raw scene unit distance into the chosen display unit
 * given the model's source scale (glTF 2.0 standard = 1 unit = 1 meter).
 */
export function convertSceneValue(
  rawValue: number,
  sourceScale: SourceScale,
  displayUnit: DisplayUnit
): number {
  return rawValue * TO_METERS[sourceScale] * FROM_METERS[displayUnit];
}

export function formatNumber(value: number, unit: DisplayUnit): string {
  const absVal = Math.abs(value);
  if (unit === "mm") {
    return absVal >= 10 ? Math.round(value).toLocaleString("en-US") : value.toFixed(1);
  }
  if (unit === "cm") {
    return Number(value.toFixed(1)).toLocaleString("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    });
  }
  return Number(value.toFixed(3)).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  });
}

export function formatLength(
  rawValue: number,
  sourceScale: SourceScale,
  displayUnit: DisplayUnit
): string {
  const converted = convertSceneValue(rawValue, sourceScale, displayUnit);
  return `${formatNumber(converted, displayUnit)} ${displayUnit}`;
}

export function formatWxHxD(
  rawSize: RawSize3D,
  sourceScale: SourceScale,
  displayUnit: DisplayUnit,
  forBomCopy = false
): string {
  const w = convertSceneValue(rawSize.x, sourceScale, displayUnit);
  const h = convertSceneValue(rawSize.y, sourceScale, displayUnit);
  const d = convertSceneValue(rawSize.z, sourceScale, displayUnit);

  if (forBomCopy) {
    const fmtPlain = (v: number) => {
      if (displayUnit === "mm") return String(Math.round(v));
      if (displayUnit === "cm") return String(Number(v.toFixed(1)));
      return v.toFixed(2);
    };
    return `${fmtPlain(w)}W x ${fmtPlain(h)}H x ${fmtPlain(d)}D ${displayUnit}`;
  }

  return `${formatNumber(w, displayUnit)}W × ${formatNumber(h, displayUnit)}H × ${formatNumber(d, displayUnit)}D ${displayUnit}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/** Một đơn vị trong file bằng bao nhiêu mm */
export function getScaleToMm(sourceScale: SourceScale): number {
  if (sourceScale === "m") return 1000;
  if (sourceScale === "cm") return 10;
  return 1;
}
